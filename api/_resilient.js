// Dayaniklilik katmani: dis kaynak (TBA, Statbotics) coktugunde bile veri donsun.
// - Basarili yanitlarin son kopyasi R2'ye yazilir (yol basina en fazla 6 saatte bir).
// - Kaynak hata verirse once bellekteki, sonra R2'deki son kopya doner; kopya "stale" olarak isaretlenir.
// - Yol normallestirme: "frc254", " 254 ", "Team%20254" gibi girdiler duzeltilir.
"use strict";

const crypto = require("crypto");

const STALE = new WeakMap(); // nesne -> kopyanin alindigi zaman (ms)
const SAVED = new Map();     // ns+yol -> son R2 yazma zamani
const SAVE_EVERY = 6 * 3600000;
const MAX_SAVE = 1500000;

let S = null;
function store() { if (S === null) { try { S = require("./_store"); if (!S.enabled || !S.enabled()) S = false; } catch (e) { S = false; } } return S || null; }
const keyOf = (ns, path) => "cache/" + ns + "/" + crypto.createHash("sha1").update(String(path)).digest("hex") + ".json";

function copy(v) { return Array.isArray(v) ? v.slice() : v && typeof v === "object" ? Object.assign({}, v) : v; }
function markStale(v, at) {
  if (!v || typeof v !== "object") return v;
  const c = copy(v);
  STALE.set(c, at || Date.now());
  return c;
}
function staleAt(v) { return v && typeof v === "object" ? STALE.get(v) || null : null; }

function save(ns, path, v) {
  const s = store();
  if (!s || v == null || typeof v !== "object") return;
  const k = ns + "|" + path;
  if (Date.now() - (SAVED.get(k) || 0) < SAVE_EVERY) return;
  let txt;
  try { txt = JSON.stringify(v); } catch (e) { return; }
  if (txt.length > MAX_SAVE) return;
  SAVED.set(k, Date.now());
  if (SAVED.size > 6000) SAVED.clear();
  Promise.resolve().then(() => s.putJson(keyOf(ns, path), { at: Date.now(), path, v })).catch(() => {});
}

async function load(ns, path, ms) {
  const s = store();
  if (!s) return null;
  try {
    const j = await Promise.race([s.getJson(keyOf(ns, path)).catch(() => null), new Promise((r) => setTimeout(() => r(null), ms || 3000))]);
    if (j && j.v != null && typeof j.v === "object") return markStale(j.v, j.at);
  } catch (e) {}
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// API yolu: segmentleri temizler. "frc254" -> "254", bosluklar ve buyuk harfli etkinlik anahtarlari duzelir.
function normPath(p) {
  let s = String(p == null ? "" : p);
  try { s = decodeURIComponent(s); } catch (e) {}
  return s.split("/").map((x) => x.trim()).filter(Boolean).map((x) => {
    const t = /^(?:frc|team|takim|takım)[\s_-]*(\d{1,5})$/i.exec(x) || /^#(\d{1,5})$/.exec(x);
    if (t) return t[1];
    if (/^\d{4}[a-z0-9]{2,16}$/i.test(x)) return x.toLowerCase();
    return x;
  }).join("/");
}

module.exports = { save, load, markStale, staleAt, sleep, normPath };
