/* Design studio: edit a draft of the on-air look with a live preview, then apply it. */
"use strict";
const Th = window.CricketThemes;

let draft = null; // local copy of themeDraft being edited
let pushTimer = null;
let built = false;
useReplicants(["themeDraft", "theme", "themePresets"], sync);
const fontsRep = assetReplicant("fonts");
fontsRep.on("change", () => built && build());

const get = (obj, path) => path.split(".").reduce((o, k) => (o == null ? o : o[k]), obj);
const set = (obj, path, value) => {
  const keys = path.split(".");
  let o = obj;
  for (const k of keys.slice(0, -1)) o = o[k] = o[k] || {};
  o[keys[keys.length - 1]] = value;
};

function sync() {
  const incoming = R.themeDraft.value;
  if (!incoming) return;
  // Rebuild the controls only when the draft changes from outside (load preset, revert,
  // another device). Our own pushes echo back and are ignored, so typing is never interrupted.
  const json = JSON.stringify(incoming);
  if (pushed.includes(json)) return showDiff();
  if (!draft || json !== JSON.stringify(draft)) {
    draft = clone(incoming);
    build();
  }
  showDiff();
}

function change(path, value) {
  set(draft, path, value);
  clearTimeout(pushTimer);
  pushTimer = setTimeout(push, 120);
}
// The server stores Th.normalize(draft); we remember the last few we sent so their echoes are
// recognised even if they arrive after a newer edit.
const pushed = [];
function push() {
  pushed.push(JSON.stringify(Th.normalize(clone(draft))));
  if (pushed.length > 20) pushed.shift();
  send("theme:draft", { theme: draft }, { quiet: true }).catch(() => {});
  if ($("#liveEdit").checked) send("theme:apply", { theme: draft, syncDraft: false }, { quiet: true }).catch(() => {});
  showDiff();
}
function showDiff() {
  const same = JSON.stringify(Th.normalize(draft)) === JSON.stringify(Th.normalize(R.theme.value));
  $("#diff").textContent = same ? "The draft matches what's on air." : "Draft differs from what's on air.";
  $("#apply").disabled = same;
}

// ------------------------------------------------------------------ controls
function range(path, label, min, max, step = 1, fmt = (v) => v) {
  const v = get(draft, path);
  const out = h("output", {}, fmt(v));
  return h("label", { class: "full" }, label, h("div", { class: "rangeRow" },
    h("input", { type: "range", min, max, step, value: v, oninput: (e) => { const n = Number(e.target.value); out.textContent = fmt(n); change(path, n); } }), out));
}
function select(path, label, options, cls = "") {
  const v = get(draft, path);
  return h("label", { class: cls }, label, h("select", { onchange: (e) => change(path, e.target.value) }, options.map(([val, text]) => h("option", { value: val, selected: v === val }, text))));
}
function check(path, label, cls = "") {
  return h("label", { class: `inline ${cls}` }, h("input", { type: "checkbox", checked: !!get(draft, path), onchange: (e) => change(path, e.target.checked) }), label);
}
function text(path, label, cls = "", max = 60) {
  return h("label", { class: cls }, label, h("input", { value: get(draft, path) || "", maxlength: max, oninput: (e) => change(path, e.target.value) }));
}
function color(path, label) {
  return h("label", { class: "colorRow" }, h("input", { type: "color", value: get(draft, path), oninput: (e) => change(path, e.target.value) }), label);
}
function section(title, open, ...kids) {
  return h("details", { open }, h("summary", {}, title), h("div", { class: "inner" }, kids));
}

function build() {
  built = true;
  const fonts = [...new Set([...Th.FONTS, ...(fontsRep.status === "declared" ? fontsRep.value || [] : []).map((a) => a.name)])].map((f) => [f, f]);
  const presets = R.themePresets.value || [];
  const openState = $$("#controls details").map((d) => d.open);
  const COLORS = [["panel", "Panel"], ["panel2", "Panel, second"], ["text", "Text"], ["muted", "Quiet text"], ["accent", "Accent band"], ["accent2", "Accent, second"],
    ["highlight", "Highlight"], ["four", "Four"], ["six", "Six"], ["wicket", "Wicket"], ["extra", "Extras"], ["dot", "Dot ball"], ["tickerBg", "Ticker"], ["tickerText", "Ticker text"]];

  const sections = [
    h("div", { class: "card", style: { marginBottom: "8px" } },
      h("div", { class: "row" }, h("h2", { class: "grow" }, "Design studio"), h("span", { class: "muted" }, draft.name)),
      h("div", { class: "row" },
        h("select", { id: "presetSel", class: "grow" }, presets.map((p) => h("option", { value: p.name }, p.name))),
        h("button", { class: "small", onclick: loadPreset }, "Load"),
        h("button", { class: "small", onclick: savePreset }, "Save as…"),
        h("button", { class: "small danger", onclick: deletePreset }, "Delete")),
      h("div", { class: "row", style: { marginTop: "8px" } },
        h("button", { class: "small ghost", onclick: () => download(`asl-design-${(draft.name || "design").replace(/\W+/g, "-")}.json`, JSON.stringify(draft, null, 2)) }, "Export design"),
        h("label", { class: "inline small", style: { fontSize: "13px" } }, h("span", { class: "btn small ghost", style: { display: "inline-flex", alignItems: "center" } }, "Import design"),
          h("input", { type: "file", accept: "application/json,.json", style: { display: "none" }, onchange: importDesign })))),
    section("Layout", true,
      h("div", { class: "skins full" }, Th.SKINS.map((s) => h("button", { class: draft.skin === s.id ? "sel" : "", onclick: () => { change("skin", s.id); build(); } }, h("b", {}, s.name), h("small", {}, s.note)))),
      select("position.v", "Top or bottom", [["bottom", "Bottom"], ["top", "Top"]]),
      select("position.h", "Side (corner box)", [["left", "Left"], ["center", "Centre"], ["right", "Right"]]),
      range("position.x", "Side margin", 0, 300, 2, (v) => `${v}px`),
      range("position.y", "Edge margin", 0, 300, 2, (v) => `${v}px`),
      range("scale", "Size", 0.6, 1.5, 0.05, (v) => `${Math.round(v * 100)}%`)),
    section("Colours", false,
      check("useTeamColors", "Team block uses each team's own colours", "full"),
      ...COLORS.map(([k, l]) => color(`colors.${k}`, l))),
    section("Type and shape", false,
      select("fonts.display", "Headline and number font", fonts),
      select("fonts.body", "Text font", fonts),
      check("uppercase", "Names in capitals", "full"),
      range("radius", "Corner rounding", 0, 40, 1, (v) => `${v}px`),
      range("opacity", "Panel opacity", 0.3, 1, 0.02, (v) => `${Math.round(v * 100)}%`),
      range("shadow", "Shadow", 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`),
      h("p", { class: "muted full", style: { fontSize: "12px" } }, "Upload your own .woff2 or .ttf fonts in the Assets tab → Fonts; they appear in the font lists by file name.")),
    section("Motion", false,
      select("animation.style", "Entrances", [["slide", "Slide"], ["fade", "Fade"], ["pop", "Pop"], ["none", "None (cut)"]]),
      range("animation.speed", "Speed", 0.25, 3, 0.05, (v) => `${v}×`),
      range("flash.durationMs", "Flash on screen for", 1000, 8000, 100, (v) => `${(v / 1000).toFixed(1)} s`)),
    section("Flashes", false,
      check("flash.four", "FOUR"), text("flash.fourText", "FOUR text", "", 24),
      check("flash.six", "SIX"), text("flash.sixText", "SIX text", "", 24),
      check("flash.wicket", "WICKET"), text("flash.wicketText", "WICKET text", "", 24),
      check("flash.freeHit", "FREE HIT"), text("flash.freeHitText", "FREE HIT text", "", 24),
      check("flash.milestone", "Batting milestones"),
      h("label", {}, "Milestones (runs)", h("input", { value: (draft.flash.milestones || []).join(", "), oninput: (e) => change("flash.milestones", e.target.value.split(/[^\d]+/).map(Number).filter(Boolean)) }))),
    section("What the scorebug shows", false,
      check("show.logos", "Team logos"), check("show.thisOver", "This over"), check("show.bowler", "Bowler"), check("show.crr", "Run rate"),
      check("show.rrr", "Required rate"), check("show.projected", "Projected score"), check("show.partnership", "Partnership"), check("show.matchTitle", "Match title")),
    section("Brand mark", false,
      check("brand.on", "Show the brand mark"), check("brand.plate", "White plate behind the logo"),
      text("brand.title", "Title", "", 40), text("brand.subtitle", "Subtitle", "", 60),
      select("brand.corner", "Corner", [["top-right", "Top right"], ["top-left", "Top left"], ["bottom-right", "Bottom right"], ["bottom-left", "Bottom left"]], "full"),
      h("div", { class: "full" }, h("span", { class: "muted", style: { fontSize: "13px" } }, "Logo (Assets → Brand marks)"), assetPicker("brand", draft.brand.logo, (url) => change("brand.logo", url)))),
    section("Card background", false,
      h("div", { class: "full" }, h("span", { class: "muted", style: { fontSize: "13px" } }, "Image behind full-screen cards (Assets → Backgrounds)"), assetPicker("backgrounds", draft.background, (url) => change("background", url)))),
    section("Custom CSS (advanced)", false,
      h("label", { class: "full" }, "Applied on top of everything above. Example: .a-info { letter-spacing: .1em }",
        h("textarea", { rows: 8, spellcheck: "false", oninput: (e) => change("customCss", e.target.value) }, draft.customCss || ""))),
  ];
  fill($("#controls"), sections);
  $$("#controls details").forEach((d, i) => { if (openState[i] !== undefined) d.open = openState[i]; });
  const sel = $("#presetSel");
  if (sel && presets.some((p) => p.name === draft.name)) sel.value = draft.name;
}

function loadPreset() {
  const name = $("#presetSel").value;
  const p = (R.themePresets.value || []).find((x) => x.name === name);
  if (!p) return;
  draft = clone(p);
  push();
  build();
  toast(`Loaded "${name}" into the draft. Apply to air when you're happy.`, "ok");
}
function savePreset() {
  const dlg = $("#dlg");
  fill(dlg, h("h2", {}, "Save the draft as a design"), h("label", {}, "Name", h("input", { id: "pn", value: draft.name || "", maxlength: 40 })),
    h("div", { class: "row", style: { marginTop: "12px" } },
      h("button", { class: "go", onclick: async () => {
        const name = $("#pn").value.trim();
        if (!name) return;
        draft.name = name;
        push();
        try { await send("preset:save", { name, theme: draft }); dlg.close(); toast(`Saved "${name}".`, "ok"); } catch (_) { /* shown */ }
      } }, "Save"),
      h("button", { class: "ghost", onclick: () => dlg.close() }, "Cancel")));
  dlg.showModal();
}
function deletePreset() {
  const name = $("#presetSel").value;
  if (name && confirm(`Delete the saved design "${name}"?`)) send("preset:delete", { name });
}
function importDesign(e) {
  const file = e.target.files[0];
  if (!file) return;
  file.text().then((txt) => {
    try {
      draft = Th.normalize(JSON.parse(txt));
      push();
      build();
      toast("Design imported into the draft.", "ok");
    } catch (err) {
      toast("That file isn't a design export.", "error");
    }
  });
}

// ------------------------------------------------------------------ preview
const pv = $("#pv");
function previewUrl() {
  const q = new URLSearchParams({ theme: "draft", preview: $("#scene").value });
  if ($("#bg").value) q.set("bg", $("#bg").value);
  if ($("#sample").checked) q.set("sample", "1");
  return graphicUrl("overlay.html", q.toString());
}
const reload = () => { pv.src = previewUrl(); };
for (const id of ["#scene", "#bg", "#sample"]) $(id).onchange = reload;
reload();
const fit = () => { pv.style.transform = `scale(${$("#monitor").clientWidth / 1920})`; };
new ResizeObserver(fit).observe($("#monitor"));

$("#apply").onclick = async () => {
  // The server writes both the live theme and the draft, so nothing races.
  clearTimeout(pushTimer);
  await send("theme:apply", { theme: draft });
  toast("The new design is on air.", "ok");
  showDiff();
};
$("#revert").onclick = async () => {
  await send("theme:revertDraft");
  toast("The draft now matches what's on air.");
};
