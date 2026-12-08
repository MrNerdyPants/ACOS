"use strict";
/*
 * On-air graphics that the server looks after:
 *
 *   - the ticker queue (the On air panel's Ticker card calls these; the HTTP API calls the
 *     same functions in ticker.js, so both behave the same)
 *   - auto-hide: lower thirds and cards come off after the time set on the On air panel. The
 *     server owns the timer, so every copy of the overlay takes the graphic off together.
 *
 * Lower thirds and cards themselves are switched by the On air panel writing `graphics`.
 */
module.exports = function graphicsActions({ store, ticker, handle }) {
  handle("ticker:add", (data) => ticker.add(data, "console"));
  handle("ticker:remove", ({ id }) => ticker.remove(id));
  handle("ticker:next", ({ id }) => ticker.playNext(id));
  handle("ticker:mode", ({ id, mode }) => ticker.setMode(id, mode));
  handle("ticker:clear", () => ticker.clear());
  handle("ticker:set", (data) => ticker.configure(data));
  handle("ticker:preset:save", ({ text }) => ticker.savePreset(text));
  handle("ticker:preset:delete", ({ text }) => ticker.deletePreset(text));

  const hideTimers = {};
  store.graphics.on("change", (nv) => {
    for (const slot of ["lower", "card"]) {
      clearTimeout(hideTimers[slot]);
      const g = nv && nv[slot];
      if (g && g.until) {
        const token = g.token;
        hideTimers[slot] = setTimeout(() => {
          if (store.graphics.value[slot] && store.graphics.value[slot].token === token) store.graphics.value[slot] = null;
        }, Math.max(0, g.until - Date.now()));
      }
    }
  });
};
