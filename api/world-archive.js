// FRC Takim Arsivi yonetimi (yonetici). Bumper OSINT > Takimlar > Yonetici paneli bunu kullanir.
//
//   GET  /api/world-archive                 durum (arsivdeki takim sayilari)
//   GET  /api/world-archive/report          yonetici veri durumu raporu (tamamlanma, alanlar, son eklenenler, eksikler)
//   POST /api/world-archive/import          APK "Dosyaya kaydet" JSON'u parca parca: { takimlar: [...] } (en fazla ~4 MB/istek)
//   POST /api/world-archive/team/{n}        takimi duzenle: { name, website, social:{instagram,...}, about, sponsors, email, ... }
//   POST /api/world-archive/scan/{n}        sunucu botu bu takimi tarasin (TBA + site/Wayback + arama + yapay zeka)
//   GET  /api/world-archive/scan            (cron) aranmamis takimlari sure dolana kadar tara
//   POST /api/world-archive/kb/import       FRC Kaynaklari: { items: [{ category, title, summary, photos, seasons, ... }] }
//   POST /api/world-archive/kb/tba-events   { year: 2026 }  TBA'dan o sezonun yarisma ve off-season'lari
//   POST /api/world-archive/kb/delete       { ids: ["parca/neo"] }   ·   GET|POST /api/world-archive/kb/sources  kullanici kaynak linkleri
//
// Yetki: yonetici Firebase oturumu (Authorization: Bearer <ID token>), ARCHIVE_KEY, yonetici hesabinin site API anahtari (bm_...) ya da CRON_SECRET.
"use strict";
const crypto = require("crypto");
const A = require("./_archive");
const { adminUser, isCron, SUPER_ADMIN } = require("./_admin");

function send(res, code, body) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.status(code).send(JSON.stringify(body));
}
// Sabit sureli karsilastirma (anahtar harf harf tahmin edilemesin)
function keyOk(req) {
  const k = process.env.ARCHIVE_KEY;
  if (!k || k.length < 24) return false;
  const a = Buffer.from(String((req.headers || {}).authorization || "")), b = Buffer.from("Bearer " + k);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = async function handler(req, res) {
  // APK'nin WebView'i (ya da baska bir uygulama) tarayicidan cagirabilsin; yetki cerez degil Bearer anahtar oldugu icin guvenli
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS");
  res.setHeader("Access-Control-Max-Age", "86400");
  if (req.method === "OPTIONS") return res.status(204).end();
  const cron = isCron(req);
  // Sitede alinan API anahtari (bm_...) da gecer, ama yalnizca yonetici hesabinin anahtari
  const siteKey = async () => {
    const m = /^Bearer\s+(bm_[A-Za-z0-9_-]{43})$/.exec(String((req.headers || {}).authorization || ""));
    if (!m) return null;
    const v = await require("./_apikeys").verifyKey(m[1]).catch(() => null);
    return v && v.uid === SUPER_ADMIN ? "apikey:" + v.id : null;
  };
  const who = cron ? "cron" : keyOk(req) ? "anahtar" : (await siteKey()) || ((await adminUser(req)) || {}).sub;
  if (!who) return send(res, 401, { error: "Yetki yok: yönetici olarak giriş yap" });
  if (!require("./_store").enabled()) return send(res, 500, { error: "Depo yapılandırılmamış (R2 ya da Blob)" });
  const q = req.query || {};
  const [a, b] = String(q.p || "").split("/").filter(Boolean);
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = null; } }
  try {
    if (!a && req.method === "GET") {
      const ar = await A.readArchive();
      const t = Object.values(ar.teams || {});
      return send(res, 200, { teams: t.length, searched: t.filter((x) => x.searchedAt).length, edited: t.filter((x) => x.editedAt).length, aiPending: t.filter((x) => x.aiPending).length, updatedAt: ar.updatedAt || null, search: !!process.env.BRAVE_SEARCH_API_KEY });
    }
    // FRC Kaynaklari (arastirma APK'si): kb/import { items: [...] }, kb/delete { ids: ["parca/neo"] }, kb/sources (GET | POST { add, remove })
    if (a === "kb") {
      const KB = require("./_kb");
      if (b === "import" && req.method === "POST") {
        const list = body && (body.items || body.kayitlar);
        if (!Array.isArray(list)) return send(res, 400, { error: "Beklenen: { items: [...] }", categories: Object.keys(KB.CATS) });
        const r = await KB.importItems(list, { by: who });
        return send(res, 200, Object.assign(r, { pages: r.ids.slice(0, 200).map((x) => "https://bumpermedia.online" + KB.keyPath(x)) }));
      }
      if (b === "edit" && req.method === "POST") { if (cron) return send(res, 403, { error: "Cron düzenleyemez" }); try { return send(res, 200, await KB.editItem(body && body.key, body && body.patch, { by: who })); } catch (e) { return send(res, e.code || 500, { error: String(e.message || e).slice(0, 200) }); } }
      if (b === "team-photo-remove" && req.method === "POST") { if (cron) return send(res, 403, { error: "Cron silemez" }); try { return send(res, 200, await KB.removeTeamPhoto(body && body.n, body && body.url, who)); } catch (e) { return send(res, e.code || 500, { error: String(e.message || e).slice(0, 200) }); } }
      if (b === "photo-remove" && req.method === "POST") { if (cron) return send(res, 403, { error: "Cron silemez" }); try { return send(res, 200, await KB.removePhoto(body && body.key, body && body.url, who)); } catch (e) { return send(res, e.code || 500, { error: String(e.message || e).slice(0, 200) }); } }
      if (b === "suggestions" && req.method === "GET") return send(res, 200, await KB.suggestions(q && q.status));
      if (b === "suggest-resolve" && req.method === "POST") { if (cron) return send(res, 403, { error: "Cron onaylayamaz" }); try { return send(res, 200, await KB.resolveSuggestion(body && body.sid, body && body.action === "uygula" ? "uygula" : "reddet", who)); } catch (e) { return send(res, e.code || 500, { error: String(e.message || e).slice(0, 200) }); } }
      if (b === "approve" && req.method === "POST") { if (cron) return send(res, 403, { error: "Cron onaylayamaz" }); return send(res, 200, await KB.approveItems(body && body.ids, !(body && body.value === false))); }
      if (b === "search" && req.method === "GET") return send(res, 200, await KB.search(Object.assign({}, q, { all: true })));
      if (b === "item" && req.method === "GET") { const [c1, i1] = String(q.key || "").split("/"); const it = await KB.get(c1, i1); return it ? send(res, 200, it) : send(res, 404, { error: "Kayıt bulunamadı" }); }
      if (b === "delete" && req.method === "POST") { if (cron) return send(res, 403, { error: "Cron silemez" }); return send(res, 200, await KB.removeItems(body && body.ids)); }
      if (b === "tba-events" && req.method === "POST") return send(res, 200, await KB.tbaEvents((body && body.year) || q.year, { by: who }));
      if (b === "storage" && req.method === "GET") return send(res, 200, await KB.storageInfo(q.fresh === "1"));
      if (b === "optimize" && req.method === "POST") return send(res, 200, await KB.optimize());
      if (b === "reclass" && req.method === "POST") return send(res, 200, await KB.reclassPeople());
      if (b === "ai" && req.method === "POST") return send(res, 200, await KB.aiBatch({ category: body && body.category, ids: body && body.ids, force: !!(body && body.force), limit: body && body.limit, budgetMs: 52000 }));
      if (b === "media" && req.method === "GET" && cron) { const o = await KB.optimize().catch((e) => ({ error: e.message })); const h = await require("./_team358").run({ budgetMs: 15000 }).catch((e) => ({ error: e.message })); return send(res, 200, { optimize: o, team358: h, media: await KB.mediaBatch({ budgetMs: 25000 }) }); }
      if (b === "news" && req.method === "POST") { if (cron) return send(res, 403, { error: "Cron yükleyemez" }); try { return send(res, 200, body && body.ai ? await KB.newsImport(body) : await KB.newsParse(Object.assign({}, body, { by: who }))); } catch (e) { return send(res, 502, { error: String(e.message || e).slice(0, 300) }); } }
      if (b === "file" && req.method === "POST") { if (cron) return send(res, 403, { error: "Cron yükleyemez" }); try { return send(res, 200, await KB.fileImport(body)); } catch (e) { return send(res, 502, { error: String(e.message || e).slice(0, 200) }); } }
      if (b === "team358" && req.method === "POST") return send(res, 200, await require("./_team358").run({ budgetMs: 45000, force: !!(body && body.force), years: body && body.years })); // gece: once veriyi sadelestir, sonra eksik foto/logo
      if (b === "media" && req.method === "POST") return send(res, 200, await KB.mediaBatch({ category: body && body.category, budgetMs: 50000 }));
      // Gunluk otomatik paylasim: cron her sabah 3 haber; yonetici POST ile hemen calistirir (force, count, dry)
      if (b === "daily" && req.method === "GET" && cron) return send(res, 200, await require("./_daily").run({ budgetMs: 52000 }));
      if (b === "daily" && req.method === "POST") { if (cron) return send(res, 403, { error: "Cron yalnızca GET" }); return send(res, 200, await require("./_daily").run({ budgetMs: 52000, force: !!(body && body.force), count: body && body.count, dry: !!(body && body.dry) })); }
      // IndexNow: yonetici tum haber adreslerini (ve ana sayfalari) arama motorlarina toplu bildirir
      if (b === "indexnow" && req.method === "POST") { if (cron) return send(res, 403, { error: "Cron yalnızca GET" }); const items = await KB.newsItems().catch(() => []); const urls = ["https://bumpermedia.online/", "https://bumpermedia.online/hakkimizda", "https://bumpermedia.online/haberler"].concat(items.map((x) => "https://bumpermedia.online" + KB.itemPath(x.it))); return send(res, 200, Object.assign({ urls: urls.length }, await require("./_indexnow").submit(urls, { force: true, timeoutMs: 15000 }))); }
      // Okul verisi: cron her gun birkac ABD eyaleti isler (haftalik yenileme); yonetici states/force ile hemen calistirir
      // Tek seferde hepsi: bir calisma 60 sn sinirinda birkac eyalet isler, kalan varsa kendini yeniden tetikler (zincir, en fazla 40 halka)
      const chainNext = async (r, k) => { if (!(r && r.remaining > 0 && r.progress) || k >= 60 || !process.env.CRON_SECRET) return false;
        try { await fetch((process.env.SELF_URL || "https://bumpermedia.online") + "/api/world-archive/kb/school?chain=" + (k + 1), { headers: { Authorization: "Bearer " + process.env.CRON_SECRET }, signal: AbortSignal.timeout(2500) }); } catch (e) {}
        return true; };
      if (b === "school" && req.method === "GET" && cron) { const k = parseInt(q.chain, 10) || 0; if (!k) await require("./_school").autoLgs().catch(() => null); const r = await require("./_school").runUS({ budgetMs: 50000, by: "cron" + (k ? "#" + k : "") }); r.chained = await chainNext(r, k); return send(res, 200, r); }
      if (b === "school" && req.method === "POST") { if (cron) return send(res, 403, { error: "Cron yalnızca GET" }); const r = await require("./_school").runUS({ budgetMs: 50000, states: body && body.states, force: !!(body && body.force) }); if (!(body && body.states)) r.chained = await chainNext(r, 0); return send(res, 200, r); }
      if (b === "school-lgs" && req.method === "POST") { if (cron) return send(res, 403, { error: "Cron yükleyemez" }); try { return send(res, 200, await require("./_school").importLgs(body && (body.data || body), { year: body && body.year })); } catch (e) { return send(res, e.code || 500, { error: String(e.message || e).slice(0, 200) }); } }
      if (b === "school-set" && req.method === "POST") { if (cron) return send(res, 403, { error: "Cron değiştiremez" }); try { return send(res, 200, await require("./_school").setOverride(body && body.team, body && body.schoolId, who)); } catch (e) { return send(res, e.code || 500, { error: String(e.message || e).slice(0, 200) }); } }
      if (b === "school-review" && req.method === "GET") return send(res, 200, await require("./_school").review(q));
      if (b === "daily-status" && req.method === "GET") return send(res, 200, await require("./_daily").status());
      if (b === "ai" && req.method === "GET" && cron) return send(res, 200, await KB.aiBatch({ budgetMs: 52000 })); // gece: duzenlenmemisleri sirayla duzenle
      if (b === "known" && req.method === "GET") return send(res, 200, await KB.known());
      if (b === "sources" && req.method === "GET") return send(res, 200, await KB.sources());
      if (b === "sources" && req.method === "POST") return send(res, 200, await KB.editSources(body || {}));
      if (!b && req.method === "GET") return send(res, 200, Object.assign(await KB.stats(), { categoryInfo: KB.CATS }));
      return send(res, 404, { error: "Bilinmeyen uç nokta" });
    }
    if (a === "report" && req.method === "GET") return send(res, 200, await A.report({ fresh: !!q.fresh }));
    if (a === "import" && req.method === "POST") {
      const list = body && (body.takimlar || body.teams);
      if (!Array.isArray(list)) return send(res, 400, { error: "Beklenen: { takimlar: [...] }" });
      const r = await A.importTeams(list, { by: who });
      return send(res, 200, Object.assign(r, { pages: (r.numbers || []).slice(0, 400).map((n) => "https://bumpermedia.online/takim/" + n) }));
    }
    if (a === "team" && /^\d{1,5}$/.test(b || "") && (req.method === "POST" || req.method === "PATCH")) {
      if (cron) return send(res, 403, { error: "Cron düzenleyemez" });
      return send(res, 200, { ok: true, team: await A.update(+b, body || {}, who) });
    }
    if (a === "scan" && /^\d{1,5}$/.test(b || "") && req.method === "POST") return send(res, 200, await A.scan(+b, { budgetMs: 50000 }));
    if (a === "scan" && !b && req.method === "GET") return send(res, 200, await A.scanBatch({ budgetMs: 50000 }));
    return send(res, 404, { error: "Bilinmeyen uç nokta" });
  } catch (e) {
    return send(res, 502, { error: String((e && e.message) || e) });
  }
};
module.exports.config = { maxDuration: 60, api: { bodyParser: { sizeLimit: "4.5mb" } } };
