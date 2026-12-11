// Gelistirici API anahtarlari (depo: R2 ya da Vercel Blob, _store.js; Firestore kurallari gerekmez).
//
// Anahtar: "bm_" + 32 rastgele bayt (base64url). Anahtarin kendisi hicbir yerde saklanmaz,
// sadece SHA-256 ozeti tutulur:
//   apikeys/k/<ozet>.json            -> { uid, id }               (dogrulama icin)
//   apikeys/u/<uid>/<id>.json        -> { id, label, prefix, created, hash }  (kullanicinin listesi)
// Blob deposu herkese acik ama yollar tahmin edilemez (ozet / rastgele id) ve listeleme token ister.
"use strict";

const crypto = require("crypto");
const S = require("./_store");

const MAX_KEYS = 5;
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const KEY_RE = /^bm_[A-Za-z0-9_-]{43}$/;


async function listKeys(uid) {
  const out = [];
  let cursor;
  do {
    const r = await S.list({ prefix: "apikeys/u/" + uid + "/", cursor, limit: 100 });
    for (const b of r.blobs) {
      try {
        const j = await S.getJson(b.pathname, { fresh: true });
        if (j) out.push({ id: j.id, label: j.label, prefix: j.prefix, created: j.created });
      } catch (e) {}
    }
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return out.sort((a, b) => a.created - b.created);
}

async function createKey(uid, label) {
  const existing = await listKeys(uid);
  if (existing.length >= MAX_KEYS) throw Object.assign(new Error("En fazla " + MAX_KEYS + " anahtar oluşturabilirsin"), { status: 400 });
  const key = "bm_" + crypto.randomBytes(32).toString("base64url");
  const hash = sha(key);
  const id = crypto.randomBytes(9).toString("base64url");
  const rec = { id, label: String(label || "").trim().slice(0, 60) || "Anahtar", prefix: key.slice(0, 7), created: Date.now(), hash };
  await S.putJson("apikeys/k/" + hash + ".json", { uid, id });
  await S.putJson("apikeys/u/" + uid + "/" + id + ".json", rec);
  return { key, id, label: rec.label, prefix: rec.prefix, created: rec.created };
}

async function deleteKey(uid, id) {
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(String(id || ""))) throw Object.assign(new Error("Geçersiz anahtar"), { status: 400 });
  const path = "apikeys/u/" + uid + "/" + id + ".json";
  const rec = await S.getJson(path, { fresh: true });
  if (!rec) throw Object.assign(new Error("Anahtar bulunamadı"), { status: 404 });
  const names = [path];
  if (/^[a-f0-9]{64}$/.test(rec.hash || "")) { names.push("apikeys/k/" + rec.hash + ".json"); VCACHE.delete(rec.hash); }
  await S.del(names);
}

// Dogrulama: anahtar ozetinin blob'u var mi? (sunucu ornegi basina 60 sn onbellek)
const VCACHE = new Map();
async function verifyKey(key) {
  if (!KEY_RE.test(String(key || ""))) return null;
  const hash = sha(key);
  const now = Date.now();
  const c = VCACHE.get(hash);
  if (c && now - c.t < (c.v ? 60000 : 15000)) return c.v;
  let v = null;
  try {
    const j = await S.getJson("apikeys/k/" + hash + ".json");
    if (j && j.uid) v = { uid: j.uid, id: j.id };
  } catch (e) {
    if (c) return c.v; // depo gecici olarak yanit vermezse son bilinen durumu kullan
    throw e;
  }
  if (VCACHE.size > 5000) VCACHE.clear();
  VCACHE.set(hash, { t: now, v });
  return v;
}

module.exports = { listKeys, createKey, deleteKey, verifyKey, MAX_KEYS };
