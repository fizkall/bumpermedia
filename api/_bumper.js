// Bumper Media'nin herkese acik verileri (MCP icin): OSINT takim kaydi, fotograflar, gunluk girisler,
// forum gonderileri. Sadece kurallarda herkese acik (read: if true) koleksiyonlar okunur.
// Takima ozel scouting notlari (teams/{kod}/teamData) GIZLIDIR ve burada okunmaz.
"use strict";

const O = require("./_osint");

const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const words = (q) => O.fold(String(q || "")).split(/\s+/).filter((w) => w.length > 1).slice(0, 8);
const hit = (text, ws) => { const h = O.fold(text); return ws.every((w) => h.includes(w)); };
const score = (text, ws) => { const h = O.fold(text); return ws.reduce((a, w) => a + (h.includes(w) ? 1 : 0), 0); };
const IMG = /^image\/(png|jpe?g|webp|gif)$/;

// ---------- OSINT takim kaydi ----------
async function osintTeam(n) {
  const d = await O.data();
  const t = d.teams.find((x) => x.number === Number(n));
  if (!t) return null;
  return {
    number: t.number, name: t.name, city: t.city || null, province: t.province || null, country: t.country,
    school: t.school || null, organization: clip(t.organization, 200) || null,
    sponsors: (t.sponsors || []).slice(0, 12), rookie_year: t.rookieYear,
    summary: clip(t.about || t.summary, 600) || null, mission: clip(t.mission, 300) || null, vision: clip(t.vision, 300) || null,
    achievements: (t.achievements || []).slice(0, 10), needs: clip(t.needs, 200) || null, offers: clip(t.offers, 200) || null,
    website: t.website || null, social: t.social || {},
    news: (t.news || []).slice(0, 5),
    logo: t.hasLogo ? O.SITE + "/api/v1/team/" + t.number + "/logo" : null,
    osint_url: O.SITE + "/api/v1/team/" + t.number,
  };
}

// OSINT'te kayitli takim numaralari (etkinlik eslestirmesi icin)
async function osintNumbers() {
  const d = await O.data();
  return new Map(d.teams.map((t) => [t.number, t]));
}

// ---------- Fotograflar ve gunluk girisler ----------
async function teamPhotos(n) {
  const out = [];
  if (await hasTeamPhoto(n)) out.push({ type: "team", caption: "Takım fotoğrafı", date: null, url: O.SITE + "/api/v1/team/" + Number(n) + "/photo" });
  const rows = await dailyFor(n, 30);
  for (const r of rows) for (const a of r.attachments) out.push(a);
  return out.slice(0, 12);
}

const PCACHE = new Map();
async function hasTeamPhoto(n) {
  const c = PCACHE.get(n);
  if (c && Date.now() - c.t < 300000) return c.v;
  let v = false;
  try { const e = await O.getDoc("teamEdit/" + Number(n), ["foto", "fotoDel"]); v = !!(e && !e.fotoDel && typeof e.foto === "string" && e.foto); } catch (e) { if (c) return c.v; }
  if (PCACHE.size > 1000) PCACHE.clear();
  PCACHE.set(n, { t: Date.now(), v });
  return v;
}

async function dailyFor(n, limit) {
  const rows = await O.runQuery({
    from: [{ collectionId: "daily" }],
    where: { fieldFilter: { field: { fieldPath: "team" }, op: "EQUAL", value: { integerValue: String(Number(n)) } } },
    select: { fields: ["team", "date", "ts", "text", "att", "links"].map((f) => ({ fieldPath: f })) },
    limit: 100,
  });
  return rows
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || (b.ts || 0) - (a.ts || 0))
    .slice(0, limit || 10)
    .map(dailyItem);
}

function dailyItem(r) {
  return {
    date: r.date || null,
    team: r.team || null,
    text: clip(r.text, 500) || null,
    links: (r.links || []).filter((l) => l && /^https?:\/\//.test(l.u || "")).slice(0, 5).map((l) => ({ title: clip(l.t, 120) || null, url: l.u })),
    attachments: (r.att || []).filter((a) => a && /^[A-Za-z0-9_-]{1,64}$/.test(a.id || "") && IMG.test(a.type || ""))
      .slice(0, 6).map((a) => ({ type: "daily", caption: clip(a.name, 80), date: r.date || null, url: O.SITE + "/api/v1/media/" + a.id })),
  };
}

// ---------- Forum (herkese acik gonderiler) ----------
let FORUM = null, FORUM_AT = 0;
async function recentForum() {
  if (FORUM && Date.now() - FORUM_AT < 120000) return FORUM;
  const rows = await O.runQuery({
    from: [{ collectionId: "forum_threads" }],
    orderBy: [{ field: { fieldPath: "createdAtMs" }, direction: "DESCENDING" }],
    select: { fields: ["body", "topicName", "teamName", "authorName", "createdAtMs", "replyCount", "likes", "category"].map((f) => ({ fieldPath: f })) },
    limit: 400,
  });
  FORUM = rows; FORUM_AT = Date.now();
  return rows;
}
function forumItem(t) {
  return {
    excerpt: clip(t.body, 280), topic: t.topicName || null, author: t.authorName || null, team: t.teamName || null,
    created: t.createdAtMs ? new Date(t.createdAtMs).toISOString() : null,
    likes: Array.isArray(t.likes) ? t.likes.length : 0, replies: t.replyCount || 0,
    url: O.SITE + "/?thread=" + t.id,
  };
}
async function searchForum(query, limit) {
  const ws = words(query);
  const rows = await recentForum();
  return rows
    .map((t) => ({ t, s: ws.length ? score([t.body, t.topicName, t.teamName].join(" "), ws) : 1 }))
    .filter((x) => x.s > 0 && (!ws.length || x.s >= Math.ceil(ws.length / 2)))
    .sort((a, b) => b.s - a.s || (b.t.createdAtMs || 0) - (a.t.createdAtMs || 0))
    .slice(0, limit || 8)
    .map((x) => forumItem(x.t));
}

// ---------- OSINT arama ----------
async function searchOsint(query, limit) {
  const ws = words(query);
  if (!ws.length) return { teams: [], news: [] };
  const d = await O.data();
  const teams = d.teams
    .filter((t) => hit([t.number, t.name, t.school, t.city, t.province, t.organization, (t.sponsors || []).join(" ")].join(" "), ws))
    .slice(0, limit || 8)
    .map((t) => ({ number: t.number, name: t.name, city: t.city, province: t.province, school: t.school, summary: clip(t.about || t.summary, 200) || null, url: O.SITE + "/api/v1/team/" + t.number }));
  const news = [];
  for (const t of d.teams) for (const n of t.news || []) if (hit([n.title, n.source, t.name, t.number].join(" "), ws)) news.push({ team: t.number, team_name: t.name, title: n.title, source: n.source, date: n.date, url: n.url });
  return { teams, news: news.slice(0, limit || 8) };
}

async function searchDaily(query, limit) {
  const ws = words(query);
  const rows = await O.runQuery({
    from: [{ collectionId: "daily" }],
    orderBy: [{ field: { fieldPath: "ts" }, direction: "DESCENDING" }],
    select: { fields: ["team", "teamName", "date", "ts", "text", "att", "links"].map((f) => ({ fieldPath: f })) },
    limit: 300,
  });
  return rows
    .filter((r) => !ws.length || hit([r.team, r.teamName, r.text].join(" "), ws))
    .slice(0, limit || 8)
    .map((r) => Object.assign({ team_name: r.teamName || null }, dailyItem(r)));
}

module.exports = { osintTeam, osintNumbers, teamPhotos, dailyFor, searchForum, searchOsint, searchDaily, clip };
