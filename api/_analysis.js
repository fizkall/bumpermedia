// Analiz sayfasi: takim profil karti verisi (regional secilince her takim icin)
//   GET /api/world/analysis/team/{n}?year=YYYY  (year: kartin "itibariyla" yili, genelde secilen regional'in yili)
// Kaynaklar: The Blue Alliance (etkinlik, siralama, mac, OPR, odul), Bumper dunya arsivi (okul, sehir, kurulus),
// Wiki Hub (sanayi puani vb. bagli puanlar). "Olasi teknik sorunlar" yalnizca sayilardan kural tabanli tahmindir.
"use strict";
const SITE = "https://bumpermedia.online";
const err = (m, c) => Object.assign(new Error(m), { code: c || 400 });
const r1 = (x) => (typeof x === "number" && isFinite(x) ? Math.round(x * 10) / 10 : null);
const r2 = (x) => (typeof x === "number" && isFinite(x) ? Math.round(x * 100) / 100 : null);
const OFF = (t) => t === 99 || t === 100 || t === -1;
const TR_RE = /^(t[uü]rkiye|turkey)$/i;

function settle(p, ms) {
  return Promise.race([Promise.resolve(p).then((v) => v, () => null), new Promise((ok) => setTimeout(() => ok(null), ms || 6000))]);
}
const CACHE = new Map();
async function teamCard(n, opts) {
  opts = opts || {};
  n = Number(n);
  if (!(n > 0 && n < 100000)) throw err("Geçersiz takım numarası");
  const now = new Date().getUTCFullYear();
  const refYear = Math.min(now + 1, Math.max(1992, parseInt(opts.year, 10) || now));
  const ck = n + "|" + refYear;
  const c = CACHE.get(ck); if (c && Date.now() - c.t < 600000) return c.v;

  const T = require("./_tba"), W = require("./_world"), KB = require("./_kb");
  let d = null; try { d = await W.data(); } catch (e) {}
  const wt = d && d.byNumber.get(n);
  const tbaTeam = wt ? null : await settle(T.tba("/team/frc" + n, 6 * 3600e3));
  if (!wt && !tbaTeam) throw err("Takım bulunamadı", 404);
  const base = wt || { number: n, name: tbaTeam.nickname, school: tbaTeam.school_name, city: tbaTeam.city, state: tbaTeam.state_prov, country: tbaTeam.country, rookieYear: tbaTeam.rookie_year };
  const rookie = base.rookieYear || null;
  const hist = (await settle(KB.teamHistory(n), 7000)) || [];

  // Kartin sezonu: refYear'da mac varsa o, yoksa refYear'dan onceki en son resmi sezon
  const today = new Date().toISOString().slice(0, 10);
  const yearsWithEvents = [...new Set(hist.filter((e) => !OFF(e.type) && (!e.date || String(e.date).slice(0, 10) <= today)).map((e) => e.year))].sort((a, b) => b - a);
  const season = yearsWithEvents.find((y) => y <= refYear) || refYear;
  const years = [season, season - 1, season - 2];

  const statuses = await Promise.all(years.map((y) => settle(T.tba("/team/frc" + n + "/events/" + y + "/statuses", 1800e3))));
  const matches = await settle(T.tba("/team/frc" + n + "/matches/" + season + "/simple", 1800e3));
  const seasonEvents = hist.filter((e) => e.year === season && !OFF(e.type)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const oprs = await Promise.all(seasonEvents.slice(0, 6).map((e) => settle(T.tba("/event/" + e.key + "/oprs", 3600e3))));

  // Sezon ozeti
  const ms = T.matchSummary(Array.isArray(matches) ? matches : [], "frc" + n);
  const rec = ms ? { wins: ms.wins != null ? ms.wins : ms.w, losses: ms.losses != null ? ms.losses : ms.l, ties: ms.ties != null ? ms.ties : ms.t } : null;
  let bestOpr = null, bestCcwm = null, firstEv = null;
  seasonEvents.forEach((e, i) => {
    const o = oprs[i]; if (!o || !o.oprs) return;
    const k = "frc" + n, opr = o.oprs[k], cc = o.ccwms && o.ccwms[k];
    const all = Object.values(o.oprs).filter((x) => typeof x === "number").sort((a, b) => a - b);
    const med = all.length ? all[Math.floor(all.length / 2)] : null;
    if (typeof opr === "number" && (bestOpr == null || opr > bestOpr.value)) bestOpr = { value: r1(opr), event: e.key, event_name: e.name, event_median: r1(med) };
    if (typeof cc === "number" && (bestCcwm == null || cc > bestCcwm.value)) bestCcwm = { value: r1(cc), event: e.key };
  });
  const st0 = statuses[0] || {};
  const evStat = (key, stObj) => {
    const s = stObj && stObj[key]; if (!s) return null;
    const q = s.qual || {}, rk = q.ranking || {};
    const pl = s.playoff || null, al = s.alliance || null;
    return { rank: rk.rank || null, of: q.num_teams || null, ranking_score: rk.sort_orders ? r2(rk.sort_orders[0]) : null,
      record: rk.record ? [rk.record.wins, rk.record.losses, rk.record.ties] : null,
      playoff: pl ? { level: pl.level, status: pl.status } : null, alliance: al ? { number: al.number, pick: al.pick } : null };
  };
  if (seasonEvents[0]) { const s = evStat(seasonEvents[0].key, st0); firstEv = Object.assign({ event: seasonEvents[0].key, name: seasonEvents[0].name }, s || {}); }

  // Son 3 sezon
  const awardsByYear = {}; for (const e of hist) for (const a of e.awards || []) (awardsByYear[e.year] = awardsByYear[e.year] || []).push({ name: a, event: e.key, event_name: e.name });
  const seasons = years.map((y, i) => {
    if (rookie && y < rookie) return { year: y, status: "not_founded", title: "Takım henüz kurulmamıştı" };
    const evs = hist.filter((e) => e.year === y && !OFF(e.type)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    if (!evs.length) return { year: y, status: "no_events", title: "Resmî yarışmaya katılmadı" };
    const aw = (awardsByYear[y] || []).map((a) => a.name);
    const first = evStat(evs[0].key, statuses[i]) || {};
    const pl = first.playoff;
    const plText = pl ? (pl.status === "won" && pl.level === "f" ? "şampiyon" : pl.level === "f" ? "finalist" : pl.level === "sf" ? "yarı final" : pl.level === "qf" ? "çeyrek final" : "playoff") : null;
    return { year: y, status: "competed", title: aw.length ? [...new Set(aw)].join(" · ") : "Katıldı · ödül yok", awards: [...new Set(aw)], events: evs.map((e) => e.name),
      first_event: { key: evs[0].key, name: evs[0].name, rank: first.rank || null, of: first.of || null, ranking_score: first.ranking_score, record: first.record, playoff: plText, alliance: first.alliance } };
  });

  // Sanayi puani (Wiki Hub; bolge verisi)
  let industry = null;
  try {
    const td = wt ? await require("./_hub").teamData(wt) : [];
    for (const x of td) for (const s of x.scores || []) if (/sanayi/.test(s.name) && !industry) industry = { value: s.value, label: s.label, rank: s.rank, n: s.n, percentile: s.percentile, scope: x.scope, note: "OSB + sanayi sitesi (OSM), bölge bazlı" };
  } catch (e) {}
  const isTR = TR_RE.test(String(base.country || "").trim());
  if (!industry) industry = isTR ? { value: null, note: "Bu bölge için sanayi verisi yok" } : { value: null, note: "Yurt dışı takımı · sanayi verisi Türkiye'ye özel" };

  // Takim yasi ve arsiv
  const age = rookie ? refYear - rookie + 1 : null;
  const allAwards = hist.reduce((s, e) => s + (e.awards || []).length, 0);
  const seasonsCount = [...new Set(hist.map((e) => e.year))].length;
  const lastAward = hist.find((e) => (e.awards || []).length);

  // Hakkinda (veriden kurulan kisa metin)
  const place = [base.city, isTR ? null : base.country].filter(Boolean).join(", ");
  const total = rec ? rec.wins + rec.losses + rec.ties : 0;
  const pct = total ? Math.round((rec.wins / total) * 100) : null;
  const aw3 = seasons.reduce((s, x) => s + ((x.awards || []).length), 0);
  const about = [
    (base.name || "Takım " + n) + (place ? ", " + place + " merkezli bir " + (base.school ? "okul takımı" : "takım") : "") + (rookie ? "; " + rookie + " yılında yarışmaya başladı." : "."),
    total ? season + " sezonunda " + rec.wins + " galibiyet–" + rec.losses + " mağlubiyet" + (rec.ties ? "–" + rec.ties + " beraberlik" : "") + " ile %" + pct + " galibiyet oranı yakaladı." : "",
    "Son 3 sezonda " + (aw3 ? aw3 + " ödül aldı." : "ödül almadı."),
    seasons[0] && seasons[0].first_event && seasons[0].first_event.playoff ? season + " sezonunda " + seasons[0].first_event.name + " etkinliğinde " + seasons[0].first_event.playoff + " oldu." : "",
  ].filter(Boolean).join(" ");

  // Olasi teknik sorunlar: yalnizca sayilardan kural tabanli tahmin
  const hints = [];
  const f = firstEv || {};
  const rankPct = f.rank && f.of ? f.rank / f.of : null;
  const oprRel = bestOpr && bestOpr.event_median != null ? bestOpr.value - bestOpr.event_median : null;
  if (bestCcwm && bestCcwm.value < -10) hints.push("CCWM " + String(bestCcwm.value).replace(".", ",") + ": takım sahadayken ittifak skor farkı belirgin biçimde düşüyor; bireysel skor üretimi eksik.");
  if (rankPct != null && oprRel != null) {
    if (rankPct <= 0.35 && oprRel < 0) hints.push("Sıralama iyi (" + f.rank + "/" + f.of + ") ama OPR etkinlik medyanının altında: ittifak desteğiyle yükseldi, tek başına skor artırılmalı.");
    else if (rankPct >= 0.6 && oprRel > 0) hints.push("OPR medyanın üstünde ama sıralama " + f.rank + "/" + f.of + ": sıralama puanı (bonus RP) ve maç içi istikrar eksik.");
  }
  if (f.alliance && f.alliance.pick > 0 && rankPct != null && rankPct > 0.5) hints.push(f.rank + "/" + f.of + " sıradan " + (f.alliance.pick === 1 ? "1." : f.alliance.pick === 2 ? "2." : "") + " seçim olarak playoff'a çıktı: ittifak içinde işe yarıyor, sıralama maçlarında istikrar eksik.");
  if (pct != null && pct < 40 && !hints.length) hints.push("Galibiyet oranı %" + pct + ": otonom ve maç içi skor istikrarı geliştirme alanı.");
  if (!hints.length && (bestOpr || f.rank)) hints.push("Verilerde belirgin bir zayıflık görünmüyor; gelişim alanı otonom ve oyun sonu puanları olabilir.");

  const v = {
    number: n, name: base.name || null, school: base.school || base.fullName || null, city: base.city || null, state: base.state || null, country: base.country || null,
    rookie_year: rookie, ref_year: refYear, logo: SITE + "/api/v1/team/" + n + "/logo", photo: SITE + "/api/v1/team/" + n + "/photo", page: SITE + "/takim/" + n,
    season: { year: season, record: rec, win_pct: pct, best_opr: bestOpr, best_ccwm: bestCcwm, first_event: firstEv },
    seasons, about, technical_hints: hints, industry, age: age ? { years: age, as_of: refYear, rookie_year: rookie } : null,
    archive: { seasons: seasonsCount, awards: allAwards, since: rookie, last_award: lastAward ? { year: lastAward.year, names: lastAward.awards, event: lastAward.name } : null },
    social: (wt && wt.social) || {},
    note: "Olası teknik sorunlar yalnızca sıralama, OPR, CCWM ve maç sonuçlarından kural tabanlı tahmindir. Sanayi puanı bölgeyi anlatır, takımı değil.",
    sources: "The Blue Alliance · Bumper Media dünya arşivi · Wiki Hub", attribution: { text: "Powered by The Blue Alliance", url: "https://www.thebluealliance.com" },
  };
  CACHE.set(ck, { t: Date.now(), v }); if (CACHE.size > 500) CACHE.delete(CACHE.keys().next().value);
  return v;
}
module.exports = { teamCard };
