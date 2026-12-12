// The Blue Alliance API v3 istemcisi (sunucu tarafi). Anahtar: Vercel ortam degiskeni TBA_AUTH_KEY.
// Yanitlar sadelestirilir: base64 gorseller, gereksiz alt nesneler atilir; sadece dogrudan URL ve temel meta veri kalir.
"use strict";

const BASE = "https://www.thebluealliance.com/api/v3";
const TIMEOUT = 7000;

class SourceError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

// Sunucu ornegi basina onbellek. Suresi dolan kayit silinmez: TBA'nin istedigi gibi ETag ile
// If-None-Match gonderilir; veri degismediyse TBA 304 doner ve eldeki veri yeniden kullanilir.
const CACHE = new Map();
function cacheGet(k) { const c = CACHE.get(k); if (c && Date.now() < c.exp) return c; return null; }
function cacheSet(k, v, ttl, etag) {
  if (CACHE.size > 3000) { const old = [...CACHE.keys()].slice(0, 1000); old.forEach((x) => CACHE.delete(x)); }
  CACHE.set(k, { v, exp: Date.now() + ttl, etag: etag || null });
}

const RZ = require("./_resilient");
const TRANSIENT = /^(unreachable|rate_limited|http_5\d\d)$/;

async function tbaOnce(path, ttl, key) {
  const stale = CACHE.get(path);
  const headers = { "X-TBA-Auth-Key": key, Accept: "application/json", "User-Agent": "BumperMedia-MCP/1.0 (+https://bumpermedia.online)" };
  if (stale && stale.etag) headers["If-None-Match"] = stale.etag;
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), TIMEOUT);
  let r;
  try {
    r = await fetch(BASE + path, { headers, signal: ctl.signal });
  } catch (e) {
    throw new SourceError(e.name === "AbortError" ? "TBA zaman aşımı" : "TBA'ya ulaşılamadı", e.name === "AbortError" ? "timeout" : "unreachable");
  } finally { clearTimeout(to); }
  if (r.status === 304 && stale) { cacheSet(path, stale.v, ttl || 300000, stale.etag); return stale.v; }
  if (r.status === 404) { cacheSet(path, null, 300000); return null; }
  if (r.status === 401) throw new SourceError("TBA anahtarı geçersiz", "unauthorized");
  if (r.status === 429) throw new SourceError("TBA istek sınırı aşıldı", "rate_limited");
  if (!r.ok) throw new SourceError("TBA HTTP " + r.status, "http_" + r.status);
  const v = await r.json();
  cacheSet(path, v, ttl || 300000, r.headers.get("etag"));
  RZ.save("tba", path, v);
  return v;
}

// Kaynak coktugunde: bir kez yeniden dene, sonra bellekteki ya da R2'deki son kopyayi dondur.
async function tba(path, ttl) {
  const hit = cacheGet(path);
  if (hit) return hit.v;
  const key = process.env.TBA_AUTH_KEY;
  let err;
  if (key) {
    try { return await tbaOnce(path, ttl, key); } catch (e) { err = e; }
    if (TRANSIENT.test(err.code || "")) {
      await RZ.sleep(err.code === "rate_limited" ? 1200 : 400);
      try { return await tbaOnce(path, ttl, key); } catch (e) { err = e; }
    }
  } else err = new SourceError("TBA_AUTH_KEY ortam değişkeni tanımlı değil", "not_configured");
  const mem = CACHE.get(path);
  if (mem && mem.v != null) return RZ.markStale(mem.v, mem.exp - (ttl || 300000));
  const disk = await RZ.load("tba", path);
  if (disk) { cacheSet(path, disk, 120000); return disk; }
  throw err;
}

async function currentSeason() {
  try {
    const s = await tba("/status", 6 * 3600000);
    if (s && Number(s.current_season)) return Number(s.current_season);
  } catch (e) {}
  return new Date().getUTCFullYear();
}

// ---------- Sadelestirme ----------
const stripHtml = (s) => String(s || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
// "frc254" -> 254; yedek/ikinci robot kodlari ("frc9971B") -> "9971B"
const num = (t) => { const m = /^frc(\d+)([A-Z]?)$/.exec(String(t || "")); return m ? (m[2] ? m[1] + m[2] : Number(m[1])) : null; };
const EVENT_TYPES = { 0: "Regional", 1: "District", 2: "District Championship", 3: "Championship Division", 4: "Championship Finals", 5: "District Championship Division", 6: "Festival of Champions", 7: "Remote", 99: "Offseason", 100: "Preseason" };

const SOCIAL = {
  "facebook-profile": (k) => "https://www.facebook.com/" + k,
  "twitter-profile": (k) => "https://x.com/" + k,
  "youtube-channel": (k) => "https://www.youtube.com/" + (/^UC[\w-]{20,}$/.test(k) ? "channel/" + k : k.startsWith("@") ? k : "@" + k),
  "github-profile": (k) => "https://github.com/" + k,
  "instagram-profile": (k) => "https://www.instagram.com/" + k,
  "periscope-profile": null,
};
const SOCIAL_NAME = { "facebook-profile": "facebook", "twitter-profile": "x", "youtube-channel": "youtube", "github-profile": "github", "instagram-profile": "instagram" };

function social(list) {
  const out = {};
  for (const s of list || []) {
    const f = SOCIAL[s.type];
    if (!f || !s.foreign_key) continue;
    out[SOCIAL_NAME[s.type]] = f(String(s.foreign_key).trim());
  }
  return out;
}

function media(list, teamNumber, year) {
  const res = { avatar: null, photos: [], videos: [], cad: [], links: [] };
  for (const m of list || []) {
    const fk = String(m.foreign_key || "");
    const d = m.details || {};
    switch (m.type) {
      case "avatar":
        res.avatar = "https://www.thebluealliance.com/avatar/" + year + "/frc" + teamNumber + ".png";
        break;
      case "imgur": case "cdphotothread": case "instagram-image": case "external-link": {
        const url = m.direct_url || (m.type === "imgur" ? "https://i.imgur.com/" + fk + ".png" : "") || d.image_partial || "";
        const view = m.view_url || (m.type === "instagram-image" ? "https://www.instagram.com/p/" + fk + "/" : "");
        if (/^https:\/\//.test(url) || /^https:\/\//.test(view)) res.photos.push({ type: m.type, url: /^https:\/\//.test(url) ? url : null, view_url: /^https:\/\//.test(view) ? view : null, preferred: !!m.preferred });
        break;
      }
      case "youtube":
        if (fk) res.videos.push({ type: "youtube", url: "https://www.youtube.com/watch?v=" + encodeURIComponent(fk) });
        break;
      case "onshape": case "grabcad":
        if (m.view_url || fk) res.cad.push({ type: m.type, url: m.view_url || (m.type === "grabcad" ? "https://grabcad.com/library/" + fk : null) });
        break;
      default:
        if (/^https:\/\//.test(m.view_url || "")) res.links.push({ type: m.type, url: m.view_url });
    }
  }
  res.photos.sort((a, b) => b.preferred - a.preferred);
  res.photos = res.photos.slice(0, 12);
  res.videos = res.videos.slice(0, 6);
  return res;
}

function team(t) {
  if (!t) return null;
  return {
    number: t.team_number, key: t.key, nickname: t.nickname, full_name: stripHtml(t.name).slice(0, 300) || null,
    school: t.school_name || null, city: t.city || null, state_prov: t.state_prov || null, country: t.country || null,
    rookie_year: t.rookie_year || null, website: /^https?:\/\//.test(t.website || "") ? t.website : null,
    tba_url: "https://www.thebluealliance.com/team/" + t.team_number,
  };
}

function eventBasic(e) {
  if (!e) return null;
  return { key: e.key, name: e.name, short_name: e.short_name || null, type: e.event_type_string || EVENT_TYPES[e.event_type] || null, week: e.week != null ? e.week + 1 : null, city: e.city, country: e.country, start_date: e.start_date, end_date: e.end_date, website: e.website || null, tba_url: "https://www.thebluealliance.com/event/" + e.key };
}

function teamStatus(st) {
  if (!st) return null;
  const q = st.qual && st.qual.ranking;
  return {
    rank: q ? q.rank : null,
    num_teams: st.qual ? st.qual.num_teams : null,
    qual_record: q && q.record ? q.record.wins + "-" + q.record.losses + "-" + q.record.ties : null,
    alliance: st.alliance ? { number: st.alliance.number, pick: st.alliance.pick, name: st.alliance.name || null } : null,
    playoff: st.playoff ? { level: st.playoff.level, status: st.playoff.status, record: st.playoff.record ? st.playoff.record.wins + "-" + st.playoff.record.losses + "-" + st.playoff.record.ties : null } : null,
    summary: stripHtml(st.overall_status_str) || null,
  };
}

const LEVEL = { qm: "Eleme", ef: "Son 16", qf: "Çeyrek final", sf: "Yarı final", f: "Final" };
function matchSummary(matches, teamKey) {
  let w = 0, l = 0, t = 0, n = 0, sum = 0, high = null;
  const played = [];
  for (const m of matches || []) {
    const red = m.alliances && m.alliances.red, blue = m.alliances && m.alliances.blue;
    if (!red || !blue || red.score == null || red.score < 0 || blue.score < 0) continue;
    const side = (red.team_keys || []).includes(teamKey) ? "red" : (blue.team_keys || []).includes(teamKey) ? "blue" : null;
    if (!side) continue;
    const my = side === "red" ? red : blue, op = side === "red" ? blue : red;
    n++; sum += my.score; if (high == null || my.score > high.score) high = { score: my.score, match: m.key };
    const res = m.winning_alliance === side ? "W" : m.winning_alliance ? "L" : "T";
    if (res === "W") w++; else if (res === "L") l++; else t++;
    played.push({ key: m.key, event: m.event_key, level: LEVEL[m.comp_level] || m.comp_level, alliance: side, score: my.score, opp_score: op.score, result: res, partners: (my.team_keys || []).filter((k) => k !== teamKey).map(num), opponents: (op.team_keys || []).map(num), time: m.actual_time || m.time || null });
  }
  played.sort((a, b) => (b.time || 0) - (a.time || 0));
  return {
    played: n, wins: w, losses: l, ties: t,
    win_rate: n ? Math.round((w / n) * 1000) / 1000 : null,
    avg_score: n ? Math.round((sum / n) * 10) / 10 : null,
    high_score: high,
    recent: played.slice(0, 6).map(({ time, ...x }) => x),
  };
}

const r2 = (x) => (typeof x === "number" ? Math.round(x * 100) / 100 : null);

// TBA gelistirici kurallari: "Powered by The Blue Alliance" + thebluealliance.com linki
const ATTRIBUTION = { text: "Powered by The Blue Alliance", url: "https://www.thebluealliance.com" };

module.exports = { ATTRIBUTION, tba, staleAt: RZ.staleAt, currentSeason, social, media, team, eventBasic, teamStatus, matchSummary, stripHtml, num, r2, SourceError };
