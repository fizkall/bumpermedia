// Ayrintili veri isteme: dunya takim arsivi uzerinde gruplu istatistik ve tek takim icin secmeli ayrinti.
// /api/world/stats, /api/world/team/{n}/detail, /api/v1/world/... ve MCP araclari (search_world_teams,
// get_world_team_detail, get_world_stats) bunu kullanir.
"use strict";
const W = require("./_world");

// Tamamlanma: 7 alan (yonetici raporuyla ayni olcu)
const PARTS = [
  ["website", "Web sitesi", W.HAS.website], ["social", "Sosyal hesap", W.HAS.social], ["about", "Hakkında", W.HAS.about],
  ["sponsors", "Sponsorlar", W.HAS.sponsors], ["logo", "Logo", W.HAS.logo], ["photos", "Fotoğraf", W.HAS.photos],
  ["contact", "İletişim", (t) => W.HAS.email(t) || !!t.contactText],
];
function coverage(t) {
  const have = PARTS.filter((p) => p[2](t));
  const score = have.length;
  return { score, of: PARTS.length, level: score >= 6 ? "complete" : score >= 3 ? "partial" : "weak", have: have.map((p) => p[0]), missing: PARTS.filter((p) => !p[2](t)).map((p) => p[0]) };
}
const LEVELS = ["complete", "partial", "weak"];

// W.query ile ayni filtreler; ham kayitlari dondurur
function filtered(d, q) {
  const r = W.query(d, Object.assign({}, q, { limit: 1e6, maxLimit: 1e6, offset: 0, fields: "number", view: "" }));
  let list = r.teams.map((x) => d.byNumber.get(x.number)).filter(Boolean);
  const lv = String((q && q.level) || "");
  if (LEVELS.includes(lv)) list = list.filter((t) => coverage(t).level === lv);
  return list;
}

const GROUPS = {
  country: (t) => t.country || "?", state: (t) => [t.state, t.country].filter(Boolean).join(", ") || "?",
  city: (t) => [t.city, t.state, t.country].filter(Boolean).join(", ") || "?", rookie_year: (t) => t.rookieYear || "?",
  decade: (t) => (t.rookieYear ? Math.floor(t.rookieYear / 10) * 10 + "s" : "?"), source: (t) => (t.sources || []).join("+") || "?",
  status: (t) => t.status || "?", level: (t) => coverage(t).level, score: (t) => coverage(t).score,
};
function stats(d, q) {
  q = q || {};
  const list = filtered(d, q);
  const by = GROUPS[q.group_by] ? q.group_by : "country";
  const m = new Map();
  for (const t of list) { const k = String(GROUPS[by](t)); m.set(k, (m.get(k) || 0) + 1); }
  const top = Math.min(200, Math.max(1, parseInt(q.top, 10) || 30));
  const groups = [...m.entries()].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || String(a.key).localeCompare(String(b.key)));
  const fields = {}, levels = { complete: 0, partial: 0, weak: 0 };
  for (const k of Object.keys(W.HAS)) fields[k] = list.filter(W.HAS[k]).length;
  for (const t of list) levels[coverage(t).level]++;
  const ry = list.map((t) => t.rookieYear).filter(Boolean);
  return {
    total: list.length, group_by: by, group_count: groups.length, groups: groups.slice(0, top),
    completeness: levels, field_counts: fields,
    rookie_years: ry.length ? { min: Math.min(...ry), max: Math.max(...ry) } : null,
    filters: Object.fromEntries(Object.entries(q).filter(([k, v]) => v !== "" && v != null && !["p", "key", "group_by", "top", "fresh"].includes(k))),
    group_by_options: Object.keys(GROUPS), has_options: Object.keys(W.HAS),
  };
}

const INCLUDE = ["coverage", "site", "wiki", "wayback", "tba", "geo", "school", "data"];
async function detail(d, n, include) {
  const inc = new Set(String(include || "coverage,wiki").split(",").map((s) => s.trim()).filter((x) => INCLUDE.includes(x)));
  const t = await W.team(d, n, { site: inc.has("site") || inc.has("wiki"), live: inc.has("tba") });
  if (!t) return null;
  const base = Object.assign({}, t);
  const site = base.siteContent; delete base.siteContent;
  const out = { number: n, team: base, included: [...inc] };
  if (inc.has("coverage")) out.coverage = coverage(d.byNumber.get(n) || t);
  if (inc.has("site")) out.site = site ? { title: site.title || null, text: String(site.text || "").slice(0, 6000), links: (site.links || []).slice(0, 60), at: site.at || null } : null;
  const jobs = [];
  if (inc.has("wiki")) jobs.push(require("./_wiki").wikiFor(t, { generate: false }).then((w) => { out.wiki = w && w.ai ? w : null; }).catch(() => { out.wiki = null; }));
  if (inc.has("wayback")) jobs.push(require("./_wayback").snapshots(t.website).then((w) => {
    const s = ((w && w.snapshots) || []).slice().reverse(); // eskiden yeniye
    out.wayback = { website: t.website || null, count: s.length, first: s[0] || null, last: s[s.length - 1] || null, years: [...new Set(s.map((x) => String(x.ts).slice(0, 4)))], error: (w && w.error) || undefined };
  }).catch(() => { out.wayback = null; }));
  if (inc.has("geo")) { const G = require("./_geo"); const raw = d.byNumber.get(n) || t; jobs.push(G.locate(raw).then((g) => { out.geo = g ? Object.assign(g, { links: G.links(g, raw) }) : null; }).catch(() => { out.geo = null; })); }
  if (inc.has("data")) jobs.push(require("./_hub").teamData(d.byNumber.get(n) || t).then((x) => { out.data = x; }).catch(() => { out.data = []; }));
  if (inc.has("school")) jobs.push(require("./_school").getSchool(n).then((s) => { out.school = s; }).catch(() => { out.school = null; }));
  await Promise.all(jobs);
  return out;
}

module.exports = { stats, detail, coverage, filtered, PARTS, GROUPS, INCLUDE, LEVELS };
