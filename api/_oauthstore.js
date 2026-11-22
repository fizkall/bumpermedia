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
const blob = () => require("@vercel/blob"); // sadece girisli akista yuklenir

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

function storeHost() {
  const m = /^vercel_blob_rw_([A-Za-z0-9]+)_/.exec(process.env.BLOB_READ_WRITE_TOKEN || "");
  return m ? m[1].toLowerCase() + ".public.blob.vercel-storage.com" : null;
}
const OPTS = { access: "public", addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60, contentType: "application/json" };

async function putJson(path, obj) { await blob().put(path, JSON.stringify(obj), OPTS); }
async function getJson(path) {
  const host = storeHost();
  if (host) {
    const r = await fetch("https://" + host + "/" + path + "?v=" + rand(6), { cache: "no-store" });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error("depo " + r.status);
    return r.json();
  }
  const l = await blob().list({ prefix: path, limit: 1 });
  if (!l.blobs[0]) return null;
  return (await fetch(l.blobs[0].url + "?v=" + rand(6), { cache: "no-store" })).json();
}
async function delPath(path) {
  const host = storeHost();
  try { await blob().del(host ? "https://" + host + "/" + path : path); } catch (e) {}
}

module.exports = { sha, rand, seal, open, putJson, getJson, delPath };
