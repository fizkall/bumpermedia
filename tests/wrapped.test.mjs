// /api/wrapped testleri (TBA ve Statbotics sahte). Calistir: node tests/wrapped.test.mjs
import { createRequire } from "module";
const require = createRequire(import.meta.url);

process.env.TBA_AUTH_KEY = "test-key";
const auth = require("../api/_auth.js");
auth.verifyIdToken = async (t) => { if (t === "GOOD") return { sub: "U1" }; throw new Error("bad"); };

const M = (key, red, rs, blue, bs, win, bd) => ({ key, event_key: key.split("_")[0], comp_level: key.includes("_f") ? "f" : "qm", alliances: { red: { team_keys: red, score: rs }, blue: { team_keys: blue, score: bs } }, winning_alliance: win, score_breakdown: bd || null });
const TBA = {
  "/team/frc6429": { key: "frc6429", team_number: 6429, nickname: "Test Bots", city: "İstanbul", country: "Türkiye", rookie_year: 2017 },
  "/team/frc254": { team_number: 254, nickname: "The Cheesy Poofs", city: "San Jose", country: "USA" },
  "/team/frc1": { team_number: 1, nickname: "Juggernauts" },
  "/team/frc2": { team_number: 2, nickname: "Two" },
  "/team/frc6429/events/2026/simple": [{ key: "2026tuis", name: "İstanbul Regional", start_date: "2026-03-03" }, { key: "2026tuis2", name: "Bosphorus Regional", start_date: "2026-03-06" }],
  "/team/frc6429/events/2026/statuses": { "2026tuis": { qual: { num_teams: 40, ranking: { rank: 3 } }, playoff: { status: "won" } } },
  "/team/frc6429/matches/2026": [
    M("2026tuis_qm1", ["frc6429", "frc1", "frc2"], 120, ["frc254", "frc3", "frc4"], 100, "red", { red: { totalAutoPoints: 50, totalPoints: 120 } }),
    M("2026tuis_qm2", ["frc254", "frc5", "frc6"], 150, ["frc6429", "frc1", "frc7"], 90, "red", { blue: { totalAutoPoints: 40 } }),
    M("2026tuis_qm3", ["frc6429", "frc1", "frc8"], 200, ["frc254", "frc9", "frc10"], 200, "", { red: { totalAutoPoints: 80 } }),
    M("2026tuis2_f1m1", ["frc6429", "frc2", "frc11"], 210, ["frc12", "frc13", "frc14"], 100, "red", { red: { totalAutoPoints: 90 } }),
    M("2026tuis_qm9", ["frc6429", "frc1", "frc2"], -1, ["frc3", "frc4", "frc5"], -1, ""),
  ],
  "/team/frc6429/awards/2026": [{ name: "Regional Winners" }],
  "/event/2026tuis/oprs": { oprs: { frc6429: 60, frc1: 20, frc2: 30, frc254: 40 }, dprs: { frc6429: 10, frc1: 20, frc2: 30, frc254: 40 } },
  "/event/2026tuis2/oprs": { oprs: { frc6429: 70, frc12: 20, frc13: 25 }, dprs: { frc6429: 15, frc12: 20, frc13: 25 } },
};
let SB_DOWN = false; const SB_URLS = [];
global.fetch = async (url, opt) => {
  url = String(url);
  if (url.startsWith("https://www.thebluealliance.com/api/v3")) {
    const p = url.slice("https://www.thebluealliance.com/api/v3".length);
    return p in TBA ? new Response(JSON.stringify(TBA[p])) : new Response("{}", { status: 404 });
  }
  if (url.startsWith("https://api.statbotics.io")) {
    if (SB_DOWN) return new Response("{}", { status: 500 });
    const ty = (team, a, t, e, country, name) => ({ team, name, country, epa: { breakdown: { auto_points: a, teleop_points: t, endgame_points: e, total_points: a + t + e }, ranks: { total: { rank: 120, team_count: 3700, percentile: 0.968 }, country: { rank: 4 } } } });
    if (url.includes("/team_year/")) return new Response(JSON.stringify(ty(6429, 15, 32.5, 8, "Türkiye", "Test Bots")));
    if (url.includes("/team_years?")) {
      SB_URLS.push(url);
      return new Response(JSON.stringify([ty(6429, 15, 32.5, 8, "Türkiye"), ty(111, 30, 20, 5, "USA", "Far"), ty(222, 14, 33, 8, "USA", "Twin"), ty(333, 16, 30, 10, "Turkey", "Ikiz TR"), { team: 444, name: "NoData", epa: {} }]));
    }
    return new Response("{}", { status: 404 });
  }
  throw new Error("beklenmeyen istek " + url);
};
const h = require("../api/wrapped.js");
const call = (query, tok = "GOOD", method = "GET") => new Promise((r) => {
  const res = { statusCode: 200, setHeader() {}, end(b) { r({ status: this.statusCode, body: JSON.parse(b) }); } };
  h({ method, query, headers: tok ? { authorization: "Bearer " + tok } : {} }, res);
});
let pass = 0, fail = 0;
const t = (n, c, i) => { if (c) { pass++; console.log("  ✓ " + n); } else { fail++; console.log("  ✗ " + n, i !== undefined ? JSON.stringify(i).slice(0, 300) : ""); } };

let r = await call({ team: "6429" }, null);
t("girişsiz 401", r.status === 401);
r = await call({ team: "abc" });
t("geçersiz takım 400", r.status === 400);
r = await call({ team: "6429", lite: "1" });
t("lite: takım adı ve şehir", r.status === 200 && r.body.team.nickname === "Test Bots" && r.body.team.city === "İstanbul");
r = await call({ team: "99999", lite: "1" });
t("olmayan takım 404", r.status === 404);
r = await call({ team: "6429", year: "2026" });
const d = r.body, m = d.matches;
t("oynanmamış maç sayılmaz", m.played === 4, m);
t("rekor ve oran", m.wins === 2 && m.losses === 1 && m.ties === 1 && m.win_rate === 50);
t("toplam/ortalama/en yüksek", m.total_points === 620 && m.avg_points === 155 && m.high.score === 210 && m.high.match === "2026tuis2_f1m1");
t("otonom puanı (2026 totalAutoPoints)", m.auto_points === 260, m.auto_points);
t("2026 süreleri: 160 sn maç, 20 sn otonom", m.timing.total === 160 && m.timing.auto === 20 && m.minutes_on_field === 10.7 && m.minutes_auto === 1.3, m);
t("ezeli rakip 254, adıyla", d.nemesis.team === 254 && d.nemesis.count === 3 && d.nemesis.nickname === "The Cheesy Poofs", d.nemesis);
t("ezeli rakibe karşı oran ve skor farkı", d.nemesis.wins === 1 && d.nemesis.losses === 1 && d.nemesis.ties === 1 && d.nemesis.win_rate === 33.3 && d.nemesis.avg_margin === -13.3, d.nemesis);
t("kader ortağı 1 (3 maç), birlikte ortalama", d.sidekick.team === 1 && d.sidekick.count === 3 && d.sidekick.nickname === "Juggernauts" && d.sidekick.avg_points === 136.7, d.sidekick);
t("rüya partner: kader ortağından farklı, 2+ maç, en yüksek ortalama puan (2: 165)", d.dream_partner.team === 2 && d.dream_partner.avg_points === 165 && d.dream_partner.best_points === 210, d.dream_partner);
t("oyun tarzı otonom (payı %41.9)", d.style.key === "otonom" && d.style.auto_share === 41.9, d.style);
t("etkinlikler + sıralama", d.events.length === 2 && d.events[0].rank === 3 && d.events[0].playoff === "won");
t("EPA dünya yüzdeliği ve ülke sırası", d.epa.world_percentile === 96.8 && d.epa.country_rank === 4, d.epa);
t("EPA toplamı yeni şemadan (breakdown.total_points)", d.epa.epa === 55.5, d.epa);
t("benzer takım: dünyada 222 (kendisi hariç)", d.similar && d.similar.world.team === 222 && d.similar.world.nickname === "Twin" && d.similar.world.similarity > 95, d.similar);
t("benzer takım: ülkede 333 (Türkiye = Turkey)", d.similar && d.similar.country.team === 333, d.similar && d.similar.country);
t("benzer takım: sıralama penceresi isteği", SB_URLS.some((u) => /offset=0/.test(u) && /metric=epa/.test(u) && /year=2026/.test(u)), SB_URLS);
t("atıf", /Powered by The Blue Alliance/.test(d.attribution));
SB_DOWN = true;
r = await call({ team: "6429", year: "2025" });
t("Statbotics çökükse EPA ve benzer takım null ama veri döner", r.status === 200 && r.body.epa === null && r.body.similar === null && r.body.matches.played === 0 && r.body.matches.timing.total === 150, r.body);
r = await call({ team: "6429" }, "GOOD", "POST");
t("POST 405", r.status === 405);
let last; for (let i = 0; i < 25; i++) last = await call({ team: "6429", lite: "1" });
t("kullanıcı başına sınır 429", last.status === 429);
const geo = require("../api/geo.js");
const g = (h) => new Promise((r) => { const res = { statusCode: 0, setHeader() {}, end(b) { r(JSON.parse(b)); } }; geo({ headers: h }, res); });
t("geo: Türkiye -> tr", (await g({ "x-vercel-ip-country": "TR" })).lang === "tr");
t("geo: diğer ülke -> en", (await g({ "x-vercel-ip-country": "us" })).lang === "en");
t("geo: başlık yok/bozuk -> null", (await g({})).lang === null && (await g({ "x-vercel-ip-country": "<x>" })).country === null);
console.log(`\n${pass} geçti, ${fail} kaldı`);
process.exit(fail ? 1 : 0);
