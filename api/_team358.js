// Team 358 (Hauppauge Robotic Eagles) FRC tarih arsivi: her sezon sayfasindan oyun aciklamasi, puanlama,
// kural/KOP/odul/takim listesi dosyalari, takim sayilari, fotograflar ve oyun animasyonu toplanir.
// Kaynak: https://team358.org/history/ ; sonuc kb/kickoff icindeki "sezon-YYYY" kayitlarina birlestirilir.
const S = require("./_store");

const BASE = "https://team358.org/history/";
const PAGES = {
  1992: "1992-1999/1992MaizeCraze.php", 1993: "1992-1999/1993RugRage.php", 1994: "1992-1999/1994TowerPower.php",
  1995: "1992-1999/1995RampandRoll.php", 1996: "1992-1999/1996HexagonHavoc.php", 1997: "1992-1999/1997ToroidTerror.php",
  1998: "1992-1999/1998LadderLogic.php", 1999: "1992-1999/1999DoubleTrouble.php", 2000: "2000/coopertitionFIRST.php",
  2001: "2001/diabolical_dynamics.php", 2002: "2002/zone_zeal.php", 2003: "2003/stackattack.php", 2004: "2004/first_frenzy.php",
  2005: "2005/triple_play.php", 2006: "2006/aim_high.php", 2007: "2007/racknroll.php", 2008: "2008/overdrive.php",
  2009: "2009/lunacy.php", 2010: "2010/breakaway.php", 2011: "2011/logomotion.php", 2012: "2012/ReboundRumble.php",
  2013: "2013/UltimateAscent.php", 2014: "2014/AerialAssist.php", 2015: "2015/RecycleRush.php", 2016: "2016/Stronghold.php",
  2017: "2017/Steamworks.php", 2018: "2018/PowerUp.php", 2019: "2019/DestinationDeepSpace.php",
};
const ANIM = BASE + "videos/GameAnimations.php";
const STATE = "kb-src/team358.json";
const UA = "Mozilla/5.0 (compatible; BumperMediaBot/1.0; +https://bumpermedia.online)";

async function get(url, ms) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms || 12000);
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,*/*" }, signal: ac.signal });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const buf = new Uint8Array(await r.arrayBuffer());
    let s; try { s = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch (e) { s = new TextDecoder("windows-1252").decode(buf); }
    if (!/\b(19|20)\d\d\s*:/.test(s) && /Not Acceptable|Mod Security/i.test(s)) throw new Error("Site isteği reddetti (406)");
    return s;
  } finally { clearTimeout(t); }
}
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", trade: "™", reg: "®", copy: "©", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", mdash: "—", ndash: "–", hellip: "…", deg: "°" };
const unent = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()] || m);
const text = (h) => unent(h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|h\d|li|tr|ul|ol|table)>/gi, "\n").replace(/<li[^>]*>/gi, "\n- ").replace(/<[^>]+>/g, " "))
  .replace(/[ \t ]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const abs = (u, base) => { try { const x = new URL(unent(u.trim()), base); x.protocol = "https:"; return x.href; } catch (e) { return ""; } };

const KIND = [
  [/animation/i, "Oyun animasyonu"], [/game manual|^rules$|game rules|manual/i, "Kurallar / Game Manual"], [/q ?& ?a/i, "Soru-Cevap (Q&A) arşivi"],
  [/team updates?|rule updates?/i, "Takım güncellemeleri"], [/kop|kit.of.parts/i, "Kit of Parts listesi"], [/award/i, "Ödül kazananlar"],
  [/team ?list|teams\b/i, "Takım listesi"], [/1-page|description/i, "Tek sayfa oyun özeti"], [/blog/i, "Blog arşivi"], [/search rules/i, "FIRST kural arşivi"],
  [/video|youtube|match|highlights/i, "Video"],
];
function parse(year, html, url) {
  const i = html.search(new RegExp("<h[12][^>]*>\\s*(<[^>]+>\\s*)*" + year + "\\s*:", "i"));
  const main = i >= 0 ? html.slice(i) : html;
  const end = main.search(/Copyright\s*(&copy;|©)/i);
  const body = (end > 0 ? main.slice(0, end) : main).replace(/<h1[^>]*>\s*Error 40\d[\s\S]*?contact the web site owner\.?/gi, "");
  const h = (body.match(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/i) || [])[1] || "";
  const game = text(h).replace(/^\d{4}\s*:\s*/, "").replace(/[™®]/g, "").trim();

  // Baglantilar
  const links = []; const seen = new Set(); const photos = [];
  for (const m of body.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const u = abs(m[1], url); if (!u || seen.has(u)) continue;
    const label = text(m[2]).replace(/\s+/g, " ").trim();
    if (/\.(jpe?g|png|gif)$/i.test(u)) { if (!/\/sm_|\/med_/i.test(u)) photos.push(u); continue; }
    if (!/\.(pdf|zip|xls|xlsx|doc|docx|wmv|mp4|mov)(\?|$)/i.test(u) && !/youtu\.?be|video\.google|vimeo/i.test(u)) continue;
    seen.add(u);
    const k = (KIND.find(([re]) => re.test(label) || re.test(u)) || [null, "Dosya"])[1];
    links.push({ url: u, title: (label && label.length < 140 ? label + " · " : "") + k + " (" + year + ")" });
  }
  for (const m of body.matchAll(/<img\b[^>]*src\s*=\s*["']([^"']+)["']/gi)) { const u = abs(m[1], url); if (u && !/\/sm_|logo|layout/i.test(u)) photos.push(u); }

  // Metin: baslik ile dosya listesi arasi
  let t = text(body).split("\n").slice(1).join("\n");
  const cut = t.search(/\n- (Rules|Game Rule|Game Manual|KOP|Award Winners|Team List)\b/i);
  if (cut > 0) t = t.slice(0, cut);
  t = t.replace(/^.*\b(Google|YouTube) Video--.*$/gim, "").replace(/^.*Animation \(\.wmv.*$/gim, "").replace(/^Photos from .*$/gim, "").replace(/\n{3,}/g, "\n\n").trim();
  const [desc, score] = t.split(/Scoring Summary:?/i);
  const sections = [];
  if (desc && desc.trim().length > 40) sections.push({ title: "Oyun nasıl oynanır (Team 358 arşivi)", level: 2, text: desc.trim().slice(0, 6000) });
  if (score && score.trim()) sections.push({ title: "Puanlama özeti", level: 2, text: score.trim().slice(0, 3000) });

  // Sayilar
  const all = text(body).replace(/\s+/g, " ");
  const facts = [];
  const tm = all.match(/([\d,]+) Teams? \([^)]*\) participated in the \d{4} FIRST season(?: at ([^.]+?))?\./i) || all.match(/([\d,]+) Teams? participated in the \d{4}[^.]*?season(?: at ([^.]+?))?\./i);
  if (tm) { facts.push({ k: "Sezondaki takım sayısı", v: tm[1].replace(/,/g, "") }); if (tm[2]) facts.push({ k: "Etkinlikler", v: tm[2].trim().slice(0, 300) }); }
  const ch = all.match(/([\d,]+) Teams? \([^)]*\) attended the \d{4} (?:FIRST )?Championship(?: in ([A-Z][A-Za-z .,'-]+?))?(?:\.|\s\[|$)/i);
  if (ch) { facts.push({ k: "Şampiyonaya katılan takım", v: ch[1].replace(/,/g, "") }); if (ch[2]) facts.push({ k: "Şampiyona yeri", v: ch[2].trim() }); }
  const sch = all.match(/(?:More than|Over) (\d+) (?:schools|teams)[^.]*\./i);
  if (sch && !tm) facts.push({ k: "Katılım", v: sch[0].slice(0, 200) });
  if (game) facts.push({ k: "Oyun (orijinal ad)", v: game });

  return { game, sections, links: links.slice(0, 30), photos: [...new Set(photos)].slice(0, 8), facts };
}

async function animations() {
  const html = await get(ANIM, 12000); const out = {};
  const rows = html.split(/<tr\b/i);
  let year = null;
  for (const r of rows) {
    const y = r.match(/>\s*(\d{4})\s+[A-Z_<]/); if (y) year = +y[1];
    const v = r.match(/(?:youtube\.com\/(?:embed\/|watch\?v=)|youtu\.be\/)([\w-]{11})/i);
    if (year && v && !out[year]) out[year] = "https://www.youtube.com/watch?v=" + v[1];
  }
  return out;
}

// Butce icinde sirayla: once animasyon sayfasi, sonra islenmemis sezonlar. force=1 hepsini yeniden ceker.
async function run(opts) {
  opts = opts || {};
  const KB = require("./_kb");
  const t0 = Date.now(), budget = opts.budgetMs || 40000;
  const st = (!opts.force && (await S.getJson(STATE).catch(() => null))) || { done: {}, anim: null };
  st.done = st.done || {};
  if (!st.anim) st.anim = await animations().catch(() => ({}));
  const want = (opts.years && opts.years.length ? opts.years : Object.keys(PAGES)).map(Number).filter((y) => PAGES[y] && !st.done[y]);
  const items = [], errors = [];
  for (const y of want) {
    if (Date.now() - t0 > budget) break;
    const url = BASE + PAGES[y];
    try {
      const p = parse(y, await get(url, 12000), url);
      const id = "sezon-" + y, old = await KB.get("kickoff", id).catch(() => null);
      const links = p.links.slice();
      const an = st.anim && st.anim[y];
      if (an && !links.some((l) => l.url === an)) links.unshift({ url: an, title: "Resmî oyun animasyonu (" + y + ")" });
      links.push({ url, title: "Team 358 FRC tarih arşivi: " + y });
      items.push({
        id, category: "kickoff", title: (old && old.title) || y + " – " + (p.game || "FRC sezonu"), year: y, seasons: [y],
        sections: p.sections, facts: p.facts, links, photos: (old && old.photos && old.photos.length) ? [] : p.photos,
        tags: ["sezon", "kickoff", "team358 arşivi"], sources: [{ url, title: "Team 358 Hauppauge Robotic Eagles – FRC History" }],
      });
      st.done[y] = new Date().toISOString();
    } catch (e) { errors.push(y + ": " + String((e && e.message) || e).slice(0, 80)); if (Date.now() - t0 > budget) break; }
  }
  let imp = null;
  if (items.length) imp = await KB.importItems(items, { by: "team358" });
  await S.putJson(STATE, st).catch(() => {});
  const left = Object.keys(PAGES).filter((y) => !st.done[y]).length;
  return { imported: imp ? imp.ok : 0, years: items.map((x) => x.year), left, animations: Object.keys(st.anim || {}).length, errors };
}

module.exports = { run, parse, animations, PAGES };
