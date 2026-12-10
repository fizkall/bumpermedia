// FRC Takim Arsivi yonetimi (yonetici). Bumper OSINT > Takimlar > Yonetici paneli bunu kullanir.
//
//   GET  /api/world-archive                 durum (arsivdeki takim sayilari)
//   POST /api/world-archive/import          APK "Dosyaya kaydet" JSON'u parca parca: { takimlar: [...] } (en fazla ~4 MB/istek)
//   POST /api/world-archive/team/{n}        takimi duzenle: { name, website, social:{instagram,...}, about, sponsors, email, ... }
//   POST /api/world-archive/scan/{n}        sunucu botu bu takimi tarasin (TBA + site/Wayback + arama + yapay zeka)
//   GET  /api/world-archive/scan            (cron) aranmamis takimlari sure dolana kadar tara
//
// Yetki: yonetici Firebase oturumu (Authorization: Bearer <ID token>), ARCHIVE_KEY (APK/otomasyon icin) ya da CRON_SECRET.
"use strict";
const A = require("./_archive");
const { adminUser, isCron } = require("./_admin");

function send(res, code, body) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.status(code).send(JSON.stringify(body));
}
const keyOk = (req) => !!process.env.ARCHIVE_KEY && String((req.headers || {}).authorization || "") === "Bearer " + process.env.ARCHIVE_KEY;

module.exports = async function handler(req, res) {
  const cron = isCron(req);
  const who = cron ? "cron" : keyOk(req) ? "anahtar" : ((await adminUser(req)) || {}).sub;
  if (!who) return send(res, 401, { error: "Yetki yok: yönetici olarak giriş yap" });
  if (!process.env.BLOB_READ_WRITE_TOKEN) return send(res, 500, { error: "BLOB_READ_WRITE_TOKEN yok" });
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
    if (a === "import" && req.method === "POST") {
      const list = body && (body.takimlar || body.teams);
      if (!Array.isArray(list)) return send(res, 400, { error: "Beklenen: { takimlar: [...] }" });
      return send(res, 200, await A.importTeams(list, { by: who }));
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
