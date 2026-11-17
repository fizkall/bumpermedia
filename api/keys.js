// Gelistirici API anahtari yonetimi (Bumper Media'ya giris yapmis kullanici).
//   GET    /api/keys            -> kendi anahtarlarim (anahtarin kendisi degil, sadece on eki)
//   POST   /api/keys {label}    -> yeni anahtar (anahtar SADECE bu yanitta bir kez gosterilir)
//   DELETE /api/keys?id=...     -> anahtari iptal et
// Kimlik: Authorization: Bearer <Firebase ID token>. Anahtar almak icin e-posta dogrulanmis olmali.
"use strict";

const { verifyIdToken, bearer, isVerified } = require("./_auth");
const { listKeys, createKey, deleteKey, MAX_KEYS } = require("./_apikeys");

const ALLOWED_ORIGINS = [/^https:\/\/(www\.)?bumpermedia\.online$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 10000) throw new Error("too_large"); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

const hits = new Map();
function rateLimited(k, max) {
  const now = Date.now();
  const l = (hits.get(k) || []).filter((t) => now - t < 60000);
  l.push(now); hits.set(k, l);
  if (hits.size > 5000) hits.clear();
  return l.length > max;
}

module.exports = async function handler(req, res) {
  const origin = req.headers.origin || "";
  if (origin && ALLOWED_ORIGINS.some((re) => re.test(origin))) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  }
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
  if (!["GET", "POST", "DELETE"].includes(req.method)) return send(res, 405, { error: "Desteklenmeyen istek" });
  if (origin && !ALLOWED_ORIGINS.some((re) => re.test(origin))) return send(res, 403, { error: "İzin verilmeyen kaynak" });
  if (!process.env.BLOB_READ_WRITE_TOKEN) return send(res, 503, { error: "Anahtar deposu yapılandırılmamış" });

  let user;
  try { user = await verifyIdToken(bearer(req)); } catch (e) { return send(res, 401, { error: "Giriş yapman gerekiyor" }); }
  if (rateLimited(user.sub, req.method === "GET" ? 30 : 10)) return send(res, 429, { error: "Çok fazla istek, biraz bekle" });

  try {
    if (req.method === "GET") return send(res, 200, { keys: await listKeys(user.sub), max: MAX_KEYS });
    if (req.method === "POST") {
      if (!isVerified(user)) return send(res, 403, { error: "API anahtarı almak için e-postanı doğrula" });
      const body = await readBody(req);
      const k = await createKey(user.sub, body && body.label);
      return send(res, 201, { key: k.key, id: k.id, label: k.label, prefix: k.prefix, created: k.created, note: "Bu anahtar bir daha gösterilmeyecek; şimdi kopyala." });
    }
    const id = String((req.query && req.query.id) || "");
    await deleteKey(user.sub, id);
    return send(res, 200, { ok: true });
  } catch (e) {
    return send(res, e.status || 500, { error: e.status ? e.message : "Sunucu hatası" });
  }
};
