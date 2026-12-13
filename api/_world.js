// Dunya FRC takimlari veritabani.
// Kaynaklar (sonraki oncekini tamamlar/ezer):
//   1) TBA tum takim listesi  -> Vercel Blob: world/tba-teams.json   (gunluk senkron, /api/world-sync)
//   2) TBA sosyal hesaplari   -> Vercel Blob: world/tba-social.json  (her senkronda bir parti, kaldigi yerden)
//   3) OSINT CSV tohum verisi -> api/_data/world-seed.json (hakkinda, sponsorlar, oduller, iletisim, notlar)
//   4) Tek takim detayinda TBA'dan canli: takim, sosyal hesaplar, katildigi yillar, oduller (onbellekli)
// Site sayfasina gomulmez; /api/world ve /api/v1/world uzerinden sunulur.
"use strict";

const T = require("./_tba");
const SEED = require("./_data/world-seed.json");
// Bumper OSINT Turkiye takimlari (index.html'deki veriden uretilir: scripts/build-osint-api-data.cjs)
let TR = null;
const trData = () => TR || (TR = (() => { try { return require("./_data/osint-teams.json").teams || []; } catch (e) { return []; } })());
const COUNTRY = { turkey: "Türkiye", "türkiye": "Türkiye", turkiye: "Türkiye" };
let SITE = null; // ham site metni buyuk; sadece istenince yuklenir
const siteData = () => SITE || (SITE = require("./_data/world-site.json"));

// Aktif/pasif kurali (tum takimlar): bu sezonlardan birinde katilan aktif, oncekiler pasif
const ACTIVE_YEARS = [2026, 2027];
const statusOf = (years) => (years || []).some((y) => ACTIVE_YEARS.includes(Number(y))) ? "aktif" : "pasif";
const BLOB_TEAMS = "world/tba-teams.json";
const BLOB_SOCIAL = "world/tba-social.json";
const BLOB_ARCHIVE = "world/archive.json";
const BLOB_ACTIVE = "world/active.json";
const S = require("./_store");
// Depo: Cloudflare R2 ya da Vercel Blob (_store.js). Blob'da okumalar CDN onbelleginden gelir;
// sadece oku-degistir-yaz yapan yerler fresh=true verir.
async function readBlob(name, fetchImpl, fresh) {
  try { return await S.getJson(name, { fetch: fetchImpl, fresh }); } catch (e) { return null; }
}
async function writeBlob(name, obj) { await S.putJson(name, obj); }

// ---------- Birlesik veri (sunucu ornegi basina 10 dk onbellek) ----------
const { stateName } = require("./_states");
const fold = (s) => String(s || "").toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i");
let CACHE = null;
function merge(tbaTeams, tbaSocial, archive, activeBlob) {
  const by = new Map();
  for (const x of (tbaTeams && tbaTeams.teams) || []) {
    if (!(x.n > 0)) continue; // TBA'daki "frc0" yer tutucusu; liste 1'den baslar
    by.set(x.n, {
      number: x.n, name: x.nk || x.nm || "Team " + x.n, fullName: x.nm || "", school: x.sc || "",
      city: x.c || "", state: x.s || "", country: x.co || "", postalCode: x.pc || "", rookieYear: x.r || null,
      website: x.w || "", social: {}, sources: ["tba"],
    });
  }
  // TBA sezon listeleri (/teams/{yil}) -> aktif sezonlar; liste henuz cekilmediyse durum bilinmez (null)
  const act = (activeBlob && activeBlob.years) || (tbaTeams && tbaTeams.active) || null;
  const actSets = act ? ACTIVE_YEARS.filter((y) => Array.isArray(act[y])).map((y) => [y, new Set(act[y])]) : [];
  const soc = (tbaSocial && tbaSocial.social) || {};
  for (const k in soc) { const t = by.get(Number(k)); if (t) t.social = Object.assign({}, soc[k]); }
  for (const s of SEED.teams) {
    const t = by.get(s.number) || { number: s.number, social: {}, sources: [] };
    for (const k of Object.keys(s)) {
      if (k === "social") t.social = Object.assign({}, t.social, s.social);
      else if (k === "source") continue;
      else if (k === "website" || k === "name") { if (!t[k]) t[k] = s[k]; }
      else if (s[k] != null && s[k] !== "") t[k] = s[k];
    }
    t.sources = t.sources.concat("osint");
    by.set(s.number, t);
  }
  // Turkiye OSINT katmani: TR takimlari ayri liste degil, ayni kayda islenir
  for (const r of trData()) {
    if (!(r.number > 0)) continue;
    const t = by.get(r.number) || { number: r.number, social: {}, sources: [] };
    if (!t.name || /^Team \d+$/.test(t.name)) t.name = r.name || t.name || "Team " + r.number;
    if (r.city) t.city = r.city;
    if (r.province) t.state = r.province;
    t.country = "Türkiye";
    for (const k of ["school", "website", "rookieYear"]) if (!t[k] && r[k]) t[k] = r[k];
    if (!t.about && r.summary) t.about = r.summary;
    if ((!t.sponsors || !t.sponsors.length) && r.sponsors && r.sponsors.length) t.sponsors = r.sponsors;
    if (r.email && r.email.length) t.email = [...new Set([].concat(t.email || [], r.email))];
    if (r.achievements && r.achievements.length) t.achievements = r.achievements;
    for (const k of ["needs", "offers"]) if (r[k] && (r[k].length || typeof r[k] === "string")) t[k] = r[k];
    if (r.location && r.location.lat) t.location = r.location;
    t.social = Object.assign({}, t.social, r.social || {});
    t.tr = true; t.hasLogo = !!r.hasLogo;
    if (!t.sources.includes("tr")) t.sources = t.sources.concat("tr");
    by.set(r.number, t);
  }
  // Arsiv (APK'dan aktarilan + yonetici duzenlemesi + sunucu botu) en son: en guncel veri
  for (const [k, r] of Object.entries((archive && archive.teams) || {})) {
    const n = Number(k); if (!(n > 0)) continue;
    const t = by.get(n) || { number: n, name: "Team " + n, social: {}, sources: [] };
    for (const [f, v] of Object.entries(r)) {
      if (f === "number" || f === "cleared" || v == null || v === "") continue;
      if (f === "social") t.social = Object.assign({}, t.social, v);
      else t[f] = v;
    }
    for (const f of r.cleared || []) { if (f.startsWith("social.")) delete t.social[f.slice(7)]; else delete t[f]; }
    if (!t.sources.includes("arsiv")) t.sources = t.sources.concat("arsiv");
    by.set(n, t);
  }
  if (actSets.length) for (const t of by.values()) {
    const ys = actSets.filter(([, set]) => set.has(t.number)).map(([y]) => y);
    t.activeYears = ys; t.status = ys.length ? "aktif" : "pasif";
  }
  for (const t of by.values()) { const c = COUNTRY[String(t.country || "").toLowerCase()]; if (c) t.country = c; }
  // "CA" ve "California" ayni eyalet: kisaltmayi tam ada cevir (ABD, Kanada, Avustralya)
  for (const t of by.values()) if (t.state && /^(usa|canada|australia)$/i.test(t.country || "")) { const n = stateName(t.country, t.state); if (n !== t.state) { t.stateCode = t.state; t.state = n; } }
  const teams = [...by.values()].sort((a, b) => a.number - b.number);
  for (const t of teams) t._h = fold([t.number, t.name, t.fullName, t.school, t.city, t.state, t.country].join(" "));
  return {
    teams, byNumber: new Map(teams.map((t) => [t.number, t])),
    tbaUpdatedAt: (tbaTeams && tbaTeams.updatedAt) || null, activeKnown: actSets.length > 0,
    socialUpdatedAt: (tbaSocial && tbaSocial.updatedAt) || null,
    socialDone: (tbaSocial && tbaSocial.done) || 0,
  };
}
// TBA listesi hic yoksa ya da 26 saatten eskiyse ilk istek onu TBA'den doldurur (cron/yonetici beklenmez).
// Basarisiz olursa 10 dk tekrar denenmez; ayni anda tek senkron calisir.
let FILL = null, FILL_FAIL = 0, LAST_ERR = null;
async function ensureTeams(a) {
  const age = a && a.updatedAt ? Date.now() - Date.parse(a.updatedAt) : Infinity;
  if (age < 26 * 3600000 || module.exports.AUTO_FILL === false || Date.now() - FILL_FAIL < 6 * 3600000) return a;
  if (!FILL) FILL = syncTeams().then((teams) => ({ updatedAt: new Date().toISOString(), count: teams.length, teams }))
    .catch((er) => { FILL_FAIL = Date.now(); LAST_ERR = "teams: " + String((er && er.message) || er).slice(0, 200); console.error("world fill", LAST_ERR); return null; }).finally(() => { FILL = null; });
  return (await FILL) || a;
}
// Aktif sezon listeleri ayri Blob'da (world/active.json); yoksa ya da 12 saatten eskiyse TBA'dan yenilenir
let AFILL = null, AFAIL = 0;
async function ensureActive(v) {
  const age = v && v.updatedAt ? Date.now() - Date.parse(v.updatedAt) : Infinity;
  if (age < 12 * 3600000 || module.exports.AUTO_FILL === false || Date.now() - AFAIL < 600000) return v;
  if (!AFILL) AFILL = seasonLists().then(async (years) => {
    if (!Object.keys(years).length) throw new Error("sezon listesi alinamadi");
    const o = { updatedAt: new Date().toISOString(), rule: ACTIVE_YEARS, years };
    if (S.enabled()) await writeBlob(BLOB_ACTIVE, o).catch((er) => { LAST_ERR = "active write: " + String((er && er.message) || er).slice(0, 200); console.error("world active", LAST_ERR); });
    return o;
  }).catch(() => { AFAIL = Date.now(); return null; }).finally(() => { AFILL = null; });
  return (await AFILL) || v;
}
async function data(opts) {
  // fresh: yonetici duzenlemesinden hemen sonra; yine de 5 sn'de birden sik Blob okunmaz
  if (CACHE && Date.now() - CACHE.t < (opts && opts.fresh ? 5000 : 600000)) return CACHE.v;
  const f = !!(opts && opts.fresh);
  let [a, b, c, e] = await Promise.all([readBlob(BLOB_TEAMS), readBlob(BLOB_SOCIAL), readBlob(BLOB_ARCHIVE, null, f), readBlob(BLOB_ACTIVE)]);
  [a, e] = await Promise.all([ensureTeams(a), ensureActive(e)]);
  const v = merge(a, b, c, e);
  CACHE = { t: Date.now(), v };
  return v;
}
function _reset() { CACHE = null; }

// ---------- Sorgu ----------
const HAS = {
  website: (t) => !!t.website, instagram: (t) => !!t.social.instagram, youtube: (t) => !!t.social.youtube,
  facebook: (t) => !!t.social.facebook, x: (t) => !!t.social.x, github: (t) => !!t.social.github, tiktok: (t) => !!t.social.tiktok,
  active: (t) => t.status === "aktif", passive: (t) => t.status === "pasif",
  linkedin: (t) => !!t.social.linkedin, email: (t) => !!(t.email && t.email.length), about: (t) => !!t.about,
  sponsors: (t) => !!(t.sponsors && t.sponsors.length), awards: (t) => !!t.awardsText, social: (t) => Object.keys(t.social).length > 0,
  logo: (t) => !!t.logo || !!t.hasLogo, photos: (t) => !!(t.photos && t.photos.length),
  searched: (t) => !!t.searchedAt, sitedown: (t) => !!t.siteDown, aipending: (t) => !!t.aiPending, edited: (t) => !!t.editedAt,
  nodata: (t) => !t.website && !Object.keys(t.social || {}).length && !t.about && !(t.email && t.email.length),
  osint: (t) => t.sources.includes("osint") || !!t.tr, tr: (t) => !!t.tr, site: (t) => !!siteData()[t.number],
};
const SORT = {
  number: (a, b) => a.number - b.number,
  name: (a, b) => String(a.name).localeCompare(String(b.name)),
  rookie: (a, b) => (a.rookieYear || 9999) - (b.rookieYear || 9999) || a.number - b.number,
  country: (a, b) => String(a.country).localeCompare(String(b.country)) || a.number - b.number,
};
const SIMPLE = ["number", "name", "city", "state", "country", "rookieYear", "website", "tr", "logo"];
function shape(t, fields, full) {
  const o = {};
  if (fields && fields.length) { for (const f of fields) if (f in t && f[0] !== "_") o[f] = t[f]; return o; }
  for (const k of Object.keys(t)) if (k[0] !== "_" && (full || !["about", "awardsText", "contactText", "notes", "accountNotes", "archive", "sponsors"].includes(k))) o[k] = t[k];
  if (!full) { o.hasAbout = !!t.about; o.sponsorCount = (t.sponsors || []).length; }
  return o;
}
// Konum: okul koordinati (arsiv) ya da sehir merkezi (GeoNames)
let GEOC = null;
function coordsOf(t) {
  if (!t) return null;
  if (t.location && t.location.lat != null) return [Number(t.location.lat), Number(t.location.lng ?? t.location.lon)];
  if (!GEOC) { try { GEOC = require("./_data/world-geo.json").teams || {}; } catch (e) { GEOC = {}; } }
  const g = GEOC[t.number];
  return g ? [Number(g[0]), Number(g[1])] : null;
}
function km(a, b) {
  const R = 6371, r = Math.PI / 180, dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// Ulke adi esanlamlilari: Turkey = Türkiye, US = USA, UK = United Kingdom ...
const ALIAS = { turkey: "turkiye", "republic of turkiye": "turkiye", "united states": "usa", "united states of america": "usa", us: "usa", america: "usa",
  uk: "united kingdom", "great britain": "united kingdom", britain: "united kingdom", england: "united kingdom", kingdom: "united kingdom",
  taiwan: "chinese taipei", korea: "south korea", "republic of korea": "south korea", holland: "netherlands", "the netherlands": "netherlands",
  turkiye: "turkiye", azerbaycan: "azerbaijan", almanya: "germany", "amerika": "usa", "abd": "usa", kanada: "canada", cin: "china", "cin halk cumhuriyeti": "china", meksika: "mexico", israil: "israel", avustralya: "australia", brezilya: "brazil", hindistan: "india", japonya: "japan" };
const canon = (v) => { const f = fold(v).trim(); return ALIAS[f] || f; };
const multi = (v) => String(v || "").split(/[,|]/).map(canon).filter(Boolean);
const FACETS = { country: (t) => t.country || "?", state: (t) => t.state || "?", city: (t) => t.city || "?", status: (t) => t.status || "?", rookie_year: (t) => t.rookieYear || "?", source: (t) => (t.sources || []).join("+") || "?" };
function query(d, q) {
  q = q || {};
  let list = d.teams;
  // numbers=254,1678,... : tek istekte birden cok takim (en fazla 500)
  if (q.numbers) {
    const want = new Set(String(q.numbers).split(/[,\s]+/).map((x) => parseInt(x, 10)).filter((n) => n > 0).slice(0, 500));
    list = list.filter((t) => want.has(t.number));
  }
  const words = fold(String(q.q || "").replace(/^#/, "")).split(/\s+/).filter(Boolean).slice(0, 8);
  if (words.length) list = list.filter((t) => words.every((w) => t._h.includes(w)));
  // country=Turkey,Azerbaijan : virgulle birden cok deger
  for (const [k, f] of [["country", "country"], ["state", "state"], ["city", "city"]]) {
    const vs = k === "state" ? String(q[k] || "").split(/[,|]/).map((x) => fold(stateName(q.country && !/[,|]/.test(q.country) ? canon(q.country) : "", x))).filter(Boolean) : multi(q[k]);
    if (vs.length) list = list.filter((t) => vs.includes(k === "country" ? canon(t[f]) : fold(t[f])));
  }
  if (q.rookie) { const y = parseInt(q.rookie, 10); list = list.filter((t) => t.rookieYear === y); }
  if (q.since) { const y = parseInt(q.since, 10); list = list.filter((t) => (t.rookieYear || 0) >= y); }
  if (q.until) { const y = parseInt(q.until, 10); list = list.filter((t) => t.rookieYear && t.rookieYear <= y); }
  if (q.from) { const n = parseInt(q.from, 10); list = list.filter((t) => t.number >= n); }
  if (q.to) { const n = parseInt(q.to, 10); list = list.filter((t) => t.number <= n); }
  if (q.status === "aktif" || q.status === "active") list = list.filter((t) => t.status === "aktif");
  else if (q.status === "pasif" || q.status === "passive") list = list.filter((t) => t.status === "pasif");
  if (q.source) list = list.filter((t) => t.sources.includes(String(q.source)));
  // has=website,instagram  |  has=!logo (logosu olmayanlar)
  for (const h of String(q.has || "").split(",").map((s) => s.trim())) {
    const neg = h[0] === "!", f = HAS[neg ? h.slice(1) : h];
    if (f) list = list.filter(neg ? (t) => !f(t) : f);
  }
  // Yakindakiler: near=enlem,boylam ya da near_team=254, radius_km (varsayilan 100, en fazla 5000)
  let center = null, dist = null;
  if (q.near_team) center = coordsOf(d.byNumber.get(parseInt(q.near_team, 10)));
  else if (q.near) { const m = String(q.near).split(",").map(Number); if (m.length === 2 && m.every(Number.isFinite) && Math.abs(m[0]) <= 90 && Math.abs(m[1]) <= 180) center = m; }
  if (q.near || q.near_team) {
    const R = Math.min(5000, Math.max(1, Number(q.radius_km) || 100));
    dist = new Map();
    if (center) for (const t of list) { const c = coordsOf(t); if (c) { const x = km(center, c); if (x <= R) dist.set(t.number, Math.round(x * 10) / 10); } }
    list = list.filter((t) => dist.has(t.number) && t.number !== parseInt(q.near_team, 10));
  }
  const sortKey = q.sort === "distance" && dist ? null : q.sort;
  const sort = sortKey == null && dist ? (a, b) => dist.get(a.number) - dist.get(b.number) || a.number - b.number : SORT[q.sort] || SORT.number;
  const desc = String(q.order) === "desc";
  // Azalan sirada da bos degerler (yil yok vb.) sona kalir
  const blank = (t) => q.sort === "rookie" ? !t.rookieYear : q.sort === "country" ? !t.country : false;
  list = list.slice().sort((a, b) => (blank(a) - blank(b)) || (desc ? -sort(a, b) : sort(a, b)));
  const limit = Math.min(Number(q.maxLimit) || 1000, Math.max(1, parseInt(q.limit, 10) || 100));
  const offset = Math.max(0, parseInt(q.offset, 10) || 0);
  const fields = String(q.fields || "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 40);
  const simple = String(q.view) === "simple";
  const out = {
    total: list.length, offset, limit, hasMore: offset + limit < list.length, nextOffset: offset + limit < list.length ? offset + limit : null,
    teams: list.slice(offset, offset + limit).map((t) => {
      const o = shape(t, simple ? SIMPLE : fields, String(q.view) === "full");
      if (!("number" in o)) o.number = t.number;
      if (dist) o.distanceKm = dist.get(t.number);
      return o;
    }),
  };
  if (q.near || q.near_team) out.near = center ? { lat: center[0], lon: center[1], radiusKm: Math.min(5000, Math.max(1, Number(q.radius_km) || 100)) } : { error: "Merkez konum bulunamadı" };
  // facets=country,status : sonuc kumesinin gruplu sayimi (ilk 20)
  const fc = String(q.facets || "").split(",").map((x) => x.trim()).filter((x) => FACETS[x]).slice(0, 4);
  if (fc.length) {
    out.facets = {};
    for (const f of fc) {
      const m = new Map(); for (const t of list) { const k = String(FACETS[f](t)); m.set(k, (m.get(k) || 0) + 1); }
      out.facets[f] = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([key, count]) => ({ key, count }));
    }
  }
  return out;
}
function countries(d) {
  const m = new Map();
  for (const t of d.teams) { const k = t.country || "?"; m.set(k, (m.get(k) || 0) + 1); }
  return [...m.entries()].map(([country, teamCount]) => ({ country, teamCount })).sort((a, b) => b.teamCount - a.teamCount);
}
function status(d) {
  return {
    teamCount: d.teams.length,
    osintTeams: SEED.teams.length,
    tbaTeams: d.teams.filter((t) => t.sources.includes("tba")).length,
    withWebsite: d.teams.filter(HAS.website).length,
    withSocial: d.teams.filter(HAS.social).length,
    countries: new Set(d.teams.map((t) => t.country).filter(Boolean)).size,
    trTeams: d.teams.filter((t) => t.tr).length,
    activeRule: "Aktif: " + ACTIVE_YEARS.join(" veya ") + " sezonunda katıldı; öncekiler pasif",
    storage: S.backend(),
    lastError: LAST_ERR,
    activeTeams: d.activeKnown ? d.teams.filter((t) => t.status === "aktif").length : null,
    passiveTeams: d.activeKnown ? d.teams.filter((t) => t.status === "pasif").length : null,
    tbaUpdatedAt: d.tbaUpdatedAt, socialUpdatedAt: d.socialUpdatedAt, socialChecked: d.socialDone,
    seedGeneratedAt: SEED.generatedAt,
  };
}

// Tek takim: birlesik kayit + istenirse TBA'dan canli ek veri + sitelerden toplanan metin
const LIVE = new Map();
async function team(d, n, opts) {
  opts = opts || {};
  let t = d.byNumber.get(n);
  const out = t ? shape(t, null, true) : null;
  let live = null;
  if (opts.live !== false) {
    const c = LIVE.get(n);
    if (c && Date.now() - c.t < 3600000) live = c.v;
    else {
      try {
        const [tm, so, yrs, aw] = await Promise.all([
          T.tba("/team/frc" + n, 6 * 3600000), T.tba("/team/frc" + n + "/social_media", 6 * 3600000).catch(() => null),
          T.tba("/team/frc" + n + "/years_participated", 6 * 3600000).catch(() => null), T.tba("/team/frc" + n + "/awards", 6 * 3600000).catch(() => null),
        ]);
        live = tm ? {
          team: tm, social: T.social(so), years: Array.isArray(yrs) ? yrs : [],
          awards: Array.isArray(aw) ? aw.map((a) => ({ year: a.year, event: a.event_key, name: a.name })).sort((x, y) => y.year - x.year) : [],
        } : null;
        if (LIVE.size > 2000) LIVE.clear();
        LIVE.set(n, { t: Date.now(), v: live });
      } catch (e) { live = null; }
    }
  }
  if (!out && !live) return null;
  const r = out || { number: n, social: {}, sources: [] };
  if (live) {
    const tm = live.team;
    if (!r.name) r.name = tm.nickname || tm.name || "Team " + n;
    if (!r.fullName && tm.name) r.fullName = tm.name;
    if (!r.school && tm.school_name) r.school = tm.school_name;
    for (const [k, v] of [["city", tm.city], ["state", tm.state_prov], ["country", tm.country], ["postalCode", tm.postal_code]]) if (!r[k] && v) r[k] = v;
    if (!r.rookieYear && tm.rookie_year) r.rookieYear = tm.rookie_year;
    if (!r.website && tm.website) r.website = tm.website;
    r.social = Object.assign({}, live.social, r.social);
    r.yearsParticipated = live.years;
    if (live.years.length) { r.activeYears = live.years.filter((y) => ACTIVE_YEARS.includes(y)); r.status = statusOf(live.years); }
    r.awards = live.awards;
    if (!r.sources.includes("tba")) r.sources = r.sources.concat("tba-live");
  }
  if (opts.site) {
    // Botun/aktarimin Blob'a yazdigi guncel site metni once, yoksa tohum dosyasi
    let s = null; try { s = await require("./_archive").siteOf(n); } catch (e) {}
    s = s || siteData()[n]; if (s) r.siteContent = s;
  }
  r.links = { tba: "https://www.thebluealliance.com/team/" + n, statbotics: "https://www.statbotics.io/team/" + n, frcEvents: "https://frc-events.firstinspires.org/team/" + n };
  return r;
}

// ---------- TBA senkronu ----------
function compact(x) {
  const o = { n: x.team_number, nk: x.nickname || "", nm: x.name || "", sc: x.school_name || "", c: x.city || "", s: x.state_prov || "", co: x.country || "", pc: x.postal_code || "", r: x.rookie_year || null, w: x.website || "" };
  if (o.nm === o.nk) o.nm = "";
  if (o.nm.length > 300) o.nm = o.nm.slice(0, 300);
  for (const k in o) if (o[k] === "" || o[k] == null) delete o[k];
  o.n = x.team_number;
  return o;
}
// Aktif sezonlarda yarisan takim numaralari (TBA /teams/{yil}/{sayfa}/keys). Bir yil alinamazsa o yil atlanir.
// Tum sezonlarin takim listesi (1992-..): world/seasons.json; her istek butce icinde eksik yillari doldurur.
const BLOB_SEASONS = "world/seasons.json";
async function yearTeams(y) {
  const nums = [];
  for (let p = 0; p < 40; p += 5) {
    const pages = await Promise.all([0, 1, 2, 3, 4].map((i) => T.tba("/teams/" + y + "/" + (p + i) + "/keys", 6 * 3600000)));
    let empty = false;
    for (const pg of pages) { if (!Array.isArray(pg)) throw new Error("tba " + y); if (!pg.length) { empty = true; continue; } for (const k of pg) { const n = parseInt(String(k).replace(/^frc/, ""), 10); if (n > 0) nums.push(n); } }
    if (empty) break;
  }
  return [...new Set(nums)].sort((a, b) => a - b);
}
async function allSeasons(budgetMs) {
  const t0 = Date.now(), last = Math.max(...ACTIVE_YEARS);
  const o = (await readBlob(BLOB_SEASONS, null, true).catch(() => null)) || { years: {}, at: {} };
  o.years = o.years || {}; o.at = o.at || {};
  let changed = false;
  for (let y = 1992; y <= last; y++) {
    const stale = y >= last - 2 && (!o.at[y] || Date.now() - Date.parse(o.at[y]) > 24 * 3600000);
    if (o.years[y] && !stale) continue;
    if (Date.now() - t0 > budgetMs) break;
    try { o.years[y] = await yearTeams(y); o.at[y] = new Date().toISOString(); changed = true; } catch (e) { break; }
  }
  if (changed && S.enabled()) await writeBlob(BLOB_SEASONS, o).catch(() => {});
  return o;
}
// Kapanan takimlar: son sahaya ciktigi sezon (pasif takimlar). ?country=&group_by=last_year
async function closures(d, q) {
  const o = await allSeasons(40000), last = Math.max(...ACTIVE_YEARS);
  const lastYear = new Map(), firstYear = new Map();
  for (const y of Object.keys(o.years).map(Number).sort((a, b) => a - b)) for (const n of o.years[y]) { lastYear.set(n, y); if (!firstYear.has(n)) firstYear.set(n, y); }
  const missing = []; for (let y = 1992; y <= last; y++) if (!o.years[y]) missing.push(y);
  const cf = q.country ? fold(q.country) : null;
  const teams = d.teams.filter((t) => !cf || fold(t.country || "") === cf);
  const by = {}, life = {}; let closed = 0, active = 0, never = 0;
  for (const t of teams) {
    const ly = lastYear.get(t.number);
    if (!ly) { never++; continue; }
    if (ACTIVE_YEARS.includes(ly) || ly >= last - 1) { active++; continue; }
    closed++; by[ly] = (by[ly] || 0) + 1;
    const sp = ly - (firstYear.get(t.number) || t.rookieYear || ly) + 1; const b = sp <= 1 ? "1" : sp <= 3 ? "2-3" : sp <= 5 ? "4-5" : sp <= 10 ? "6-10" : "11+"; life[b] = (life[b] || 0) + 1;
  }
  const out = { country: q.country || null, teams: teams.length, active, closed, noSeason: never, byLastSeason: by, seasonsPlayed: life, seasonsLoaded: Object.keys(o.years).length, missingYears: missing, note: "Kapanan = son sezonu " + (last - 2) + " veya önce olan takım; yıl = sahaya çıktığı son sezon" };
  if (q.list === "1") out.list = teams.filter((t) => { const ly = lastYear.get(t.number); return ly && ly < last - 1; }).map((t) => ({ number: t.number, name: t.name, city: t.city, state: t.state, first: firstYear.get(t.number), last: lastYear.get(t.number) }));
  return out;
}
// Sponsorlar: TBA tam adi "Sponsor1/Sponsor2&Okul" bicimindedir; okul kesilir, sponsorlar sayilir.
const SP_ALIAS = [[/^nasa\b|national aeronautics/, "NASA"], [/boeing/, "Boeing"], [/gene haas|haas foundation/, "Gene Haas Foundation"], [/haas automation/, "Haas Automation"], [/lockheed/, "Lockheed Martin"], [/^gm\b|general motors/, "General Motors"], [/^ford\b|ford motor/, "Ford"], [/raytheon|^rtx\b/, "RTX (Raytheon)"], [/john deere|deere/, "John Deere"], [/bae systems/, "BAE Systems"], [/qualcomm/, "Qualcomm"], [/google/, "Google"], [/microsoft/, "Microsoft"], [/^apple\b/, "Apple"], [/^intel\b/, "Intel"], [/texas instruments/, "Texas Instruments"], [/dupont/, "DuPont"], [/^3m\b/, "3M"], [/caterpillar/, "Caterpillar"], [/medtronic/, "Medtronic"], [/northrop/, "Northrop Grumman"], [/general dynamics/, "General Dynamics"], [/honeywell/, "Honeywell"], [/fiat chrysler|^fca\b|stellantis/, "Stellantis (FCA)"], [/siemens/, "Siemens"], [/bezos/, "Bezos Family Foundation"], [/^amazon/, "Amazon"], [/solidworks|dassault/, "Dassault / SolidWorks"], [/autodesk/, "Autodesk"], [/^ptc\b/, "PTC"], [/tubitak|tübitak/, "TÜBİTAK"], [/bosch/, "Bosch"], [/^ge\b|general electric/, "GE"], [/chevron/, "Chevron"], [/exxon/, "ExxonMobil"], [/toyota/, "Toyota"], [/abbott/, "Abbott"], [/j\.?\s?&?\s?j\b|johnson & johnson|johnson and johnson/, "Johnson & Johnson"], [/nvidia/, "NVIDIA"], [/^sap\b/, "SAP"], [/argosy/, "Argosy Foundation"], [/fikret y[uü]ksel/, "Fikret Yüksel Vakfı"], [/^rockwell/, "Rockwell Automation"], [/^do[dw] stem|department of (defense|war)/, "DoD/DoW STEM"], [/^istek\b/, "İSTEK Vakfı"], [/borusan/, "Borusan"], [/^dow\b/, "Dow"]];
function sponsorsOf(t) {
  let s = String(t.fullName || "").trim(); if (!s) return [];
  const sc = String(t.school || "").trim();
  if (sc && s.toLowerCase().endsWith(sc.toLowerCase())) s = s.slice(0, s.length - sc.length);
  else if (s.includes("&")) s = s.slice(0, s.lastIndexOf("&"));
  else if (!s.includes("/")) return [];
  s = s.replace(/[&/\s]+$/, "");
  return [...new Set(s.split("/").map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => x.length > 1 && x.length < 90 && !/high school|school|academy|lisesi|college|university|üniversite/i.test(x)))];
}
function spKey(x) {
  const l = x.toLowerCase().replace(/^the /, "").replace(/[.,]/g, "").trim();
  for (const [re, n] of SP_ALIAS) if (re.test(l)) return n;
  return l.replace(/\b(inc|llc|corp|corporation|company|co|ltd|lp|plc)\b/g, "").replace(/\s+/g, " ").trim();
}
function sponsorStats(d, q) {
  const cf = q.country ? fold(q.country) : null, act = q.status !== "all";
  const teams = d.teams.filter((t) => (!cf || fold(t.country || "") === cf) && (!act || t.status === "aktif"));
  const by = new Map(); let withSp = 0;
  for (const t of teams) {
    const sp = sponsorsOf(t); if (sp.length) withSp++;
    const seen = new Set();
    for (const x of sp) { const k = spKey(x); if (!k || seen.has(k)) continue; seen.add(k); const e = by.get(k) || { n: 0, names: {} }; e.n++; e.names[x] = (e.names[x] || 0) + 1; by.set(k, e); }
  }
  const top = Math.min(200, parseInt(q.top, 10) || 30);
  const list = [...by.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, top).map(([k, e]) => ({ sponsor: SP_ALIAS.some((a) => a[1] === k) ? k : Object.entries(e.names).sort((a, b) => b[1] - a[1])[0][0], teams: e.n }));
  return { country: q.country || null, scope: act ? "aktif" : "tümü", teams: teams.length, teamsWithSponsor: withSp, uniqueSponsors: by.size, top: list, note: "TBA takım tam adındaki sponsor listesi (okul hariç)" };
}
async function seasonLists() {
  const out = {};
  for (const y of ACTIVE_YEARS) {
    try {
      const nums = [];
      for (let p = 0; p < 40; p += 5) {
        const pages = await Promise.all([0, 1, 2, 3, 4].map((i) => T.tba("/teams/" + y + "/" + (p + i) + "/keys", 3600000)));
        let empty = false;
        for (const pg of pages) { if (!pg || !pg.length) { empty = true; continue; } for (const k of pg) { const n = parseInt(String(k).replace(/^frc/, ""), 10); if (n > 0) nums.push(n); } }
        if (empty) break;
      }
      out[y] = [...new Set(nums)].sort((a, b) => a - b);
    } catch (e) {}
  }
  return out;
}
async function syncTeams(log) {
  const all = [];
  for (let p = 0; p < 80; p += 6) {
    const pages = await Promise.all([0, 1, 2, 3, 4, 5].map((i) => T.tba("/teams/" + (p + i), 3600000).catch((e) => { throw e; })));
    let empty = false;
    for (const pg of pages) { if (!pg || !pg.length) { empty = true; continue; } for (const x of pg) all.push(compact(x)); }
    if (empty) break;
  }
  if (all.length < 1000) throw new Error("TBA takım listesi eksik geldi (" + all.length + ")");
  // Birikimli: onceki kayitlar silinmez, yeni gelenler ustune yazilir (TBA'dan dusen takim da kalir)
  const prev = await readBlob(BLOB_TEAMS, null, true).catch(() => null);
  const byN = new Map();
  for (const x of (prev && prev.teams) || []) if (x && x.n) byN.set(x.n, x);
  const before = byN.size;
  for (const x of all) byN.set(x.n, Object.assign({}, byN.get(x.n) || {}, x));
  const merged = [...byN.values()].sort((a, b) => a.n - b.n);
  // Yazma basarisiz olsa da cekilen liste bellekte kullanilir (site bos kalmasin)
  await writeBlob(BLOB_TEAMS, { updatedAt: new Date().toISOString(), count: merged.length, teams: merged })
    .catch((er) => { LAST_ERR = "teams write: " + String((er && er.message) || er).slice(0, 200); console.error("world teams", LAST_ERR); });
  log && log("TBA: " + all.length + " takım çekildi, " + (merged.length - before) + " yeni, toplam " + merged.length);
  return merged;
}
async function syncSocial(teams, budgetMs, log) {
  const st = (await readBlob(BLOB_SOCIAL, null, true)) || { cursor: 0, done: 0, social: {} };
  // Siteli takimlar once; liste sabit sirali, imlec kaldigi yerden devam eder, sona gelince basa doner.
  const order = teams.map((x) => x.n).sort((a, b) => a - b);
  const end = Date.now() + budgetMs;
  let i = st.cursor % Math.max(1, order.length), checked = 0;
  while (Date.now() < end - 3000 && checked < order.length) {
    const batch = [];
    for (let k = 0; k < 10 && checked < order.length; k++, checked++) { batch.push(order[i]); i = (i + 1) % order.length; }
    const res = await Promise.all(batch.map((n) => T.tba("/team/frc" + n + "/social_media", 86400000).then((s) => [n, T.social(s)]).catch(() => [n, null])));
    for (const [n, s] of res) { if (s && Object.keys(s).length) st.social[n] = s; else if (s) delete st.social[n]; }
  }
  st.cursor = i; st.done = Math.min(order.length, (st.done || 0) + checked); st.updatedAt = new Date().toISOString(); st.total = order.length;
  await writeBlob(BLOB_SOCIAL, st);
  log && log("Sosyal: " + checked + " takım kontrol edildi, imleç " + i + "/" + order.length);
  return { checked, cursor: i, total: order.length, withSocial: Object.keys(st.social).length };
}
async function sync(opts) {
  opts = opts || {};
  const t0 = Date.now(), budget = opts.budgetMs || 50000, logs = [];
  const log = (m) => logs.push(m);
  let cur = await readBlob(BLOB_TEAMS, null, true);
  const age = cur && cur.updatedAt ? Date.now() - Date.parse(cur.updatedAt) : Infinity;
  let teams = cur && cur.teams;
  if (opts.force || !teams || age > 20 * 3600000) teams = await syncTeams(log);
  await ensureActive(null).catch(() => {});
  const social = await syncSocial(teams, Math.max(5000, budget - (Date.now() - t0)), log);
  _reset();
  return { ok: true, teams: teams.length, social, ms: Date.now() - t0, log: logs };
}

module.exports = { countryCanon: (v) => canon(v), sponsorStats, sponsorsOf, closures, allSeasons, coordsOf, km, FACETS, ACTIVE_YEARS, statusOf, seasonLists, data, query, team, countries, status, sync, merge, fold, HAS, _reset, readBlob, writeBlob, BLOB_TEAMS, BLOB_SOCIAL, BLOB_ARCHIVE, BLOB_ACTIVE };
