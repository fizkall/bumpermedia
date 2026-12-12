// Arama motorlari icin: /sitemap.xml (tum takim sayfalari) ve /takimlar (tum takimlara baglanti veren dizin)
"use strict";
const W = require("./_world");
const SITE = "https://bumpermedia.online";
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function sitemap(req, res) {
  const d = await W.data();
  const day = new Date().toISOString().slice(0, 10);
  const u = (loc, pr, cf) => "<url><loc>" + loc + "</loc><lastmod>" + day + "</lastmod><changefreq>" + cf + "</changefreq><priority>" + pr + "</priority></url>";
  const out = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    u(SITE + "/", "1.0", "daily"), u(SITE + "/takimlar", "0.9", "daily"), u(SITE + "/hakkimizda", "0.9", "monthly"), u(SITE + "/claude", "0.6", "monthly"), u(SITE + "/oyun-arsivi", "0.6", "monthly"), u(SITE + "/wrapped", "0.5", "monthly"), u(SITE + "/privacy", "0.2", "yearly")];
  for (const t of d.teams) out.push(u(SITE + "/takim/" + t.number, t.status === "aktif" ? "0.8" : "0.6", "weekly"));
  try { for (const p of await require("./_kb").sitemapUrls()) out.push(u(SITE + p, p.split("/").length > 3 ? "0.6" : "0.7", "weekly")); } catch (e) {}
  out.push("</urlset>");
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=43200");
  return res.status(200).send(out.join("\n"));
}

async function index(req, res) {
  const d = await W.data();
  const by = new Map();
  for (const t of d.teams) { const k = t.country || "Diğer"; if (!by.has(k)) by.set(k, []); by.get(k).push(t); }
  const cs = [...by.entries()].sort((a, b) => b[1].length - a[1].length);
  const body = cs.map(([c, ts]) => '<section><h2 id="' + esc(encodeURIComponent(c)) + '">' + esc(c) + " (" + ts.length + ')</h2><ul class="cols">' +
    ts.map((t) => '<li><a href="/takim/' + t.number + '">' + t.number + " " + esc(t.name || "Team " + t.number) + "</a>" + (t.city ? ' <span class="mu">' + esc(t.city) + "</span>" : "") + (t.status === "aktif" ? ' <span class="a">aktif</span>' : "") + "</li>").join("") + "</ul></section>").join("");
  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tüm FRC takımları (${d.teams.length}) – Bumper Media</title><meta name="description" content="Dünyadaki ${d.teams.length} FRC (FIRST Robotics Competition) takımının ansiklopedi sayfaları: ödüller, sponsorlar, sezonlar, konum ve iletişim. ${cs.length} ülke.">
<link rel="canonical" href="${SITE}/takimlar"><link rel="icon" href="/favicon.ico">
<style>body{margin:0;font:15px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;background:#fff;color:#202122}main{max-width:1180px;margin:0 auto;padding:16px}a{color:#3366cc;text-decoration:none}h1{font:400 2rem Georgia,serif;border-bottom:1px solid #a2a9b1}h2{font:400 1.4rem Georgia,serif;border-bottom:1px solid #a2a9b1;margin-top:28px}ul.cols{columns:3 260px;padding-left:18px}.mu{color:#54595d;font-size:.85em}.a{color:#1f9d68;font-size:.8em}nav a{margin-right:10px;white-space:nowrap}@media (prefers-color-scheme:dark){body{background:#101418;color:#eaecf0}a{color:#88a3e8}.mu{color:#a2a9b1}}</style></head>
<body><main><p><a href="/"><b>Bumper Media</b></a></p><h1>Tüm FRC takımları</h1><p class="mu">${d.teams.length} takım · ${cs.length} ülke · aktif: 2026 veya 2027 sezonunda yarışan takımlar</p>
<nav>${cs.map(([c, ts]) => '<a href="#' + esc(encodeURIComponent(c)) + '">' + esc(c) + " (" + ts.length + ")</a>").join("")}</nav>${body}
<p class="mu">Veriler: The Blue Alliance, Statbotics ve Bumper OSINT.</p></main></body></html>`;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=600, s-maxage=43200");
  return res.status(200).send(html);
}
module.exports = { sitemap, index };
