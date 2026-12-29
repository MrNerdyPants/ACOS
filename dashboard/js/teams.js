/* Teams & players: names, scorebug codes, colours, logos, squads and photos. Changes go live
   on the overlay as soon as they're saved.
   Team managers: each team can have a manager who keeps their own squad, photos and logo up to
   date on the team page (/asl-cricket/team). The editor invites them, and approves or sends back
   what they submit (extension/managers.js). */
"use strict";

let selected = null;
let draft = null;
let dirty = false;
useReplicants(["teams", "matches", "teamDrafts", "teamManagers", "tournament"], render);

const ROLES = [["", "—"], ["bat", "Batter"], ["bowl", "Bowler"], ["all", "All-rounder"], ["wk", "Wicketkeeper"]];

function render() {
  const teams = R.teams.value || [];
  fill($("#tlist"), teams.map((t) => h("button", { class: t.id === selected ? "sel" : "", onclick: () => pick(t.id) },
    t.logo ? h("img", { class: "logo-sm", src: t.logo, alt: "" }) : h("span", { class: "swatch", style: { background: t.color, width: "28px", height: "28px", borderRadius: "6px" } }),
    h("span", { class: "grow" }, h("b", {}, t.name), waiting(t.id) ? h("span", { class: "pill warn" }, "Waiting for approval") : null,
      h("div", { class: "meta" }, `${t.short} · ${t.group ? "Group " + t.group + " · " : ""}${(t.players || []).filter((p) => !p.inactive).length} players${managerOf(t.id).state === "active" ? " · manager" : ""}`)))));
  drawManagersCard();
  drawManager();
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
    d.isNew ? null : mgrBox,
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

// ---------------------------------------------------------------- team managers
const mgrBox = h("div");
const when = (iso) => (iso ? new Date(iso).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
const managerOf = (id) => ((R.teamManagers && R.teamManagers.value) || {})[id] || { state: "none" };
const draftOf = (id) => ((R.teamDrafts && R.teamDrafts.value) || {})[id] || null;
const waiting = (id) => (draftOf(id) || {}).status === "submitted";
const deadline = () => (R.tournament && R.tournament.value && R.tournament.value.squadDeadline) || null;
const isOpen = () => !deadline() || Date.parse(deadline()) > Date.now();
const teamPage = () => `${location.origin}/asl-cricket/team`;

function drawManagersCard() {
  const box = $("#managers");
  const open = isOpen();
  const waitingCount = (R.teams.value || []).filter((t) => waiting(t.id)).length;
  fill(box,
    h("h3", {}, "Team managers"),
    h("p", { style: { margin: "4px 0" } }, "Squad deadline: ", h("b", {}, deadline() ? when(deadline()) : "not set"), " ", open ? null : h("span", { class: "pill" }, "closed")),
    h("p", { class: "muted", style: { fontSize: "13px", margin: "0 0 8px" } }, open
      ? "Until then, managers can change their squads on the team page. After it, the team page is read-only and invites stop working."
      : "The team page is read-only and invites don't work. Move the deadline to reopen it."),
    waitingCount ? h("p", { style: { margin: "0 0 8px" } }, h("span", { class: "pill warn" }, `${waitingCount} waiting for approval`)) : null,
    h("div", { class: "row" },
      h("button", { class: "small", onclick: changeDeadline }, "Change deadline"),
      h("button", { class: "small", onclick: () => navigator.clipboard.writeText(teamPage()).then(() => toast("Team page address copied.", "ok")) }, "Copy team page address")));
}

function changeDeadline() {
  const dlg = $("#dlg");
  const pad = (n) => String(n).padStart(2, "0");
  const d = deadline() ? new Date(deadline()) : new Date();
  const input = h("input", { type: "datetime-local", value: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` });
  fill(dlg, h("h2", {}, "Squad deadline"),
    h("p", { class: "muted" }, "Team managers can change their squads until then. After it, the team page is read-only and invites stop working; you can still approve what was submitted."),
    h("label", {}, "Deadline (this computer's time)", input),
    h("div", { class: "row", style: { marginTop: "12px" } },
      h("button", { class: "primary", onclick: async () => {
        if (!input.value) return toast("Pick a date and time.", "error");
        await send("tournament:save", { squadDeadline: new Date(input.value).toISOString() });
        dlg.close();
        toast("Squad deadline saved.", "ok");
      } }, "Save"),
      h("button", { class: "ghost", onclick: () => dlg.close() }, "Cancel")));
  dlg.showModal();
}

function drawManager() {
  const id = selected;
  const team = (R.teams.value || []).find((t) => t.id === id);
  if (!team) return fill(mgrBox);
  const m = managerOf(id);
  const open = isOpen();
  const lines = {
    none: ["No manager yet.", "Invite the team's manager to keep their own squad, photos and logo up to date. You approve every change before it goes on air."],
    invited: ["Invite sent, not opened yet.", `It works once, until ${when(m.inviteExpiresAt)}.`],
    expired: ["The invite expired without being opened.", `It ran out ${when(m.inviteExpiresAt)}. Send a new one.`],
    active: ["Manager active.", `Since ${when(m.activeSince)}, when the invite was opened.`],
  }[m.state] || ["", ""];
  const locked = m.lockedUntil && Date.parse(m.lockedUntil) > Date.now();
  fill(mgrBox,
    h("div", { class: "mgr" },
      h("h3", {}, "Team manager"),
      h("div", { class: "state" }, h("b", {}, lines[0]), " ", lines[1], locked ? h("div", { style: { color: "#ffd27a", marginTop: "4px" } }, `Sign-in locked until ${when(m.lockedUntil)} after too many wrong passwords.`) : null),
      h("div", { class: "row" },
        h("button", { class: "small primary", disabled: !open, title: open ? "" : "The squad deadline has passed", onclick: () => invite(team, m) }, m.state === "none" ? "Invite manager" : "New invite"),
        m.state === "invited" || m.state === "active" ? h("button", { class: "small danger", onclick: () => cancelAccess(team) }, "Cancel access") : null)),
    approvalBox(team));
}

function invite(team, m) {
  const dlg = $("#dlg");
  const go = async () => {
    const r = await send("team:invite", { id: team.id });
    const link = `${teamPage()}/#invite=${r.token}`;
    fill(dlg, h("h2", {}, `Invite for ${team.name}'s manager`),
      h("code", { class: "linkbox" }, link),
      h("p", {}, `Give it to the team's manager directly: in person, by phone or in a private message, never in a group. It works once, until ${when(r.expiresAt)}. They choose their own password when they open it.`),
      h("p", { class: "muted", style: { fontSize: "13px" } }, "It's shown only now. If the manager says the link was already used and it wasn't them, press Cancel access, then send a new invite."),
      h("div", { class: "row", style: { marginTop: "12px" } },
        h("button", { class: "primary", onclick: () => navigator.clipboard.writeText(link).then(() => toast("Copied.", "ok"), () => toast("Couldn't copy: select the link and copy it by hand.", "error")) }, "Copy link"),
        h("button", { class: "ghost", onclick: () => dlg.close() }, "Done")));
  };
  if (m.state === "none") return go().then(() => dlg.showModal(), () => {});
  fill(dlg, h("h2", {}, "Send a new invite?"),
    h("p", {}, "A new invite replaces the current one and the manager's password: they're signed out and need the new link. Their draft is kept."),
    h("div", { class: "row", style: { marginTop: "12px" } }, h("button", { class: "primary", onclick: () => go().catch(() => dlg.close()) }, "New invite"), h("button", { class: "ghost", onclick: () => dlg.close() }, "Cancel")));
  dlg.showModal();
}

function cancelAccess(team) {
  const dlg = $("#dlg");
  fill(dlg, h("h2", {}, `Cancel ${team.name}'s manager access?`),
    h("p", {}, "The invite and the password stop working at once, and the manager is signed out. Their draft is kept: you can still approve or send back what they submitted."),
    h("div", { class: "row", style: { marginTop: "12px" } },
      h("button", { class: "danger", onclick: async () => { await send("team:cancelAccess", { id: team.id }).catch(() => {}); dlg.close(); toast("Access cancelled.", "ok"); } }, "Cancel access"),
      h("button", { class: "ghost", onclick: () => dlg.close() }, "Keep")));
  dlg.showModal();
}
$("#dlg").addEventListener("close", () => $("#dlg").replaceChildren());

// What the manager's draft would change on air: the same comparison the server makes.
function changesOf(team, d) {
  const live = new Map((team.players || []).filter((p) => !p.inactive).map((p) => [p.id, p]));
  const fields = [["name", "Name"], ["short", "Name on graphics"], ["number", "Number"], ["role", "Role"], ["photo", "Photo"], ["captain", "Captain"], ["keeper", "Wicketkeeper"]];
  const norm = (p, k) => (k === "captain" || k === "keeper" ? !!p[k] : String(p[k] ?? ""));
  const out = { logo: (d.logo || "") !== (team.logo || "") ? [team.logo || "", d.logo || ""] : null, added: [], removed: [], changed: [] };
  for (const p of d.players || []) {
    const old = live.get(p.id);
    if (!old) { out.added.push(p); continue; }
    live.delete(p.id);
    const diff = fields.filter(([k]) => norm(p, k) !== norm(old, k)).map(([k, label]) => ({ k, label, from: norm(old, k), to: norm(p, k) }));
    if (diff.length) out.changed.push({ p, diff });
  }
  out.removed = [...live.values()];
  return out;
}
const thumb = (url) => (url ? h("img", { class: "thumb", src: url, alt: "" }) : h("span", { class: "thumb empty" }, "none"));
const roleName = (r) => ({ bat: "Batter", bowl: "Bowler", all: "All-rounder", wk: "Wicketkeeper" })[r] || "—";
const shown = (k, v) => (k === "photo" ? thumb(v) : k === "role" ? roleName(v) : typeof v === "boolean" ? (v ? "yes" : "no") : v || "—");

function approvalBox(team) {
  const d = draftOf(team.id);
  if (!d) return null;
  if (d.status === "draft") return h("p", { class: "muted", style: { fontSize: "13px" } }, `The manager is working on a draft (not submitted yet; last saved ${when(d.updatedAt)}).`);
  if (d.status === "sent-back") return h("p", { class: "muted", style: { fontSize: "13px" } }, `Sent back ${when(d.decidedAt)} by ${d.decidedBy}: "${d.note}". Waiting for the manager.`);
  if (d.status === "approved") return h("p", { class: "muted", style: { fontSize: "13px" } }, `Last approval: ${when(d.decidedAt)} by ${d.decidedBy}.`);
  const c = changesOf(team, d);
  const items = [];
  if (c.logo) items.push(h("li", {}, h("span", { class: "k" }, "Logo"), thumb(c.logo[0]), "→", thumb(c.logo[1])));
  for (const p of c.added) items.push(h("li", {}, h("span", { class: "k", style: { color: "#8fe39a" } }, "New"), thumb(p.photo), h("b", {}, p.name), `#${p.number || "–"} · ${roleName(p.role)}${p.captain ? " · captain" : ""}${p.keeper ? " · keeper" : ""}`));
  for (const { p, diff } of c.changed) items.push(h("li", {}, h("span", { class: "k" }, "Changed"), h("b", {}, p.name), diff.map((x) => h("span", {}, `${x.label}: `, shown(x.k, x.from), " → ", shown(x.k, x.to)))));
  for (const p of c.removed) items.push(h("li", {}, h("span", { class: "k", style: { color: "#ff9da0" } }, "Removed"), h("b", {}, p.name), h("span", { class: "muted" }, "(kept as inactive if they've played)")));
  return h("div", { class: "mgr approval" },
    h("h3", {}, "Waiting for approval"),
    h("div", { class: "state" }, `Submitted ${when(d.submittedAt)}. Check every change: it goes on air when you approve.`),
    h("ul", { class: "diff" }, items.length ? items : h("li", {}, "No changes.")),
    h("div", { class: "row" },
      h("button", { class: "go small", onclick: () => approve(team) }, "Approve"),
      h("button", { class: "small", onclick: () => sendBack(team) }, "Send back…")));
}

async function approve(team) {
  if (dirty) return toast("Save or discard your own changes to this team first.", "error");
  try {
    await send("team:approve", { id: team.id });
    toast(`${team.name}: changes approved and live.`, "ok");
  } catch (_) { /* shown */ }
}

function sendBack(team) {
  const dlg = $("#dlg");
  const note = h("textarea", { rows: 4, maxlength: 300, placeholder: "For example: the photo for #7 is blurry, please use a clearer one." });
  fill(dlg, h("h2", {}, `Send ${team.name}'s changes back`),
    h("p", { class: "muted" }, "The manager sees your note on the team page, makes the changes and submits again. Nothing goes on air."),
    h("label", {}, "What needs changing", note),
    h("div", { class: "row", style: { marginTop: "12px" } },
      h("button", { class: "primary", onclick: async () => {
        try { await send("team:sendBack", { id: team.id, note: note.value }); dlg.close(); toast("Sent back with your note.", "ok"); } catch (_) { /* shown */ }
      } }, "Send back"),
      h("button", { class: "ghost", onclick: () => dlg.close() }, "Cancel")));
  dlg.showModal();
}
