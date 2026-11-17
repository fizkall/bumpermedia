// Gelistirici API anahtarlari (Vercel Blob'da saklanir; Firestore kurallari gerekmez).
//
// Anahtar: "bm_" + 32 rastgele bayt (base64url). Anahtarin kendisi hicbir yerde saklanmaz,
// sadece SHA-256 ozeti tutulur:
//   apikeys/k/<ozet>.json            -> { uid, id }               (dogrulama icin)
//   apikeys/u/<uid>/<id>.json        -> { id, label, prefix, created, hash }  (kullanicinin listesi)
// Blob deposu herkese acik ama yollar tahmin edilemez (ozet / rastgele id) ve listeleme token ister.
"use strict";

const crypto = require("crypto");
const { put, del, list } = require("@vercel/blob");

const MAX_KEYS = 5;
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const KEY_RE = /^bm_[A-Za-z0-9_-]{43}$/;

function storeHost() {
  const t = process.env.BLOB_READ_WRITE_TOKEN || "";
  const m = /^vercel_blob_rw_([A-Za-z0-9]+)_/.exec(t);
  return m ? m[1].toLowerCase() + ".public.blob.vercel-storage.com" : null;
}

const OPTS = { access: "public", addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60, contentType: "application/json" };

async function listKeys(uid) {
  const out = [];
  let cursor;
  do {
    const r = await list({ prefix: "apikeys/u/" + uid + "/", cursor, limit: 100 });
    for (const b of r.blobs) {
      try {
        const j = await (await fetch(b.url + "?v=" + Date.now(), { cache: "no-store" })).json();
        out.push({ id: j.id, label: j.label, prefix: j.prefix, created: j.created });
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
  await put("apikeys/k/" + hash + ".json", JSON.stringify({ uid, id }), OPTS);
  await put("apikeys/u/" + uid + "/" + id + ".json", JSON.stringify(rec), OPTS);
  return { key, id, label: rec.label, prefix: rec.prefix, created: rec.created };
}

async function deleteKey(uid, id) {
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(String(id || ""))) throw Object.assign(new Error("Geçersiz anahtar"), { status: 400 });
  const r = await list({ prefix: "apikeys/u/" + uid + "/" + id + ".json", limit: 1 });
  const b = r.blobs[0];
  if (!b) throw Object.assign(new Error("Anahtar bulunamadı"), { status: 404 });
  const rec = await (await fetch(b.url + "?v=" + Date.now(), { cache: "no-store" })).json();
  const urls = [b.url];
  if (/^[a-f0-9]{64}$/.test(rec.hash || "")) {
    const k = await list({ prefix: "apikeys/k/" + rec.hash + ".json", limit: 1 });
    if (k.blobs[0]) urls.push(k.blobs[0].url);
    VCACHE.delete(rec.hash);
  }
  await del(urls);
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
  const host = storeHost();
  try {
    if (host) {
      const r = await fetch("https://" + host + "/apikeys/k/" + hash + ".json");
      if (r.ok) { const j = await r.json(); if (j && j.uid) v = { uid: j.uid, id: j.id }; }
    } else {
      const r = await list({ prefix: "apikeys/k/" + hash + ".json", limit: 1 });
      if (r.blobs[0]) { const j = await (await fetch(r.blobs[0].url)).json(); if (j && j.uid) v = { uid: j.uid, id: j.id }; }
    }
  } catch (e) {
    if (c) return c.v; // depo gecici olarak yanit vermezse son bilinen durumu kullan
    throw e;
  }
  if (VCACHE.size > 5000) VCACHE.clear();
  VCACHE.set(hash, { t: now, v });
  return v;
}

module.exports = { listKeys, createKey, deleteKey, verifyKey, MAX_KEYS };
