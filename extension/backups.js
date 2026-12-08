"use strict";
/*
 * Backups. snapshot() is the whole tournament as one JSON object (teams, matches, settings,
 * designs); "Download a backup" saves it and "Restore" loads it back.
 *
 * The server also writes one to backups/ every 2 minutes while anything changes, and at every
 * innings break and result. The newest 200 files are kept.
 */
const fs = require("node:fs");
const path = require("node:path");
const { plain } = require("./util.js");

module.exports = function createBackups({ store, log }) {
  const dir = path.join(process.env.NODECG_ROOT || process.cwd(), "backups");

  function snapshot() {
    return {
      app: "asl-cricket", version: 1, exportedAt: new Date().toISOString(),
      teams: plain(store.teams.value), matches: plain(store.matches.value), tournament: plain(store.tournament.value),
      liveMatchId: store.liveMatchId.value, theme: plain(store.theme.value), themePresets: plain(store.themePresets.value),
    };
  }

  let dirty = false;
  function write(tag) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      fs.writeFileSync(path.join(dir, `asl-cricket-${stamp}-${tag}.json`), JSON.stringify(snapshot()));
      const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
      for (const f of files.slice(0, Math.max(0, files.length - 200))) fs.unlinkSync(path.join(dir, f));
      dirty = false;
    } catch (err) {
      log.warn("Backup failed: %s", err.message);
    }
  }

  let lastStatus = "";
  store.matches.on("change", () => {
    dirty = true;
    const v = store.live.value;
    const status = v && v.match ? `${v.match.id}:${v.status}:${(v.innings || []).length}` : "";
    if (status !== lastStatus && /break|completed|tied/.test(status)) {
      lastStatus = status;
      write("auto");
    }
  });
  setInterval(() => dirty && write("interval"), 120000).unref();

  return { snapshot, write };
};
