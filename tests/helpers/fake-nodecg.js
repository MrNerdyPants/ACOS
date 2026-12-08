"use strict";
/*
 * A stand-in for the parts of NodeCG the extension uses, so the server code can be tested
 * without starting NodeCG. It copies the behaviour that matters:
 *   - replicants: nested changes are noticed, "change" fires once per tick with (value, old),
 *     a new "change" listener is called at once, and an object can't belong to two replicants
 *   - nodecg.config.login, and a signed-in user (req.user) taken from a test-only header
 *   - Router/mount on a real Express app with gzip and JSON body parsing, like NodeCG's
 */
const { EventEmitter } = require("node:events");
const http = require("node:http");
const express = require("express");

const owners = new WeakMap(); // raw object → replicant that owns it

class FakeReplicant extends EventEmitter {
  constructor(name, opts = {}) {
    super();
    this.name = name;
    this.status = "declared";
    this._proxies = new WeakMap();
    this._pending = false;
    this._old = undefined;
    this._raw = this._own(structuredClone(opts.defaultValue));
    this.on("newListener", (event, listener) => {
      if (event === "change") listener(this.value);
    });
  }
  _own(v) {
    if (v && typeof v === "object") {
      const o = owners.get(v);
      if (o && o !== this) throw new Error(`This object belongs to another Replicant (${o.name}), it can't be assigned to ${this.name}`);
      owners.set(v, this);
      for (const k of Object.keys(v)) this._own(v[k]);
    }
    return v;
  }
  _wrap(v) {
    if (!v || typeof v !== "object") return v;
    if (this._proxies.has(v)) return this._proxies.get(v);
    const self = this;
    const p = new Proxy(v, {
      get(target, key) {
        return self._wrap(target[key]);
      },
      set(target, key, value) {
        self._touch();
        target[key] = self._own(value && typeof value === "object" ? unwrap(value) : value);
        return true;
      },
      deleteProperty(target, key) {
        self._touch();
        delete target[key];
        return true;
      },
    });
    this._proxies.set(v, p);
    proxies.set(p, v);
    return p;
  }
  _touch() {
    if (this._pending) return;
    this._pending = true;
    this._old = structuredClone(this._raw);
    process.nextTick(() => {
      this._pending = false;
      this.emit("change", this.value, this._old);
    });
  }
  get value() {
    return this._wrap(this._raw);
  }
  set value(v) {
    const raw = unwrap(v);
    if (raw === this._raw) return;
    this._touch();
    this._raw = this._own(raw);
  }
}
const proxies = new WeakMap(); // proxy → raw object
const unwrap = (v) => (v && typeof v === "object" && proxies.has(v) ? proxies.get(v) : v);

function createFakeNodecg({ login = false } = {}) {
  const reps = new Map();
  const app = express();
  app.use(require("compression")()); // NodeCG compresses responses; the live stream must still flow
  app.use(express.json()); // and parses JSON bodies (100 KB limit) before routes see them
  // Stands in for NodeCG's login: the tests say who is signed in with a header.
  app.use((req, res, next) => {
    if (login && req.get("x-test-user")) req.user = { name: req.get("x-test-user") };
    next();
  });
  const logs = [];
  const log = {};
  for (const level of ["trace", "debug", "info", "warn", "error"]) log[level] = (...args) => logs.push([level, ...args]);

  const nodecg = {
    bundleName: "asl-cricket",
    config: { login: { enabled: login } },
    log,
    Replicant(name, opts) {
      if (!reps.has(name)) reps.set(name, new FakeReplicant(name, opts));
      return reps.get(name);
    },
    Router: () => express.Router(),
    mount: (...args) => app.use(...args),
  };

  /** Serves the mounted routers on a free port (once). Returns the base URL and a close function. */
  let serving = null;
  function listen() {
    serving = serving || new Promise((resolve) => {
      const server = http.createServer(app);
      server.listen(0, "127.0.0.1", () => {
        const { port } = server.address();
        resolve({ base: `http://127.0.0.1:${port}`, close: () => new Promise((r) => { server.closeAllConnections && server.closeAllConnections(); server.close(r); }) });
      });
    });
    return serving;
  }

  /**
   * What a dashboard panel's send() does: POST /asl-cricket/actions/<name>.
   * Resolves with { ok, result } or { ok: false, error }, plus the HTTP status.
   */
  async function send(name, data, { user, headers = {} } = {}) {
    const { base } = await listen();
    const h = { "Content-Type": "application/vnd.asl-action+json", "X-ASL-Dashboard": "1", ...headers };
    if (user) h["X-Test-User"] = user;
    const r = await fetch(`${base}/asl-cricket/actions/${encodeURIComponent(name)}`, { method: "POST", headers: h, body: JSON.stringify(data || {}) });
    return { status: r.status, ...(await r.json()) };
  }

  return { nodecg, reps, send, listen, logs };
}

/** Waits for replicant change events and the publisher's setImmediate to settle. */
const settle = (ms = 0) => new Promise((r) => setTimeout(r, ms));

module.exports = { createFakeNodecg, settle };
