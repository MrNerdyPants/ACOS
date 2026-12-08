/* On air: the graphics operator's console. Everything here writes the `graphics` replicant;
   every copy of the overlay (main PC, backup PC, this preview) follows it at once. */
"use strict";

useReplicants(["graphics", "ticker", "air", "teams", "matches", "liveMatchId", "standings"], render);

const pgm = $("#pgm");
pgm.src = graphicUrl("overlay.html", "bg=checker");
const fit = () => {
  pgm.style.transform = `scale(${$("#monitor").clientWidth / 1920})`;
};
new ResizeObserver(fit).observe($("#monitor"));

const G = () => R.graphics.value;
const A = () => R.air.value || {};
const token = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

function showLower(spec) {
  const g = G();
  const same = g.lower && g.lower.type === spec.type && (g.lower.id || g.lower.who || g.lower.title) === (spec.id || spec.who || spec.title);
  if (same) {
    g.lower = null;
    return;
  }
  const secs = Number((g.autoHide && g.autoHide.lower) || 0);
  g.lower = { ...spec, token: token(), until: secs ? Date.now() + secs * 1000 : null };
}
function showCard(spec) {
  const g = G();
  const same = g.card && g.card.type === spec.type && (g.card.innings || 0) === (spec.innings || 0) && (g.card.team || "") === (spec.team || "") && (g.card.group || "") === (spec.group || "");
  if (same) {
    g.card = null;
    return;
  }
  const secs = Number((g.autoHide && g.autoHide.card) || 0);
  g.card = { ...spec, token: token(), until: secs ? Date.now() + secs * 1000 : null, pom: $("#pom").value || null };
}
function takeAllOff() {
  const g = G();
  g.lower = null;
  g.card = null;
}

const LOWERS = [
  { key: "1", label: "Striker", spec: { type: "batter", who: "striker" } },
  { key: "2", label: "Non-striker", spec: { type: "batter", who: "nonStriker" } },
  { key: "3", label: "Bowler", spec: { type: "bowler" } },
  { key: "4", label: "Partnership", spec: { type: "partnership" } },
  { key: "5", label: "Chase equation", spec: { type: "need" } },
  { key: "6", label: "Toss", spec: { type: "toss" } },
];
function cardButtons() {
  const v = A();
  const inns = (v.innings || []).length;
  const list = [
    { key: "i", label: "Match intro", spec: { type: "intro" } },
    { label: "Toss card", spec: { type: "toss" } },
  ];
  for (let i = 1; i <= Math.max(1, inns); i++) {
    list.push({ key: i === 1 ? "b" : null, label: `Batting card · inn ${i}`, spec: { type: "batting", innings: i } });
    list.push({ key: i === 1 ? "o" : null, label: `Bowling card · inn ${i}`, spec: { type: "bowling", innings: i } });
  }
  list.push({ key: "m", label: "Match summary", spec: { type: "summary" } });
  list.push({ key: "r", label: "Result", spec: { type: "result" } });
  list.push({ key: "p", label: "Points table", spec: { type: "points" } });
  for (const g of Object.keys(R.standings.value || {}).sort()) if (g) list.push({ label: `Points · Group ${g}`, spec: { type: "points", group: g } });
  for (const t of v.teams || []) list.push({ label: `Playing XI · ${t.short}`, spec: { type: "xi", team: t.id } });
  list.push({ key: "f", label: "Coming up", spec: { type: "fixtures" } });
  list.push({ key: "l", label: "Tournament leaders", spec: { type: "leaders" } });
  return list;
}
let cardList = [];

function render() {
  const g = G();
  if (!g) return;
  $("#tBug").classList.toggle("on", g.scorebug !== false);
  $("#tBrand").classList.toggle("on", g.brand !== false);
  $("#tFlash").classList.toggle("on", g.flashes !== false);
  const ah = g.autoHide || {};
  if (document.activeElement !== $("#ahLower")) $("#ahLower").value = String(ah.lower ?? 8);
  if (document.activeElement !== $("#ahCard")) $("#ahCard").value = String(ah.card ?? 0);

  fill($("#lowers"), LOWERS.map((b) => {
    const on = g.lower && g.lower.type === b.spec.type && (g.lower.who || null) === (b.spec.who || null) && !g.lower.id;
    return h("button", { class: on ? "live" : "", onclick: () => showLower(b.spec) }, b.label, b.key ? h("kbd", {}, b.key) : null);
  }));
  cardList = cardButtons();
  fill($("#cards"), cardList.map((b) => {
    const c = g.card;
    const on = c && c.type === b.spec.type && (c.innings || 0) === (b.spec.innings || 0) && (c.team || "") === (b.spec.team || "") && (c.group || "") === (b.spec.group || "");
    return h("button", { class: on ? "live" : "", onclick: () => showCard(b.spec) }, b.label, b.key ? h("kbd", {}, b.key.toUpperCase()) : null);
  }));

  // Players of both live teams, for "Show player" and Player of the match.
  const v = A();
  const ids = (v.teams || []).map((t) => t.id);
  const opts = [];
  for (const t of R.teams.value || []) {
    if (ids.length && !ids.includes(t.id)) continue;
    for (const p of t.players || []) if (!p.inactive) opts.push([p.id, `${p.name} (${t.short})`]);
  }
  for (const sel of ["#anyPlayer", "#pom"]) {
    const el = $(sel);
    const cur = el.value;
    const key = opts.map((o) => o[0]).join();
    if (el.dataset.key !== key) {
      el.dataset.key = key;
      fill(el, h("option", { value: "" }, sel === "#pom" ? "— none —" : "Pick a player…"), opts.map(([id, label]) => h("option", { value: id }, label)));
      el.value = cur;
    }
  }
  const lowerPlayer = g.lower && g.lower.type === "player";
  $("#showPlayer").classList.toggle("live", !!lowerPlayer);
  $("#showCustom").classList.toggle("live", !!(g.lower && g.lower.type === "custom"));

  renderTicker();
}

// ------------------------------------------------------------------ ticker
/* The queue lives on the server (extension/ticker.js); this card only sends actions. Messages
   from other programs (the HTTP API) show up here too, marked with where they came from. */
const SPEED_NAMES = { 100: "slow", 150: "normal", 220: "fast" };
function renderTicker() {
  const tk = R.ticker.value || {};
  $("#tickOn").classList.toggle("live", !!tk.on);
  $("#tickOn").firstChild.textContent = tk.on ? "Ticker off " : "Ticker on ";
  if (document.activeElement !== $("#tickSpeed")) $("#tickSpeed").value = SPEED_NAMES[tk.speed] || "normal";
  const items = tk.items || [];
  const src = (s) => (s && s !== "console" ? h("small", { class: "muted" }, s.replace(/^api:/, "API · ")) : null);
  const left = (it) => (it.expiresAt ? h("small", { class: "muted" }, `drops in ${Math.max(0, Math.round((it.expiresAt - Date.now()) / 1000))} s`) : null);
  const modeBtn = (it) => h("button", { class: "ghost", title: "Switch between Repeat and Once", onclick: () => send("ticker:mode", { id: it.id, mode: it.mode === "loop" ? "once" : "loop" }) }, it.mode === "loop" ? "Repeat" : "Once");
  fill($("#tickQueue"),
    tk.now ? h("div", { class: "it now" }, h("span", { class: "n" }, "▶"), h("span", { class: "tx", title: tk.now.text }, tk.now.text, src(tk.now.source)), h("small", { class: "muted" }, "on now"), h("span"), h("span")) : null,
    items.map((it, i) => h("div", { class: "it" },
      h("span", { class: "n" }, i + 1),
      h("span", { class: "tx", title: it.text }, it.text, src(it.source), left(it)),
      modeBtn(it),
      h("button", { title: "Play this next", disabled: i === 0, onclick: () => send("ticker:next", { id: it.id }) }, "Next"),
      h("button", { class: "danger", title: "Remove from the queue", onclick: () => send("ticker:remove", { id: it.id }) }, "×"))),
    h("div", { class: "head" },
      h("span", {}, items.length ? `${items.length} in the queue. Repeat messages come round again; Once messages play one time.` : tk.on ? "The queue is empty: the ticker slides away after the last message." : "The queue is empty."),
      items.length ? h("button", { class: "small ghost", onclick: () => confirm("Remove every message from the ticker queue?") && send("ticker:clear") }, "Clear queue") : null));
  fill($("#tickPresets"), (tk.presets || []).map((p) => h("span", { class: "p" },
    h("button", { title: `Add to the queue: ${p}`, onclick: () => addTicker(p) }, p.length > 38 ? p.slice(0, 36) + "…" : p),
    h("button", { class: "danger", title: "Delete this saved message", onclick: () => send("ticker:preset:delete", { text: p }) }, "×"))));
}
async function addTicker(text) {
  if (!text) return toast("Type the ticker message first.");
  await send("ticker:add", { text, mode: $("#tickMode").value });
  return true;
}
// Keeps the "drops in" countdowns moving.
setInterval(() => R.ticker && R.ticker.value && (R.ticker.value.items || []).some((i) => i.expiresAt) && renderTicker(), 1000);

$("#tBug").onclick = () => { G().scorebug = G().scorebug === false; };
$("#tBrand").onclick = () => { G().brand = G().brand === false; };
$("#tFlash").onclick = () => { G().flashes = G().flashes === false; };
$("#offAll").onclick = takeAllOff;
$("#ahLower").onchange = (e) => { G().autoHide = { ...(G().autoHide || {}), lower: Number(e.target.value) }; };
$("#ahCard").onchange = (e) => { G().autoHide = { ...(G().autoHide || {}), card: Number(e.target.value) }; };
$("#showPlayer").onclick = () => {
  const id = $("#anyPlayer").value;
  if (!id) return toast("Pick a player first.");
  showLower({ type: "player", id });
};
$("#showCustom").onclick = () => {
  const title = $("#cTitle").value.trim();
  const text = $("#cText").value.trim();
  if (!title && !text) return toast("Type a title or some text first.");
  showLower({ type: "custom", title, text });
};
$("#tickAdd").onclick = async () => {
  if (await addTicker($("#tickText").value.trim()).catch(() => false)) $("#tickText").value = "";
};
$("#tickText").onkeydown = (e) => {
  if (e.key === "Enter") $("#tickAdd").click();
};
$("#tickOn").onclick = () => {
  const tk = R.ticker.value || {};
  if (!tk.on && !(tk.items || []).length) {
    const text = $("#tickText").value.trim();
    if (!text) return toast("Add a message to the queue first.");
    $("#tickAdd").click();
  }
  send("ticker:set", { on: !tk.on });
};
$("#tickSpeed").onchange = (e) => send("ticker:set", { speed: e.target.value });
$("#tickSave").onclick = () => send("ticker:preset:save", { text: $("#tickText").value.trim() }).then(() => toast("Saved for later.", "ok"));

document.addEventListener("keydown", (e) => {
  if (e.target.closest && e.target.closest("input, select, textarea")) return;
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === "escape" || k === "0") return takeAllOff();
  if (k === "g") return $("#tBug").click();
  if (k === "t") return $("#tickOn").click();
  const l = LOWERS.find((b) => b.key === k);
  if (l) return showLower(l.spec);
  const c = cardList.find((b) => b.key === k);
  if (c) showCard(c.spec);
});
