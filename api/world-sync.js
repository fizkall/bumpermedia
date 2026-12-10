// Dunya takimlari senkronu: TBA'dan tum takim listesi + sosyal hesaplar (parti parti) -> Vercel Blob.
// Tetikleyen: Vercel Cron (gunluk; Authorization: Bearer $CRON_SECRET) ya da admin (Firebase ID token).
// Admin panelinde "Dünya verisini güncelle" butonu bunu bitene kadar tekrar tekrar cagirir.
"use strict";
const W = require("./_world");
const { verifyIdToken, bearer } = require("./_auth");

const SUPER_ADMIN = "NFWOZEjaG7akFgr5O3xir7dUGZ92";
const FS = "https://firestore.googleapis.com/v1/projects/bumpermediaapi/databases/(default)/documents/admin/admins";

async function isAdmin(req) {
  const tok = bearer(req);
  if (!tok) return false;
  const u = await verifyIdToken(tok).catch(() => null);
  if (!u) return false;
  if (u.sub === SUPER_ADMIN) return true;
  try {
    // admins belgesini kullanicinin kendi kimligiyle oku (kural: giris yapmis herkes okuyabilir)
    const r = await fetch(FS, { headers: { Authorization: "Bearer " + tok } });
    const j = await r.json();
    const vals = (((j.fields || {}).uids || {}).arrayValue || {}).values || [];
    return vals.some((v) => v.stringValue === u.sub);
  } catch (e) { return false; }
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  const secret = process.env.CRON_SECRET;
  const cron = !!secret && String((req.headers || {}).authorization || "") === "Bearer " + secret;
  if (!cron && !(await isAdmin(req))) return res.status(401).send(JSON.stringify({ error: "Yetki yok" }));
  if (!process.env.BLOB_READ_WRITE_TOKEN) return res.status(500).send(JSON.stringify({ error: "BLOB_READ_WRITE_TOKEN yok" }));
  try {
    const q = req.query || {};
    const out = await W.sync({ force: q.force === "1", budgetMs: 50000 });
    return res.status(200).send(JSON.stringify(out));
  } catch (e) {
    return res.status(502).send(JSON.stringify({ error: String((e && e.message) || e) }));
  }
};
module.exports.config = { maxDuration: 60 };
