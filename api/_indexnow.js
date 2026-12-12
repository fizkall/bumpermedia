// IndexNow: yeni/guncellenen haber adreslerini Bing, Yandex, Seznam, Naver'e aninda bildirir.
// Anahtar herkese acik olmak zorunda (dogrulama dosyasi sitenin kokunde: /<anahtar>.txt); gizli bilgi degildir.
const SITE = "https://bumpermedia.online", HOST = "bumpermedia.online";
const KEY = process.env.INDEXNOW_KEY || "801265718382bebb56de29162ca25c5b";
const LAST = new Map(); // ayni adresi 10 dk icinde tekrar bildirme

async function submit(urls, o) {
  o = o || {};
  const now = Date.now();
  const list = [...new Set((urls || []).map(String).filter((u) => u.startsWith(SITE + "/")))]
    .filter((u) => o.force || !(LAST.get(u) > now - 600e3)).slice(0, 10000);
  if (!list.length) return { ok: true, sent: 0 };
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), o.timeoutMs || 4000);
  try {
    const r = await fetch("https://api.indexnow.org/indexnow", { method: "POST", signal: ctl.signal,
      headers: { "Content-Type": "application/json; charset=utf-8", "User-Agent": "BumperMedia-IndexNow/1.0" },
      body: JSON.stringify({ host: HOST, key: KEY, keyLocation: SITE + "/" + KEY + ".txt", urlList: list }) });
    if (r.status === 200 || r.status === 202) list.forEach((u) => LAST.set(u, now));
    return { ok: r.status === 200 || r.status === 202, status: r.status, sent: list.length };
  } catch (e) { return { ok: false, error: String(e.message || e).slice(0, 120), sent: 0 }; }
  finally { clearTimeout(t); }
}
// Haber eklendiginde: haberin sayfasi + liste + RSS + haber site haritasi
function news(pages, o) { return submit([].concat(pages || [], [SITE + "/haberler", SITE + "/haberler/rss.xml", SITE + "/news-sitemap.xml"]), o); }
module.exports = { submit, news, KEY };
