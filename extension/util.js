"use strict";
/*
 * Small helpers used across the server code. Nothing here knows about cricket or NodeCG.
 */
const crypto = require("node:crypto");

/** A deep, plain copy. NodeCG won't let one object belong to two replicants, so we copy between them. */
const plain = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

/** A short random id with a readable prefix, e.g. newId("m") → "m_3f9a0c1b2d". */
const newId = (prefix) => `${prefix}_${crypto.randomBytes(5).toString("hex")}`;

/** A number limited to lo..hi; `fallback` when it isn't a number at all. */
const clamp = (v, lo, hi, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

/** Trimmed text cut to `max` characters; "" for anything that isn't a string. */
const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** One line of on-air text: no control characters or line breaks, single spaces. */
const oneLine = (v, max) => text(String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " "), max);

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * An error the person can fix ("That match doesn't exist."). The dashboard shows `message`
 * as is; the HTTP API returns `code` and `message`. Anything else is a bug and gets logged.
 */
class UserError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
const fail = (code, message, status) => {
  throw new UserError(code, message, status);
};

module.exports = { plain, newId, clamp, text, oneLine, HEX, UserError, fail };
