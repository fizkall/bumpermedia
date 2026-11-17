// Bumper OSINT verisini index.html icinden cikarip /api/teams icin JSON dosyalarina yazar.
// Kullanim: node scripts/build-osint-api-data.cjs   (index.html'deki OSINT verisi degisince yeniden calistir)
// Cikti: api/_data/osint-teams.json (takim bilgileri), api/_data/osint-logos.json (logolar, data URL)
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");

// OSINT alt uygulamasi index.html'de JSON metni olarak duruyor.
const tag = html.indexOf('id="osint-src-data"');
if (tag < 0) throw new Error("osint-src-data bulunamadi");
const start = html.indexOf(">", tag) + 1;
const end = html.indexOf("</script>", start);
const src = JSON.parse(html.slice(start, end).trim()).replace(/<@@/g, "<");

// Kod calistirmadan, sadece veri literalini ayikla ve JSON5 benzeri nesneyi guvenli sekilde coz.
function literal(re) {
  const m = re.exec(src);
  if (!m) throw new Error("bulunamadi: " + re);
  const i = m.index + m[0].length - 1;
  let depth = 0, quote = null;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (quote) { if (c === "\\") { j++; continue; } if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
    if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") { depth--; if (depth === 0) return src.slice(i, j + 1); }
  }
  throw new Error("kapanmayan literal: " + re);
}
// Literal sadece veri iceriyor (kendi repomuzun icerigi); ayri bir baglamda degerlendir.
const vm = require("vm");
const val = (re) => vm.runInNewContext("(" + literal(re) + ")", Object.create(null), { timeout: 5000 });

const D = val(/const D=\[/);
const BIL = val(/\bBIL=\{(?=\d)/);
const LG = val(/\bLG=\{(?=\d)/);

const S = (x) => (typeof x === "string" ? x.trim() : "");
const arr = (x) => (Array.isArray(x) ? x : x == null || x === "" ? [] : [x]);
const uniq = (a) => [...new Set(a.map(S).filter(Boolean))];
const NET = { ig: "instagram", yt: "youtube", fb: "facebook", x: "x", li: "linkedin", gh: "github", tt: "tiktok", lt: "linktree" };
const pairs = (a) => arr(a).filter(Array.isArray).map(([year, name]) => ({ year: Number(year) || null, name: S(name) })).filter((p) => p.name);

const teams = D.map((t) => {
  const b = BIL[t.n] || {};
  const tba = t.tba || {};
  const social = {};
  for (const src of [b.acc, tba.s, t.ekl && t.ekl.s]) {
    for (const [k, v] of Object.entries(src || {})) if (S(v) && /^https?:\/\//i.test(S(v))) social[NET[k] || k] = S(v);
  }
  const geo = Array.isArray(t.geo) && isFinite(t.geo[0]) && isFinite(t.geo[1]) ? { lat: t.geo[0], lng: t.geo[1] } : null;
  return {
    number: t.n,
    name: S(b.ad) || S(t.name),
    city: S(t.city),
    province: S(t.prov),
    provinceCode: S(t.il),
    country: "Türkiye",
    school: S(t.school),
    organization: S(t.org),
    sponsors: uniq([...arr(t.spons), ...arr(b.spo)]),
    rookieYear: Number(b.kur || t.kur || tba.r) || null,
    seasons: arr(tba.y).map(Number).filter(Boolean),
    summary: S(b.ozet),
    mission: S(b.mis),
    vision: S(b.viz),
    achievements: uniq(arr(b.bas)),
    awards: pairs(tba.a),
    robots: pairs(tba.b),
    events: Number(tba.e) || 0,
    website: S(tba.w) || S(arr(b.web)[0]) || S(t.ekl && t.ekl.w),
    social,
    email: uniq([S(t.mail), ...arr(b.mail)]),
    phone: uniq(arr(b.tel)),
    needs: S(t.need),
    offers: S(t.offer),
    news: arr(t.hab).map((h) => ({ title: S(h.t), source: S(h.s), url: S(h.u), date: S(h.d) })).filter((h) => h.title && /^https?:\/\//.test(h.url)),
    location: geo,
    hasLogo: typeof LG[t.n] === "string" && LG[t.n].startsWith("data:image/"),
  };
}).sort((a, b) => a.number - b.number);

const logos = {};
for (const [n, v] of Object.entries(LG)) if (typeof v === "string" && /^data:image\/(png|jpe?g|webp|gif);base64,/.test(v)) logos[n] = v;

const out = path.join(ROOT, "api", "_data");
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "osint-teams.json"), JSON.stringify({ generatedAt: new Date().toISOString(), teams }));
fs.writeFileSync(path.join(out, "osint-logos.json"), JSON.stringify(logos));
console.log(teams.length + " takim, " + Object.keys(logos).length + " logo yazildi");
