// Bumper Media MCP araclari: TBA v3 + Statbotics EPA + Bumper Media (OSINT, forum) verisini birlestirir.
// Her kaynak bagimsiz cagrilir; biri cokerse digerleri donmeye devam eder (sources alaninda durum yazar).
"use strict";

const T = require("./_tba");
const SB = require("./_statbotics");
const B = require("./_bumper");
const O = require("./_osint");

class ToolError extends Error {}

const settle = (p) => Promise.resolve().then(() => p).then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: e && e.message ? e.message : String(e) }));
const srcState = (r, empty) => (!r ? "skipped" : r.ok ? (r.v == null || (Array.isArray(r.v) && !r.v.length) ? (empty || "no_data") : "ok") : "error: " + r.e);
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
  const n = Number(String(x == null ? "" : x).replace(/^frc/i, "").trim());
  if (!Number.isInteger(n) || n < 1 || n > 99999) throw new ToolError("Geçersiz takım numarası: " + x);
  return n;
}
async function seasonOf(y) {
  if (y == null || y === "") return T.currentSeason();
  const n = Number(y);
  if (!Number.isInteger(n) || n < 1992 || n > 2100) throw new ToolError("Geçersiz yıl: " + y);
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

// ============ Tanimlar ============
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const TOOLS = [
  {
    name: "get_team_full_profile",
    title: "FRC takım profili (TBA + Statbotics + Bumper Media)",
    description: "Bir FIRST Robotics Competition (FRC) takımının tek seferde eksiksiz profilini getirir: kimlik (ad, okul, şehir/ülke, kuruluş yılı), resmi web sitesi ve sosyal medya hesapları, avatar/logo ve sezon fotoğrafları/videoları, sezon etkinlikleri ve her etkinlikteki sıralama/ittifak/eleme durumu, maç özeti (galibiyet-mağlubiyet, kazanma oranı, son maçlar), etkinlik bazında OPR/DPR/CCWM, ödüller, Statbotics EPA ve dünya sıralaması; varsa Bumper Media OSINT kaydı (özet, başarılar, sponsorlar, haberler, günlük girişler). Takım Bumper Media'da kayıtlı değilse source_status \"tba_only\" ile tüm TBA verilerini döndürür. Kullanıcı bir takım numarası hakkında bilgi, istatistik, fotoğraf, sosyal medya ya da performans sorduğunda kullan.",
    inputSchema: {
      type: "object",
      properties: {
        team_number: { type: "integer", minimum: 1, maximum: 99999, description: "FRC takım numarası, örn. 254 ya da 6064" },
        year: { type: "integer", minimum: 1992, maximum: 2100, description: "Sezon yılı. Verilmezse güncel FRC sezonu kullanılır." },
      },
      required: ["team_number"],
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "FRC takım profili" }, RO),
    run: getTeamFullProfile,
  },
  {
    name: "get_event_analytics",
    title: "FRC etkinlik analizi (sıralama, maçlar, OPR, EPA)",
    description: "Bir FRC etkinliğinin (regional/district/championship) analizini getirir: TBA sıralaması, maç sonuçları ve istatistikleri (en yüksek skor, ortalama fark, finaller, son maçlar), en yüksek OPR/CCWM değerleri, seçilen ittifaklar ve durumları, Statbotics EPA'ya göre en güçlü takımlar; ayrıca Bumper Media OSINT'te kayıtlı olup bu etkinliğe katılan takımlar ve etkinlikten bahseden Bumper Media forum gönderileri. Etkinlik kodu (örn. 2026tuis) ya da adı (örn. \"Bosphorus Regional\") verilebilir; ad verilirse en iyi eşleşme seçilir ve diğer adaylar da döner.",
    inputSchema: {
      type: "object",
      properties: {
        event_key: { type: "string", minLength: 2, maxLength: 120, description: "TBA etkinlik kodu (örn. 2026tuis) ya da etkinlik adı/şehri (örn. \"Haliç Regional\")" },
        year: { type: "integer", minimum: 1992, maximum: 2100, description: "Etkinlik adıyla aranırken hangi sezona bakılacağı. Verilmezse güncel sezon." },
      },
      required: ["event_key"],
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "FRC etkinlik analizi" }, RO),
    run: getEventAnalytics,
  },
  {
    name: "compare_teams_for_alliance",
    title: "İttifak için takım karşılaştırması",
    description: "2-4 FRC takımını ittifak seçimi ve strateji için yan yana karşılaştırır: Statbotics EPA (toplam ve oto/teleop/endgame dağılımı) ve dünya sırası, TBA'dan sezonun en iyi ve ortalama OPR'ı, en iyi CCWM, etkinliklerdeki sıralamaları, maç rekoru ve kazanma oranı, ortalama/en yüksek skor, ödüller; varsa Bumper Media OSINT özeti. Her ölçüte göre takımların sıralamasını da verir. Bumper Media'da kaydı olmayan takımlar TBA/Statbotics verisiyle karşılaştırılır.",
    inputSchema: {
      type: "object",
      properties: {
        team_numbers: { type: "array", items: { type: "integer", minimum: 1, maximum: 99999 }, minItems: 2, maxItems: 4, description: "Karşılaştırılacak 2-4 takım numarası, örn. [254, 1678, 6064]" },
        year: { type: "integer", minimum: 1992, maximum: 2100, description: "Sezon yılı. Verilmezse güncel sezon." },
      },
      required: ["team_numbers"],
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "İttifak karşılaştırması" }, RO),
    run: compareTeams,
  },
  {
    name: "search_bumper_media_intel",
    title: "Bumper Media'da ara (forum, OSINT, haberler)",
    description: "Bumper Media platformunun kendi verisinde anahtar kelimeyle arama yapar: topluluk forum gönderileri, Bumper OSINT takım kayıtları (Türkiye FRC takımları), takımlarla ilgili haber başlıkları ve OSINT günlük girişleri (etkinlik notları, fotoğraflar, bağlantılar). Kategori: news (forum + haberler), osint (takım kayıtları + günlük girişler), scouting (takımlara özel olduğu için herkese açık değildir, açıklama döner) ya da all. Türk FRC topluluğu, Bumper Media gönderileri veya OSINT kayıtları sorulduğunda kullan.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 1, maxLength: 200, description: "Anahtar kelime, takım numarası/adı, şehir ya da konu" },
        category: { type: "string", enum: ["news", "osint", "scouting", "all"], default: "all", description: "Arama kategorisi" },
        limit: { type: "integer", minimum: 1, maximum: 15, default: 8, description: "Her bölüm için en fazla sonuç" },
      },
      required: ["query"],
      additionalProperties: false,
    },
    annotations: Object.assign({ title: "Bumper Media araması" }, RO),
    run: searchIntel,
  },
];

module.exports = { TOOLS, ToolError };
