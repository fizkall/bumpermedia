// FRC Takim Arsivi: APK JSON aktarimi, yonetici duzenlemesi, sunucu botu (site/Wayback/yapay zeka), yetki, filtreler.
// Ag yok: Blob, TBA, takim sitesi, Wayback ve yapay zeka sahte. Calistir: node tests/archive.test.mjs
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const Module = require("module");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("KALDI:", m); } };

const STORE = {}, PUTS = [];
const origLoad = Module._load;
Module._load = function (req) {
  if (req === "@vercel/blob") return {
    put: async (name, body, o) => { PUTS.push(name); STORE[name] = Buffer.isBuffer(body) ? body : JSON.parse(body); return { url: "https://teststore.public.blob.vercel-storage.com/" + name }; },
    list: async () => ({ blobs: [] }), del: async () => {},
  };
  return origLoad.apply(this, arguments);
};
process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_TESTSTORE_xyz";
process.env.TBA_AUTH_KEY = "k";
process.env.CRON_SECRET = "cron-s";
process.env.ARCHIVE_KEY = "arsiv-anahtar-test-0123456789abcdef";
process.env.GROQ_API_KEY = "g";
delete process.env.BRAVE_SEARCH_API_KEY;

const J = (v, st) => ({ ok: (st || 200) < 400, status: st || 200, json: async () => v, text: async () => JSON.stringify(v), headers: { get: (h) => (/content-type/i.test(h) ? "application/json" : null) } });
const H = (html, st) => ({ ok: (st || 200) < 400, status: st || 200, url: "", text: async () => html, headers: { get: (h) => (/content-type/i.test(h) ? "text/html; charset=utf-8" : null) } });
const SITE = `<html><head><title>Team 77 Robo</title><meta name="description" content="FRC team 77"><meta property="og:image" content="/img/hero.jpg"></head>
<body><header><img src="/img/logo.png" alt="Team logo"></header><p>We are FRC Team 99077 since 2001. Sponsors: Acme, Globex. We build robots and run outreach events for our community every season. We build robots and run outreach events for our community every season. We build robots and run outreach events for our community every season. </p>
<a href="https://www.instagram.com/team77robo/">IG</a><a href="https://www.youtube.com/@team77">YT</a><a href="mailto:hi@team77.org">Mail</a>
<script>var x="<a href='https://evil.example'>"</script><footer>Team 77 · 1 Robot Way · Springfield</footer></body></html>`;
let LLMCALLS = 0;
global.fetch = async (url, opt) => {
  url = String(url);
  if (url.includes("teststore.public.blob.vercel-storage.com")) {
    const name = url.split(".com/")[1].split("?")[0];
    return STORE[name] && !Buffer.isBuffer(STORE[name]) ? J(STORE[name]) : { ok: false, status: 404, json: async () => ({}) };
  }
  if (url.includes("thebluealliance.com/api/v3")) {
    const p = url.split("/api/v3")[1];
    let m;
    if ((m = /^\/teams\/(\d+)$/.exec(p))) return J(+m[1] === 0 ? [{ team_number: 99077, nickname: "Robo 77", country: "USA" }, { team_number: 99088, nickname: "Down 88", website: "http://down88.org" }] : []);
    if (p === "/team/frc99077") return J({ team_number: 99077, nickname: "Robo 77", city: "Springfield", country: "USA", website: "https://team77.org", rookie_year: 2001 });
    if (p === "/team/frc99088") return J({ team_number: 99088, nickname: "Down 88", website: "http://down88.org" });
    if (/social_media$/.test(p)) return J([]);
    return { ok: false, status: 404, json: async () => null, headers: { get: () => null } };
  }
  if (url.startsWith("https://team77.org")) { const r = H(SITE); r.url = "https://team77.org/"; return r; }
  if (url.startsWith("http://down88.org")) throw new Error("ECONNREFUSED");
  if (url.startsWith("https://archive.org/wayback/available")) return J({ archived_snapshots: { closest: { available: true, url: "http://web.archive.org/web/2019/http://down88.org/" } } });
  if (url.startsWith("https://web.archive.org/web/2019/")) { const r = H("<html><body><p>Team 88 Down was here, robotics since 2002 and more text " + "x ".repeat(150) + "</p><a href='https://twitter.com/down88'>t</a></body></html>"); r.url = url; return r; }
  if (url.includes("api.groq.com")) {
    LLMCALLS++;
    const b = JSON.parse(opt.body); const u = b.messages[1].content;
    const team = /#(\d+)/.exec(u)[1];
    return J({ model: "m", choices: [{ message: { content: JSON.stringify(team === "99077" ? { about: "Takım 77, 2001'den beri yarışıyor.", sponsors: ["Acme", "Globex"], awards: [], contact: "1 Robot Way", email: ["hi@team77.org"], isTeamSite: true } : { about: "Takım 88 tanıtımı.", sponsors: [], awards: ["2019 Winner"], isTeamSite: true }) } }] });
  }
  if (url.includes("api.statbotics.io")) return J({});
  throw new Error("beklenmeyen istek " + url);
};

const W = require("../api/_world.js");
const A = require("../api/_archive.js");
W.AUTO_FILL = false;
const fresh = async () => (W._reset(), W.data());

// 1) APK kaydi -> dunya kaydi
{ const c = A.fromArsiv({ no: 5, isim: "Five", site: "http://five.org (site kapandı) ", instagram: "https://instagram.com/five", eposta: "A@B.com", sponsorlar: "X\nY", bot: "2026-12-08T00:00:00Z", yzBekle: 1, siteVeri: "metin", siteLink: "Linkler:\nhttps://five.org/a" });
  ok(c.rec.website === "http://five.org" && c.rec.social.instagram === "https://instagram.com/five" && c.rec.email[0] === "a@b.com", "fromArsiv alanlar " + JSON.stringify(c.rec));
  ok(c.rec.sponsors.length === 2 && c.rec.searchedAt && c.rec.aiPending === 1 && c.site.links[0] === "https://five.org/a", "fromArsiv durum/site");
  ok(A.fromArsiv({ no: 0 }) === null && A.fromArsiv({ no: "x" }) === null, "gecersiz no"); }

// 2) Aktarim: gorsel Blob'a, kayit arsive, dunya listesinde gorunur
const PNG = "data:image/webp;base64," + Buffer.alloc(300, 7).toString("base64");
{ const r = await A.importTeams([{ no: 99001, isim: "Yeni Takım", instagram: "https://www.instagram.com/yeni", logo: PNG, fotolar: [PNG, "https://x.org/a.jpg"], siteVeri: "site metni" }, { no: -3 }], { by: "test" });
  ok(r.ok === 1 && r.skipped === 1 && r.images === 2 && r.sites === 1, "aktarim sayilari " + JSON.stringify(r));
  ok(PUTS.includes("team-media/99001/logo.webp") && STORE["world/site/99001.json"].text === "site metni", "gorsel/site blob");
  const d = await fresh(); const t = d.byNumber.get(99001);
  ok(t && t.name === "Yeni Takım" && /team-media\/99001\/logo\.webp$/.test(t.logo) && t.photos.length === 2 && t.sources.includes("arsiv"), "aktarilan takim dunya listesinde " + JSON.stringify(t && t.photos));
  const s = await W.team(d, 99001, { site: true, live: false }); ok(s && s.siteContent && s.siteContent.text === "site metni", "site metni Blob'dan"); }

// 3) Duzenleme: alan ekle, sil (tohumdaki degeri de gizler), sosyal hesap sil
{ const seed = require("../api/_data/world-seed.json").teams.find((x) => x.website && x.social && x.social.instagram);
  await A.update(seed.number, { about: "Yönetici yazdı", website: "", social: { instagram: "", github: "github.com/abc" }, sponsors: "S1\nS2" }, "u1");
  const t = (await fresh()).byNumber.get(seed.number);
  ok(t.about === "Yönetici yazdı" && !t.website && !t.social.instagram && t.social.github === "https://github.com/abc" && t.sponsors.join() === "S1,S2" && t.editedAt, "duzenleme " + JSON.stringify({ w: t.website, s: t.social }));
  await A.update(seed.number, { website: "https://geri.org" }, "u1");
  const t2 = (await fresh()).byNumber.get(seed.number); ok(t2.website === "https://geri.org" && !t2.social.instagram, "silinen alan geri yazilinca gorunur"); }

// 4) Bot: TBA + site cikarimi + yapay zeka
{ const r = await A.scan(99077, { budgetMs: 40000 });
  ok(r.found && /Site ✓/.test(r.log.join(" ")) && /Yapay zeka ✓/.test(r.log.join(" ")), "tarama 99077 " + JSON.stringify(r.log));
  const t = (await fresh()).byNumber.get(99077);
  ok(t.social.instagram === "https://www.instagram.com/team77robo" && t.social.youtube === "https://www.youtube.com/@team77", "sosyal cikarildi " + JSON.stringify(t.social));
  ok(t.email.includes("hi@team77.org") && t.logo === "https://team77.org/img/logo.png" && t.photos[0] === "https://team77.org/img/hero.jpg", "eposta/logo/foto " + JSON.stringify([t.logo, t.photos]));
  ok(t.about === "Takım 77, 2001'den beri yarışıyor." && t.sponsors.join() === "Acme,Globex" && t.searchedAt && !t.siteDown, "yapay zeka alanlari");
  ok(STORE["world/site/99077.json"] && /Team 99077/.test(STORE["world/site/99077.json"].text) && !STORE["world/site/99077.json"].links.includes("https://evil.example"), "site metni (script ici link alinmaz)"); }

// 5) Bot: site kapali -> Wayback
{ const r = await A.scan(99088, { budgetMs: 40000 });
  const t = (await fresh()).byNumber.get(99088);
  ok(/Wayback ✓/.test(r.log.join(" ")) && t.siteDown === 1 && t.archive && /web\.archive\.org/.test(t.archive[0]) && t.social.x === "https://twitter.com/down88" && t.awardsText === "2019 Winner", "wayback " + JSON.stringify(r.log)); }

// 6) Filtreler: ters filtre, aranmis, kapali site
{ const d = await fresh();
  const all = W.query(d, { limit: 1 }).total, logo = W.query(d, { has: "logo", limit: 1 }).total, nologo = W.query(d, { has: "!logo", limit: 1 }).total;
  ok(logo + nologo === all && logo > 0, "has=!logo " + [logo, nologo, all]);
  ok(W.query(d, { has: "sitedown", limit: 50 }).teams.some((t) => t.number === 99088), "has=sitedown");
  ok(W.query(d, { has: "searched", q: "99077" }).total === 1, "has=searched");
  ok(W.query(d, { has: "!searched", limit: 5000 }).teams.every((t) => !t.searchedAt), "has=!searched"); }

// 7) Uc nokta yetki + aktarim + cron taramasi
const H2 = require("../api/world-archive.js");
const call = async (method, p, auth, body) => { let code = 0, out = null; const res = { setHeader() {}, status(c) { code = c; return this; }, send(b) { out = JSON.parse(b); } }; await H2({ method, query: { p }, headers: auth ? { authorization: "Bearer " + auth } : {}, body }, res); return [code, out]; };
{ ok((await call("GET", "", null))[0] === 401, "yetkisiz 401");
  ok((await call("POST", "import", "yanlis", { takimlar: [] }))[0] === 401, "yanlis anahtar 401");
  const [c1, o1] = await call("POST", "import", "arsiv-anahtar-test-0123456789abcdef", { takimlar: [{ no: 99002, isim: "Anahtarla" }] });
  ok(c1 === 200 && o1.ok === 1, "anahtarla aktarim " + JSON.stringify(o1));
  ok((await call("POST", "import", "arsiv-anahtar-test-0123456789abcdef", { yok: 1 }))[0] === 400, "bos govde 400");
  ok((await call("POST", "team/99002", "cron-s", { name: "x" }))[0] === 403, "cron duzenleyemez");
  const [c2, o2] = await call("POST", "team/99002", "arsiv-anahtar-test-0123456789abcdef", { name: "Düzeltildi" });
  ok(c2 === 200 && o2.team.name === "Düzeltildi", "uc noktadan duzenleme");
  const [c3, o3] = await call("GET", "", "arsiv-anahtar-test-0123456789abcdef"); ok(c3 === 200 && o3.teams >= 4 && o3.searched >= 2, "durum " + JSON.stringify(o3));
  A._list = async ({ prefix }) => ({ blobs: Object.keys(STORE).filter((k) => k.startsWith(prefix)).map((pathname) => ({ pathname })), hasMore: false });
  const [c5, o5] = await call("GET", "report", "arsiv-anahtar-test-0123456789abcdef");
  ok(c5 === 200 && o5.archive.teams === o3.teams && o5.levels.full + o5.levels.partial + o5.levels.weak === o5.archive.teams && o5.fields.length === 7 && o5.blobs.site.n >= 2 && o5.recent.length && o5.weakest[0].missing.length && o5.world && o5.world.teamCount > 0 && o5.recent.every((r) => r.who !== "u1"), "rapor " + JSON.stringify(o5 && { l: o5.levels, b: o5.blobs, s: o5.sources }));
  ok((await call("GET", "report", null))[0] === 401, "rapor yetkisiz 401");
  const n0 = LLMCALLS; const [c4, o4] = await call("GET", "scan", "cron-s"); ok(c4 === 200 && typeof o4.scanned === "number" && typeof o4.remaining === "number", "cron tarama " + JSON.stringify(o4 && { s: o4.scanned, r: o4.remaining })); }

console.log(pass + " geçti, " + fail + " kaldı");
process.exit(fail ? 1 : 0);
