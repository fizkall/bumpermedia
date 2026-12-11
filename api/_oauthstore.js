// MCP OAuth deposu (Vercel Blob). Ne saklanir:
//   oauth/clients/<client_id>.json   dinamik kayitli istemci (Claude vb.)
//   oauth/codes/<sha(code)>.json     tek kullanimlik yetki kodu (5 dk)
//   oauth/at/<sha(token)>.json       erisim jetonu (1 saat)
//   oauth/rt/<sha(token)>.json       yenileme jetonu (30 gun, her kullanimda yenilenir)
// Jetonlarin ve kodlarin kendisi saklanmaz, sadece SHA-256 ozetleri yol olarak kullanilir.
// Kullanicinin Firebase yenileme jetonu AES-256-GCM ile sifreli tutulur.
// Anahtar: OAUTH_SECRET ortam degiskeni (varsa), yoksa sunucudaki BLOB_READ_WRITE_TOKEN'dan turetilir.
"use strict";

const crypto = require("crypto");
const S = require("./_store");

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const rand = (n) => crypto.randomBytes(n).toString("base64url");

function key() {
  const ikm = process.env.OAUTH_SECRET || process.env.BLOB_READ_WRITE_TOKEN || "";
  if (!ikm) throw new Error("OAuth anahtarı yapılandırılmamış");
  return Buffer.from(crypto.hkdfSync("sha256", ikm, "bumper-oauth", "v1", 32));
}
function seal(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(String(text), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}
function open(box) {
  const [iv, tag, enc] = String(box || "").split(".").map((x) => Buffer.from(x, "base64url"));
  const d = crypto.createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

// Depo: R2 ya da Vercel Blob (_store.js). Jeton kayitlari her zaman taze okunur.
async function putJson(path, obj) { await S.putJson(path, obj); }
async function getJson(path) { return S.getJson(path, { fresh: true }); }
async function delPath(path) { try { await S.del(path); } catch (e) {} }

module.exports = { sha, rand, seal, open, putJson, getJson, delPath };
