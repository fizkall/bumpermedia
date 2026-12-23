// Render (ya da herhangi bir Node sunucusu) icin Vercel uyumlu calistirici.
// vercel.json'daki redirects/rewrites/headers kurallarini uygular, api/*.js fonksiyonlarini
// Vercel'in (req, res) bicimiyle cagirir, statik dosyalari sunar ve gunluk cron'lari tetikler.
//   node server.js   (PORT ortam degiskeni, varsayilan 3000)
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;
const VC = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));

// --- Vercel kaynak kalibi -> RegExp ---
function compile(src) {
  let re = "", i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ":") {
      const m = /^:([A-Za-z_]\w*)/.exec(src.slice(i));
      if (m) {
        i += m[0].length;
        let body = "[^/]+";
        if (src[i] === "(") {
          let depth = 0, j = i;
          for (; j < src.length; j++) { if (src[j] === "\\") { j++; continue; } if (src[j] === "(") depth++; else if (src[j] === ")" && --depth === 0) break; }
          body = src.slice(i + 1, j); i = j + 1;
        } else if (src[i] === "*") { body = ".*"; i++; }
        re += "(?<" + m[1] + ">" + body + ")";
        continue;
      }
    }
    if (c === "(") { let depth = 0, j = i; for (; j < src.length; j++) { if (src[j] === "\\") { j++; continue; } if (src[j] === "(") depth++; else if (src[j] === ")" && --depth === 0) break; } re += src.slice(i, j + 1); i = j + 1; continue; }
    re += /[.*+?^${}()|[\]\\]/.test(c) ? "\\" + c : c; i++;
  }
  return new RegExp("^" + re + "$", "i");
}
const prep = (list) => (list || []).filter((r) => !r.has).map((r) => Object.assign({}, r, { re: compile(r.source) }));
const REDIRECTS = prep(VC.redirects), REWRITES = prep(VC.rewrites), HEADERS = (VC.headers || []).map((h) => Object.assign({}, h, { re: compile(h.source) }));

function match(rule, p, raw) {
  const m = rule.re.exec(p) || rule.re.exec(raw);
  return m ? m.groups || {} : null;
}
function fill(dest, groups) {
  return dest.replace(/:([A-Za-z_]\w*)\*?/g, (s, k) => (k in groups ? groups[k] : s));
}

// --- statik dosyalar (yalnizca izinli yerler) ---
const STATIC_DIRS = ["indir", "oyun-arsivi", "team-media", "docs"];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".md": "text/markdown; charset=utf-8", ".apk": "application/vnd.android.package-archive", ".mp4": "video/mp4", ".webm": "video/webm", ".pdf": "application/pdf" };
const ROOT_FILES = new Set(["osint-app.json", "admin-data.js", "bm-upload.js", "wiki-sync-client.js", "wrapped-i18n.js", "robots.txt"]);
function staticFile(p) {
  if (p === "/") p = "/index.html";
  const rel = path.posix.normalize(p).replace(/^\/+/, "");
  if (!rel || rel.includes("..")) return null;
  const top = rel.split("/")[0], ext = path.extname(rel).toLowerCase();
  const ok = rel.includes("/") ? STATIC_DIRS.includes(top) : (ROOT_FILES.has(rel) || [".html", ".png", ".ico", ".txt"].includes(ext));
  if (!ok || !TYPES[ext]) return null;
  const f = path.join(ROOT, rel);
  try { return fs.statSync(f).isFile() ? f : null; } catch (e) { return null; }
}

// --- Vercel benzeri req/res ---
const FN = new Set(fs.readdirSync(path.join(ROOT, "api")).filter((f) => f.endsWith(".js") && !f.startsWith("_")).map((f) => f.slice(0, -3)));
const cache = {};
const load = (n) => cache[n] || (cache[n] = require(path.join(ROOT, "api", n + ".js")));

async function readBody(req) {
  if (req.method === "GET" || req.method === "HEAD") return undefined;
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 8 * 1024 * 1024) break; chunks.push(c); }
  const buf = Buffer.concat(chunks);
  if (!buf.length) return undefined;
  const ct = String(req.headers["content-type"] || "").toLowerCase();
  if (ct.includes("application/json")) { try { return JSON.parse(buf.toString("utf8")); } catch (e) { return buf.toString("utf8"); } }
  if (ct.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(buf.toString("utf8")));
  if (ct.startsWith("text/")) return buf.toString("utf8");
  return buf;
}
function enhance(res) {
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (o) => { if (!res.getHeader("Content-Type")) res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(o)); return res; };
  res.send = (b) => {
    if (b == null) { res.end(); return res; }
    if (Buffer.isBuffer(b) || typeof b === "string") { if (!res.getHeader("Content-Type")) res.setHeader("Content-Type", typeof b === "string" ? "text/html; charset=utf-8" : "application/octet-stream"); res.end(b); return res; }
    return res.json(b);
  };
  res.redirect = (a, b) => { const [code, loc] = typeof a === "number" ? [a, b] : [307, a]; res.statusCode = code; res.setHeader("Location", loc); res.end(); return res; };
  return res;
}
async function runFn(name, req, res, query) {
  req.query = query;
  req.body = await readBody(req);
  try { await load(name)(req, res); }
  catch (e) {
    console.error("[fn " + name + "]", e && e.stack || e);
    if (!res.headersSent) { res.statusCode = 500; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ error: "server_error" })); }
  }
}

function notFound(res) {
  res.statusCode = 404;
  const f = path.join(ROOT, "404.html");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  fs.createReadStream(f).on("error", () => res.end("404")).pipe(res);
}

const server = http.createServer(async (req, res) => {
  enhance(res);
  const u = new URL(req.url, "http://x");
  const raw = u.pathname;
  let p; try { p = decodeURIComponent(raw); } catch (e) { p = raw; }
  // Vercel'in ziyaretci basliklari yerine Render/Cloudflare karsiliklari
  if (!req.headers["x-vercel-forwarded-for"] && req.headers["x-forwarded-for"]) req.headers["x-vercel-forwarded-for"] = req.headers["x-forwarded-for"];
  if (!req.headers["x-vercel-ip-country"] && req.headers["cf-ipcountry"]) req.headers["x-vercel-ip-country"] = req.headers["cf-ipcountry"];

  for (const h of HEADERS) if (match(h, p, raw)) for (const { key, value } of h.headers) res.setHeader(key, value);
  if (p === "/healthz") return res.status(200).send("ok");

  for (const r of REDIRECTS) {
    const g = match(r, p, raw);
    if (g) { res.statusCode = r.permanent ? 308 : 307; res.setHeader("Location", fill(r.destination, g) + u.search); return res.end(); }
  }
  const sf = staticFile(p);
  if (sf && (req.method === "GET" || req.method === "HEAD")) {
    res.setHeader("Content-Type", TYPES[path.extname(sf).toLowerCase()]);
    if (!res.getHeader("Cache-Control")) res.setHeader("Cache-Control", "public, max-age=300");
    if (req.method === "HEAD") return res.end();
    return fs.createReadStream(sf).pipe(res);
  }
  let target = p, query = Object.fromEntries(u.searchParams);
  for (const r of REWRITES) {
    const g = match(r, p, raw);
    if (!g) continue;
    const d = new URL(fill(r.destination, g), "http://x");
    target = d.pathname;
    query = Object.assign({}, query, Object.fromEntries(d.searchParams));
    break;
  }
  const fm = /^\/api\/([a-z0-9-]+)\/?$/.exec(target);
  if (fm && FN.has(fm[1])) return runFn(fm[1], req, res, query);
  const sf2 = target !== p && staticFile(target);
  if (sf2) { res.setHeader("Content-Type", TYPES[path.extname(sf2).toLowerCase()]); return fs.createReadStream(sf2).pipe(res); }
  return notFound(res);
});
server.requestTimeout = 0;
server.listen(PORT, () => console.log("Bumper Media sunucusu :" + PORT));

// --- vercel.json crons: UTC "dk saat * * *" bicimindeki gunluk isler ---
let lastTick = "";
setInterval(() => {
  const d = new Date(), key = d.toISOString().slice(0, 16);
  if (key === lastTick) return; lastTick = key;
  for (const c of VC.crons || []) {
    const [mi, ho] = c.schedule.split(" ");
    if (Number(mi) !== d.getUTCMinutes() || Number(ho) !== d.getUTCHours()) continue;
    fetch("http://127.0.0.1:" + PORT + c.path, { headers: process.env.CRON_SECRET ? { Authorization: "Bearer " + process.env.CRON_SECRET } : {} })
      .then((r) => console.log("[cron]", c.path, r.status)).catch((e) => console.warn("[cron]", c.path, e.message));
  }
}, 20000).unref();
