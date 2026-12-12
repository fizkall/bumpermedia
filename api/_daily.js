// Gunluk otomatik paylasim: her gun 3 haber ("Bu nedir?" wiki yazilari + takim tanitimi).
// Konu secimi: FRC Kaynaklari'ndaki onayli kayitlar ve aktif Turk takimlari; ayni konu bir daha secilmez.
// Metin: yapay zeka yalnizca verilen bilgilerden yazar; yapay zeka yoksa kaydin kendi ozeti kullanilir.
// Tetikleyen: Vercel Cron (GET /api/world-archive/kb/daily) ya da yonetici (POST, force).
"use strict";

const S = require("./_store");
const STATE = "kb/daily-posts.json";
const WIKI_CATS = ["parca", "kural", "kickoff", "hibe", "kurulus", "proje", "veri", "sirket"];
const SITE = "https://bumpermedia.online";

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
// Tarihe bagli karistirma: ayni gun ayni sira, gunler arasinda farkli
function seeded(seed) { let h = 2166136261; for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; }; }
function shuffle(a, rnd) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

async function wikiCandidates(used) {
  const KB = require("./_kb");
  const out = [];
  for (const c of WIKI_CATS) {
    const r = await KB.search({ category: c, limit: 200, full: true }).catch(() => null);
    for (const it of (r && r.items) || []) {
      const key = "kb:" + c + "/" + it.id;
      const text = String(it.summaryTr || it.summary || "");
      if (used.has(key) || text.length < 80 || it.aiIrrelevant) continue;
      out.push({ key, kind: "wiki", it });
    }
  }
  return out;
}
async function teamCandidates(used) {
  const d = await require("./_world").data();
  return d.teams.filter((t) => t.tr && t.status === "aktif" && !used.has("team:" + t.number) && t.name).map((t) => ({ key: "team:" + t.number, kind: "team", t }));
}

async function write(kind, facts, budgetMs) {
  const LLM = require("./_llm");
  const sys = kind === "team"
    ? "Sen Bumper Media'nın FRC haber editörüsün. Verilen bilgilere dayanarak bir FRC takımını tanıtan kısa Türkçe haber yaz. Yalnızca verilen bilgileri kullan, uydurma; bilinmeyeni yazma. 110-170 kelime, tarafsız ve akıcı, emoji yok. Yalnızca JSON döndür: {\"title\":\"...\",\"summary\":\"...\"}. Başlık 'Takım tanıtımı: <numara> <takım adı>' biçiminde olsun."
    : "Sen Bumper Media'nın FRC haber editörüsün. Verilen bilgilere dayanarak 'Bu nedir?' türünde, FRC'ye yeni başlayanlara bir kavramı/parçayı/kuralı/kurumu anlatan kısa Türkçe bilgilendirme yazısı yaz. Yalnızca verilen bilgileri kullan, uydurma. 110-170 kelime, sade, emoji yok. Yalnızca JSON döndür: {\"title\":\"...\",\"summary\":\"...\"}. Başlık 'Bu nedir? <konu adı>' biçiminde olsun.";
  const r = await LLM.chat({ messages: [{ role: "system", content: sys }, { role: "user", content: JSON.stringify(facts).slice(0, 5000) }], temperature: 0.3, max_tokens: 900 }, { budgetMs: Math.max(8000, Math.min(25000, budgetMs)) });
  if (r.status !== 200) throw new Error("yapay zeka: HTTP " + r.status);
  const t = String(r.json.choices[0].message.content || "");
  const j = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
  if (!j.title || !j.summary || String(j.summary).length < 60) throw new Error("yapay zeka: eksik yanıt");
  return { title: String(j.title).slice(0, 200), summary: String(j.summary).slice(0, 3000) };
}

async function makeWiki(c, budgetMs) {
  const it = c.it, page = SITE + "/kaynaklar/" + it.category + "/" + it.id;
  const facts = { konu: it.title, kategori: it.category, ozet: String(it.summaryTr || it.summary || "").slice(0, 1500), bilgiler: (it.facts || []).slice(0, 12), uretici: it.vendor, sezonlar: it.seasons || it.year, etiketler: it.tags };
  let w;
  try { w = await write("wiki", facts, budgetMs); } catch (e) { w = { title: "Bu nedir? " + it.title, summary: String(it.summaryTr || it.summary).slice(0, 1200) + "\n\nAyrıntılar: " + page, fallback: e.message }; }
  if (!/^bu nedir/i.test(w.title)) w.title = "Bu nedir? " + w.title;
  return { title: w.title, summary: w.summary + (w.summary.includes(page) ? "" : "\n\nAyrıntılı sayfa: " + page), teams: it.teams, tags: ["Bu nedir?", "Günün bilgisi", "FRC"].concat((it.tags || []).slice(0, 4)), links: [page], photos: (it.photos || []).slice(0, 3), _ai: !w.fallback };
}
async function makeTeam(c, budgetMs) {
  const t = c.t, page = SITE + "/takim/" + t.number;
  let rec = t;
  try { const r = await require("./world").route(["team", String(t.number)], {}, { canGenerate: false }); if (r[0] === 200) rec = r[1]; } catch (e) {}
  const facts = { numara: t.number, ad: rec.name || t.name, tam_ad: rec.fullName, okul: rec.school, sehir: rec.city, ulke: rec.country, kurulus_yili: rec.rookieYear, aktif_sezonlar: rec.activeYears, basarilar: (rec.achievements || []).slice(0, 8), oduller: (rec.awards || []).slice(0, 8), sunduklari: rec.offers, hakkinda: String(rec.about || rec.summary || "").slice(0, 1200), web: rec.website, sponsor_sayisi: rec.sponsorCount };
  let w;
  try { w = await write("team", facts, budgetMs); } catch (e) { w = { title: "Takım tanıtımı: " + t.number + " " + t.name, summary: [t.number + " numaralı " + t.name + (t.city ? ", " + t.city + " merkezli" : "") + " bir FRC takımıdır" + (t.rookieYear ? " ve ilk kez " + t.rookieYear + " sezonunda yarıştı" : "") + ".", (rec.achievements || []).length ? "Başarıları: " + rec.achievements.slice(0, 5).join(", ") + "." : ""].filter(Boolean).join(" "), fallback: e.message }; }
  if (!/^takım tanıtımı/i.test(w.title)) w.title = "Takım tanıtımı: " + t.number + " " + t.name;
  return { title: w.title, summary: w.summary + "\n\nTakım sayfası: " + page, city: t.city, country: t.country, teams: [t.number], tags: ["Takım tanıtımı", "Günün bilgisi", "FRC", String(t.number)], links: [page].concat(rec.website ? [rec.website] : []), photos: [SITE + "/api/v1/team/" + t.number + "/logo"], _ai: !w.fallback };
}

async function run(opts) {
  opts = opts || {};
  const t0 = Date.now(), budget = opts.budgetMs || 50000, count = Math.min(10, Math.max(1, parseInt(opts.count, 10) || 3));
  const st = (await S.getJson(STATE, { fresh: true }).catch(() => null)) || { used: [], days: {} };
  const day = today();
  const done = (st.days[day] || []).length;
  if (done >= count && !opts.force) return { day, skipped: true, reason: "bugün zaten " + done + " paylaşım yapıldı", posts: st.days[day] };
  const used = new Set(st.used);
  const rnd = seeded(day + ":" + done);
  const wiki = shuffle(await wikiCandidates(used), rnd), teams = shuffle(await teamCandidates(used), rnd);
  // Gunde 2 wiki + 1 takim (biri biterse digerinden tamamla)
  const plan = [];
  const need = opts.force ? count : count - done;
  const nTeam = Math.min(teams.length, Math.max(1, Math.round(need / 3)));
  plan.push(...teams.slice(0, nTeam), ...wiki.slice(0, need - nTeam));
  if (plan.length < need) plan.push(...teams.slice(nTeam, nTeam + need - plan.length));
  const posts = [], errors = [];
  for (const c of plan) {
    if (Date.now() - t0 > budget - 9000) { errors.push("süre doldu"); break; }
    try {
      const n = c.kind === "team" ? await makeTeam(c, budget - (Date.now() - t0) - 8000) : await makeWiki(c, budget - (Date.now() - t0) - 8000);
      const ai = n._ai; delete n._ai;
      if (opts.dry) { posts.push(Object.assign({ key: c.key, ai }, n)); continue; }
      const r = await require("./_kb").addNews([n], "gunluk");
      if (r.ids && r.ids.length) { posts.push({ key: c.key, title: n.title, page: r.pages[0], ai }); st.used.push(c.key); }
    } catch (e) { errors.push(c.key + ": " + String(e.message || e).slice(0, 120)); }
  }
  if (!opts.dry && posts.length) {
    st.days[day] = (st.days[day] || []).concat(posts);
    const keep = Object.keys(st.days).sort().slice(-60); st.days = Object.fromEntries(keep.map((k) => [k, st.days[k]]));
    st.used = st.used.slice(-5000);
    await S.putJson(STATE, st);
  }
  return { day, posted: posts.length, posts, errors, left: { wiki: wiki.length - plan.filter((x) => x.kind === "wiki").length, teams: teams.length - plan.filter((x) => x.kind === "team").length } };
}

async function status() {
  const st = (await S.getJson(STATE, { fresh: true }).catch(() => null)) || { used: [], days: {} };
  return { today: today(), todayPosts: st.days[today()] || [], usedTopics: st.used.length, lastDays: Object.keys(st.days).sort().slice(-7).map((d) => ({ day: d, count: st.days[d].length })) };
}

module.exports = { run, status };
