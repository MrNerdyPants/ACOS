"use strict";
/*
 * The ticker: a queue of short messages that crawl along the bottom of the overlay.
 *
 * How it plays (the whole model):
 *   - `items` is the queue, in play order. New messages join at the back, or at the front
 *     with "play next".
 *   - The server takes the first item and puts it in `now`: that's the one starting to crawl.
 *       mode "loop"  the item goes to the back of the queue and comes round again
 *       mode "once"  the item plays once and is gone
 *   - After the item has fully entered the bar (plus a gap), the server takes the next one,
 *     so messages follow each other like a news ticker.
 *   - When the queue is empty and the last message has crawled off, the bar slides away.
 *     Ticker off hides the bar at once and keeps the queue for later.
 *   - An item can expire (expiresAt): if it hasn't played by then, it's dropped. Useful for
 *     commentary that's only worth showing for a minute.
 *
 * The server keeps the clock, so every copy of the overlay (main PC, backup PC, preview)
 * shows the same message at the same time. The overlay only animates what `now` says.
 *
 * The On air panel and the HTTP API both use the functions below, so they behave the same.
 */
const { plain, clamp, oneLine, fail, newId } = require("./util.js");

const MAX_ITEMS = 100;
const MAX_TEXT = 300;
const GAP_PX = 120; // space between two messages
const CHAR_PX = 14; // a generous guess at the width of one character on the 26 px ticker font
const SPEEDS = { slow: 100, normal: 150, fast: 220 };

/** How long an item holds the start of the bar before the next one may follow, in ms. */
const slotMs = (text, speed) => Math.round(((text.length * CHAR_PX + GAP_PX) / speed) * 1000);

module.exports = function createTicker({ store, log }) {
  const rep = store.ticker;
  let timer = null;

  const state = () => rep.value;
  /** Applies a change to a copy of the ticker state and saves it in one write. */
  function update(change) {
    const next = plain(rep.value);
    const result = change(next);
    rep.value = next;
    return result;
  }

  function cleanItem(input, source) {
    const textIn = oneLine(input && input.text, MAX_TEXT + 1);
    if (!textIn) fail("NO_TEXT", "The ticker message is empty.");
    if (textIn.length > MAX_TEXT) fail("TOO_LONG", `A ticker message can have at most ${MAX_TEXT} characters.`);
    const mode = input.mode == null ? "once" : input.mode;
    if (mode !== "once" && mode !== "loop") fail("BAD_MODE", 'mode must be "once" or "loop".');
    const expiresIn = input.expiresIn == null || input.expiresIn === "" ? null : clamp(input.expiresIn, 5, 86400, null);
    return {
      id: newId("tk"), text: textIn, mode, source: oneLine(source, 40) || "console",
      addedAt: Date.now(), expiresAt: expiresIn ? Date.now() + expiresIn * 1000 : null,
    };
  }

  // ------------------------------------------------------------------ playback clock
  const alive = (it, now) => !it.expiresAt || it.expiresAt > now;

  /** Starts the next item (or stops when there is none). Called by the timer and after changes. */
  function advance() {
    clearTimeout(timer);
    timer = null;
    update((tk) => {
      const now = Date.now();
      tk.items = tk.items.filter((it) => alive(it, now));
      if (!tk.on || !tk.items.length) {
        tk.now = null;
        return;
      }
      const it = tk.items.shift();
      if (it.mode === "loop") tk.items.push(it);
      const ms = slotMs(it.text, tk.speed);
      tk.now = { id: it.id, text: it.text, mode: it.mode, source: it.source, playId: newId("play"), startedAt: now, slotMs: ms };
    });
    const tk = state();
    if (tk.now) timer = setTimeout(advance, tk.now.slotMs);
  }

  /** If nothing is playing but something could, start now. */
  function kick() {
    const tk = state();
    if (tk.on && !tk.now && tk.items.length) advance();
  }

  // ------------------------------------------------------------------ actions
  /**
   * Adds a message. input: { text, mode: "once" | "loop", next: bool, expiresIn: seconds }.
   * `source` says who added it: "console" or "api:<key name>".
   */
  function add(input, source = "console") {
    const item = cleanItem(input || {}, source);
    update((tk) => {
      if (tk.items.length >= MAX_ITEMS) fail("QUEUE_FULL", `The ticker queue is full (${MAX_ITEMS} messages). Remove some first.`, 409);
      if (input.next) tk.items.unshift(item);
      else tk.items.push(item);
    });
    kick();
    return item;
  }

  /** Removes a message from the queue. If it's crawling now, it finishes crossing and doesn't come back. */
  function remove(id, { source } = {}) {
    let found = false;
    update((tk) => {
      const before = tk.items.length;
      tk.items = tk.items.filter((it) => !(it.id === id && (!source || it.source === source)));
      found = tk.items.length !== before || (tk.now && tk.now.id === id && (!source || tk.now.source === source));
    });
    if (!found) fail("NO_ITEM", "That ticker message isn't in the queue.", 404);
  }

  /** Empties the queue: everything, or only the messages from one source. */
  function clear({ source } = {}) {
    let removed = 0;
    update((tk) => {
      const before = tk.items.length;
      tk.items = source ? tk.items.filter((it) => it.source !== source) : [];
      removed = before - tk.items.length;
    });
    return { removed };
  }

  /** Moves a queued message to the front so it plays next. */
  function playNext(id) {
    update((tk) => {
      const i = tk.items.findIndex((it) => it.id === id);
      if (i < 0) fail("NO_ITEM", "That ticker message isn't in the queue.", 404);
      tk.items.unshift(tk.items.splice(i, 1)[0]);
    });
  }

  /** Changes a queued message's mode ("once" or "loop"). */
  function setMode(id, mode) {
    if (mode !== "once" && mode !== "loop") fail("BAD_MODE", 'mode must be "once" or "loop".');
    update((tk) => {
      const it = tk.items.find((x) => x.id === id);
      if (!it) fail("NO_ITEM", "That ticker message isn't in the queue.", 404);
      it.mode = mode;
    });
  }

  /** Ticker on or off, and the crawl speed ("slow", "normal", "fast" or pixels per second). */
  function configure({ on, speed } = {}) {
    update((tk) => {
      if (on != null) tk.on = !!on;
      if (speed != null) tk.speed = SPEEDS[speed] || clamp(speed, 60, 400, tk.speed);
      if (!tk.on) tk.now = null;
    });
    if (state().on) kick();
    else {
      clearTimeout(timer);
      timer = null;
    }
  }

  function savePreset(textIn) {
    const t = oneLine(textIn, MAX_TEXT);
    if (!t) fail("NO_TEXT", "Type the message first.");
    update((tk) => {
      tk.presets = [t, ...tk.presets.filter((p) => p !== t)].slice(0, 20);
    });
  }
  function deletePreset(textIn) {
    update((tk) => {
      tk.presets = tk.presets.filter((p) => p !== textIn);
    });
  }

  // After a restart, start the queue again from the front.
  update((tk) => {
    tk.now = null;
  });
  kick();
  log.debug && log.debug("Ticker ready: %d messages queued", state().items.length);

  return { state, add, remove, clear, playNext, setMode, configure, savePreset, deletePreset, MAX_ITEMS, MAX_TEXT, SPEEDS };
};

module.exports.slotMs = slotMs;
