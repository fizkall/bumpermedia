// Bumper OSINT takim verisi: statik veri (api/_data) + Firestore'daki herkese acik duzenlemeler.
// /api/v1 tarafindan kullanilir. Veri yeniden uretimi: node scripts/build-osint-api-data.cjs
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

async function runQuery(structuredQuery) {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), 5000);
  try {
    const r = await fetch(FS.replace(/\/documents\/$/, "/documents:runQuery") + "?key=" + WEB_KEY, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ structuredQuery }), signal: ctl.signal,
    });
    if (!r.ok) throw new Error("runQuery " + r.status);
    return (await r.json()).filter((x) => x.document).map((x) => Object.assign({ id: x.document.name.split("/").pop() }, decFields(x.document.fields)));
  } finally { clearTimeout(to); }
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
const logoUrl = (t) => SITE + "/api/v1/team/" + t.number + "/logo";
function pub(t, full) {
  const { hasLogo, _edit, ...rest } = t;
  if (!full) return { number: t.number, name: t.name, city: t.city, province: t.province, school: t.school, rookieYear: t.rookieYear, logo: t.hasLogo ? logoUrl(t) : null, url: SITE + "/api/v1/team/" + t.number };
  return Object.assign(rest, { about: t.about || t.summary || "", logo: t.hasLogo ? logoUrl(t) : null });
}


module.exports = { data, logos, getDoc, runQuery, pub, fold, isUrl, S, SITE };
