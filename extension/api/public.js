"use strict";
/*
 * The public JSON shapes of the HTTP API. These are a contract: other programs (screens,
 * websites, an AI commentary service) depend on them, so change them by adding fields, never
 * by renaming or removing. The internal views (views.js) can change freely; only this file
 * decides what goes out. docs/API.md documents every field.
 *
 * Images: uploaded files live under /assets/…, which needs a login when the dashboard login
 * is on. The API rewrites them to /asl-cricket/media/…, which is public, and makes them
 * absolute with `origin` so other websites can show them.
 */
module.exports = function createPublic({ store, views }) {
  const num = (n, d = 2) => (Number.isFinite(n) ? Number(n.toFixed(d)) : null);

  /** /assets/asl-cricket/logos/x.png → <origin>/asl-cricket/media/logos/x.png. https links stay. */
  const media = (url, origin = "") => {
    if (!url) return null;
    const m = /^\/assets\/asl-cricket\/([a-z]+)\/(.+)$/.exec(url);
    if (m) return `${origin}/asl-cricket/media/${m[1]}/${m[2]}`;
    return /^https:\/\//.test(url) ? url : null;
  };

  const team = (t, origin) =>
    t ? { id: t.id || null, name: t.name, short: t.short, group: t.group || null, colors: { primary: t.color, secondary: t.color2, text: t.text || "#FFFFFF" }, logo: media(t.logo, origin) } : null;
  const teamById = (id, origin) => (id ? team(views.team(id), origin) : null);

  const playerLite = (p, origin) => (p ? { id: p.id, name: p.name, short: p.short || p.name, photo: media(p.photo, origin) } : null);

  // ------------------------------------------------------------------ live
  /** What's on air now: the score, the batters, the bowler, the chase. Built from `air`. */
  function live(v, origin = "") {
    v = v || {};
    const c = v.cur;
    return {
      updatedAt: v.rev ? new Date(v.rev).toISOString() : null,
      tournament: v.tournament || null,
      match: v.match || null,
      status: v.match ? v.status || "scheduled" : "none",
      headline: v.headline || "",
      result: v.resultText || null,
      toss: v.tossText || null,
      teams: (v.teams || []).map((t) => team(t, origin)),
      innings: (v.innings || []).map((i) => ({
        no: i.no, team: i.batting, runs: i.runs, wickets: i.wickets, overs: i.overs, maxOvers: i.maxOvers,
        target: i.target ?? null, superOver: !!i.superOver, closed: !!i.closed,
      })),
      current: c
        ? {
          innings: c.no, battingTeam: c.batting, bowlingTeam: c.bowling,
          runs: c.runs, wickets: c.wickets, overs: c.overs, balls: c.balls, maxOvers: c.maxOvers,
          runRate: num(c.crr), target: c.target ?? null, need: c.need ?? null, ballsLeft: c.ballsLeft ?? null,
          requiredRate: num(c.rrr), projected: c.projected ?? null,
          thisOver: (c.thisOver ? c.thisOver.balls : []).map((b) => ({ label: b.label, kind: b.kind })), // kind: dot, run, four, six, wicket, extra
          recent: (c.recent || []).map((b) => ({ label: b.label, kind: b.kind })),
          freeHit: !!v.freeHit, closed: !!c.closed,
        }
        : null,
      batters: [v.striker, v.nonStriker].filter(Boolean).map((b) => ({
        ...playerLite(b, origin), runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes, strikeRate: num(b.sr, 1), onStrike: !!b.onStrike,
      })),
      bowler: v.bowler
        ? { ...playerLite(v.bowler, origin), overs: v.bowler.overs, maidens: v.bowler.maidens, runs: v.bowler.runs, wickets: v.bowler.wickets, economy: num(v.bowler.econ) }
        : null,
      partnership: v.partnership && c ? { runs: v.partnership.runs, balls: v.partnership.balls } : null,
    };
  }

  // ------------------------------------------------------------------ matches
  function matchRow(m, origin = "") {
    const r = views.matchRow(m);
    return { ...r, teams: r.teams.map((t) => ({ ...team(t, origin), id: t.id })) };
  }

  /** One match with full scorecards. */
  function matchDetail(m, origin = "") {
    const row = matchRow(m, origin);
    const v = views.liveView(m.id);
    return {
      ...row,
      toss: v.tossText || null,
      headline: v.headline || "",
      rules: v.rules || { overs: (m.rules || {}).oversPerInnings },
      innings: (v.innings || []).map((i) => ({
        no: i.no, team: i.batting, bowlingTeam: i.bowling, superOver: !!i.superOver,
        runs: i.runs, wickets: i.wickets, overs: i.overs, maxOvers: i.maxOvers, target: i.target ?? null, closed: !!i.closed,
        runRate: num(i.crr),
        extras: { total: i.extrasTotal, wides: i.extras.wd, noBalls: i.extras.nb, byes: i.extras.b, legByes: i.extras.lb, penalty: i.extras.pen },
        batting: i.bat.map((b) => ({ ...playerLite(b, origin), runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes, strikeRate: num(b.sr, 1), out: b.out, how: b.how, atCrease: b.atCrease, onStrike: b.onStrike })),
        didNotBat: i.dnb.map((p) => playerLite(p, origin)),
        bowling: i.bowl.map((b) => ({ ...playerLite(b, origin), overs: b.overs, maidens: b.maidens, runs: b.runs, wickets: b.wickets, economy: num(b.econ), wides: b.wides, noBalls: b.noballs, dots: b.dots })),
        fallOfWickets: i.fow.map((f) => ({ wicket: f.n, runs: f.runs, overs: f.overs, batter: { id: f.id, name: f.name } })),
        perOver: i.overs_.map((o) => ({ over: o.no, runs: o.runs, wickets: o.wickets })),
      })),
    };
  }

  // ------------------------------------------------------------------ teams
  function teamDetail(t, origin = "") {
    return {
      ...team(t, origin),
      players: (t.players || []).filter((p) => !p.inactive).map((p) => ({
        id: p.id, name: p.name, short: p.short || p.name, number: p.number || null, role: p.role || null,
        captain: !!p.captain, keeper: !!p.keeper, photo: media(p.photo, origin),
      })),
    };
  }

  // ------------------------------------------------------------------ tables and stats
  function standings(origin = "") {
    const groups = store.standings.value || {};
    return {
      points: { win: 2, tie: 1, noResult: 1, ...((store.tournament.value || {}).points || {}) },
      groups: Object.keys(groups).sort().map((name) => ({
        name,
        rows: groups[name].map((r, i) => ({
          position: i + 1, team: teamById(r.team, origin), played: r.p, won: r.w, lost: r.l, tied: r.t, noResult: r.nr,
          points: r.pts, netRunRate: num(r.nrr, 3), form: r.form || [],
        })),
      })),
    };
  }

  function leaders(origin = "") {
    const s = store.stats.value || {};
    const L = s.leaders || {};
    const who = (id) => {
      const p = views.player(id);
      return { ...playerLite(p, origin), team: p && p.team ? teamById(p.team, origin) : null };
    };
    return {
      runs: (L.runs || []).map((r) => ({ player: who(r.id), runs: r.runs, balls: r.balls, innings: r.inns, notOuts: r.notOuts, highest: r.hs, highestNotOut: !!r.hsNotOut, fours: r.fours, sixes: r.sixes })),
      wickets: (L.wkts || []).map((r) => ({ player: who(r.id), wickets: r.wickets, runs: r.runs, balls: r.balls, maidens: r.maidens, best: r.best ? `${r.best.w}-${r.best.r}` : null })),
      sixes: (L.sixes || []).map((r) => ({ player: who(r.id), sixes: r.sixes })),
    };
  }

  function playerDetail(id, origin = "") {
    const p = views.player(id);
    if (!p || p.name === "Unknown player") return null;
    const s = store.stats.value || {};
    const bat = (s.bat || {})[id] || null;
    const bowl = (s.bowl || {})[id] || null;
    return {
      ...playerLite(p, origin), number: p.number || null, role: p.role || null, captain: p.captain, keeper: p.keeper,
      team: teamById(p.team, origin),
      batting: bat ? { matches: bat.matches, innings: bat.inns, notOuts: bat.notOuts, runs: bat.runs, balls: bat.balls, highest: bat.hs, highestNotOut: !!bat.hsNotOut, fours: bat.fours, sixes: bat.sixes } : null,
      bowling: bowl ? { matches: bowl.matches, balls: bowl.balls, runs: bowl.runs, wickets: bowl.wickets, maidens: bowl.maidens, best: bowl.best ? `${bowl.best.w}-${bowl.best.r}` : null } : null,
    };
  }

  // ------------------------------------------------------------------ look and ticker
  function theme(origin = "") {
    const t = store.theme.value || {};
    return {
      name: t.name, colors: t.colors, fonts: t.fonts, uppercase: t.uppercase, radius: t.radius,
      brand: { title: (t.brand || {}).title || "", subtitle: (t.brand || {}).subtitle || "", logo: media((t.brand || {}).logo, origin) },
    };
  }

  function ticker() {
    const tk = store.ticker.value || {};
    const item = (it) => ({ id: it.id, text: it.text, mode: it.mode, source: it.source, addedAt: new Date(it.addedAt).toISOString(), expiresAt: it.expiresAt ? new Date(it.expiresAt).toISOString() : null });
    return {
      on: !!tk.on, speed: tk.speed,
      now: tk.now ? { id: tk.now.id, text: tk.now.text, mode: tk.now.mode, source: tk.now.source, startedAt: new Date(tk.now.startedAt).toISOString() } : null,
      queue: (tk.items || []).map(item),
    };
  }

  function tournament() {
    const t = store.tournament.value || {};
    return { name: t.name || "", fullName: t.fullName || "", host: t.host || "", venue: t.venue || "", date: t.date || "", liveMatchId: store.liveMatchId.value || null };
  }

  return { media, live, matchRow, matchDetail, teamDetail, team, standings, leaders, playerDetail, theme, ticker, tournament };
};
