// Dunya FRC takimlari (herkese acik, anahtarsiz; IP basina dakikada 120 istek). Bumper OSINT "Dunya" sekmesi bunu kullanir.
// Daha yuksek sinir ve TBA'nin tum uclari icin: /api/v1/world/... ve /api/v1/tba/... (API anahtari ile).
//
//   GET /api/world                       durum: takim sayilari, son senkron zamanlari
//   GET /api/world/teams?q=&country=&state=&city=&rookie=&since=&until=&from=&to=&has=website,instagram&sort=number|name|rookie|country|distance&order=desc&fields=a,b&view=simple|full&limit=&offset=
//        &numbers=254,1678 (toplu) &country=Turkey,Azerbaijan (coklu; Turkey=Türkiye gibi esanlamlilar) &near=enlem,boylam|near_team=254&radius_km=100
//        &facets=country,status,city (gruplu sayim) &format=csv; cevapta hasMore/nextOffset
//   GET /api/world/team/{n}              takimin tum bilgileri (+TBA canli: sosyal, yillar, oduller)
//   GET /api/world/team/{n}/site         takimin sitesinden toplanan metin ve linkler (OSINT)
//   GET /api/world/team/{n}/logo         takim logosu (arsiv logosu, TBA FIRST avatari ya da site ikonu; yoksa 404)
//   GET /api/world/team/{n}/wayback      sitenin Wayback Machine kayitlari (ayda bir)
//   GET /api/world/team/{n}/wayback?ts=YYYYMMDDhhmmss  o kayittan anlik cekilen veri
//   GET /api/world/team/{n}/live         sitenin su anki halinden anlik cekilen veri
//   GET /api/world/team/{n}/wiki         yapay zekanin duzelttigi/ayikladigi takim metinleri (ilk acilista uretilir, kaydedilir)
//   GET /api/world/countries             ulkeler ve takim sayilari
//   GET /api/world/stats?group_by=country|state|city|rookie_year|decade|source|level|score&top=30&level=complete|partial|weak&(teams filtreleri)
//                                        gruplu sayim, alan dolulugu ve tamamlanma (filtreler /teams ile ayni)
//   GET /api/world/team/{n}/geo          takimin konumu (okul koordinati ya da OpenStreetMap ile sehir/okul) + harita/yol tarifi linkleri
//   GET /api/world/team/{n}/detail?include=coverage,site,wiki,wayback,tba,school   tek istekte secmeli ayrinti
//   GET /api/world/team/{n}/school              okul + gostergeler (ABD: mezuniyet, TR: LGS taban)
//   GET /api/world/team/{n}/data                takima baglanan Wiki Hub verileri (takim numarasi ya da sehir/eyalet eslesmesi)
//   GET /api/world/schools?country=&state=      okul ozeti ; teams?include=school&has_school_data=1&sort=grad_rate|lgs_max
//   GET /api/world/team/{n}/events          takimin yarisma gecmisi (yil, etkinlik, oduller; TBA)
//   GET /api/world/kb/event/{event_key}     etkinlik: bilgi, logo/foto, katilan takimlar (logolariyla)
//   GET /api/world/kb | /kb/search?q=&category=&season=&vendor=&tag=&team= | /kb/{kategori} | /kb/{kategori}/{id}   FRC Kaynaklari
//   GET /api/world/kb/season/{yil}          sezon (oyun) sayfasi: Wikipedia ozeti, belgeler, saha/puanlama, gorseller
//   GET /api/world/kb/news?q=&team=&city=&type=&exclude=vex,..&limit=&offset=   haberler (olay)
//   GET /api/world/kb/news-stats?exclude=   haber istatistigi (tur, sehir, takim, ay)
//   GET /api/world/kb/hardware              FRC kontrol sistemi donanimlari (WPILib)
//   GET /api/world/kb/game-archive[/{yil}]  FRC oyun ve saha arsivi (gorseller + puanlama notlari)
//   GET /api/world/team/{n}/photos          takim fotograflari (arsiv + TBA; yoneticinin gizledikleri haric)
//   POST /api/world/kb/suggest              wiki gibi duzenleme onerisi (yonetici onaylar)
"use strict";
const W = require("./_world");
const WB = require("./_wayback");
const WK = require("./_wiki");
const Q = require("./_query");
const GEO = require("./_geo");

const hits = new Map();
function limited(k, max) {
  const now = Date.now();
  if (hits.size > 10000) for (const [x, v] of hits) if (now - v.t > 60000) hits.delete(x);
  const h = hits.get(k);
  if (!h || now - h.t > 60000) { hits.set(k, { t: now, c: 1 }); return false; }
  return ++h.c > max;
}
function send(res, code, body, cache) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", cache || "public, max-age=120, s-maxage=600, stale-while-revalidate=3600");
  res.status(code).send(JSON.stringify(body));
}
// Basit CSV (Excel/Sheets icin): ic ice alanlar JSON metni olur
function toCsv(rows) {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cell = (v) => { if (v == null) return ""; const s = typeof v === "object" ? JSON.stringify(v) : String(v); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? '"' + (/^[=+\-@]/.test(s) ? "'" : "") + s.replace(/"/g, '""') + '"' : s; };
  return "\ufeff" + [cols.join(",")].concat(rows.map((r) => cols.map((c) => cell(r[c])).join(","))).join("\r\n");
}
const ATTR = { text: "Powered by The Blue Alliance", url: "https://www.thebluealliance.com" };

async function route(parts, q, opts) {
  const d = await W.data({ fresh: q.fresh === "1" });
  const [a, b, c] = parts;
  if (!a || a === "status") return [200, Object.assign({ name: "Bumper OSINT Dünya", attribution: ATTR }, W.status(d))];
  if (a === "teams" && !b) {
    const SC = require("./_school");
    if (SC.wantsSchool(q)) { const r = await SC.filterTeams(d, q, opts.maxLimit); return [200, Object.assign(r, { attribution: ATTR })]; }
    const r = W.query(d, Object.assign({}, q, { maxLimit: opts.maxLimit }));
    if (q.format === "csv") return [200, { __csv: toCsv(r.teams) }];
    return [200, Object.assign(r, { attribution: ATTR })];
  }
  if (a === "countries" && !b) return [200, W.countries(d)];
  // Okul ozeti: /api/world/schools?country=USA&state=MI ; /api/world/schools/status
  // Analiz sayfasi: etkinlik listesi ve bir regional'in takim basina verisi (?formula= guvenli formul)
  if (a === "analysis") {
    const H = require("./_hub");
    try {
      if (b === "events" && !c) return [200, await H.eventList(q), "public, max-age=600, s-maxage=3600"];
      if (b === "event" && c) return [200, await H.eventData(c, { formula: q.formula }), q.formula ? "public, max-age=60" : "public, max-age=120, s-maxage=300"];
      if (b === "team" && /^\d{1,5}$/.test(c || "")) return [200, await require("./_analysis").teamCard(c, { year: q.year }), "public, max-age=300, s-maxage=1800"];
    } catch (e) { return [e.code || 500, { error: String(e.message || e).slice(0, 300) }]; }
    return [404, { error: "Bilinmeyen yol: /api/world/analysis/events | /api/world/analysis/event/{key} | /api/world/analysis/team/{n}?year=" }];
  }
  if (a === "schools" && !b) return [200, await require("./_school").summary(q), "public, max-age=600, s-maxage=3600"];
  if (a === "schools" && b === "status") return [200, await require("./_school").status(), "public, max-age=120"];
  // Harita: konumu bilinen tum takimlar [no, enlem, boylam, "s"=okul|"c"=sehir, ad, sehir, ulke, durum]
  if (a === "map" && !b) {
    let G = {}; try { G = require("./_data/world-geo.json").teams || {}; } catch (e) {}
    const rows = [];
    for (const t of d.teams) {
      const L = t.location && t.location.lat ? [t.location.lat, t.location.lng ?? t.location.lon, "s"] : G[t.number] ? [G[t.number][0], G[t.number][1], "c"] : null;
      if (L) rows.push([t.number, L[0], L[1], L[2], t.name || "", t.city || "", t.country || "", t.status === "aktif" ? 1 : t.status === "pasif" ? 0 : null]);
    }
    return [200, { count: rows.length, total: d.teams.length, fields: ["number", "lat", "lon", "precision", "name", "city", "country", "active"], teams: rows, attribution: ATTR, geoSource: "Okul konumu: Bumper OSINT · Şehir merkezi: GeoNames (CC-BY 4.0)" }, "public, max-age=600, s-maxage=3600"];
  }
  if (a === "sponsors" && !b) return [200, Object.assign(W.sponsorStats(d, q), { attribution: ATTR }), "public, max-age=600, s-maxage=3600"];
  if ((a === "active" || a === "aktif" || a === "pasif" || a === "passive" || a === "status-stats") && !b) {
    const qq = Object.assign({}, q); if ((a === "pasif" || a === "passive") && !qq.list) qq.list = "pasif"; if (a === "aktif" && !qq.list) qq.list = "aktif";
    return [200, await require("./_extra").activeStats(qq), "public, max-age=600, s-maxage=3600"];
  }
  if (a === "closures" && !b) return [200, Object.assign(await W.closures(d, q), { attribution: ATTR }), "public, max-age=600, s-maxage=3600"];
  if (a === "stats" && !b) return [200, Object.assign(Q.stats(d, q), { attribution: ATTR })];
  // Aktif/pasif: /active?country=&state=&city=&group_by=&list=active|passive&limit=&offset=&closures=1 (/aktif, /pasif kisayollari)
  // FRC Kaynaklari: /kb (sayilar), /kb/search?q=&category=&season=, /kb/<kategori>?..., /kb/<kategori>/<id>
  if (a === "kb") {
    const KB = require("./_kb");
    if (!b) return [200, await KB.stats(), "public, max-age=120, s-maxage=300"];
    if (b === "storage" && !c) { const st = await KB.storageInfo(); return [200, { usedMB: st.usedMB, usedGB: st.usedGB, freeGB: st.freeGB, limitGB: st.limitGB, percent: st.percent, files: st.files, byFolder: st.byFolder, at: st.at }, "public, max-age=300, s-maxage=600"]; }
    const X = require("./_extra"), xr = async (f, cc) => { try { return [200, await f(), cc || "public, max-age=120, s-maxage=600"]; } catch (e) { return [e.code || 500, { error: String(e.message || e).slice(0, 200) }]; } };
    if (b === "season" && /^\d{4}$/.test(c || "")) return xr(() => X.season(c));
    if (b === "news" && !c) return xr(() => X.news(q));
    if (b === "news-stats" && !c) return xr(() => X.newsStats(q));
    if (b === "hardware" && !c) return xr(() => X.hardware(), "public, max-age=600, s-maxage=3600");
    if (b === "game-archive") return xr(() => X.gameArchive(c), "public, max-age=3600, s-maxage=86400");
    if (b === "search") return [200, await KB.search(q), "public, max-age=120, s-maxage=300"];
    if (b === "docs") return [200, await KB.docs(q), "public, max-age=300, s-maxage=900"];
    if (b === "event" && /^\d{4}[a-z0-9]{1,16}$/.test(c || "")) {
      const id = "tba-" + c; let ev = (await KB.get("yarisma", id)) || (await KB.get("offseason", id));
      if (!ev) ev = await KB.eventItemFromTba(c).catch(() => null);
      if (!ev) return [404, { error: "Etkinlik bulunamadı", event_key: c }];
      const teams = await KB.eventTeams(c);
      return [200, { event: Object.assign({}, ev, { page: "https://bumpermedia.online/kaynaklar/" + ev.category + "/" + id }), teams: (teams || []).map((t) => ({ team_number: t.n, nickname: t.name, location: t.loc, logo: "https://bumpermedia.online/api/world/team/" + t.n + "/logo", page: "https://bumpermedia.online/takim/" + t.n })), team_count: teams ? teams.length : null, attribution: ATTR }, "public, max-age=300, s-maxage=1800"];
    }
    if (KB.CATS[b] && !c) return [200, await KB.search(Object.assign({}, q, { category: b })), "public, max-age=120, s-maxage=300"];
    if (KB.CATS[b] && c) { const it = await KB.get(b, c); return it && KB.approved(it) ? [200, it, "public, max-age=120, s-maxage=600"] : [404, { error: "Kayıt bulunamadı" }]; }
    return [404, { error: "Bilinmeyen kategori", categories: Object.keys(KB.CATS) }];
  }
  if (a === "team" && /^\d{1,5}$/.test(b || "")) {
    const n = Number(b);
    if (c === "photos") { try { return [200, await require("./_extra").teamPhotos(n), "public, max-age=300, s-maxage=900"]; } catch (e) { return [e.code || 500, { error: String(e.message || e).slice(0, 200) }]; } }
    if (c === "events") {
      const h = await require("./_kb").teamHistory(n);
      if (!h) return [502, { error: "Yarışma geçmişi alınamadı (TBA)", number: n }];
      return [200, { number: n, seasons: [...new Set(h.map((e) => e.year))].length, events: h.map((e) => ({ year: e.year, event_key: e.key, name: e.name, start_date: e.date || null, type: e.cat === "offseason" ? "offseason" : "official", location: e.place || null, awards: e.awards, page: "https://bumpermedia.online/kaynaklar/" + e.cat + "/tba-" + e.key })), attribution: ATTR }, "public, max-age=300, s-maxage=3600"];
    }
    if (!c || c === "site") {
      const t = await W.team(d, n, { site: c === "site" || q.site === "1" });
      if (!t) return [404, { error: "Takım bulunamadı", number: n }];
      if (c === "site") return [200, { number: n, siteContent: t.siteContent || null, website: t.website || null }];
      return [200, Object.assign(t, { attribution: ATTR })];
    }
    if (c === "geo") {
      const t = d.byNumber.get(n);
      if (!t) return [404, { error: "Takım bulunamadı", number: n }];
      const g = await GEO.locate(t);
      return [200, Object.assign({ number: n, name: t.name, found: !!g }, g || {}, { links: GEO.links(g, t) }), g ? "public, max-age=86400, s-maxage=604800" : "public, max-age=600"];
    }
    if (c === "data") { const x = await require("./_hub").teamDataByNumber(n).catch((e) => ({ error: e.message, code: e.code })); return x.error ? [x.code || 500, { error: x.error }] : [200, x, "public, max-age=300"]; }
    if (c === "school") { const s = await require("./_school").getSchool(n); return s ? [200, Object.assign({ number: n, scope_note: "Göstergeler yalnızca aynı scope içinde karşılaştırılabilir (ABD: eyalet, Türkiye: ülke)." }, s), "public, max-age=600, s-maxage=3600"] : [404, { error: "Takım bulunamadı", number: n }]; }
    if (c === "detail") {
      const x = await Q.detail(d, n, q.include);
      return x ? [200, Object.assign(x, { attribution: ATTR })] : [404, { error: "Takım bulunamadı", number: n }];
    }
    if (c === "wiki") {
      const t = await W.team(d, n, { site: true });
      if (!t) return [404, { error: "Takım bulunamadı", number: n }];
      let w;
      try { w = await WK.wikiFor(t, { generate: opts.canGenerate !== false }); } catch (e) { w = Object.assign({ number: n, ai: false, error: e.message }, await WK.wikiFor(t, { generate: false }).catch(() => ({}))); }
      return [200, w, w.ai && !w.stale ? "public, max-age=300, s-maxage=3600" : "no-store"];
    }
    if (c === "wayback" || c === "live") {
      const t = d.byNumber.get(n);
      if (!t) return [404, { error: "Takım bulunamadı", number: n }];
      if (c === "live") return [200, Object.assign({ number: n, website: t.website || null }, await WB.live(t.website, n)), "no-store"];
      if (q.ts) { const x = await WB.snapshot(t.website, String(q.ts), n); return [x.ok ? 200 : 502, Object.assign({ number: n, website: t.website || null }, x), x.ok ? "public, max-age=86400, s-maxage=2592000" : "no-store"]; }
      return [200, Object.assign({ number: n, website: t.website || null }, await WB.snapshots(t.website)), "public, max-age=3600, s-maxage=43200"];
    }
  }
  return [404, { error: "Bilinmeyen uç nokta" }];
}

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") { res.setHeader("Access-Control-Allow-Origin", "*"); res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS"); return res.status(204).end(); }
  // Wiki: herkes degisiklik onerebilir; yonetici onaylayinca yayina girer
  if (req.method === "POST" && String((req.query || {}).p || "") === "kb/suggest") {
    const ip = String((req.headers || {})["x-forwarded-for"] || "").split(",")[0].trim() || "x";
    let body = req.body; if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = null; } }
    if (!body || typeof body !== "object" || JSON.stringify(body).length > 120000) return send(res, 400, { error: "Geçersiz istek" }, "no-store");
    try { return send(res, 200, await require("./_kb").suggest(body, ip), "no-store"); }
    catch (e) { return send(res, e.code || 500, { error: String(e.message || e).slice(0, 200) }, "no-store"); }
  }
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "Sadece GET (öneri: POST /api/world/kb/suggest)" }, "no-store");
  // Arama motoru sayfalari (Hobby 12 fonksiyon siniri: bu fonksiyon icinde)
  const pg = String((req.query || {}).p || "");
  if (pg === "sitemap") return require("./_seo").sitemap(req, res);
  if (pg === "takimlar") return require("./_seo").index(req, res);
  // Haberler (Google News): /haberler, /haberler/rss.xml, /news-sitemap.xml
  if (pg === "haberler" || pg === "haberler-rss" || pg === "news-sitemap") {
    try { const K = require("./_kb"); return await (pg === "haberler" ? K.newsPage(req, res) : pg === "haberler-rss" ? K.newsRss(req, res) : K.newsSitemap(req, res)); }
    catch (e) { res.setHeader("Cache-Control", "no-store"); return res.status(500).send("Haberler oluşturulamadı"); }
  }
  // FRC Kaynaklari wiki sayfalari: /kaynaklar, /kaynaklar/<kategori>, /kaynaklar/<kategori>/<id>
  if (pg === "kb-page" || pg.startsWith("kb-page/")) {
    try { return await require("./_kb").page(req, res, pg.split("/").slice(1, 3)); }
    catch (e) { res.setHeader("Cache-Control", "no-store"); return res.status(500).send("Sayfa oluşturulamadı"); }
  }
  // R2'deki takim medyasi: /m/team-media/<no>/<ad>.<uzanti> (CDN'de uzun onbellek; fonksiyon nadiren calisir)
  if (pg.startsWith("media/")) {
    const k = pg.slice(6);
    if (!/^team-media\/\d{1,5}\/[A-Za-z0-9_-]{1,40}\.(webp|png|jpg)$/.test(k) && !/^kb-media\/[a-z]{3,12}\/[a-z0-9-]{1,60}\/[a-z0-9-]{1,30}\.(webp|png|jpg)$/.test(k)) return res.status(404).end();
    try {
      const o = await require("./_store").getRaw(k);
      if (!o) { res.setHeader("Cache-Control", "public, max-age=300, s-maxage=3600"); return res.status(404).end(); }
      res.setHeader("Content-Type", /^image\/(webp|png|jpeg)$/.test(o.type) ? o.type : "application/octet-stream");
      res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=2592000, stale-while-revalidate=604800");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.status(200).send(o.body);
    } catch (e) { return res.status(502).end(); }
  }
  const ip = String((req.headers || {})["x-forwarded-for"] || "").split(",")[0].trim() || "x";
  const isLogo = /^team\/\d+\/logo/.test(String((req.query || {}).p || ""));
  if (isLogo ? limited(ip + "|logo", 1500) : limited(ip, 120)) { res.setHeader("Retry-After", "60"); return send(res, 429, { error: "Çok fazla istek; daha fazlası için /api/v1 anahtarı kullan" }, "no-store"); }
  const q = req.query || {};
  // /takim/{n} ayri wiki sayfasi (Hobby planda 12 fonksiyon siniri yuzunden bu fonksiyon icinde)
  if (/^takim-page\/\d{1,5}$/.test(String(q.p || ""))) { q.n = String(q.p).split("/")[1]; return require("./_takim")(req, res); }
  const parts = require("./_resilient").normPath(q.p).split("/").filter(Boolean).slice(0, 3);
  try {
    if (parts[0] === "team" && /^\d{1,5}$/.test(parts[1] || "") && parts[2] === "logo") {
      const d = await W.data();
      const u = await WB.logoFor(d.byNumber.get(Number(parts[1])));
      res.setHeader("Access-Control-Allow-Origin", "*");
      if (!u) { res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=86400"); return res.status(404).end(); }
      res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=604800, stale-while-revalidate=2592000");
      return res.redirect(302, u);
    }
    const gen = parts[2] === "wiki" ? !limited(ip + "|wiki", 20) : true;
    const [code, body, cache] = await route(parts, q, { maxLimit: 500, canGenerate: gen });
    if (body && body.__csv != null) {
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="frc-teams.csv"');
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Cache-Control", "public, max-age=120, s-maxage=600");
      return res.status(200).send(body.__csv);
    }
    if (code === 404 && body && body.error === "Bilinmeyen uç nokta") {
      // "yok" demek yerine yoldaki kelimelerle tum verilerde ara
      return send(res, 200, Object.assign({ _note: "Bu uç nokta yok; yoldaki kelimelerle tüm verilerde arama yapıldı.", docs: "https://bumpermedia.online/hakkimizda#veri" }, await require("./_mcp_tools").askFrc(parts.join(" ") + " " + String(q.q || ""), 10)), "no-store");
    }
    return send(res, code, body, cache || (code === 200 && q.fresh !== "1" ? undefined : "no-store"));
  } catch (e) {
    try { return send(res, 200, Object.assign({ _note: "Bu istek şu an tam yanıt veremedi; ilgili veriler genel aramadan getirildi.", degraded: true }, await require("./_mcp_tools").askFrc(parts.join(" "), 10)), "no-store"); }
    catch (e2) { return send(res, 503, { error: "Kaynaklar şu an ulaşılamaz; biraz sonra tekrar dene." }, "no-store"); }
  }
};
module.exports.route = route;
module.exports.toCsv = toCsv;
