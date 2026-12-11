// FRC Takim Arsivi (APK'daki "FRC Takım Arşivi" sisteminin site/sunucu hali).
//
// Veri: Vercel Blob
//   world/archive.json        -> { updatedAt, teams: { "<no>": kayit } }  (hafif alanlar; dunya listesine islenir)
//   world/site/<no>.json      -> { text, links, at }                     (sitesinden toplanan ham metin; sadece detayda)
//   team-media/<no>/*.webp    -> logo ve fotograflar (iceri aktarilirken tarayicida kucultulur)
//
// Islemler:
//   fromArsiv(r)   APK'nin "Dosyaya kaydet" JSON'undaki bir takimi kayda cevirir (scripts/build-world-seed.cjs de kullanir)
//   importTeams()  bir parti takimi (gorselleriyle) kaydeder
//   update()       yonetici duzenlemesi
//   scan()         sunucu botu: TBA + takim sitesi (kapaliysa Wayback) + istege bagli arama API'si + yapay zeka ozeti
"use strict";

const crypto = require("crypto");

// ---------- APK arsiv kaydi -> dunya kaydi ----------
const clean = (s) => String(s == null ? "" : s).replace(/^'(?==)/, "").replace(/\r/g, "").trim();
// Not eklenmis alanlardan da ("http://x.com (site kapanmis)") ilk linki alir
const url = (s) => { s = clean(s); if (!s) return ""; const m = s.match(/https?:\/\/[^\s"'<>()]+/i); if (m) return m[0]; s = s.split(/\s/)[0]; return /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/[^\s"'<>]*)?$/i.test(s) ? "https://" + s : ""; };
const lines = (s) => clean(s).split("\n").map((x) => x.trim()).filter(Boolean);
const emails = (s) => [...new Set((clean(s).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []).map((x) => x.toLowerCase()))];
const body = (s) => clean(s).replace(/^(Kaynaklar|Sayfanın altı|Görseller|Linkler):\s*/i, "").trim();
const httpOnly = (v) => (Array.isArray(v) ? v : []).filter((x) => typeof x === "string" && /^https?:\/\/[^\s"'<>]+$/i.test(x));
const SOC = ["instagram", "youtube", "x", "facebook", "tiktok", "linkedin", "github"];

function prune(rec) {
  for (const k of Object.keys(rec)) {
    const v = rec[k];
    if (v === "" || v == null || (Array.isArray(v) && !v.length) || (v && typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length)) delete rec[k];
  }
  return rec;
}

function fromArsiv(r, media) {
  const n = parseInt(r.no, 10);
  if (!Number.isInteger(n) || n < 1 || n > 99999) return null;
  const social = {};
  for (const k of SOC) { const u = url(r[k]); if (u) social[k] = u; }
  const m = media || {};
  const rec = {
    number: n,
    name: clean(r.isim),
    school: clean(r.okul),
    city: clean(r.sehir), state: clean(r.eyalet), country: clean(r.ulke),
    rookieYear: parseInt(r.rookie, 10) || null,
    website: url(r.site),
    social,
    email: emails(clean(r.eposta) + "\n" + clean(r.iletisim)),
    about: clean(r.hakkinda),
    sponsors: lines(r.sponsorlar).slice(0, 200),
    awardsText: clean(r.oduller),
    contactText: body(r.iletisim),
    notes: body(r.notlar),
    accountNotes: clean(r.hesapNot),
    archive: lines(r.arsiv).filter((x) => /^https?:\/\//.test(x)),
    logo: m.logo || url(typeof r.logo === "string" && /^https?:/i.test(r.logo) ? r.logo : ""),
    photos: [...(m.photos || []), ...httpOnly(r.fotolar)].slice(0, 40),
    searchedAt: clean(r.bot) || null,
    aiPending: r.yzBekle ? 1 : null,
    noArchive: r.arsivYok ? 1 : null,
  };
  prune(rec); rec.number = n;
  const sv = clean(r.siteVeri), sl = body(r.siteLink);
  const site = sv || sl ? { text: sv.slice(0, 60000), links: lines(sl).filter((x) => /^https?:\/\//.test(x)).slice(0, 400) } : null;
  return { rec, site };
}

// ---------- Blob ----------
const W = () => require("./_world");
const BLOB_ARCHIVE = "world/archive.json";
const siteBlob = (n) => "world/site/" + n + ".json";

async function readArchive() { return (await W().readBlob(BLOB_ARCHIVE, null, true)) || { teams: {} }; }
async function writeArchive(a) { a.updatedAt = new Date().toISOString(); await W().writeBlob(BLOB_ARCHIVE, a); W()._reset(); }

// Ayni anda iki yazma birbirini ezmesin diye bu surec icinde sirali
let CHAIN = Promise.resolve();
function locked(fn) { const p = CHAIN.then(fn, fn); CHAIN = p.catch(() => {}); return p; }

// data:image/webp;base64,... -> Blob'a yaz, URL don
async function putImage(n, dataUrl, name) {
  const m = /^data:image\/(webp|png|jpe?g);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!m) return null;
  const buf = Buffer.from(m[2], "base64");
  if (buf.length < 100 || buf.length > 1500000) return null;
  const ext = m[1] === "jpeg" ? "jpg" : m[1];
  const { put } = require("@vercel/blob");
  const r = await put("team-media/" + n + "/" + name + "." + ext, buf, { access: "public", addRandomSuffix: false, allowOverwrite: true, contentType: "image/" + (ext === "jpg" ? "jpeg" : ext), cacheControlMaxAge: 86400 * 30 });
  return r.url;
}

// Ust uste birlestirme: bos alanlar eskiyi silmez; sosyal hesaplar birlesir; listeler tekillesir
function mergeRec(old, add) {
  const o = Object.assign({}, old || {});
  for (const [k, v] of Object.entries(add || {})) {
    if (v == null || v === "") continue;
    if (k === "social") o.social = Object.assign({}, o.social || {}, v);
    else if (["email", "photos", "archive", "sponsors"].includes(k) && Array.isArray(v)) o[k] = [...new Set([...(k === "sponsors" ? [] : o[k] || []), ...v])].slice(0, k === "photos" ? 40 : 400);
    else o[k] = v;
  }
  return o;
}

async function importTeams(list, opts) {
  opts = opts || {};
  const out = { ok: 0, skipped: 0, images: 0, sites: 0, numbers: [] };
  const prepared = [];
  for (const r of (Array.isArray(list) ? list : []).slice(0, 400)) {
    const n = parseInt(r && r.no, 10);
    if (!(n > 0)) { out.skipped++; continue; }
    const media = {};
    if (typeof r.logo === "string" && r.logo.startsWith("data:")) { const u = await putImage(n, r.logo, "logo"); if (u) { media.logo = u; out.images++; } }
    const ph = [];
    for (const f of Array.isArray(r.fotolar) ? r.fotolar.slice(0, 20) : []) {
      if (typeof f !== "string" || !f.startsWith("data:")) continue;
      const u = await putImage(n, f, "p" + crypto.createHash("sha1").update(f).digest("hex").slice(0, 12));
      if (u) { ph.push(u); out.images++; }
    }
    if (ph.length) media.photos = ph;
    const c = fromArsiv(r, media);
    if (!c) { out.skipped++; continue; }
    if (c.site) { await W().writeBlob(siteBlob(n), Object.assign({ at: new Date().toISOString() }, c.site)); out.sites++; }
    prepared.push(c.rec);
  }
  await locked(async () => {
    const a = await readArchive();
    for (const rec of prepared) {
      const k = String(rec.number);
      a.teams[k] = Object.assign(mergeRec(a.teams[k], rec), { importedAt: new Date().toISOString(), by: opts.by || "import" });
      out.ok++;
      out.numbers.push(rec.number);
    }
    if (prepared.length) await writeArchive(a);
  });
  return out;
}

const EDITABLE = ["name", "school", "city", "state", "country", "website", "about", "awardsText", "contactText", "notes", "accountNotes", "logo"];
async function update(n, patch, by) {
  n = parseInt(n, 10);
  if (!(n > 0)) throw new Error("Geçersiz takım");
  const p = patch || {};
  const set = {}, del = [];
  for (const k of EDITABLE) if (k in p) { const v = clean(p[k]).slice(0, 20000); if (v) set[k] = k === "website" || k === "logo" ? url(v) : v; else del.push(k); }
  if (p.social && typeof p.social === "object") {
    set.social = {};
    for (const k of SOC) if (k in p.social) { const u = url(p.social[k]); if (u) set.social[k] = u; else del.push("social." + k); }
  }
  if ("email" in p) set.email = emails(Array.isArray(p.email) ? p.email.join("\n") : p.email);
  if ("sponsors" in p) set.sponsors = (Array.isArray(p.sponsors) ? p.sponsors : lines(p.sponsors)).map(clean).filter(Boolean).slice(0, 200);
  if ("photos" in p) set.photos = (Array.isArray(p.photos) ? p.photos : lines(p.photos)).map(url).filter(Boolean).slice(0, 40);
  if ("aiPending" in p) { if (p.aiPending) set.aiPending = 1; else del.push("aiPending"); }
  return locked(async () => {
    const a = await readArchive();
    const k = String(n);
    let r = Object.assign({}, a.teams[k] || { number: n });
    for (const [f, v] of Object.entries(set)) r[f] = f === "social" ? Object.assign({}, r.social || {}, v) : v;
    for (const d of del) { if (d.startsWith("social.")) { if (r.social) delete r.social[d.slice(7)]; } else delete r[d]; }
    // Bilerek silinen alan dunya listesindeki tohum/TBA degerini de gizlesin
    r.cleared = [...new Set([...(r.cleared || []).filter((f) => !(f in set) && !(f.startsWith("social.") && set.social && set.social[f.slice(7)])), ...del])];
    if (!r.cleared.length) delete r.cleared;
    r.number = n; r.editedAt = new Date().toISOString(); r.by = by || "admin";
    a.teams[k] = prune(r); a.teams[k].number = n;
    await writeArchive(a);
    return a.teams[k];
  });
}

// ---------- Sunucu botu ----------
const UA = "Mozilla/5.0 (compatible; BumperOSINT/1.0; +https://bumpermedia.online)";
const SOCRE = {
  instagram: /^https?:\/\/(www\.)?instagram\.com\/(?!p\/|reel\/|explore\/|accounts\/|stories\/)([A-Za-z0-9_.]{2,30})\/?/i,
  youtube: /^https?:\/\/(www\.|m\.)?youtube\.com\/(@[\w.-]+|c\/[\w.-]+|channel\/[\w-]+|user\/[\w.-]+)/i,
  facebook: /^https?:\/\/(www\.|m\.)?facebook\.com\/(?!sharer|share|dialog|plugins|tr\b)([\w.-]{2,})/i,
  x: /^https?:\/\/(www\.)?(twitter|x)\.com\/(?!share|intent|home)(\w{1,15})\/?$/i,
  github: /^https?:\/\/(www\.)?github\.com\/([\w-]{1,39})\/?$/i,
  tiktok: /^https?:\/\/(www\.)?tiktok\.com\/@[\w.]+/i,
  linkedin: /^https?:\/\/([a-z]{2,3}\.)?linkedin\.com\/(company|school|in)\/[\w-]+/i,
};
const decodeEnt = (s) => String(s || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (m, d) => { try { return String.fromCodePoint(+d); } catch (e) { return m; } });

async function getPage(u, ms) {
  const r = await fetch(u, { headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml" }, redirect: "follow", signal: AbortSignal.timeout(ms || 9000) });
  const ct = String(r.headers.get("content-type") || "");
  if (!r.ok || !/html|xml|text\/plain/i.test(ct)) return { ok: false, status: r.status, url: r.url };
  const html = (await r.text()).slice(0, 1500000);
  return { ok: true, status: r.status, url: r.url || u, html };
}

// cek.js'in sunucu karsiligi: linkler, sosyal hesaplar, e-posta, logo/fotolar, footer, sayfa metni
function extract(html, base, n) {
  const abs = (h) => { try { return new URL(decodeEnt(h), base).href; } catch (e) { return ""; } };
  const links = [], seen = new Set();
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#][^"']*)["']/gi)) { const u = abs(m[1]); if (/^(https?|mailto):/i.test(u) && !seen.has(u) && links.length < 400) { seen.add(u); links.push(u); } }
  const social = {};
  for (const u of links) for (const [k, re] of Object.entries(SOCRE)) if (!social[k] && re.test(u)) social[k] = u.split("?")[0].replace(/\/$/, "");
  const em = emails(links.filter((u) => /^mailto:/i.test(u)).map((u) => u.slice(7).split("?")[0]).join("\n") + "\n" + html.replace(/<[^>]+>/g, " ").slice(0, 300000));
  const meta = (p) => { const m = new RegExp('<meta[^>]+(?:name|property)\\s*=\\s*["\']' + p + '["\'][^>]*content\\s*=\\s*["\']([^"\']*)', "i").exec(html) || new RegExp('<meta[^>]+content\\s*=\\s*["\']([^"\']*)["\'][^>]*(?:name|property)\\s*=\\s*["\']' + p + '["\']', "i").exec(html); return m ? decodeEnt(m[1]).trim() : ""; };
  const imgs = [];
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0], s = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(tag) || /\bdata-src\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (!s) continue; const u = abs(s[1]); if (!/^https:/i.test(u) || u.length > 500) continue;
    imgs.push({ u, logo: /logo/i.test(tag), icon: /icon|sprite|pixel|spacer|badge|button|avatar|emoji/i.test(u) });
  }
  const ogi = meta("og:image"); const ogImg = ogi ? abs(ogi) : "";
  const logo = (imgs.find((x) => x.logo && !x.icon) || {}).u || "";
  const photos = [...new Set([ogImg, ...imgs.filter((x) => !x.logo && !x.icon && /\.(jpe?g|webp|png)(\?|$)/i.test(x.u)).map((x) => x.u)].filter(Boolean))].slice(0, 12);
  const title = decodeEnt((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || "").replace(/\s+/g, " ").trim();
  const strip = (h) => decodeEnt(h.replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr|section|footer|header)>/gi, "\n").replace(/<[^>]+>/g, " ")).replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  const foot = (/<footer[\s\S]*?<\/footer>/i.exec(html) || [""])[0];
  const text = strip(html).slice(0, 20000);
  return { title, description: meta("description") || meta("og:description"), social, email: em.slice(0, 10), logo, photos, footer: strip(foot).slice(0, 1500), text, links, mentionsTeam: n ? new RegExp("\\b" + n + "\\b").test(text) : false };
}

async function wayback(site) {
  try {
    const r = await fetch("https://archive.org/wayback/available?url=" + encodeURIComponent(site), { signal: AbortSignal.timeout(8000) });
    const j = await r.json();
    const s = j && j.archived_snapshots && j.archived_snapshots.closest;
    return s && s.available && s.url ? s.url.replace(/^http:/, "https:") : null;
  } catch (e) { return null; }
}

// Istege bagli arama: BRAVE_SEARCH_API_KEY varsa sitesi/Instagram'i olmayan takim icin aranir
const DIS = /(thebluealliance|statbotics|firstinspires|frc-events|chiefdelphi|wikipedia|facebook\.com|instagram\.com|twitter\.com|x\.com|youtube\.com|linkedin\.com|tiktok\.com|github\.com|google\.|bing\.|yahoo\.|duckduckgo|reddit\.com|frcteams|vexrobotics|firstroboticscanada|bumpermedia)/i;
async function search(q) {
  const key = process.env.BRAVE_SEARCH_API_KEY;
  if (!key) return null;
  try {
    const r = await fetch("https://api.search.brave.com/res/v1/web/search?count=10&q=" + encodeURIComponent(q), { headers: { "X-Subscription-Token": key, Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const j = await r.json();
    return ((j.web && j.web.results) || []).map((x) => ({ url: x.url, title: decodeEnt(x.title || "").replace(/<[^>]+>/g, ""), desc: decodeEnt(x.description || "").replace(/<[^>]+>/g, "") }));
  } catch (e) { return null; }
}

async function aiRead(n, name, text) {
  const LLM = require("./_llm");
  const sys = "FRC takım web sitesinden alınmış metni oku. Sadece metinde açıkça yazanları kullan, uydurma. Yalnızca JSON döndür: {\"about\":\"Türkçe 2-4 cümle takım tanıtımı\",\"sponsors\":[\"...\"],\"awards\":[\"yıl ödül\"],\"contact\":\"adres/telefon gibi iletişim bilgisi\",\"email\":[\"...\"],\"isTeamSite\":true/false}. Metin bu takıma ait değilse isTeamSite false ve diğer alanlar boş olsun.";
  const r = await LLM.chat({ messages: [{ role: "system", content: sys }, { role: "user", content: "Takım: #" + n + " " + (name || "") + "\n\n" + text.slice(0, 12000) }], temperature: 0.1, max_tokens: 900 }, { budgetMs: 25000 });
  if (r.status !== 200) return { error: (r.json && r.json.error && (r.json.error.message || r.json.error)) || "HTTP " + r.status };
  try {
    const c = r.json.choices[0].message.content;
    const t = String(c), j = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
    return { data: j, provider: r.json.provider };
  } catch (e) { return { error: "Yapay zeka cevabı okunamadı" }; }
}

async function scan(n, opts) {
  opts = opts || {};
  n = parseInt(n, 10);
  if (!(n > 0)) throw new Error("Geçersiz takım");
  const t0 = Date.now(), budget = opts.budgetMs || 45000, log = [];
  const left = () => budget - (Date.now() - t0);
  const T = require("./_tba");
  const d = await W().data();
  const cur = d.byNumber.get(n) || { number: n, social: {} };
  const patch = { social: {} }, site = { text: "", links: [] };
  let name = cur.name || "";

  // 1) TBA
  try {
    const [tm, so] = await Promise.all([T.tba("/team/frc" + n, 3600000), T.tba("/team/frc" + n + "/social_media", 86400000).catch(() => null)]);
    if (tm) {
      name = tm.nickname || name;
      for (const [k, v] of [["name", tm.nickname], ["school", tm.school_name], ["city", tm.city], ["state", tm.state_prov], ["country", tm.country]]) if (v && !cur[k]) patch[k] = v;
      if (tm.website && !cur.website) patch.website = url(tm.website);
      if (tm.rookie_year && !cur.rookieYear) patch.rookieYear = tm.rookie_year;
    }
    Object.assign(patch.social, T.social(so || []));
    log.push("TBA ✓");
  } catch (e) { log.push("TBA ✗"); }

  // 2) Arama (sitesi/Instagram'i yoksa ve anahtar varsa)
  let website = patch.website || cur.website || "";
  if ((!website || !(cur.social.instagram || patch.social.instagram)) && left() > 25000) {
    const res = await search('FRC team ' + n + ' "' + (name || n) + '" robotics');
    if (res) {
      const nm = String(name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      for (const x of res) {
        const u = x.url, hay = (x.title + " " + x.desc).toLowerCase();
        const ours = new RegExp("\\b" + n + "\\b").test(hay + " " + u) || (nm.length > 3 && u.toLowerCase().replace(/[^a-z0-9]/g, "").includes(nm));
        if (!ours) continue;
        if (!patch.social.instagram && !cur.social.instagram && SOCRE.instagram.test(u)) patch.social.instagram = u.split("?")[0];
        else if (!website && !DIS.test(u)) { website = u; patch.website = u; }
      }
      log.push("Arama ✓");
    } else if (process.env.BRAVE_SEARCH_API_KEY) log.push("Arama ✗");
  }

  // 3) Site (kapaliysa Wayback)
  let page = null, via = "";
  if (website && left() > 15000) {
    try { const p = await getPage(website, 9000); if (p.ok) { page = p; via = "site"; } } catch (e) {}
    if (!page) {
      patch.siteDown = 1;
      const wb = left() > 12000 ? await wayback(website) : null;
      if (wb) { try { const p = await getPage(wb, 10000); if (p.ok) { page = p; via = "wayback"; patch.archive = [wb]; } } catch (e) {} }
      if (!wb) patch.noArchive = 1;
    } else patch.siteDown = null;
    log.push(via === "site" ? "Site ✓" : via === "wayback" ? "Site kapalı · Wayback ✓" : "Site açılmadı");
  }
  if (page) {
    const x = extract(page.html, page.url, n);
    for (const [k, v] of Object.entries(x.social)) if (!cur.social[k]) patch.social[k] = v;
    if (x.email.length) patch.email = x.email;
    if (x.logo && !cur.logo) patch.logo = x.logo;
    if (x.photos.length && !(cur.photos && cur.photos.length)) patch.photos = x.photos;
    if (x.footer && !cur.contactText) patch.contactText = x.footer;
    site.text = [x.title, x.description, x.text].filter(Boolean).join("\n").slice(0, 60000);
    site.links = x.links;
    // 4) Yapay zeka: sitedeki metinden tanitim, sponsor, odul, iletisim
    if (site.text.length > 200 && left() > 8000) {
      const ai = await aiRead(n, name, site.text);
      if (ai.data && ai.data.isTeamSite !== false) {
        const j = ai.data;
        if (j.about && !cur.about) patch.about = clean(j.about).slice(0, 2000);
        if (Array.isArray(j.sponsors) && j.sponsors.length && !(cur.sponsors && cur.sponsors.length)) patch.sponsors = j.sponsors.map(clean).filter(Boolean).slice(0, 100);
        if (Array.isArray(j.awards) && j.awards.length && !cur.awardsText) patch.awardsText = j.awards.map(clean).filter(Boolean).join("\n");
        if (j.contact && !cur.contactText) patch.contactText = clean(j.contact).slice(0, 1500);
        if (Array.isArray(j.email) && j.email.length) patch.email = emails([...(patch.email || []), ...j.email].join("\n"));
        patch.aiPending = null;
        log.push("Yapay zeka ✓ (" + ai.provider + ")");
      } else if (ai.data) log.push("Yapay zeka: site bu takıma ait değil");
      else { patch.aiPending = 1; log.push("Yapay zeka sırada: " + ai.error); }
    }
  } else if (!website) log.push("Sitesi yok");

  prune(patch.social);
  const found = !!(Object.keys(patch.social || {}).length || patch.website || patch.about || patch.email);
  patch.searchedAt = new Date().toISOString();
  patch.scan = { at: patch.searchedAt, log: log.join(" · "), found };
  if (opts.dry) return { number: n, patch, site, log };
  if (site.text || site.links.length) await W().writeBlob(siteBlob(n), { at: patch.searchedAt, text: site.text, links: site.links.slice(0, 400), via });
  await locked(async () => {
    const a = await readArchive();
    const k = String(n);
    const r = mergeRec(a.teams[k] || { number: n }, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== null)));
    for (const [f, v] of Object.entries(patch)) if (v === null) delete r[f];
    r.number = n;
    a.teams[k] = prune(r); a.teams[k].number = n;
    await writeArchive(a);
  });
  return { number: n, name, found, log, ms: Date.now() - t0 };
}

// Cron: aranmamis (once hic verisi olmayan) takimlar, sure dolana kadar
async function scanBatch(opts) {
  opts = opts || {};
  const t0 = Date.now(), budget = opts.budgetMs || 50000, done = [];
  const d = await W().data({ fresh: true });
  const queue = d.teams.filter((t) => !t.searchedAt).sort((a, b) => (W().HAS.nodata(b) - W().HAS.nodata(a)) || a.number - b.number).map((t) => t.number);
  for (const n of queue) {
    const left = budget - (Date.now() - t0);
    if (left < 20000) break;
    try { done.push(await scan(n, { budgetMs: Math.min(30000, left - 3000) })); } catch (e) { done.push({ number: n, error: e.message }); }
  }
  return { scanned: done.length, remaining: Math.max(0, queue.length - done.length), done };
}

async function siteOf(n) { return W().readBlob(siteBlob(n)); }


// ---------- Yonetici veri durumu raporu ----------
// Tamamlanma: 7 alan (site, sosyal, hakkinda, sponsor, logo, foto, iletisim). 6+ tamam, 3-5 kismi, 0-2 zayif.
const PARTS = [
  ["website", "Web sitesi", (t) => !!t.website],
  ["social", "Sosyal hesap", (t) => !!(t.social && Object.keys(t.social).length)],
  ["about", "Hakkında", (t) => !!t.about],
  ["sponsors", "Sponsorlar", (t) => !!(t.sponsors && t.sponsors.length)],
  ["logo", "Logo", (t) => !!t.logo],
  ["photos", "Fotoğraf", (t) => !!(t.photos && t.photos.length)],
  ["contact", "İletişim", (t) => !!((t.email && t.email.length) || t.contactText)],
];
const whoOf = (b) => (b === "anahtar" ? "APK" : b === "cron" ? "Bot" : b === "import" ? "Dosya" : b ? "Yönetici" : "");
let COUNTS = null;
async function blobCount(prefix) {
  const list = module.exports._list || require("@vercel/blob").list;
  let n = 0, cursor;
  for (let i = 0; i < 20; i++) {
    const r = await list({ prefix, limit: 1000, cursor });
    n += r.blobs.length;
    if (!r.hasMore) return { n, more: false };
    cursor = r.cursor;
  }
  return { n, more: true };
}
async function counts(fresh) {
  if (!fresh && COUNTS && Date.now() - COUNTS.t < 600000) return COUNTS.v;
  const v = {};
  await Promise.all([["wiki", "world/wiki/"], ["site", "world/site/"], ["media", "team-media/"]].map(async ([k, p]) => { try { v[k] = await blobCount(p); } catch (e) { v[k] = null; } }));
  COUNTS = { t: Date.now(), v };
  return v;
}
function scoreOf(t) { return PARTS.filter((p) => p[2](t)).length; }
async function report(opts) {
  const [ar, cn, d] = await Promise.all([readArchive(), counts(opts && opts.fresh), W().data().catch(() => null)]);
  const all = Object.values(ar.teams || {});
  const fields = PARTS.map(([k, label, f]) => ({ key: k, label, count: all.filter(f).length }));
  const lv = { full: 0, partial: 0, weak: 0 }, hist = new Array(PARTS.length + 1).fill(0);
  const days = {}, src = {}, countries = {};
  const day = (s) => (s ? String(s).slice(0, 10) : null);
  const since = Date.now() - 14 * 86400000;
  for (const t of all) {
    const sc = scoreOf(t); hist[sc]++;
    lv[sc >= 6 ? "full" : sc >= 3 ? "partial" : "weak"]++;
    const w = whoOf(t.by); if (w) src[w] = (src[w] || 0) + 1;
    for (const at of [t.importedAt, t.editedAt, t.searchedAt]) { if (at && Date.parse(at) > since) { const k = day(at); days[k] = (days[k] || 0) + 1; } }
    const c = t.country || "?"; countries[c] = (countries[c] || 0) + 1;
  }
  const last = (t) => Math.max(...[t.importedAt, t.editedAt, t.searchedAt].map((x) => Date.parse(x || 0) || 0));
  const row = (t) => ({ number: t.number, name: t.name || "", score: scoreOf(t), missing: PARTS.filter((p) => !p[2](t)).map((p) => p[1]), at: new Date(last(t) || 0).toISOString(), who: whoOf(t.by), aiPending: !!t.aiPending, searched: !!t.searchedAt });
  const recent = all.filter((t) => last(t) > 0).sort((a, b) => last(b) - last(a)).slice(0, 25).map(row);
  const weakest = all.slice().sort((a, b) => scoreOf(a) - scoreOf(b) || a.number - b.number).slice(0, 40).map(row);
  const st = d ? W().status(d) : null;
  return {
    at: new Date().toISOString(), updatedAt: ar.updatedAt || null, parts: PARTS.length,
    archive: { teams: all.length, searched: all.filter((t) => t.searchedAt).length, edited: all.filter((t) => t.editedAt).length, aiPending: all.filter((t) => t.aiPending).length, noArchive: all.filter((t) => t.noArchive).length },
    levels: lv, hist, fields, sources: src, days,
    countries: Object.entries(countries).sort((a, b) => b[1] - a[1]).slice(0, 12),
    blobs: cn, world: st, recent, weakest,
    keys: { archiveKey: !!(process.env.ARCHIVE_KEY && process.env.ARCHIVE_KEY.length >= 24), search: !!process.env.BRAVE_SEARCH_API_KEY, tba: !!process.env.TBA_AUTH_KEY, llm: !!(process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY || process.env.GEMINI_API_KEY) },
  };
}

module.exports = { report, scoreOf, fromArsiv, importTeams, update, scan, scanBatch, siteOf, readArchive, extract, mergeRec, BLOB_ARCHIVE, _url: url };
