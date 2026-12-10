// Yonetici dogrulamasi (Firebase ID token): super admin ya da Firestore admin/admins.uids listesindeki kullanici.
"use strict";
const { verifyIdToken, bearer } = require("./_auth");

const SUPER_ADMIN = "NFWOZEjaG7akFgr5O3xir7dUGZ92";
const FS = "https://firestore.googleapis.com/v1/projects/bumpermediaapi/databases/(default)/documents/admin/admins";

async function adminUser(req) {
  const tok = bearer(req);
  if (!tok) return null;
  const u = await verifyIdToken(tok).catch(() => null);
  if (!u) return null;
  if (u.sub === SUPER_ADMIN) return u;
  try {
    // admins belgesini kullanicinin kendi kimligiyle oku (kural: giris yapmis herkes okuyabilir)
    const r = await fetch(FS, { headers: { Authorization: "Bearer " + tok } });
    const j = await r.json();
    const vals = (((j.fields || {}).uids || {}).arrayValue || {}).values || [];
    return vals.some((v) => v.stringValue === u.sub) ? u : null;
  } catch (e) { return null; }
}
async function isAdmin(req) { return !!(await adminUser(req)); }
const isCron = (req) => !!process.env.CRON_SECRET && String((req.headers || {}).authorization || "") === "Bearer " + process.env.CRON_SECRET;

module.exports = { adminUser, isAdmin, isCron, SUPER_ADMIN };
