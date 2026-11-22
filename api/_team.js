// Girisli MCP (/mcp/team): oturum cozumleme + kullanicinin kendi takim verisi araclari.
// Firestore KULLANICININ kimligiyle okunur (Firebase ID token), yani Firestore kurallari aynen uygulanir:
// kullanici sadece uyesi oldugu takimin verisini gorur; butce/sponsor sadece takim yoneticisine acik.
// Sadece okuma. Kullanici kimlikleri (UID) yanitlara konmaz.
"use strict";

const S = require("./_oauthstore");
const { ToolError } = require("./_mcp_tools");

const PROJECT = "bumpermediaapi";
const WEB_KEY = "AIzaSyCCzFW5si5r2YWg2zPj20jwNJlGvRONy3I"; // herkese acik web anahtari (index.html'de de var)
const FS = "https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)/documents/";

// ---------- Oturum ----------
const SESS = new Map(), IDT = new Map();
async function session(token) {
  if (!/^bmat_[A-Za-z0-9_-]{30,64}$/.test(String(token || ""))) return null;
  const h = S.sha(token), now = Math.floor(Date.now() / 1000);
  const c = SESS.get(h);
  let rec = c && Date.now() - c.t < 60000 ? c.rec : await S.getJson("oauth/at/" + h + ".json");
  if (SESS.size > 5000) SESS.clear();
  SESS.set(h, { t: Date.now(), rec });
  if (!rec || rec.exp < now) return null;
  return rec;
}

class AuthError extends Error {}
async function idToken(rec) {
  const k = S.sha(rec.frt);
  const c = IDT.get(k);
  if (c && c.exp > Date.now() + 60000) return c.tok;
  const r = await fetch("https://securetoken.googleapis.com/v1/token?key=" + WEB_KEY, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: S.open(rec.frt) }).toString(),
  });
  if (!r.ok) throw new AuthError("Bumper Media oturumu sona ermiş; bağlayıcıya yeniden giriş yap.");
  const j = await r.json();
  if (j.user_id !== rec.uid) throw new AuthError("Oturum kullanıcısı eşleşmiyor; yeniden giriş yap.");
  if (IDT.size > 5000) IDT.clear();
  IDT.set(k, { tok: j.id_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 });
  return j.id_token;
}

// ---------- Firestore (kullanici adina) ----------
function dec(v) {
  if (!v || typeof v !== "object") return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("nullValue" in v) return null;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(dec);
  if ("mapValue" in v) return decF(v.mapValue.fields);
  return null;
}
function decF(f) { const o = {}; for (const k in f || {}) o[k] = dec(f[k]); return o; }

function makeCtx(rec) {
  async function req(path) {
    const tok = await idToken(rec);
    const r = await fetch(FS + path, { headers: { Authorization: "Bearer " + tok } });
    if (r.status === 404) return { missing: true };
    if (r.status === 403) return { denied: true };
    if (r.status === 401) throw new AuthError("Bumper Media oturumu geçersiz; yeniden giriş yap.");
    if (!r.ok) throw new ToolError("Bumper Media verisi okunamadı (HTTP " + r.status + ")");
    return { json: await r.json() };
  }
  return {
    uid: rec.uid,
    async doc(path) { const x = await req(path); if (x.denied) return { denied: true }; if (x.missing) return null; return decF(x.json.fields); },
    async list(path) { const x = await req(path + "?pageSize=100"); if (x.denied || x.missing) return []; return (x.json.documents || []).map((d) => Object.assign({ _id: d.name.split("/").pop() }, decF(d.fields))); },
  };
}

// ---------- Yardimcilar ----------
const clip = (s, n) => { s = String(s == null ? "" : s).replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const isCode = (c) => /^[A-Za-z0-9_-]{1,64}$/.test(String(c || ""));
async function profile(ctx) { const p = await ctx.doc("users/" + ctx.uid + "/profile/main"); return p && !p.denied ? p : {}; }
async function resolveTeam(ctx, code) {
  if (code != null && code !== "") { if (!isCode(code)) throw new ToolError("Geçersiz takım kodu"); return String(code); }
  const p = await profile(ctx);
  if (!p.teamCode) throw new ToolError("Aktif bir takımın yok. get_my_teams ile takımlarını gör ya da team_code ver.");
  return p.teamCode;
}
async function teamData(ctx, code, sub) {
  const d = await ctx.doc("teams/" + code + "/teamData/" + sub);
  if (d && d.denied) throw new ToolError("Bu takımın verisine erişimin yok (takımın üyesi değilsin ya da bu bölüm sadece yöneticilere açık).");
  return d || {};
}
const avg = (a) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null);
const today = () => new Date().toISOString().slice(0, 10);

// ---------- Araclar ----------
async function myTeams(args, ctx) {
  const [p, mirror] = await Promise.all([profile(ctx), ctx.list("users/" + ctx.uid + "/teams")]);
  const map = new Map();
  for (const m of mirror) map.set(m._id, { team_code: m._id, name: m.teamName || null, role: m.role || null, active: false });
  if (p.teamCode && !map.has(p.teamCode)) map.set(p.teamCode, { team_code: p.teamCode, name: p.teamName || null, role: p.role || null, active: true });
  if (p.teamCode && map.has(p.teamCode)) map.get(p.teamCode).active = true;
  return { user: { name: p.displayName || null, username: p.username || null }, teams: [...map.values()], note: "Diğer araçlarda team_code vermezsen aktif takım kullanılır." };
}

async function scouting(args, ctx) {
  const code = await resolveTeam(ctx, args.team_code);
  const d = await teamData(ctx, code, "scouting");
  let list = Array.isArray(d.entries) ? d.entries : [];
  if (args.team_number != null) list = list.filter((e) => String(e.team) === String(args.team_number).replace(/\D/g, ""));
  if (args.match) list = list.filter((e) => String(e.match || "").toUpperCase() === String(args.match).toUpperCase());
  const by = new Map();
  for (const e of list) { const k = String(e.team); if (!by.has(k)) by.set(k, []); by.get(k).push(e); }
  const summary = [...by.entries()].map(([t, es]) => ({
    team: Number(t) || t, entries: es.length,
    avg_auto: avg(es.map((e) => Number(e.auto) || 0)), avg_teleop: avg(es.map((e) => Number(e.tele) || 0)), avg_endgame: avg(es.map((e) => Number(e.end) || 0)),
    avg_total: avg(es.map((e) => (Number(e.auto) || 0) + (Number(e.tele) || 0) + (Number(e.end) || 0))),
    avg_defense_1to5: avg(es.map((e) => Number(e.def) || 0).filter(Boolean)),
    latest_note: clip((es.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0)).find((e) => e.notes) || {}).notes, 200) || null,
  })).sort((a, b) => (b.avg_total || 0) - (a.avg_total || 0));
  const limit = Math.min(100, Math.max(1, parseInt(args.limit, 10) || 30));
  return {
    team_code: code, total_entries: list.length, scouted_teams: summary.length, summary,
    recent_entries: list.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, limit).map((e) => ({
      team: Number(e.team) || e.team, match: e.match || null, auto: e.auto, teleop: e.tele, endgame: e.end, defense_1to5: e.def || null,
      notes: clip(e.notes, 400) || null, by: e.byName || null, at: e.ts ? new Date(e.ts).toISOString() : null,
    })),
  };
}

async function schedule(args, ctx) {
  const code = await resolveTeam(ctx, args.team_code);
  const [cal, mt] = await Promise.all([teamData(ctx, code, "calendar"), teamData(ctx, code, "meetings")]);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(String(args.from || "")) ? args.from : today();
  const days = Math.min(365, Math.max(1, parseInt(args.days, 10) || 60));
  const to = new Date(Date.parse(from + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
  const inRange = (d) => d && d >= from && d <= to;
  const events = (Array.isArray(cal.events) ? cal.events : []).filter((e) => inRange(e.date)).map((e) => ({ kind: "etkinlik", title: clip(e.title, 140), type: e.type || null, date: e.date, time: e.time || null, place: clip(e.place, 120) || null, by: e.byName || null }));
  const meetings = (Array.isArray(mt.meetings) ? mt.meetings : []).filter((m) => inRange(String(m.date || "").slice(0, 10))).map((m) => {
    const rs = m.rsvp && typeof m.rsvp === "object" ? Object.values(m.rsvp) : [];
    return { kind: "toplantı", title: clip(m.title, 140), date: String(m.date || "").slice(0, 10), time: String(m.date || "").slice(11, 16) || m.time || null, place: clip(m.place, 120) || null, rsvp: rs.length ? { yes: rs.filter((x) => x === "yes" || x === true || x === "geliyor").length, total: rs.length } : null };
  });
  const items = events.concat(meetings).sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
  return { team_code: code, from, to, count: items.length, items: items.slice(0, 80) };
}

async function tasks(args, ctx) {
  const code = await resolveTeam(ctx, args.team_code);
  const [kb, id, ms] = await Promise.all([teamData(ctx, code, "kanban"), teamData(ctx, code, "ideas"), teamData(ctx, code, "milestones")]);
  let t = Array.isArray(kb.tasks) ? kb.tasks : [];
  const st = String(args.status || "all");
  if (st !== "all") t = t.filter((x) => x.status === st);
  const counts = {};
  for (const x of Array.isArray(kb.tasks) ? kb.tasks : []) counts[x.status || "?"] = (counts[x.status || "?"] || 0) + 1;
  return {
    team_code: code,
    task_counts: counts,
    tasks: t.slice(0, 60).map((x) => ({ title: clip(x.title, 140), description: clip(x.desc, 300) || null, status: x.status || null, priority: x.priority || null, due: x.due || null, department: x.assigneeDept || null, overdue: !!(x.due && x.status !== "done" && x.due < today()) })),
    ideas: (Array.isArray(id.ideas) ? id.ideas : []).slice().sort((a, b) => (b.votes || 0) - (a.votes || 0)).slice(0, 30).map((x) => ({ text: clip(x.text, 200), detail: clip(x.detail, 300) || null, department: x.dept || null, votes: x.votes || 0, by: x.authorName || null })),
    milestones: (Array.isArray(ms.items) ? ms.items : []).slice(0, 40).map((x) => ({ label: clip(x.label, 140), status: x.status || null })),
  };
}

// Kurallardaki roleIn() ile ayni: takim uyelik belgesindeki rol, yoksa (eski sistem) profildeki rol
const isManagerRole = (r) => typeof r === "string" && (r === "Kaptan" || r === "Lider" || /Ment.r/.test(r));
async function roleIn(ctx, code) {
  const m = await ctx.doc("teams/" + code + "/members/" + ctx.uid);
  if (m && !m.denied) return m.role || "";
  const p = await profile(ctx);
  return p.teamCode === code ? p.role || "" : "";
}

async function finance(args, ctx) {
  const code = await resolveTeam(ctx, args.team_code);
  // Firestore kurallari butceyi tum uyelere okutuyor; sitede oldugu gibi burada da sadece yoneticilere goster.
  if (!isManagerRole(await roleIn(ctx, code))) throw new ToolError("Bütçe ve sponsor verisi sadece takım yöneticilerine (Kaptan, Lider, Mentör) açık.");
  const [f, s] = await Promise.all([ctx.doc("teams/" + code + "/teamData/finance"), ctx.doc("teams/" + code + "/teamData/sponsors")]);
  if ((f && f.denied) || (s && s.denied)) throw new ToolError("Bütçe ve sponsor verisi sadece takım yöneticilerine (Kaptan, Lider, Mentör) açık.");
  const fin = f || {}, sp = s || {};
  const num = (x) => { const n = Number(x); return isFinite(n) ? n : 0; };
  const exps = (Array.isArray(fin.expenses) ? fin.expenses : []).map((e) => ({ title: clip(e.title, 120), vendor: clip(e.vendor, 80) || null, amount: num(e.amount), date: e.date || null, spender: e.spenderName || null }));
  const spent = exps.reduce((a, e) => a + e.amount, 0);
  const budget = num(fin.budget);
  const sponsors = (Array.isArray(sp.sponsors) ? sp.sponsors : []).map((x) => ({ name: clip(x.name, 120), amount: num(x.amount), status: x.status || null, note: clip(x.note, 200) || null }));
  return {
    team_code: code, currency: "TRY",
    budget, spent, remaining: budget ? budget - spent : null,
    expenses: exps.sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, 60),
    sponsors, sponsor_total: sponsors.reduce((a, x) => a + x.amount, 0),
  };
}

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const TC = { type: "string", pattern: "^[A-Za-z0-9_-]{1,64}$", description: "Takım kodu (get_my_teams'ten). Verilmezse aktif takım." };
const TEAM_TOOLS = [
  {
    name: "get_my_teams",
    title: "Bumper Media takımlarım",
    description: "Giriş yapan kullanıcının Bumper Media'daki takımlarını, rolünü ve aktif takımını listeler. Diğer takım araçları için team_code buradan alınır. Kullanıcı \"takımım\", \"benim takımım\" dediğinde önce bunu çağır.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: Object.assign({ title: "Takımlarım" }, RO),
    run: myTeams,
  },
  {
    name: "get_team_scouting",
    title: "Takımımın scouting notları",
    description: "Kullanıcının kendi takımının Bumper Media'da tuttuğu scouting kayıtlarını getirir: gözlenen her takım için ortalama oto/teleop/endgame puanı, savunma (1-5) ve son not; ayrıca son kayıtlar. Belirli bir takım numarası ya da maç kodu (örn. Q12) ile filtrelenebilir. Takımına özel, gizli veridir.",
    inputSchema: { type: "object", properties: { team_code: TC, team_number: { type: "integer", minimum: 1, maximum: 99999, description: "Sadece bu takımın scouting kayıtları" }, match: { type: "string", maxLength: 20, description: "Maç kodu, örn. Q12" }, limit: { type: "integer", minimum: 1, maximum: 100, default: 30, description: "En fazla kaç son kayıt" } }, additionalProperties: false },
    annotations: Object.assign({ title: "Scouting notları" }, RO),
    run: scouting,
  },
  {
    name: "get_team_schedule",
    title: "Takım takvimi ve toplantılar",
    description: "Kullanıcının takımının takvim etkinliklerini ve toplantılarını tarih sırasıyla getirir (varsayılan: bugünden itibaren 60 gün). Yaklaşan etkinlik, toplantı, yarışma tarihi sorulduğunda kullan.",
    inputSchema: { type: "object", properties: { team_code: TC, from: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "Başlangıç tarihi (YYYY-AA-GG). Verilmezse bugün." }, days: { type: "integer", minimum: 1, maximum: 365, default: 60, description: "Kaç gün ileriye bakılacağı" } }, additionalProperties: false },
    annotations: Object.assign({ title: "Takvim" }, RO),
    run: schedule,
  },
  {
    name: "get_team_tasks",
    title: "Takım görevleri, fikirler, kilometre taşları",
    description: "Kullanıcının takımının Kanban görevlerini (durum, öncelik, son tarih, departman, geciken olup olmadığı), fikir panosunu (oy sırasıyla) ve kilometre taşlarını getirir. Görev durumu: todo, doing, done ya da all.",
    inputSchema: { type: "object", properties: { team_code: TC, status: { type: "string", enum: ["todo", "doing", "done", "all"], default: "all", description: "Görev durumu filtresi" } }, additionalProperties: false },
    annotations: Object.assign({ title: "Görevler" }, RO),
    run: tasks,
  },
  {
    name: "get_team_finance",
    title: "Takım bütçesi ve sponsorlar",
    description: "Kullanıcının takımının bütçesini, harcamalarını, kalan bütçeyi ve sponsorlarını getirir. Sadece takım yöneticileri (Kaptan, Lider, Mentör) görebilir; diğer üyeler için açıklayıcı bir hata döner.",
    inputSchema: { type: "object", properties: { team_code: TC }, additionalProperties: false },
    annotations: Object.assign({ title: "Bütçe ve sponsorlar" }, RO),
    run: finance,
  },
];

module.exports = { session, makeCtx, TEAM_TOOLS, AuthError };
