// Takim konumu: TR takimlarinda okul koordinati hazir; digerlerinde okul/sehir adi OpenStreetMap Nominatim ile
// konuma cevrilir. Sonuclar bellekte ve Blob'da (world/geo.json, sorgu -> [lat, lon]) saklanir.
// Nominatim kurali: saniyede en fazla 1 istek, tanimlayici User-Agent; bu yuzden istekler sirali ve araliklidir.
"use strict";
const W = require("./_world");
const BLOB = "world/geo.json";
const UA = "BumperMedia/1.0 (+https://bumpermedia.online)";
let STORE = null, LOADING = null, DIRTY = 0, LAST = 0, CHAIN = Promise.resolve();

async function store() {
  if (STORE) return STORE;
  if (!LOADING) LOADING = W.readBlob(BLOB).then((v) => (STORE = (v && v.q) || {})).catch(() => (STORE = {}));
  return LOADING;
}
async function save() {
  if (!DIRTY || !process.env.BLOB_READ_WRITE_TOKEN) return;
  DIRTY = 0;
  try { await W.writeBlob(BLOB, { updatedAt: new Date().toISOString(), q: STORE }); } catch (e) {}
}
const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

// Siralı ve en az 1,1 sn arayla (Nominatim kurali)
function nominatim(q, fetchImpl) {
  const run = async () => {
    const wait = LAST + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    LAST = Date.now();
    const u = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=tr&q=" + encodeURIComponent(q);
    const r = await (fetchImpl || fetch)(u, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error("Nominatim " + r.status);
    const j = await r.json();
    return Array.isArray(j) && j[0] ? [Math.round(+j[0].lat * 1e5) / 1e5, Math.round(+j[0].lon * 1e5) / 1e5, String(j[0].display_name || "").slice(0, 200)] : null;
  };
  const p = CHAIN.then(run, run);
  CHAIN = p.catch(() => {});
  return p;
}

async function lookup(q, fetchImpl) {
  const k = norm(q);
  if (!k) return null;
  const s = await store();
  if (k in s) return s[k];
  let v = null;
  try { v = await nominatim(q, fetchImpl); } catch (e) { return undefined; } // hata: kaydetme, sonra tekrar denensin
  s[k] = v; DIRTY++;
  if (DIRTY >= 15) save(); // Blob yazma kotasi icin toplu kaydet
  return v;
}

// t: dunya kaydi. Donus: { lat, lon, precision: "school"|"city"|"country", label, source } ya da null
async function locate(t, opts) {
  opts = opts || {};
  if (!t) return null;
  const L = t.location;
  if (L && typeof L.lat === "number" && typeof (L.lng ?? L.lon) === "number") return { lat: L.lat, lon: L.lng ?? L.lon, precision: "school", label: [t.school, t.city, t.country].filter(Boolean).join(", "), source: "Bumper OSINT" };
  const place = [t.city, t.state, t.country].filter(Boolean).join(", ");
  // Hazir sehir koordinati (GeoNames): once okul aranir, bulunamazsa Nominatim'e sehir sorulmadan bu kullanilir
  let G = null; try { G = (require("./_data/world-geo.json").teams || {})[t.number] || null; } catch (e) {}
  const tries = [];
  if (t.school && t.city) tries.push(["school", t.school + ", " + [t.city, t.country].filter(Boolean).join(", ")]);
  if (t.city) tries.push(["city", place]);
  else if (t.country) tries.push(["country", t.country]);
  for (const [precision, q] of tries) {
    if (precision !== "school" && G) return { lat: G[0], lon: G[1], precision: "city", label: place, source: "GeoNames" };
    const v = await lookup(q, opts.fetch);
    if (v) return { lat: v[0], lon: v[1], precision, label: precision === "school" ? t.school + ", " + place : place, source: "OpenStreetMap Nominatim" };
  }
  return null;
}
const links = (g, t) => {
  if (!g) return null;
  const ll = g.lat + "," + g.lon, nm = encodeURIComponent([t.school || t.name, t.city, t.country].filter(Boolean).join(", "));
  return {
    directions: "https://www.google.com/maps/dir/?api=1&destination=" + ll,
    google: g.precision === "school" ? "https://www.google.com/maps/search/?api=1&query=" + ll : "https://www.google.com/maps/search/?api=1&query=" + nm,
    osm: "https://www.openstreetmap.org/?mlat=" + g.lat + "&mlon=" + g.lon + "#map=" + (g.precision === "school" ? 16 : g.precision === "city" ? 12 : 6) + "/" + g.lat + "/" + g.lon,
    apple: "https://maps.apple.com/?ll=" + ll + "&q=" + nm,
  };
};

module.exports = { locate, links, lookup, _reset: () => { STORE = null; LOADING = null; DIRTY = 0; LAST = 0; } };
