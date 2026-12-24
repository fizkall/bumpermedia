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
//   GET /api/v1/provinces                       iller ve takim sayilari (?country=USA|Canada: eyaletler/province'ler)
//   GET /api/v1/province/{il}/teams             bir ildeki takimlar (plaka kodu, orn. 34; ya da CA, California, ON, Ontario)
//   GET /api/v1/awards?year=2026&q=             tum odul kayitlari
//   GET /api/v1/rookies/{yil}                   o yil kurulan takimlar
//   GET /api/v1/teams?fields=a,b&has=website,instagram,email&sort=number|name|rookie&order=desc&limit<=1000
//   GET /api/v1/teams/full                      Turkiye takimlarinin tum kayitlari (tek istekte)
//
// Dunya (TBA'daki tum FRC takimlari + OSINT verisi):
//   GET /api/v1/world/status | /world/countries
//   GET /api/v1/world/teams?q=&country=&state=&city=&rookie=&since=&from=&to=&has=&sort=&order=&fields=&view=simple|full&limit<=1000&offset=
//   GET /api/v1/world/team/{n}                  tum bilgiler (+TBA canli: sosyal, yillar, oduller)
//   GET /api/v1/world/team/{n}/school           okul + gostergeler (ABD mezuniyet, TR LGS); /world/schools?country=&state= ozet
//   GET /api/v1/world/team/{n}/events           yarisma gecmisi: yil, etkinlik, oduller (TBA "Competition List" gibi)
//   GET /api/v1/world/kb | /world/kb/search?q=&category=&season= | /world/kb/{kategori}/{id}   FRC Kaynaklari (kurallar, parcalar, etkinlikler...)
//   GET /api/v1/world/kb/event/{event_key}      etkinlik + katilan takimlar (logolariyla) + etkinlik logosu/fotografi
//   GET /api/v1/world/team/{n}/site             sitesinden toplanan metin ve linkler
//   GET /api/v1/world/team/{n}/detail?include=coverage,site,wiki,wayback,tba   tek istekte secmeli ayrinti
//   GET /api/v1/world/stats?group_by=...&top=&level=complete|partial|weak  gruplu sayim + alan dolulugu (teams filtreleriyle)
//   GET /api/v1/world/export?view=simple|full&country=&format=csv   filtreye uyan tum takimlar, sayfalamasiz (CSV de olur)
//   teams/export/stats filtreleri: numbers=, country=A,B, until=, near=enlem,boylam | near_team=N, radius_km=, facets=country,status
//
// Ham kaynaklar (salt okunur, onbellekli):
//   GET /api/v1/tba/{TBA v3 yolu}               orn. /api/v1/tba/event/2026tuis/matches
//   GET /api/v1/statbotics/{Statbotics v3 yolu} orn. /api/v1/statbotics/team_year/254/2026
//
// Wiki Hub (anahtarsiz okuma; yazma yalnizca yonetici anahtariyla) - ayrinti: api/_hub.js, SETUP.md
//   GET  /api/v1/wiki/fetch/{slug}              wiki sayfasi (Markdown dahil) + bagli komutlarin canli sonucu
//   GET  /api/v1/commands | /commands/{ad}?...  kayitli komutlar | komutu calistir (MCP: bumper_exec_{ad})
//   POST /api/v1/ingest                         ham veri -> wiki sayfasi (+ tablo veride otomatik komut)
//   POST /api/v1/commands/register | unregister komut ekle / sil
//   POST /api/v1/score/{slug} {score|formula, dry_run} puan formulu ekle/degistir/kaldir (istenen an)
//   GET  /api/v1/score/{slug}?formula=...       puan onizleme (kaydetmez) ; ?format=md ile sayfa .md dosyasi
"use strict";

const O = require("./_osint");
const WR = require("./world");
const TBA = require("./_tba");
const SB = require("./_statbotics");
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
  if (O.isUrl(src) && /^https:/i.test(src)) { res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800"); return res.redirect(302, src); }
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
  // Dunya arsivi + The Blue Alliance fotograflari (yoneticinin gizledikleri haric)
  try { const X = await require("./_extra").teamPhotos(n); for (const p of X.photos) out.push({ type: p.source === "the_blue_alliance" ? "tba" : "archive", caption: p.source === "the_blue_alliance" ? "The Blue Alliance" + (p.year ? " " + p.year : "") : "Bumper arşivi", date: null, url: p.url, view_url: p.view_url || null }); } catch (e) {}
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
const TRHAS = {
  website: (t) => !!t.website, email: (t) => !!(t.email && t.email.length), logo: (t) => !!t.hasLogo,
  instagram: (t) => !!(t.social && t.social.instagram), social: (t) => !!(t.social && Object.keys(t.social).length),
  awards: (t) => !!(t.awards && t.awards.length), sponsors: (t) => !!(t.sponsors && t.sponsors.length), location: (t) => !!t.location,
};
const pick = (o, fields) => { const r = {}; for (const f of fields) if (f in o) r[f] = o[f]; return r; };
function paginate(req, list, max) {
  const q = req.query || {};
  const limit = Math.min(max || 500, Math.max(1, parseInt(q.limit, 10) || 100));
  const offset = Math.max(0, parseInt(q.offset, 10) || 0);
  return { total: list.length, offset, limit, items: list.slice(offset, offset + limit) };
}

function csv(res, text) {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="frc-teams.csv"');
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).send(text);
}
module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "X-BM-Auth-Key, Authorization, Content-Type");
    res.setHeader("Access-Control-Max-Age", "86400");
    return res.status(204).end();
  }
  // Okul verisi yonetici uclari (yalnizca yonetici hesabinin bm_ anahtari):
  //   POST /api/v1/team/{n}/school {schoolId|null}  ;  GET /api/v1/schools/review?country=USA&state=MI
  {
    const pp = String((req.query || {}).p || "").split("/").filter(Boolean);
    const isSet = req.method === "POST" && pp[0] === "team" && /^\d{1,5}$/.test(pp[1] || "") && pp[2] === "school" && !pp[3];
    const isRev = req.method === "GET" && pp[0] === "schools" && pp[1] === "review" && !pp[2];
    if (isSet || isRev) {
      const h = req.headers || {}, m = /(bm_[A-Za-z0-9_-]{43})/.exec(String(h["x-bm-auth-key"] || h.authorization || ""));
      const v = m ? await require("./_apikeys").verifyKey(m[1]).catch(() => null) : null;
      if (!v || v.uid !== require("./_admin").SUPER_ADMIN) return err(res, 403, "Yalnızca yönetici anahtarı");
      const SC = require("./_school");
      try {
        if (isRev) return send(res, 200, await SC.review(req.query || {}), "no-store");
        let body = req.body; if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = {}; } }
        return send(res, 200, await SC.setOverride(pp[1], body && body.schoolId, "apikey:" + v.id), "no-store");
      } catch (e) { return err(res, e.code || 500, String(e.message || e).slice(0, 200)); }
    }
  }
  // Wiki Hub yazma uclari (yalnizca yonetici hesabinin bm_ anahtari):
  //   POST /api/v1/ingest  ;  POST /api/v1/commands/register  ;  POST /api/v1/commands/unregister {name}
  {
    const pp = String((req.query || {}).p || "").split("/").filter(Boolean);
    const isIngest = pp[0] === "ingest" && !pp[1], isReg = pp[0] === "commands" && (pp[1] === "register" || pp[1] === "unregister") && !pp[2];
    const isScore = pp[0] === "score" && !pp[2] && req.method !== "GET" && req.method !== "HEAD";
    if (isIngest || isReg || isScore) {
      if (req.method !== "POST") return err(res, 405, "Sadece POST");
      const h = req.headers || {}, m = /(bm_[A-Za-z0-9_-]{43})/.exec(String(h["x-bm-auth-key"] || h.authorization || ""));
      const v = m ? await require("./_apikeys").verifyKey(m[1]).catch(() => null) : null;
      if (!v || v.uid !== require("./_admin").SUPER_ADMIN) return err(res, 403, "Yalnızca yönetici anahtarı");
      // Govde JSON ya da dogrudan Markdown dosyasi olabilir (Content-Type: text/markdown, --data-binary @veri.md)
      let body = req.body;
      if (body === undefined || body === null) body = await new Promise((ok) => { let b = ""; try { req.setEncoding("utf8"); req.on("data", (c) => { if (b.length < 6e6) b += c; }); req.on("end", () => ok(b)); req.on("error", () => ok("")); } catch (e) { ok(""); } });
      if (Buffer.isBuffer(body)) body = body.toString("utf8");
      const ct = String((req.headers || {})["content-type"] || "");
      if (typeof body === "string") {
        if (/json/i.test(ct) || /^\s*\{/.test(body)) { try { body = JSON.parse(body); } catch (e) { return err(res, 400, "Geçersiz JSON"); } }
        else if (isIngest) { const rq = req.query || {}; body = { content: body }; for (const k of ["title", "slug", "summary", "source", "attach", "year"]) if (rq[k]) body[k] = rq[k]; if (rq.attach === "false") body.attach = false; }
        else return err(res, 400, "Geçersiz JSON");
      }
      const HUB = require("./_hub");
      try {
        if (isIngest) return send(res, 200, await HUB.ingest(body, "apikey:" + v.id), "no-store");
        if (isScore) { const b = body || {}; return send(res, 200, await HUB.setScore(pp[1] || b.slug, b.score !== undefined ? b.score : b.formula ? { formula: b.formula, label: b.label, scale: b.scale, unit: b.unit, higher_is: b.higher_is, decimals: b.decimals, description: b.description, name: b.name } : b.remove ? null : undefined, "apikey:" + v.id, { dry: !!(b.dry_run || b.dry) }), "no-store"); }
        if (pp[1] === "unregister") return send(res, 200, await HUB.unregisterCommand(String((body && body.name) || "")), "no-store");
        return send(res, 200, await HUB.registerCommand(body, "apikey:" + v.id), "no-store");
      } catch (e) { return err(res, e.code || 500, String(e.message || e).slice(0, 300)); }
    }
  }
  if (req.method !== "GET" && req.method !== "HEAD") return err(res, 405, "Sadece GET");

  const q = req.query || {};
  const rawP = String(q.p || "");
  const all = (/^(tba|statbotics)\//i.test(rawP) ? rawP : require("./_resilient").normPath(rawP)).split("/").filter(Boolean);
  const parts = all.slice(0, 4);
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
    // ----- Wiki Hub okuma (anahtarsiz; MCP araclariyla ayni veri) -----
    //   GET /api/v1/wiki/fetch/{slug}   sayfa + bagli komutlarin canli sonucu (slug: id ya da kategori/id)
    //   GET /api/v1/commands            kayitli komutlar (+ MCP arac tanimlari)
    //   GET /api/v1/commands/{ad}?...   komutu calistir
    if ((parts[0] === "wiki" && parts[1] === "fetch" && parts[2]) || parts[0] === "commands" || (parts[0] === "score" && parts[1] && !parts[2])) {
      if (limited("hub:" + ip, 120)) return err(res, 429, "Çok fazla istek");
      const HUB = require("./_hub");
      try {
        if (parts[0] === "wiki") {
          // ?format=md ya da .md uzantisi: sayfanin (ve veri kumesinin) Markdown dosyasi
          let slug = all.slice(2, 4).join("/"); const md = /\.md$/i.test(slug) || /^(md|markdown)$/i.test(String(q.format || ""));
          slug = slug.replace(/\.md$/i, "");
          const w = await HUB.fetchWiki(slug, { limit: q.limit, live: md ? false : undefined });
          if (!md) return send(res, 200, w, "public, max-age=60");
          res.setHeader("Content-Type", "text/markdown; charset=utf-8"); res.setHeader("Access-Control-Allow-Origin", "*"); res.setHeader("Cache-Control", "public, max-age=60");
          res.setHeader("Content-Disposition", 'inline; filename="' + slug.split("/").pop() + '.md"');
          return res.status(200).send(w.page.markdown);
        }
        // Puan onizleme (kaydetmez): GET /api/v1/score/{slug}?formula=...&scale=minmax|percentile|raw&higher_is=better|worse
        if (parts[0] === "score") return send(res, 200, await HUB.setScore(parts[1], q.formula ? { formula: String(q.formula), label: q.label, scale: q.scale, unit: q.unit, higher_is: q.higher_is, decimals: q.decimals } : undefined, "preview", { dry: true }), "no-store");
        if (!parts[1]) return send(res, 200, await HUB.listCommands(), "public, max-age=30");
        if (parts[2]) return err(res, 404, "Bilinmeyen yol");
        return send(res, 200, await HUB.execCommand(parts[1], q), "public, max-age=30");
      } catch (e) { return err(res, e.code || 500, String(e.message || e).slice(0, 300)); }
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
          "/api/v1/provinces", "/api/v1/province/{il}/teams", "/api/v1/awards?year=&q=", "/api/v1/rookies/{yil}", "/api/v1/teams/full",
          "/api/v1/world/status", "/api/v1/world/countries", "/api/v1/world/teams?q=&country=&state=&city=&rookie=&has=&sort=&fields=&view=&limit=&offset=",
          "/api/v1/world/team/{numara}", "/api/v1/world/team/{numara}/site", "/api/v1/world/team/{numara}/detail?include=coverage,site,wiki,wayback,tba", "/api/v1/world/team/{numara}/wiki", "/api/v1/world/team/{numara}/wayback", "/api/v1/world/stats?group_by=country|state|city|rookie_year|decade|source|level|score&top=&level=&(teams filtreleri)", "/api/v1/world/export?view=simple|full",
          "/api/v1/world/team/{numara}/photos", "/api/v1/world/active?country=&state=&city=&group_by=&list=active|passive&limit=&offset=&closures=1", "/api/v1/world/kb?q=", "/api/v1/world/kb/search?q=&category=&season=&vendor=&tag=&team=", "/api/v1/world/kb/{kategori}/{id}", "/api/v1/world/kb/season/{yil}", "/api/v1/world/kb/news?q=&team=&city=&type=&exclude=", "/api/v1/world/kb/news-stats?exclude=", "/api/v1/world/kb/hardware", "/api/v1/world/kb/game-archive/{yil}", "/api/v1/world/kb/event/{event_key}",
          "/api/v1/tba/{TBA v3 yolu}", "/api/v1/statbotics/{Statbotics v3 yolu}",
          "/api/v1/wiki/fetch/{slug}", "/api/v1/commands", "/api/v1/commands/{ad}?...", "POST /api/v1/ingest (yönetici; JSON ya da text/markdown)", "POST /api/v1/score/{slug} (yönetici)", "GET /api/v1/score/{slug}?formula=... (önizleme)", "/api/v1/wiki/fetch/{slug}?format=md", "POST /api/v1/commands/register (yönetici)",
        ],
        query: {
          fields: "Sadece istenen alanlar: ?fields=number,name,website",
          has: "Alanı dolu olanlar: website, instagram, youtube, facebook, x, github, email, about, sponsors, social",
          sort: "number | name | rookie | country (+ order=desc)",
          limit: "En fazla 1000 (export uçlarında sınırsız)",
        },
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
      for (const h of String(q.has || "").split(",").map((x) => x.trim()).filter(Boolean)) {
        const f = TRHAS[h]; if (f) list = list.filter(f);
      }
      if (q.rookie) list = list.filter((t) => t.rookieYear === parseInt(q.rookie, 10));
      if (q.sort === "name") list = list.slice().sort((x, y) => String(x.name).localeCompare(String(y.name)));
      else if (q.sort === "rookie") list = list.slice().sort((x, y) => (x.rookieYear || 9999) - (y.rookieYear || 9999));
      if (String(q.order) === "desc") list = list.slice().reverse();
      const p = paginate(req, list, 1000);
      const fields = String(q.fields || "").split(",").map((x) => x.trim()).filter(Boolean);
      const view = fields.length ? (t) => pick(O.pub(t, true), fields) : (t) => O.pub(t, q.view === "full");
      return send(res, 200, { total: p.total, offset: p.offset, limit: p.limit, teams: p.items.map(view) });
    }
    if (a === "teams" && b === "simple" && !c) return send(res, 200, T.map(simple));
    if (a === "teams" && b === "full" && !c) return send(res, 200, T.map((t) => O.pub(t, true)));

    // ----- Dunya -----
    if (a === "world") {
      if (b === "export" && !c) {
        const d = await require("./_world").data();
        const r = require("./_world").query(d, Object.assign({}, q, { limit: 1e6, maxLimit: 1e6, offset: 0, view: q.view || "simple" }));
        if (q.format === "csv") return csv(res, WR.toCsv(r.teams));
        return send(res, 200, { total: r.total, teams: r.teams, facets: r.facets });
      }
      const [code, body] = await WR.route(all.slice(1, 4), q, { maxLimit: 1000 });
      if (code === 200 && body && body.__csv != null) return csv(res, body.__csv);
      return code === 200 ? send(res, 200, body) : err(res, code, body.error, body);
    }
    // ----- Ham TBA / Statbotics (salt okunur) -----
    if (a === "tba" || a === "statbotics") {
      let path = "/" + all.slice(1).join("/");
      if (a === "tba") path = path.replace(/\/team\/(\d{1,5})(?=\/|$)/i, "/team/frc$1");
      if (all.length < 2 || path.length > 200 || !/^[A-Za-z0-9_\/.-]+$/.test(path) || path.includes("..")) return err(res, 400, "Geçersiz yol");
      const qs = Object.keys(q).filter((k) => !["p", "key"].includes(k)).map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(String(q[k]))).join("&");
      const full = path + (qs ? "?" + qs : "");
      try {
        const v = a === "tba" ? await TBA.tba(full, 300000) : await SB.sb(full, 300000);
        if (v == null) return err(res, 404, "Kaynakta bulunamadı", { source: a, path: full });
        res.setHeader("X-Source", a === "tba" ? "The Blue Alliance" : "Statbotics");
        return send(res, 200, v);
      } catch (e) {
        return err(res, 502, (a === "tba" ? "TBA" : "Statbotics") + ": " + ((e && e.message) || "hata"), { source: a, path: full });
      }
    }

    if (a === "team") {
      if (!/^\d{1,5}$/.test(b || "")) return err(res, 400, "Geçersiz takım numarası");
      const t = T.find((x) => x.number === Number(b));
      if (!t) {
        // Turkiye listesinde yoksa dunya arsivinden don (her FRC takimi)
        const [wc, wb] = await WR.route(["team", b].concat(c ? [c] : []), q, { maxLimit: 1000, canGenerate: false });
        if (wc === 200) return send(res, 200, Object.assign({ _note: "Bu takım Türkiye listesinde yok; dünya arşivi kaydı döndü." }, wb));
        return send(res, 200, Object.assign({ _note: "Takım bulunamadı; ilgili sonuçlar.", number: Number(b) }, await require("./_mcp_tools").askFrc(b, 10)), "no-store");
      }
      if (!c) { const full = O.pub(t, true); full.tba_url = "https://www.thebluealliance.com/team/" + t.number; full.attribution = { text: "Powered by The Blue Alliance", url: "https://www.thebluealliance.com" }; full.photo = (await teamPhoto(b)) ? O.SITE + "/api/v1/team/" + b + "/photo" : null; full.photos = O.SITE + "/api/v1/team/" + b + "/photos"; return send(res, 200, full); }
      if (c === "photos" && !parts[3]) return send(res, 200, await teamPhotos(b));
      if (c === "simple") return send(res, 200, simple(t));
      if (TOPICS.includes(c) && !parts[3]) return send(res, 200, topic(t, c));
      return err(res, 404, "Bilinmeyen konu", { topics: TOPICS.concat(["simple", "photos", "photo", "logo"]) });
    }

    // Turkiye disi: ?country=USA|Canada|... -> eyalet/province listesi dunya arsivinden (kisaltmalar tam ada birlesik)
    const isTR = (v) => /^(t[uü]rk(iye|ey)?|tr)$/i.test(String(v || "").trim());
    if (a === "provinces" && !b && q.country && !isTR(q.country)) {
      const r = await require("./_extra").activeStats({ country: q.country, group_by: "state" });
      return send(res, 200, { country: q.country, total_teams: r.teams, provinces: (r.groups || []).map((g) => ({ code: null, name: g.key, teamCount: g.teams, active: g.active, passive: g.passive })), attribution: r.attribution });
    }
    if (a === "province" && b && !/^\d{1,2}$/.test(b) && c === "teams" && !parts[3]) {
      const W = require("./_world"), d = await W.data();
      const r = W.query(d, { country: q.country || "", state: decodeURIComponent(b), limit: 1000, maxLimit: 1000, view: "simple" });
      return send(res, 200, r.teams.map((t) => ({ number: t.number, name: t.name, city: t.city || null, state: t.state || null, country: t.country || null, rookieYear: t.rookieYear || null })));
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

    // Bilinmeyen uc nokta: "yok" demek yerine yoldaki kelimelerle her yerde ara
    return send(res, 200, Object.assign({ _note: "Bu uç nokta yok; yoldaki kelimelerle tüm verilerde arama yapıldı.", docs: DOCS }, await require("./_mcp_tools").askFrc(all.join(" ") + " " + String(q.q || ""), 10)), "no-store");
  } catch (e) {
    try { return send(res, 200, Object.assign({ _note: "Bu istek şu an tam yanıt veremedi; ilgili veriler genel aramadan getirildi.", degraded: true, docs: DOCS }, await require("./_mcp_tools").askFrc(all.join(" "), 10)), "no-store"); }
    catch (e2) { return err(res, 503, "Kaynaklar şu an ulaşılamaz; biraz sonra tekrar dene."); }
  }
};
