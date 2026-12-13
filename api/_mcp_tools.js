// Bumper Media MCP araclari: TBA v3 + Statbotics EPA + Bumper Media (OSINT, forum) verisini birlestirir.
// Her kaynak bagimsiz cagrilir; biri cokerse digerleri donmeye devam eder (sources alaninda durum yazar).
"use strict";

const T = require("./_tba");
const SB = require("./_statbotics");
const B = require("./_bumper");
const O = require("./_osint");

class ToolError extends Error {}

const settle = (p) => Promise.resolve().then(() => p).then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: e && e.message ? e.message : String(e) }));
const staleNote = (v) => { const at = T.staleAt(v); return at ? "ok (cached copy from " + new Date(at).toISOString().slice(0, 16).replace("T", " ") + " UTC; live source unavailable)" : "ok"; };
const srcState = (r, empty) => (!r ? "skipped" : r.ok ? (r.v == null || (Array.isArray(r.v) && !r.v.length) ? (empty || "no_data") : staleNote(r.v)) : "error: " + r.e);
const val = (r, d = null) => (r && r.ok && r.v != null ? r.v : d);

// Kaynak atfi: TBA gelistirici kurallari "Powered by The Blue Alliance" + link istiyor.
function attribution(tba, sb, bumper) {
  const a = [];
  if (tba) a.push({ source: "The Blue Alliance", text: T.ATTRIBUTION.text, url: T.ATTRIBUTION.url });
  if (sb) a.push({ source: "Statbotics", text: "EPA data from Statbotics", url: "https://www.statbotics.io" });
  if (bumper) a.push({ source: "Bumper Media", text: "Bumper Media OSINT", url: "https://bumpermedia.online" });
  return a;
}

function teamNum(x) {
  const m = /(\d{1,5})/.exec(String(x == null ? "" : x));
  const n = m ? Number(m[1]) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > 99999) throw new ToolError("Geçersiz takım numarası: " + x);
  return n;
}
async function seasonOf(y) {
  if (y == null || y === "") return T.currentSeason();
  const m = /(\d{4})/.exec(String(y));
  const n = m ? Number(m[1]) : NaN;
  if (!Number.isInteger(n) || n < 1992 || n > 2100) return T.currentSeason();
  return n;
}

// Etkinlik OPR'lari (takim bazinda)
async function teamOprs(teamKey, eventKeys) {
  const out = {};
  await Promise.all(eventKeys.slice(0, 8).map(async (k) => {
    try {
      const o = await T.tba("/event/" + k + "/oprs", 600000);
      if (o && o.oprs && o.oprs[teamKey] != null) out[k] = { opr: T.r2(o.oprs[teamKey]), dpr: T.r2(o.dprs && o.dprs[teamKey]), ccwm: T.r2(o.ccwms && o.ccwms[teamKey]) };
    } catch (e) {}
  }));
  return out;
}
function oprStats(oprs) {
  const v = Object.values(oprs).map((x) => x.opr).filter((x) => typeof x === "number");
  if (!v.length) return { best: null, avg: null, events: 0 };
  return { best: Math.max(...v), avg: T.r2(v.reduce((a, b) => a + b, 0) / v.length), events: v.length };
}

const SOC_NAMES = { ig: "instagram", yt: "youtube", fb: "facebook", li: "linkedin", gh: "github", tt: "tiktok", twitter: "x", lt: "linktree" };
function mergeSocial(...srcs) {
  const out = {};
  for (const s of srcs) for (const [k, u] of Object.entries(s || {})) {
    if (!/^https?:\/\//.test(u || "")) continue;
    const key = SOC_NAMES[k] || k;
    if (!out[key]) out[key] = u;
  }
  return out;
}

// ============ 1) Takim profili ============
async function getTeamFullProfile(args) {
  const n = teamNum(args.team_number);
  const year = await seasonOf(args.year);
  const key = "frc" + n;
  const [tTeam, tSoc, tMed, tEv, tSt, tMat, tAw, sY, bOs, bPh, bDy] = await Promise.all([
    settle(T.tba("/team/" + key, 3600000)),
    settle(T.tba("/team/" + key + "/social_media", 3600000)),
    settle(T.tba("/team/" + key + "/media/" + year, 1800000)),
    settle(T.tba("/team/" + key + "/events/" + year + "/simple", 1800000)),
    settle(T.tba("/team/" + key + "/events/" + year + "/statuses", 300000)),
    settle(T.tba("/team/" + key + "/matches/" + year + "/simple", 300000)),
    settle(T.tba("/team/" + key + "/awards/" + year, 1800000)),
    settle(SB.teamYear(n, year)),
    settle(B.osintTeam(n)),
    settle(B.teamPhotos(n)),
    settle(B.dailyFor(n, 3)),
  ]);
  const school = await require("./_school").getSchool(n).catch(() => null);
  const linkedData = await require("./_hub").teamDataByNumber(n).then((x) => x.data).catch(() => []);
  const tbaTeam = T.team(val(tTeam));
  const osint = val(bOs);
  if (!tbaTeam && !osint) {
    if (!tTeam.ok) throw new ToolError("Takım bilgisi alınamadı: TBA " + tTeam.e + (bOs.ok ? "; Bumper Media'da da kayıt yok" : "; Bumper " + bOs.e));
    throw new ToolError("Takım " + n + " bulunamadı (TBA'da ve Bumper Media'da kaydı yok).");
  }
  const events = (val(tEv, []) || []).slice().sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)));
  const statuses = val(tSt, {}) || {};
  const oprs = events.length ? await teamOprs(key, events.map((e) => e.key)) : {};
  const tm = T.media(val(tMed, []), n, year);
  const matches = T.matchSummary(val(tMat, []), key);
  const status = tbaTeam && osint ? "hybrid" : tbaTeam ? "tba_only" : "bumper_only";

  return {
    team_number: n,
    season: year,
    source_status: status,
    school,
    linked_data: linkedData,
    identity: {
      nickname: (tbaTeam && tbaTeam.nickname) || (osint && osint.name) || null,
      full_name: tbaTeam ? tbaTeam.full_name : osint && osint.organization,
      school: (tbaTeam && tbaTeam.school) || (osint && osint.school) || null,
      city: (tbaTeam && tbaTeam.city) || (osint && osint.city) || null,
      state_prov: (tbaTeam && tbaTeam.state_prov) || (osint && osint.province) || null,
      country: (tbaTeam && tbaTeam.country) || (osint && osint.country) || null,
      rookie_year: (tbaTeam && tbaTeam.rookie_year) || (osint && osint.rookie_year) || null,
      tba_url: tbaTeam ? tbaTeam.tba_url : null,
    },
    contact: {
      website: (tbaTeam && tbaTeam.website) || (osint && osint.website) || null,
      social: mergeSocial(T.social(val(tSoc, [])), osint && osint.social),
    },
    media: {
      avatar: tm.avatar,
      bumper_logo: osint ? osint.logo : null,
      photos: tm.photos.concat(val(bPh, [])).slice(0, 16),
      videos: tm.videos,
      cad: tm.cad,
    },
    performance: {
      statbotics: val(sY),
      season_opr: oprStats(oprs),
      matches,
      events: events.map((e) => Object.assign(T.eventBasic(e), { status: T.teamStatus(statuses[e.key]), opr: oprs[e.key] || null })),
      awards: (val(tAw, []) || []).map((a) => ({ name: a.name, event: a.event_key })),
    },
    bumper_media: osint ? {
      summary: osint.summary, mission: osint.mission, vision: osint.vision,
      achievements: osint.achievements, sponsors: osint.sponsors, needs: osint.needs, offers: osint.offers,
      news: osint.news, recent_daily_entries: val(bDy, []).map(({ attachments, ...x }) => x),
      profile_url: osint.osint_url,
    } : null,
    sources: {
      tba: tbaTeam ? "ok" : srcState(tTeam, "team_not_found"),
      statbotics: srcState(sY),
      bumper_media: osint ? "ok" : srcState(bOs, "no_record"),
    },
    attribution: attribution(!!tbaTeam, !!val(sY), !!osint),
  };
}

// ============ 2) Etkinlik analizi ============
async function resolveEvent(input, year) {
  const raw = String(input || "").trim();
  if (!raw) throw new ToolError("event_key gerekli (örn. 2026tuis ya da etkinlik adı)");
  if (/^\d{4}[a-z0-9]{2,16}$/i.test(raw)) return { key: raw.toLowerCase(), candidates: null };
  const y = await seasonOf(year);
  const list = await T.tba("/events/" + y + "/simple", 3600000);
  const ws = O.fold(raw).split(/\s+/).filter(Boolean);
  const scored = (list || []).map((e) => {
    const h = O.fold([e.name, e.short_name, e.city, e.state_prov, e.country, e.key, e.event_code].join(" "));
    return { e, s: ws.reduce((a, w) => a + (h.includes(w) ? 1 : 0), 0) };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || String(a.e.start_date).localeCompare(String(b.e.start_date)));
  if (!scored.length) throw new ToolError(y + " sezonunda \"" + raw + "\" ile eşleşen etkinlik bulunamadı. Etkinlik kodunu (örn. " + y + "tuis) dene.");
  return { key: scored[0].e.key, candidates: scored.slice(0, 5).map((x) => ({ key: x.e.key, name: x.e.name, start_date: x.e.start_date })) };
}

async function getEventAnalytics(args) {
  const { key, candidates } = await resolveEvent(args.event_key, args.year);
  const [tEv, tRk, tMt, tOp, tAl, tTk, sEp, bNums] = await Promise.all([
    settle(T.tba("/event/" + key, 3600000)),
    settle(T.tba("/event/" + key + "/rankings", 300000)),
    settle(T.tba("/event/" + key + "/matches/simple", 300000)),
    settle(T.tba("/event/" + key + "/oprs", 600000)),
    settle(T.tba("/event/" + key + "/alliances", 300000)),
    settle(T.tba("/event/" + key + "/teams/keys", 3600000)),
    settle(SB.eventEpas(key)),
    settle(B.osintNumbers()),
  ]);
  const ev = val(tEv);
  if (!ev && tEv.ok) throw new ToolError("Etkinlik bulunamadı: " + key);
  if (!ev && !tEv.ok) throw new ToolError("Etkinlik bilgisi alınamadı (TBA " + tEv.e + ")");

  const rk = val(tRk) || {};
  const sortName = rk.sort_order_info && rk.sort_order_info[0] ? rk.sort_order_info[0].name : null;
  const rankings = (rk.rankings || []).map((r) => ({
    rank: r.rank, team: T.num(r.team_key), record: r.record ? r.record.wins + "-" + r.record.losses + "-" + r.record.ties : null,
    matches_played: r.matches_played, [sortName ? "ranking_score" : "sort_1"]: r.sort_orders ? r.sort_orders[0] : null, dq: r.dq || 0,
  }));
  const rankOf = new Map(rankings.map((r) => [r.team, r.rank]));

  const op = val(tOp) || {};
  const oprList = Object.keys(op.oprs || {}).map((k) => ({ team: T.num(k), opr: T.r2(op.oprs[k]), dpr: T.r2(op.dprs && op.dprs[k]), ccwm: T.r2(op.ccwms && op.ccwms[k]) })).sort((a, b) => b.opr - a.opr);
  const oprOf = new Map(oprList.map((o) => [o.team, o.opr]));

  const ms = (val(tMt) || []).filter((m) => m.alliances && m.alliances.red && m.alliances.red.score >= 0 && m.alliances.blue.score >= 0);
  let high = null, marginSum = 0;
  for (const m of ms) {
    for (const side of ["red", "blue"]) { const a = m.alliances[side]; if (!high || a.score > high.score) high = { score: a.score, match: m.key, alliance: side, teams: a.team_keys.map(T.num) }; }
    marginSum += Math.abs(m.alliances.red.score - m.alliances.blue.score);
  }
  const ordered = ms.slice().sort((a, b) => (b.actual_time || b.time || 0) - (a.actual_time || a.time || 0));
  const compact = (m) => ({ key: m.key, level: m.comp_level, red: m.alliances.red.team_keys.map(T.num), red_score: m.alliances.red.score, blue: m.alliances.blue.team_keys.map(T.num), blue_score: m.alliances.blue.score, winner: m.winning_alliance || "tie" });
  const finals = ms.filter((m) => m.comp_level === "f").sort((a, b) => a.match_number - b.match_number).map(compact);

  const alliances = (val(tAl) || []).map((a, i) => ({ number: i + 1, name: a.name || null, teams: (a.picks || []).map(T.num), status: a.status ? [a.status.level, a.status.status].filter(Boolean).join(" ") || null : null }));

  const nums = val(bNums) || new Map();
  const eventTeams = (val(tTk) || []).map(T.num);
  const trTeams = eventTeams.filter((n) => nums.has(n)).map((n) => { const t = nums.get(n); return { number: n, name: t.name, city: t.city, province: t.province, rank: rankOf.get(n) ?? null, opr: oprOf.get(n) ?? null, bumper_profile: O.SITE + "/api/v1/team/" + n }; });
  const forum = await settle(B.searchForum([ev.short_name || ev.name, key].join(" "), 5));

  return {
    event: T.eventBasic(ev),
    resolved_from: candidates ? { query: args.event_key, other_candidates: candidates.slice(1) } : undefined,
    team_count: eventTeams.length || rankings.length || null,
    rankings: { sort_by: sortName, total: rankings.length, top: rankings.slice(0, 30) },
    opr: { top: oprList.slice(0, 15), top_ccwm: oprList.slice().sort((a, b) => b.ccwm - a.ccwm).slice(0, 8).map(({ team, ccwm }) => ({ team, ccwm })) },
    statbotics_epa: { top: val(sEp, []).slice(0, 12), url: "https://www.statbotics.io/event/" + key },
    matches: {
      played: ms.length, qualification: ms.filter((m) => m.comp_level === "qm").length, playoff: ms.filter((m) => m.comp_level !== "qm").length,
      highest_alliance_score: high, avg_winning_margin: ms.length ? T.r2(marginSum / ms.length) : null,
      finals, recent: ordered.slice(0, 8).map(compact),
    },
    alliances,
    bumper_media: {
      note: "Bumper Media'nın etkinliğe özel ayrı bir analiz verisi yok; aşağıdakiler Bumper OSINT'teki takımlar ve forum gönderileridir.",
      osint_teams_total: trTeams.length,
      osint_teams_at_event: trTeams.sort((a, b) => (a.rank || 999) - (b.rank || 999)).slice(0, 25),
      forum_mentions: val(forum, []),
    },
    sources: { tba: "ok", rankings: srcState(tRk), matches: srcState(tMt), opr: srcState(tOp), statbotics: srcState(sEp), bumper_media: bNums.ok ? "ok" : srcState(bNums) },
    attribution: attribution(true, val(sEp, []).length > 0, trTeams.length > 0 || val(forum, []).length > 0),
  };
}

// ============ 3) Ittifak karsilastirmasi ============
async function compareTeams(args) {
  const list = Array.isArray(args.team_numbers) ? args.team_numbers : [];
  const nums = [...new Set(list.map(teamNum))];
  if (nums.length < 2 || nums.length > 4) throw new ToolError("team_numbers 2 ile 4 arasında farklı takım numarası içermeli");
  const year = await seasonOf(args.year);
  const rows = await Promise.all(nums.map(async (n) => {
    const key = "frc" + n;
    const [tTeam, tEv, tSt, tMat, tAw, sY, bOs] = await Promise.all([
      settle(T.tba("/team/" + key, 3600000)),
      settle(T.tba("/team/" + key + "/events/" + year + "/simple", 1800000)),
      settle(T.tba("/team/" + key + "/events/" + year + "/statuses", 300000)),
      settle(T.tba("/team/" + key + "/matches/" + year + "/simple", 300000)),
      settle(T.tba("/team/" + key + "/awards/" + year, 1800000)),
      settle(SB.teamYear(n, year)),
      settle(B.osintTeam(n)),
    ]);
    const tt = T.team(val(tTeam)), os = val(bOs), sb = val(sY);
    const evs = val(tEv, []) || [];
    const oprs = evs.length ? await teamOprs(key, evs.map((e) => e.key)) : {};
    const os2 = oprStats(oprs);
    const ccwm = Object.values(oprs).map((x) => x.ccwm).filter((x) => typeof x === "number");
    const st = val(tSt, {}) || {};
    const ranks = Object.entries(st).filter(([, s]) => s && s.qual && s.qual.ranking).map(([k, s]) => ({ event: k, rank: s.qual.ranking.rank, of: s.qual.num_teams }));
    const m = T.matchSummary(val(tMat, []), key);
    return {
      team: n,
      name: (tt && tt.nickname) || (os && os.name) || null,
      tba_url: tt ? tt.tba_url : null,
      location: [(tt && tt.city) || (os && os.city), (tt && tt.country) || (os && os.country)].filter(Boolean).join(", ") || null,
      source_status: tt && os ? "hybrid" : tt ? "tba_only" : os ? "bumper_only" : "not_found",
      epa: sb ? sb.epa : null, epa_norm: sb ? sb.epa_norm : null, epa_world_rank: sb ? sb.world_rank : null, epa_breakdown: sb ? sb.epa_breakdown : null,
      opr_best: os2.best, opr_avg: os2.avg, ccwm_best: ccwm.length ? Math.max(...ccwm) : null,
      event_ranks: ranks, best_rank: ranks.length ? Math.min(...ranks.map((r) => r.rank)) : null,
      events_played: evs.length,
      record: m.played ? m.wins + "-" + m.losses + "-" + m.ties : null, win_rate: m.win_rate, avg_score: m.avg_score, high_score: m.high_score ? m.high_score.score : null,
      awards: (val(tAw, []) || []).map((a) => a.name).slice(0, 8),
      bumper_media: os ? { summary: B.clip(os.summary, 200) || null, achievements: os.achievements.slice(0, 4) } : null,
      sources: { tba: tt ? "ok" : srcState(tTeam, "team_not_found"), statbotics: srcState(sY), bumper_media: os ? "ok" : srcState(bOs, "no_record") },
    };
  }));
  const leader = (f, asc) => {
    const v = rows.filter((r) => typeof r[f] === "number");
    if (!v.length) return null;
    v.sort((a, b) => (asc ? a[f] - b[f] : b[f] - a[f]));
    return v.map((r) => ({ team: r.team, [f]: r[f] }));
  };
  return {
    season: year,
    teams: rows,
    attribution: attribution(rows.some((r) => r.sources.tba === "ok"), rows.some((r) => r.epa != null), rows.some((r) => r.bumper_media)),
    rankings: { by_epa: leader("epa"), by_opr_best: leader("opr_best"), by_ccwm_best: leader("ccwm_best"), by_win_rate: leader("win_rate"), by_best_event_rank: leader("best_rank", true) },
    notes: [
      "EPA (Statbotics) sezon geneli beklenen puan katkısıdır; OPR/CCWM (TBA) etkinlik bazında hesaplanır, burada sezondaki en iyi ve ortalama değerler verildi.",
      "Bumper Media'da kaydı olmayan takımlar TBA ve Statbotics verisiyle karşılaştırıldı.",
    ],
  };
}

// ============ 4) Bumper Media arama ============
async function searchIntel(args) {
  const q = String(args.query || "").trim();
  if (!q) throw new ToolError("query gerekli");
  const cat = String(args.category || "all").toLowerCase();
  if (!["news", "osint", "scouting", "all"].includes(cat)) throw new ToolError("category şunlardan biri olmalı: news, osint, scouting, all");
  const limit = Math.min(15, Math.max(1, parseInt(args.limit, 10) || 8));
  const want = (c) => cat === "all" || cat === c;
  const [fo, os, dy] = await Promise.all([
    want("news") ? settle(B.searchForum(q, limit)) : null,
    want("news") || want("osint") ? settle(B.searchOsint(q, limit)) : null,
    want("osint") ? settle(B.searchDaily(q, limit)) : null,
  ]);
  const osv = val(os, { teams: [], news: [] });
  const results = {};
  if (want("news")) { results.forum_posts = val(fo, []); results.osint_news = osv.news; }
  if (want("osint")) { results.osint_teams = osv.teams; results.daily_entries = val(dy, []); }
  const notes = [];
  if (cat === "scouting") notes.push("Scouting notları takımlara özel ve gizlidir; bu herkese açık bağlayıcı üzerinden sunulmaz. Takımlar kendi scouting verilerini Bumper Media'da giriş yaparak görebilir.");
  const total = Object.values(results).reduce((a, v) => a + (Array.isArray(v) ? v.length : 0), 0);
  if (!total && cat !== "scouting") notes.push("Sonuç bulunamadı. Daha kısa ya da farklı anahtar kelime dene (takım numarası, takım adı, şehir).");
  return {
    query: q, category: cat, total_results: total, results, notes,
    sources: { forum: srcState(fo), osint: srcState(os), daily: srcState(dy) },
  };
}

// ============ 5) Etkinlik listesi ============
const EVENT_KEY = /^\d{4}[a-z0-9]{2,16}$/;
async function listEvents(args) {
  const year = await seasonOf(args.year);
  const list = await T.tba("/events/" + year, 3600000);
  if (!list) throw new ToolError("No events found for " + year + ".");
  const fold = O.fold;
  const country = fold(args.country || ""), q = fold(args.query || "").split(/\s+/).filter(Boolean);
  const week = args.week != null ? Number(args.week) : null;
  let ev = list.filter((e) =>
    (!country || fold(e.country).includes(country)) &&
    (week == null || (e.week != null && e.week + 1 === week)) &&
    (!q.length || q.every((w) => fold([e.name, e.short_name, e.city, e.state_prov, e.key, e.district && e.district.display_name].join(" ")).includes(w))));
  if (args.upcoming_only) { const today = new Date().toISOString().slice(0, 10); ev = ev.filter((e) => String(e.end_date) >= today); }
  ev.sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)) || String(a.key).localeCompare(String(b.key)));
  const limit = Math.min(100, Math.max(1, parseInt(args.limit, 10) || 50));
  return {
    season: year, total: ev.length,
    events: ev.slice(0, limit).map((e) => Object.assign(T.eventBasic(e), { district: e.district ? e.district.display_name : null, state_prov: e.state_prov || null })),
    attribution: attribution(true, false, false),
  };
}

// ============ 6) Takim gecmisi (tum yillar) ============
async function getTeamHistory(args) {
  const n = teamNum(args.team_number), key = "frc" + n;
  const [tTeam, tYears, tRobots, tAwards, tDist, bOs] = await Promise.all([
    settle(T.tba("/team/" + key, 3600000)),
    settle(T.tba("/team/" + key + "/years_participated", 3600000)),
    settle(T.tba("/team/" + key + "/robots", 3600000)),
    settle(T.tba("/team/" + key + "/awards", 3600000)),
    settle(T.tba("/team/" + key + "/districts", 3600000)),
    settle(B.osintTeam(n)),
  ]);
  const tt = T.team(val(tTeam));
  if (!tt) {
    if (!tTeam.ok) throw new ToolError("Could not load team history: The Blue Alliance " + tTeam.e);
    throw new ToolError("Team " + n + " was not found on The Blue Alliance.");
  }
  const awards = (val(tAwards, []) || []).slice().sort((a, b) => (b.year || 0) - (a.year || 0));
  const byYear = {};
  for (const a of awards) (byYear[a.year] = byYear[a.year] || []).push({ name: a.name, event: a.event_key });
  const counts = {};
  for (const a of awards) counts[a.name] = (counts[a.name] || 0) + 1;
  const years = (val(tYears, []) || []).slice().sort((a, b) => a - b);
  const os = val(bOs);
  return {
    team_number: n, nickname: tt.nickname, city: tt.city, country: tt.country, rookie_year: tt.rookie_year, tba_url: tt.tba_url,
    seasons_played: years.length, years_participated: years,
    robots: (val(tRobots, []) || []).slice().sort((a, b) => a.year - b.year).map((r) => ({ year: r.year, name: r.robot_name })),
    districts: (val(tDist, []) || []).map((d) => ({ year: d.year, key: d.key, name: d.display_name })),
    awards_total: awards.length,
    award_counts: Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count })),
    awards_by_year: Object.keys(byYear).sort((a, b) => b - a).map((y) => ({ year: Number(y), awards: byYear[y] })),
    bumper_media: os ? { summary: B.clip(os.summary, 300) || null, achievements: os.achievements.slice(0, 6), profile_url: os.osint_url } : null,
    sources: { tba: "ok", bumper_media: os ? "ok" : srcState(bOs, "no_record") },
    attribution: attribution(true, false, !!os),
  };
}

// ============ 7) Takimin maclari ============
const LEVELS = { qm: "Qualification", ef: "Eighth-final", qf: "Quarterfinal", sf: "Semifinal", f: "Final" };
async function getTeamMatches(args) {
  const n = teamNum(args.team_number), key = "frc" + n;
  let path, scope;
  if (args.event_key) {
    const ek = String(args.event_key).toLowerCase();
    if (!EVENT_KEY.test(ek)) throw new ToolError("Invalid event key: " + args.event_key + " (expected e.g. 2025tuis2)");
    path = "/team/" + key + "/event/" + ek + "/matches/simple"; scope = { event_key: ek };
  } else {
    const year = await seasonOf(args.year);
    path = "/team/" + key + "/matches/" + year + "/simple"; scope = { season: year };
  }
  const list = await T.tba(path, 300000);
  if (list == null) throw new ToolError("No matches found for team " + n + (scope.event_key ? " at " + scope.event_key : " in " + scope.season) + ".");
  const lvl = args.level && args.level !== "all" ? args.level : null;
  const order = { qm: 0, ef: 1, qf: 2, sf: 3, f: 4 };
  const picked = list.filter((m) => !lvl || (lvl === "playoff" ? m.comp_level !== "qm" : m.comp_level === lvl));
  const rows = picked
    .map((m) => {
      const side = (m.alliances.red.team_keys || []).includes(key) ? "red" : "blue";
      const my = m.alliances[side], op = m.alliances[side === "red" ? "blue" : "red"];
      const played = my.score != null && my.score >= 0 && op.score >= 0;
      return {
        key: m.key, event: m.event_key, level: LEVELS[m.comp_level] || m.comp_level, set: m.set_number, match: m.match_number,
        alliance: side, partners: (my.team_keys || []).filter((k) => k !== key).map(T.num), opponents: (op.team_keys || []).map(T.num),
        score: played ? my.score : null, opp_score: played ? op.score : null,
        result: !played ? "not played" : m.winning_alliance === side ? "W" : m.winning_alliance ? "L" : "T",
        time: (m.actual_time || m.time) ? new Date((m.actual_time || m.time) * 1000).toISOString() : null,
        _o: [(m.actual_time || m.time || 9e15), order[m.comp_level] || 0, m.set_number || 0, m.match_number || 0], // saati olmayan maclar sona
      };
    })
    .sort((a, b) => a._o[0] - b._o[0] || a._o[1] - b._o[1] || a._o[2] - b._o[2] || a._o[3] - b._o[3])
    .map(({ _o, ...r }) => r);
  const limit = Math.min(150, Math.max(1, parseInt(args.limit, 10) || 60));
  const summary = T.matchSummary(picked, key); // ozet, secilen seviyedeki maclara gore
  return Object.assign({ team_number: n }, scope, {
    summary: { played: summary.played, wins: summary.wins, losses: summary.losses, ties: summary.ties, win_rate: summary.win_rate, avg_score: summary.avg_score, high_score: summary.high_score },
    total_matches: rows.length, matches: rows.slice(-limit),
    attribution: attribution(true, false, false),
  });
}

// ============ 8) Mac detayi ============
function breakdown(b) {
  if (!b || typeof b !== "object") return null;
  const out = {};
  for (const [k, v] of Object.entries(b)) {
    if (typeof v === "number" || typeof v === "boolean") out[k] = v;
    else if (typeof v === "string" && v.length <= 32) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}
async function getMatchDetails(args) {
  const mk = String(args.match_key || "").toLowerCase().trim();
  if (!/^\d{4}[a-z0-9]{2,16}_(qm|ef|qf|sf|f)\d{1,3}(m\d{1,2})?$/.test(mk)) throw new ToolError("Invalid match key: " + args.match_key + " (expected e.g. 2025tuis2_qm18 or 2025tuis2_f1m2)");
  const m = await T.tba("/match/" + mk, 300000);
  if (!m) throw new ToolError("Match " + mk + " was not found on The Blue Alliance.");
  const side = (c) => {
    const a = m.alliances[c] || {};
    return { teams: (a.team_keys || []).map(T.num), surrogates: (a.surrogate_team_keys || []).map(T.num), disqualified: (a.dq_team_keys || []).map(T.num), score: a.score, breakdown: breakdown(m.score_breakdown && m.score_breakdown[c]) };
  };
  const t = m.actual_time || m.time;
  return {
    key: m.key, event: m.event_key, level: LEVELS[m.comp_level] || m.comp_level, set: m.set_number, match: m.match_number,
    played: m.alliances.red.score >= 0 && m.alliances.blue.score >= 0,
    winner: m.winning_alliance || (m.alliances.red.score >= 0 ? "tie" : null),
    time: t ? new Date(t * 1000).toISOString() : null,
    red: side("red"), blue: side("blue"),
    videos: (m.videos || []).filter((v) => v.type === "youtube" && v.key).map((v) => "https://www.youtube.com/watch?v=" + encodeURIComponent(v.key)),
    tba_url: "https://www.thebluealliance.com/match/" + m.key,
    attribution: attribution(true, false, false),
  };
}

// ============ 9) Etkinlik odulleri ============
async function getEventAwards(args) {
  const ek = String(args.event_key || "").toLowerCase().trim();
  if (!EVENT_KEY.test(ek)) throw new ToolError("Invalid event key: " + args.event_key + " (expected e.g. 2025tuis2; use list_events to find keys)");
  const [tAw, tEv, bNums] = await Promise.all([settle(T.tba("/event/" + ek + "/awards", 1800000)), settle(T.tba("/event/" + ek, 3600000)), settle(B.osintNumbers())]);
  if (!tAw.ok) throw new ToolError("Could not load awards: The Blue Alliance " + tAw.e);
  const ev = val(tEv);
  if (!ev && !val(tAw)) throw new ToolError("Event " + ek + " was not found on The Blue Alliance.");
  const nums = val(bNums) || new Map();
  const awards = (val(tAw, []) || []).map((a) => ({
    name: a.name,
    recipients: (a.recipient_list || []).map((r) => {
      const n = T.num(r.team_key);
      return { team: n, awardee: r.awardee || null, bumper_team_name: typeof n === "number" && nums.has(n) ? nums.get(n).name : undefined };
    }),
  }));
  return { event: ev ? T.eventBasic(ev) : { key: ek }, total: awards.length, awards, attribution: attribution(true, false, false) };
}

// ============ 10) Bolge (district) siralamasi ============
async function getDistrictRankings(args) {
  const year = await seasonOf(args.year);
  const districts = (await T.tba("/districts/" + year, 3600000)) || [];
  const dlist = districts.map((d) => ({ key: d.key, abbreviation: d.abbreviation, name: d.display_name }));
  if (!args.district) return { season: year, districts: dlist, note: "Pass one of these keys or abbreviations as district to get its rankings.", attribution: attribution(true, false, false) };
  const want = O.fold(args.district);
  const d = districts.find((x) => [x.key, x.abbreviation, x.display_name].some((v) => O.fold(v) === want || O.fold(v) === O.fold(year + want)))
    || districts.find((x) => O.fold(x.display_name).includes(want));
  if (!d) throw new ToolError("District \"" + args.district + "\" not found for " + year + ". Available: " + dlist.map((x) => x.abbreviation).join(", "));
  const rk = (await T.tba("/district/" + d.key + "/rankings", 600000)) || [];
  let rows = rk.map((r) => ({
    rank: r.rank, team: T.num(r.team_key), points: r.point_total, rookie_bonus: r.rookie_bonus || 0,
    events: (r.event_points || []).map((e) => ({ event: e.event_key, points: e.total, district_championship: !!e.district_cmp })),
  }));
  if (args.team_number != null) { const n = teamNum(args.team_number); rows = rows.filter((r) => r.team === n); }
  const limit = Math.min(200, Math.max(1, parseInt(args.limit, 10) || 50));
  return {
    season: year, district: { key: d.key, abbreviation: d.abbreviation, name: d.display_name }, total_teams: rk.length,
    rankings: rows.slice(0, limit),
    tba_url: "https://www.thebluealliance.com/events/" + d.abbreviation + "/" + year,
    attribution: attribution(true, false, false),
  };
}

// ============ Tanimlar ============

// ---------- Dunya arsivi (ayrintili sorgu) ----------
const WQ = () => require("./_query");
const WD = () => require("./_world");
const HASLIST = () => Object.keys(WD().HAS);
function worldQ(args) {
  const q = {};
  for (const k of ["q", "sort", "order", "level", "status"]) if (args[k]) q[k] = String(args[k]);
  for (const k of ["country", "state", "city"]) if (args[k]) q[k] = [].concat(args[k]).join(",");
  for (const k of ["rookie", "since", "until", "from", "to", "near_team", "radius_km"]) if (args[k]) q[k] = String(args[k]);
  if (Array.isArray(args.numbers) && args.numbers.length) q.numbers = args.numbers.join(",");
  if (args.near_lat != null && args.near_lon != null) q.near = args.near_lat + "," + args.near_lon;
  if (Array.isArray(args.facets) && args.facets.length) q.facets = args.facets.join(",");
  if (args.has_school_data) q.has_school_data = "1";
  if (args.school_type) q.school_type = [].concat(args.school_type).join(",");
  for (const k of ["min_lgs", "min_grad_rate"]) if (args[k] != null) q[k] = String(args[k]);
  if (args.sort_by) q.sort = String(args.sort_by);
  if (args.include_school) q.include = "school";
  const has = [].concat(args.has || [], (args.missing || []).map((x) => "!" + x));
  if (has.length) q.has = has.join(",");
  return q;
}
async function searchWorldTeams(args) {
  const d = await WD().data();
  const q = Object.assign(worldQ(args), { limit: String(Math.min(200, args.limit || 50)), offset: String(args.offset || 0), maxLimit: 200 });
  if (args.fields && args.fields.length) q.fields = args.fields.join(","); else q.view = "simple";
  const SC = require("./_school");
  const r = SC.wantsSchool(q) ? await SC.filterTeams(d, q, 200) : WD().query(d, q);
  if (args.with_coverage) for (const t of r.teams) t.coverage = WQ().coverage(d.byNumber.get(t.number));
  return Object.assign(r, { source: "Bumper Media world archive (TBA + OSINT + archive)", has_options: HASLIST() });
}
async function getWorldTeamDetail(args) {
  const d = await WD().data();
  const x = await WQ().detail(d, args.team_number, (args.include || ["coverage", "wiki"]).join(","));
  if (!x) throw new ToolError("Takım bulunamadı: " + args.team_number);
  return x;
}
async function getWorldStats(args) {
  const d = await WD().data();
  const q = Object.assign(worldQ(args), { group_by: args.group_by || "country", top: String(args.top || 30) });
  if (q.group_by === "school_type" || q.group_by === "school_match") {
    const r = await require("./_school").filterTeams(d, Object.assign({}, q, { limit: "100000" }), 1e6), g = new Map();
    for (const t of r.teams) { const k = (q.group_by === "school_type" ? t.school && t.school.type : t.school && t.school.match && t.school.match.status) || "?"; g.set(k, (g.get(k) || 0) + 1); }
    const groups = [...g].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count);
    return { total: r.total, group_by: q.group_by, groups: groups.slice(0, Number(q.top) || 30), with_indicators: r.teams.filter((t) => t.school && t.school.indicators && t.school.indicators.length).length, note: r.note };
  }
  return WQ().stats(d, q);
}

async function getTeamWayback(args) {
  const d = await WD().data();
  const t = d.byNumber.get(args.team_number);
  if (!t) throw new ToolError("Takım bulunamadı: " + args.team_number);
  if (!t.website) return { number: t.number, name: t.name, website: null, note: "Takımın kayıtlı web sitesi yok" };
  const WB = require("./_wayback");
  const base = { number: t.number, name: t.name, website: t.website, status: t.status || null };
  if (args.mode === "live") return Object.assign(base, await WB.live(t.website, t.number));
  const list = await WB.snapshots(t.website);
  const snaps = (list && list.snapshots) || [];
  let ts = args.timestamp ? String(args.timestamp).replace(/\D/g, "") : "";
  if (args.mode === "snapshot" || ts) {
    // Yil ya da tarih verildiyse en yakin kayit; hic verilmediyse en yeni kayit
    if (ts.length < 14 && snaps.length) {
      const pick = ts ? snaps.filter((x) => String(x.ts).startsWith(ts)) : [];
      const s0 = (pick.length ? pick : snaps).slice().sort((a, b) => String(b.ts).localeCompare(String(a.ts)))[0];
      ts = s0 ? String(s0.ts) : ts;
    }
    if (!ts) return Object.assign(base, { found: false, note: "Wayback Machine'de kayıt yok", error: list && list.error });
    const x = await WB.snapshot(t.website, ts, t.number);
    if (x && x.text) x.text = String(x.text).slice(0, 6000);
    return Object.assign(base, { timestamp: ts }, x);
  }
  const sorted = snaps.slice().sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  return Object.assign(base, { count: sorted.length, first: sorted[0] || null, last: sorted[sorted.length - 1] || null,
    years: [...new Set(sorted.map((x) => String(x.ts).slice(0, 4)))], snapshots: sorted.slice(-40), error: list && list.error });
}

async function searchFrcResources(args) {
  const KB = require("./_kb");
  if (args.category && args.id) {
    const it = await KB.get(args.category, args.id);
    if (!it || !KB.approved(it)) throw new ToolError("Kayıt bulunamadı: " + args.category + "/" + args.id);
    return Object.assign({}, it, { page: "https://bumpermedia.online/kaynaklar/" + it.category + "/" + it.id });
  }
  const q = { q: args.q, category: (args.categories || (args.category ? [args.category] : [])).join(","), season: args.season, vendor: args.vendor, tag: args.tag, team: args.team_number, sort: args.sort, limit: Math.min(100, args.limit || 30), offset: args.offset || 0 };
  const r = await KB.search(q);
  for (const it of r.items) it.page = "https://bumpermedia.online/kaynaklar/" + it.category + "/" + it.id;
  if (!args.q && !q.category) r.stats = await KB.stats();
  return Object.assign(r, { source: "Bumper Media FRC Kaynakları (araştırma uygulamasıyla açık kaynaklardan toplanır; her kaydın sources alanı var)" });
}

async function getEventTeams(args) {
  const key = String(args.event_key || "").toLowerCase().trim();
  if (!/^\d{4}[a-z0-9]{1,16}$/.test(key)) throw new ToolError("Geçersiz etkinlik anahtarı (ör. 2026tuis)");
  const [code, body] = await require("./world").route(["kb", "event", key], {}, {});
  if (code !== 200) throw new ToolError(body.error || "Etkinlik bulunamadı");
  return body;
}
async function getTeamCompetitionHistory(args) {
  const [code, body] = await require("./world").route(["team", String(args.team_number), "events"], {}, {});
  if (code !== 200) throw new ToolError(body.error || "Yarışma geçmişi alınamadı");
  return body;
}
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const YEAR = { type: "integer", minimum: 1992, maximum: 2100, description: "Season year. Defaults to the current FRC season." };
const TOOLS = [
  {
    name: "get_team_full_profile",
    title: "FRC team profile",
    description: "Returns a complete profile of one FIRST Robotics Competition (FRC) team in a single call: identity (nickname, school, city/country, rookie year), official website and social media accounts, avatar and season photos/videos, season events with rank, alliance and playoff result at each, match summary (wins, losses, win rate, recent matches), per-event OPR/DPR/CCWM, awards, Statbotics EPA and world rank, and the Bumper Media OSINT record when one exists (summary, achievements, sponsors, news, daily updates). Teams without a Bumper Media record still get full data from The Blue Alliance (source_status \"tba_only\"). Use for questions about a specific team's information, stats, photos, social links or performance.",
    inputSchema: {
      type: "object",
      properties: {
        team_number: { type: "integer", minimum: 1, maximum: 99999, description: "FRC team number, e.g. 254 or 6064" },
        year: YEAR,
      },
      required: ["team_number"],
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "FRC team profile" }, RO),
    run: getTeamFullProfile,
  },
  {
    name: "get_event_analytics",
    title: "FRC event analytics",
    description: "Returns analytics for one FRC event (regional, district or championship): rankings, match statistics (highest score, average winning margin, finals, recent matches), top OPR and CCWM, selected alliances and their results, strongest teams by Statbotics EPA, plus Bumper Media OSINT teams that attended and Bumper Media community posts that mention the event. Accepts a TBA event key (e.g. 2026tuis) or an event name or city (e.g. \"Bosphorus Regional\"); for a name, the best match is used and other candidates are listed.",
    inputSchema: {
      type: "object",
      properties: {
        event_key: { type: "string", minLength: 2, maxLength: 120, description: "TBA event key (e.g. 2026tuis) or event name/city (e.g. \"Bosphorus Regional\")" },
        year: { type: "integer", minimum: 1992, maximum: 2100, description: "Season to search when an event name is given. Defaults to the current season." },
      },
      required: ["event_key"],
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "FRC event analytics" }, RO),
    run: getEventAnalytics,
  },
  {
    name: "compare_teams_for_alliance",
    title: "Compare FRC teams for alliance selection",
    description: "Compares 2 to 4 FRC teams side by side for alliance selection and strategy: Statbotics EPA (total and auto/teleop/endgame breakdown) and world rank, best and average OPR for the season, best CCWM, ranks at each event, match record and win rate, average and highest score, awards, and the Bumper Media OSINT summary when available. Also ranks the teams on each metric. Teams without a Bumper Media record are compared using The Blue Alliance and Statbotics data.",
    inputSchema: {
      type: "object",
      properties: {
        team_numbers: { type: "array", items: { type: "integer", minimum: 1, maximum: 99999 }, minItems: 2, maxItems: 4, description: "2 to 4 team numbers to compare, e.g. [254, 1678, 6064]" },
        year: YEAR,
      },
      required: ["team_numbers"],
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "Compare teams for alliance selection" }, RO),
    run: compareTeams,
  },
  {
    name: "search_bumper_media_intel",
    title: "Search Bumper Media",
    description: "Searches Bumper Media's own data by keyword: community forum posts, Bumper OSINT team records (Turkish FRC teams), team news headlines, and daily OSINT updates (event notes, photos, links). Categories: news (forum posts and news), osint (team records and daily updates), scouting (team-private, not available through this connector; returns an explanation), or all. Use for questions about the Turkish FRC community, Bumper Media posts or OSINT records.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 1, maxLength: 200, description: "Keyword, team number or name, city, or topic" },
        category: { type: "string", enum: ["news", "osint", "scouting", "all"], default: "all", description: "Category to search" },
        limit: { type: "integer", minimum: 1, maximum: 15, default: 8, description: "Maximum results per section" },
      },
      required: ["query"],
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "Search Bumper Media" }, RO),
    run: searchIntel,
  },
  {
    name: "list_events",
    title: "List FRC events",
    description: "Lists FRC events for a season, sorted by date, with key, name, type, week, city, country, district and dates. Filter by country, week, name/city keyword, or upcoming only. Use to find event keys for other tools or to answer questions like which events take place in a country.",
    inputSchema: {
      type: "object",
      properties: {
        year: YEAR,
        country: { type: "string", maxLength: 60, description: "Country name filter, e.g. Türkiye, USA, Israel" },
        week: { type: "integer", minimum: 1, maximum: 8, description: "Competition week (1-based)" },
        query: { type: "string", maxLength: 80, description: "Keyword in event name, city or district" },
        upcoming_only: { type: "boolean", default: false, description: "Only events that have not ended yet" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 50, description: "Maximum events to return" },
      },
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "List FRC events" }, RO),
    run: listEvents,
  },
  {
    name: "get_team_history",
    title: "FRC team history",
    description: "Returns a team's all-time history: every season it competed, robot names by year, districts, total awards, award counts by type and awards by year, plus the Bumper Media OSINT summary when available.",
    inputSchema: {
      type: "object",
      properties: { team_number: { type: "integer", minimum: 1, maximum: 99999, description: "FRC team number, e.g. 254" } },
      required: ["team_number"],
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "FRC team history" }, RO),
    run: getTeamHistory,
  },
  {
    name: "get_team_matches",
    title: "FRC team match list",
    description: "Returns every match of one team for a season or a single event, in chronological order: match key, level, alliance color, partners, opponents, score, opponent score and result, plus a summary (record, win rate, average and highest score). Filter by level (qualification, playoff, or a specific playoff round).",
    inputSchema: {
      type: "object",
      properties: {
        team_number: { type: "integer", minimum: 1, maximum: 99999, description: "FRC team number" },
        year: YEAR,
        event_key: { type: "string", maxLength: 24, description: "Only matches at this event, e.g. 2025tuis2 (overrides year)" },
        level: { type: "string", enum: ["all", "qm", "playoff", "qf", "sf", "f"], default: "all", description: "qm = qualifications, playoff = all playoff matches" },
        limit: { type: "integer", minimum: 1, maximum: 150, default: 60, description: "Maximum matches to return (most recent)" },
      },
      required: ["team_number"],
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "Team match list" }, RO),
    run: getTeamMatches,
  },
  {
    name: "get_match_details",
    title: "FRC match details",
    description: "Returns one match in detail: teams on each alliance (including surrogates and disqualifications), final scores, the winner, the game-specific score breakdown per alliance (auto, teleop, endgame, fouls, ranking points and other scoring fields for that season), and match video links.",
    inputSchema: {
      type: "object",
      properties: { match_key: { type: "string", maxLength: 40, description: "TBA match key, e.g. 2025tuis2_qm18 or 2025tuis2_f1m2 (from get_team_matches or get_event_analytics)" } },
      required: ["match_key"],
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "Match details" }, RO),
    run: getMatchDetails,
  },
  {
    name: "get_event_awards",
    title: "FRC event awards",
    description: "Returns all awards given at one FRC event with the winning teams and, for individual awards (such as Dean's List or Woodie Flowers), the awardee names published by FIRST on The Blue Alliance.",
    inputSchema: {
      type: "object",
      properties: { event_key: { type: "string", maxLength: 24, description: "TBA event key, e.g. 2025tuis2 (use list_events to find keys)" } },
      required: ["event_key"],
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "Event awards" }, RO),
    run: getEventAwards,
  },
  {
    name: "get_district_rankings",
    title: "FRC district rankings",
    description: "Returns district point rankings for a season: rank, team, total district points, rookie bonus and points per event. Without a district it lists the season's districts and their keys. Can be filtered to one team.",
    inputSchema: {
      type: "object",
      properties: {
        district: { type: "string", maxLength: 60, description: "District key, abbreviation or name, e.g. fim, ne, 2025fim, Michigan. Omit to list districts." },
        year: YEAR,
        team_number: { type: "integer", minimum: 1, maximum: 99999, description: "Only this team's ranking" },
        limit: { type: "integer", minimum: 1, maximum: 200, default: 50, description: "Maximum rows" },
      },
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "District rankings" }, RO),
    run: getDistrictRankings,
  },
  {
    name: "search_world_teams",
    title: "Search world FRC teams (detailed filters)",
    description: "Searches the Bumper Media world archive of every FRC team (TBA + Bumper OSINT + uploaded archive, ~9500 teams) with detailed filters: free text, batch lookup by team numbers, one or several countries/states/cities, teams near a team or coordinate within a radius (with distance), rookie year range, team number range, fields a team has or is missing (website, instagram, email, sponsors, logo, photos...), data completeness level, sorting and paging. Choose returned fields or get a simple view; optionally add a completeness score per team. Results include hasMore/nextOffset for paging and optional facets. Use for lists like 'Turkish teams without a website', 'rookies since 2024 in Canada with Instagram', 'active teams within 50 km of team 6328', 'details of teams 254, 1678, 118'.",
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string", maxLength: 120, description: "Free text: team number, name, school, city, country" },
        country: { type: "string", maxLength: 300, description: "Exact country, or several separated by commas, e.g. Turkey or Turkey,Azerbaijan,Israel" },
        state: { type: "string", maxLength: 300, description: "Exact state/province, comma-separated for several" },
        city: { type: "string", maxLength: 300, description: "Exact city, comma-separated for several" },
        numbers: { type: "array", maxItems: 200, items: { type: "integer", minimum: 1, maximum: 99999 }, description: "Only these team numbers (batch lookup of many teams in one call)" },
        until: { type: "integer", minimum: 1989, maximum: 2100, description: "Rookie year <= this" },
        near_team: { type: "integer", minimum: 1, maximum: 99999, description: "Teams near this team's location (school or city); results get distanceKm" },
        near_lat: { type: "number", minimum: -90, maximum: 90, description: "Teams near this latitude (use with near_lon)" },
        near_lon: { type: "number", minimum: -180, maximum: 180, description: "Teams near this longitude (use with near_lat)" },
        radius_km: { type: "number", minimum: 1, maximum: 5000, default: 100, description: "Radius for near_team / near_lat+near_lon" },
        rookie: { type: "integer", minimum: 1989, maximum: 2100, description: "Only teams with this rookie year" },
        since: { type: "integer", minimum: 1989, maximum: 2100, description: "Rookie year >= this" },
        from: { type: "integer", minimum: 1, maximum: 99999, description: "Team number >= this" },
        to: { type: "integer", minimum: 1, maximum: 99999, description: "Team number <= this" },
        has: { type: "array", maxItems: 10, items: { type: "string", enum: ["website", "instagram", "youtube", "facebook", "x", "github", "tiktok", "linkedin", "email", "about", "sponsors", "awards", "social", "logo", "photos", "searched", "sitedown", "aipending", "edited", "nodata", "active", "passive"] }, description: "Only teams that HAVE all of these" },
        missing: { type: "array", maxItems: 10, items: { type: "string", enum: ["website", "instagram", "youtube", "facebook", "x", "github", "tiktok", "linkedin", "email", "about", "sponsors", "awards", "social", "logo", "photos", "searched", "sitedown", "aipending", "edited", "nodata", "active", "passive"] }, description: "Only teams MISSING all of these" },
        status: { type: "string", enum: ["aktif", "pasif"], description: "Active/passive rule for all teams: aktif = competed in the 2026 or 2027 season, pasif = last competed before 2026" },
        level: { type: "string", enum: ["complete", "partial", "weak"], description: "Data completeness level (7 fields: website, social, about, sponsors, logo, photos, contact)" },
        sort: { type: "string", enum: ["number", "name", "rookie", "country", "distance"], description: "Sort key (default number; distance by default when near_* is set)" },
        facets: { type: "array", maxItems: 4, items: { type: "string", enum: ["country", "state", "city", "status", "rookie_year", "source"] }, description: "Also return grouped counts of the whole result set (top 20 per facet)" },
        order: { type: "string", enum: ["asc", "desc"] },
        fields: { type: "array", maxItems: 30, items: { type: "string", maxLength: 40 }, description: "Only these fields, e.g. number,name,website,social,email,sponsors,about,logo,photos,rookieYear,city,country" },
        has_school_data: { type: "boolean", description: "Only teams whose school has indicators (USA graduation rate or Turkey LGS score)" },
        school_type: { type: "string", maxLength: 100, description: "School type, comma-separated: Devlet, Charter, Magnet, Meslek, Alternatif, Ozel / BILSEM" },
        min_lgs: { type: "number", minimum: 0, maximum: 500, description: "Turkey: minimum LGS base score (highest program)" },
        min_grad_rate: { type: "number", minimum: 0, maximum: 100, description: "USA: minimum school graduation rate (%)" },
        sort_by: { type: "string", enum: ["lgs_max", "grad_rate"], description: "Sort by a school indicator (highest first; order=asc for lowest). Indicators are only comparable within the same scope (USA: state, Turkey: country)" },
        include_school: { type: "boolean", description: "Add each team's school object with indicators" },
        with_coverage: { type: "boolean", description: "Add completeness score and missing fields per team" },
        limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
        offset: { type: "integer", minimum: 0, maximum: 100000, default: 0 },
      },
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "Search world teams" }, RO),
    run: searchWorldTeams,
  },
  {
    name: "get_world_team_detail",
    title: "World team detail (selectable parts)",
    description: "Returns one team's merged world record plus selected extra parts in a single call: coverage (completeness score and missing fields), site (text and links collected from the team website), wiki (AI-cleaned Turkish encyclopedia text saved by Bumper Media, if generated), wayback (Wayback Machine snapshot count, first/last snapshot, years), tba (live TBA social, seasons and awards), geo (team location with map and directions links).",
    inputSchema: {
      type: "object",
      properties: {
        team_number: { type: "integer", minimum: 1, maximum: 99999 },
        include: { type: "array", maxItems: 8, items: { type: "string", enum: ["coverage", "site", "wiki", "wayback", "tba", "geo", "school", "data"] }, description: "Parts to include (default coverage, wiki). geo: location (lat/lon, precision) with Google/Apple/OSM map and directions links. data: datasets linked to the team in Bumper Media Wiki Hub (by team number, or by city/state for area statistics such as crime rates; area data describes the location, not the team). school: the team's school with indicators (USA: graduation rate, free/reduced lunch; Turkey: LGS base score); indicators are only comparable within the same scope (USA: state, Turkey: country)" },
      },
      required: ["team_number"],
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "World team detail" }, RO),
    run: getWorldTeamDetail,
  },
  {
    name: "get_team_school",
    title: "Team school and school indicators",
    description: "Returns a team's school and school indicators with source and year: USA (NCES CCD + EDFacts via Urban Institute): school type (public, charter, magnet, vocational), enrollment, graduation rate with in-state percentile, free/reduced lunch share; Turkey: LGS base score (highest and lowest program) with country-wide percentile. match.status tells how the school was matched: auto, review (not yet verified), manual, none, multi (merged team), org (not a school), private (private school or BILSEM, no indicators), nodata (no data for this country yet, e.g. Canada). Indicators are only comparable within the same scope (USA: state, Turkey: country); never compare across countries or US states.",
    inputSchema: { type: "object", properties: { team: { type: "integer", minimum: 1, maximum: 99999, description: "Team number" } }, required: ["team"], additionalProperties: false },
    annotations: Object.assign({ title: "Team school" }, RO),
    run: async (a) => { const s = await require("./_school").getSchool(a.team); if (!s) throw new ToolError("Takım bulunamadı: " + a.team); return Object.assign({ number: a.team, scope_note: "Indicators are only comparable within the same scope (USA: state, Turkey: country)." }, s); },
  },
  {
    name: "get_world_stats",
    title: "World FRC team statistics",
    description: "Counts world FRC teams grouped by country, state, city, rookie_year, decade, source, completeness level or score, after the same filters as search_world_teams. Also returns how many filtered teams have each field (website, instagram, email, sponsors, logo...), completeness totals and rookie year range. Use for 'how many teams per country', 'how many Turkish teams have Instagram', 'teams founded per decade'.",
    inputSchema: {
      type: "object",
      properties: {
        group_by: { type: "string", enum: ["country", "state", "city", "rookie_year", "decade", "source", "status", "level", "score", "school_type", "school_match"], default: "country", description: "school_type groups by the team's school type (Devlet, Charter, Magnet, Meslek...), school_match by school match status" },
        top: { type: "integer", minimum: 1, maximum: 200, default: 30, description: "Number of groups to return" },
        q: { type: "string", maxLength: 120, description: "Free text: team number, name, school, city, country" },
        country: { type: "string", maxLength: 300, description: "Exact country, or several separated by commas, e.g. Turkey or Turkey,Azerbaijan,Israel" },
        state: { type: "string", maxLength: 300, description: "Exact state/province, comma-separated for several" },
        city: { type: "string", maxLength: 300, description: "Exact city, comma-separated for several" },
        numbers: { type: "array", maxItems: 200, items: { type: "integer", minimum: 1, maximum: 99999 }, description: "Only these team numbers (batch lookup of many teams in one call)" },
        until: { type: "integer", minimum: 1989, maximum: 2100, description: "Rookie year <= this" },
        near_team: { type: "integer", minimum: 1, maximum: 99999, description: "Teams near this team's location (school or city); results get distanceKm" },
        near_lat: { type: "number", minimum: -90, maximum: 90, description: "Teams near this latitude (use with near_lon)" },
        near_lon: { type: "number", minimum: -180, maximum: 180, description: "Teams near this longitude (use with near_lat)" },
        radius_km: { type: "number", minimum: 1, maximum: 5000, default: 100, description: "Radius for near_team / near_lat+near_lon" },
        rookie: { type: "integer", minimum: 1989, maximum: 2100, description: "Only teams with this rookie year" },
        since: { type: "integer", minimum: 1989, maximum: 2100, description: "Rookie year >= this" },
        from: { type: "integer", minimum: 1, maximum: 99999, description: "Team number >= this" },
        to: { type: "integer", minimum: 1, maximum: 99999, description: "Team number <= this" },
        has: { type: "array", maxItems: 10, items: { type: "string", enum: ["website", "instagram", "youtube", "facebook", "x", "github", "tiktok", "linkedin", "email", "about", "sponsors", "awards", "social", "logo", "photos", "searched", "sitedown", "aipending", "edited", "nodata", "active", "passive"] }, description: "Only teams that HAVE all of these" },
        missing: { type: "array", maxItems: 10, items: { type: "string", enum: ["website", "instagram", "youtube", "facebook", "x", "github", "tiktok", "linkedin", "email", "about", "sponsors", "awards", "social", "logo", "photos", "searched", "sitedown", "aipending", "edited", "nodata", "active", "passive"] }, description: "Only teams MISSING all of these" },
        status: { type: "string", enum: ["aktif", "pasif"], description: "Active/passive rule for all teams: aktif = competed in the 2026 or 2027 season, pasif = last competed before 2026" },
        level: { type: "string", enum: ["complete", "partial", "weak"], description: "Data completeness level (7 fields: website, social, about, sponsors, logo, photos, contact)" },
      },
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "World stats" }, RO),
    run: getWorldStats,
  },
  {
    name: "get_team_wayback",
    title: "Team website history (Wayback Machine)",
    description: "Looks at a team's website history in the Internet Archive Wayback Machine. mode list (default): snapshot count, first/last snapshot, years and the latest monthly snapshots. mode snapshot: text, links, sponsors and social accounts read from one archived copy (give timestamp as YYYYMMDDhhmmss, YYYYMMDD or just a year like 2019; without it the newest copy). mode live: read the site as it is now. Useful for teams whose site is down, inactive (pasif) teams, or what a team looked like in a past season.",
    inputSchema: {
      type: "object",
      properties: {
        team_number: { type: "integer", minimum: 1, maximum: 99999 },
        mode: { type: "string", enum: ["list", "snapshot", "live"], default: "list" },
        timestamp: { type: "string", maxLength: 14, pattern: "^[0-9]{4,14}$", description: "Archive date: YYYY, YYYYMM, YYYYMMDD or YYYYMMDDhhmmss" },
      },
      required: ["team_number"],
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "Team website history" }, RO),
    run: getTeamWayback,
  },
  {
    name: "search_frc_resources",
    title: "FRC resources wiki (rules, parts, events, grants...)",
    description: "Searches Bumper Media's FRC resources wiki: kural (game manuals, rules), veri (data sites/APIs), yarisma (official competitions), offseason (off-season events), kickoff (seasons, games, kickoff dates), parca (robot parts with photos, vendor, part number, seasons used), proje (open-source code/CAD projects), hibe (grants and funding), kurulus (organizations), kisi (people: founders, mentors, engineers), sirket (companies, vendors, sponsors), olay (news and events). Filter by text, category, season, vendor, tag or team number; give category+id for one full record with body text, photos and bibliography. Each result has a page link.",
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string", maxLength: 120, description: "Free text, e.g. swerve, NEO, Chief Delphi, robotics grant" },
        category: { type: "string", enum: ["kural", "veri", "yarisma", "offseason", "kickoff", "parca", "proje", "hibe", "kurulus", "kisi", "sirket", "olay", "wiki"] },
        categories: { type: "array", maxItems: 12, items: { type: "string", enum: ["kural", "veri", "yarisma", "offseason", "kickoff", "parca", "proje", "hibe", "kurulus", "kisi", "sirket", "olay"] } },
        id: { type: "string", maxLength: 80, description: "Record id (with category) to get one full record" },
        season: { type: "integer", minimum: 1992, maximum: 2100, description: "Season/year the item belongs to or was used in" },
        vendor: { type: "string", maxLength: 80, description: "Part vendor/manufacturer, e.g. REV, AndyMark, WCP, CTRE" },
        tag: { type: "string", maxLength: 40 },
        team_number: { type: "integer", minimum: 1, maximum: 99999, description: "Items linked to this team" },
        sort: { type: "string", enum: ["updated", "date", "title"] },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 30 },
        offset: { type: "integer", minimum: 0, maximum: 100000, default: 0 },
      },
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "FRC resources wiki" }, RO),
    run: searchFrcResources,
  },
  {
    name: "get_event_teams",
    title: "FRC event team list and media",
    description: "For one FRC event (TBA event key, e.g. 2026tuis or 2027isde2) returns the event record (name, dates, type, week, location, website, logo and cover photo when found) and every registered team with number, nickname, location, team logo URL and Bumper Media team page, like The Blue Alliance event Teams tab.",
    inputSchema: { type: "object", properties: { event_key: { type: "string", pattern: "^[0-9]{4}[a-zA-Z0-9]{1,16}$", description: "TBA event key, e.g. 2026tuis" } }, required: ["event_key"], additionalProperties: false },
    annotations: Object.assign({ title: "FRC event teams" }, RO),
    run: getEventTeams,
  },
  {
    name: "get_team_competition_history",
    title: "FRC team competition list",
    description: "Returns a team's competition list like The Blue Alliance team page: every event it attended (year, event key, name, start date, official or off-season, location) with the awards won at each, newest first, plus links to the Bumper Media event pages.",
    inputSchema: { type: "object", properties: { team_number: { type: "integer", minimum: 1, maximum: 99999, description: "FRC team number, e.g. 2023" } }, required: ["team_number"], additionalProperties: false },
    annotations: Object.assign({ title: "FRC team competition list" }, RO),
    run: getTeamCompetitionHistory,
  },
  {
    name: "get_team_photos",
    title: "FRC team photos",
    description: "Returns a team's photos: Bumper Media archive photos plus robot/team photos from The Blue Alliance (last 4 seasons), excluding photos hidden by the site admin. Each photo has url, source (bumper_archive or the_blue_alliance), year and view_url when known.",
    inputSchema: { type: "object", properties: { team_number: { type: "integer", minimum: 1, maximum: 99999 } }, required: ["team_number"], additionalProperties: false },
    annotations: Object.assign({ title: "FRC team photos" }, RO),
    run: (a) => X(() => require("./_extra").teamPhotos(a.team_number)),
  },
  {
    name: "get_frc_season",
    title: "FRC season / game page",
    description: "Returns the full Bumper Media page for one FRC season (1992 onward): game name and Turkish summary, facts (number of teams, regionals, district events, championship location, champions, Impact/Chairman's and Woodie Flowers winners), Wikipedia summary and field/scoring sections (2019+), official document links (game manuals, team updates, programs), photos, and the field/scoring archive with images when available.",
    inputSchema: { type: "object", properties: { year: { type: "integer", minimum: 1992, maximum: 2100 } }, required: ["year"], additionalProperties: false },
    annotations: Object.assign({ title: "FRC season page" }, RO),
    run: (a) => X(() => require("./_extra").season(a.year)),
  },
  {
    name: "get_frc_game_archive",
    title: "FRC historical game and field archive",
    description: "Historical FRC game/field archive (based on Team358.org images): per season the field size and match format, rules and scoring notes (Turkish) and field/rule images. Covers 1995, 1996, 1997, 2002-2005, 2009-2012, 2015-2018. Without year returns all seasons.",
    inputSchema: { type: "object", properties: { year: { type: "integer", minimum: 1992, maximum: 2100 } }, additionalProperties: false },
    annotations: Object.assign({ title: "FRC game archive" }, RO),
    run: (a) => X(() => require("./_extra").gameArchive(a.year)),
  },
  {
    name: "get_frc_news",
    title: "FRC news (Bumper Media)",
    description: "Lists Bumper Media FRC news (mostly Turkish FRC community: events, off-seasons, workshops, new teams, kickoffs), newest first. Filters: free text q, team number, city, type (one of the Turkish type labels returned in the 'types' field of the result, e.g. kickoff) and exclude (comma separated words; news containing any are skipped, e.g. 'vex,robot').",
    inputSchema: { type: "object", properties: { q: { type: "string", maxLength: 120 }, team_number: { type: "integer", minimum: 1, maximum: 99999 }, city: { type: "string", maxLength: 60 }, type: { type: "string", maxLength: 40 }, exclude: { type: "string", maxLength: 300 }, limit: { type: "integer", minimum: 1, maximum: 200, default: 30 }, offset: { type: "integer", minimum: 0, maximum: 100000, default: 0 } }, additionalProperties: false },
    annotations: Object.assign({ title: "FRC news" }, RO),
    run: (a) => X(() => require("./_extra").news({ q: a.q, team: a.team_number, city: a.city, type: a.type, exclude: a.exclude, limit: a.limit, offset: a.offset })),
  },
  {
    name: "get_frc_news_stats",
    title: "FRC news statistics",
    description: "Statistics over Bumper Media FRC news: totals and counts/percentages by type, city, team number and month, plus how many are bilingual (TR+EN). Same filters as get_frc_news (exclude, q, team_number, city, type). Use for 'which team/city/event type appears most in the news' questions.",
    inputSchema: { type: "object", properties: { q: { type: "string", maxLength: 120 }, team_number: { type: "integer", minimum: 1, maximum: 99999 }, city: { type: "string", maxLength: 60 }, type: { type: "string", maxLength: 40 }, exclude: { type: "string", maxLength: 300 } }, additionalProperties: false },
    annotations: Object.assign({ title: "FRC news stats" }, RO),
    run: (a) => X(() => require("./_extra").newsStats({ q: a.q, team: a.team_number, city: a.city, type: a.type, exclude: a.exclude })),
  },
  {
    name: "get_control_system_hardware",
    title: "FRC control system hardware",
    description: "FRC control system hardware overview (from WPILib docs, Turkish summaries): robot controller (Systemcore), power distribution (PDP, PDP 2.0, PDH, AMPD), VRM, VH-109 radio, main and branch breakers, battery, RSL, pneumatics (PCM, Pneumatic Hub), motor controllers (SPARK MAX/Flex, TalonFX/FXS/SRX, Victor SPX/SP, Venom, Thrifty Nova, Koors 40...), servo modules and camera. Each with summary, key facts, photo and documentation links.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: Object.assign({ title: "FRC control system hardware" }, RO),
    run: () => X(() => require("./_extra").hardware()),
  },
  {
    name: "get_active_passive_teams",
    title: "Active and passive (inactive) FRC teams",
    description: "Active vs passive FRC teams from the world archive. Active (aktif) = competed in the 2026 or 2027 season; passive (pasif) = last competed earlier. Returns totals and active percent for the filter (country, state, city, free text), a breakdown by country/state/city/rookie_year/decade with active and passive counts, optionally a paged list of active or passive teams (number, name, city, rookie year, active years), and optionally how many teams closed in each last season (closures). Use for questions like 'how many Turkish teams are still active', 'passive teams in Istanbul', 'which countries lost the most teams'.",
    inputSchema: { type: "object", properties: {
      country: { type: "string", maxLength: 200, description: "Country or comma separated countries, e.g. Turkey" },
      state: { type: "string", maxLength: 200 }, city: { type: "string", maxLength: 200 }, q: { type: "string", maxLength: 120 },
      group_by: { type: "string", enum: ["country", "state", "city", "rookie_year", "decade"] },
      list: { type: "string", enum: ["active", "passive", "all"], description: "Also return a paged list of these teams" },
      limit: { type: "integer", minimum: 1, maximum: 1000, default: 100 }, offset: { type: "integer", minimum: 0, maximum: 100000, default: 0 },
      closures: { type: "boolean", description: "Add counts of teams by their last season (slower)" },
    }, additionalProperties: false },
    annotations: Object.assign({ title: "Active/passive teams" }, RO),
    run: (a) => X(() => require("./_extra").activeStats({ country: a.country, state: a.state, city: a.city, q: a.q, group_by: a.group_by, list: a.list, limit: a.limit, offset: a.offset, closures: a.closures ? "1" : "" })),
  },
  {
    name: "ask_frc",
    title: "Ask anything about FRC (universal search)",
    description: "Universal fallback: searches ALL Bumper Media data at once for any FRC question or keyword (team numbers, team names, cities, countries, seasons/years, events, rules, parts, grants, news, community OSINT). Use when no specific tool fits or a specific tool returned nothing. Detects team numbers and years in the text and adds the team record and season page automatically.",
    inputSchema: { type: "object", properties: { q: { type: "string", maxLength: 500, description: "Free text question or keywords" }, limit: { type: "integer", minimum: 1, maximum: 50, default: 10 } }, additionalProperties: false },
    annotations: Object.assign({ title: "Ask FRC" }, RO),
    run: (a) => askFrc(a.q, a.limit),
  },
  {
    name: "tba_api",
    title: "The Blue Alliance API (any read path)",
    description: "Reads ANY The Blue Alliance API v3 GET path and returns the raw JSON, for data no other tool covers. Examples: /team/frc254/robots, /event/2025txhou/insights, /team/frc1678/events/2024/statuses, /district/2025fit/rankings, /match/2024cmptx_f1m1, /events/2026/simple, /team/frc254/media/2025. Keys look like frc254, 2025txhou. Falls back to the last cached copy if TBA is down.",
    inputSchema: { type: "object", properties: { path: { type: "string", maxLength: 200, description: "TBA v3 path starting with /" } }, required: ["path"], additionalProperties: false },
    annotations: Object.assign({ title: "TBA raw" }, RO),
    run: async (a) => { const p = apiPath(a.path, true); const v = await T.tba(p, 300000); return { path: p, data: v, found: v != null, source_state: v == null ? "not_found" : staleNote(v), attribution: attribution(true, false, false) }; },
  },
  {
    name: "statbotics_api",
    title: "Statbotics API (any read path)",
    description: "Reads ANY Statbotics API v3 GET path and returns the raw JSON (EPA data). Examples: /team/254, /team_year/254/2025, /team_events?team=254&year=2025, /event/2025txhou, /team_matches?team=254&year=2025, /teams?country=Turkey&limit=100, /year/2025. Falls back to the last cached copy if Statbotics is down.",
    inputSchema: { type: "object", properties: { path: { type: "string", maxLength: 300, description: "Statbotics v3 path starting with /, query string allowed" } }, required: ["path"], additionalProperties: false },
    annotations: Object.assign({ title: "Statbotics raw" }, RO),
    run: async (a) => { const p = apiPath(a.path, false); const v = await SB.sb(p, 600000); return { path: p, data: v, found: v != null, source_state: v == null ? "not_found" : staleNote(v), attribution: attribution(false, true, false) }; },
  },
  {
    name: "bumper_api",
    title: "Bumper Media open API (any path)",
    description: "Calls ANY Bumper Media open API path (/api/world/...) and returns its JSON. Paths: teams?q=&country=&city=&limit=, team/{n}, team/{n}/events, team/{n}/photos, team/{n}/wiki, team/{n}/wayback, team/{n}/detail?include=coverage,site,wiki,wayback,tba, stats?group_by=country, countries, status, export?view=simple, kb, kb/search?q=, kb/{category}/{id}, kb/season/{year}, kb/news, kb/news-stats, kb/hardware, kb/game-archive/{year}, kb/event/{event_key}. Query parameters can be in the path or in query.",
    inputSchema: { type: "object", properties: { path: { type: "string", maxLength: 300 }, query: { type: "object", description: "Extra query parameters as key/value strings" } }, required: ["path"], additionalProperties: false },
    annotations: Object.assign({ title: "Bumper Media API" }, RO),
    run: (a) => bumperApi(a.path, a.query),
  },
];

function apiPath(p, isTba) {
  let s = String(p || "").trim().replace(/^https?:\/\/[^/]+/i, "").replace(/^\/?api\/v3/i, "");
  if (!s.startsWith("/")) s = "/" + s;
  if (!/^\/[A-Za-z0-9_\-\/.?=&,%]*$/.test(s) || s.includes("..")) throw new ToolError("Geçersiz yol: " + p);
  if (isTba) s = s.replace(/\/team\/(\d{1,5})(?=\/|$)/i, "/team/frc$1").replace(/[A-Z]/g, (c) => c.toLowerCase());
  return s;
}

async function bumperApi(path, extra) {
  const RZ = require("./_resilient");
  let raw = String(path || "").trim().replace(/^https?:\/\/[^/]+/i, "").replace(/^\/?api\/(v1\/)?world\/?/i, "");
  const qi = raw.indexOf("?");
  const q = {};
  if (qi >= 0) { for (const [k, v] of new URLSearchParams(raw.slice(qi + 1))) q[k] = v; raw = raw.slice(0, qi); }
  for (const [k, v] of Object.entries(extra && typeof extra === "object" ? extra : {})) if (v != null) q[k] = Array.isArray(v) ? v.join(",") : String(v);
  const parts = RZ.normPath(raw).split("/").filter(Boolean);
  const [code, body] = await require("./world").route(parts, q, { maxLimit: 500, canGenerate: false });
  if (body && body.__csv != null) return { path: parts.join("/"), status: code, csv: String(body.__csv).slice(0, 200000) };
  if (code === 404) return Object.assign({ path: parts.join("/"), status: 404, note: "Bu yol bulunamadı; ilgili sonuçlar aşağıda." }, await askFrc(parts.join(" ") + " " + Object.values(q).join(" "), 8));
  return { path: parts.join("/"), status: code, data: body };
}

// Her seyi ara: KB, dunya arsivi, haberler, OSINT; metindeki takim numarasi ve yili otomatik ekler
async function askFrc(text, limit) {
  const q = String(text || "").trim().slice(0, 500);
  const lim = Math.min(50, Math.max(1, parseInt(limit, 10) || 10));
  const WR = require("./world");
  const X2 = require("./_extra");
  const KB = require("./_kb");
  if (!q) {
    const [st, kb] = await Promise.all([settle(WR.route(["status"], {}, {})), settle(KB.stats())]);
    return { query: "", note: "Boş sorgu: veri kapsamı özeti. Takım numarası, takım adı, şehir, ülke, yıl, etkinlik, kural, parça veya haber konusu yazın.", world_archive: st.ok ? st.v[1] : null, resources: val(kb), tools_hint: "get_team_full_profile, get_event_analytics, search_world_teams, search_frc_resources, get_frc_season, get_frc_news, tba_api, statbotics_api, bumper_api" };
  }
  const nums = [...new Set((q.match(/\b(?:frc)?(\d{1,5})\b/gi) || []).map((x) => Number(x.replace(/\D/g, ""))).filter((n) => n >= 1 && n <= 99999 && !(n >= 1992 && n <= 2100 && /\b(19|20)\d\d\b/.test(q) && String(n).length === 4 && /sezon|season|yıl|year|oyun|game|kickoff/i.test(q))))].slice(0, 3);
  const yrs = [...new Set((q.match(/\b(19[9]\d|20\d\d)\b/g) || []).map(Number))].slice(0, 2);
  const words = q.replace(/\b(?:frc)?\d{1,5}\b/gi, " ").replace(/\s+/g, " ").trim();
  const sq = words || q;
  const jobs = {
    resources: settle(KB.search({ q: sq, limit: lim })),
    teams: settle(WR.route(["teams"], { q: sq, limit: String(lim) }, { maxLimit: 50 }).then((r) => (r[0] === 200 ? r[1] : null))),
    news: settle(X2.news({ q: sq, limit: Math.min(lim, 20) })),
    community: settle(B.searchOsint(sq, Math.min(lim, 10))),
  };
  nums.forEach((n) => { jobs["team_" + n] = settle(WR.route(["team", String(n)], {}, { canGenerate: false }).then((r) => (r[0] === 200 ? r[1] : null))); });
  yrs.forEach((y) => { jobs["season_" + y] = settle(X2.season(y)); });
  const keys = Object.keys(jobs);
  const res = await Promise.all(keys.map((k) => Promise.race([jobs[k], new Promise((r) => setTimeout(() => r({ ok: false, e: "zaman aşımı" }), 9000))])));
  const out = { query: q, detected: { team_numbers: nums, years: yrs }, results: {}, sources: {} };
  keys.forEach((k, i) => { out.results[k] = val(res[i]); out.sources[k] = srcState(res[i]); });
  out.hint = "Daha ayrıntı için: get_team_full_profile (takım), get_event_analytics (etkinlik), tba_api / statbotics_api (ham veri).";
  return out;
}

// _extra / _kb hatalarini kullaniciya okunur hataya cevir
async function X(f) { try { return await f(); } catch (e) { if (e && e.code && e.code < 500) throw new ToolError(String(e.message || e)); throw e; } }

// Oturum acmis kullanicilara (/mcp/team) acik yazma araci: oneri gonderir, yonetici onaylar
// Wiki Hub: wiki sayfalarini ve kayitli komutlari okur (anahtarsiz). Kayitli her komut ayrica
// bumper_exec_<ad> adli dinamik bir arac olarak listelenir (api/mcp.js).
TOOLS.push(
  {
    name: "bumper_read_wiki",
    title: "Read a Bumper Media Wiki page",
    description: "Reads a Bumper Media Wiki Hub page (compiled from data sent to the Bumper API) with its Markdown text, facts and sections, plus the live results of the commands linked to it. slug is the page id (e.g. 'frc-okul-ozeti') or 'category/id' for any FRC resources page. Use bumper_query_data to list or run commands.",
    inputSchema: { type: "object", properties: { slug: { type: "string", maxLength: 120, description: "Page id, or category/id" }, limit: { type: "integer", minimum: 1, maximum: 100, default: 20, description: "Rows per linked live command" } }, required: ["slug"], additionalProperties: false },
    annotations: { title: "Read wiki", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: (a) => X(() => require("./_hub").fetchWiki(a.slug, { limit: a.limit })),
  },
  {
    name: "bumper_query_data",
    title: "List or run Bumper Media Wiki Hub commands",
    description: "Without command: lists every registered Bumper Media Wiki Hub command (name, kind, parameters, REST route, MCP tool name). With command: runs it with args (dataset commands accept column filters, q for free text, limit and offset). Each command is also available as its own tool named bumper_exec_<command>.",
    inputSchema: { type: "object", properties: { command: { type: "string", maxLength: 41 }, args: { type: "object", description: "Command arguments" } }, additionalProperties: false },
    annotations: { title: "Query hub data", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: (a) => X(() => (a.command ? require("./_hub").execCommand(a.command, a.args || {}) : require("./_hub").listCommands())),
  },
);

const USER_TOOLS = [
  {
    name: "suggest_frc_resource_edit",
    title: "Suggest an edit to the FRC resources wiki",
    description: "Sends an edit suggestion for a Bumper Media FRC resources page (like a wiki edit). It is NOT published directly: the site admin reviews and applies or rejects it. Give key as 'category/id' (from search_frc_resources) and only the fields to change in patch (title, summary, sections [{title,level,text}], facts [{k,v}], links/sources [{url,title}], photos [url], tags, year, date, city, country, url, vendor, partNumber, price). For a new page set is_new true with category and patch.title.",
    inputSchema: { type: "object", properties: { key: { type: "string", maxLength: 120 }, is_new: { type: "boolean" }, category: { type: "string", enum: ["kural", "veri", "yarisma", "offseason", "kickoff", "parca", "proje", "hibe", "kurulus", "kisi", "sirket", "olay", "wiki"] }, patch: { type: "object" }, note: { type: "string", maxLength: 500 }, name: { type: "string", maxLength: 80 } }, required: ["patch"], additionalProperties: false },
    annotations: { title: "Suggest wiki edit", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    run: (a, ctx) => X(() => require("./_kb").suggest({ key: a.key, isNew: !!a.is_new, category: a.category, patch: a.patch, note: a.note, name: a.name || "MCP" }, "mcp:" + (ctx && ctx.uid ? ctx.uid : "anon"))),
  },
];

module.exports = { TOOLS, USER_TOOLS, ToolError, askFrc };
