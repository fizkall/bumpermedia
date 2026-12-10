// Dunya FRC takimlari (herkese acik, anahtarsiz; IP basina dakikada 120 istek). Bumper OSINT "Dunya" sekmesi bunu kullanir.
// Daha yuksek sinir ve TBA'nin tum uclari icin: /api/v1/world/... ve /api/v1/tba/... (API anahtari ile).
//
//   GET /api/world                       durum: takim sayilari, son senkron zamanlari
//   GET /api/world/teams?q=&country=&state=&city=&rookie=&since=&from=&to=&has=website,instagram&sort=number|name|rookie|country&order=desc&fields=a,b&view=simple|full&limit=&offset=
//   GET /api/world/team/{n}              takimin tum bilgileri (+TBA canli: sosyal, yillar, oduller)
//   GET /api/world/team/{n}/site         takimin sitesinden toplanan metin ve linkler (OSINT)
//   GET /api/world/countries             ulkeler ve takim sayilari
"use strict";
const W = require("./_world");

const hits = new Map();
function limited(k, max) {
  const now = Date.now();
  if (hits.size > 10000) for (const [x, v] of hits) if (now - v.t > 60000) hits.delete(x);
  const h = hits.get(k);
  if (!h || now - h.t > 60000) { hits.set(k, { t: now, c: 1 }); return false; }
  return ++h.c > max;
}
function send(res, code, body, cache) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", cache || "public, max-age=120, s-maxage=600, stale-while-revalidate=3600");
  res.status(code).send(JSON.stringify(body));
}
const ATTR = { text: "Powered by The Blue Alliance", url: "https://www.thebluealliance.com" };

async function route(parts, q, opts) {
  const d = await W.data({ fresh: q.fresh === "1" });
  const [a, b, c] = parts;
  if (!a || a === "status") return [200, Object.assign({ name: "Bumper OSINT Dünya", attribution: ATTR }, W.status(d))];
  if (a === "teams" && !b) return [200, Object.assign(W.query(d, Object.assign({}, q, { maxLimit: opts.maxLimit })), { attribution: ATTR })];
  if (a === "countries" && !b) return [200, W.countries(d)];
  if (a === "team" && /^\d{1,5}$/.test(b || "")) {
    const n = Number(b);
    if (!c || c === "site") {
      const t = await W.team(d, n, { site: c === "site" || q.site === "1" });
      if (!t) return [404, { error: "Takım bulunamadı", number: n }];
      if (c === "site") return [200, { number: n, siteContent: t.siteContent || null, website: t.website || null }];
      return [200, Object.assign(t, { attribution: ATTR })];
    }
  }
  return [404, { error: "Bilinmeyen uç nokta" }];
}

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") { res.setHeader("Access-Control-Allow-Origin", "*"); res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS"); return res.status(204).end(); }
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "Sadece GET" }, "no-store");
  const ip = String((req.headers || {})["x-forwarded-for"] || "").split(",")[0].trim() || "x";
  if (limited(ip, 120)) { res.setHeader("Retry-After", "60"); return send(res, 429, { error: "Çok fazla istek; daha fazlası için /api/v1 anahtarı kullan" }, "no-store"); }
  const q = req.query || {};
  const parts = String(q.p || "").split("/").filter(Boolean).slice(0, 3);
  try {
    const [code, body] = await route(parts, q, { maxLimit: 500 });
    return send(res, code, body, code === 200 && q.fresh !== "1" ? undefined : "no-store");
  } catch (e) {
    return send(res, 500, { error: "Sunucu hatası" }, "no-store");
  }
};
module.exports.route = route;
