"use strict";
/*
 * The on-air look. The Design studio edits `themeDraft`; "Apply to air" copies it to `theme`,
 * which the overlay follows. Themes.normalize() checks and clamps every value, so a
 * half-finished design can't break the graphics.
 */
const Themes = require("../../shared/themes.js");
const { plain, text, fail } = require("../util.js");

module.exports = function designActions({ store, handle }) {
  const { theme, themeDraft, themePresets } = store;

  handle("theme:apply", (data) => {
    theme.value = Themes.normalize(data.theme);
    // Live editing already keeps the draft in step; writing it here too would race the panel.
    if (data.syncDraft !== false) themeDraft.value = plain(theme.value);
  });
  handle("theme:draft", (data) => {
    themeDraft.value = Themes.normalize(data.theme);
  });
  handle("theme:revertDraft", () => {
    themeDraft.value = plain(theme.value);
  });
  handle("preset:save", (data) => {
    const t = Themes.normalize({ ...data.theme, name: text(data.name, 40) || "My design" });
    const list = themePresets.value;
    const i = list.findIndex((p) => p.name === t.name);
    if (i < 0 && list.length >= 60) fail("TOO_MANY", "Delete some saved designs first (60 at most).");
    if (i >= 0) list[i] = t;
    else list.push(t);
  });
  handle("preset:delete", ({ name }) => {
    const i = themePresets.value.findIndex((p) => p.name === name);
    if (i >= 0) themePresets.value.splice(i, 1);
  });
};
