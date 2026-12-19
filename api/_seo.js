// Arama motorlari icin: /sitemap.xml (tum takim sayfalari) ve /takimlar (tum takimlara baglanti veren dizin)
"use strict";
const P = require("./_panel");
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
  const act = d.teams.filter((t) => t.status === "aktif").length;
  const body = cs.map(([c, ts]) => '<section data-c><h2 id="' + esc(encodeURIComponent(c)) + '">' + esc(c) + ' <span class="n">' + ts.length + '</span></h2><ul class="cols">' +
    ts.map((t) => '<li><a href="/takim/' + t.number + '"><span class="plate">' + t.number + '</span><span class="tn">' + esc(t.name || "Team " + t.number) + (t.city ? '<small>' + esc(t.city) + "</small>" : "") + "</span>" + (t.status === "aktif" ? '<span class="a">Aktif</span>' : "") + "</a></li>").join("") + "</ul></section>").join("");
  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tüm FRC takımları (${d.teams.length}) – Bumper Media</title><meta name="description" content="Dünyadaki ${d.teams.length} FRC (FIRST Robotics Competition) takımının ansiklopedi sayfaları: ödüller, sponsorlar, sezonlar, konum ve iletişim. ${cs.length} ülke.">
<link rel="canonical" href="${SITE}/takimlar"><link rel="icon" href="/favicon.ico">${P.MODE}
<style>body{margin:0;font:15px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}main{max-width:1240px;margin:0 auto;padding:18px 16px 40px}a{text-decoration:none}.mu{color:var(--p-mute);font-size:.85em}
.cnav{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;padding:4px;background:var(--p-surf);border:1px solid var(--p-line);border-radius:14px;margin:0 0 6px}.cnav::-webkit-scrollbar{display:none}
.cnav a{flex:none;color:var(--p-mute);padding:6px 12px;border-radius:10px;font-size:.84rem;white-space:nowrap;display:inline-flex;gap:7px;align-items:center}.cnav a:hover{background:var(--p-hov);color:var(--p-ink)}.cnav a i{font-style:normal;font-size:.72rem;font-weight:700;background:var(--p-hov);color:var(--p-ink);border-radius:999px;padding:1px 7px}
.flt{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:0 0 14px}.flt input[type=search]{flex:1 1 320px;background:var(--p-surf);border:1px solid var(--p-line);border-radius:14px;color:var(--p-ink);padding:10px 14px;font:inherit;outline:0}.flt input[type=search]:focus{border-color:color-mix(in srgb,var(--p-g) 55%,transparent);box-shadow:0 0 0 3px var(--p-gd)}
.sw{display:inline-flex;align-items:center;gap:8px;font-size:.86rem;cursor:pointer;user-select:none}.sw input{appearance:none;-webkit-appearance:none;width:34px;height:20px;border-radius:999px;background:var(--p-hov);border:1px solid var(--p-line);position:relative;margin:0;cursor:pointer}.sw input::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#8b9099;transition:left .15s}.sw input:checked{background:var(--p-lime);border-color:var(--p-lime)}.sw input:checked::after{left:16px;background:#0b0c0e}
section{background:var(--p-surf);border:1px solid var(--p-line);border-radius:20px;padding:4px 16px 12px;margin:12px 0}section h2 .n{font-size:.72rem;font-weight:700;background:var(--p-hov);border-radius:999px;padding:2px 8px;color:var(--p-mute)}
ul.cols{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:6px}
ul.cols a{display:flex;align-items:center;gap:10px;padding:7px 9px;border:1px solid transparent;border-radius:12px;color:var(--p-ink)}ul.cols a:hover{background:var(--p-hov);border-color:var(--p-line)}
ul.cols .plate{min-width:54px;text-align:center}.tn{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;font-size:.9rem}.tn small{display:block;color:var(--p-mute);font-weight:400;font-size:.76rem}
.a{font-size:.7rem;font-weight:700;color:var(--p-lime);background:color-mix(in srgb,var(--p-lime) 15%,transparent);border-radius:999px;padding:2px 8px}
[hidden]{display:none!important}</style>${P.style({})}</head>
<body>${P.topbar("takimlar", { action: "/takimlar", ph: "Takım ara" })}<main><h1>Tüm FRC takımları</h1><p class="mu">Aktif: 2026 veya 2027 sezonunda yarışan takımlar</p>
<div class="pills"><span class="pill"><b>${d.teams.length.toLocaleString("tr")}</b> takım</span><span class="pill ok"><b>${act.toLocaleString("tr")}</b> aktif</span><span class="pill"><b>${cs.length}</b> ülke</span><span class="pill"><b>${(by.get("Türkiye") || by.get("Turkey") || []).length}</b> Türkiye</span></div>
<nav class="cnav" aria-label="Ülkeler">${cs.map(([c, ts]) => '<a href="#' + esc(encodeURIComponent(c)) + '">' + esc(c) + "<i>" + ts.length + "</i></a>").join("")}</nav>
<div class="flt"><input type="search" id="tf" placeholder="Bu listede süz: numara, ad, şehir" aria-label="Takımları süz" autocomplete="off"><label class="sw"><input type="checkbox" id="ta">Yalnızca aktif</label></div>${body}
<p class="mu">Veriler: The Blue Alliance, Statbotics ve Bumper OSINT.</p></main>
<script>(function(){var f=document.getElementById("tf"),a=document.getElementById("ta"),q0=new URLSearchParams(location.search).get("q");function fo(s){return String(s||"").toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g,"")}var L=[].slice.call(document.querySelectorAll("ul.cols li")).map(function(li){return[li,fo(li.textContent),!!li.querySelector(".a")]});var t;function run(){var w=fo(f.value).split(/\s+/).filter(Boolean),ao=a.checked;L.forEach(function(x){x[0].hidden=!(w.every(function(k){return x[1].indexOf(k)>=0})&&(!ao||x[2]))});document.querySelectorAll("section[data-c]").forEach(function(s){s.hidden=!s.querySelector("li:not([hidden])")})}f.oninput=function(){clearTimeout(t);t=setTimeout(run,120)};a.onchange=run;if(q0){f.value=q0;var pq=document.getElementById("pq");pq&&(pq.value=q0);run()}})()</script></body></html>`;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=600, s-maxage=43200");
  return res.status(200).send(html);
}
module.exports = { sitemap, index };
