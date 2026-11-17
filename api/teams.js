// Bumper OSINT takim API'si (herkese acik, sadece okuma).
//
//   GET /api/teams                      -> takim listesi (ozet)
//       ?q=metin                         arama (numara, ad, okul, sehir)
//       ?il=34 | ?province=İstanbul      ile gore filtre
//       ?limit=50 (en fazla 500) &offset=0
//   GET /api/teams/6064                 -> tek takimin tum bilgileri
//   GET /api/teams/6064/logo            -> takim logosu (gorsel)
//
// Veri: api/_data (index.html'deki OSINT verisinden scripts/build-osint-api-data.cjs ile uretilir)
// + Firestore'daki herkese acik yonetici duzenlemeleri (teamEdit, approved, teamsAuto).
"use strict";

const STATIC = require("./_data/osint-teams.json");
const PROJECT = "bumpermediaapi";
// Web uygulamasinin herkese acik Firebase anahtari (index.html'de de var); gizli degil.
const WEB_KEY = "AIzaSyCCzFW5si5r2YWg2zPj20jwNJlGvRONy3I";
const FS = "https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)/documents/";
const SITE = "https://bumpermedia.online";

let LOGOS = null; // ilk logo isteginde yuklenir
const logos = () => LOGOS || (LOGOS = require("./_data/osint-logos.json"));

// ---------- Firestore REST (sadece herkese acik koleksiyonlar) ----------
function dec(v) {
  if (!v || typeof v !== "object") return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("nullValue" in v) return null;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(dec);
  if ("mapValue" in v) return decFields(v.mapValue.fields);
  return null;
}
function decFields(f) { const o = {}; for (const k in f || {}) o[k] = dec(f[k]); return o; }

async function listCol(col, fields) {
  const out = {};
  let page = "";
  for (let i = 0; i < 6; i++) {
    const qs = new URLSearchParams({ pageSize: "300", key: WEB_KEY });
    (fields || []).forEach((f) => qs.append("mask.fieldPaths", f));
    if (page) qs.set("pageToken", page);
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 4000);
    let r;
    try { r = await fetch(FS + col + "?" + qs, { signal: ctl.signal }); } finally { clearTimeout(to); }
    if (!r.ok) throw new Error(col + " " + r.status);
    const j = await r.json();
    for (const d of j.documents || []) out[d.name.split("/").pop()] = decFields(d.fields);
    if (!j.nextPageToken) break;
    page = j.nextPageToken;
  }
  return out;
}

async function getDoc(path, fields) {
  const qs = new URLSearchParams({ key: WEB_KEY });
  (fields || []).forEach((f) => qs.append("mask.fieldPaths", f));
  const r = await fetch(FS + path + "?" + qs);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(path + " " + r.status);
  return decFields((await r.json()).fields);
}

// ---------- Birlesik veri (5 dk onbellek) ----------
let CACHE = null, CACHE_AT = 0, LOADING = null;
const S = (x) => (typeof x === "string" ? x.trim() : "");
const isUrl = (u) => /^https?:\/\/[^\s<>"]+$/i.test(S(u));

async function data() {
  if (CACHE && Date.now() - CACHE_AT < 300000) return CACHE;
  if (LOADING) return LOADING;
  LOADING = (async () => {
    const map = new Map(STATIC.teams.map((t) => [t.number, JSON.parse(JSON.stringify(t))]));
    let live = true;
    try {
      const [edits, approved, auto] = await Promise.all([
        listCol("teamEdit", ["name", "school", "logoDel", "bil", "apr"]),
        listCol("approved", ["about", "mail", "w", "s"]),
        listCol("teamsAuto", ["n", "name", "school", "city", "prov", "il", "mail", "removed", "tbaJson"]),
      ]);
      for (const [id, v] of Object.entries(auto)) {
        const n = Number(v.n || id);
        if (!n) continue;
        if (v.removed) { map.delete(n); continue; }
        if (map.has(n)) continue;
        let tba = null; try { tba = JSON.parse(v.tbaJson || "null"); } catch (e) {}
        map.set(n, {
          number: n, name: S(v.name) || "Takım " + n, city: S(v.city), province: S(v.prov), provinceCode: S(v.il),
          country: "Türkiye", school: S(v.school), organization: "", sponsors: [], rookieYear: (tba && tba.r) || null,
          seasons: (tba && tba.y) || [], summary: "", mission: "", vision: "", achievements: [], awards: [], robots: [],
          events: (tba && tba.e) || 0, website: isUrl(tba && tba.w) ? tba.w : "", social: {}, email: S(v.mail) ? [S(v.mail)] : [],
          phone: [], needs: "", offers: "", news: [], location: null, hasLogo: false,
        });
      }
      const apply = (n, a) => {
        const t = map.get(Number(n)); if (!t || !a) return;
        if (S(a.about)) t.about = S(a.about);
        if (S(a.mail) && !t.email.includes(S(a.mail))) t.email.unshift(S(a.mail));
        if (isUrl(a.w)) t.website = S(a.w);
        for (const [k, u] of Object.entries(a.s || {})) if (isUrl(u)) t.social[k] = S(u);
      };
      for (const [n, a] of Object.entries(approved)) apply(n, a);
      for (const [n, e] of Object.entries(edits)) {
        const t = map.get(Number(n)); if (!t) continue;
        if (S(e.name)) t.name = S(e.name);
        if (typeof e.school === "string") t.school = S(e.school);
        if (e.logoDel) t.hasLogo = false;
        t._edit = true;
        const b = e.bil || {};
        if (S(b.ozet)) t.summary = S(b.ozet);
        if (S(b.mis)) t.mission = S(b.mis);
        if (S(b.viz)) t.vision = S(b.viz);
        if (Number(b.kur)) t.rookieYear = Number(b.kur);
        if (Array.isArray(b.bas)) t.achievements = b.bas.map(S).filter(Boolean);
        apply(n, e.apr);
      }
    } catch (e) {
      live = false; // Firestore'a ulasilamazsa statik veriyle devam
    }
    CACHE = { teams: [...map.values()].sort((a, b) => a.number - b.number), live, generatedAt: STATIC.generatedAt };
    CACHE_AT = Date.now();
    return CACHE;
  })().finally(() => { LOADING = null; });
  return LOADING;
}

// ---------- Yardimcilar ----------
const fold = (s) => String(s || "").toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i");
const logoUrl = (t) => SITE + "/api/teams/" + t.number + "/logo";
function pub(t, full) {
  const { hasLogo, _edit, ...rest } = t;
  if (!full) return { number: t.number, name: t.name, city: t.city, province: t.province, school: t.school, rookieYear: t.rookieYear, logo: t.hasLogo ? logoUrl(t) : null, url: SITE + "/api/teams/" + t.number };
  return Object.assign(rest, { about: t.about || t.summary || "", logo: t.hasLogo ? logoUrl(t) : null });
}

const hits = new Map();
function limited(ip) {
  const now = Date.now();
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v.t > 60000) hits.delete(k);
  const h = hits.get(ip);
  if (!h || now - h.t > 60000) { hits.set(ip, { t: now, c: 1 }); return false; }
  return ++h.c > 120;
}

function send(res, code, body, cache) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", cache || "public, max-age=60, s-maxage=300, stale-while-revalidate=3600");
  res.status(code).send(JSON.stringify(body));
}

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Max-Age", "86400");
    return res.status(204).end();
  }
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "Sadece GET" }, "no-store");
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "x";
  if (limited(ip)) { res.setHeader("Retry-After", "60"); return send(res, 429, { error: "Çok fazla istek, 1 dakika sonra tekrar dene" }, "no-store"); }

  const q = req.query || {};
  const nRaw = S(String(q.n || ""));
  try {
    // ----- Logo -----
    if (nRaw && q.logo) {
      if (!/^\d{1,5}$/.test(nRaw)) return send(res, 400, { error: "Geçersiz takım numarası" }, "no-store");
      let src = null;
      try {
        const e = await getDoc("teamEdit/" + nRaw, ["logo", "logoDel"]);
        if (e && e.logoDel) src = "";
        else if (e && typeof e.logo === "string") src = e.logo;
      } catch (e) {}
      if (src == null) src = logos()[nRaw] || "";
      if (isUrl(src)) { res.setHeader("Cache-Control", "public, max-age=3600"); return res.redirect(302, src); }
      const m = /^data:(image\/(?:png|jpe?g|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(src);
      if (!m) return send(res, 404, { error: "Bu takımın logosu yok" });
      res.setHeader("Content-Type", m[1]);
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800");
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      return res.status(200).send(Buffer.from(m[2], "base64"));
    }

    const d = await data();
    // ----- Tek takim -----
    if (nRaw) {
      if (!/^\d{1,5}$/.test(nRaw)) return send(res, 400, { error: "Geçersiz takım numarası" }, "no-store");
      const t = d.teams.find((x) => x.number === Number(nRaw));
      if (!t) return send(res, 404, { error: "Takım bulunamadı", number: Number(nRaw) });
      return send(res, 200, { team: pub(t, true), source: "Bumper OSINT", live: d.live });
    }

    // ----- Liste / arama -----
    let list = d.teams;
    const il = S(String(q.il || q.provinceCode || ""));
    const prov = fold(S(String(q.province || "")));
    if (il) list = list.filter((t) => t.provinceCode === il);
    if (prov) list = list.filter((t) => fold(t.province) === prov);
    const words = fold(S(String(q.q || "")).replace(/^#/, "")).split(/\s+/).filter(Boolean).slice(0, 8);
    if (words.length) list = list.filter((t) => {
      const h = fold([t.number, t.name, t.school, t.city, t.province, t.organization].join(" "));
      return words.every((w) => h.includes(w));
    });
    const limit = Math.min(500, Math.max(1, parseInt(q.limit, 10) || 50));
    const offset = Math.max(0, parseInt(q.offset, 10) || 0);
    return send(res, 200, {
      total: list.length, offset, limit,
      teams: list.slice(offset, offset + limit).map((t) => pub(t, false)),
      source: "Bumper OSINT", live: d.live, dataGeneratedAt: d.generatedAt,
      docs: { list: SITE + "/api/teams?q=&il=&limit=50&offset=0", team: SITE + "/api/teams/{numara}", logo: SITE + "/api/teams/{numara}/logo" },
    });
  } catch (e) {
    return send(res, 500, { error: "Sunucu hatası" }, "no-store");
  }
};
