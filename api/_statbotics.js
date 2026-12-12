// Statbotics API v3 istemcisi (anahtarsiz, herkese acik). EPA = Expected Points Added.
// Alan adlari Bumper OSINT'in kullandiklariyla ayni: epa.total_points.mean, epa.norm, epa.ranks.*, record.total.*
"use strict";

const BASE = "https://api.statbotics.io/v3";
const TIMEOUT = 6000;
const CACHE = new Map();

const RZ = require("./_resilient");
async function sbOnce(path, ttl) {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), TIMEOUT);
  let r;
  try {
    r = await fetch(BASE + path, { headers: { Accept: "application/json", "User-Agent": "BumperMedia-MCP/1.0" }, signal: ctl.signal });
  } catch (e) {
    throw Object.assign(new Error(e.name === "AbortError" ? "Statbotics zaman aşımı" : "Statbotics'e ulaşılamadı"), { transient: e.name !== "AbortError" });
  } finally { clearTimeout(to); }
  if (r.status === 404) { CACHE.set(path, { v: null, exp: Date.now() + 600000 }); return null; }
  if (!r.ok) throw Object.assign(new Error("Statbotics HTTP " + r.status), { transient: r.status === 429 || r.status >= 500 });
  const v = await r.json();
  if (CACHE.size > 2000) CACHE.clear();
  CACHE.set(path, { v, exp: Date.now() + (ttl || 600000) });
  RZ.save("sb", path, v);
  return v;
}

// Hata olursa bir kez yeniden dene, sonra son kopyayi (bellek ya da R2) dondur.
async function sb(path, ttl) {
  const c = CACHE.get(path);
  if (c && Date.now() < c.exp) return c.v;
  let err;
  try { return await sbOnce(path, ttl); } catch (e) { err = e; }
  if (err.transient) { await RZ.sleep(500); try { return await sbOnce(path, ttl); } catch (e) { err = e; } }
  if (c && c.v != null) return RZ.markStale(c.v, c.exp - (ttl || 600000));
  const disk = await RZ.load("sb", path);
  if (disk) { CACHE.set(path, { v: disk, exp: Date.now() + 120000 }); return disk; }
  throw err;
}

const g = (o, p) => p.split(".").reduce((a, k) => (a == null ? a : a[k]), o);
const r1 = (x) => (typeof x === "number" && isFinite(x) ? Math.round(x * 10) / 10 : null);

// Toplam EPA: eski sema epa.total_points.mean, yenisi epa.breakdown.total_points
function epaTotal(ty) {
  const m = g(ty, "epa.total_points.mean");
  if (typeof m === "number") return m;
  if (typeof g(ty, "epa.total_points") === "number") return g(ty, "epa.total_points");
  const b = g(ty, "epa.breakdown.total_points");
  return typeof b === "number" ? b : null;
}

function teamYearSummary(ty) {
  if (!ty || !ty.team) return null;
  const rec = g(ty, "record.total") || g(ty, "record") || {};
  return {
    epa: r1(epaTotal(ty)),
    epa_norm: r1(g(ty, "epa.norm")),
    epa_breakdown: (() => {
      const b = g(ty, "epa.breakdown");
      if (!b || typeof b !== "object") return null;
      const keep = {};
      for (const k of ["auto_points", "teleop_points", "endgame_points", "total_points"]) if (typeof b[k] === "number") keep[k] = r1(b[k]);
      return Object.keys(keep).length ? keep : null;
    })(),
    world_rank: g(ty, "epa.ranks.total.rank") ?? null,
    world_team_count: g(ty, "epa.ranks.total.team_count") ?? null,
    world_percentile: r1(g(ty, "epa.ranks.total.percentile") != null ? g(ty, "epa.ranks.total.percentile") * 100 : null),
    country_rank: g(ty, "epa.ranks.country.rank") ?? null,
    record: rec.wins != null ? rec.wins + "-" + rec.losses + "-" + rec.ties : null,
    win_rate: typeof rec.winrate === "number" ? Math.round(rec.winrate * 1000) / 1000 : null,
    url: "https://www.statbotics.io/team/" + ty.team,
  };
}

async function teamYear(team, year) {
  return teamYearSummary(await sb("/team_year/" + Number(team) + "/" + Number(year)));
}

// Bir etkinlikteki takimlarin EPA'lari (en yuksekten)
async function eventEpas(eventKey) {
  const list = await sb("/team_events?event=" + encodeURIComponent(eventKey) + "&limit=200");
  if (!Array.isArray(list)) return [];
  return list
    .map((t) => ({ team: t.team, epa: r1(epaTotal(t)), rank: g(t, "record.qual.rank") ?? null }))
    .filter((t) => t.team && t.epa != null)
    .sort((a, b) => b.epa - a.epa);
}

// ---- Benzer takim: EPA dagilimi (otonom, teleop, oyun sonu) en yakin olan takimlar ----
function parts(ty) {
  const b = g(ty, "epa.breakdown") || {};
  const a = b.auto_points, t = b.teleop_points, e = b.endgame_points;
  if (![a, t, e].every((x) => typeof x === "number")) return null;
  const tot = epaTotal(ty);
  return { auto: a, teleop: t, endgame: e, total: typeof tot === "number" ? tot : a + t + e };
}
const normC = (c) => String(c || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/turkiye/, "turkey").trim();
function nearest(me, list, exclude) {
  let best = null;
  for (const x of list || []) {
    if (!x || !x.team || Number(x.team) === Number(exclude)) continue;
    const p = parts(x); if (!p) continue;
    const d = Math.sqrt((p.auto - me.auto) ** 2 + (p.teleop - me.teleop) ** 2 + (p.endgame - me.endgame) ** 2);
    if (!best || d < best.d) best = { d, x, p };
  }
  if (!best) return null;
  const sim = Math.max(0, 1 - best.d / Math.max(10, me.total));
  return {
    team: Number(best.x.team), nickname: best.x.name || null, country: best.x.country || null, state: best.x.state || null,
    epa: r1(best.p.total), breakdown: { auto: r1(best.p.auto), teleop: r1(best.p.teleop), endgame: r1(best.p.endgame) },
    similarity: Math.round(sim * 1000) / 10,
  };
}
async function similarTeams(team, year) {
  const me = await sb("/team_year/" + Number(team) + "/" + Number(year));
  const mine = parts(me);
  if (!mine) return null;
  const rank = Number(g(me, "epa.ranks.total.rank")) || 1;
  const q = (o) => "/team_years?" + new URLSearchParams(Object.assign({ year: String(year), metric: "epa", ascending: "false" }, o));
  const win = await sb(q({ limit: "240", offset: String(Math.max(0, rank - 121)) }), 21600000).catch(() => []);
  const world = nearest(mine, win, team);
  const cn = normC(me.country);
  let country = cn ? nearest(mine, (win || []).filter((x) => normC(x.country) === cn), team) : null;
  if (!country && me.country) {
    const cl = await sb(q({ country: me.country, limit: "1000" }), 21600000).catch(() => []);
    country = nearest(mine, (cl || []).filter((x) => normC(x.country) === cn), team);
  }
  return {
    mine: { auto: r1(mine.auto), teleop: r1(mine.teleop), endgame: r1(mine.endgame), epa: r1(mine.total) },
    world, country, country_name: me.country || null,
  };
}

module.exports = { staleAt: RZ.staleAt, teamYear, eventEpas, similarTeams, sb };
