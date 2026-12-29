"use strict";
/*
 * Team managers: each team's manager keeps their own squad up to date on the team page
 * (/asl-cricket/team, outside the dashboard), and the editor approves every change before it
 * reaches air.
 *
 *   1. The editor presses "Invite manager" in Teams & players. The invite link works once,
 *      within INVITE_HOURS (and never after the squad deadline). A new invite replaces the old
 *      one and the old password.
 *   2. The manager opens it and chooses their own password. From then on they sign in on the
 *      team page with their team and that password. After LOCK_AFTER wrong passwords, that
 *      team's sign-in is locked for LOCK_MINUTES.
 *   3. They change players, photos and the logo as often as they like: a draft. Nothing
 *      reaches air until they press Submit and the editor approves (team:approve in
 *      actions/teams.js). Changing a submitted squad takes it back to a draft.
 *   4. After the squad deadline (tournament.squadDeadline) the team page is read-only and
 *      invites stop working. The editor can still approve what was submitted.
 *
 * Where things are kept:
 *   cfg/acos-team-managers.json  passwords (salted scrypt) and invites (SHA-256 of the link's
 *                                secret), sign-in failures, and a history. Never in a replicant.
 *   replicant teamManagers       each team's manager state, without secrets (for the dashboard)
 *   replicant teamDrafts         each team's draft and its status (for the dashboard)
 *   assets/asl-cricket/pending/  uploaded photos and logos waiting for approval; served only to
 *                                that team's manager and the signed-in crew. Approval moves
 *                                them to photos/ or logos/.
 * Team page sessions are kept in memory: a restart signs managers out, as it does the crew.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { hashPassword, passwordMatches, writeAtomic } = require("./accounts.js");
const { cleanImage } = require("./images.js");
const { plain, text, fail } = require("./util.js");

const INVITE_HOURS = 48;
const SESSION_HOURS = 12;
const LOCK_AFTER = 5;
const LOCK_MINUTES = 15;
const MAX_UPLOAD = 5 * 1024 * 1024;
const MAX_PENDING = 120; // uploads waiting per team
const MAX_PLAYERS = 40;
const MIN_PASSWORD = 12;
const ROLES = ["bat", "bowl", "all", "wk", ""];
const HISTORY = 200;
// Saturday 6 March 2027, 23:59 in Pakistan (UTC+5): one week before the dry run on 13 March.
const DEFAULT_DEADLINE = "2027-03-06T18:59:00.000Z";
const MEDIA_PREFIX = "/asl-cricket/team/media/";

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
const sameHex = (a, b) => typeof a === "string" && typeof b === "string" && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
const safeId = (id) => typeof id === "string" && /^[\w-]{1,40}$/.test(id);

function createManagers({ store, log, cfgDir, assetsDir, now = () => Date.now() }) {
  const root = process.env.NODECG_ROOT || process.cwd();
  const secretsFile = path.join(cfgDir || path.join(root, "cfg"), "acos-team-managers.json");
  const assets = assetsDir || path.join(root, "assets", "asl-cricket");
  const pendingDir = path.join(assets, "pending");
  const sessions = new Map(); // token → { team, expiresAt }
  const iso = (t = now()) => new Date(t).toISOString();

  // ---------------------------------------------------------------- stored secrets
  function readSecrets() {
    try {
      const s = JSON.parse(fs.readFileSync(secretsFile, "utf8"));
      return { teams: s.teams && typeof s.teams === "object" ? s.teams : {}, history: Array.isArray(s.history) ? s.history : [] };
    } catch (_) {
      return { teams: {}, history: [] };
    }
  }
  function writeSecrets(s) {
    s.history = s.history.slice(-HISTORY);
    fs.mkdirSync(path.dirname(secretsFile), { recursive: true });
    writeAtomic(secretsFile, JSON.stringify({ version: 1, ...s }, null, 2) + "\n");
    syncStatus(s);
  }
  const record = (s, event, team, by) => s.history.push({ at: iso(), event, team, by });

  /** The dashboard's view of each team's manager: no secrets. */
  function syncStatus(s = readSecrets()) {
    const out = {};
    for (const [team, m] of Object.entries(s.teams)) {
      const inviteOpen = !!(m.invite && Date.parse(m.invite.expiresAt) > now());
      out[team] = {
        state: m.hash ? "active" : inviteOpen ? "invited" : m.invite ? "expired" : "none",
        inviteExpiresAt: m.invite ? m.invite.expiresAt : null,
        inviteUsedAt: m.lastInvite ? m.lastInvite.usedAt : null,
        activeSince: m.activeSince || null,
        lockedUntil: m.failed && m.failed.until > now() ? iso(m.failed.until) : null,
      };
    }
    store.teamManagers.value = out;
  }

  // ---------------------------------------------------------------- deadline and teams
  const deadline = () => {
    const t = Date.parse((store.tournament.value || {}).squadDeadline || DEFAULT_DEADLINE);
    return Number.isFinite(t) ? t : Date.parse(DEFAULT_DEADLINE);
  };
  const isOpen = () => now() < deadline();
  const requireOpen = () => {
    if (!isOpen()) fail("DEADLINE", "The squad deadline has passed, so changes are closed. Ask the editor if something must still change.", 403);
  };
  const teamOf = (id) => (store.teams.value || []).find((t) => t.id === id) || null;
  const requireTeam = (id) => teamOf(id) || fail("NO_TEAM", "That team doesn't exist.", 404);

  // ---------------------------------------------------------------- editor: invite and cancel
  function invite(teamId, by) {
    requireTeam(teamId);
    requireOpen();
    const token = crypto.randomBytes(24).toString("base64url");
    const s = readSecrets();
    const prev = s.teams[teamId] || {};
    s.teams[teamId] = {
      hash: null, // a new invite replaces the old password
      invite: { hash: sha256(token), expiresAt: iso(Math.min(now() + INVITE_HOURS * 3600e3, deadline())), createdAt: iso(), by },
      lastInvite: prev.lastInvite || null,
      activeSince: null,
      failed: { count: 0, until: 0 },
    };
    record(s, "invited", teamId, by);
    writeSecrets(s);
    endSessions(teamId);
    log.info("%s invited a manager for team %s", by, teamId);
    return { team: teamId, token, expiresAt: s.teams[teamId].invite.expiresAt, hours: INVITE_HOURS };
  }

  function cancelAccess(teamId, by) {
    requireTeam(teamId);
    const s = readSecrets();
    const prev = s.teams[teamId] || {};
    s.teams[teamId] = { hash: null, invite: null, lastInvite: prev.lastInvite || null, activeSince: null, failed: { count: 0, until: 0 } };
    record(s, "cancelled", teamId, by);
    writeSecrets(s);
    endSessions(teamId);
    log.info("%s cancelled the manager access for team %s", by, teamId);
  }

  // ---------------------------------------------------------------- manager: invite, sign-in, sessions
  function findInvite(token) {
    if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
    const h = sha256(token);
    for (const [team, m] of Object.entries(readSecrets().teams)) {
      if (m.invite && sameHex(m.invite.hash, h)) return { team, open: true, invite: m.invite };
      if (m.lastInvite && sameHex(m.lastInvite.hash, h)) return { team, open: false };
    }
    return null;
  }

  function checkPassword(pw) {
    if (typeof pw !== "string" || pw.length < MIN_PASSWORD) fail("WEAK_PASSWORD", `Use at least ${MIN_PASSWORD} characters. A short sentence is easy to remember and hard to guess.`);
    if (pw.length > 128) fail("WEAK_PASSWORD", "Use at most 128 characters.");
    if (!pw.trim()) fail("WEAK_PASSWORD", "The password can't be only spaces.");
  }

  /** Opens an invite: the manager chooses a password and is signed in. The invite is used up. */
  async function acceptInvite(token, password) {
    const found = findInvite(token);
    if (!found) fail("BAD_INVITE", "This invite link doesn't work. It may have been replaced by a newer one or cancelled. Ask the editor for a new one.", 404);
    if (!found.open) fail("INVITE_USED", "This invite link has already been used. If that wasn't you, tell the editor straight away: they can cancel it and send you a new one.", 410);
    if (Date.parse(found.invite.expiresAt) <= now()) fail("INVITE_EXPIRED", "This invite link has expired. Ask the editor for a new one.", 410);
    requireOpen();
    requireTeam(found.team);
    checkPassword(password);
    const hashed = await hashPassword(password);
    // No awaits from here: if the same link was opened twice at once, only the first gets in.
    const s = readSecrets();
    const m = s.teams[found.team];
    if (!m || !m.invite || !sameHex(m.invite.hash, found.invite.hash)) fail("INVITE_USED", "This invite link has already been used. If that wasn't you, tell the editor straight away: they can cancel it and send you a new one.", 410);
    m.hash = hashed;
    m.lastInvite = { hash: m.invite.hash, usedAt: iso() };
    m.invite = null;
    m.activeSince = iso();
    m.failed = { count: 0, until: 0 };
    record(s, "invite-used", found.team, "manager");
    writeSecrets(s);
    log.info("The manager of team %s opened their invite", found.team);
    return startSession(found.team);
  }

  async function signIn(teamId, password) {
    const wrong = () => fail("WRONG_PASSWORD", "That team and password don't match.", 401);
    if (!safeId(teamId) || !teamOf(teamId)) wrong();
    let m = readSecrets().teams[teamId];
    if (!m || !m.hash) fail("NO_MANAGER", "This team has no manager account yet. Ask the editor for an invite.", 404);
    if (m.failed && m.failed.until > now()) fail("LOCKED", `Too many wrong passwords. Try again in ${Math.ceil((m.failed.until - now()) / 60000)} minutes.`, 429);
    const stored = m.hash;
    const ok = await passwordMatches(String(password || ""), stored);
    const s = readSecrets();
    m = s.teams[teamId];
    if (!m || m.hash !== stored) wrong(); // changed or cancelled meanwhile
    if (!ok) {
      m.failed = { count: ((m.failed && m.failed.count) || 0) + 1, until: 0 };
      if (m.failed.count >= LOCK_AFTER) {
        m.failed = { count: 0, until: now() + LOCK_MINUTES * 60e3 };
        record(s, "locked", teamId, "sign-in");
        writeSecrets(s);
        log.warn("Team %s's sign-in is locked for %d minutes after %d wrong passwords", teamId, LOCK_MINUTES, LOCK_AFTER);
        fail("LOCKED", `Too many wrong passwords. Try again in ${LOCK_MINUTES} minutes.`, 429);
      }
      writeSecrets(s);
      wrong();
    }
    if (m.failed && m.failed.count) {
      m.failed = { count: 0, until: 0 };
      writeSecrets(s);
    }
    return startSession(teamId);
  }

  function startSession(team) {
    const token = crypto.randomBytes(32).toString("base64url");
    sessions.set(token, { team, expiresAt: now() + SESSION_HOURS * 3600e3 });
    return { token, team, maxAge: SESSION_HOURS * 3600 };
  }
  /** The team a session cookie belongs to, or null. */
  function sessionTeam(token) {
    const s = typeof token === "string" ? sessions.get(token) : null;
    if (!s) return null;
    if (s.expiresAt <= now() || !teamOf(s.team)) {
      sessions.delete(token);
      return null;
    }
    return s.team;
  }
  const endSession = (token) => sessions.delete(token);
  function endSessions(team) {
    for (const [token, s] of sessions) if (s.team === team) sessions.delete(token);
  }

  // ---------------------------------------------------------------- drafts
  const draftOf = (teamId) => {
    const d = (store.teamDrafts.value || {})[teamId];
    return d ? plain(d) : null;
  };
  const setDraft = (teamId, d) => {
    store.teamDrafts.value[teamId] = plain(d);
  };

  /** What the team page shows: the live team, the draft and its status, and the deadline. */
  function view(teamId) {
    const t = requireTeam(teamId);
    return {
      team: { id: t.id, name: t.name, short: t.short, color: t.color, color2: t.color2, text: t.text, logo: t.logo || "", players: (t.players || []).filter((p) => !p.inactive).map((p) => ({ id: p.id, name: p.name, short: p.short || "", number: p.number || "", role: p.role || "", photo: p.photo || "", captain: !!p.captain, keeper: !!p.keeper })) },
      draft: draftOf(teamId),
      deadline: iso(deadline()),
      open: isOpen(),
    };
  }

  const pendingFile = (url, teamId) => {
    if (typeof url !== "string" || !url.startsWith(MEDIA_PREFIX)) return null;
    const file = url.slice(MEDIA_PREFIX.length);
    if (!new RegExp(`^${teamId}-(photo|logo)-[0-9a-f]{12}\\.(jpg|png|webp)$`).test(file)) return null;
    return fs.existsSync(path.join(pendingDir, file)) ? file : null;
  };

  /** A photo or logo the draft may use: none, one already on this team, or this team's own upload. */
  function allowedImage(url, team, teamId, kind) {
    if (!url) return "";
    const live = kind === "logo" ? [team.logo] : (team.players || []).map((p) => p.photo);
    if (live.includes(url)) return url;
    const file = pendingFile(url, teamId);
    if (file && file.includes(`-${kind}-`)) return url;
    fail("BAD_IMAGE", kind === "logo" ? "Upload the logo on this page." : "Upload each photo on this page.");
  }

  function saveDraft(teamId, data) {
    requireOpen();
    const team = requireTeam(teamId);
    const input = data && typeof data === "object" ? data : {};
    const list = Array.isArray(input.players) ? input.players : [];
    if (list.length > MAX_PLAYERS) fail("BAD_TEAM", `A squad can have at most ${MAX_PLAYERS} players.`);
    const liveIds = new Set((team.players || []).map((p) => p.id));
    const seen = new Set();
    const players = list.map((p) => {
      const keep = typeof p.id === "string" && (liveIds.has(p.id) || /^n_[0-9a-f]{10}$/.test(p.id)) && !seen.has(p.id);
      const id = keep ? p.id : `n_${crypto.randomBytes(5).toString("hex")}`;
      seen.add(id);
      return {
        id, name: text(p.name, 40), short: text(p.short, 20), number: text(String(p.number ?? ""), 3).replace(/\D/g, ""),
        role: ROLES.includes(p.role) ? p.role : "", photo: allowedImage(text(p.photo, 400), team, teamId, "photo"),
        captain: !!p.captain, keeper: !!p.keeper,
      };
    });
    const prev = draftOf(teamId) || {};
    const d = {
      status: "draft", logo: allowedImage(text(input.logo, 400), team, teamId, "logo"), players,
      updatedAt: iso(), submittedAt: null,
      note: prev.note || "", decidedAt: prev.decidedAt || null, decidedBy: prev.decidedBy || null, lastStatus: prev.status || null,
    };
    setDraft(teamId, d);
    tidyUploads(teamId, d, 10 * 60e3);
    return view(teamId);
  }

  /** What would change on air: { logo, added, removed, changed }. */
  function changes(team, d) {
    const live = new Map((team.players || []).filter((p) => !p.inactive).map((p) => [p.id, p]));
    const fields = ["name", "short", "number", "role", "photo", "captain", "keeper"];
    const norm = (p, k) => (k === "captain" || k === "keeper" ? !!p[k] : String(p[k] ?? ""));
    const out = { logo: (d.logo || "") !== (team.logo || "") ? { from: team.logo || "", to: d.logo || "" } : null, added: [], removed: [], changed: [] };
    for (const p of d.players) {
      const old = live.get(p.id);
      if (!old) { out.added.push(p); continue; }
      live.delete(p.id);
      const diff = fields.filter((k) => norm(p, k) !== norm(old, k));
      if (diff.length) out.changed.push({ id: p.id, name: p.name, fields: Object.fromEntries(diff.map((k) => [k, [norm(old, k), norm(p, k)]])) });
    }
    out.removed = [...live.values()].map((p) => ({ id: p.id, name: p.name }));
    out.count = (out.logo ? 1 : 0) + out.added.length + out.removed.length + out.changed.length;
    return out;
  }

  function submit(teamId) {
    requireOpen();
    const team = requireTeam(teamId);
    const d = draftOf(teamId);
    if (!d) fail("NO_DRAFT", "Make a change first, then submit it.");
    if (d.status === "submitted") return view(teamId);
    if (d.players.some((p) => !p.name)) fail("BAD_PLAYER", "Every player needs a name before you submit.");
    if (!changes(team, d).count) fail("NO_CHANGES", "Nothing has changed since the editor last approved this squad.");
    d.status = "submitted";
    d.submittedAt = iso();
    d.note = "";
    setDraft(teamId, d);
    const s = readSecrets();
    record(s, "submitted", teamId, "manager");
    writeSecrets(s);
    log.info("The manager of team %s submitted changes for approval", teamId);
    return view(teamId);
  }

  // ---------------------------------------------------------------- editor: approve or send back
  /** The squad to save on approval, with uploads given their final addresses (moved by publish()). */
  function approvalPlan(teamId) {
    const team = requireTeam(teamId);
    const d = draftOf(teamId);
    if (!d || d.status !== "submitted") fail("NOT_SUBMITTED", "There's nothing waiting for approval for this team.");
    const moves = [];
    const finalUrl = (url, kind) => {
      const file = pendingFile(url, teamId);
      if (!file) return url;
      const folder = kind === "logo" ? "logos" : "photos";
      moves.push({ from: path.join(pendingDir, file), to: path.join(assets, folder, file) });
      return `/assets/asl-cricket/${folder}/${file}`;
    };
    return {
      team, draft: d, moves,
      logo: finalUrl(d.logo, "logo"),
      players: d.players.map((p) => ({ ...p, id: p.id.startsWith("p_") ? p.id : undefined, photo: finalUrl(p.photo, "photo") })),
    };
  }

  /** After the editor's approval is saved: move the files, mark the draft approved. */
  function publish(teamId, plan, by) {
    for (const m of plan.moves) {
      try {
        fs.mkdirSync(path.dirname(m.to), { recursive: true });
        fs.renameSync(m.from, m.to);
      } catch (err) {
        log.error("Couldn't move %s to %s: %s", m.from, m.to, err.message);
      }
    }
    const team = requireTeam(teamId);
    const live = view(teamId).team;
    setDraft(teamId, { status: "approved", logo: live.logo, players: live.players, updatedAt: iso(), submittedAt: plan.draft.submittedAt, note: "", decidedAt: iso(), decidedBy: by, lastStatus: "submitted" });
    tidyUploads(teamId, { logo: team.logo, players: team.players || [] }, 0);
    const s = readSecrets();
    record(s, "approved", teamId, by);
    writeSecrets(s);
    log.info("%s approved the changes for team %s", by, teamId);
  }

  function sendBack(teamId, note, by) {
    requireTeam(teamId);
    const d = draftOf(teamId);
    if (!d || d.status !== "submitted") fail("NOT_SUBMITTED", "There's nothing waiting for approval for this team.");
    const why = text(note, 300);
    if (why.length < 3) fail("NEED_NOTE", "Say what needs changing; the manager sees this note.");
    d.status = "sent-back";
    d.note = why;
    d.decidedAt = iso();
    d.decidedBy = by;
    setDraft(teamId, d);
    const s = readSecrets();
    record(s, "sent-back", teamId, by);
    writeSecrets(s);
    log.info("%s sent team %s's changes back", by, teamId);
  }

  /** A team was deleted: its manager, draft and uploads go too. */
  function forget(teamId) {
    const s = readSecrets();
    if (s.teams[teamId]) {
      delete s.teams[teamId];
      writeSecrets(s);
    }
    endSessions(teamId);
    if (store.teamDrafts.value[teamId]) delete store.teamDrafts.value[teamId];
    tidyUploads(teamId, { logo: "", players: [] }, 0);
  }

  // ---------------------------------------------------------------- uploads
  const teamUploads = (teamId) => {
    try {
      return fs.readdirSync(pendingDir).filter((f) => f.startsWith(`${teamId}-`));
    } catch (_) {
      return [];
    }
  };
  /** Deletes this team's waiting uploads that nothing uses, unless newer than `graceMs`. */
  function tidyUploads(teamId, keep, graceMs) {
    const used = new Set([keep.logo, ...(keep.players || []).map((p) => p.photo)].filter(Boolean).map((u) => String(u).split("/").pop()));
    for (const f of teamUploads(teamId)) {
      if (used.has(f)) continue;
      const file = path.join(pendingDir, f);
      try {
        if (now() - fs.statSync(file).mtimeMs >= graceMs) fs.unlinkSync(file);
      } catch (_) { /* already gone */ }
    }
  }

  function upload(teamId, kind, buffer) {
    requireOpen();
    requireTeam(teamId);
    if (kind !== "photo" && kind !== "logo") fail("BAD_UPLOAD", "Upload a photo or a logo.");
    if (!Buffer.isBuffer(buffer) || !buffer.length) fail("BAD_IMAGE", "Choose an image first.");
    if (buffer.length > MAX_UPLOAD) fail("TOO_LARGE", "Use an image of at most 5 MB.", 413);
    if (teamUploads(teamId).length >= MAX_PENDING) fail("TOO_MANY", "Too many images are waiting. Submit your changes first.", 429);
    const img = cleanImage(buffer);
    const file = `${teamId}-${kind}-${crypto.randomBytes(6).toString("hex")}.${img.type}`;
    fs.mkdirSync(pendingDir, { recursive: true });
    fs.writeFileSync(path.join(pendingDir, file), img.data);
    return { url: MEDIA_PREFIX + file, width: img.width, height: img.height };
  }

  /** A waiting upload, if `team` may see it (team null: the signed-in crew may see any): { root, file }. */
  function uploadPath(file, team) {
    if (typeof file !== "string" || !/^[\w-]+-(photo|logo)-[0-9a-f]{12}\.(jpg|png|webp)$/.test(file)) return null;
    if (team && !file.startsWith(`${team}-`)) return null;
    return fs.existsSync(path.join(pendingDir, file)) ? { root: pendingDir, file } : null;
  }

  const history = (n = 20) => readSecrets().history.slice(-n).reverse();

  /** Teams to pick from on the sign-in screen (names and logos are public anyway). */
  function signInList() {
    const s = readSecrets();
    return (store.teams.value || []).map((t) => ({ id: t.id, name: t.name, short: t.short, color: t.color, logo: t.logo || "", hasManager: !!(s.teams[t.id] && s.teams[t.id].hash) }));
  }

  syncStatus();
  return {
    invite, cancelAccess, acceptInvite, signIn, sessionTeam, endSession, view, saveDraft, submit, changes,
    approvalPlan, publish, sendBack, forget, upload, uploadPath, draftOf, history, signInList, isOpen, deadline, syncStatus,
    INVITE_HOURS, SESSION_HOURS, LOCK_AFTER, LOCK_MINUTES, DEFAULT_DEADLINE, MAX_UPLOAD,
  };
}

module.exports = { createManagers, DEFAULT_DEADLINE, INVITE_HOURS };
