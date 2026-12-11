// Takim logosu bulucu + Wayback Machine (web.archive.org) arsiv tarayici
//   logoFor(t)        -> takimin logosu icin yonlendirilecek adres (arsiv/seed logosu, TBA FIRST avatari, site ikonu) ya da null
//   snapshots(site)   -> sitenin arsivdeki kayitlari (ayda bir kayit)
//   snapshot(site,ts) -> o kayittaki sayfadan anlik cekilen veri (baslik, aciklama, sosyal, e-posta, logo, foto, metin, linkler)
//   live(site)        -> sitenin su anki halinden ayni veri
"use strict";
const T = require("./_tba");
const { extract } = require("./_archive");

const UA = "Mozilla/5.0 (compatible; BumperOSINT/1.0; +https://bumpermedia.online)";
const LCACHE = new Map(), WCACHE = new Map();
function cget(m, k, ttl) { const c = m.get(k); return c && Date.now() - c.t < ttl ? c : null; }
function cset(m, k, v) { if (m.size > 3000) m.clear(); m.set(k, { t: Date.now(), v }); return v; }

const hostOf = (u) => { try { const x = new URL(/^https?:/i.test(u) ? u : "https://" + u); return /^https?:$/.test(x.protocol) ? x.hostname.toLowerCase() : null; } catch (e) { return null; } };
// Ozel/yerel adreslere istek atilmaz (SSRF)
const PRIV = /^(localhost|.*\.local|.*\.internal|0\.|10\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|\[|::|fc|fd)/i;
function okSite(u) { const h = hostOf(u); return h && h.includes(".") && !PRIV.test(h) ? h : null; }

async function logoFor(t) {
  if (!t) return null;
  if (t.logo && /^(https:\/\/|\/team-media\/|\/m\/)/.test(t.logo) && !/\/api\/world\/team\/\d+\/logo/.test(t.logo)) return t.logo;
  const n = t.number;
  const c = cget(LCACHE, n, 24 * 3600000);
  if (c) return c.v;
  let url = null;
  try {
    const y = await T.currentSeason();
    for (const yr of [y, y - 1, y - 2, y - 3]) {
      const list = await T.tba("/team/frc" + n + "/media/" + yr, 24 * 3600000);
      const m = T.media(list, n, yr);
      if (m.avatar) { url = m.avatar; break; }
    }
  } catch (e) {}
  if (!url) {
    const h = t.website && okSite(t.website);
    if (h) {
      try {
        const g = "https://www.google.com/s2/favicons?sz=128&domain=" + encodeURIComponent(h);
        const r = await fetch(g, { signal: AbortSignal.timeout(5000) });
        // Google, ikon bulamazsa 404 ile varsayilan dunya ikonu dondurur
        if (r.ok && Number(r.headers.get("content-length") || 9999) > 300) url = g;
      } catch (e) {}
    }
  }
  return cset(LCACHE, n, url);
}

async function snapshots(site) {
  const h = okSite(site);
  if (!h) return { error: "Takımın web sitesi kayıtlı değil", snapshots: [] };
  const c = cget(WCACHE, "l:" + h, 12 * 3600000);
  if (c) return c.v;
  const u = "https://web.archive.org/cdx/search/cdx?url=" + encodeURIComponent(h + "/") + "&output=json&fl=timestamp,original,statuscode&filter=statuscode:200&filter=mimetype:text/html&collapse=timestamp:6&limit=600";
  const r = await fetch(u, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error("Wayback " + r.status);
  const rows = (await r.json().catch(() => [])).slice(1);
  const list = rows.map((x) => ({ ts: x[0], url: x[1], view: "https://web.archive.org/web/" + x[0] + "/" + x[1] })).filter((x) => /^\d{14}$/.test(x.ts)).reverse();
  return cset(WCACHE, "l:" + h, { host: h, count: list.length, first: list.length ? list[list.length - 1].ts : null, last: list.length ? list[0].ts : null, snapshots: list });
}

async function pageData(fetchUrl, base, n, ts) {
  const r = await fetch(fetchUrl, { headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml" }, redirect: "follow", signal: AbortSignal.timeout(15000) });
  const ct = String(r.headers.get("content-type") || "");
  if (!r.ok || !/html|xml|text\/plain/i.test(ct)) return { ok: false, status: r.status, error: "Sayfa açılmadı (HTTP " + r.status + ")" };
  const html = (await r.text()).slice(0, 1500000);
  const x = extract(html, base, n);
  // Arsivdeki gorseller arsivden yuklensin (orijinal site kapanmis olabilir)
  const img = (u) => (ts && u ? "https://web.archive.org/web/" + ts + "im_/" + u : u);
  return {
    ok: true, title: x.title, description: x.description, social: x.social, email: x.email,
    logo: img(x.logo), photos: x.photos.map(img), footer: x.footer, text: x.text.slice(0, 12000),
    links: x.links.filter((u) => !/web\.archive\.org/.test(u)).slice(0, 150), mentionsTeam: x.mentionsTeam,
  };
}

async function snapshot(site, ts, n) {
  if (!/^\d{14}$/.test(String(ts))) return { ok: false, error: "Geçersiz kayıt zamanı" };
  const h = okSite(site);
  if (!h) return { ok: false, error: "Takımın web sitesi kayıtlı değil" };
  const k = "s:" + h + ":" + ts;
  const c = cget(WCACHE, k, 7 * 24 * 3600000);
  if (c) return c.v;
  const orig = "http://" + h + "/";
  // Goreli gorsel yollari https ile cozulur (extract yalnizca https gorselleri alir; arsiv im_ adresi ikisini de acar)
  const d = await pageData("https://web.archive.org/web/" + ts + "id_/" + orig, "https://" + h + "/", n, ts);
  d.ts = ts; d.view = "https://web.archive.org/web/" + ts + "/" + orig; d.source = "wayback";
  return d.ok ? cset(WCACHE, k, d) : d;
}

async function live(site, n) {
  const h = okSite(site);
  if (!h) return { ok: false, error: "Takımın web sitesi kayıtlı değil" };
  const u = /^https?:/i.test(site) ? site : "https://" + site;
  let d;
  try { d = await pageData(u, u, n, null); } catch (e) { d = { ok: false, error: "Site açılmadı: " + (e.name === "TimeoutError" ? "zaman aşımı" : e.message) }; }
  d.url = u; d.source = "live"; d.at = new Date().toISOString();
  return d;
}

module.exports = { logoFor, snapshots, snapshot, live, okSite };
