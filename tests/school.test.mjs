// Okul verisi: eslestirme, siniflama, LGS yukleme, ABD eyalet isi (Urban API sahte), filtre ve okuma. Ag yok.
// Calistir: node tests/school.test.mjs
import { createRequire } from "module";
const require = createRequire(import.meta.url);
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("KALDI:", m); } };

const STORE = {};
const S = require("../api/_store.js");
S.getJson = async (k) => (STORE[k] ? JSON.parse(JSON.stringify(STORE[k])) : null);
S.putJson = async (k, v) => { STORE[k] = JSON.parse(JSON.stringify(v)); };
S.del = async (k) => { delete STORE[k]; };
const TEAMS = [
  { number: 33, name: "Killer Bees", school: "Notre Dame Preparatory", city: "Auburn Hills", state: "Michigan", country: "USA" },
  { number: 1, name: "Juggernauts", school: "Clarkston High School", city: "Clarkston", state: "Michigan", country: "USA" },
  { number: 2, name: "Joint", school: "Lincoln High School & Washington High School", city: "X", state: "Michigan", country: "USA" },
  { number: 3, name: "Homers", school: "Home School", city: "X", state: "Michigan", country: "USA" },
  { number: 4, name: "Lake", school: "Lakeview High School", city: "Battle Creek", state: "Michigan", country: "USA" },
  { number: 7, name: "Canuck", school: "Some Secondary School", city: "Toronto", state: "Ontario", country: "Canada" },
  { number: 6232, name: "TR", school: "Burak Bora Anadolu Lisesi", city: "İstanbul", state: "İstanbul", country: "Türkiye" },
  { number: 6233, name: "TR2", school: "X Koleji", city: "İstanbul", state: "İstanbul", country: "Türkiye" },
];
const W = require("../api/_world.js");
const D = { teams: TEAMS, byNumber: new Map(TEAMS.map((t) => [t.number, t])) };
W.data = async () => D;
W.query = (d, q) => { let l = d.teams; if (q.country) l = l.filter((t) => /usa/i.test(q.country) ? t.country === "USA" : /tur|tür/i.test(q.country) ? t.country === "Türkiye" : t.country === q.country); if (q.state) l = l.filter((t) => t.state === require("../api/_states.js").stateName("usa", q.state)); return { total: l.length, teams: l.map((t) => ({ number: t.number, name: t.name, city: t.city, state: t.state, country: t.country })) }; };
const SC = require("../api/_school.js");
SC._seed({}); // gercek seed dosyasi test takimlariyla karismasin

// eslestirme
ok(SC.classifyTeam("Lincoln High School & Washington High School") === "multi", "birlesik takim");
ok(SC.classifyTeam("Home School") === "org" && SC.classifyTeam("4-H Club of Oakland") === "org", "okul disi kurum");
ok(SC.classifyTeam("") === "none" && SC.classifyTeam("Clarkston High School") === "school", "okul yok / okul");
ok(SC.nameScore("Clarkston High School", "CLARKSTON HIGH SCHOOL") === 1, "ayni ad 1");
ok(SC.nameScore("St. Mary Academy", "Saint Mary Academy") === 1, "St = Saint");
const MI = [
  { id: "a", name: "Clarkston High School", city: "Clarkston", grad: 94, pct: 75 },
  { id: "b", name: "Clarkston Junior High", city: "Clarkston" },
  { id: "c", name: "Lakeview High School", city: "Battle Creek", grad: 90 },
  { id: "d", name: "Lakeview High School", city: "St Clair Shores", grad: 80 },
  { id: "e", name: "Notre Dame Preparatory School", city: "Pontiac" },
];
let m = SC.matchTeam(TEAMS[1], MI); ok(m.status === "auto" && m.school.id === "a", "Clarkston auto: " + JSON.stringify(m));
m = SC.matchTeam(TEAMS[4], MI); ok(m.status === "auto" && m.school.id === "c", "ayni ad iki sehir: sehre gore: " + JSON.stringify(m.candidates));
m = SC.matchTeam(TEAMS[0], MI); ok(m.status === "review" || m.status === "auto", "farkli sehir -> en fazla onay: " + m.status);
ok(SC.percentile(94, [80, 90, 94, 99]) === 63, "yuzdelik");

// Urban API sahte
const DIR = [
  { ncessch: "a", school_name: "Clarkston High School", city_location: "Clarkston", lea_name: "Clarkston Community Schools", school_type: 1, charter: 0, magnet: 0, enrollment: 2200, free_or_reduced_price_lunch: 396 },
  { ncessch: "c", school_name: "Lakeview High School", city_location: "Battle Creek", lea_name: "Lakeview", school_type: 1, charter: 1, magnet: 0, enrollment: 1000, free_or_reduced_price_lunch: -1 },
  { ncessch: "d", school_name: "Lakeview High School", city_location: "St Clair Shores", lea_name: "LV", school_type: 3, charter: 0, magnet: 0, enrollment: 500, free_or_reduced_price_lunch: 100 },
];
const URLS = [];
global.fetch = async (u) => {
  u = String(u); URLS.push(u);
  if (u.includes("/directory/")) { const lvl = /school_level=(\d)/.exec(u)[1]; return { ok: true, json: async () => (lvl === "3" ? (u.includes("page=2") ? { results: DIR.slice(1), next: null } : { results: DIR.slice(0, 1), next: u.replace("https:", "http:") + "&page=2" }) : { results: [], next: null }) }; }
  if (u.includes("/grad-rates/2019/")) return { ok: true, json: async () => ({ results: [
    { ncessch: "a", grad_rate_midpt: 94, race: 99, disability: 99, econ_disadvantaged: 99, lep: 99, homeless: 99, foster_care: 99 },
    { ncessch: "a", grad_rate_midpt: 50, race: 1, disability: 99, econ_disadvantaged: 99, lep: 99, homeless: 99, foster_care: 99 },
    { ncessch: "c", grad_rate_midpt: 90, race: 99, disability: 99, econ_disadvantaged: 99, lep: 99, homeless: 99, foster_care: 99 },
    { ncessch: "d", grad_rate_midpt: -3, race: 99, disability: 99, econ_disadvantaged: 99, lep: 99, homeless: 99, foster_care: 99 } ], next: null }) };
  return { ok: false, status: 404, json: async () => ({}) };
};
const r = await SC.runUS({ budgetMs: 40000, states: ["MI"] });
ok(r.processed.length === 1 && r.processed[0].schools === 3 && r.processed[0].teams === 5, "MI islendi: " + JSON.stringify(r.processed));
ok(URLS.some((u) => u.startsWith("https://") && u.includes("page=2")), "http next -> https");
let s = await SC.getSchool(1);
ok(s.match.status === "auto" && s.id === "a" && s.type === "Devlet" && s.enrollment === 2200, "takim 1 okul: " + JSON.stringify(s));
const g = s.indicators.find((i) => i.key === "grad_rate"), f = s.indicators.find((i) => i.key === "frl_pct");
ok(g && g.value === 94 && g.scope === "state" && g.percentile != null && g.scopeSize === 2 && g.year === 2019, "mezuniyet + eyalet yuzdeligi (gizli -3 sayilmaz): " + JSON.stringify(g));
ok(f && f.value === 18, "ucretsiz ogle %18");
s = await SC.getSchool(4); ok(s.type === "Charter" && s.id === "c", "charter");
ok((await SC.getSchool(2)).match.status === "multi" && (await SC.getSchool(3)).match.status === "org", "multi/org kaydedildi");
ok((await SC.getSchool(7)).match.status === "nodata", "Kanada nodata");

// elle duzeltme: haftalik is ezmez
await SC.setOverride(4, "d", "test");
ok((await SC.getSchool(4)).match.status === "manual" && (await SC.getSchool(4)).id === "d", "elle eslestirme");
await SC.runUS({ budgetMs: 40000, states: ["Michigan"], force: true });
ok((await SC.getSchool(4)).id === "d" && (await SC.getSchool(4)).match.status === "manual", "is yeniden calisinca elle duzeltme korunur");
await SC.setOverride(1, null); ok((await SC.getSchool(1)).match.status === "none", "okul yok olarak isaretle");

// Turkiye LGS
const L = await SC.importLgs({ "6232": { okul: "Burak Bora Anadolu L.", il: "İstanbul", ilce: "Kartal", lo: "256,42", hi: 477.09 }, "6233": { okul: "X Koleji", il: "İstanbul", hi: null, not: "Özel okul / BİLSEM" }, "6234": { okul: "", not: "bulunamadı" }, "6235": { okul: "Y AL", hi: 400 } });
ok(L.rows === 4 && L.withScore === 2, "LGS satirlari");
s = await SC.getSchool(6232);
const lm = s.indicators.find((i) => i.key === "lgs_max");
ok(s.source === "lgs" && lm.value === 477.09 && lm.scope === "country" && lm.scopeSize === 2 && lm.percentile === 75 && s.indicators.find((i) => i.key === "lgs_min").value === 256.42 && s.city === "İstanbul / Kartal", "LGS gosterge: " + JSON.stringify(s));
ok((await SC.getSchool(6233)).match.status === "private" && (await SC.getSchool(6234)).match.status === "none", "ozel/BILSEM ve bulunamadi");
ok(SC.lgsRows([{ takim: 5, okul: "A", taban_max: "450,5" }])[0].hi === 450.5, "dizi bicimi");

// filtre / siralama / ozet
SC._mem();
let fl = await SC.filterTeams(D, { has_school_data: "1", sort: "grad_rate", limit: "10" });
ok(fl.teams.length >= 1 && fl.teams.every((t) => t.school.indicators.length) && fl.note, "has_school_data");
fl = await SC.filterTeams(D, { country: "Turkey", min_lgs: "450" }); ok(fl.total === 1 && fl.teams[0].number === 6232, "min_lgs");
fl = await SC.filterTeams(D, { school_type: "charter" }); ok(fl.total === 0 || fl.teams.every((t) => t.school.type === "Charter"), "school_type");
const sm = await SC.summary({ country: "USA", state: "MI" });
ok(sm.teams === 5 && sm.by_status.manual >= 1 && sm.processed && sm.processed.schools === 3, "ozet: " + JSON.stringify(sm.by_status));
const rv = await SC.review({ country: "USA", state: "MI", all: 1 }); ok(Array.isArray(rv.teams), "onay listesi");

// yavas API: sure dolunca ilerleme kaydedilir, sonraki calisma kaldigi yerden surer
{
  const MS = require("../api/_states.js");
  let calls = 0; const realFetch = global.fetch;
  global.fetch = async (u, o) => { calls++; if (calls === 2) { const e = new Error("t"); e.name = "TimeoutError"; throw e; } return realFetch(u, o); };
  delete STORE["school/state.json"];
  const r1 = await SC.runUS({ budgetMs: 40000, states: ["MI"], force: true });
  ok(r1.progress === true && r1.processed[0].partial && STORE["school/tmp/26.json"] && STORE["school/tmp/26.json"].parts[0].rows.length === 1, "yarim kalan eyalet kaydedildi: " + JSON.stringify(r1.processed));
  const st = await SC.status(); ok(st.lastRun && st.lastRun.results.length === 1 && st.running === false, "son calisma bilgisi");
  const r2 = await SC.runUS({ budgetMs: 40000, states: ["MI"], force: true });
  ok(r2.processed[0].schools === 3 && !STORE["school/tmp/26.json"], "kaldigi yerden tamamlandi: " + JSON.stringify(r2.processed));
  global.fetch = realFetch;
}
console.log(pass + " geçti, " + fail + " kaldı");
if (fail) process.exit(1);

// seed: depoda kaydi olmayan takim seed'den gelir, depodaki kayit onceliklidir
{
  SC._mem();
  SC._seed({ 4: { name: "SEED", country: "USA", match: { status: "auto" }, indicators: [{ key: "grad_rate", value: 50 }] }, 9999: { name: "Sadece seed", country: "USA", match: { status: "review" }, indicators: [] } });
  const a = await SC.getSchool(9999, { v: { teams: {} }, d: D });
  ok(a && a.name === "Sadece seed", "seed kaydi okunur");
  const b = await SC.getSchool(4, { v: { teams: { 4: { name: "DEPO", match: { status: "manual" }, indicators: [] } } }, d: D });
  ok(b && b.name === "DEPO", "depo seed'e gore oncelikli");
  SC._seed({});
}
// gercek seed dosyasi gecerli
{
  const f = require("../api/_data/school-seed.json");
  const vals = Object.values(f.teams);
  ok(vals.length > 100 && vals.every((x) => x.match && x.match.status && Array.isArray(x.indicators)), "seed dosyasi bicimi");
  ok(vals.every((x) => x.indicators.every((i) => i.key !== "grad_rate" || i.scope === "state")) && vals.every((x) => x.indicators.every((i) => i.key !== "lgs_max" || i.scope === "country")), "seed scope kurali");
}
console.log(pass + " geçti, " + fail + " kaldı (seed testleri dahil)");
if (fail) process.exit(1);
