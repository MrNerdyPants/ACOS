"use strict";
/*
 * Teams and squads. A player who has batted, bowled or fielded is never deleted (only marked
 * inactive), so old scorecards keep their names.
 *
 * Team managers (managers.js) change their own squads on the team page; the editor invites
 * them, and approves or sends back what they submit (team:invite, team:approve, …). An
 * approval goes through the same checks as the editor's own team:save.
 */
const { plain, text, newId, HEX, fail } = require("../util.js");

const ROLES = ["bat", "bowl", "all", "wk", ""];

/** Only uploaded assets or https links are accepted as images. */
const asset = (v) => {
  const s = text(v, 400);
  return /^(\/assets\/|https:\/\/)/.test(s) ? s : "";
};

module.exports = function teamActions({ store, handle, managers }) {
  const { teams, matches } = store;

  function usedPlayerIds() {
    const used = new Set();
    for (const m of matches.value || []) {
      for (const ev of m.events || []) {
        for (const k of ["striker", "nonStriker", "bowler", "batter"]) if (ev[k]) used.add(ev[k]);
        if (ev.wicket && ev.wicket.fielder) used.add(ev.wicket.fielder);
      }
    }
    return used;
  }

  function saveTeam(data) {
    const list = teams.value;
    const existing = data.id ? list.find((t) => t.id === data.id) : null;
    const name = text(data.name, 40);
    if (!name) fail("BAD_TEAM", "The team needs a name.");
    const short = text(data.short, 5).toUpperCase();
    if (short.length < 2) fail("BAD_TEAM", "The short name needs 2 to 5 letters (it's shown on the scorebug).");
    if (list.some((t) => t.id !== data.id && t.short === short)) fail("BAD_TEAM", `Another team already uses ${short}.`);
    if (!Array.isArray(data.players)) data.players = existing ? plain(existing.players) : [];
    if (data.players.length > 40) fail("BAD_TEAM", "A squad can have at most 40 players.");
    const seen = new Set();
    const players = data.players.map((p) => {
      const pname = text(p.name, 40);
      if (!pname) fail("BAD_PLAYER", "Every player needs a name.");
      const pid = typeof p.id === "string" && /^p_[0-9a-f]{10}$/.test(p.id) && !seen.has(p.id) ? p.id : newId("p");
      seen.add(pid);
      return {
        id: pid, name: pname, short: text(p.short, 20), number: text(String(p.number ?? ""), 3),
        role: ROLES.includes(p.role) ? p.role : "", photo: asset(p.photo),
        captain: !!p.captain, keeper: !!p.keeper, inactive: !!p.inactive,
      };
    });
    if (existing) {
      const used = usedPlayerIds();
      for (const old of existing.players || []) {
        if (!seen.has(old.id) && used.has(old.id)) players.push({ ...plain(old), inactive: true });
      }
    }
    const team = {
      id: existing ? existing.id : text(data.newId, 12).replace(/[^\w-]/g, "") || newId("t"),
      name, short,
      group: text(data.group, 4),
      color: HEX.test(data.color) ? data.color : "#0B4EA2",
      color2: HEX.test(data.color2) ? data.color2 : "#4DB848",
      text: HEX.test(data.text) ? data.text : "#FFFFFF",
      logo: asset(data.logo),
      players,
    };
    if (!existing && list.some((t) => t.id === team.id)) team.id = newId("t");
    if (existing) Object.assign(existing, team);
    else list.push(team);
    return { id: team.id, players: players.map((p) => p.id) };
  }
  handle("team:save", (data) => saveTeam(data));

  handle("team:delete", ({ id }) => {
    const i = teams.value.findIndex((t) => t.id === id);
    if (i < 0) fail("NO_TEAM", "That team doesn't exist.");
    if (matches.value.some((m) => m.events.length && m.teams.includes(id))) fail("LOCKED", "This team has played. Its results would lose their names, so it can't be deleted.");
    for (const m of matches.value) {
      if (m.teams.includes(id)) m.teams = m.teams.map((t) => (t === id ? null : t));
    }
    teams.value.splice(i, 1);
    if (managers) managers.forget(id);
  });

  // ---- team managers: invite, cancel, approve, send back (editor and admin)
  handle("team:invite", ({ id }, { by }) => managers.invite(id, by));
  handle("team:cancelAccess", ({ id }, { by }) => managers.cancelAccess(id, by));
  handle("team:sendBack", ({ id, note }, { by }) => managers.sendBack(id, note, by));
  handle("team:approve", ({ id }, { by }) => {
    const plan = managers.approvalPlan(id);
    const t = plan.team;
    // Name, code, group and colours stay as the editor set them; the manager's squad and logo replace the rest.
    const saved = saveTeam({ id: t.id, name: t.name, short: t.short, group: t.group, color: t.color, color2: t.color2, text: t.text, logo: plan.logo, players: plan.players });
    managers.publish(id, plan, by);
    return saved;
  });
  handle("team:managers", () => ({ history: managers.history(30), deadline: new Date(managers.deadline()).toISOString(), open: managers.isOpen() }));
};
