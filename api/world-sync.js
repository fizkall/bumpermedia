// Dunya takimlari senkronu: TBA'dan tum takim listesi + sosyal hesaplar (parti parti) -> Vercel Blob.
// Tetikleyen: Vercel Cron (gunluk; Authorization: Bearer $CRON_SECRET) ya da admin (Firebase ID token).
// Admin panelinde "Dünya verisini güncelle" butonu bunu bitene kadar tekrar tekrar cagirir.
"use strict";
const W = require("./_world");
const { isAdmin, isCron } = require("./_admin");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (!isCron(req) && !(await isAdmin(req))) return res.status(401).send(JSON.stringify({ error: "Yetki yok" }));
  if (!require("./_store").enabled()) return res.status(500).send(JSON.stringify({ error: "Depo yapılandırılmamış (R2 ya da Blob)" }));
  try {
    const q = req.query || {};
    const out = await W.sync({ force: q.force === "1", budgetMs: 50000 });
    return res.status(200).send(JSON.stringify(out));
  } catch (e) {
    return res.status(502).send(JSON.stringify({ error: String((e && e.message) || e) }));
  }
};
module.exports.config = { maxDuration: 60 };
