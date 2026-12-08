"use strict";
/*
 * On-air graphics, for the On air panel (the Presenter role):
 *
 *   graphics:set   lower thirds, full-screen cards, scorebug / brand / flash toggles, auto-hide
 *   ticker:*       the ticker queue. The HTTP API calls the same functions in ticker.js,
 *                  so the panel and outside programs behave the same.
 *
 * Auto-hide: lower thirds and cards come off after the time set on the On air panel. The
 * server owns the timer, so every copy of the overlay takes the graphic off together.
 */
const { plain, clamp, text, fail } = require("../util.js");

const LOWERS = ["batter", "bowler", "player", "partnership", "need", "toss", "custom"];
const CARDS = ["intro", "toss", "batting", "bowling", "summary", "result", "points", "xi", "fixtures", "leaders"];
const id = (v) => (typeof v === "string" && v.length < 40 ? v : null);
const token = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

/** A lower third as the overlay expects it, with only known fields. */
function cleanLower(l, secs) {
  if (!l || !LOWERS.includes(l.type)) fail("BAD_GRAPHIC", "Unknown lower third.");
  const out = { type: l.type, token: token(), until: secs ? Date.now() + secs * 1000 : null };
  if (l.who === "striker" || l.who === "nonStriker") out.who = l.who;
  if (id(l.id)) out.id = l.id;
  if (l.type === "custom") {
    out.title = text(l.title, 60);
    out.text = text(l.text, 160);
    if (!out.title && !out.text) fail("BAD_GRAPHIC", "Type a title or some text first.");
  }
  return out;
}

/** A full-screen card as the overlay expects it. */
function cleanCard(c, secs) {
  if (!c || !CARDS.includes(c.type)) fail("BAD_GRAPHIC", "Unknown card.");
  const out = { type: c.type, token: token(), until: secs ? Date.now() + secs * 1000 : null };
  if (c.innings != null) out.innings = clamp(c.innings, 0, 9, 0) | 0;
  if (id(c.team)) out.team = c.team;
  if (c.group) out.group = text(c.group, 4);
  if (id(c.pom)) out.pom = c.pom;
  return out;
}

module.exports = function graphicsActions({ store, ticker, handle }) {
  // Changes only the fields given: { scorebug, brand, flashes, autoHide, lower, card }.
  // lower / card: null takes it off; an object puts it on air (replacing what was there).
  handle("graphics:set", (data) => {
    const g = plain(store.graphics.value);
    for (const k of ["scorebug", "brand", "flashes"]) if (data[k] != null) g[k] = !!data[k];
    if (data.autoHide) {
      g.autoHide = {
        lower: clamp(data.autoHide.lower ?? (g.autoHide || {}).lower, 0, 120, 8) | 0,
        card: clamp(data.autoHide.card ?? (g.autoHide || {}).card, 0, 300, 0) | 0,
      };
    }
    const ah = g.autoHide || {};
    if (data.lower !== undefined) g.lower = data.lower === null ? null : cleanLower(data.lower, ah.lower);
    if (data.card !== undefined) g.card = data.card === null ? null : cleanCard(data.card, ah.card);
    store.graphics.value = g;
    return { lower: g.lower, card: g.card };
  });

  handle("ticker:add", (data) => ticker.add(data, "console"));
  handle("ticker:remove", ({ id: itemId }) => ticker.remove(itemId));
  handle("ticker:next", ({ id: itemId }) => ticker.playNext(itemId));
  handle("ticker:mode", ({ id: itemId, mode }) => ticker.setMode(itemId, mode));
  handle("ticker:clear", () => ticker.clear());
  handle("ticker:set", (data) => ticker.configure(data));
  handle("ticker:preset:save", ({ text: t }) => ticker.savePreset(t));
  handle("ticker:preset:delete", ({ text: t }) => ticker.deletePreset(t));

  const hideTimers = {};
  store.graphics.on("change", (nv) => {
    for (const slot of ["lower", "card"]) {
      clearTimeout(hideTimers[slot]);
      const g = nv && nv[slot];
      if (g && g.until) {
        const tok = g.token;
        hideTimers[slot] = setTimeout(() => {
          const cur = store.graphics.value;
          if (cur[slot] && cur[slot].token === tok) store.graphics.value = { ...plain(cur), [slot]: null };
        }, Math.max(0, g.until - Date.now()));
      }
    }
  });
};
