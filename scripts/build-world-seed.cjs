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

const A = require("../api/_archive.js"); // alan eslemesi sunucudaki arsiv aktarimiyla ayni

const raw = fs.readFileSync(file, "utf8");
// JSON arsiv ({tur:"frc-takim-arsivi", takimlar:[...]}) CSV ile ayni alan adlarini kullanir
const rows = /^\s*[\[{]/.test(raw) ? (JSON.parse(raw).takimlar || []).map((t) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, typeof v === "string" || typeof v === "number" ? String(v) : v]))) : parseCSV(raw);
let MEDIA = {};
try { MEDIA = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "api", "_data", "world-media.json"), "utf8")); } catch (e) {}
const seed = [], site = {};
for (const r of rows) {
  const c = A.fromArsiv(r, MEDIA[parseInt(r.no, 10)]);
  if (!c) continue;
  c.rec.source = /\.json$/i.test(file) ? "osint-arsiv" : "osint-csv";
  seed.push(c.rec);
  if (c.site) site[c.rec.number] = c.site;
}
seed.sort((a, b) => a.number - b.number);
const out = path.join(__dirname, "..", "api", "_data");
fs.writeFileSync(path.join(out, "world-seed.json"), JSON.stringify({ generatedAt: new Date().toISOString(), source: path.basename(file), teams: seed }));
fs.writeFileSync(path.join(out, "world-site.json"), JSON.stringify(site));
console.log(seed.length + " takim, " + Object.keys(site).length + " site metni yazildi");
