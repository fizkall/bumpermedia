// Bumper OSINT API v1 (TBA tarzı). Anahtar: X-BM-Auth-Key basligi (ya da Authorization: Bearer bm_..., ya da ?key=bm_...).
// Anahtar Bumper Media > Ayarlar > Geliştirici API'den alinir.
//
//   GET /api/v1/status                         (anahtarsiz) API durumu
//   GET /api/v1/teams?q=&il=&province=&limit=&offset=   takim listesi / arama
//   GET /api/v1/teams/simple                    tum takimlar: numara, ad, sehir, il
//   GET /api/v1/team/{n}                        takimin tum bilgileri
//   GET /api/v1/team/{n}/simple                 kisa bilgi
//   GET /api/v1/team/{n}/{konu}                 konu: awards, achievements, robots, seasons, sponsors,
//                                               social, contact, news, about, location
//   GET /api/v1/team/{n}/photos                 takimin fotograflari (takim fotografi + gunluk girislerdeki gorseller)
//   GET /api/v1/team/{n}/logo                   (anahtarsiz) logo gorseli
//   GET /api/v1/team/{n}/photo                  (anahtarsiz) takim fotografi
//   GET /api/v1/media/{id}                      (anahtarsiz) gunluk giris gorseli
//   GET /api/v1/provinces                       iller ve takim sayilari
//   GET /api/v1/province/{il}/teams             bir ildeki takimlar (plaka kodu, orn. 34)
//   GET /api/v1/awards?year=2026&q=             tum odul kayitlari
//   GET /api/v1/rookies/{yil}                   o yil kurulan takimlar
"use strict";

const O = require("./_osint");
const { verifyKey } = require("./_apikeys");

const VERSION = "1.0.0";
const TOPICS = ["awards", "achievements", "robots", "seasons", "sponsors", "social", "contact", "news", "about", "location"];
const DOCS = O.SITE + "/api/v1/status";

function send(res, code, body, cache) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", cache || "private, max-age=60");
  res.status(code).send(JSON.stringify(body));
}
const err = (res, code, msg, extra) => send(res, code, Object.assign({ error: msg }, extra || {}), "no-store");

const hits = new Map();
function limited(k, max) {
  const now = Date.now();
  if (hits.size > 10000) for (const [x, v] of hits) if (now - v.t > 60000) hits.delete(x);
  const h = hits.get(k);
  if (!h || now - h.t > 60000) { hits.set(k, { t: now, c: 1 }); return false; }
  return ++h.c > max;
}

function authKey(req) {
  const h = req.headers || {};
  const k = h["x-bm-auth-key"] || "";
  if (k) return String(k).trim();
  const m = /^Bearer\s+(bm_\S+)$/i.exec(String(h.authorization || ""));
  if (m) return m[1];
  const q = String((req.query && req.query.key) || "");
  return q.startsWith("bm_") ? q : "";
}

function sendImage(res, src, missing) {
  if (O.isUrl(src) && /^https:/i.test(src)) { res.setHeader("Cache-Control", "public, max-age=3600"); return res.redirect(302, src); }
  const m = /^data:(image\/(?:png|jpe?g|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String(src || ""));
  if (!m) return err(res, 404, missing);
  res.setHeader("Content-Type", m[1]);
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800");
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  return res.status(200).send(Buffer.from(m[2], "base64"));
}

async function logo(res, n) {
  let src = null;
  try {
    const e = await O.getDoc("teamEdit/" + n, ["logo", "logoDel"]);
    if (e && e.logoDel) src = "";
    else if (e && typeof e.logo === "string") src = e.logo;
  } catch (e) {}
  if (src == null) src = O.logos()[n] || "";
  return sendImage(res, src, "Bu takımın logosu yok");
}

// Takim fotografi (OSINT duzenlemesindeki "foto"); var/yok bilgisi 5 dk onbellekte
const PCACHE = new Map();
async function teamPhoto(n) {
  const c = PCACHE.get(n);
  if (c && Date.now() - c.t < 300000) return c.v;
  let v = "";
  try { const e = await O.getDoc("teamEdit/" + n, ["foto", "fotoDel"]); if (e && !e.fotoDel && typeof e.foto === "string") v = e.foto; } catch (e) { if (c) return c.v; }
  if (PCACHE.size > 1000) PCACHE.clear();
  PCACHE.set(n, { t: Date.now(), v });
  return v;
}
const IMG = /^image\/(png|jpe?g|webp|gif)$/;
async function teamPhotos(n) {
  const out = [];
  const tp = await teamPhoto(n);
  if (tp) out.push({ type: "team", caption: "Takım fotoğrafı", date: null, url: O.SITE + "/api/v1/team/" + n + "/photo" });
  const rows = await O.runQuery({
    from: [{ collectionId: "daily" }],
    where: { fieldFilter: { field: { fieldPath: "team" }, op: "EQUAL", value: { integerValue: String(n) } } },
    select: { fields: [{ fieldPath: "att" }, { fieldPath: "date" }, { fieldPath: "ts" }] },
    limit: 300,
  });
  rows.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || (b.ts || 0) - (a.ts || 0));
  for (const r of rows) for (const a of r.att || []) {
    if (a && /^[A-Za-z0-9_-]{1,64}$/.test(a.id || "") && IMG.test(a.type || "")) {
      out.push({ type: "daily", id: a.id, caption: O.S(a.name), date: O.S(r.date) || null, url: O.SITE + "/api/v1/media/" + a.id });
    }
  }
  return out;
}

const simple = (t) => ({ number: t.number, name: t.name, city: t.city, province: t.province, provinceCode: t.provinceCode, rookieYear: t.rookieYear });
function topic(t, k) {
  switch (k) {
    case "awards": return t.awards;
    case "achievements": return t.achievements;
    case "robots": return t.robots;
    case "seasons": return t.seasons;
    case "sponsors": return { sponsors: t.sponsors, organization: t.organization, school: t.school };
    case "social": return Object.assign({ website: t.website || null }, t.social);
    case "contact": return { email: t.email, phone: t.phone, website: t.website || null };
    case "news": return t.news;
    case "about": return { about: t.about || t.summary || "", summary: t.summary, mission: t.mission, vision: t.vision, needs: t.needs, offers: t.offers };
    case "location": return { city: t.city, province: t.province, provinceCode: t.provinceCode, country: t.country, coordinates: t.location };
  }
}
function paginate(req, list) {
  const q = req.query || {};
  const limit = Math.min(500, Math.max(1, parseInt(q.limit, 10) || 100));
  const offset = Math.max(0, parseInt(q.offset, 10) || 0);
  return { total: list.length, offset, limit, items: list.slice(offset, offset + limit) };
}

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "X-BM-Auth-Key, Authorization");
    res.setHeader("Access-Control-Max-Age", "86400");
    return res.status(204).end();
  }
  if (req.method !== "GET" && req.method !== "HEAD") return err(res, 405, "Sadece GET");

  const q = req.query || {};
  const parts = String(q.p || "").split("/").filter(Boolean).slice(0, 4);
  const ip = String((req.headers || {})["x-forwarded-for"] || "").split(",")[0].trim() || "x";

  try {
    // ----- Anahtarsiz uclar -----
    if (parts[0] === "team" && /^\d{1,5}$/.test(parts[1] || "") && parts[2] === "logo" && !parts[3]) {
      if (limited("ip:" + ip, 240)) return err(res, 429, "Çok fazla istek");
      return logo(res, parts[1]);
    }
    if (parts[0] === "team" && /^\d{1,5}$/.test(parts[1] || "") && parts[2] === "photo" && !parts[3]) {
      if (limited("ip:" + ip, 240)) return err(res, 429, "Çok fazla istek");
      return sendImage(res, await teamPhoto(parts[1]), "Bu takımın fotoğrafı yok");
    }
    if (parts[0] === "media" && /^[A-Za-z0-9_-]{1,64}$/.test(parts[1] || "") && !parts[2]) {
      if (limited("ip:" + ip, 240)) return err(res, 429, "Çok fazla istek");
      let src = "";
      try { const e = await O.getDoc("dailyAtt/" + parts[1], ["data", "type"]); if (e && IMG.test(e.type || "")) src = e.data; } catch (e) {}
      return sendImage(res, src, "Görsel bulunamadı");
    }
    if (!parts.length || parts[0] === "status") {
      if (limited("ip:" + ip, 60)) return err(res, 429, "Çok fazla istek");
      const d = await O.data();
      return send(res, 200, {
        name: "Bumper OSINT API", version: VERSION,
        attribution: [{ text: "Powered by The Blue Alliance", url: "https://www.thebluealliance.com", note: "Ödül, robot ve sezon bilgilerinin bir kısmı The Blue Alliance'tan gelir." }], teamCount: d.teams.length, live: d.live, dataGeneratedAt: d.generatedAt,
        auth: "Her istekte X-BM-Auth-Key başlığı gönder. Anahtarı Bumper Media > Ayarlar > Geliştirici API'den al.",
        rateLimit: "Anahtar başına dakikada 300 istek",
        endpoints: [
          "/api/v1/teams?q=&il=&province=&limit=&offset=", "/api/v1/teams/simple",
          "/api/v1/team/{numara}", "/api/v1/team/{numara}/simple",
          ...TOPICS.map((t) => "/api/v1/team/{numara}/" + t), "/api/v1/team/{numara}/photos", "/api/v1/team/{numara}/logo", "/api/v1/team/{numara}/photo", "/api/v1/media/{id}",
          "/api/v1/provinces", "/api/v1/province/{il}/teams", "/api/v1/awards?year=&q=", "/api/v1/rookies/{yil}",
        ],
      }, "public, max-age=60");
    }

    // ----- Anahtar kontrolu -----
    const key = authKey(req);
    if (!key) return err(res, 401, "API anahtarı gerekli: X-BM-Auth-Key başlığı", { docs: DOCS });
    if (limited("bad:" + ip, 600)) return err(res, 429, "Çok fazla istek");
    const who = await verifyKey(key);
    if (!who) return err(res, 401, "Geçersiz ya da iptal edilmiş API anahtarı", { docs: DOCS });
    if (limited("key:" + who.id, 300)) { res.setHeader("Retry-After", "60"); return err(res, 429, "Dakikalık istek sınırı aşıldı (300)"); }

    const d = await O.data();
    const T = d.teams;
    const [a, b, c] = parts;

    if (a === "teams" && !b) {
      let list = T;
      const il = O.S(String(q.il || q.provinceCode || ""));
      const prov = O.fold(O.S(String(q.province || "")));
      if (il) list = list.filter((t) => t.provinceCode === il);
      if (prov) list = list.filter((t) => O.fold(t.province) === prov);
      const words = O.fold(O.S(String(q.q || "")).replace(/^#/, "")).split(/\s+/).filter(Boolean).slice(0, 8);
      if (words.length) list = list.filter((t) => { const h = O.fold([t.number, t.name, t.school, t.city, t.province, t.organization].join(" ")); return words.every((w) => h.includes(w)); });
      const p = paginate(req, list);
      return send(res, 200, { total: p.total, offset: p.offset, limit: p.limit, teams: p.items.map((t) => O.pub(t, false)) });
    }
    if (a === "teams" && b === "simple" && !c) return send(res, 200, T.map(simple));

    if (a === "team") {
      if (!/^\d{1,5}$/.test(b || "")) return err(res, 400, "Geçersiz takım numarası");
      const t = T.find((x) => x.number === Number(b));
      if (!t) return err(res, 404, "Takım bulunamadı", { number: Number(b) });
      if (!c) { const full = O.pub(t, true); full.tba_url = "https://www.thebluealliance.com/team/" + t.number; full.attribution = { text: "Powered by The Blue Alliance", url: "https://www.thebluealliance.com" }; full.photo = (await teamPhoto(b)) ? O.SITE + "/api/v1/team/" + b + "/photo" : null; full.photos = O.SITE + "/api/v1/team/" + b + "/photos"; return send(res, 200, full); }
      if (c === "photos" && !parts[3]) return send(res, 200, await teamPhotos(b));
      if (c === "simple") return send(res, 200, simple(t));
      if (TOPICS.includes(c) && !parts[3]) return send(res, 200, topic(t, c));
      return err(res, 404, "Bilinmeyen konu", { topics: TOPICS.concat(["simple", "photos", "photo", "logo"]) });
    }

    if (a === "provinces" && !b) {
      const m = new Map();
      for (const t of T) { const k = t.provinceCode || "?"; const e = m.get(k) || { code: t.provinceCode, name: t.province, teamCount: 0 }; e.teamCount++; m.set(k, e); }
      return send(res, 200, [...m.values()].sort((x, y) => y.teamCount - x.teamCount));
    }
    if (a === "province" && /^\d{1,2}$/.test(b || "") && c === "teams" && !parts[3]) {
      const il = b.padStart(2, "0");
      return send(res, 200, T.filter((t) => t.provinceCode === il).map(simple));
    }
    if (a === "awards" && !b) {
      const year = parseInt(q.year, 10) || 0;
      const words = O.fold(O.S(String(q.q || ""))).split(/\s+/).filter(Boolean).slice(0, 6);
      let list = [];
      for (const t of T) for (const w of t.awards) list.push({ year: w.year, name: w.name, team: t.number, teamName: t.name });
      if (year) list = list.filter((x) => x.year === year);
      if (words.length) list = list.filter((x) => words.every((w) => O.fold(x.name).includes(w)));
      list.sort((x, y) => (y.year || 0) - (x.year || 0) || x.team - y.team);
      const p = paginate(req, list);
      return send(res, 200, { total: p.total, offset: p.offset, limit: p.limit, awards: p.items });
    }
    if (a === "rookies" && /^\d{4}$/.test(b || "") && !c) return send(res, 200, T.filter((t) => t.rookieYear === Number(b)).map(simple));

    return err(res, 404, "Bilinmeyen uç nokta", { docs: DOCS });
  } catch (e) {
    return err(res, 500, "Sunucu hatası");
  }
};
