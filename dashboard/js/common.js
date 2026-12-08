/* Helpers shared by every dashboard panel. Loaded as a classic script after NodeCG injects
   the `nodecg` client API, so everything here is global on purpose. */
"use strict";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** Tiny element builder: h("button", { class: "go", onclick }, "Text", child). Text is never parsed as HTML. */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "style" && typeof v === "object") {
      for (const [prop, val] of Object.entries(v)) {
        if (prop.startsWith("--")) el.style.setProperty(prop, val);
        else el.style[prop] = val;
      }
    }
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

/** replaceChildren that skips null/false kids (the DOM would print "null"). */
function fill(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false && k !== ""));
  return el;
}

function toast(message, kind = "") {
  let box = $("#toasts");
  if (!box) {
    box = h("div", { id: "toasts", role: "status", "aria-live": "polite" });
    document.body.append(box);
  }
  const t = h("div", { class: `toast ${kind}` }, message);
  box.append(t);
  setTimeout(() => t.remove(), kind === "error" ? 6000 : 2600);
}

/**
 * Runs a server action (extension/actions/*.js). Resolves with the result, or shows the error
 * and rejects. Actions go over HTTP so the server can check the signed-in person's role
 * (extension/roles.js) before running anything.
 */
async function send(name, data, { quiet = false } = {}) {
  let res;
  try {
    const r = await fetch(`/asl-cricket/actions/${encodeURIComponent(name)}`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/vnd.asl-action+json", "X-ASL-Dashboard": "1" },
      body: JSON.stringify(data === undefined ? {} : data),
    });
    res = await r.json();
  } catch (err) {
    toast(`Couldn't reach the server: ${err.message || err}`, "error");
    throw err;
  }
  if (!res || !res.ok) {
    const e = (res && res.error) || { message: "Something went wrong." };
    if (!quiet || e.code === "NOT_ALLOWED" || e.code === "SIGNED_OUT") toast(e.message, "error");
    const err = new Error(e.message);
    err.code = e.code;
    throw err;
  }
  return res.result;
}

/**
 * Role check for this panel. Each panel's <body data-panel="…"> names it; if the signed-in
 * role may not use it, the panel is covered with a short explanation instead of its controls.
 * The server checks every action anyway; this just avoids showing buttons that would fail.
 */
const ME = fetch("/asl-cricket/me", { credentials: "same-origin" }).then((r) => r.json()).catch(() => null);
ME.then((me) => {
  const panel = document.body && document.body.dataset.panel;
  if (!me || !panel) return;
  const allowed = me.panels.includes("*") || me.panels.includes(panel);
  if (allowed) return;
  const box = h("div", { class: "role-lock" },
    h("div", {},
      h("h2", {}, me.signedIn ? "This screen isn't for your role" : "You're signed out"),
      me.signedIn
        ? h("p", {}, `You're signed in as `, h("b", {}, me.label), `: ${me.about} Use the tabs for your own screens, or sign in with another role.`)
        : h("p", {}, "Reload the dashboard and sign in again."),
      h("a", { class: "btn", href: "/logout", target: "_top" }, "Sign out")));
  document.body.append(box);
});

/** Replicants used by the panels, ready before the first render. */
const R = {};
function useReplicants(names, onChange) {
  for (const n of names) if (!R[n]) R[n] = nodecg.Replicant(n);
  let scheduled = false;
  const render = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      onChange();
    });
  };
  NodeCG.waitForReplicants(...names.map((n) => R[n])).then(() => {
    for (const n of names) R[n].on("change", render);
    render();
  });
}
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

function teamById(id) {
  return (R.teams && R.teams.value ? R.teams.value : []).find((t) => t.id === id) || null;
}
function playerById(id) {
  for (const t of (R.teams && R.teams.value) || []) {
    const p = (t.players || []).find((x) => x.id === id);
    if (p) return { ...p, team: t.id };
  }
  return null;
}
const pname = (id) => (playerById(id) || {}).name || "—";
const tname = (id) => (teamById(id) || {}).name || "TBD";

/** Assets uploaded in NodeCG's Assets tab, e.g. assetList("logos"). */
function assetReplicant(category) {
  const key = `assets:${category}`;
  if (!R[key]) R[key] = nodecg.Replicant(key);
  return R[key];
}

/** A grid of uploaded images to pick from. Calls onPick(url) ("" for none). */
function assetPicker(category, current, onPick, { allowNone = true } = {}) {
  const rep = assetReplicant(category);
  const wrap = h("div", { class: "picker" });
  const list = () => (rep.status === "declared" ? rep.value || [] : []);
  const draw = () => {
    wrap.replaceChildren();
    if (allowNone) wrap.append(h("button", { type: "button", class: `pick ${!current ? "sel" : ""}`, title: "None", onclick: () => { current = ""; onPick(""); draw(); } }, "None"));
    for (const a of list()) {
      wrap.append(h("button", { type: "button", class: `pick ${current === a.url ? "sel" : ""}`, title: a.base, onclick: () => { current = a.url; onPick(a.url); draw(); } },
        h("img", { src: a.url, alt: a.base, loading: "lazy" })));
    }
    if (!list().length) wrap.append(h("span", { class: "muted" }, `Upload images in the Assets tab (${category}).`));
  };
  // One listener per category; pickers that left the page are dropped instead of piling up.
  pickers[category] = (pickers[category] || []).filter((p) => p.wrap.isConnected);
  pickers[category].push({ wrap, draw });
  if (!pickerListeners[category]) {
    pickerListeners[category] = true;
    rep.on("change", () => {
      pickers[category] = pickers[category].filter((p) => p.wrap.isConnected);
      for (const p of pickers[category]) p.draw();
    });
  }
  draw();
  return wrap;
}
const pickers = {};
const pickerListeners = {};

function download(filename, text) {
  const a = h("a", { href: URL.createObjectURL(new Blob([text], { type: "application/json" })), download: filename });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

/** Graphic URL for this server, keeping NodeCG's login key if there is one. */
function graphicUrl(file, query = "") {
  const key = new URLSearchParams(location.search).get("key");
  const q = new URLSearchParams(query);
  if (key) q.set("key", key);
  const qs = q.toString();
  return `/bundles/${nodecg.bundleName}/graphics/${file}${qs ? "?" + qs : ""}`;
}
