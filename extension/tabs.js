"use strict";
/*
 * Dashboard tabs: each role sees only its own.
 *
 * NodeCG builds one dashboard page for everyone, with every bundle's tabs, and opens it on the
 * first tab in alphabetical order (Design studio). The scorer and presenter used to land there and
 * see "This screen isn't for your role". NodeCG has no setting for this, so ACOS trims the tabs
 * and panels in the page as NodeCG sends it, for the person signed in:
 *
 *   - only the panels in their role's list (roles.js → ROLES[role].panels), and only the tabs
 *     that still have a panel;
 *   - in the order of that list, so the first one opens: Scorer for the scorer, On air for the
 *     presenter, Matches for the editor;
 *   - the admin, and everyone when the login is off (local development), get every tab, as before.
 *
 * This tidies the page; it isn't the protection. The server still checks every action against
 * roles.js, and a panel opened directly by its address still shows "not for your role". NodeCG's
 * own icons (Graphics, Mixer, Assets, Settings) are built into its page and stay for every role.
 *
 * How: NodeCG renders its dashboard template with res.render("…/dashboard.tmpl", context). ACOS
 * wraps res.render in NodeCG's copy of Express and passes a trimmed copy of that context. If
 * NodeCG changes how it builds the page, nothing breaks: everyone simply sees every tab again.
 */
const { createRequire } = require("node:module");
const { ROLES, canOpen } = require("./roles.js");

const routeOf = (panel) => (panel.fullbleed ? `fullbleed/${panel.name}` : panel.workspace === "default" ? "" : `workspace/${panel.workspace}`);

/**
 * The dashboard context for one role: NodeCG's context with only that role's panels and tabs.
 * Returns the context unchanged for the admin, an unknown role, or a shape it doesn't recognise.
 */
function tabsFor(context, role, bundleName) {
  if (!role || !ROLES[role] || ROLES[role].panels.includes("*")) return context;
  if (!context || !Array.isArray(context.workspaces) || !Array.isArray(context.bundles)) return context;
  const order = ROLES[role].panels;
  const rank = new Map(); // tab route → position of its first panel in the role's list
  const bundles = context.bundles.map((bundle) => {
    if (bundle.name !== bundleName || !bundle.dashboard || !Array.isArray(bundle.dashboard.panels)) return bundle;
    const panels = bundle.dashboard.panels.filter((p) => canOpen(role, p.name));
    for (const p of panels) {
      if (p.dialog) continue;
      const at = order.indexOf(p.name);
      const route = routeOf(p);
      rank.set(route, Math.min(rank.has(route) ? rank.get(route) : Infinity, at < 0 ? Infinity : at));
    }
    return { ...bundle, dashboard: { ...bundle.dashboard, panels } };
  });
  // Tabs from other bundles (ACOS normally runs alone) stay, after the role's own.
  for (const b of bundles) {
    if (b.name === bundleName || !b.dashboard || !Array.isArray(b.dashboard.panels)) continue;
    for (const p of b.dashboard.panels) if (!p.dialog && !rank.has(routeOf(p))) rank.set(routeOf(p), Infinity);
  }
  const workspaces = context.workspaces
    .map((w, i) => ({ w, i }))
    .filter(({ w }) => rank.has(w.route))
    .sort((a, b) => rank.get(a.w.route) - rank.get(b.w.route) || a.i - b.i)
    .map(({ w }) => w);
  if (!workspaces.length) return context; // never send a dashboard with no tabs: NodeCG's page needs one
  return { ...context, bundles, workspaces };
}

let current = null; // the running extension's settings; tests start several

/**
 * Wraps res.render in NodeCG's Express so the dashboard page is trimmed for each person.
 * roleOf(req) gives the signed-in role. Returns false if NodeCG's Express can't be found.
 */
function installTabFilter({ bundleName, roleOf, log }) {
  let express;
  try {
    express = createRequire(require.resolve("nodecg"))("express");
  } catch (err) {
    log.warn("Dashboard tabs: NodeCG's Express not found, so every role sees every tab (%s)", err.message);
    return false;
  }
  current = { bundleName, roleOf, log };
  const response = express.response;
  if (response.render.acosTabs) return true;
  const render = response.render;
  function renderWithRoleTabs(view, options, callback) {
    if (current && typeof view === "string" && /dashboard\.tmpl$/.test(view) && options && typeof options === "object") {
      try {
        options = tabsFor(options, current.roleOf(this.req), current.bundleName);
      } catch (err) {
        current.log.error("Dashboard tabs: couldn't trim the tabs, showing them all: %s", err.message);
      }
    }
    return render.call(this, view, options, callback);
  }
  renderWithRoleTabs.acosTabs = true;
  response.render = renderWithRoleTabs;
  return true;
}

module.exports = { tabsFor, installTabFilter };
