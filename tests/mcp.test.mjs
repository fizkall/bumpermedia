// /mcp sunucusu testleri: TBA, Statbotics ve Firestore REST sahte yanitlarla. Calistir: npm run mcp (tests/ icinde)
import { createRequire } from "module";
const require = createRequire(import.meta.url);

// ---------- Sahte dis servisler ----------
let TBA_DOWN = false, SB_DOWN = false;
const ETAG_HITS = [];
const calls = [];
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
const TBA = {
  "/status": { current_season: 2026 },
  "/team/frc254": { key: "frc254", team_number: 254, nickname: "The Cheesy Poofs", name: "NASA Ames&Bellarmine", school_name: "Bellarmine College Prep", city: "San Jose", state_prov: "California", country: "USA", rookie_year: 1999, website: "https://www.team254.com" },
  "/team/frc254/social_media": [{ type: "youtube-channel", foreign_key: "team254" }, { type: "github-profile", foreign_key: "Team254" }, { type: "instagram-profile", foreign_key: "team254" }],
  "/team/frc254/media/2026": [
    { type: "avatar", foreign_key: "avatar_2026_frc254", details: { base64Image: "A".repeat(5000) } },
    { type: "imgur", foreign_key: "abc123", direct_url: "https://i.imgur.com/abc123h.jpg", view_url: "https://imgur.com/abc123", preferred: true },
    { type: "youtube", foreign_key: "dQw4w9WgXcQ" },
  ],
  "/team/frc254/events/2026/simple": [{ key: "2026casj", name: "Silicon Valley Regional", event_type_string: "Regional", city: "San Jose", country: "USA", start_date: "2026-03-20", end_date: "2026-03-23", week: 3 }],
  "/team/frc254/events/2026/statuses": { "2026casj": { qual: { num_teams: 50, ranking: { rank: 1, record: { wins: 11, losses: 1, ties: 0 } } }, alliance: { number: 1, pick: 0, name: "Alliance 1" }, playoff: { level: "f", status: "won", record: { wins: 2, losses: 0, ties: 0 } }, overall_status_str: "Team <b>254</b> was <b>Rank 1/50</b>" } },
  "/team/frc254/matches/2026/simple": [
    { key: "2026casj_qm1", comp_level: "qm", event_key: "2026casj", alliances: { red: { score: 150, team_keys: ["frc254", "frc1", "frc2"] }, blue: { score: 90, team_keys: ["frc3", "frc4", "frc5"] } }, winning_alliance: "red", actual_time: 1 },
    { key: "2026casj_qm2", comp_level: "qm", event_key: "2026casj", alliances: { red: { score: 80, team_keys: ["frc6", "frc7", "frc8"] }, blue: { score: 100, team_keys: ["frc254", "frc9", "frc10"] } }, winning_alliance: "blue", actual_time: 2 },
    { key: "2026casj_qm3", comp_level: "qm", event_key: "2026casj", alliances: { red: { score: 120, team_keys: ["frc254", "frc11", "frc12"] }, blue: { score: 130, team_keys: ["frc13", "frc14", "frc15"] } }, winning_alliance: "blue", actual_time: 3 },
    { key: "2026casj_qm9", comp_level: "qm", event_key: "2026casj", alliances: { red: { score: -1, team_keys: ["frc254"] }, blue: { score: -1, team_keys: [] } }, winning_alliance: "" },
  ],
  "/team/frc254/awards/2026": [{ name: "Regional Winners", event_key: "2026casj", recipient_list: [] }],
  "/event/2026casj/oprs": { oprs: { frc254: 70.123, frc2905: 40.5, frc1: 20 }, dprs: { frc254: 30, frc2905: 25, frc1: 10 }, ccwms: { frc254: 40.1, frc2905: 15.5, frc1: 10 } },
  "/team/frc2905": { key: "frc2905", team_number: 2905, nickname: "Sultans of Türkiye", name: "Darüşşafaka", city: "Istanbul", country: "Türkiye", rookie_year: 2009, website: "http://www.team2905.com" },
  "/team/frc2905/social_media": [{ type: "instagram-profile", foreign_key: "sot2905" }],
  "/team/frc2905/media/2026": [],
  "/team/frc2905/events/2026/simple": [{ key: "2026casj", name: "Silicon Valley Regional", start_date: "2026-03-20" }],
  "/team/frc2905/events/2026/statuses": { "2026casj": { qual: { num_teams: 50, ranking: { rank: 8, record: { wins: 7, losses: 5, ties: 0 } } } } },
  "/team/frc2905/matches/2026/simple": [],
  "/team/frc2905/awards/2026": [],
  "/event/2026casj": { key: "2026casj", name: "Silicon Valley Regional", short_name: "Silicon Valley", event_type_string: "Regional", city: "San Jose", country: "USA", start_date: "2026-03-20", end_date: "2026-03-23", week: 3 },
  "/event/2026casj/rankings": { sort_order_info: [{ name: "Ranking Score" }], rankings: [{ rank: 1, team_key: "frc254", record: { wins: 11, losses: 1, ties: 0 }, matches_played: 12, sort_orders: [3.5] }, { rank: 8, team_key: "frc2905", record: { wins: 7, losses: 5, ties: 0 }, matches_played: 12, sort_orders: [2.1] }] },
  "/event/2026casj/matches/simple": [{ key: "2026casj_f1m1", comp_level: "f", match_number: 1, alliances: { red: { score: 160, team_keys: ["frc254", "frc1", "frc2"] }, blue: { score: 120, team_keys: ["frc2905", "frc4", "frc5"] } }, winning_alliance: "red", actual_time: 9 }],
  "/event/2026casj/alliances": [{ name: "Alliance 1", picks: ["frc254", "frc1", "frc2"], status: { level: "f", status: "won" } }],
  "/event/2026casj/teams/keys": ["frc254", "frc2905", "frc1"],
  "/events/2026/simple": [{ key: "2026casj", name: "Silicon Valley Regional", short_name: "Silicon Valley", city: "San Jose", start_date: "2026-03-20" }, { key: "2026tuis", name: "Bosphorus Regional", city: "Istanbul", start_date: "2026-03-10" }],
};
Object.assign(TBA, {
  "/events/2026": [
    { key: "2026casj", name: "Silicon Valley Regional", event_type: 0, week: 2, city: "San Jose", country: "USA", start_date: "2026-03-20", end_date: "2026-03-23" },
    { key: "2026tuis", name: "Bosphorus Regional", event_type: 0, week: 0, city: "Istanbul", country: "Türkiye", start_date: "2026-03-10", end_date: "2026-03-12" },
    { key: "2026mimil", name: "FIM District Milford", event_type: 1, week: 1, city: "Milford", country: "USA", start_date: "2026-03-05", end_date: "2026-03-07", district: { display_name: "FIRST In Michigan" } },
  ],
  "/team/frc254/years_participated": [2026, 1999, 2025],
  "/team/frc254/robots": [{ year: 2026, robot_name: "Nova" }, { year: 2025, robot_name: "Undertow" }],
  "/team/frc254/awards": [
    { name: "Regional Winners", year: 2026, event_key: "2026casj" },
    { name: "Regional Winners", year: 2025, event_key: "2025cada" },
    { name: "Autonomous Award", year: 2025, event_key: "2025cada" },
  ],
  "/team/frc254/districts": [],
  "/match/2026casj_f1m1": {
    key: "2026casj_f1m1", comp_level: "f", set_number: 1, match_number: 1, event_key: "2026casj", actual_time: 1774000000, winning_alliance: "red",
    alliances: { red: { score: 160, team_keys: ["frc254", "frc1", "frc2"], surrogate_team_keys: [], dq_team_keys: [] }, blue: { score: 120, team_keys: ["frc2905", "frc4", "frc9971B"], surrogate_team_keys: [], dq_team_keys: ["frc4"] } },
    score_breakdown: { red: { autoPoints: 20, teleopPoints: 100, foulPoints: 5, rp: 3, coralBonusAchieved: true, endGameRobot1: "DeepCage", autoReef: { topRow: { nodeA: true } } }, blue: { autoPoints: 10, teleopPoints: 90, foulPoints: 0, rp: 0 } },
    videos: [{ type: "youtube", key: "abc123" }, { type: "tba", key: "x" }],
  },
  "/event/2026casj/awards": [
    { name: "Regional Winners", award_type: 1, recipient_list: [{ team_key: "frc254", awardee: null }, { team_key: "frc2905", awardee: null }] },
    { name: "FIRST Dean's List Finalist Award", award_type: 4, recipient_list: [{ team_key: "frc2905", awardee: "Ayşe Y" }] },
  ],
  "/districts/2026": [{ key: "2026fim", abbreviation: "fim", display_name: "FIRST In Michigan", year: 2026 }, { key: "2026ne", abbreviation: "ne", display_name: "New England", year: 2026 }],
  "/district/2026fim/rankings": [
    { rank: 1, team_key: "frc33", point_total: 150, rookie_bonus: 0, event_points: [{ event_key: "2026mimil", total: 75, district_cmp: false }] },
    { rank: 2, team_key: "frc254", point_total: 120, rookie_bonus: 0, event_points: [] },
  ],
});
TBA["/team/frc254/event/2026casj/matches/simple"] = TBA["/team/frc254/matches/2026/simple"];

const SBD = {
  "/team_year/254/2026": { team: 254, year: 2026, epa: { total_points: { mean: 85.27 }, norm: 2100, breakdown: { auto_points: 20.1, teleop_points: 50.2, endgame_points: 15, junk: "x" }, ranks: { total: { rank: 3, team_count: 3500, percentile: 0.999 }, country: { rank: 2 } } }, record: { total: { wins: 30, losses: 4, ties: 0, winrate: 0.882 } } },
  "/team_year/2905/2026": { team: 2905, year: 2026, epa: { total_points: { mean: 41 }, norm: 1700, ranks: { total: { rank: 400, team_count: 3500, percentile: 0.88 } } }, record: { total: { wins: 7, losses: 5, ties: 0, winrate: 0.583 } } },
  "/team_events?event=2026casj&limit=200": [{ team: 254, epa: { total_points: { mean: 85 } } }, { team: 2905, epa: { total_points: { mean: 41 } } }],
};
const fsDoc = (id, f) => ({ document: { name: "projects/p/databases/(default)/documents/x/" + id, fields: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === "number" ? { integerValue: String(v) } : Array.isArray(v) ? { arrayValue: { values: v.map((x) => typeof x === "object" ? { mapValue: { fields: Object.fromEntries(Object.entries(x).map(([a, b]) => [a, { stringValue: String(b) }])) } } : { stringValue: String(x) }) } } : { stringValue: String(v) }])) } });

global.fetch = async (url, opt) => {
  url = String(url); calls.push(url);
  if (url.startsWith("https://www.thebluealliance.com/api/v3")) {
    if (TBA_DOWN) throw new TypeError("fetch failed");
    if (!opt || !opt.headers || opt.headers["X-TBA-Auth-Key"] !== "test-key") return json({ Error: "auth" }, 401);
    const p = url.slice("https://www.thebluealliance.com/api/v3".length);
    if (p === "/team/frc7777") {
      ETAG_HITS.push(opt.headers["If-None-Match"] || null);
      if (opt.headers["If-None-Match"] === '"v1"') return new Response(null, { status: 304 });
      return new Response(JSON.stringify({ key: "frc7777", team_number: 7777, nickname: "Etag" }), { status: 200, headers: { "Content-Type": "application/json", ETag: '"v1"' } });
    }
    return p in TBA ? json(TBA[p]) : json({ Error: "not found" }, 404);
  }
  if (url.startsWith("https://api.statbotics.io/v3")) {
    if (SB_DOWN) return json({}, 500);
    const p = url.slice("https://api.statbotics.io/v3".length);
    return p in SBD ? json(SBD[p]) : json({}, 404);
  }
  if (url.includes("firestore.googleapis.com")) {
    if (url.includes(":runQuery")) {
      const q = JSON.parse(opt.body).structuredQuery;
      const col = q.from[0].collectionId;
      if (col === "forum_threads") return json([fsDoc("t1", { body: "Silicon Valley Regional çok iyiydi, 254 harikaydı", authorName: "Ali", teamName: "Sultans", topicName: "Etkinlik", createdAtMs: 1790000000000, replyCount: 2 }), fsDoc("t2", { body: "Robot yapım ipuçları", authorName: "Ayşe", createdAtMs: 1780000000000 })]);
      if (col === "daily") return json([fsDoc("d1", { team: 2905, teamName: "Sultans", date: "2026-03-21", ts: 5, text: "Silicon Valley'de 8. olduk", att: [{ id: "IMG1", type: "image/jpeg", name: "a.jpg" }, { id: "DOC1", type: "text/html", name: "x.html" }] })]);
      return json([]);
    }
    return json({ error: "nf" }, 404); // liste/belge: statik OSINT verisiyle devam
  }
  throw new Error("beklenmeyen istek: " + url);
};
process.env.TBA_AUTH_KEY = "test-key";

const mcp = require("../api/mcp.js");

// ---------- Yardimcilar ----------
function call(method, body, headers = {}) {
  return new Promise((resolve) => {
    const res = { headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { resolve({ status: this.statusCode, headers: this.headers, body: b ? JSON.parse(b) : null }); } };
    mcp({ method, headers: Object.assign({ "content-type": "application/json", "x-forwarded-for": "10.0.0." + Math.floor(Math.random() * 200) }, headers), body }, res);
  });
}
const rpc = (method, params, id = 1) => call("POST", { jsonrpc: "2.0", id, method, params });
const tool = async (name, args) => { const r = await rpc("tools/call", { name, arguments: args }); return { isError: r.body.result.isError, data: (() => { try { return JSON.parse(r.body.result.content[0].text); } catch (e) { return r.body.result.content[0].text; } })(), raw: r }; };

let pass = 0, fail = 0;
const t = (name, cond, info) => { if (cond) { pass++; console.log("  ✓ " + name); } else { fail++; console.log("  ✗ " + name, info !== undefined ? JSON.stringify(info).slice(0, 300) : ""); } };

// ---------- Protokol ----------
console.log("PROTOKOL");
let r = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
t("initialize 200 + sürüm eşleşir", r.status === 200 && r.body.result.protocolVersion === "2025-06-18", r.body);
t("serverInfo ve tools yeteneği", r.body.result.serverInfo.name === "bumper-media" && r.body.result.capabilities.tools);
r = await rpc("initialize", { protocolVersion: "1999-01-01" });
t("bilinmeyen sürümde en yeni sürüm önerilir", r.body.result.protocolVersion === "2025-11-25");
r = await call("POST", { jsonrpc: "2.0", method: "notifications/initialized" });
t("bildirim 202 ve gövdesiz", r.status === 202 && r.body === null);
r = await rpc("ping");
t("ping", r.body.result && Object.keys(r.body.result).length === 0);
r = await rpc("tools/list");
const names = r.body.result.tools.map((x) => x.name);
t("31 araç listelenir", names.length === 31 && ["bumper_read_wiki", "bumper_query_data", "get_team_school", "get_active_passive_teams", "ask_frc", "tba_api", "statbotics_api", "bumper_api", "get_event_teams", "get_team_competition_history", "get_team_full_profile", "get_event_analytics", "compare_teams_for_alliance", "search_bumper_media_intel", "list_events", "get_team_history", "get_team_matches", "get_match_details", "get_event_awards", "get_district_rankings", "search_world_teams", "get_world_team_detail", "get_world_stats"].every((n) => names.includes(n)), names);
t("araçlarda şema + açıklama + readOnlyHint, run sızmaz", r.body.result.tools.every((x) => x.inputSchema && x.inputSchema.type === "object" && x.description.length > 80 && x.annotations.readOnlyHint === true && x.title && !("run" in x)));
t("açıklamalar İngilizce", r.body.result.tools.every((x) => !/[ğşıçĞŞİÇ]/.test(x.description + JSON.stringify(x.inputSchema))), r.body.result.tools.map((x) => x.name));
r = await rpc("bilinmeyen/metot");
t("bilinmeyen metot -32601", r.body.error && r.body.error.code === -32601);
r = await call("POST", "{bozuk");
t("bozuk JSON 400 / -32700", r.status === 400 && r.body.error.code === -32700);
r = await call("POST", { jsonrpc: "2.0", id: 1, method: "ping" }, { "content-type": "text/plain" });
t("yanlış Content-Type 415", r.status === 415);
r = await call("GET");
t("GET 405 (durumsuz)", r.status === 405 && r.headers.allow);
r = await call("OPTIONS");
t("OPTIONS 204 + CORS", r.status === 204 && r.headers["access-control-allow-origin"] === "*");
r = await call("POST", [{ jsonrpc: "2.0", id: 1, method: "ping" }, { jsonrpc: "2.0", method: "notifications/initialized" }, { jsonrpc: "2.0", id: 2, method: "tools/list" }]);
t("toplu istek: bildirim hariç 2 yanıt", Array.isArray(r.body) && r.body.length === 2);
r = await call("POST", { jsonrpc: "2.0", id: 1, method: "ping" }, { "mcp-protocol-version": "1900-01-01" });
t("desteklenmeyen Mcp-Protocol-Version 400", r.status === 400);

// ---------- Arac: takim profili ----------
console.log("TAKIM PROFİLİ");
let x = await tool("get_team_full_profile", { team_number: 254 });
t("254: Bumper'da yok -> tba_only", x.data.source_status === "tba_only", x.data);
t("254: kimlik ve site", x.data.identity.nickname === "The Cheesy Poofs" && x.data.contact.website === "https://www.team254.com");
t("254: sosyal medya URL'leri", x.data.contact.social.youtube === "https://www.youtube.com/@team254" && x.data.contact.social.github === "https://github.com/Team254");
t("254: avatar URL, base64 yok", x.data.media.avatar === "https://www.thebluealliance.com/avatar/2026/frc254.png" && !JSON.stringify(x.data).includes("AAAAAAAAAA"));
t("254: foto ve video", x.data.media.photos[0].url === "https://i.imgur.com/abc123h.jpg" && x.data.media.videos[0].url.includes("dQw4w9WgXcQ"));
{ const Tn = require("../api/_tba.js"); t("takım kodu çevirisi (yedek robot dahil)", Tn.num("frc254") === 254 && Tn.num("frc9971B") === "9971B" && Tn.num("x") === null); t("etkinlik türü yazıya çevrilir", Tn.eventBasic({ key: "k", event_type: 0 }).type === "Regional" && Tn.eventBasic({ key: "k", event_type: 99 }).type === "Offseason"); }
t("254: maç özeti (oynanmamış maç sayılmaz)", x.data.performance.matches.played === 3 && x.data.performance.matches.wins === 2 && x.data.performance.matches.losses === 1, x.data.performance.matches);
t("254: etkinlik durumu HTML'siz + OPR", x.data.performance.events[0].status.rank === 1 && !/</.test(x.data.performance.events[0].status.summary) && x.data.performance.events[0].opr.opr === 70.12);
t("254: Statbotics EPA", x.data.performance.statbotics.epa === 85.3 && x.data.performance.statbotics.world_rank === 3 && !("junk" in x.data.performance.statbotics.epa_breakdown));
t("254: sezon varsayılanı TBA'dan (2026)", x.data.season === 2026);
x = await tool("get_team_full_profile", { team_number: 2905 });
t("2905: hibrit (TBA + Bumper OSINT)", x.data.source_status === "hybrid", x.data.source_status);
t("2905: Bumper özeti ve fotoğrafı", x.data.bumper_media && x.data.bumper_media.summary && x.data.media.photos.some((p) => p.url.includes("/api/v1/media/IMG1")));
t("2905: günlük girişte takım numarası", x.data.bumper_media.recent_daily_entries[0].team === 2905, x.data.bumper_media.recent_daily_entries);
t("2905: kısa sosyal medya adları yok", !Object.keys(x.data.contact.social).some((k) => ["yt", "li", "ig", "fb"].includes(k)), x.data.contact.social);
t("2905: HTML eki fotoğraf olarak sızmaz", !JSON.stringify(x.data).includes("DOC1"));
TBA_DOWN = true;
x = await tool("get_team_full_profile", { team_number: 3390, year: 2025 }); // onbellekte olmayan OSINT takimi
t("TBA çökük: Bumper verisiyle döner (bumper_only)", !x.isError && x.data.source_status === "bumper_only" && /error/.test(x.data.sources.tba), x.data.sources);
x = await tool("get_team_full_profile", { team_number: 99998, year: 2025 });
t("TBA çökük + kayıt yok: anlaşılır hata", x.isError && /TBA/.test(x.data), x.data);
TBA_DOWN = false;
x = await tool("get_team_full_profile", { team_number: 99999, year: 2026 });
t("hiç olmayan takım: bulunamadı hatası", x.isError && /bulunamadı/.test(x.data));
x = await tool("get_team_full_profile", { team_number: "abc" });
t("geçersiz numara: genel aramaya düşer, not yazar", !x.isError && /ask_frc/.test(x.data._note), x.data);
x = await tool("get_team_full_profile", { team_number: 254, foo: 1 });
t("bilinmeyen parametre: yok sayılır", !x.isError && x.data.team_number === 254 && x.data.identity, x.data);
x = await tool("get_team_full_profile", {});
t("eksik parametre: genel arama + not", !x.isError && /Eksik/.test(x.data._note), x.data);
SB_DOWN = true;
x = await tool("get_team_full_profile", { team_number: 254, year: 2025 }); // onbellekte olmayan sezon
t("Statbotics çökük: diğerleri döner", !x.isError && x.data.performance.statbotics === null && /error/.test(x.data.sources.statbotics) && x.data.identity.nickname, x.data && (x.data.sources || x.data));
SB_DOWN = false;
const saved = process.env.TBA_AUTH_KEY; delete process.env.TBA_AUTH_KEY;
x = await tool("get_team_full_profile", { team_number: 2905, year: 2024 });
t("TBA anahtarı yok: Bumper ile döner, sebep yazılı", !x.isError && /TBA_AUTH_KEY|ok/.test(x.data.sources.tba) && x.data.identity, x.data.sources);
process.env.TBA_AUTH_KEY = saved;

// ---------- Arac: etkinlik ----------
console.log("ETKİNLİK");
x = await tool("get_event_analytics", { event_key: "2026casj" });
t("etkinlik temel + sıralama", x.data.event.name === "Silicon Valley Regional" && x.data.rankings.top[0].team === 254 && x.data.rankings.sort_by === "Ranking Score");
t("OPR en yüksekten", x.data.opr.top[0].team === 254 && x.data.opr.top[1].team === 2905);
t("finaller ve en yüksek skor", x.data.matches.finals.length === 1 && x.data.matches.highest_alliance_score.score === 160);
t("ittifaklar", x.data.alliances[0].teams.join(",") === "254,1,2" && x.data.alliances[0].status === "f won");
t("Statbotics EPA", x.data.statbotics_epa.top[0].team === 254);
t("Bumper: etkinlikteki OSINT takımları + forum", x.data.bumper_media.osint_teams_at_event.some((y) => y.number === 2905 && y.rank === 8) && x.data.bumper_media.forum_mentions.length >= 1);
x = await tool("get_event_analytics", { event_key: "Silicon Valley", year: 2026 });
t("adla arama çözülür", x.data.event && x.data.event.key === "2026casj" && x.data.resolved_from, x.data);
x = await tool("get_event_analytics", { event_key: "yokboyleetkinlik", year: 2026 });
t("eşleşme yok: anlaşılır hata", x.isError && /bulunamadı/.test(x.data));

// ---------- Arac: karsilastirma ----------
console.log("KARŞILAŞTIRMA");
x = await tool("compare_teams_for_alliance", { team_numbers: [254, 2905], year: 2026 });
t("2 takım yan yana", x.data.teams.length === 2 && x.data.teams[0].epa === 85.3 && x.data.teams[1].opr_best === 40.5, x.data.teams);
t("sıralamalar", x.data.rankings.by_epa[0].team === 254 && x.data.rankings.by_best_event_rank[0].team === 254);
t("kaynak durumu: 254 tba_only, 2905 hybrid", x.data.teams[0].source_status === "tba_only" && x.data.teams[1].source_status === "hybrid");
x = await tool("compare_teams_for_alliance", { team_numbers: [254] });
t("1 takım: hata", x.isError);
x = await tool("compare_teams_for_alliance", { team_numbers: [1, 2, 3, 4, 5] });
t("5 takım: ilk 4 alınır", !x.isError && x.data.teams.length === 4, x.data);

// ---------- Arac: Bumper arama ----------
console.log("BUMPER ARAMA");
x = await tool("search_bumper_media_intel", { query: "Silicon Valley" });
t("forum + günlük girişler bulunur", x.data.results.forum_posts.length === 1 && x.data.results.forum_posts[0].url.endsWith("?thread=t1") && x.data.results.daily_entries.length === 1);
t("forum yazarının UID'si sızmaz", !JSON.stringify(x.data).includes("authorUID"));
t("all aramasında scouting notu yok", !x.data.notes.some((n) => /gizli/.test(n)));
x = await tool("search_bumper_media_intel", { query: "sultans", category: "osint" });
t("OSINT takım kaydı bulunur", x.data.results.osint_teams.some((y) => y.number === 2905) && !("forum_posts" in x.data.results));
x = await tool("search_bumper_media_intel", { query: "2905", category: "scouting" });
t("scouting: gizlilik notu", x.data.notes.some((n) => /gizli/.test(n)) && x.data.total_results === 0);
x = await tool("search_bumper_media_intel", { query: "x", category: "yanlis" });
t("geçersiz kategori: varsayılana düşer", !x.isError, x.data);

// ---------- Yeni araclar ----------
console.log("YENİ ARAÇLAR");
x = await tool("list_events", { year: 2026 });
t("list_events: tarihe göre sıralı, tür yazıyla", x.data.total === 3 && x.data.events[0].key === "2026mimil" && x.data.events[0].type === "District" && x.data.events[0].district === "FIRST In Michigan", x.data.events);
x = await tool("list_events", { year: 2026, country: "turkiye" });
t("list_events: ülke filtresi (aksan duyarsız)", x.data.total === 1 && x.data.events[0].key === "2026tuis");
x = await tool("list_events", { year: 2026, week: 1 });
t("list_events: hafta filtresi (1'den başlar)", x.data.events.map((e) => e.key).join() === "2026tuis", x.data.events);
x = await tool("get_team_history", { team_number: 254 });
t("geçmiş: yıllar sıralı, robotlar, ödül sayıları", x.data.years_participated.join() === "1999,2025,2026" && x.data.robots[0].name === "Undertow" && x.data.award_counts[0].name === "Regional Winners" && x.data.award_counts[0].count === 2 && x.data.awards_by_year[0].year === 2026, x.data);
x = await tool("get_team_history", { team_number: 99999 });
t("geçmiş: olmayan takım hatası", x.isError && /not found/.test(x.data));
x = await tool("get_team_matches", { team_number: 254, year: 2026 });
t("maçlar: kronolojik, oynanmamış işaretli, özet", x.data.matches.length === 4 && x.data.matches[0].key === "2026casj_qm1" && x.data.matches.some((m) => m.result === "not played") && x.data.summary.wins === 2, x.data.matches);
x = await tool("get_team_matches", { team_number: 254, event_key: "2026casj", level: "qm", limit: 2 });
t("maçlar: etkinlik + seviye + limit", x.data.event_key === "2026casj" && x.data.matches.length === 2 && x.data.total_matches === 4);
x = await tool("get_team_matches", { team_number: 254, event_key: "2026casj", level: "f" });
t("maçlar: özet seçilen seviyeye göre", x.data.total_matches === 0 && x.data.summary.played === 0, x.data.summary);
x = await tool("get_team_matches", { team_number: 254, event_key: "bad key" });
t("maçlar: geçersiz etkinlik kodu", x.isError && /Invalid event key/.test(x.data));
x = await tool("get_match_details", { match_key: "2026casj_f1m1" });
t("maç detayı: dağılım sadece düz alanlar, video, yedek robot, DQ", x.data.red.breakdown.teleopPoints === 100 && x.data.red.breakdown.endGameRobot1 === "DeepCage" && !("autoReef" in x.data.red.breakdown) && x.data.videos.length === 1 && x.data.blue.teams.includes("9971B") && x.data.blue.disqualified[0] === 4 && x.data.winner === "red", x.data);
x = await tool("get_match_details", { match_key: "2026casj_qm" });
t("maç detayı: geçersiz kod", x.isError && /Invalid match key/.test(x.data));
x = await tool("get_match_details", { match_key: "2026casj_qm99" });
t("maç detayı: olmayan maç", x.isError && /not found/.test(x.data));
x = await tool("get_event_awards", { event_key: "2026casj" });
t("ödüller: takımlar + kişi adı + Bumper adı", x.data.total === 2 && x.data.awards[1].recipients[0].awardee === "Ayşe Y" && x.data.awards[0].recipients.some((r) => r.team === 2905 && r.bumper_team_name), x.data.awards);
x = await tool("get_district_rankings", { year: 2026 });
t("bölgeler: liste", x.data.districts.length === 2 && x.data.districts[0].abbreviation === "fim");
x = await tool("get_district_rankings", { year: 2026, district: "FIM" });
t("bölge sıralaması: kısaltmayla", x.data.district.key === "2026fim" && x.data.rankings[0].team === 33 && x.data.rankings[0].events[0].points === 75);
x = await tool("get_district_rankings", { year: 2026, district: "michigan", team_number: 254 });
t("bölge sıralaması: adla + takım filtresi", x.data.rankings.length === 1 && x.data.rankings[0].rank === 2);
x = await tool("get_district_rankings", { year: 2026, district: "xyz" });
t("bölge sıralaması: bilinmeyen bölge listeyi söyler", x.isError && /fim, ne/.test(x.data));

// ---------- TBA kurallari: atif + ETag ----------
console.log("TBA KURALLARI");
x = await tool("get_team_full_profile", { team_number: 254, year: 2026 });
t("profil: Powered by The Blue Alliance + link", x.data.attribution.some((a) => a.text === "Powered by The Blue Alliance" && a.url === "https://www.thebluealliance.com"));
t("profil: TBA takım sayfasına link", x.data.identity.tba_url === "https://www.thebluealliance.com/team/254");
x = await tool("get_event_analytics", { event_key: "2026casj" });
t("etkinlik: atıf + TBA etkinlik linki", x.data.attribution[0].text === "Powered by The Blue Alliance" && x.data.event.tba_url.endsWith("/event/2026casj"));
x = await tool("compare_teams_for_alliance", { team_numbers: [254, 2905], year: 2026 });
t("karşılaştırma: atıf + takım linkleri", x.data.attribution[0].source === "The Blue Alliance" && x.data.teams[0].tba_url.endsWith("/team/254"));
TBA_DOWN = true;
x = await tool("get_team_full_profile", { team_number: 3646, year: 2024 });
t("TBA verisi yoksa TBA atfı da yok", !x.data.attribution.some((a) => a.source === "The Blue Alliance"));
TBA_DOWN = false;
const Tc = require("../api/_tba.js");
let e1 = await Tc.tba("/team/frc7777", 1);
await new Promise((r) => setTimeout(r, 5));
let e2 = await Tc.tba("/team/frc7777", 1);
t("ETag: süresi dolunca If-None-Match gönderilir, 304'te eski veri kullanılır", ETAG_HITS.length === 2 && ETAG_HITS[0] === null && ETAG_HITS[1] === '"v1"' && e2.nickname === "Etag" && e1.nickname === "Etag", ETAG_HITS);

// ---------- Dayaniklilik ----------
console.log("DAYANIKLILIK");
await Tc.tba("/team/frc7777", 1);
await new Promise((r) => setTimeout(r, 5));
TBA_DOWN = true;
let st = await Tc.tba("/team/frc7777", 1);
TBA_DOWN = false;
t("TBA çökük + süresi dolmuş: son kopya döner, stale işaretli", st && st.nickname === "Etag" && Tc.staleAt(st) > 0, st);
x = await tool("get_team_profile_full_info", { team: "frc254" });
t("bilinmeyen araç adı: en yakın araca gider", !x.isError && /get_team_full_profile/.test(x.data._note) && x.data.team_number === 254, x.data && x.data._note);
x = await tool("tamamen_uydurma_komut", { soru: "2905" });
t("hiç benzemeyen araç: ask_frc ile döner", !x.isError && /ask_frc/.test(x.data._note) && x.data.detected.team_numbers.includes(2905), x.data && x.data._note);
x = await tool("ask_frc", { q: "254 takımı 2026" });
t("ask_frc: takım ve yıl algılanır", !x.isError && x.data.detected.team_numbers.includes(254) && x.data.detected.years.includes(2026), x.data && x.data.detected);
x = await tool("tba_api", { path: "team/254" });
t("tba_api: frc öneki eklenir", !x.isError && x.data.path === "/team/frc254" && x.data.data.nickname === "The Cheesy Poofs", x.data);
x = await tool("tba_api", { path: "/../../etc" });
t("tba_api: geçersiz yol reddedilir", x.isError);
x = await tool("get_team_full_profile", "254");
t("argüman düz metin: zorunlu alana yazılır", !x.isError && x.data.team_number === 254);
x = await tool("get_team_matches", { team_number: "Team 254", limit: 100000 });
t("sınır aşımı kırpılır, metin numara okunur", !x.isError, x.data);

// ---------- Hiz siniri ----------
console.log("SINIRLAR");
let last;
for (let i = 0; i < 125; i++) last = await call("POST", { jsonrpc: "2.0", id: 1, method: "ping" }, { "x-forwarded-for": "9.9.9.9" });
t("IP başına istek sınırı 429", last.status === 429);

console.log(`\n${pass} geçti, ${fail} kaldı`);
process.exit(fail ? 1 : 0);
