"use strict";
/*
 * API keys for programs that change things through the HTTP API (for example an AI service
 * that adds ticker messages). Reading the API needs no key; writing always does.
 *
 * A key is created in Backup & settings → API keys, shown once, and stored only as a SHA-256
 * hash, so the saved data can't be turned back into a working key. Each key has a name; the
 * name shows next to every ticker message it adds ("api:ai-commentary"), and revoking the key
 * stops that program at once.
 */
const crypto = require("node:crypto");
const { plain, oneLine, fail, newId } = require("./util.js");

const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");

module.exports = function createApiKeys({ store }) {
  const list = () => store.apiKeys.value || [];

  /** Makes a key. Returns the secret once; only its hash is kept. */
  function create(nameIn) {
    const name = oneLine(nameIn, 40).toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
    if (!name) fail("BAD_NAME", "Give the key a name, for example ai-commentary.");
    if (list().some((k) => k.name === name)) fail("BAD_NAME", `There's already a key called ${name}.`);
    if (list().length >= 20) fail("TOO_MANY", "Revoke an old key first (20 at most).");
    const secret = `asl_${crypto.randomBytes(24).toString("base64url")}`;
    const key = { id: newId("key"), name, hash: sha256(secret), hint: secret.slice(-4), createdAt: new Date().toISOString(), lastUsedAt: null };
    store.apiKeys.value = [...plain(list()), key];
    return { id: key.id, name, key: secret };
  }

  function revoke(id) {
    if (!list().some((k) => k.id === id)) fail("NO_KEY", "That key doesn't exist.", 404);
    store.apiKeys.value = plain(list()).filter((k) => k.id !== id);
  }

  /** The key record for a secret, or null. Notes when it was last used (at most once a minute). */
  function verify(secret) {
    if (typeof secret !== "string" || !secret.startsWith("asl_")) return null;
    const h = sha256(secret);
    const k = list().find((x) => x.hash.length === h.length && crypto.timingSafeEqual(Buffer.from(x.hash), Buffer.from(h)));
    if (!k) return null;
    if (!k.lastUsedAt || Date.now() - Date.parse(k.lastUsedAt) > 60000) {
      store.apiKeys.value = plain(list()).map((x) => (x.id === k.id ? { ...x, lastUsedAt: new Date().toISOString() } : x));
    }
    return { id: k.id, name: k.name };
  }

  return { create, revoke, verify, list: () => list().map(({ hash, ...k }) => k) };
};
