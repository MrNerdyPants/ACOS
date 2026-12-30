/* Scorer console. Built like a TV scoring keypad: one key per delivery for the common cases,
   two for extras, a numbered wicket flow, and every entry checked by the engine on the server
   before it is stored. Keypresses are queued, so fast entry never races itself, and the
   expected ball count goes with each entry, so two devices can't score the same ball twice. */
"use strict";
const Eng = window.CricketEngine;

let extra = null; // "wd" | "nb" | "b" | "lb"
let nbBye = null; // no-ball runs that were byes or leg-byes
let ran = false; // an all-run four or six (not a boundary)
let wk = null; // wicket flow
let forced = null; // "bowler" when the scorer asks to change bowler mid-over
let knownSeq = null;
let lastRev = null;
let lastPress = { key: "", at: 0 };
let queue = Promise.resolve();
const choiceKeys = new Map();

const V = () => (R.live && R.live.value) || {};
const liveMatch = () => ((R.matches && R.matches.value) || []).find((m) => m.id === (R.liveMatchId && R.liveMatchId.value)) || null;

useReplicants(["live", "air", "matches", "liveMatchId", "teams", "settings"], render);

// ------------------------------------------------------------------ sending
function enqueue(fn) {
  queue = queue.then(fn).catch(() => {});
  return queue;
}
function record(event, opts = {}) {
  return enqueue(async () => {
    const v = V();
    if (!v.match) return;
    const res = await send("score", { matchId: v.match.id, event, expectSeq: opts.noGuard ? undefined : knownSeq ?? v.seq });
    knownSeq = res.seq;
    hint("");
  });
}
function undo() {
  enqueue(async () => {
    const v = V();
    if (!v.match) return;
    const res = await send("score:undo", { matchId: v.match.id, expectSeq: knownSeq ?? v.seq });
    knownSeq = res.seq;
    hint("Undone.");
  });
}

// ------------------------------------------------------------------ entry
const canBall = () => V().needs && V().needs.what === "ball" && !forced;
function explainNeeds() {
  const n = V().needs;
  if (!V().match) return hint("No live match.");
  if (!n) return hint("The match is over. Undo the last entry to keep scoring.");
  const say = { openers: "Pick the openers first.", batter: "Pick the next batter first (1–9).", bowler: "Pick the bowler first (1–9).", tie: "It's a tie: start a super over or accept the tie." };
  hint(say[n.what] || "Finish the step above first.");
}
function toggleExtra(x) {
  if (!canBall()) return explainNeeds();
  if ((x === "b" || x === "lb") && extra === "nb") nbBye = nbBye === x ? null : x;
  else if (x === "ran") ran = !ran;
  else {
    extra = extra === x ? null : x;
    nbBye = null;
  }
  drawMods();
}
function clearMods() {
  extra = null;
  nbBye = null;
  ran = false;
  drawMods();
}
function enterRuns(runs) {
  if (!canBall()) return explainNeeds();
  const sig = `${extra}|${nbBye}|${ran}|${runs}`;
  const now = performance.now();
  if (sig === lastPress.key && now - lastPress.at < 350) return hint("Double press ignored.");
  lastPress = { key: sig, at: now };
  if ((extra === "b" || extra === "lb") && runs === 0) return hint("Byes need at least one run.");
  const ev = { t: "ball", runs };
  if (extra) ev.extra = extra;
  if (extra === "nb" && nbBye) ev.nbRuns = nbBye;
  if ((runs === 4 || runs === 6) && !ran) ev.boundary = true;
  clearMods();
  record(ev);
}

// ------------------------------------------------------------------ wicket flow
const KINDS = [["bowled", "Bowled"], ["caught", "Caught"], ["lbw", "LBW"], ["run out", "Run out"], ["stumped", "Stumped"], ["hit wicket", "Hit wicket"], ["obstructing the field", "Obstructing"]];
function kindAllowed(kind) {
  const r = Eng.DISMISSALS[kind];
  if (extra === "wd" && !r.onWide) return false;
  if (extra === "nb" && !r.onNoBall) return false;
  if (V().freeHit && !r.onFreeHit) return false;
  return true;
}
function startWicket() {
  if (!canBall()) return explainNeeds();
  wk = { step: "kind", runs: 0, who: "striker", fielder: null };
  render();
}
function pickKind(kind) {
  wk.kind = kind;
  const r = Eng.DISMISSALS[kind];
  if (r.either) wk.step = "who";
  else if (r.fielder) wk.step = "fielder";
  else return commitWicket();
  render();
}
function commitWicket() {
  const ev = { t: "ball", runs: wk.runs || 0, wicket: { kind: wk.kind, who: wk.who } };
  if (wk.fielder) ev.wicket.fielder = wk.fielder;
  if (extra) ev.extra = extra;
  if (extra === "nb" && nbBye) ev.nbRuns = nbBye;
  wk = null;
  clearMods();
  record(ev);
  render();
}
function fielderOrder() {
  const v = V();
  const team = v.cur && v.cur.bowlingTeam && v.cur.bowlingTeam.id;
  const squad = (v.squads && v.squads[team]) || [];
  const bowler = v.bowler && v.bowler.id;
  const keeper = squad.find((id) => (playerById(id) || {}).keeper);
  const first = wk.kind === "stumped" ? [keeper, bowler] : wk.kind === "caught" ? [bowler, keeper] : [keeper, bowler];
  return [...new Set([...first.filter(Boolean), ...squad])];
}

// ------------------------------------------------------------------ rendering
function hint(text) {
  $("#hint").textContent = text;
}

function render() {
  const v = V();
  if (v.rev !== lastRev) {
    lastRev = v.rev;
    knownSeq = v.seq ?? null;
  }
  drawTop(v);
  $("#noMatch").classList.toggle("hidden", !!v.match);
  $("#main").classList.toggle("hidden", !v.match);
  if (!v.match) return;
  drawBoard(v);
  drawPrompt(v);
  drawMods();
  drawLog();
}

function drawTop(v) {
  const s = R.settings.value || {};
  const status = $("#status");
  const label = { live: "LIVE", break: "INNINGS BREAK", completed: "RESULT", tied: "TIED", scheduled: "NOT STARTED", error: "CHECK LOG" }[v.status] || "—";
  status.textContent = label;
  status.className = `pill ${v.status === "live" ? "live" : v.status === "completed" ? "ok" : v.status === "error" ? "warn" : ""}`;
  $("#title").textContent = v.match ? `${v.match.title} · ${(v.teams || []).map((t) => t.name).join(" v ")}` : "No live match";
  $("#subtitle").textContent = v.match ? `${v.match.overs} overs a side${v.match.group ? ` · Group ${v.match.group}` : ""}` : "";
  const airEl = $("#airState");
  const airRev = R.air.value && R.air.value.rev;
  if (s.hold) {
    airEl.textContent = "AIR HELD";
    airEl.className = "pill warn";
  } else if (airRev === v.rev) {
    airEl.textContent = "On air ✓";
    airEl.className = "pill ok";
  } else {
    airEl.textContent = "Going to air…";
    airEl.className = "pill warn";
  }
  $("#hold").textContent = s.hold ? "Release air" : "Hold air";
  $("#hold").classList.toggle("on", !!s.hold);
  const d = $("#delay");
  if (document.activeElement !== d) d.value = String(s.airDelayMs ?? 1500);
}

function drawBoard(v) {
  const c = v.cur;
  const bt = c ? c.battingTeam : v.teams[0];
  const teamEl = $("#batTeam");
  fill(teamEl, 
    bt && bt.logo ? h("img", { class: "logo-sm", src: bt.logo, alt: "" }) : h("span", { class: "swatch", style: { background: bt ? bt.color : "#555", width: "18px", height: "18px" } }),
    bt ? bt.name : "",
  );
  fill($("#score"), c ? `${c.runs}/${c.wickets}` : "0/0", h("small", {}, c ? `${c.overs} ov` : ""));
  $("#fh").classList.toggle("hidden", !v.freeHit);
  const parts = [];
  if (c) {
    parts.push(h("span", {}, "Innings ", h("b", {}, String(c.no)), c.superOver ? " (super over)" : "", ` of ${c.maxOvers} over${c.maxOvers === 1 ? "" : "s"}`));
    parts.push(" · CRR ", h("b", {}, Eng.fixed(c.crr)));
    if (c.target != null) parts.push(" · Target ", h("b", {}, String(c.target)), " · Need ", h("b", {}, `${c.need} off ${c.ballsLeft}`), c.rrr != null ? [" · RRR ", h("b", {}, Eng.fixed(c.rrr))] : "");
    parts.push(" · Extras ", h("b", {}, String(c.extrasTotal)));
    if (c.partnership) parts.push(" · P'ship ", h("b", {}, `${c.partnership.runs} (${c.partnership.balls})`));
  }
  if (v.headline) parts.push(h("div", { style: { color: "var(--text)", marginTop: "2px" } }, v.headline));
  fill($("#line"), ...parts);

  const batBtn = (el, b) => {
    el.classList.toggle("strike", !!(b && b.onStrike));
    fill(el, b
      ? h("div", {}, h("div", { class: "nm" }, `${b.onStrike ? "● " : ""}${b.name}`), h("div", { class: "fig" }, `${b.runs} `, h("small", { class: "muted" }, `(${b.balls})  4s ${b.fours} · 6s ${b.sixes}`)))
      : h("div", { class: "muted" }, "Waiting for the batter"));
    el.onclick = () => b && !b.onStrike && canSwap() && record({ t: "swap" }, { noGuard: true });
  };
  batBtn($("#bat1"), v.striker);
  batBtn($("#bat2"), v.nonStriker);
  $("#bowlerName").textContent = v.bowler ? v.bowler.name + (v.bowler.current ? "" : " (last over)") : "—";
  $("#bowlerFig").textContent = v.bowler ? `${v.bowler.overs}-${v.bowler.maidens}-${v.bowler.runs}-${v.bowler.wickets}` : "";
  fill($("#thisOver"), ...(c ? c.thisOver.balls : []).map((b) => h("span", { class: `chip ${b.kind}` }, b.kind === "dot" ? "•" : b.label)));
}
const canSwap = () => {
  const n = V().needs;
  return n && (n.what === "ball" || n.what === "bowler");
};

function drawMods() {
  $$("[data-mod]").forEach((b) => {
    const m = b.dataset.mod;
    b.classList.toggle("active", m === extra || (m === "ran" && ran) || ((m === "b" || m === "lb") && extra === "nb" && nbBye === m));
  });
  const on = canBall() && !wk;
  $$("#pad button").forEach((b) => {
    if (b.id === "undo" || b.id === "conclude") return;
    b.disabled = !on;
  });
  $("#undo").disabled = !V().seq;
  let label = "";
  if (extra === "wd") label = "Wide: press the runs they ran (0 for just the wide; 4 for four wides).";
  else if (extra === "nb") label = nbBye ? `No-ball with ${nbBye === "b" ? "byes" : "leg-byes"}: press the runs.` : "No-ball: press the runs off the bat (B or L if they were byes).";
  else if (extra === "b") label = "Byes: press the runs.";
  else if (extra === "lb") label = "Leg-byes: press the runs.";
  if (ran) label = (label ? label + " " : "") + "All run: 4 and 6 won't count as boundaries.";
  if (label) hint(label);
}

function choice(key, label, sub, onPick, opts = {}) {
  if (key && !opts.disabled) choiceKeys.set(String(key), onPick);
  return h("button", { type: "button", class: opts.cls || "", disabled: opts.disabled, onclick: onPick },
    key ? h("span", { class: "k" }, String(key)) : null, h("span", {}, label, sub ? h("small", {}, sub) : null));
}

function drawPrompt(v) {
  choiceKeys.clear();
  const box = $("#prompt");
  const show = (title, ...kids) => {
    box.classList.remove("hidden");
    fill(box, h("h2", {}, title), ...kids);
  };
  box.classList.add("hidden");

  if (wk) return drawWicketPrompt(v, show);
  if (v.status === "error") return show("This match doesn't replay", h("p", {}, v.error || ""), h("p", { class: "muted" }, "Fix or delete the entry shown in the ball log."));
  const n = v.needs;
  if (forced === "bowler" || (n && n.what === "bowler")) {
    const opts = (v.options && v.options.bowlers) || [];
    return show(forced ? "Change the bowler (mid-over)" : `Bowler for over ${n.over}`,
      h("div", { class: "choices" }, opts.map((o, i) => choice(i < 9 ? i + 1 : null, pname(o.id), o.blocked ? o.blocked : `${o.overs}-${o.runs}-${o.wickets}`, () => {
        forced = null;
        record({ t: "bowler", bowler: o.id }, { noGuard: true });
      }, { disabled: !!o.blocked && !forced }))),
      forced ? h("div", { class: "row", style: { marginTop: "10px" } }, h("button", { onclick: () => { forced = null; render(); } }, "Cancel")) : null,
      !opts.length ? h("p", { class: "muted" }, "No players in the fielding side. Ask the editor to add the squad in Teams & players.") : null);
  }
  if (!n) {
    if (v.result) {
      return show(v.resultText || "Match over",
        h("div", { class: "row" },
          h("button", { class: "go", onclick: goNext }, "Go live with the next match"),
          h("span", { class: "muted" }, "Show the result card from the On air panel.")));
    }
    return;
  }
  if (n.what === "batter") {
    const ids = (v.options && v.options.batters) || [];
    return show(n.end === "striker" ? "New batter (on strike)" : "New batter",
      h("div", { class: "choices" }, ids.map((id, i) => {
        const p = playerById(id) || {};
        return choice(i < 9 ? i + 1 : null, p.name || id, [p.role && roleName(p.role), p.number && `#${p.number}`].filter(Boolean).join(" · "), () => record({ t: "batter", batter: id }, { noGuard: true }));
      })),
      !ids.length ? h("p", { class: "muted" }, "Nobody left to bat. If that's wrong, ask the editor to check the playing XI in Matches.") : null);
  }
  if (n.what === "tie") {
    return show("It's a tie",
      h("div", { class: "row" },
        h("button", { class: "go", onclick: () => record({ t: "superOver" }, { noGuard: true }) }, "Start a super over"),
        h("button", { onclick: () => record({ t: "conclude", tie: true }, { noGuard: true }) }, "Accept the tie (group match)")));
  }
  if (n.what === "openers") return drawOpeners(v, n, show);
}

const roleName = (r) => ({ bat: "Batter", bowl: "Bowler", all: "All-rounder", wk: "Wicketkeeper" })[r] || "";

function drawOpeners(v, n, show) {
  const m = liveMatch();
  const sel = (id, ids, label) => h("label", {}, label, h("select", { id }, h("option", { value: "" }, "Pick…"), ids.map((pid) => h("option", { value: pid }, pname(pid)))));
  const batIds = (v.squads && v.squads[n.batting]) || [];
  const bowlIds = (v.squads && v.squads[n.bowling]) || [];
  const kids = [];
  if (n.innings === 1 && m && !(m.toss && m.toss.winner)) {
    kids.push(h("div", { class: "row", style: { marginBottom: "10px" } },
      h("span", { class: "muted" }, "Toss:"),
      ...m.teams.map((tid) => h("button", { class: "small", onclick: () => setToss(m, tid) }, `${tname(tid)} won`)),
      h("span", { class: "muted" }, "(then choose bat or bowl)")));
  } else if (n.innings === 1 && m && m.toss) {
    kids.push(h("p", {}, v.tossText, " ", h("button", { class: "small ghost", onclick: () => send("match:save", { id: m.id, toss: null }) }, "Change toss")));
  }
  if (!batIds.length || !bowlIds.length) kids.push(h("p", { class: "muted" }, "One side has no players yet. Ask the editor to add squads in Teams & players (or the admin to load sample squads in Backup & settings)."));
  kids.push(h("div", { class: "grid", style: { gridTemplateColumns: "repeat(3, 1fr)" } },
    sel("opS", batIds, `Striker (${tname(n.batting)})`),
    sel("opN", batIds, "Non-striker"),
    sel("opB", bowlIds, `Opening bowler (${tname(n.bowling)})`)));
  kids.push(h("div", { class: "row", style: { marginTop: "10px" } }, h("button", { class: "go", onclick: () => {
    const ev = { t: "openers", striker: $("#opS").value, nonStriker: $("#opN").value, bowler: $("#opB").value };
    if (!ev.striker || !ev.nonStriker || !ev.bowler) return toast("Pick both openers and the bowler.", "error");
    record(ev, { noGuard: true });
  } }, n.innings === 1 ? "Start the match" : n.innings === 2 ? "Start the chase" : "Start the innings")));
  const prev = (v.innings || [])[n.innings - 2];
  const title = n.innings === 1 ? "Openers and opening bowler" : n.innings % 2 === 0 ? `${tname(n.batting)} to bat: target ${prev ? prev.runs + 1 : ""}` : `Super over: ${tname(n.batting)} bat first`;
  show(title, ...kids);
}

function setToss(m, winner) {
  const dlg = $("#dlg");
  fill(dlg, h("h2", {}, `${tname(winner)} won the toss and chose to…`),
    h("div", { class: "row" },
      h("button", { class: "go", onclick: () => { send("match:save", { id: m.id, toss: { winner, decision: "bat" } }); dlg.close(); } }, "Bat"),
      h("button", { class: "primary", onclick: () => { send("match:save", { id: m.id, toss: { winner, decision: "bowl" } }); dlg.close(); } }, "Bowl"),
      h("button", { class: "ghost", onclick: () => dlg.close() }, "Cancel")));
  dlg.showModal();
}

function drawWicketPrompt(v, show) {
  const cancel = h("button", { class: "ghost", onclick: () => { wk = null; render(); } }, "Cancel (Esc)");
  if (wk.step === "kind") {
    return show(`Wicket${extra ? ` off a ${extra === "wd" ? "wide" : extra === "nb" ? "no-ball" : "bye"}` : ""}${v.freeHit ? " · FREE HIT" : ""}: how out?`,
      h("div", { class: "choices" }, KINDS.map(([k, label], i) => choice(i + 1, label, null, () => pickKind(k), { disabled: !kindAllowed(k) }))),
      h("div", { class: "row", style: { marginTop: "10px" } }, cancel));
  }
  if (wk.step === "who") {
    return show(`${wk.kind === "run out" ? "Run out" : "Out"}: which batter?`,
      h("div", { class: "choices" },
        choice(1, v.striker ? v.striker.name : "Striker", "Striker", () => { wk.who = "striker"; wk.step = "runs"; render(); }),
        choice(2, v.nonStriker ? v.nonStriker.name : "Non-striker", "Non-striker", () => { wk.who = "nonStriker"; wk.step = "runs"; render(); }, { disabled: !v.nonStriker })),
      h("div", { class: "row", style: { marginTop: "10px" } }, cancel));
  }
  if (wk.step === "runs") {
    const next = () => {
      if (wk.kind === "run out") wk.step = "fielder";
      else return commitWicket();
      render();
    };
    return show("Runs completed before the wicket",
      h("div", { class: "choices" }, [0, 1, 2, 3].map((r) => choice(r === 0 ? null : r, `${r} run${r === 1 ? "" : "s"}`, null, () => { wk.runs = r; next(); }))),
      h("p", { class: "muted" }, "Press 1–3, or click 0 runs."),
      h("div", { class: "row" }, cancel));
  }
  if (wk.step === "fielder") {
    const ids = fielderOrder();
    choiceKeys.set("0", () => { wk.fielder = null; commitWicket(); });
    return show(wk.kind === "caught" ? "Caught by?" : wk.kind === "stumped" ? "Stumped by?" : "Fielder?",
      h("div", { class: "choices" },
        ids.map((id, i) => choice(i < 9 ? i + 1 : null, pname(id), id === (v.bowler && v.bowler.id) ? (wk.kind === "caught" ? "Bowler (c & b)" : "Bowler") : (playerById(id) || {}).keeper ? "Wicketkeeper" : "", () => { wk.fielder = id; commitWicket(); })),
        choice(0, "Not recorded", null, () => { wk.fielder = null; commitWicket(); })),
      h("div", { class: "row", style: { marginTop: "10px" } }, cancel));
  }
}

// ------------------------------------------------------------------ ball log
function describe(b, ev) {
  if (ev.wicket) {
    const who = ev.wicket.who === "nonStriker" ? " (non-striker)" : "";
    return `OUT, ${ev.wicket.kind}${who}${ev.wicket.fielder ? `, ${pname(ev.wicket.fielder)}` : ""}${ev.runs ? `, ${ev.runs} run${ev.runs > 1 ? "s" : ""}` : ""}${ev.extra ? ` (${ev.extra})` : ""}`;
  }
  if (ev.extra === "wd") return ev.runs ? `wide + ${ev.runs}` : "wide";
  if (ev.extra === "nb") return ev.runs ? `no-ball + ${ev.runs}${ev.nbRuns ? ` ${ev.nbRuns === "b" ? "byes" : "leg-byes"}` : ""}` : "no-ball";
  if (ev.extra === "b") return `${ev.runs} bye${ev.runs > 1 ? "s" : ""}`;
  if (ev.extra === "lb") return `${ev.runs} leg-bye${ev.runs > 1 ? "s" : ""}`;
  if (ev.boundary && ev.runs === 4) return "FOUR";
  if (ev.boundary && ev.runs === 6) return "SIX";
  return ev.runs ? `${ev.runs} run${ev.runs > 1 ? "s" : ""}` : "no run";
}
function describeSys(ev) {
  switch (ev.t) {
    case "openers": return `${pname(ev.striker)} and ${pname(ev.nonStriker)} open${ev.bowler ? `; ${pname(ev.bowler)} to bowl` : ""}`;
    case "bowler": return `${pname(ev.bowler)} to bowl`;
    case "batter": return `${pname(ev.batter)} comes in`;
    case "swap": return "Strike swapped";
    case "retire": return `${ev.who === "nonStriker" ? "Non-striker" : "Striker"} retired ${ev.out ? "out" : "hurt"}`;
    case "penalty": return `${ev.runs} penalty runs`;
    case "revise": return `Revised${ev.overs ? ` to ${ev.overs} overs` : ""}${ev.target ? `, target ${ev.target}` : ""}`;
    case "endInnings": return "Innings ended";
    case "superOver": return "Super over";
    case "conclude": return ev.tie ? "Tie accepted" : `Result: ${ev.text || (ev.winner ? `${tname(ev.winner)} win` : "no result")}`;
    default: return ev.t;
  }
}
let logAll = false;
function drawLog() {
  const m = liveMatch();
  const box = $("#log");
  if (!m) return fill(box);
  const balls = new Map();
  let err = null;
  try {
    const st = Eng.compute(m);
    for (const inn of st.innings) for (const ov of inn.overs) for (const b of ov.balls) balls.set(b.seq, b);
  } catch (e) {
    err = e;
  }
  const rows = [];
  const limit = logAll ? m.events.length : Math.min(m.events.length, 40);
  for (let i = m.events.length - 1; i >= m.events.length - limit; i--) {
    const ev = m.events[i];
    const b = balls.get(i + 1);
    const bad = err && err.index === i;
    const tools = h("div", { class: "tools" },
      ev.t === "ball" ? h("button", { class: "small", title: "Change this ball", onclick: () => editBall(i, ev) }, "Edit") : null,
      ev.t === "ball" ? h("button", { class: "small", title: "Insert a missed ball before this one", onclick: () => editBall(i, null) }, "+") : null,
      h("button", { class: "small danger", title: "Delete this entry", onclick: () => confirmDelete(i, ev) }, "×"));
    if (ev.t === "ball") {
      rows.push(h("div", { class: "ev", style: bad ? { background: "#3a1b22" } : null },
        h("span", { class: "ov" }, b ? b.over : "?"),
        h("span", {}, b ? `${pname(b.bowler)} to ${pname(b.striker)}: ` : "", h("b", {}, describe(b, ev))),
        tools));
    } else {
      rows.push(h("div", { class: "ev sys", style: bad ? { background: "#3a1b22" } : null }, h("span", { class: "ov" }, ""), h("span", {}, describeSys(ev)), tools));
    }
  }
  if (!rows.length) rows.push(h("div", { class: "empty" }, "Nothing scored yet."));
  if (m.events.length > 40) rows.push(h("button", { class: "small ghost", style: { marginTop: "8px" }, onclick: () => { logAll = !logAll; drawLog(); } }, logAll ? "Show the last 40" : `Show all ${m.events.length}`));
  fill(box, ...rows);
}

function editBall(index, ev) {
  const v = V();
  const m = liveMatch();
  const dlg = $("#dlg");
  const fieldTeams = m ? m.teams : [];
  const allPlayers = fieldTeams.flatMap((t) => (v.squads && v.squads[t]) || []);
  const e = ev || { t: "ball", runs: 0 };
  const w = e.wicket || {};
  fill(dlg, 
    h("h2", {}, ev ? "Change this ball" : "Insert a missed ball before this entry"),
    h("p", { class: "muted" }, "Everything after it is recalculated: strike, overs, figures and the result."),
    h("div", { class: "grid", style: { gridTemplateColumns: "repeat(3, 1fr)" } },
      h("label", {}, "Runs", h("select", { id: "eRuns" }, [0, 1, 2, 3, 4, 5, 6, 7].map((r) => h("option", { value: r, selected: r === (e.runs || 0) }, r)))),
      h("label", {}, "Extra", h("select", { id: "eExtra" }, [["", "None"], ["wd", "Wide"], ["nb", "No-ball"], ["b", "Byes"], ["lb", "Leg-byes"]].map(([k, l]) => h("option", { value: k, selected: (e.extra || "") === k }, l)))),
      h("label", { class: "inline", style: { marginTop: "20px" } }, h("input", { type: "checkbox", id: "eBoundary", checked: !!e.boundary }), "Boundary"),
      h("label", {}, "Wicket", h("select", { id: "eKind" }, h("option", { value: "" }, "None"), KINDS.map(([k, l]) => h("option", { value: k, selected: w.kind === k }, l)))),
      h("label", {}, "Batter out", h("select", { id: "eWho" }, h("option", { value: "striker" }, "Striker"), h("option", { value: "nonStriker", selected: w.who === "nonStriker" }, "Non-striker"))),
      h("label", {}, "Fielder", h("select", { id: "eFielder" }, h("option", { value: "" }, "—"), allPlayers.map((id) => h("option", { value: id, selected: w.fielder === id }, pname(id)))))),
    h("div", { class: "row", style: { marginTop: "14px" } },
      h("button", { class: "go", onclick: async () => {
        const ne = { t: "ball", runs: Number($("#eRuns").value) };
        if ($("#eExtra").value) ne.extra = $("#eExtra").value;
        if ($("#eBoundary").checked) ne.boundary = true;
        if ($("#eKind").value) ne.wicket = { kind: $("#eKind").value, who: $("#eWho").value, fielder: $("#eFielder").value || undefined };
        try {
          await send(ev ? "score:edit" : "score:insert", { matchId: m.id, index, event: ne });
          dlg.close();
          toast(ev ? "Ball changed; the score after it was recalculated." : "Ball inserted.", "ok");
        } catch (_) { /* toast already shown; keep the dialog open */ }
      } }, ev ? "Save the change" : "Insert"),
      h("button", { class: "ghost", onclick: () => dlg.close() }, "Cancel")));
  dlg.showModal();
}

function confirmDelete(index, ev) {
  const dlg = $("#dlg");
  const m = liveMatch();
  fill(dlg, h("h2", {}, "Delete this entry?"), h("p", {}, ev.t === "ball" ? describe(null, ev) : describeSys(ev)),
    h("p", { class: "muted" }, "Everything after it is recalculated. If the rest no longer adds up, nothing is changed."),
    h("div", { class: "row" },
      h("button", { class: "danger", onclick: async () => {
        try { await send("score:delete", { matchId: m.id, index }); dlg.close(); } catch (_) { /* shown */ }
      } }, "Delete"),
      h("button", { class: "ghost", onclick: () => dlg.close() }, "Cancel")));
  dlg.showModal();
}

// ------------------------------------------------------------------ innings tools
function dialog(title, body, okLabel, onOk) {
  const dlg = $("#dlg");
  fill(dlg, h("h2", {}, title), ...body, h("div", { class: "row", style: { marginTop: "14px" } },
    h("button", { class: "go", onclick: async () => { try { await onOk(); dlg.close(); } catch (_) { /* shown */ } } }, okLabel),
    h("button", { class: "ghost", onclick: () => dlg.close() }, "Cancel")));
  dlg.showModal();
}
$("#penalty").onclick = () => dialog("Penalty runs to the batting side", [h("label", {}, "Runs", h("input", { id: "pRuns", type: "number", min: 1, max: 10, value: 5 }))], "Add",
  () => send("score", { matchId: V().match.id, event: { t: "penalty", runs: Number($("#pRuns").value) } }));
$("#retire").onclick = () => dialog("Retire a batter", [
  h("label", {}, "Batter", h("select", { id: "rWho" }, h("option", { value: "striker" }, V().striker ? V().striker.name : "Striker"), h("option", { value: "nonStriker" }, V().nonStriker ? V().nonStriker.name : "Non-striker"))),
  h("label", { class: "inline" }, h("input", { type: "checkbox", id: "rOut" }), "Retired out (counts as a wicket)"),
  h("p", { class: "muted" }, "Retired hurt isn't a wicket; the batter can come back later from the batter list."),
], "Retire", () => send("score", { matchId: V().match.id, event: { t: "retire", who: $("#rWho").value, out: $("#rOut").checked } }));
$("#revise").onclick = () => dialog("Revise overs or target (rain, light)", [
  h("label", {}, "Overs for this innings", h("input", { id: "vOvers", type: "number", min: 1, step: 1, placeholder: String(V().cur ? V().cur.maxOvers : "") })),
  h("label", {}, "Target (second innings only)", h("input", { id: "vTarget", type: "number", min: 1, placeholder: String(V().cur && V().cur.target ? V().cur.target : "") })),
], "Revise", () => send("score", { matchId: V().match.id, event: { t: "revise", overs: $("#vOvers").value || null, target: $("#vTarget").value || null } }));
$("#endInnings").onclick = () => dialog("End this innings now?", [h("p", {}, "Use it for a declaration or when the umpires end the innings. You can undo it.")], "End innings",
  () => send("score", { matchId: V().match.id, event: { t: "endInnings", reason: "manual" } }));
$("#conclude").onclick = () => {
  const v = V();
  dialog("Record a result", [
    h("label", {}, "Winner", h("select", { id: "cWin" }, h("option", { value: "" }, "No result / abandoned"), (v.teams || []).map((t) => h("option", { value: t.id }, t.name)))),
    h("label", {}, "Result text (optional)", h("input", { id: "cText", placeholder: "e.g. Team A1 won by walkover" })),
  ], "Record result", () => send("score", { matchId: v.match.id, event: { t: "conclude", winner: $("#cWin").value || null, text: $("#cText").value } }));
};
$("#changeBowler").onclick = () => {
  if (!V().needs || V().needs.what !== "ball") return explainNeeds();
  forced = "bowler";
  render();
};

// ------------------------------------------------------------------ air controls
$("#delay").onchange = (e) => send("settings:set", { airDelayMs: Number(e.target.value) });
$("#hold").onclick = () => send("settings:set", { hold: !(R.settings.value || {}).hold });
$("#flush").onclick = () => send("air:flush");
$("#swap").onclick = () => canSwap() && record({ t: "swap" }, { noGuard: true });
$("#undo").onclick = undo;
$("#wicket").onclick = startWicket;
$$("[data-runs]").forEach((b) => (b.onclick = () => enterRuns(Number(b.dataset.runs))));
$$("[data-mod]").forEach((b) => (b.onclick = () => toggleExtra(b.dataset.mod)));

async function goNext() {
  const ms = (R.matches.value || []).slice().sort((a, b) => (a.no || 0) - (b.no || 0));
  const cur = liveMatch();
  const after = ms.filter((m) => (m.no || 0) > (cur ? cur.no || 0 : 0) && !m.events.length);
  const next = after.find((m) => m.teams[0] && m.teams[1]) || after[0] || ms.find((m) => !m.events.length);
  if (!next) return toast("No scheduled matches left.");
  await send("match:setLive", { id: next.id });
  toast(`${next.title} is live.`, "ok");
}
$("#pickNext").onclick = goNext;

// ------------------------------------------------------------------ keyboard
document.addEventListener("keydown", (e) => {
  if ($("#dlg").open) return;
  if (e.target.closest && e.target.closest("input, select, textarea")) return;
  const k = e.key;
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "z") {
    e.preventDefault();
    return undo();
  }
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  if (k === "Escape") {
    if (wk || forced) { wk = null; forced = null; render(); } else clearMods();
    hint("");
    return;
  }
  if (/^[0-9]$/.test(k) && choiceKeys.size) {
    const fn = choiceKeys.get(k);
    if (fn) { e.preventDefault(); fn(); }
    return;
  }
  if (wk || forced) return;
  const lower = k.toLowerCase();
  const map = { w: () => toggleExtra("wd"), n: () => toggleExtra("nb"), b: () => toggleExtra("b"), l: () => toggleExtra("lb"), r: () => toggleExtra("ran"), x: startWicket, s: () => canSwap() && record({ t: "swap" }, { noGuard: true }), u: undo };
  if (map[lower]) {
    e.preventDefault();
    return map[lower]();
  }
  if (/^[0-7]$/.test(k)) {
    e.preventDefault();
    enterRuns(Number(k));
  }
});
