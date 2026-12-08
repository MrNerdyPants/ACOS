"use strict";
/*
 * Backup & settings panel: download and restore a backup, sample squads, reset the
 * tournament, and API keys for programs that write through the HTTP API.
 */
const E = require("../../shared/engine.js");
const Themes = require("../../shared/themes.js");
const seed = require("../seed.js");
const { newId, fail } = require("../util.js");

module.exports = function dataActions({ store, backups, apiKeys, handle }) {
  handle("data:export", () => backups.snapshot());

  handle("data:import", ({ data }) => {
    if (!data || data.app !== "asl-cricket" || !Array.isArray(data.teams) || !Array.isArray(data.matches)) {
      fail("BAD_BACKUP", "That file isn't an ASL cricket backup.");
    }
    for (const m of data.matches) {
      if (!m || typeof m.id !== "string" || !Array.isArray(m.events) || !Array.isArray(m.teams)) fail("BAD_BACKUP", "A match in the backup is damaged.");
      if (m.teams[0] && m.teams[1] && m.events.length) {
        try {
          E.compute(m);
        } catch (err) {
          fail("BAD_BACKUP", `${m.title || m.id} doesn't replay: ${err.message}`);
        }
      }
    }
    store.teams.value = data.teams;
    store.matches.value = data.matches;
    if (data.tournament) store.tournament.value = data.tournament;
    if (data.theme) store.theme.value = Themes.normalize(data.theme);
    if (Array.isArray(data.themePresets)) store.themePresets.value = data.themePresets.map(Themes.normalize);
    store.liveMatchId.value = data.liveMatchId || null;
    return { teams: data.teams.length, matches: data.matches.length };
  });

  handle("data:sampleSquads", () => {
    let n = 0;
    store.teams.value.forEach((t, i) => {
      if (!t.players || !t.players.length) {
        t.players = seed.sampleSquad(i, newId);
        n += 1;
      }
    });
    return { teams: n };
  });

  handle("data:resetTournament", ({ confirm }) => {
    if (confirm !== "RESET") fail("CONFIRM", "Type RESET to confirm.");
    store.teams.value = seed.teams();
    store.matches.value = seed.matches();
    store.tournament.value = seed.tournament();
    store.liveMatchId.value = "M01";
  });

  // The secret is returned once, to the panel that asked; only a hash is stored.
  handle("apikey:create", ({ name }) => apiKeys.create(name));
  handle("apikey:revoke", ({ id }) => apiKeys.revoke(id));
};
