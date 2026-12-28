"use strict";
/*
 * Roles: who may open which dashboard panel and run which action.
 *
 * Each role is a NodeCG login whose username is the role's name (admin, scorer, presenter,
 * editor). Passwords are first set with `npm run setup` (scripts/setup.mjs) and stored only as
 * hashes in cfg/nodecg.json. Everyone can change their own password in the Your account tab; the
 * admin can reset anyone else's (extension/accounts.js). When the login is off (local
 * development), everyone is admin.
 *
 * The server checks every action against this table (api/index.js → POST /asl-cricket/actions/…),
 * so hiding a button is never the only protection. Panels also ask GET /asl-cricket/me and show
 * a "not for your role" screen instead of controls they can't use.
 *
 * To change what a role can do, edit ROLES below. Action names are listed in extension/actions/*.js;
 * "area:*" means every action in that area. "account:manage" (seeing every account and resetting
 * passwords) isn't an action; only "*" (the admin) includes it.
 */

const ROLES = {
  admin: {
    label: "Admin",
    about: "Everything, including backups, reset, API keys and resetting passwords.",
    panels: ["*"],
    actions: ["*"],
  },
  scorer: {
    label: "Scorer",
    about: "Scores the match: balls, toss, next match, air delay.",
    panels: ["scorer", "tournament", "account"],
    actions: ["score", "score:*", "air:flush", "settings:set", "match:save", "match:setLive"],
  },
  presenter: {
    label: "Presenter",
    about: "Runs the graphics on air: lower thirds, cards, ticker.",
    panels: ["onair", "tournament", "account"],
    actions: ["graphics:*", "ticker:*"],
  },
  editor: {
    label: "Editor",
    about: "Prepares the event: matches, teams and squads, the on-air design.",
    panels: ["matches", "teams", "design", "tournament", "account"],
    actions: ["match:*", "tournament:*", "team:*", "theme:*", "preset:*"],
  },
};

// Accounts made by the first version of setup (one shared login) keep full access.
const LEGACY_ADMIN = ["asl"];

const matches = (patterns, name) => patterns.some((p) => p === "*" || p === name || (p.endsWith(":*") && name.startsWith(p.slice(0, -1))));

/** The role of the person making a request: a role name, or null when they're not signed in. */
function roleOf(req, loginEnabled) {
  if (!loginEnabled) return "admin";
  const user = req.user && req.user.name;
  if (!user) return null;
  if (ROLES[user]) return user;
  if (LEGACY_ADMIN.includes(user)) return "admin";
  return null;
}

const can = (role, action) => !!(role && ROLES[role] && matches(ROLES[role].actions, action));
const canOpen = (role, panel) => !!(role && ROLES[role] && matches(ROLES[role].panels, panel));

/** Who can run an action, in words: "the Editor or Admin role". */
function whoCan(action) {
  const names = Object.values(ROLES).filter((r) => matches(r.actions, action)).map((r) => r.label);
  return names.length > 1 ? `the ${names.slice(0, -1).join(", ")} or ${names[names.length - 1]} role` : `the ${names[0]} role`;
}

module.exports = { ROLES, roleOf, can, canOpen, whoCan };
