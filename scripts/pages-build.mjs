// GitHub Pages icin statik paket: _site/. Sayfalardaki /api, /mcp, /oauth isteklerini
// Render'daki sunucuya (API_ORIGIN) yonlendiren kucuk bir betik her HTML'e eklenir.
import fs from "node:fs";
import path from "node:path";
const API = process.env.API_ORIGIN || "https://api.bumpermedia.online";
const OUT = "_site";
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT);
const SHIM = `<script>(function(){var A=${JSON.stringify(API)},R=/^\\/(api|mcp|oauth|m)(\\/|\\?|$)/;function fx(u){return typeof u==="string"&&R.test(u)?A+u:u}window.__BM_API=A;var f=window.fetch;if(f)window.fetch=function(u,o){if(u&&typeof u==="object"&&u.url&&R.test(new URL(u.url).pathname)&&new URL(u.url).origin===location.origin)u=A+new URL(u.url).pathname+new URL(u.url).search;return f.call(this,fx(u),o)};var X=XMLHttpRequest.prototype,xo=X.open;X.open=function(m,u){arguments[1]=fx(u);return xo.apply(this,arguments)};if(navigator.sendBeacon){var sb=navigator.sendBeacon.bind(navigator);navigator.sendBeacon=function(u,d){return sb(fx(u),d)}}})()</script>`;
// meta charset ilk 1024 baytta kalmali; betik onun arkasina eklenir (yoksa <head>'den sonra, charset ile birlikte)
const inject = (s) => /<meta[^>]+charset[^>]*>/i.test(s) ? s.replace(/<meta[^>]+charset[^>]*>/i, (m) => m + SHIM) : s.replace(/<head[^>]*>/i, (m) => m + '<meta charset="utf-8">' + SHIM);
const root = fs.readdirSync(".");
for (const f of root) {
  const ext = path.extname(f);
  if (ext === ".html") fs.writeFileSync(path.join(OUT, f), inject(fs.readFileSync(f, "utf8")));
  else if ([".png", ".ico", ".txt"].includes(ext) || ["admin-data.js", "bm-upload.js", "wiki-sync-client.js", "wrapped-i18n.js"].includes(f)) fs.copyFileSync(f, path.join(OUT, f));
}
const app = JSON.parse(fs.readFileSync("osint-app.json", "utf8"));
fs.writeFileSync(path.join(OUT, "osint-app.json"), JSON.stringify(inject(app)).replace(/<\//g, "<\\/"));
for (const d of ["indir", "oyun-arsivi", "team-media", "docs"]) fs.cpSync(d, path.join(OUT, d), { recursive: true });
fs.writeFileSync(path.join(OUT, "CNAME"), "bumpermedia.online\n");
fs.writeFileSync(path.join(OUT, ".nojekyll"), "");
console.log("Pages paketi hazir:", fs.readdirSync(OUT).length, "oge, API:", API);
