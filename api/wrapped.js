// FRC Wrapped verisi: bir takimin sezon istatistiklerini TBA (+ Statbotics) uzerinden hesaplar.
//   GET /api/wrapped?team=6429&year=2026          -> tam Wrapped verisi
//   GET /api/wrapped?team=6429&lite=1             -> sadece takim adi/sehir (giris formu icin)
// Kimlik: Authorization: Bearer <Firebase ID token> (sayfa giris istedigi icin). TBA anahtari sunucuda.
"use strict";

const { verifyIdToken, bearer } = require("./_auth");
const T = require("./_tba");
const SB = require("./_statbotics");

// Sezon mac sureleri (saniye): 2026 REBUILT 20 sn otonom + 2:20 teleop; 2016-2025 15 sn + 2:15
const MATCH_TIMING = { 2026: { total: 160, auto: 20 } };
const timing = (y) => MATCH_TIMING[y] || { total: 150, auto: 15 };

function send(res, code, body) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

const hits = new Map();
function limited(k, max) {
  const now = Date.now();
  if (hits.size > 5000) for (const [x, v] of hits) if (now - v.t > 60000) hits.delete(x);
  const h = hits.get(k);
  if (!h || now - h.t > 60000) { hits.set(k, { t: now, c: 1 }); return false; }
  return ++h.c > max;
}

const settle = (p) => Promise.resolve().then(() => p).then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: e && e.message }));
const median = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r1 = (x) => (typeof x === "number" && isFinite(x) ? Math.round(x * 10) / 10 : null);

async function build(n, year) {
  const key = "frc" + n;
  const [tTeam, tEvents, tStatus, tMatches, tAwards, sY] = await Promise.all([
    settle(T.tba("/team/" + key, 3600000)),
    settle(T.tba("/team/" + key + "/events/" + year + "/simple", 1800000)),
    settle(T.tba("/team/" + key + "/events/" + year + "/statuses", 600000)),
    settle(T.tba("/team/" + key + "/matches/" + year, 600000)),
    settle(T.tba("/team/" + key + "/awards/" + year, 1800000)),
    settle(SB.teamYear(n, year)),
  ]);
  if (!tTeam.ok) throw Object.assign(new Error("The Blue Alliance'a ulaşılamadı, biraz sonra tekrar dene."), { status: 503 });
  const team = T.team(tTeam.v);
  if (!team) throw Object.assign(new Error("Takım " + n + " bulunamadı."), { status: 404 });

  const events = (tEvents.ok && tEvents.v) || [];
  const statuses = (tStatus.ok && tStatus.v) || {};
  const matches = ((tMatches.ok && tMatches.v) || []).filter((m) => m.alliances && m.alliances.red && m.alliances.red.score >= 0 && m.alliances.blue.score >= 0);

  // ---- Mac istatistikleri ----
  let w = 0, l = 0, t = 0, pts = 0, autoPts = 0, autoKnown = 0, high = null;
  const opp = new Map(), part = new Map();
  const bump = (map, k, res, mine, theirs) => {
    const e = map.get(k) || { team: T.num(k), count: 0, wins: 0, losses: 0, ties: 0, pts: 0, margin: 0, best: null };
    e.count++; e[res]++; e.pts += mine; e.margin += mine - theirs; if (e.best == null || mine > e.best) e.best = mine; map.set(k, e);
  };
  for (const m of matches) {
    const side = (m.alliances.red.team_keys || []).includes(key) ? "red" : "blue";
    const other = side === "red" ? "blue" : "red";
    const my = m.alliances[side], op = m.alliances[other];
    const res = m.winning_alliance === side ? "wins" : m.winning_alliance ? "losses" : "ties";
    if (res === "wins") w++; else if (res === "losses") l++; else t++;
    pts += my.score;
    if (!high || my.score > high.score) high = { score: my.score, match: m.key, event: m.event_key };
    const bd = m.score_breakdown && m.score_breakdown[side];
    if (bd && typeof (bd.autoPoints ?? bd.totalAutoPoints) === "number") { autoPts += bd.autoPoints ?? bd.totalAutoPoints; autoKnown++; }
    for (const k of op.team_keys || []) bump(opp, k, res, my.score, op.score);
    for (const k of my.team_keys || []) if (k !== key) bump(part, k, res, my.score, op.score);
  }
  const played = matches.length;
  const rate = (e) => (e.count ? Math.round((e.wins / e.count) * 1000) / 10 : null);
  // Ezeli rakip: en cok karsilasilan; esitlikte seni en cok yenen, sonra skor farki en kotu olan
  const nemesis = [...opp.values()].sort((a, b) => b.count - a.count || b.losses - a.losses || a.margin / a.count - b.margin / b.count)[0] || null;
  // Kader ortagi: en cok ayni ittifakta olunan; esitlikte daha fazla toplam puan
  const sidekick = [...part.values()].sort((a, b) => b.count - a.count || b.pts - a.pts)[0] || null;
  // Ruya partner: kader ortagindan farkli, birlikte ortalama ittifak puani en yuksek olan (mumkunse 2+ mac)
  const others = [...part.values()].filter((e) => !sidekick || e.team !== sidekick.team);
  const pool = others.filter((e) => e.count >= 2).length ? others.filter((e) => e.count >= 2) : others;
  const dream = pool.sort((a, b) => b.pts / b.count - a.pts / a.count || b.count - a.count)[0] || sidekick;
  const fin = (e) => e && Object.assign(e, { win_rate: rate(e), avg_points: r1(e.pts / e.count), avg_margin: r1(e.margin / e.count), best_points: e.best });

  // Benzer takim (Statbotics) OPR'larla paralel
  const simP = settle(SB.similarTeams(n, year));
  // ---- OPR ve oyun tarzi (tahmini) ----
  const oprRows = [];
  await Promise.all(events.slice(0, 8).map(async (e) => {
    try {
      const o = await T.tba("/event/" + e.key + "/oprs", 1800000);
      if (!o || !o.oprs || o.oprs[key] == null) return;
      const vals = Object.values(o.oprs), dprs = Object.values(o.dprs || {});
      oprRows.push({ opr: o.oprs[key], dpr: (o.dprs || {})[key], oprMed: median(vals), dprMed: median(dprs) });
    } catch (e) {}
  }));
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const oprAvg = avg(oprRows.map((r) => r.opr)), oprMed = avg(oprRows.map((r) => r.oprMed));
  const dprAvg = avg(oprRows.filter((r) => typeof r.dpr === "number").map((r) => r.dpr)), dprMed = avg(oprRows.filter((r) => typeof r.dprMed === "number").map((r) => r.dprMed));
  const autoShare = autoKnown && pts ? autoPts / pts : null;
  let style = "takim_oyuncusu";
  if (autoShare != null && autoShare >= 0.3) style = "otonom";
  else if (oprAvg != null && oprMed != null && oprAvg >= oprMed * 1.25) style = "skorer";
  else if (dprAvg != null && dprMed != null && dprAvg <= dprMed * 0.85) style = "savunma";
  else if (oprAvg != null && oprMed != null && oprAvg >= oprMed) style = "skorer";

  // Rakip/ortak takimlarin adlari (onbellekli, en fazla 3 istek)
  await Promise.all([nemesis, sidekick, dream].filter((x) => x && typeof x.team === "number").map(async (x) => {
    try { const tt = await T.tba("/team/frc" + x.team, 3600000); if (tt) { x.nickname = tt.nickname || null; x.city = tt.city || null; x.country = tt.country || null; } } catch (e) {}
  }));

  const tm = timing(year);
  const sy = sY.ok ? sY.v : null;
  const evs = events.slice().sort((a, b) => String(a.start_date).localeCompare(String(b.start_date))).map((e) => {
    const st = statuses[e.key];
    const q = st && st.qual && st.qual.ranking;
    return { key: e.key, name: e.name, rank: q ? q.rank : null, of: st && st.qual ? st.qual.num_teams : null, playoff: st && st.playoff ? st.playoff.status : null };
  });

  return {
    team: { number: n, nickname: team.nickname, city: team.city, state_prov: team.state_prov, country: team.country, rookie_year: team.rookie_year,
      avatar: "https://www.thebluealliance.com/avatar/" + year + "/frc" + n + ".png", tba_url: team.tba_url },
    season: year,
    events: evs,
    awards: ((tAwards.ok && tAwards.v) || []).map((a) => a.name),
    matches: {
      played, wins: w, losses: l, ties: t, win_rate: played ? Math.round((w / played) * 1000) / 10 : null,
      total_points: pts, avg_points: played ? r1(pts / played) : null, high,
      auto_points: autoKnown ? autoPts : null,
      timing: tm,
      minutes_on_field: r1((played * tm.total) / 60), minutes_auto: r1((played * tm.auto) / 60),
    },
    nemesis: fin(nemesis),
    sidekick: fin(sidekick),
    dream_partner: dream && fin(Object.assign({}, dream)),
    style: { key: style, auto_share: autoShare != null ? Math.round(autoShare * 1000) / 10 : null, opr_avg: r1(oprAvg), event_opr_median: r1(oprMed), estimated: true },
    similar: await simP.then((r) => (r.ok ? r.v : null)),
    epa: sy ? { epa: sy.epa, world_rank: sy.world_rank, world_team_count: sy.world_team_count, world_percentile: sy.world_percentile, country_rank: sy.country_rank } : null,
    sources: { tba: "ok", statbotics: sY.ok ? (sy ? "ok" : "no_data") : "error" },
    attribution: "Powered by The Blue Alliance · EPA: Statbotics",
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return send(res, 405, { error: "Sadece GET" });
  let user;
  try { user = await verifyIdToken(bearer(req)); } catch (e) { return send(res, 401, { error: "Giriş yapman gerekiyor." }); }
  if (limited(user.sub, 20)) return send(res, 429, { error: "Çok fazla istek, bir dakika sonra tekrar dene." });
  const q = req.query || {};
  const n = Number(String(q.team || "").replace(/\D/g, ""));
  if (!Number.isInteger(n) || n < 1 || n > 99999) return send(res, 400, { error: "Geçerli bir takım numarası gir." });
  try {
    if (q.lite) {
      const t = T.team(await T.tba("/team/frc" + n, 3600000));
      if (!t) return send(res, 404, { error: "Takım " + n + " bulunamadı." });
      return send(res, 200, { team: { number: n, nickname: t.nickname, city: t.city, state_prov: t.state_prov, country: t.country, rookie_year: t.rookie_year } });
    }
    const year = Number(q.year) || 2026;
    if (year < 1992 || year > 2100) return send(res, 400, { error: "Geçersiz sezon." });
    return send(res, 200, await build(n, year));
  } catch (e) {
    return send(res, e.status || 500, { error: e.status ? e.message : "Veri hazırlanamadı, tekrar dene." });
  }
};
