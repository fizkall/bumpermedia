// Depo katmani: Cloudflare R2 (R2_* ortam degiskenleri varsa) ya da Vercel Blob.
// Sunucunun tum dosya islemleri buradan gecer; boylece depo degisince sadece bu dosya degisir.
//   getJson(name, {fresh})          -> nesne | null
//   putJson(name, obj, {maxAge})    -> void
//   putBuffer(name, buf, type, {maxAge}) -> herkese acik adres ("/m/<name>" R2'de, Blob adresi Blob'da)
//   getRaw(name)                    -> { body: Buffer, type } | null   (R2 medya sunumu icin)
//   del(names)                      -> void
//   list({prefix, limit, cursor})   -> { blobs: [{ pathname, size, uploadedAt }], cursor, hasMore }
// R2 degiskenleri: R2_BUCKET + (R2_API_TOKEN | R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY)
"use strict";

const env = () => process.env;
// Ya hazir S3 anahtarlari (R2_ACCESS_KEY_ID + R2_SECRET_ACCESS_KEY + R2_ACCOUNT_ID) ya da tek bir
// Cloudflare API token'i (R2_API_TOKEN): token'dan S3 anahtari turetilir
// (Access Key ID = token id, Secret = token degerinin SHA-256'si), hesap id API'den bulunur.
const hasKeys = () => !!(env().R2_ACCOUNT_ID && env().R2_ACCESS_KEY_ID && env().R2_SECRET_ACCESS_KEY);
const isR2 = () => !!(env().R2_BUCKET && (hasKeys() || env().R2_API_TOKEN));
const isBlob = () => !!env().BLOB_READ_WRITE_TOKEN;
const backend = () => (isR2() ? "r2" : isBlob() ? "blob" : null);
const enabled = () => !!backend();

// ---------- R2 (S3 uyumlu API, AWS SigV4 imzali) ----------
let CREDS = null, CKEY = "";
async function cfApi(path, token) {
  const r = await fetch("https://api.cloudflare.com/client/v4" + path, { headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(10000) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || !j.success) throw new Error("Cloudflare API " + r.status + " " + path.split("/")[1]);
  return j.result;
}
async function creds() {
  const e = env();
  const k = [e.R2_ACCOUNT_ID, e.R2_ACCESS_KEY_ID, e.R2_API_TOKEN && e.R2_API_TOKEN.slice(-6)].join("|");
  if (CREDS && CKEY === k) return CREDS;
  let account = e.R2_ACCOUNT_ID, id = e.R2_ACCESS_KEY_ID, secret = e.R2_SECRET_ACCESS_KEY;
  const t = e.R2_API_TOKEN;
  if (!account) {
    const accts = await cfApi("/accounts?per_page=5", t);
    if (!accts || !accts.length) throw new Error("Cloudflare hesabi bulunamadi");
    account = accts[0].id;
  }
  if (!(id && secret)) {
    let v;
    try { v = await cfApi("/accounts/" + account + "/tokens/verify", t); } catch (er) { v = await cfApi("/user/tokens/verify", t); }
    id = v.id;
    secret = require("crypto").createHash("sha256").update(t).digest("hex");
  }
  const { AwsClient } = require("aws4fetch");
  CREDS = { account, client: new AwsClient({ accessKeyId: id, secretAccessKey: secret, service: "s3", region: "auto" }) };
  CKEY = k;
  return CREDS;
}
const enc = (name) => String(name).split("/").map(encodeURIComponent).join("/");
const r2url = (name, q) => "/" + env().R2_BUCKET + (name != null ? "/" + enc(name) : "") + (q || "");
async function r2fetch(path, init) {
  const c = await creds();
  return c.client.fetch("https://" + c.account + (env().R2_JURISDICTION ? "." + env().R2_JURISDICTION : "") + ".r2.cloudflarestorage.com" + path, Object.assign({ signal: AbortSignal.timeout(15000) }, init || {}));
}
const xmlAll = (x, tag) => [...String(x).matchAll(new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">", "g"))].map((m) => m[1]);
const xml1 = (x, tag) => xmlAll(x, tag)[0];
const unx = (s) => String(s || "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

// ---------- Vercel Blob ----------
function blobHost() {
  const m = /^vercel_blob_rw_([A-Za-z0-9]+)_/.exec(env().BLOB_READ_WRITE_TOKEN || "");
  return m ? m[1].toLowerCase() + ".public.blob.vercel-storage.com" : null;
}
const blobOpts = (type, maxAge) => ({ access: "public", addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: maxAge || 60, contentType: type });

// ---------- Ortak islemler ----------
async function getJson(name, opts) {
  opts = opts || {};
  const f = opts.fetch || fetch;
  if (isR2()) {
    const r = await r2fetch(r2url(name));
    if (r.status === 404) return null;
    if (!r.ok) throw new Error("R2 " + r.status);
    return r.json();
  }
  const host = blobHost();
  if (!host) return null;
  // Blob okumalari CDN onbelleginden gelir; sadece oku-degistir-yaz yapan yerler fresh ister
  const r = await f("https://" + host + "/" + name + (opts.fresh ? "?v=" + Date.now() : ""), opts.fresh ? { cache: "no-store" } : {});
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("Blob " + r.status);
  return r.json();
}
async function putBuffer(name, body, type, opts) {
  opts = opts || {};
  if (isR2()) {
    const r = await r2fetch(r2url(name), { method: "PUT", body, headers: { "Content-Type": type, "Cache-Control": "public, max-age=" + (opts.maxAge || 60) } });
    if (!r.ok) throw new Error("R2 yazma " + r.status + " " + (xml1(await r.text().catch(() => ""), "Code") || ""));
    return "/m/" + name;
  }
  if (!isBlob()) throw new Error("Depo yapılandırılmamış");
  const r = await require("@vercel/blob").put(name, body, blobOpts(type, opts.maxAge));
  return r.url;
}
async function putJson(name, obj, opts) { await putBuffer(name, JSON.stringify(obj), "application/json", opts); }
async function getRaw(name) {
  if (!isR2()) return null;
  const r = await r2fetch(r2url(name));
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("R2 " + r.status);
  return { body: Buffer.from(await r.arrayBuffer()), type: r.headers.get("content-type") || "application/octet-stream" };
}
async function del(names) {
  names = [].concat(names || []).filter(Boolean);
  if (!names.length) return;
  if (isR2()) { await Promise.all(names.map((n) => r2fetch(r2url(n), { method: "DELETE" }).catch(() => null))); return; }
  const host = blobHost();
  await require("@vercel/blob").del(names.map((n) => (/^https:/.test(n) || !host ? n : "https://" + host + "/" + n)));
}
async function list(opts) {
  opts = opts || {};
  if (isR2()) {
    const q = "?list-type=2&prefix=" + encodeURIComponent(opts.prefix || "") + "&max-keys=" + Math.min(1000, opts.limit || 1000) + (opts.cursor ? "&continuation-token=" + encodeURIComponent(opts.cursor) : "");
    const r = await r2fetch(r2url(null, q));
    if (!r.ok) throw new Error("R2 listeleme " + r.status);
    const x = await r.text();
    const blobs = xmlAll(x, "Contents").map((c) => ({ pathname: unx(xml1(c, "Key")), size: Number(xml1(c, "Size") || 0), uploadedAt: xml1(c, "LastModified") }));
    const more = xml1(x, "IsTruncated") === "true";
    return { blobs, cursor: more ? unx(xml1(x, "NextContinuationToken")) : undefined, hasMore: more };
  }
  if (!isBlob()) return { blobs: [], hasMore: false };
  const r = await require("@vercel/blob").list({ prefix: opts.prefix, limit: opts.limit, cursor: opts.cursor });
  return { blobs: r.blobs.map((b) => ({ pathname: b.pathname, size: b.size, uploadedAt: b.uploadedAt })), cursor: r.cursor, hasMore: r.hasMore };
}

module.exports = { backend, enabled, isR2, getJson, putJson, putBuffer, getRaw, del, list };
