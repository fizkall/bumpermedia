// Dunya takimlari icin sehir koordinatlari (harita): GeoNames tabanli cities.json paketinden (CC-BY 4.0).
// Kullanim: node scripts/build-world-geo.cjs <cities.json paket klasoru>
// Cikti: api/_data/world-geo.json  { "<takim no>": [lat, lon] }  (TR okul konumu olan takimlar haric; onlar zaten kesin)
"use strict";
const fs = require("fs"), path = require("path");
const dir = process.argv[2];
if (!dir) { console.error("paket klasoru ver"); process.exit(1); }
const cities = JSON.parse(fs.readFileSync(path.join(dir, "cities.json"), "utf8"));
const adm = {}; for (const a of JSON.parse(fs.readFileSync(path.join(dir, "admin1.json"), "utf8"))) adm[a.code] = a.name;
const fold = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i").toLowerCase().replace(/^(saint|st\.?) /, "st ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const CC = { usa: "US", "united states": "US", canada: "CA", israel: "IL", brazil: "BR", turkiye: "TR", turkey: "TR", germany: "DE", mexico: "MX", australia: "AU", "united arab emirates": "AE", switzerland: "CH", china: "CN", "chinese taipei": "TW", taiwan: "TW", netherlands: "NL", japan: "JP", colombia: "CO", panama: "PA", romania: "RO", france: "FR", india: "IN", sweden: "SE", greece: "GR", poland: "PL", vietnam: "VN", "south korea": "KR", macedonia: "MK", "north macedonia": "MK", "sri lanka": "LK", kingdom: "GB", "united kingdom": "GB", "dominican republic": "DO", chile: "CL", paraguay: "PY", ecuador: "EC", "czech republic": "CZ", azerbaijan: "AZ", kazakhstan: "KZ", singapore: "SG", philippines: "PH", "south africa": "ZA", spain: "ES", italy: "IT", ukraine: "UA", libya: "LY", morocco: "MA", ethiopia: "ET", indonesia: "ID", croatia: "HR", bulgaria: "BG", argentina: "AR", peru: "PE", jamaica: "JM", "trinidad and tobago": "TT", belize: "BZ", "el salvador": "SV", "bosnia-herzegovina": "BA", latvia: "LV", armenia: "AM", ireland: "IE" };
const AB = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", DC: "Washington, D.C.", ON: "Ontario", QC: "Quebec", BC: "British Columbia", AB: "Alberta", MB: "Manitoba", SK: "Saskatchewan", NS: "Nova Scotia", NB: "New Brunswick", PR: "Puerto Rico" };
const stateName = (s) => AB[String(s || "").trim().toUpperCase()] || s;
const idx = new Map();
for (const c of cities) { const k = c.country + "|" + fold(c.name); if (!idx.has(k)) idx.set(k, []); idx.get(k).push(c); }
const W = require("../api/_world.js"); W.AUTO_FILL = false;
W.data().then((d) => {
  const out = {}; let hit = 0, miss = 0, skip = 0; const misses = {};
  for (const t of d.teams) {
    if (t.location && t.location.lat) { skip++; continue; }
    const cc = CC[fold(t.country)]; if (!cc || !t.city) { miss++; continue; }
    const cand = idx.get(cc + "|" + fold(t.city)) || idx.get(cc + "|" + fold(String(t.city).replace(/ (city|town|township)$/i, "")));
    if (!cand) { miss++; misses[t.country + ": " + t.city] = 1; continue; }
    const st = fold(stateName(t.state));
    const best = (st && cand.find((c) => fold(adm[c.country + "." + c.admin1]) === st || fold(adm[c.country + "." + c.admin1]).includes(st))) || (cand.length === 1 || !st ? cand[0] : null);
    if (!best) { miss++; misses[t.country + ": " + t.city + " / " + t.state] = 1; continue; }
    out[t.number] = [Math.round(+best.lat * 1e4) / 1e4, Math.round(+best.lng * 1e4) / 1e4]; hit++;
  }
  fs.writeFileSync(path.join(__dirname, "../api/_data/world-geo.json"), JSON.stringify({ source: "GeoNames (cities.json, CC-BY 4.0), şehir merkezi", generatedAt: new Date().toISOString(), teams: out }));
  console.log({ hit, miss, skip }); console.log(Object.keys(misses).slice(0, 25).join(" | "));
});
