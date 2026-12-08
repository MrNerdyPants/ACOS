/* Matches: fixtures, teams, rules, toss and playing XI. Scoring itself happens in the Scorer. */
"use strict";
const Eng = window.CricketEngine;
const Tour = window.CricketTournament;

let selected = null;
let draft = null; // unsaved edits of the selected match
useReplicants(["matches", "teams", "liveMatchId", "tournament"], render);

function slotLabel(slot) {
  if (!slot) return "TBD";
  let m = /^([A-Za-z0-9]+)#(\d+)$/.exec(slot);
  if (m) return `${m[2] === "1" ? "Winner" : m[2] === "2" ? "Runner-up" : "#" + m[2]} Group ${m[1]}`;
  m = /^W:(.+)$/.exec(slot);
  if (m) {
    const x = (R.matches.value || []).find((y) => y.id === m[1]);
    return `Winner ${x ? x.title : m[1]}`;
  }
  return slot;
}
const teamCell = (m, i) => (m.teams[i] ? tname(m.teams[i]) : slotLabel(m.slots && m.slots[i]));

function statusOf(m) {
  const s = Tour.statusOf(m);
  if (s !== "completed") return s;
  const st = Tour.safeCompute(m);
  return st ? Eng.resultText(st.result, tname) : s;
}

function render() {
  const list = (R.matches.value || []).slice().sort((a, b) => (a.no || 0) - (b.no || 0));
  const liveId = R.liveMatchId.value;
  fill($("#list tbody"), list.map((m) => h("tr", { class: `${m.id === selected ? "sel" : ""} ${m.id === liveId ? "live" : ""}`, onclick: () => select(m.id) },
    h("td", { class: "muted" }, m.no || ""),
    h("td", {}, h("b", {}, m.title), h("div", { class: "muted", style: { fontSize: "12px" } }, [m.stage, m.group && `Group ${m.group}`, m.time].filter(Boolean).join(" · "))),
    h("td", {}, `${teamCell(m, 0)} v ${teamCell(m, 1)}`),
    h("td", { class: "n" }, (m.rules || {}).oversPerInnings || ""),
    h("td", {}, m.id === liveId ? h("span", { class: "pill live" }, "LIVE") : null, " ", h("span", { class: "muted" }, statusOf(m))),
    h("td", {}, m.id !== liveId ? h("button", { class: "small", onclick: (e) => { e.stopPropagation(); goLive(m); } }, "Go live") : null))));
  if (selected && !draft) drawEditor();
}

async function goLive(m) {
  if (!m.teams[0] || !m.teams[1]) return toast("Pick both teams for this match first.", "error");
  await send("match:setLive", { id: m.id });
  toast(`${m.title} is live in the Scorer and on the overlay.`, "ok");
}

function select(id) {
  selected = id;
  draft = null;
  drawEditor();
  render();
}

function drawEditor() {
  const m = (R.matches.value || []).find((x) => x.id === selected);
  const box = $("#editor");
  if (!m) return fill(box, h("div", { class: "empty" }, "Pick a match to edit it."));
  if (!draft) draft = clone(m);
  const d = draft;
  const scored = m.events.length > 0;
  const teams = R.teams.value || [];
  const teamSel = (i) => h("select", { id: `t${i}`, disabled: scored, onchange: (e) => { d.teams[i] = e.target.value || null; d.toss = null; drawEditor(); } },
    h("option", { value: "" }, m.slots ? `(${slotLabel(m.slots[i])})` : "Pick a team…"), teams.map((t) => h("option", { value: t.id, selected: d.teams[i] === t.id }, `${t.name} (${t.short})`)));
  const r = d.rules || {};
  const num = (key, label, min, max) => h("label", {}, label, h("input", { type: "number", min, max, value: r[key], onchange: (e) => { r[key] = Number(e.target.value); } }));
  const chk = (key, label) => h("label", { class: "inline" }, h("input", { type: "checkbox", checked: !!r[key], onchange: (e) => { r[key] = e.target.checked; } }), label);

  const xiBlock = (i) => {
    const tid = d.teams[i];
    const t = teams.find((x) => x.id === tid);
    if (!t) return h("div", { class: "muted" }, "Pick the team first.");
    const pick = new Set((d.xi && d.xi[tid]) || []);
    const players = (t.players || []).filter((p) => !p.inactive);
    return h("div", {},
      h("div", { class: "row" }, h("b", { class: "grow" }, t.name), h("span", { class: `pill ${pick.size === r.playersPerSide ? "ok" : pick.size ? "warn" : ""}` }, `${pick.size || "all"} / ${r.playersPerSide}`)),
      h("div", { class: "squad" }, players.length ? players.map((p) => h("label", { class: "inline" },
        h("input", { type: "checkbox", checked: pick.has(p.id), onchange: (e) => {
          d.xi = d.xi || {};
          const s = new Set(d.xi[tid] || []);
          if (e.target.checked) s.add(p.id); else s.delete(p.id);
          d.xi[tid] = [...s];
          drawEditor();
        } }), `${p.number ? "#" + p.number + " " : ""}${p.name}${p.captain ? " (C)" : ""}${p.keeper ? " (WK)" : ""}`)) : h("span", { class: "muted" }, "No players yet: add them in Teams & players.")),
      h("div", { class: "row", style: { marginTop: "6px" } },
        h("button", { class: "small ghost", onclick: () => { d.xi = d.xi || {}; d.xi[tid] = players.slice(0, r.playersPerSide).map((p) => p.id); drawEditor(); } }, `First ${r.playersPerSide}`),
        h("button", { class: "small ghost", onclick: () => { d.xi = d.xi || {}; d.xi[tid] = []; drawEditor(); } }, "Clear (whole squad eligible)")));
  };

  fill(box,
    h("div", { class: "row", style: { marginBottom: "10px" } }, h("h2", { class: "grow" }, m.title),
      scored ? h("span", { class: "pill warn" }, `${m.events.length} entries scored: teams and toss are locked`) : null),
    h("div", { class: "form" },
      h("label", { class: "span2" }, "Title", h("input", { value: d.title || "", maxlength: 60, oninput: (e) => { d.title = e.target.value; } })),
      h("label", {}, "Stage", h("select", { onchange: (e) => { d.stage = e.target.value; } }, ["group", "semi", "final", "friendly", "other"].map((s) => h("option", { value: s, selected: d.stage === s }, s)))),
      h("label", {}, "Group", h("input", { value: d.group || "", maxlength: 4, oninput: (e) => { d.group = e.target.value; } })),
      h("label", { class: "span2" }, "Team 1", teamSel(0)),
      h("label", { class: "span2" }, "Team 2", teamSel(1)),
      h("label", {}, "Start time", h("input", { value: d.time || "", maxlength: 20, placeholder: "e.g. 10:40", oninput: (e) => { d.time = e.target.value; } })),
      h("label", {}, "Toss won by", h("select", { disabled: scored || !d.teams[0] || !d.teams[1], onchange: (e) => { d.toss = e.target.value ? { winner: e.target.value, decision: (d.toss && d.toss.decision) || "bat" } : null; drawEditor(); } },
        h("option", { value: "" }, "Not yet"), d.teams.filter(Boolean).map((tid) => h("option", { value: tid, selected: d.toss && d.toss.winner === tid }, tname(tid))))),
      h("label", {}, "Chose to", h("select", { disabled: scored || !d.toss, onchange: (e) => { d.toss.decision = e.target.value; } },
        ["bat", "bowl"].map((x) => h("option", { value: x, selected: d.toss && d.toss.decision === x }, x)))),
      h("label", {}, "Venue", h("input", { value: d.venue || "", maxlength: 60, placeholder: (R.tournament.value || {}).venue || "", oninput: (e) => { d.venue = e.target.value; } }))),
    h("hr", { class: "sep" }),
    h("h3", {}, "Rules"),
    h("div", { class: "rules" },
      num("oversPerInnings", "Overs per innings", 1, 50), num("playersPerSide", "Players per side", 2, 15), num("ballsPerOver", "Balls per over", 4, 8),
      num("wideRuns", "Runs for a wide", 0, 2), num("noBallRuns", "Runs for a no-ball", 0, 2), num("maxOversPerBowler", "Max overs per bowler (0 = no limit)", 0, 20),
      num("superOverOvers", "Super over: overs", 1, 2), num("superOverWickets", "Super over: wickets", 1, 5), h("span", {}),
      chk("freeHit", "Free hit after a no-ball"), chk("newBatterOnStrikeAfterCatch", "New batter faces after a catch"), chk("consecutiveOvers", "Allow consecutive overs"),
      chk("lastManStands", "Last man stands")),
    h("hr", { class: "sep" }),
    h("h3", {}, "Playing XI ", h("small", {}, "(optional: if none is ticked, the whole squad can play; when ticked, the scorer only offers these players)")),
    h("div", { class: "xi" }, xiBlock(0), xiBlock(1)),
    h("hr", { class: "sep" }),
    h("div", { class: "row" },
      h("button", { class: "go", onclick: save }, "Save"),
      h("button", { class: "ghost", onclick: () => { draft = null; drawEditor(); } }, "Discard changes"),
      h("span", { class: "grow" }),
      scored ? h("button", { class: "danger", onclick: () => reset(m) }, "Reset scoring…") : null,
      h("button", { class: "danger", onclick: () => remove(m), disabled: scored }, "Delete")));
}

async function save() {
  const d = draft;
  try {
    await send("match:save", { id: d.id, title: d.title, stage: d.stage, group: d.group, venue: d.venue, time: d.time, teams: d.teams, rules: d.rules, toss: d.toss || null, xi: d.xi || {} });
    draft = null;
    toast("Saved.", "ok");
    render();
  } catch (_) { /* shown */ }
}

function confirmDialog(title, text, word, onOk) {
  const dlg = $("#dlg");
  fill(dlg, h("h2", {}, title), h("p", {}, text),
    word ? h("label", {}, `Type ${word} to confirm`, h("input", { id: "cw", autocomplete: "off" })) : null,
    h("div", { class: "row", style: { marginTop: "12px" } },
      h("button", { class: "danger", onclick: async () => {
        if (word && $("#cw").value.trim() !== word) return toast(`Type ${word} first.`, "error");
        try { await onOk(); dlg.close(); } catch (_) { /* shown */ }
      } }, "Confirm"),
      h("button", { class: "ghost", onclick: () => dlg.close() }, "Cancel")));
  dlg.showModal();
}
function reset(m) {
  confirmDialog(`Reset ${m.title}?`, "Every ball scored in this match is deleted. A backup copy is in the backups folder.", "RESET", async () => {
    await send("match:reset", { id: m.id });
    draft = null;
    toast("Scoring reset.", "ok");
  });
}
function remove(m) {
  confirmDialog(`Delete ${m.title}?`, "The fixture is removed.", null, async () => {
    await send("match:delete", { id: m.id });
    selected = null;
    draft = null;
    drawEditor();
  });
}

$("#new").onclick = async () => {
  const res = await send("match:save", { title: `Match ${(R.matches.value || []).length + 1}`, stage: "friendly", teams: [null, null] });
  select(res.id);
};
$("#resolve").onclick = async () => {
  const res = await send("tournament:resolve");
  toast(res.filled.length ? `Filled: ${res.filled.join(", ")}` : "Nothing to fill yet: the group matches aren't finished.", res.filled.length ? "ok" : "");
};
