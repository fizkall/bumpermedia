// Statbotics API v3 istemcisi (anahtarsiz, herkese acik). EPA = Expected Points Added.
// Alan adlari Bumper OSINT'in kullandiklariyla ayni: epa.total_points.mean, epa.norm, epa.ranks.*, record.total.*
"use strict";

const BASE = "https://api.statbotics.io/v3";
const TIMEOUT = 6000;
const CACHE = new Map();

async function sb(path, ttl) {
  const c = CACHE.get(path);
  if (c && Date.now() < c.exp) return c.v;
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), TIMEOUT);
  let r;
  try {
    r = await fetch(BASE + path, { headers: { Accept: "application/json", "User-Agent": "BumperMedia-MCP/1.0" }, signal: ctl.signal });
  } catch (e) {
    throw new Error(e.name === "AbortError" ? "Statbotics zaman aşımı" : "Statbotics'e ulaşılamadı");
  } finally { clearTimeout(to); }
  if (r.status === 404) { CACHE.set(path, { v: null, exp: Date.now() + 600000 }); return null; }
  if (!r.ok) throw new Error("Statbotics HTTP " + r.status);
  const v = await r.json();
  if (CACHE.size > 2000) CACHE.clear();
  CACHE.set(path, { v, exp: Date.now() + (ttl || 600000) });
  return v;
}

const g = (o, p) => p.split(".").reduce((a, k) => (a == null ? a : a[k]), o);
const r1 = (x) => (typeof x === "number" && isFinite(x) ? Math.round(x * 10) / 10 : null);

function teamYearSummary(ty) {
  if (!ty || !ty.team) return null;
  const rec = g(ty, "record.total") || g(ty, "record") || {};
  return {
    epa: r1(g(ty, "epa.total_points.mean")),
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
    .map((t) => ({ team: t.team, epa: r1(g(t, "epa.total_points.mean")), rank: g(t, "record.qual.rank") ?? null }))
    .filter((t) => t.team && t.epa != null)
    .sort((a, b) => b.epa - a.epa);
}

module.exports = { teamYear, eventEpas };
