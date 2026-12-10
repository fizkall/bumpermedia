// Dunya FRC takimlari tohum verisi: OSINT'in topladigi CSV'yi sunucu tarafi veri dosyalarina cevirir.
// Site sayfasina (index.html) gomulmez; /api/world ve /api/v1/world bu dosyalari ve Vercel Blob'daki
// TBA senkronunu birlestirerek sunar.
// Kullanim: node scripts/build-world-seed.cjs <liste.csv | frc-takim-arsivi.json>
// Arsiv JSON'daki gomulu logo/fotolar once: python3 -I scripts/build-world-media.py <arsiv.json>
// Cikti: api/_data/world-seed.json (takim kayitlari), api/_data/world-site.json (sitelerden toplanan ham metin ve linkler)
"use strict";
const fs = require("fs");
const path = require("path");

const file = process.argv[2];
if (!file) { console.error("Kullanim: node scripts/build-world-seed.cjs <liste.csv>"); process.exit(1); }

// RFC 4180 CSV (tirnak icinde satir sonu ve "" kacisi)
function parseCSV(text) {
  text = text.replace(/^﻿/, "");
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift();
  return rows.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] || ""])));
}

const clean = (s) => String(s || "").replace(/^'(?==)/, "").replace(/\r/g, "").trim();
// Not eklenmis alanlardan da ("http://x.com (site kapanmis)") ilk linki alir
const url = (s) => { s = clean(s); if (!s) return ""; const m = s.match(/https?:\/\/[^\s"'<>()]+/i); if (m) return m[0]; s = s.split(/\s/)[0]; return /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/[^\s"'<>]*)?$/i.test(s) ? "https://" + s : ""; };
const lines = (s) => clean(s).split("\n").map((x) => x.trim()).filter(Boolean);
const emails = (s) => [...new Set((clean(s).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []).map((x) => x.toLowerCase()))];
// "Kaynaklar:\n..." gibi basligi atar
const body = (s) => clean(s).replace(/^(Kaynaklar|Sayfanın altı|Görseller|Linkler):\s*/i, "").trim();

const raw = fs.readFileSync(file, "utf8");
// JSON arsiv ({tur:"frc-takim-arsivi", takimlar:[...]}) CSV ile ayni alan adlarini kullanir
const rows = /^\s*[\[{]/.test(raw) ? (JSON.parse(raw).takimlar || []).map((t) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, typeof v === "string" || typeof v === "number" ? String(v) : v]))) : parseCSV(raw);
let MEDIA = {};
try { MEDIA = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "api", "_data", "world-media.json"), "utf8")); } catch (e) {}
const httpOnly = (v) => (Array.isArray(v) ? v : []).filter((x) => typeof x === "string" && /^https?:\/\/[^\s"'<>]+$/i.test(x));
const seed = [], site = {};
for (const r of rows) {
  const n = parseInt(r.no, 10);
  if (!Number.isInteger(n) || n < 1 || n > 99999) continue;
  const social = {};
  for (const [k, col] of [["instagram", "instagram"], ["youtube", "youtube"], ["x", "x"], ["facebook", "facebook"], ["tiktok", "tiktok"], ["linkedin", "linkedin"], ["github", "github"]]) {
    const u = url(r[col]); if (u) social[k] = u;
  }
  const rec = {
    number: n,
    name: clean(r.isim),
    school: clean(r.okul),
    city: clean(r.sehir), state: clean(r.eyalet), country: clean(r.ulke),
    rookieYear: parseInt(r.rookie, 10) || null,
    website: url(r.site),
    social,
    email: emails(r.eposta + "\n" + r.iletisim),
    about: clean(r.hakkinda),
    sponsors: lines(r.sponsorlar).slice(0, 200),
    awardsText: clean(r.oduller),
    contactText: body(r.iletisim),
    notes: body(r.notlar),
    accountNotes: clean(r.hesapNot),
    archive: lines(r.arsiv).filter((x) => /^https?:\/\//.test(x)),
    logo: (MEDIA[n] && MEDIA[n].logo) || url(typeof r.logo === "string" && /^https?:/i.test(r.logo) ? r.logo : ""),
    photos: [...((MEDIA[n] && MEDIA[n].photos) || []), ...httpOnly(r.fotolar)].slice(0, 40),
    source: /\.json$/i.test(file) ? "osint-arsiv" : "osint-csv",
  };
  for (const k of Object.keys(rec)) { const v = rec[k]; if (v === "" || v == null || (Array.isArray(v) && !v.length) || (v && typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length)) delete rec[k]; }
  rec.number = n;
  seed.push(rec);
  const sv = clean(r.siteVeri), sl = body(r.siteLink);
  if (sv || sl) site[n] = { text: sv.slice(0, 60000), links: lines(sl).filter((x) => /^https?:\/\//.test(x)).slice(0, 400) };
}
seed.sort((a, b) => a.number - b.number);
const out = path.join(__dirname, "..", "api", "_data");
fs.writeFileSync(path.join(out, "world-seed.json"), JSON.stringify({ generatedAt: new Date().toISOString(), source: path.basename(file), teams: seed }));
fs.writeFileSync(path.join(out, "world-site.json"), JSON.stringify(site));
console.log(seed.length + " takim, " + Object.keys(site).length + " site metni yazildi");
