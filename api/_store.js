// Depo katmani: Cloudflare R2 (R2_* ortam degiskenleri varsa) ya da Vercel Blob.
// Sunucunun tum dosya islemleri buradan gecer; boylece depo degisince sadece bu dosya degisir.
//   getJson(name, {fresh})          -> nesne | null
//   putJson(name, obj, {maxAge})    -> void
//   putBuffer(name, buf, type, {maxAge}) -> herkese acik adres ("/m/<name>" R2'de, Blob adresi Blob'da)
//   getRaw(name)                    -> { body: Buffer, type } | null   (R2 medya sunumu icin)
//   del(names)                      -> void
//   list({prefix, limit, cursor})   -> { blobs: [{ pathname, size, uploadedAt }], cursor, hasMore }
// R2 degiskenleri: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
"use strict";

const env = () => process.env;
const isR2 = () => !!(env().R2_ACCOUNT_ID && env().R2_ACCESS_KEY_ID && env().R2_SECRET_ACCESS_KEY && env().R2_BUCKET);
const isBlob = () => !!env().BLOB_READ_WRITE_TOKEN;
const backend = () => (isR2() ? "r2" : isBlob() ? "blob" : null);
const enabled = () => !!backend();

// ---------- R2 (S3 uyumlu API, AWS SigV4 imzali) ----------
let CLIENT = null, CKEY = "";
function r2() {
  const k = env().R2_ACCOUNT_ID + "|" + env().R2_ACCESS_KEY_ID;
  if (!CLIENT || CKEY !== k) {
    const { AwsClient } = require("aws4fetch");
    CLIENT = new AwsClient({ accessKeyId: env().R2_ACCESS_KEY_ID, secretAccessKey: env().R2_SECRET_ACCESS_KEY, service: "s3", region: "auto" });
    CKEY = k;
  }
  return CLIENT;
}
const enc = (name) => String(name).split("/").map(encodeURIComponent).join("/");
const r2url = (name, q) => "https://" + env().R2_ACCOUNT_ID + ".r2.cloudflarestorage.com/" + env().R2_BUCKET + (name != null ? "/" + enc(name) : "") + (q || "");
async function r2fetch(url, init) {
  const r = await r2().fetch(url, Object.assign({ signal: AbortSignal.timeout(15000) }, init || {}));
  return r;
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
    if (!r.ok) throw new Error("R2 yazma " + r.status);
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
