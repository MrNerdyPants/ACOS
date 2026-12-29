/* The team page: a team manager keeps their own squad up to date. Every change is saved as a
   draft as they go; nothing reaches air until they submit it and the editor approves.
   Server side: extension/api/team.js and extension/managers.js. */
"use strict";

const app = document.getElementById("app");
const ROLES = [["", "Role…"], ["bat", "Batter"], ["bowl", "Bowler"], ["all", "All-rounder"], ["wk", "Wicketkeeper"]];

/** Element builder; text is never parsed as HTML. */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}
const fill = (el, ...kids) => (el.replaceChildren(...kids.flat().filter((k) => k != null && k !== false)), el);
const when = (iso) => (iso ? new Date(iso).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
// Images already on air are public at /asl-cricket/media/…; uploads waiting for approval are served as they are.
const display = (url) => (!url ? "" : url.startsWith("/assets/asl-cricket/") ? `/asl-cricket/media/${url.slice("/assets/asl-cricket/".length)}` : url);

async function api(path, { body, raw, type } = {}) {
  const opts = { credentials: "same-origin", headers: {} };
  if (body !== undefined || raw) {
    opts.method = "POST";
    opts.headers["X-ACOS-Team"] = "1";
  }
  if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  if (raw) {
    opts.headers["Content-Type"] = type;
    opts.body = raw;
  }
  let r;
  try {
    r = await fetch(`/asl-cricket/team/api/${path}`, opts);
  } catch (_) {
    throw Object.assign(new Error("Couldn't reach the server. Check the connection and try again."), { code: "OFFLINE" });
  }
  const j = await r.json().catch(() => ({ ok: false, error: { message: "Something went wrong. Try again." } }));
  if (!j.ok) {
    if (j.error.code === "SIGNED_OUT" && state) signInView("You were signed out (after 12 hours, or because the editor changed your access). Sign in again.");
    throw Object.assign(new Error(j.error.message), { code: j.error.code });
  }
  return j.result;
}

let state = null; // what the server says: { team, draft, deadline, open }
let work = null; // the squad being edited: { logo, players }
let saveTimer = null;
let saving = null; // the save in progress (a promise)
let again = false;

start();
async function start() {
  const invite = /^#invite=([\w-]{20,100})$/.exec(location.hash);
  if (invite) return inviteView(invite[1]);
  try {
    show(await api("me"));
  } catch (e) {
    if (e.code === "SIGNED_OUT") signInView();
    else fill(app, h("div", { class: "card narrow" }, h("p", { class: "error" }, e.message)));
  }
}

// ---------------------------------------------------------------- invite and sign-in
function passwordFields() {
  return {
    pw: h("input", { type: "password", autocomplete: "new-password", required: true, minlength: "12", maxlength: "128" }),
    again: h("input", { type: "password", autocomplete: "new-password", required: true }),
  };
}

function inviteView(token) {
  const f = passwordFields();
  const err = h("p", { class: "error", role: "alert" });
  const btn = h("button", { class: "primary", type: "submit" }, "Save my password and open my team");
  const form = h("form", {}, h("label", {}, "Choose a password", f.pw), h("label", {}, "Type it again", f.again),
    h("p", { class: "muted small" }, "At least 12 characters. A short sentence is easy to remember and hard to guess."), err, btn);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    if (f.pw.value !== f.again.value) { err.textContent = "The two passwords don't match."; return; }
    btn.disabled = true;
    try {
      const v = await api("invite", { body: { token, password: f.pw.value } });
      history.replaceState(null, "", location.pathname); // the invite is used up; don't keep it in the address bar
      show(v);
    } catch (ex) {
      btn.disabled = false;
      if (["INVITE_USED", "INVITE_EXPIRED", "BAD_INVITE"].includes(ex.code)) {
        history.replaceState(null, "", location.pathname);
        fill(app, h("div", { class: "card narrow" }, h("h1", {}, "This invite doesn't work"), h("p", {}, ex.message),
          h("button", { onclick: () => signInView() }, "I already have a password: sign in")));
      } else err.textContent = ex.message;
    }
  });
  fill(app, h("div", { class: "card narrow" },
    h("h1", {}, "Set up your team page"),
    h("p", {}, "Choose your password. From now on you'll sign in here with your team and this password."),
    h("p", { class: "muted small" }, "This invite link works once. Keep your password to yourself: the editor still checks every change before it goes on air."),
    form));
  f.pw.focus();
}

async function signInView(message) {
  state = null;
  work = null;
  document.getElementById("signout").hidden = true;
  let teams = [];
  try { teams = await api("teams"); } catch (_) { /* the form still works */ }
  const team = h("select", { required: true }, h("option", { value: "" }, "Pick your team…"),
    teams.map((t) => h("option", { value: t.id }, t.hasManager ? t.name : `${t.name} (no account yet)`)));
  const pw = h("input", { type: "password", autocomplete: "current-password", required: true });
  const err = h("p", { class: "error", role: "alert" }, message || "");
  const btn = h("button", { class: "primary", type: "submit" }, "Sign in");
  const form = h("form", {}, h("label", {}, "Team", team), h("label", {}, "Password", pw), err, btn);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    btn.disabled = true;
    try {
      show(await api("signin", { body: { team: team.value, password: pw.value } }));
    } catch (ex) {
      err.textContent = ex.message;
      btn.disabled = false;
    }
  });
  fill(app, h("div", { class: "card narrow" }, h("h1", {}, "Sign in"),
    h("p", { class: "muted" }, "For team managers. You got your password when you opened the invite from the editor."),
    form,
    h("p", { class: "muted small" }, "Forgot your password? Ask the editor for a new invite.")));
}

document.getElementById("signout").addEventListener("click", async () => {
  await flush();
  await api("signout", { body: {} }).catch(() => {});
  signInView();
});

// ---------------------------------------------------------------- the squad
function show(v) {
  state = v;
  const src = v.draft || { logo: v.team.logo, players: v.team.players };
  work = { logo: src.logo || "", players: src.players.map((p) => ({ ...p })) };
  document.getElementById("signout").hidden = false;
  render();
}

const banner = h("div");
const savedText = h("span", { class: "saved" });
const submitBtn = h("button", { class: "go", type: "button", onclick: () => submit() }, "Submit for approval");
const logoBox = h("div", { class: "logo" });
const list = h("div", { class: "players" });
const countText = h("h2", { class: "grow" });

function render() {
  const t = state.team;
  const ro = !state.open;
  fill(app,
    h("div", { class: "teamhead" }, h("span", { class: "chip", style: { background: t.color, color: t.text } }, t.short), h("h1", { class: "grow" }, t.name)),
    banner,
    h("p", { class: "muted small" }, ro
      ? `The squad deadline passed on ${when(state.deadline)}. This page is read-only; ask the editor if something must still change.`
      : `You can make changes until ${when(state.deadline)}. The team name, code and colours are set by the editor.`),
    h("section", { class: "card" }, h("h2", {}, "Logo"), logoBox),
    h("section", { class: "card" },
      h("div", { class: "row" }, countText, ro ? null : h("button", { type: "button", onclick: addPlayer }, "+ Add player")),
      h("p", { class: "muted small" }, "Square head-and-shoulders photos work best. Players who have already played stay on the scorecards even if you remove them here."),
      list),
    ro ? null : h("div", { class: "bar" }, h("div", { class: "inner" }, savedText, submitBtn)));
  renderStatus();
  renderLogo();
  renderPlayers();
}

function renderStatus() {
  const d = state.draft;
  const status = d ? d.status : "live";
  const note = d && d.note ? h("p", { class: "note" }, h("b", {}, "The editor's note"), d.note) : null;
  const text = {
    live: ["Your squad as it is on air now", "Make your changes below; they're saved as a draft as you go. Nothing changes on air until you press Submit for approval and the editor approves."],
    draft: ["Draft: not submitted yet", d && d.lastStatus === "submitted"
      ? "You changed a submitted squad, so it's a draft again. Press Submit for approval when you're ready."
      : "Nothing changes on air until you submit and the editor approves."],
    submitted: ["Waiting for the editor's approval", `Submitted ${when(d && d.submittedAt)}. You can still make changes; they become a draft again until you submit.`],
    "sent-back": ["Sent back by the editor", "Make the changes the editor asks for, then submit again."],
    approved: ["Approved: your squad is live", `Approved ${when(d && d.decidedAt)}.`],
  }[status];
  banner.className = `banner ${status === "live" ? "" : status}`;
  fill(banner, h("b", {}, text[0]), h("span", {}, text[1]), note);
  submitBtn.disabled = !state.open || status === "submitted" || status === "approved" || status === "live";
  submitBtn.textContent = status === "submitted" ? "Submitted" : "Submit for approval";
}

function renderLogo() {
  const ro = !state.open;
  const input = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp", hidden: true, onchange: (e) => pickImage(e.target, "logo", (url) => { work.logo = url; renderLogo(); changed(); }) });
  fill(logoBox,
    h("div", { class: "img" }, work.logo ? h("img", { src: display(work.logo), alt: "Team logo" }) : "No logo"),
    ro ? null : h("div", {}, input, h("button", { type: "button", onclick: () => input.click() }, work.logo ? "Change logo" : "Upload logo"),
      h("p", { class: "muted small" }, "A PNG with a transparent background works best.")));
}

function renderPlayers() {
  const ro = !state.open;
  const live = new Set(state.team.players.map((p) => p.id));
  countText.textContent = `Squad (${work.players.length})`;
  fill(list, work.players.length ? work.players.map((p, i) => playerCard(p, i, ro, live.has(p.id))) : h("p", { class: "muted" }, "No players yet. Press + Add player."));
}

function playerCard(p, i, ro, isLive) {
  const set = (k) => (e) => {
    p[k] = e.target.type === "checkbox" || e.target.type === "radio" ? e.target.checked : e.target.value;
    if (k === "captain" && p.captain) work.players.forEach((o) => { if (o !== p) o.captain = false; });
    if (k === "captain") renderPlayers();
    changed();
  };
  const file = h("input", { type: "file", accept: "image/*", hidden: true, onchange: (e) => pickImage(e.target, "photo", (url) => { p.photo = url; renderPlayers(); changed(); }) });
  const field = (label, input, cls) => h("label", { class: cls || null }, label, input);
  return h("div", { class: "player" },
    h("button", { class: "photo", type: "button", disabled: ro, title: "Change photo", onclick: () => file.click() }, p.photo ? h("img", { src: display(p.photo), alt: p.name || "Player photo" }) : "Add photo"), file,
    h("div", { class: "fields" },
      field("Full name", h("input", { value: p.name || "", maxlength: "40", disabled: ro, oninput: set("name") }), "wide"),
      field("Name on graphics (optional)", h("input", { value: p.short || "", maxlength: "20", placeholder: "Shortened automatically", disabled: ro, oninput: set("short") })),
      field("Shirt number", h("input", { value: p.number || "", inputmode: "numeric", maxlength: "3", disabled: ro, oninput: set("number") })),
      field("Role", h("select", { disabled: ro, onchange: set("role") }, ROLES.map(([v, l]) => h("option", { value: v, selected: (p.role || "") === v }, l)))),
      h("div", { class: "flags" },
        h("label", {}, h("input", { type: "radio", name: "captain", checked: !!p.captain, disabled: ro, onchange: set("captain") }), "Captain"),
        h("label", {}, h("input", { type: "checkbox", checked: !!p.keeper, disabled: ro, onchange: set("keeper") }), "Wicketkeeper"),
        h("span", { class: "grow" }, isLive ? null : h("span", { class: "tag new" }, "New")),
        ro ? null : h("button", { class: "danger", type: "button", onclick: () => { work.players.splice(i, 1); renderPlayers(); changed(); } }, "Remove"))));
}

function addPlayer() {
  if (work.players.length >= 40) return alertText("A squad can have at most 40 players.");
  work.players.push({ name: "", short: "", number: "", role: "", photo: "", captain: false, keeper: false });
  renderPlayers();
  changed();
  const inputs = list.querySelectorAll(".player:last-child input");
  if (inputs[0]) inputs[0].focus();
}

const alertText = (msg) => { savedText.textContent = msg; };

// ---------------------------------------------------------------- photos: shrunk on the device, checked again on the server
async function shrink(file, kind) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch (_) { throw new Error("This page can't read that file. Use a JPEG, PNG or WebP image."); }
  const scale = Math.min(1, 800 / Math.max(bmp.width, bmp.height));
  const canvas = h("canvas", { width: String(Math.max(1, Math.round(bmp.width * scale))), height: String(Math.max(1, Math.round(bmp.height * scale))) });
  canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
  // Drawing on a canvas also drops what the file says about where and when it was taken.
  return new Promise((resolve) => canvas.toBlob(resolve, kind === "logo" ? "image/png" : "image/jpeg", 0.86));
}

async function pickImage(input, kind, done) {
  const file = input.files && input.files[0];
  input.value = "";
  if (!file) return;
  alertText("Uploading…");
  try {
    const blob = await shrink(file, kind);
    const r = await api(`upload?kind=${kind}`, { raw: blob, type: blob.type });
    done(r.url);
  } catch (e) {
    alertText(e.message);
  }
}

// ---------------------------------------------------------------- saving and submitting
function changed() {
  alertText("Saving…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 900);
}

async function save() {
  saveTimer = null;
  if (saving) { again = true; return saving; }
  saving = (async () => {
    try {
      const v = await api("draft", { body: { logo: work.logo, players: work.players } });
      v.draft.players.forEach((p, i) => { if (work.players[i]) work.players[i].id = p.id; }); // new players get their ids
      state = v;
      renderStatus();
      alertText("All changes saved as a draft.");
    } catch (e) {
      alertText(e.message);
    } finally {
      saving = null;
      if (again) { again = false; await save(); }
    }
  })();
  return saving;
}

/** Saves anything still waiting. */
async function flush() {
  if (saveTimer) { clearTimeout(saveTimer); await save(); }
  if (saving) await saving;
}

async function submit() {
  submitBtn.disabled = true;
  try {
    await flush();
    state = await api("submit", { body: {} });
    renderStatus();
    alertText("Submitted. The editor will check your changes.");
  } catch (e) {
    alertText(e.message);
    renderStatus();
  }
}

window.addEventListener("beforeunload", (e) => {
  if (saveTimer || saving) e.preventDefault();
});
