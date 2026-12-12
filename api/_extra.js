// API ve MCP icin ortak ek veriler: takim fotograflari (arsiv + TBA), sezon sayfasi, haber listesi/istatistigi,
// kontrol sistemi donanimlari (WPILib) ve FRC oyun/saha arsivi.
"use strict";
const SITE = "https://bumpermedia.online";
const page = (it) => SITE + "/kaynaklar/" + it.category + "/" + it.id;

// Takimin fotograflari: arsiv kaydi + TBA (son 4 sezon); yoneticinin gizledikleri cikarilir
async function teamPhotos(n) {
  n = parseInt(n, 10);
  if (!(n > 0 && n < 100000)) throw Object.assign(new Error("Geçersiz takım numarası"), { code: 400 });
  const W = require("./_world"), KB = require("./_kb"), TK = require("./_takim");
  const d = await W.data(); const t = await W.team(d, n, { site: true });
  if (!t) throw Object.assign(new Error("Takım bulunamadı"), { code: 404 });
  const [tba, rm] = await Promise.all([TK.tbaPhotosFor(t).catch(() => []), KB.teamPhotosRemoved().catch(() => ({}))]);
  const hid = new Set(rm[n] || []), seen = new Set(), out = [];
  const abs = (u) => (/^\//.test(u) ? SITE + u : u);
  for (const u of t.photos || []) if (!hid.has(u) && !seen.has(u) && (/^\/(team-media|m)\//.test(u) || /^https:\/\//.test(u))) { seen.add(u); out.push({ url: abs(u), source: "bumper_archive" }); }
  for (const p of tba) if (!hid.has(p.url) && !seen.has(p.url)) { seen.add(p.url); out.push({ url: p.url, source: "the_blue_alliance", year: p.year, view_url: p.view || null }); }
  return { number: n, name: t.name || null, count: out.length, hidden: hid.size, photos: out, page: SITE + "/takim/" + n, attribution: { text: "Powered by The Blue Alliance", url: "https://www.thebluealliance.com" } };
}

// Bir sezonun (yilin) oyun sayfasi: Wikipedia ozeti, belgeler, saha/puanlama, gorseller
async function season(year) {
  year = parseInt(year, 10);
  if (!(year >= 1992 && year <= 2100)) throw Object.assign(new Error("Geçersiz yıl"), { code: 400 });
  const KB = require("./_kb");
  const G = require("./_seeds_games").GAMES.find((g) => g.seed.year === year);
  let it = G ? await KB.get("kickoff", G.id) : null;
  if (!it || !KB.approved(it)) { const r = await KB.search({ category: "kickoff", season: year, limit: 5, full: true }); it = r.items.find((x) => x.year === year) || r.items[0] || null; }
  if (!it) throw Object.assign(new Error(year + " sezonu bulunamadı"), { code: 404 });
  const arch = require("./_seeds_oyun.json")[year];
  return Object.assign({}, it, { page: page(it), game_archive: arch ? { page: SITE + "/oyun-arsivi#s" + year, badge: arch.badge, text: arch.text, photos: arch.photos } : null });
}

async function allOf(cat) {
  const KB = require("./_kb"), out = [];
  for (let off = 0; off < 20000; off += 200) { const r = await KB.search({ category: cat, limit: 200, offset: off, full: true }); out.push(...r.items); if (!r.hasMore) break; }
  return out;
}

// Haberler (olay kategorisi): filtre + sayfalama
const TYPES = [
  ["off-season / turnuva", /off-?season|turnuva|tournament|şampiyona|championship|regional|yarışma|competition|scrimmage/i],
  ["kickoff", /kickoff|kick-off/i],
  ["eğitim / atölye", /eğitim|atölye|workshop|bootcamp|seminer|seminar|training|ders/i],
  ["yeni takım", /yeni (bir )?takım|kuruldu|rookie|ilk sezon|new team|founded/i],
  ["konferans / zirve", /konferans|zirve|summit|conference|panel|söyleşi|buluşma/i],
  ["gönüllü / üye çağrısı", /gönüllü|volunteer|üye alım|başvuru|recruit|çağrı/i],
  ["sosyal sorumluluk", /sosyal sorumluluk|bağış|donation|charity|yardım/i],
  ["sponsor / hibe", /sponsor|hibe|grant|destek/i],
];
const typeOf = (it) => { const s = [it.title, it.summary].join(" "); const t = TYPES.find(([, re]) => re.test(s)); return t ? t[0] : "diğer"; };
function newsFilter(list, q) {
  q = q || {};
  const ex = String(q.exclude || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  const tx = String(q.q || "").toLowerCase(), team = parseInt(q.team, 10) || 0;
  return list.filter((it) => {
    const s = [it.title, it.summary, it.organizer, (it.tags || []).join(" ")].join(" ").toLowerCase();
    if (ex.some((e) => s.includes(e))) return false;
    if (tx && !s.includes(tx)) return false;
    if (team && !(it.teams || []).includes(team)) return false;
    if (q.type && typeOf(it) !== q.type) return false;
    if (q.city && !String([it.location, it.city].join(" ")).toLowerCase().includes(String(q.city).toLowerCase())) return false;
    return true;
  });
}
async function news(q) {
  q = q || {};
  const list = newsFilter(await allOf("olay"), q).sort((a, b) => String(b.date || b.addedAt || "").localeCompare(String(a.date || a.addedAt || "")));
  const limit = Math.min(200, Math.max(1, parseInt(q.limit, 10) || 30)), offset = Math.max(0, parseInt(q.offset, 10) || 0);
  return { total: list.length, offset, limit, hasMore: offset + limit < list.length, types: TYPES.map((t) => t[0]).concat("diğer"),
    items: list.slice(offset, offset + limit).map((it) => ({ id: it.id, title: it.title, summary: it.summary, title_en: (it.facts || []).find((f) => f.k === "İngilizce başlık")?.v || null, date: it.date || null, location: it.location || it.city || null, organizer: (it.facts || []).find((f) => f.k === "Düzenleyen")?.v || null, teams: it.teams || [], type: typeOf(it), photo: (it.photos || [])[0] || null, page: page(it) })) };
}
async function newsStats(q) {
  const list = newsFilter(await allOf("olay"), q || {});
  const cnt = (f) => { const m = new Map(); for (const it of list) for (const k of [].concat(f(it) || [])) if (k) m.set(k, (m.get(k) || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, n]) => ({ key: k, count: n, percent: Math.round(n / Math.max(1, list.length) * 1000) / 10 })); };
  const CITY = /(İstanbul|Ankara|İzmir|Bursa|Antalya|Kocaeli|Manisa|Bitlis|Uşak|Konya|Eskişehir|Kayseri|Gaziantep|Adana|Mersin|Samsun|Trabzon|Bilecik|Sakarya|Tekirdağ|Denizli|Muğla|Aydın|Balıkesir|Hatay|Malatya|Erzurum|Diyarbakır|Van)/;
  return {
    total: list.length,
    by_type: cnt(typeOf),
    by_city: cnt((it) => { const m = CITY.exec([it.location, it.city, it.title].join(" ")); return m ? m[1] : null; }),
    by_team: cnt((it) => (it.teams || []).map(String)),
    by_month: cnt((it) => String(it.date || "").slice(0, 7) || null),
    bilingual: list.filter((it) => (it.facts || []).some((f) => f.k === "İngilizce başlık") || (it.sections || []).some((s) => s.title === "English")).length,
    note: "Takım sayımı, haber kaydındaki takım numaralarına göredir. exclude=vex,bilim kahramanları gibi virgüllü kelimelerle haber dışarıda bırakılabilir.",
  };
}

// FRC kontrol sistemi donanimlari (WPILib)
async function hardware() {
  const KB = require("./_kb"), S = require("./_seeds_wpilib").WPILIB, out = [];
  for (const c of S) { const it = await KB.get("parca", c.id); const x = it || Object.assign({ id: c.id, category: "parca" }, c.seed); out.push({ id: x.id, title: x.title, summary: x.summary, vendor: x.vendor || null, facts: x.facts || [], photo: (x.photos || [])[0] || null, links: x.links || [], page: page({ category: "parca", id: x.id }) }); }
  return { count: out.length, source: "https://docs.wpilib.org/tr/latest/docs/controls-overviews/control-system-hardware.html", items: out };
}

// FRC oyun ve saha arsivi (Team358 goruntulerinden; 15 sezon)
function gameArchive(year) {
  const A = require("./_seeds_oyun.json");
  const one = (y) => (A[y] ? { year: Number(y), badge: A[y].badge, text: A[y].text, photos: A[y].photos, page: SITE + "/oyun-arsivi#s" + y, season_page: SITE + "/kaynaklar/kickoff/frc-" + y } : null);
  if (year) { const r = one(String(parseInt(year, 10))); if (!r) throw Object.assign(new Error("Bu yıl arşivde yok"), { code: 404, years: Object.keys(A) }); return r; }
  return { page: SITE + "/oyun-arsivi", years: Object.keys(A).map(Number), seasons: Object.keys(A).map(one) };
}

module.exports = { teamPhotos, season, news, newsStats, hardware, gameArchive, typeOf };

// Aktif / pasif takimlar: ozet, gruplu kirilim, liste ve (istenirse) kapanis yillari
// q: country, state, city (virgullu), group_by=country|state|city|rookie_year|decade, list=active|passive, limit, offset, closures=1
async function activeStats(q) {
  q = q || {};
  const W = require("./_world");
  const d = await W.data();
  const base = Object.assign({}, q); delete base.status; delete base.limit; delete base.offset; delete base.list; delete base.group_by; delete base.closures;
  const all = W.query(d, Object.assign({}, base, { limit: 1e6, maxLimit: 1e6, offset: 0, view: "simple" })).teams.map((x) => d.byNumber.get(x.number)).filter(Boolean);
  const act = all.filter((t) => t.status === "aktif").length, pas = all.filter((t) => t.status === "pasif").length;
  const pct = (a, b) => (a + b ? Math.round((1000 * a) / (a + b)) / 10 : null);
  const out = {
    rule: "aktif = " + W.ACTIVE_YEARS.join(" veya ") + " sezonunda yarışmış takım; pasif = son yarıştığı sezon bundan önce",
    active_seasons: W.ACTIVE_YEARS,
    known: d.activeKnown !== false,
    filters: { country: q.country || null, state: q.state || null, city: q.city || null, q: q.q || null },
    teams: all.length, active: act, passive: pas, unknown: all.length - act - pas, active_percent: pct(act, pas),
  };
  const gb = String(q.group_by || (q.country ? (q.state ? "city" : "state") : "country"));
  const stateOf = (t) => (t.state && !/^\d+$/.test(String(t.state).trim()) ? t.state : t.city) || "?";
  const keyF = { country: (t) => t.country || "?", state: stateOf, city: (t) => t.city || "?", rookie_year: (t) => t.rookieYear || "?", decade: (t) => (t.rookieYear ? Math.floor(t.rookieYear / 10) * 10 + "s" : "?") }[gb];
  if (keyF) {
    const m = new Map();
    for (const t of all) {
      const label = String(keyF(t)).trim(), k = W.fold(label);
      const e = m.get(k) || { key: label, teams: 0, active: 0, passive: 0, _l: {} };
      e._l[label] = (e._l[label] || 0) + 1; e.teams++;
      if (t.status === "aktif") e.active++; else if (t.status === "pasif") e.passive++;
      m.set(k, e);
    }
    for (const e of m.values()) { e.key = Object.entries(e._l).sort((a, b) => b[1] - a[1] || (/[^\x00-\x7f]/.test(b[0]) ? 1 : -1))[0][0]; delete e._l; }
    const top = Math.min(500, parseInt(q.top, 10) || 100);
    out.group_by = gb;
    out.groups = [...m.values()].map((e) => Object.assign(e, { active_percent: pct(e.active, e.passive) })).sort((a, b) => (gb === "rookie_year" || gb === "decade" ? String(a.key).localeCompare(String(b.key)) : b.teams - a.teams)).slice(0, top);
  }
  const lw = String(q.list || "").toLowerCase();
  if (/^(active|aktif|passive|pasif|all|tumu|tümü)$/.test(lw)) {
    const want = /^(active|aktif)$/.test(lw) ? "aktif" : /^(passive|pasif)$/.test(lw) ? "pasif" : null;
    const rows = all.filter((t) => !want || t.status === want).sort((a, b) => a.number - b.number);
    const limit = Math.min(1000, Math.max(1, parseInt(q.limit, 10) || 100)), offset = Math.max(0, parseInt(q.offset, 10) || 0);
    out.list = { status: want || "tümü", total: rows.length, offset, limit, hasMore: offset + limit < rows.length, nextOffset: offset + limit < rows.length ? offset + limit : null,
      teams: rows.slice(offset, offset + limit).map((t) => ({ number: t.number, name: t.name, city: t.city || null, state: t.state || null, country: t.country || null, rookie_year: t.rookieYear || null, status: t.status || null, active_years: t.activeYears || [], page: "https://bumpermedia.online/takim/" + t.number })) };
  }
  if (q.closures === "1" || q.closures === true || q.closures === "true") {
    try { const c = await Promise.race([W.closures(d, { country: q.country, list: "0" }), new Promise((_, r) => setTimeout(() => r(new Error("zaman aşımı")), 12000))]); out.closures = { by_last_season: c.byLastSeason, seasons_played: c.seasonsPlayed, closed: c.closed, note: c.note }; }
    catch (e) { out.closures = { error: "Kapanış yılları şu an hesaplanamadı: " + e.message }; }
  }
  out.attribution = { text: "Powered by The Blue Alliance", url: "https://www.thebluealliance.com" };
  return out;
}
module.exports.activeStats = activeStats;
