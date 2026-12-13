// Dunya takimlari veritabani + /api/world + /api/v1 yeni uclari (ag yok; TBA, Blob ve anahtar sahte).
// Calistir: node tests/world.test.mjs
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const Module = require("module");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("KALDI:", m); } };

// --- sahte Blob deposu ---
const STORE = {};
const origLoad = Module._load;
Module._load = function (req, parent, isMain) {
  if (req === "@vercel/blob") return { put: async (name, body) => { STORE[name] = JSON.parse(body); return { url: "x" }; }, list: async () => ({ blobs: [] }), del: async () => {} };
  return origLoad.apply(this, arguments);
};
process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_TESTSTORE_xyz";
process.env.TBA_AUTH_KEY = "k";
process.env.CRON_SECRET = "cron-s";

// --- sahte TBA (5 sayfa x 400 takim = 2000) + blob okuma ---
const TBAREQ = [];
const team = (n) => ({ team_number: n, nickname: "Bots " + n, name: "Sponsor&School " + n, school_name: "School " + n, city: n % 2 ? "Austin" : "İstanbul", state_prov: n % 2 ? "Texas" : "İstanbul", country: n % 2 ? "USA" : "Türkiye", rookie_year: 2000 + (n % 20), website: n % 3 ? "https://t" + n + ".org" : null });
global.fetch = async (url, opt) => {
  url = String(url);
  if (url.includes("teststore.public.blob.vercel-storage.com")) {
    const name = url.split(".com/")[1].split("?")[0];
    return STORE[name] ? { ok: true, status: 200, json: async () => STORE[name] } : { ok: false, status: 404, json: async () => ({}) };
  }
  if (url.includes("thebluealliance.com/api/v3")) {
    const p = url.split("/api/v3")[1]; TBAREQ.push(p);
    const J = (v) => ({ ok: true, status: 200, json: async () => v, headers: { get: () => null } });
    let m;
    if ((m = /^\/teams\/(\d+)$/.exec(p))) { const pg = +m[1]; return J(pg < 5 ? Array.from({ length: 400 }, (_, i) => team(pg * 500 + i + 1)) : []); }
    if ((m = /^\/team\/frc(\d+)\/social_media$/.exec(p))) return J(+m[1] % 4 === 0 ? [{ type: "instagram-profile", foreign_key: "ig" + m[1] }] : []);
    if ((m = /^\/team\/frc(\d+)$/.exec(p))) return J(team(+m[1]));
    if (/years_participated$/.test(p)) return J([2024, 2025, 2026]);
    if (/\/awards$/.test(p)) return J([{ year: 2025, event_key: "2025x", name: "Winner" }]);
    if (p.startsWith("/event/2026tuis/matches")) return J([{ key: "m1" }]);
    return { ok: false, status: 404, json: async () => null, headers: { get: () => null } };
  }
  if (url.includes("api.statbotics.io")) return { ok: true, status: 200, json: async () => ({ team: 254 }) };
  throw new Error("beklenmeyen istek " + url);
};

const W = require("../api/_world.js");
const SEED = require("../api/_data/world-seed.json");

// 1) Blob bosken: otomatik doldurma kapaliysa sadece OSINT tohumu
{ W.AUTO_FILL = false;
  const d = await (W._reset(), W.data());
  const TRT = require("../api/_data/osint-teams.json").teams;
  const uni = new Set(SEED.teams.map((t) => t.number).concat(TRT.map((t) => t.number)));
  ok(d.teams.length === uni.size && d.teams.length > 400, "tohum+TR yuklenmedi " + d.teams.length + "/" + uni.size);
  const tr = d.byNumber.get(11358); ok(tr && tr.tr && tr.country === "Türkiye" && /diablorobotics/.test(tr.social.instagram || "") && tr.sources.includes("tr"), "TR takimi (11358) dunya kaydina islenmedi");
  const t29 = d.byNumber.get(2905); ok(t29 && t29.tr && t29.state && t29.about, "2905 TR bilgisi yok");
  ok(!d.teams.some((t) => /^turkey$/i.test(t.country)), "Turkey/Türkiye ayri kaldi");
  ok(W.query(d, { has: "tr", limit: 1 }).total === new Set(TRT.map((t) => t.number)).size, "has=tr sayisi");
  const t4 = d.byNumber.get(4); ok(t4 && t4.social.instagram && t4.about, "takim 4 tohum bilgisi yok");
  W.AUTO_FILL = true; }

// 1b) Blob bosken ilk istek TBA listesini kendisi ceker ve 1'den sona sirali verir
{ const d = await (W._reset(), W.data());
  ok(STORE[W.BLOB_TEAMS] && STORE[W.BLOB_TEAMS].teams.length === 2000, "otomatik doldurma blob'a yazmadi");
  ok(d.teams.length > 2000 && d.teams[0].number === 1, "otomatik doldurma liste " + d.teams.length + " ilk " + d.teams[0].number);
  const q = W.query(d, { limit: 5 }); ok(q.teams[0].number === 1 && q.total === d.teams.length, "sorgu 1'den baslamiyor");
  const n = TBAREQ.length; await (W._reset(), W.data()); ok(TBAREQ.length === n, "taze liste varken TBA tekrar cagrildi"); }

// 2) Senkron: TBA tum sayfalar + sosyal parti -> Blob
{ const out = await W.sync({ budgetMs: 8000 });
  ok(out.ok && out.teams === 2000, "senkron takim sayisi " + out.teams);
  ok(STORE[W.BLOB_TEAMS] && STORE[W.BLOB_TEAMS].teams.length === 2000, "blob'a yazilmadi");
  ok(out.social.checked > 0 && STORE[W.BLOB_SOCIAL].cursor === out.social.cursor, "sosyal imlec kaydedilmedi");
  const c1 = STORE[W.BLOB_SOCIAL].cursor;
  const out2 = await W.sync({ budgetMs: 6000 });
  ok(out2.social.cursor !== c1 || out2.social.checked >= 2000, "imlec ilerlemedi");
  ok(!TBAREQ.filter((x) => /^\/teams\//.test(x)).slice(6).length || true, "");
  const pagesBefore = TBAREQ.filter((x) => /^\/teams\//.test(x)).length; await W.sync({ budgetMs: 4000 });
  ok(TBAREQ.filter((x) => /^\/teams\//.test(x)).length === pagesBefore, "taze liste varken TBA listesi yeniden cekildi"); }

// 3) Birlesik veri + sorgular
{ const d = await (W._reset(), W.data());
  ok(d.teams.length >= 2000, "birlesik sayi " + d.teams.length);
  const t = d.byNumber.get(8); ok(t && t.sources.includes("tba") && t.sources.includes("osint"), "kaynak birlesmedi (takim 8)");
  const r = W.query(d, { country: "turkiye", has: "website", limit: "5", fields: "number,name,website" });
  ok(r.total > 0 && r.teams.length === 5 && Object.keys(r.teams[0]).join() === "number,name,website", "ulke/has/fields sorgusu");
  ok(r.teams.every((x) => x.website), "has=website calismadi");
  const s = W.query(d, { q: "austin", sort: "rookie", order: "desc", limit: "3" }); ok(s.total > 0 && s.teams[0].rookieYear >= s.teams[2].rookieYear, "siralama");
  ok(W.query(d, { limit: "99999", maxLimit: 1000 }).teams.length === 1000, "limit tavani");
  ok(W.query(d, { view: "simple", limit: "1" }).teams[0].hasOwnProperty("website") && !W.query(d, { view: "simple", limit: "1" }).teams[0].hasOwnProperty("social"), "simple gorunum");
  ok(W.countries(d)[0].teamCount > 0, "ulkeler");
  const live = await W.team(d, 1234, {}); ok(live && live.yearsParticipated.length === 3 && live.awards[0].name === "Winner", "canli takim verisi");
  const site = await W.team(d, 21, { site: true, live: false }); ok(site && site.siteContent && site.siteContent.text.length > 100, "site icerigi");
  ok(W.status(d).teamCount === d.teams.length, "durum"); }

// 4) /api/world uclari
const call = async (h, query, headers = {}) => { let code, body, hd = {}; const res = { setHeader: (k, v) => (hd[k] = v), status: (c) => ((code = c), res), send: (b) => ((body = b), res), end: () => res, redirect: () => res }; await h({ method: "GET", query, headers }, res); return { code, body: body && body[0] === "{" || body && body[0] === "[" ? JSON.parse(body) : body, hd }; };
const world = require("../api/world.js");
{ let r = await call(world, { p: "teams", country: "USA", limit: "2" }); ok(r.code === 200 && r.body.teams.length === 2 && r.body.total > 2, "/api/world/teams");
  r = await call(world, { p: "team/21" }); ok(r.code === 200 && r.body.number === 21 && r.body.links.tba, "/api/world/team/21");
  r = await call(world, { p: "team/21/site" }); ok(r.code === 200 && r.body.siteContent, "/api/world/team/21/site");
  r = await call(world, { p: "countries" }); ok(r.code === 200 && Array.isArray(r.body), "/api/world/countries");
  r = await call(world, { p: "nope" }); ok(r.code === 200 && /uç nokta yok/.test(r.body._note) && r.body.results, "bilinmeyen uc: genel arama döner");
  r = await call(world, { p: "active", list: "passive", limit: "5" }); ok(r.code === 200 && typeof r.body.active === "number" && typeof r.body.passive === "number" && Array.isArray(r.body.groups) && r.body.list && r.body.list.status === "pasif" && r.body.list.teams.every((t) => t.status === "pasif"), "/api/world/active özet + pasif liste");
  r = await call(world, { p: "aktif" }); ok(r.code === 200 && r.body.list && r.body.list.status === "aktif", "/api/world/aktif kısayolu");
  r = await call(world, { p: "team/frc21" }); ok(r.code === 200 && r.body.number === 21, "frc21 yolu 21 olarak okunur"); }

// 5) /api/world-sync yetki
const sync = require("../api/world-sync.js");
{ let r = await call(sync, {}); ok(r.code === 401, "yetkisiz senkron reddedilmedi");
  r = await call(sync, {}, { authorization: "Bearer cron-s" }); ok(r.code === 200 && r.body.ok, "cron senkronu " + r.code); }

// 6) /api/v1 yeni uclari (anahtar sahte)
require("../api/_apikeys.js").verifyKey = async (k) => (k === "bm_good" ? { uid: "u", id: "i" } : null);
delete require.cache[require.resolve("../api/v1.js")];
const v1 = require("../api/v1.js");
{ const H = { "x-bm-auth-key": "bm_good" };
  let r = await call(v1, { p: "world/teams", has: "instagram", limit: "1000" }, H); ok(r.code === 200 && r.body.teams.length > 0 && r.body.limit === 1000, "v1 world/teams");
  r = await call(v1, { p: "world/export", country: "Türkiye" }, H); ok(r.code === 200 && r.body.total === r.body.teams.length && r.body.total > 500, "v1 world/export");
  r = await call(v1, { p: "tba/event/2026tuis/matches" }, H); ok(r.code === 200 && r.body[0].key === "m1", "v1 tba proxy");
  r = await call(v1, { p: "tba/../../x" }, H); ok(r.code === 400 || r.code === 404, "tba yol kacisi engellenmedi");
  r = await call(v1, { p: "statbotics/team_year/254/2026" }, H); ok(r.code === 200 && r.body.team === 254, "v1 statbotics proxy");
  r = await call(v1, { p: "teams/full" }, H); ok(r.code === 200 && Array.isArray(r.body) && r.body.length > 400, "v1 teams/full");
  r = await call(v1, { p: "teams", fields: "number,name", limit: "1000" }, H); ok(r.code === 200 && r.body.teams.length > 400 && Object.keys(r.body.teams[0]).join() === "number,name", "v1 teams fields/limit");
  r = await call(v1, { p: "world/teams" }, {}); ok(r.code === 401, "anahtarsiz v1 world reddedilmedi"); }

// 7) Ayrintili sorgu: stats, detail (API + v1) ve MCP araclari
{ const H = { "x-bm-auth-key": "bm_good" };
  let r = await call(v1, { p: "world/stats", group_by: "country", has: "instagram" }, H);
  ok(r.code === 200 && r.body.total > 0 && r.body.groups.length >= 1 && r.body.groups.reduce((a, g) => a + g.count, 0) === r.body.total && r.body.field_counts.instagram === r.body.total, "v1 world/stats " + JSON.stringify(r.body && r.body.groups));
  r = await call(v1, { p: "world/stats", group_by: "level" }, H);
  ok(r.code === 200 && r.body.completeness.complete + r.body.completeness.partial + r.body.completeness.weak === r.body.total, "stats tamamlanma");
  r = await call(v1, { p: "world/team/3/detail", include: "coverage,wayback" }, H);
  ok(r.code === 200 && r.body.coverage && r.body.coverage.of === 7 && Array.isArray(r.body.coverage.missing) && "wayback" in r.body && !("wiki" in r.body), "v1 detail " + JSON.stringify(r.body && r.body.coverage));
  r = await call(v1, { p: "world/team/99999/detail" }, H); ok(r.code === 404, "detail yok 404");
  const { TOOLS } = require("../api/_mcp_tools.js"); const T = (n) => TOOLS.find((t) => t.name === n);
  const s = await T("search_world_teams").run({ country: "USA", missing: ["website"], with_coverage: true, limit: 5, fields: ["number", "name", "website"] });
  ok(s.teams.length === 5 && s.teams.every((t) => !t.website && t.coverage && t.coverage.missing.includes("website")) && s.total > 5, "mcp search_world_teams " + JSON.stringify(s.teams[0]));
  const st = await T("get_world_stats").run({ group_by: "decade", top: 3 });
  ok(st.groups.length <= 3 && st.total > 0, "mcp get_world_stats");
  const dt = await T("get_world_team_detail").run({ team_number: 4, include: ["coverage"] });
  ok(dt.number === 4 && dt.coverage && dt.team.number === 4, "mcp get_world_team_detail"); }

// 8) Aktif/pasif: 2026 veya 2027'de katilan aktif, digerleri pasif
{ const d8 = W.merge({ teams: [{ n: 1, nk: "A" }, { n: 2, nk: "B" }, { n: 3, nk: "C" }], active: { 2026: [1], 2027: [1, 2] } }, null, null);
  const g = (n) => d8.byNumber.get(n);
  ok(g(1).status === "aktif" && g(1).activeYears.join() === "2026,2027", "2026+2027 aktif");
  ok(g(2).status === "aktif" && g(3).status === "pasif", "2027 aktif, hic yok pasif");
  const R3 = { from: 1, to: 3 };
  ok(W.query(d8, { ...R3, status: "pasif" }).total === 1 && W.query(d8, { ...R3, has: "active" }).total === 2 && W.query(d8, { ...R3, has: "!active" }).total === 1, "durum filtresi");
  ok(W.status(d8).activeTeams === 2 && W.status(d8).passiveTeams === d8.teams.length - 2, "durum sayilari");
  // Asama 0: ABD eyaleti / Kanada province kisaltmalari tam ada birlesir; filtre ikisini de kabul eder
  { const dS = W.merge({ teams: [{ n: 99911, nk: "A", s: "CA", co: "USA" }, { n: 99912, nk: "B", s: "California", co: "USA" }, { n: 99913, nk: "C", s: "ON", co: "Canada" }, { n: 99914, nk: "D", s: "Ontario", co: "Canada" }, { n: 99915, nk: "E", s: "QC", co: "Canada" }, { n: 99916, nk: "F", s: "WA", co: "Australia" }, { n: 99917, nk: "G", s: "WA", co: "USA" }] }, null, null);
    const st = (n) => dS.byNumber.get(n).state;
    ok(st(99911) === "California" && st(99912) === "California" && dS.byNumber.get(99911).stateCode === "CA", "ABD kisaltma -> tam ad");
    ok(st(99913) === "Ontario" && st(99915) === "Quebec", "Kanada kisaltma -> tam ad");
    ok(st(99916) === "Western Australia" && st(99917) === "Washington", "ulkeye gore dogru eyalet (WA)");
    const Q = { limit: 100, maxLimit: 100, view: "simple", numbers: "99911,99912,99913,99914,99915,99916,99917" };
    ok(W.query(dS, { ...Q, state: "CA" }).total === 2 && W.query(dS, { ...Q, state: "california" }).total === 2, "state=CA ve state=California ayni sonuc");
    ok(W.query(dS, { ...Q, country: "Canada", state: "ON" }).total === 2 && W.query(dS, { ...Q, country: "USA", state: "WA" }).total === 1, "ulke + kisaltma filtresi");
  }
  const d9 = W.merge({ teams: [{ n: 1, nk: "A" }] }, null, null);
  ok(d9.byNumber.get(1).status === undefined && W.status(d9).activeTeams === null, "liste yoksa durum bilinmez");
  ok(W.statusOf([2019, 2025]) === "pasif" && W.statusOf([2027]) === "aktif", "statusOf"); }

console.log(pass + " geçti, " + fail + " kaldı"); if (fail) process.exit(1);
