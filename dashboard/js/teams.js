/* Teams & players: names, scorebug codes, colours, logos, squads and photos. Changes go live
   on the overlay as soon as they're saved. */
"use strict";

let selected = null;
let draft = null;
let dirty = false;
useReplicants(["teams", "matches"], render);

const ROLES = [["", "—"], ["bat", "Batter"], ["bowl", "Bowler"], ["all", "All-rounder"], ["wk", "Wicketkeeper"]];

function render() {
  const teams = R.teams.value || [];
  fill($("#tlist"), teams.map((t) => h("button", { class: t.id === selected ? "sel" : "", onclick: () => pick(t.id) },
    t.logo ? h("img", { class: "logo-sm", src: t.logo, alt: "" }) : h("span", { class: "swatch", style: { background: t.color, width: "28px", height: "28px", borderRadius: "6px" } }),
    h("span", { class: "grow" }, h("b", {}, t.name), h("div", { class: "meta" }, `${t.short} · ${t.group ? "Group " + t.group + " · " : ""}${(t.players || []).filter((p) => !p.inactive).length} players`)))));
  if (selected && !dirty) {
    draft = null;
    drawEditor();
  }
}

function pick(id) {
  if (dirty && !confirm("Discard unsaved changes to this team?")) return;
  selected = id;
  draft = null;
  dirty = false;
  render();
  drawEditor();
}
const touch = () => {
  dirty = true;
  $("#saveBtn") && $("#saveBtn").classList.add("go");
};

function drawEditor() {
  const box = $("#editor");
  const t = (R.teams.value || []).find((x) => x.id === selected);
  if (!t && !(draft && draft.isNew)) return fill(box, h("div", { class: "empty" }, "Pick a team."));
  if (!draft) draft = clone(t);
  const d = draft;
  const played = (R.matches.value || []).some((m) => m.events.length && m.teams.includes(d.id));
  const preview = h("span", { class: "chipPreview", style: { background: d.color, color: d.text } }, d.logo ? h("img", { src: d.logo, alt: "" }) : null, (d.short || "").toUpperCase() || "ABC");
  const upd = () => {
    preview.style.background = d.color;
    preview.style.color = d.text;
  };
  const color = (key, label) => h("label", {}, label, h("input", { type: "color", value: d[key], oninput: (e) => { d[key] = e.target.value; upd(); touch(); } }));

  const rows = (d.players || []).map((p, i) => playerRow(d, p, i));
  fill(box,
    h("div", { class: "row", style: { marginBottom: "10px" } }, h("h2", { class: "grow" }, d.isNew ? "New team" : d.name), preview),
    h("div", { class: "form" },
      h("label", {}, "Team name", h("input", { value: d.name || "", maxlength: 40, oninput: (e) => { d.name = e.target.value; touch(); } })),
      h("label", {}, "Scorebug code (2–5)", h("input", { value: d.short || "", maxlength: 5, oninput: (e) => { d.short = e.target.value.toUpperCase(); preview.lastChild.textContent = d.short; touch(); } })),
      h("label", {}, "Group", h("input", { value: d.group || "", maxlength: 4, oninput: (e) => { d.group = e.target.value; touch(); } }))),
    h("div", { class: "colors", style: { marginTop: "10px" } }, color("color", "Main colour"), color("color2", "Second colour"), color("text", "Text on main colour"),
      h("span", { class: "muted", style: { fontSize: "13px" } }, "The main colour fills the team block on the scorebug and cards.")),
    h("h3", { style: { marginTop: "14px" } }, "Logo"),
    assetPicker("logos", d.logo, (url) => { d.logo = url; touch(); drawEditor(); }),
    h("hr", { class: "sep" }),
    h("div", { class: "row" }, h("h3", { class: "grow" }, `Squad (${(d.players || []).filter((p) => !p.inactive).length})`),
      h("button", { class: "small", onclick: () => { d.players = d.players || []; d.players.push({ name: "", short: "", number: "", role: "", photo: "", captain: false, keeper: false }); touch(); drawEditor(); } }, "+ Add player"),
      h("button", { class: "small", onclick: () => pasteList(d) }, "Paste a list…")),
    h("table", { class: "players" },
      h("thead", {}, h("tr", {}, ["Photo", "#", "Full name", "Name on graphics", "Role", "C", "WK", ""].map((x) => h("th", {}, x)))),
      h("tbody", {}, rows.length ? rows : h("tr", {}, h("td", { colspan: 8, class: "muted" }, "No players yet.")))),
    h("p", { class: "muted", style: { fontSize: "13px" } }, "\"Name on graphics\" is optional: long names are shortened automatically (Muhammad Usman Tariq → M. Tariq)."),
    h("hr", { class: "sep" }),
    h("div", { class: "row" },
      h("button", { id: "saveBtn", class: dirty ? "go" : "primary", onclick: save }, "Save team"),
      h("button", { class: "ghost", onclick: () => { draft = null; dirty = false; if (d.isNew) selected = null; drawEditor(); } }, "Discard changes"),
      h("span", { class: "grow" }),
      !d.isNew ? h("button", { class: "danger", disabled: played, title: played ? "This team has played" : "", onclick: () => removeTeam(d) }, "Delete team") : null));
}

function playerRow(d, p, i) {
  const set = (k) => (e) => {
    p[k] = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    touch();
  };
  return h("tr", { style: p.inactive ? { opacity: 0.5 } : null },
    h("td", {}, h("span", { class: "ph", title: "Pick a photo", onclick: () => photoDialog(p) }, p.photo ? h("img", { src: p.photo, alt: "" }) : "photo")),
    h("td", { style: { width: "64px" } }, h("input", { value: p.number || "", maxlength: 3, oninput: set("number") })),
    h("td", {}, h("input", { value: p.name || "", maxlength: 40, placeholder: "Full name", oninput: set("name") })),
    h("td", {}, h("input", { value: p.short || "", maxlength: 20, placeholder: "auto", oninput: set("short") })),
    h("td", {}, h("select", { onchange: set("role") }, ROLES.map(([v, l]) => h("option", { value: v, selected: (p.role || "") === v }, l)))),
    h("td", {}, h("input", { type: "checkbox", checked: !!p.captain, onchange: set("captain") })),
    h("td", {}, h("input", { type: "checkbox", checked: !!p.keeper, onchange: set("keeper") })),
    h("td", {}, h("button", { class: "small danger", title: "Remove (players who have played are kept on file)", onclick: () => { d.players.splice(i, 1); touch(); drawEditor(); } }, "×")));
}

function photoDialog(p) {
  const dlg = $("#dlg");
  fill(dlg, h("h2", {}, `Photo for ${p.name || "this player"}`), h("p", { class: "muted" }, "Square head-and-shoulders shots work best. Upload in the Assets tab → Player photos."),
    assetPicker("photos", p.photo, (url) => { p.photo = url; touch(); dlg.close(); drawEditor(); }),
    h("div", { class: "row", style: { marginTop: "12px" } }, h("button", { class: "ghost", onclick: () => dlg.close() }, "Close")));
  dlg.showModal();
}

function pasteList(d) {
  const dlg = $("#dlg");
  fill(dlg, h("h2", {}, "Paste a squad"),
    h("p", { class: "muted" }, "One player per line: name, role, shirt number. Role and number are optional. Roles: bat, bowl, all, wk. Add (c) after a name for the captain."),
    h("textarea", { id: "paste", rows: 12, placeholder: "Ali Raza (c), bat, 7\nUsman Khan, wk, 1\nHamza Malik, all\n…" }),
    h("label", { class: "inline", style: { marginTop: "8px" } }, h("input", { type: "checkbox", id: "replace" }), "Replace the current squad"),
    h("div", { class: "row", style: { marginTop: "12px" } },
      h("button", { class: "go", onclick: () => {
        const lines = $("#paste").value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const list = lines.map((line) => {
          const [rawName, role = "", number = ""] = line.split(/\s*[,;\t]\s*/);
          const captain = /\(c\)/i.test(rawName);
          const r = role.toLowerCase();
          const roleKey = r.startsWith("wk") || r.startsWith("keep") ? "wk" : r.startsWith("bowl") ? "bowl" : r.startsWith("all") ? "all" : r.startsWith("bat") ? "bat" : "";
          return { name: rawName.replace(/\(c\)/i, "").trim(), short: "", number: number.replace(/\D/g, "").slice(0, 3), role: roleKey, photo: "", captain, keeper: roleKey === "wk" };
        }).filter((p) => p.name);
        d.players = $("#replace").checked ? list : (d.players || []).concat(list);
        touch();
        dlg.close();
        drawEditor();
        toast(`${list.length} players added. Press Save team to keep them.`, "ok");
      } }, "Add players"),
      h("button", { class: "ghost", onclick: () => dlg.close() }, "Cancel")));
  dlg.showModal();
}

async function save() {
  const d = draft;
  try {
    const res = await send("team:save", { id: d.isNew ? undefined : d.id, name: d.name, short: d.short, group: d.group, color: d.color, color2: d.color2, text: d.text, logo: d.logo, players: d.players || [] });
    selected = res.id;
    draft = null;
    dirty = false;
    toast("Team saved: the overlay uses it straight away.", "ok");
    render();
    drawEditor();
  } catch (_) { /* shown */ }
}

function removeTeam(d) {
  if (!confirm(`Delete ${d.name}? Fixtures that use it go back to "TBD".`)) return;
  send("team:delete", { id: d.id }).then(() => {
    selected = null;
    draft = null;
    dirty = false;
    drawEditor();
  });
}

$("#new").onclick = () => {
  if (dirty && !confirm("Discard unsaved changes?")) return;
  selected = null;
  draft = { isNew: true, name: "", short: "", group: "", color: "#0B4EA2", color2: "#4DB848", text: "#FFFFFF", logo: "", players: [] };
  dirty = true;
  drawEditor();
};

window.addEventListener("beforeunload", (e) => {
  if (dirty) e.preventDefault();
});
