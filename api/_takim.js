// Ayri takim wiki sayfasi: /takim/{n}
// Sunucuda uretilir. Takimin tum verisi + yapay zekanin duzeltip ayikladigi metinler (ilk acilista uretilir,
// Blob'a kaydedilir) + Wayback Machine'den sitenin eski halleri ve anlik veri cekme.
"use strict";
const P = require("./_panel");
const TK_PANEL = `:root:not(#_){--ser:Inter,system-ui,sans-serif}
.wrap{max-width:1240px!important;gap:24px!important}
nav.toc{background:var(--p-surf);border:1px solid var(--p-line);border-radius:18px;padding:14px 12px}
nav.toc h4{text-transform:uppercase;letter-spacing:.08em;font-size:.72rem;color:var(--p-mute)}
nav.toc ol{list-style:none;padding:0!important}nav.toc li a{display:block;padding:5px 10px;border-radius:9px;color:var(--p-mute)}nav.toc li a:hover{background:var(--p-hov);color:var(--p-ink)}
.tkh{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:4px 0 10px}.tkh .plate{font-size:1rem;padding:5px 11px}
.tkb{font-size:.8rem;color:var(--p-mute)!important;border:1px solid var(--p-line);border-radius:999px;padding:4px 11px;text-decoration:none}.tkb:hover{color:var(--p-g)!important;border-color:var(--p-g)}
.ib{background:var(--p-surf)!important;border:1px solid var(--p-line)!important;border-radius:22px!important;padding:10px!important;overflow:hidden}
.ibh{background:var(--p-plate)!important;color:#FFB800!important;border-radius:14px;margin:0 0 10px!important}
.ibi{border-radius:14px}.ibl img{border-radius:16px!important}
.ib th{color:var(--p-mute);font-weight:600;font-size:.82rem}.ib th,.ib td{border-top:1px solid var(--p-line)!important}
.qb{border-radius:999px!important;border:1px solid var(--p-line)!important;background:var(--p-surf)!important;color:var(--p-ink)!important;padding:5px 13px!important}
.qb:hover{border-color:var(--p-g)!important;color:var(--p-g)!important}.qb.on,.qb.pri{background:var(--p-g)!important;color:#111!important;border-color:var(--p-g)!important}
section{background:var(--p-surf);border:1px solid var(--p-line);border-radius:20px;padding:4px 20px 14px;margin:14px 0;overflow:hidden}
:root:not([data-mode=light]) .map .leaflet-tile-pane{filter:invert(1) hue-rotate(180deg) brightness(.82) contrast(.92)}
section h2{margin:16px 0 8px!important}
.map{border-radius:18px!important;border-color:var(--p-line)!important}
.ct{border-collapse:separate;border-spacing:0;border:1px solid var(--p-line);border-radius:12px;overflow:hidden}.ct th{background:var(--p-hov);color:var(--p-mute);font-size:.76rem;text-transform:uppercase;letter-spacing:.04em;border-bottom:0!important}.ct tr:nth-child(odd) td{background:transparent!important}.ct td{border-top:1px solid var(--p-line)!important}
.hubsc{border-radius:16px;border-color:var(--p-line)!important}.hubbar{border-radius:999px;overflow:hidden}.hubbar i{background:linear-gradient(90deg,var(--p-amber),var(--p-g))!important;border-radius:999px}
.ph img{border-radius:12px!important}.bg,.sc{border-radius:999px!important}
.ai{border-left-color:var(--p-g)!important}
@media (max-width:820px){section{padding:2px 14px 12px}}`;

const W = require("./_world");
const WK = require("./_wiki");

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safe = (u) => /^https?:\/\/[^\s"'<>]+$/i.test(String(u || ""));
const para = (s) => esc(s).split(/\n{2,}/).map((p) => "<p>" + p.replace(/\n/g, "<br>") + "</p>").join("");
const SOC = { instagram: "Instagram", youtube: "YouTube", facebook: "Facebook", x: "X (Twitter)", github: "GitHub", tiktok: "TikTok", linkedin: "LinkedIn" };
const lk = (u, x) => '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + (x || esc(String(u).replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "").slice(0, 50))) + "</a>";

const hits = new Map();
function limited(k, max) {
  const now = Date.now();
  if (hits.size > 10000) hits.clear();
  const h = hits.get(k);
  if (!h || now - h.t > 60000) { hits.set(k, { t: now, c: 1 }); return false; }
  return ++h.c > max;
}

// Okul adi + gosterge etiketleri (her birinde kaynak ve yil). Gostergeler yalnizca ayni kapsamda karsilastirilir.
function schoolHtml(t, s) {
  const nm = esc((s && s.name) || t.school || "");
  if (!s) return nm;
  const fmt = (v, d) => Number(v).toLocaleString("tr-TR", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  const chip = (txt, title, grey) => `<span class="sc${grey ? " g" : ""}"${title ? ` title="${esc(title)}"` : ""}>${esc(txt)}</span>`;
  const I = (k) => (s.indicators || []).find((i) => i.key === k);
  const st = s.match && s.match.status, C = [];
  if (s.type && st !== "nodata") C.push(chip(s.type));
  const g = I("grad_rate"); if (g) { C.push(chip("Mezuniyet %" + fmt(g.value) + " (" + g.source + " " + g.year + ")")); if (g.percentile != null) C.push(chip("Eyalet içi %" + g.percentile + ". dilim", g.scopeSize + " lise arasında")); }
  if (s.enrollment) C.push(chip(fmt(s.enrollment) + " öğrenci (NCES CCD)"));
  const f = I("frl_pct"); if (f) C.push(chip("Ücretsiz/indirimli öğle %" + fmt(f.value) + " (" + f.source + " " + f.year + ")"));
  const hi = I("lgs_max"), lo = I("lgs_min");
  if (hi) { C.push(chip("LGS taban " + fmt(hi.value, 2) + " (" + hi.year + ")", "LGS " + hi.year)); if (hi.percentile != null) C.push(chip("Türkiye geneli %" + hi.percentile + ". dilim", hi.scopeSize + " okul arasında")); if (lo && lo.value !== hi.value) C.push(chip("en düşük " + fmt(lo.value, 2))); }
  const GREY = { private: "Özel okul – gösterge yok", org: "Okul dışı kurum", multi: "Birleşik takım", none: "Okul bilgisi yok", nodata: t.country === "Canada" ? "Okul verisi henüz yok" : "Okul verisi yok" };
  if (GREY[st] && !(s.indicators || []).length) C.push(chip(GREY[st], s.note || "", true));
  if (st === "review") C.push(`<span class="sc w" title="Otomatik eşleşme, henüz onaylanmadı">doğrulanmadı</span><button type="button" class="sch-ok" data-id="${esc(s.id || "")}" style="display:none">Bu okul mu? ✓</button>`);
  const src = s.attribution ? `<br><small class="mu">${esc(s.attribution)}</small>` : "";
  return nm + (s.sourceName && s.name && s.sourceName !== s.name ? ` <small class="mu">(${esc(s.sourceName)})</small>` : "") + (C.length ? `<div class="scs">${C.join("")}</div>` : "") + src;
}

function page(t, w, kb) {
  const n = t.number, nm = esc(t.name || "Team " + n), L = [t.city, t.state].filter(Boolean).join(", "), Lc = [L, t.country].filter(Boolean).join(", ");
  const A = t.awards || [], Y = t.yearsParticipated || [], S = t.social || {}, ai = w && w.ai;
  const tp = ((kb && kb.tbaPhotos) || []).filter((p) => safe(p.url));
  const hid = new Set((kb && kb.hidden) || []);
  const photos = [...new Set((t.photos || []).filter((u) => /^\/(team-media|m)\//.test(u) || safe(u)).concat(tp.map((p) => p.url)))].filter((u) => !hid.has(u));
  const sponsors = ai && w.sponsors.length ? w.sponsors : t.sponsors || [];
  const R = [["Takım numarası", "<b>" + n + "</b>"]];
  const sch = kb && kb.school;
  (t.school || (sch && sch.name)) && R.push(["Okul / kurum", schoolHtml(t, sch)]);
  L && R.push(["Şehir", esc(L)]);
  t.country && R.push(["Ülke", esc(t.country)]);
  t.rookieYear && R.push(["İlk sezon", t.rookieYear]);
  t.status && R.push(["Durum", t.status === "aktif" ? "Aktif (" + (t.activeYears || []).join(", ") + ")" : "Pasif (2026 ve 2027'de katılmadı)"]);
  Y.length && R.push(["Sezon sayısı", Y.length + " (" + Math.min(...Y) + "–" + Math.max(...Y) + ")"]);
  A.length && R.push(["TBA ödülü", A.length]);
  safe(t.website) && R.push(["Web sitesi", lk(t.website)]);
  const so = Object.keys(SOC).filter((k) => safe(S[k]));
  so.length && R.push(["Sosyal medya", so.map((k) => lk(S[k], SOC[k])).join("<br>")]);
  (t.email || []).length && R.push(["E-posta", t.email.map((e) => '<a href="mailto:' + esc(e) + '">' + esc(e) + "</a>").join("<br>")]);

  let lead = ai && w.lead ? "<p>" + esc(w.lead) + "</p>" : "";
  if (!lead) {
    let p = "<b>" + n + " " + nm + "</b>, " + (Lc ? esc(Lc) + " merkezli" : "") + (t.school ? (Lc ? ", " : "") + esc(t.school) + " ile bağlantılı" : "") + " bir FIRST Robotics Competition (FRC) takımıdır.";
    t.rookieYear && (p += " İlk sezonu " + t.rookieYear + " yılıdır.");
    Y.length && (p += " The Blue Alliance kayıtlarına göre " + Y.length + " sezon yarıştı.");
    A.length && (p += " Toplam " + A.length + " ödül kazandı.");
    lead = "<p>" + p + "</p>";
  }
  const sec = [];
  const about = ai ? w.about : t.about;
  about && sec.push(["Hakkında", para(about)]);
  // TBA gibi yarisma gecmisi: yil, etkinlik, odul
  const H = kb && kb.hist;
  if (H && H.length) {
    const ys = [...new Set(H.map((e) => e.year))];
    sec.push(["Yarışma geçmişi (" + H.length + ")", '<table class="ct"><thead><tr><th>Yıl</th><th>Etkinlik</th><th>Ödüller</th></tr></thead><tbody>' + H.map((e) => '<tr><td><a href="/kaynaklar/' + e.cat + "?sezon=" + e.year + '">' + e.year + '</a></td><td><a href="/kaynaklar/' + e.cat + "/tba-" + esc(e.key) + '">' + esc(e.name) + "</a>" + (e.place ? '<br><span class="mu">' + esc(e.place) + (e.date ? " · " + esc(e.date) : "") + "</span>" : "") + "</td><td>" + e.awards.map(esc).join("<br>") + "</td></tr>").join("") + '</tbody></table><p class="mu">' + ys.length + " sezon · kaynak: The Blue Alliance</p>"]);
  }
  if (A.length) {
    const g = {};
    A.forEach((a) => (g[a.year] = g[a.year] || []).push(a));
    sec.push(["Ödüller (" + A.length + ")", Object.keys(g).sort((a, b) => b - a).map((y) => "<h3>" + y + "</h3><ul>" + g[y].map((a) => "<li>" + esc(a.name) + (a.event ? ' <span class="mu">· ' + esc(a.event) + "</span>" : "") + "</li>").join("") + "</ul>").join("")]);
  }
  const ach = ai ? w.achievements : (t.achievements || []).concat(t.awardsText ? [t.awardsText] : []);
  ach.length && sec.push(["Başarılar", "<ul>" + ach.map((x) => "<li>" + esc(x).replace(/\n/g, "<br>") + "</li>").join("") + "</ul>"]);
  photos.length && sec.push(["Fotoğraflar" + (tp.length ? " (" + tp.length + " tanesi The Blue Alliance'tan)" : ""), '<div class="ph">' + photos.slice(0, 30).map((u) => '<a href="' + esc(u) + '" target="_blank" rel="noopener"><img data-ph="' + esc(u) + '" src="' + esc(u) + '" alt="" loading="lazy" onerror="this.parentNode.remove()"></a>').join("") + "</div>"]);
  sponsors.length && sec.push(["Sponsorlar (" + sponsors.length + ")", '<ul class="cols">' + sponsors.map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul>"]);
  const LD = (kb && kb.linked) || [];
  LD.length && sec.push(["Bağlı veriler (" + LD.length + ")", LD.map((x) => '<h3><a href="' + esc(x.page) + '">' + esc(x.title) + '</a> <span class="mu">· ' + esc(x.scope_label) + (x.year ? " · " + esc(x.year) : "") + "</span></h3>"
    + (x.scores || []).map((s) => {
      const bar = s.scale !== "raw" && s.value >= 0 && s.value <= 100;
      return '<div class="hubsc"><p><b>' + esc(s.label) + ": " + esc(s.value) + esc(s.unit || "") + "</b>"
        + ' <span class="mu">· ' + esc(s.n) + " kayıt içinde " + esc(s.rank) + ". · kayıtların %" + esc(Math.round(s.percentile)) + "'inden " + (s.higher_is === "worse" ? "iyi" : "yüksek") + "</span></p>"
        + (bar ? '<div class="hubbar"><i style="width:' + Math.max(0, Math.min(100, Number(s.value) || 0)) + '%"></i></div>' : "")
        + '<details class="mu"><summary>Nasıl hesaplandı?</summary><p>Formül: <code>' + esc(s.formula) + "</code> · " + (s.scale === "minmax" ? "0–100 ölçek: en düşük kayıt 0, en yüksek 100" : s.scale === "percentile" ? "yüzdelik dilim" : "formülün ham değeri") + (s.higher_is === "worse" ? " · düşük değer daha iyi" : "") + (s.description ? "<br>" + esc(s.description) : "") + "</p></details></div>";
    }).join("")
    + '<table class="ct"><tbody>' + x.values.map((v) => {
      // ";" ile ayrilmis uzun listeler: sayi + acilir liste (mobilde tasmasin)
      const L = typeof v.value === "string" && v.value.includes(";") ? [...new Set(v.value.split(/\s*;\s*/).map((y) => y.trim()).filter(Boolean))] : null;
      const val = L && L.length > 1 ? "<details><summary>" + L.length + " kayıt</summary><ul>" + L.slice(0, 200).map((y) => "<li>" + esc(y) + "</li>").join("") + "</ul></details>"
        : safe(v.value) ? lk(v.value) : esc(typeof v.value === "boolean" ? (v.value ? "evet" : "hayır") : v.value);
      return "<tr><th>" + esc(v.label) + '</th><td style="overflow-wrap:anywhere">' + val + "</td></tr>";
    }).join("") + "</tbody></table>"
    + (x.note || x.scope !== "team" ? '<p class="mu">' + esc(x.note || "Bu veri takımı ya da okulu değil, bulunduğu bölgeyi anlatır.") + "</p>" : "")
    + (x.source ? '<p class="mu">Kaynak: ' + (safe(x.source) ? lk(x.source) : esc(x.source)) + "</p>" : "")).join("")]);
  Y.length && sec.push(["Sezonlar", "<p>" + Y.slice().sort((a, b) => a - b).join(", ") + "</p>"]);
  const contact = ai ? w.contact : t.contactText;
  contact && sec.push(["İletişim", para(contact)]);
  const notes = ai ? w.notes : [t.notes, t.accountNotes].filter(Boolean).join("\n\n");
  notes && sec.push(["Notlar", para(notes)]);
  safe(t.website) && sec.push(["Sitenin eski halleri (Wayback Machine)", '<p class="mu">Takımın web sitesinin Internet Archive kayıtları. Bir tarihe basınca o günkü sayfadan veri anlık çekilir.</p><div class="qa"><button class="qb" id="wbl">Arşiv kayıtlarını getir</button><button class="qb" id="wblive">Sitenin şu anki halinden veri çek</button></div><div id="wbo"></div><div id="wbd" aria-live="polite"></div>']);
  const hasPlace = !!(t.city || t.country || (t.location && t.location.lat));
  hasPlace && sec.push(["Konum", '<p class="mu" id="geocap">Konum aranıyor…</p><div id="bigmap" class="map" hidden></div><div class="qa" id="geob" hidden><a class="qb pri" id="g-dir" target="_blank" rel="noopener">🧭 Yol tarifi al</a><a class="qb" id="g-gm" target="_blank" rel="noopener">Google Haritalar</a><a class="qb" id="g-am" target="_blank" rel="noopener">Apple Haritalar</a><a class="qb" id="g-osm" target="_blank" rel="noopener">OpenStreetMap</a><button class="qb" id="g-me" type="button">📍 Bana uzaklığı</button><button class="qb" id="g-cp" type="button">Konumu kopyala</button></div><p class="mu" id="gdist"></p>']);
  // FRC Kaynaklari: metinde gecen kaynak adlari wiki linki olur; takimla ilgili kayitlar ayri bolumde
  if (kb && kb.L) {
    const KB = require("./_kb"), found = new Map(), used = new Set();
    for (const s of sec) if (["Hakkında", "Başarılar", "Notlar", "İletişim"].includes(s[0]) || /^Sponsorlar/.test(s[0])) s[1] = KB.linkHtml(kb.L, s[1], { used, found });
    const rel = new Map();
    for (const it of KB.forTeam(kb.L, n)) rel.set(KB.itemPath(it), { url: KB.itemPath(it), title: it.title, it });
    for (const [u, e] of found) rel.set(u, e);
    if (rel.size) sec.push(["FRC Kaynakları (" + rel.size + ")", "<ul>" + [...rel.values()].slice(0, 60).map((e) => '<li><a href="' + e.url + '">' + esc(e.title) + '</a> <span class="mu">· ' + esc((KB.CATS[e.it.category] || {}).one || "") + (e.it.year ? " " + e.it.year : "") + "</span></li>").join("") + "</ul>"]);
  }
  sec.push(["Kaynaklar", "<ul><li>" + lk("https://www.thebluealliance.com/team/" + n, "The Blue Alliance") + "</li><li>" + lk("https://www.statbotics.io/team/" + n, "Statbotics") + "</li><li>" + lk("https://frc-events.firstinspires.org/team/" + n, "FRC Events") + "</li>" + (safe(t.website) ? "<li>" + lk(t.website, "Takımın web sitesi") + "</li>" : "") + '<li><a href="/api/world/team/' + n + '">Ham veri (JSON)</a> · <a href="/api/world/team/' + n + '/wiki">Düzenlenmiş veri (JSON)</a></li></ul><p class="mu">Veri kaynakları: ' + esc((t.sources || []).join(", ")) + (ai ? " · Metinler yapay zekâ ile düzeltilip ayıklandı (" + esc(String(w.at).slice(0, 10)) + ")" : "") + " · Powered by The Blue Alliance</p>"]);

  const toc = sec.map((s, i) => '<li><a href="#s' + i + '">' + esc(s[0]) + "</a></li>").join("");
  const desc = esc((ai && w.lead) || (t.name || "") + " – FRC takım " + n + (Lc ? ", " + Lc : "")).slice(0, 300);
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${n} ${nm} – Bumper OSINT</title><meta name="description" content="${desc}"><link rel="canonical" href="https://bumpermedia.online/takim/${n}">
<meta property="og:title" content="${n} ${nm}"><meta property="og:description" content="${desc}"><meta property="og:image" content="https://bumpermedia.online/api/world/team/${n}/logo"><link rel="icon" href="/favicon.ico">
${P.MODE}
<style>.scs{margin-top:4px}.sc{display:inline-block;white-space:normal;border:1px solid var(--line);border-radius:12px;padding:0 7px;margin:2px 3px 0 0;font-size:.8em}.sc.g{color:var(--mute);background:var(--soft)}.sc.w{border-color:#c90;color:#a60}.sch-ok{font-size:.8em;margin:2px 0 0 2px;border:1px solid var(--acc);color:var(--acc);background:none;border-radius:12px;padding:0 8px;cursor:pointer}</style>
<style>:root{--bg:#fff;--surf:#f8f9fa;--ink:#202122;--mute:#54595d;--line:#a2a9b1;--soft:#eaecf0;--acc:#3366cc;--ibh:#cedff2;--ser:"Linux Libertine","Georgia","Times",serif}
@media (prefers-color-scheme:dark){:root:not([data-mode=light]){--bg:#101418;--surf:#1a1f25;--ink:#eaecf0;--mute:#a2a9b1;--line:#4a5260;--soft:#2a3038;--acc:#88a3e8;--ibh:#243a5c}}
:root[data-mode=dark]{--bg:#101418;--surf:#1a1f25;--ink:#eaecf0;--mute:#a2a9b1;--line:#4a5260;--soft:#2a3038;--acc:#88a3e8;--ibh:#243a5c;color-scheme:dark}:root[data-mode=light]{color-scheme:light}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}a{color:var(--acc)}
header{border-bottom:1px solid var(--soft);padding:10px 16px;display:flex;gap:12px;align-items:center;flex-wrap:wrap}header b{font-size:1.05rem}header a{text-decoration:none}
.wrap{max-width:1180px;margin:0 auto;padding:16px;display:grid;grid-template-columns:200px minmax(0,1fr);gap:32px}
nav.toc{position:sticky;top:12px;align-self:start;font-size:.88rem}nav.toc h4{margin:0 0 6px}nav.toc ol{margin:0;padding-left:18px}nav.toc a{text-decoration:none}
h1{font:400 2rem/1.25 var(--ser);margin:0;border-bottom:1px solid var(--line);padding-bottom:4px}h2{font:400 1.5rem/1.3 var(--ser);border-bottom:1px solid var(--line);margin:28px 0 8px;padding-bottom:3px}h3{font-size:1rem;margin:14px 0 4px}
.sub{color:var(--mute);font-size:.88rem;margin:4px 0 12px}.mu{color:var(--mute);font-size:.88rem}
.ib{float:right;width:300px;margin:0 0 16px 24px;border:1px solid var(--line);background:var(--surf);font-size:.88rem;padding:4px}
.ibh{background:var(--ibh);text-align:center;font-weight:700;font-size:1.05rem;padding:8px;margin:-4px -4px 6px}.ibl{text-align:center;padding:8px 0}.ibl img{width:110px;height:110px;object-fit:contain;background:#fff;border-radius:4px}
.ibi{display:block;width:100%;max-height:240px;object-fit:cover;margin-bottom:6px}
.ib table{width:100%;border-collapse:collapse}.ib th,.ib td{text-align:left;vertical-align:top;padding:5px 6px;border-top:1px solid var(--soft)}.ib th{width:40%}
.qa{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 12px}.qb{display:inline-block;border:1px solid var(--line);background:var(--surf);color:var(--acc);padding:4px 10px;font-size:.86rem;text-decoration:none;cursor:pointer;border-radius:2px;font-family:inherit}.qb.on{background:var(--acc);color:#fff}
.ph{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px}.ph img{width:100%;aspect-ratio:4/3;object-fit:cover;display:block;border-radius:3px}
ul.cols{columns:2 220px}.wby{margin:6px 0}.wby>div{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}#wbd{margin-top:10px}.bg{border:1px solid var(--line);border-radius:2px;padding:0 6px;font-size:.8rem}
.map{width:100%;height:320px;border:1px solid var(--line);border-radius:4px;background:var(--soft);z-index:0}.map.mini{height:170px;cursor:pointer}.ibm{border-top:1px solid var(--soft);padding-top:6px;margin-top:4px}.qb.pri{background:var(--acc);color:#fff;border-color:var(--acc)}.leaflet-container{font:inherit}
.hubsc{border:1px solid var(--soft);background:var(--surf);padding:6px 10px;margin:6px 0}.hubsc p{margin:2px 0}.hubbar{height:6px;background:var(--soft);margin:4px 0}.hubbar i{display:block;height:100%;background:var(--acc)}.ct{width:100%;border-collapse:collapse;font-size:.92rem}.ct th{text-align:left;border-bottom:2px solid var(--line);padding:6px}.ct td{padding:6px;border-top:1px solid var(--soft);vertical-align:top}.ct tr:nth-child(odd) td{background:var(--surf)}.ct td:first-child{width:56px}
.ai{border-left:3px solid var(--acc);padding:2px 10px;font-size:.84rem;color:var(--mute);margin:8px 0}
@media (max-width:820px){.wrap{grid-template-columns:1fr;gap:0}nav.toc{position:static;border:1px solid var(--soft);padding:10px 14px;margin-bottom:16px;background:var(--surf)}.ib{float:none;width:100%;margin:0 0 16px}}</style>${P.style({ "--bg": "bg", "--surf": "surf", "--ink": "ink", "--mute": "mute", "--line": "line", "--soft": "hov", "--acc": "g", "--ibh": "plate" }, TK_PANEL)}</head>
<body>${P.topbar("takimlar", { action: "/takimlar", ph: "Takım ara" })}
<div class="wrap"><nav class="toc" aria-label="İçindekiler"><h4>İçindekiler</h4><ol>${toc}</ol></nav>
<main><div class="tkh"><span class="plate">${n}</span><a class="tkb" href="/#/osint/${n}">Bumper OSINT'te aç</a><a class="tkb" href="/takimlar">Tüm takımlar</a></div><h1>${nm}</h1><div class="sub">FRC takım ${n}${Lc ? " · " + esc(Lc) : ""}</div>
<div class="qa">${[safe(t.website) ? lk(t.website, "Web sitesi") : "", ...so.map((k) => lk(S[k], SOC[k])), lk("https://www.thebluealliance.com/team/" + n, "TBA"), lk("https://www.statbotics.io/team/" + n, "Statbotics")].filter(Boolean).map((x) => x.replace("<a ", '<a class="qb" ')).join("")}</div>
<aside class="ib"><div class="ibh">${nm}</div>${photos[0] ? '<img class="ibi" data-ph="' + esc(photos[0]) + '" src="' + esc(photos[0]) + '" alt="' + nm + ' takım fotoğrafı" onerror="this.remove()">' : ""}<div class="ibl"><img src="${t.logo && /^(\/team-media\/|\/m\/|https:)/.test(t.logo) ? esc(t.logo) : "/api/world/team/" + n + "/logo"}" alt="${nm} logosu" onerror="this.parentNode.remove()"></div><table>${R.map((r) => "<tr><th>" + r[0] + "</th><td>" + r[1] + "</td></tr>").join("")}</table>${hasPlace ? '<div class="ibm"><div id="minimap" class="map mini"></div><div class="mu" id="mmcap" style="text-align:center;padding:4px 0">Konum yükleniyor…</div></div>' : ""}</aside>
${lead}${ai ? '<p class="ai">Bu sayfadaki metinler farklı kaynaklardan toplanıp yapay zekâ ile düzeltildi ve ayıklandı.</p>' : ""}
${sec.map((s, i) => '<section><h2 id="s' + i + '">' + esc(s[0]) + "</h2>" + s[1] + "</section>").join("")}
</main></div>
<script>(()=>{const N=${n},A="/api/world/team/"+N,$=i=>document.getElementById(i),e=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])),ok=u=>/^https?:\\/\\/[^\\s"'<>]+$/i.test(u||""),M=["Oca","Şub","Mar","Nis","May","Haz","Tem","Ağu","Eyl","Eki","Kas","Ara"],D=t=>t.slice(6,8)+" "+M[+t.slice(4,6)-1]+" "+t.slice(0,4),L=u=>'<a target="_blank" rel="noopener" href="'+e(u)+'">'+e(u.replace(/^https?:\\/\\/(www\\.)?/,"").slice(0,70))+"</a>";
async function get(p){const r=await fetch(A+p);const j=await r.json().catch(()=>({}));if(!r.ok&&!j.error)throw new Error("HTTP "+r.status);return j}
function data(x){if(!x.ok)return'<p class="mu">Veri çekilemedi: '+e(x.error||"bilinmeyen hata")+"</p>";const S=x.social||{},so=Object.keys(S).filter(k=>ok(S[k])),h=[];
h.push("<p><b>"+(x.source==="live"?"Sitenin şu anki hali":D(x.ts)+" arşiv kaydı")+"</b> · "+(x.source==="live"?L(x.url):'<a target="_blank" rel="noopener" href="'+e(x.view)+'">Arşivde aç</a>')+(x.mentionsTeam?' · <span class="bg">sayfada takım numarası geçiyor</span>':"")+"</p>");
x.title&&h.push("<p><b>Başlık:</b> "+e(x.title)+"</p>");x.description&&h.push("<p><b>Açıklama:</b> "+e(x.description)+"</p>");
(x.logo||(x.photos||[]).length)&&h.push('<div class="ph">'+[x.logo,...(x.photos||[])].filter(Boolean).slice(0,13).map(u=>'<a target="_blank" rel="noopener" href="'+e(u)+'"><img src="'+e(u)+'" alt="" loading="lazy" style="object-fit:contain;background:#fff" onerror="this.parentNode.remove()"></a>').join("")+"</div>");
so.length&&h.push("<p><b>Sosyal hesaplar:</b> "+so.map(k=>L(S[k])).join(" · ")+"</p>");(x.email||[]).length&&h.push("<p><b>E-posta:</b> "+x.email.map(m=>'<a href="mailto:'+e(m)+'">'+e(m)+"</a>").join(", ")+"</p>");
x.footer&&h.push("<details><summary>Alt bilgi</summary><p>"+e(x.footer).replace(/\\n/g,"<br>")+"</p></details>");x.text&&h.push("<details><summary>Sayfa metni</summary><p>"+e(x.text).replace(/\\n+/g,"<br>")+"</p></details>");(x.links||[]).length&&h.push("<details><summary>"+x.links.length+" bağlantı</summary><ul>"+x.links.filter(ok).map(u=>"<li>"+L(u)+"</li>").join("")+"</ul></details>");
h.push('<p class="mu"><a href="'+A+"/"+(x.source==="live"?"live":"wayback?ts="+x.ts)+'">Bu veriyi JSON olarak al</a></p>');return h.join("")}
async function load(p,b){const d=$("wbd");document.querySelectorAll(".qb.on").forEach(x=>x.classList.remove("on"));b.classList.add("on");d.innerHTML='<p class="mu">Çekiliyor…</p>';let x;try{x=await get(p)}catch(a){x={ok:!1,error:a.message}}d.innerHTML=data(x);d.scrollIntoView({block:"nearest"})}
$("wbl")&&($("wbl").onclick=async ev=>{const b=ev.target;b.disabled=!0;b.textContent="Getiriliyor…";try{const x=await get("/wayback"),o=$("wbo");if(!x.snapshots||!x.snapshots.length){o.innerHTML='<p class="mu">'+e(x.error||"Bu site için Wayback Machine'de kayıt yok.")+"</p>";return}const g={};x.snapshots.forEach(s=>(g[s.ts.slice(0,4)]=g[s.ts.slice(0,4)]||[]).push(s));
o.innerHTML='<p class="mu">'+e(x.host)+" · "+x.count+" kayıt ("+D(x.first)+" – "+D(x.last)+') · <a target="_blank" rel="noopener" href="https://web.archive.org/web/*/'+e(x.host)+'">Wayback Machine</a></p>'+Object.keys(g).sort((a,b)=>b-a).map((y,i)=>"<details class=wby"+(i?"":" open")+"><summary>"+y+" ("+g[y].length+" kayıt)</summary><div>"+g[y].map(s=>'<button class="qb" data-ts="'+s.ts+'">'+D(s.ts)+"</button>").join("")+"</div></details>").join("");
o.onclick=v=>{const t=v.target.closest("[data-ts]");t&&load("/wayback?ts="+t.dataset.ts,t)};b.textContent="Arşiv kayıtları"}catch(a){b.textContent="Hata: "+a.message}finally{b.disabled=!1}});
$("wblive")&&($("wblive").onclick=ev=>load("/live",ev.target));
(async()=>{if(!$("bigmap")&&!$("minimap"))return;let g;try{g=await get("/geo")}catch(a){g={found:!1}}const cap=$("geocap"),mc=$("mmcap");if(!g.found){cap&&(cap.textContent="Bu takımın konumu bulunamadı.");mc&&(mc.parentNode.remove());return}
const P={school:"okul konumu",city:"şehir merkezi (yaklaşık)",country:"ülke (çok yaklaşık)"}[g.precision]||"";cap&&(cap.innerHTML=e(g.label)+' · <span class="bg">'+P+'</span> <span class="mu">· '+e(g.source)+"</span>");mc&&(mc.textContent=P);
const Lk=g.links||{};[["g-dir","directions"],["g-gm","google"],["g-am","apple"],["g-osm","osm"]].forEach(([i,k])=>{const a=$(i);a&&Lk[k]&&(a.href=Lk[k])});$("geob").hidden=!1;$("bigmap").hidden=!1;
$("g-cp").onclick=async ev=>{try{await navigator.clipboard.writeText(g.lat+", "+g.lon);ev.target.textContent="Kopyalandı ✓"}catch(a){ev.target.textContent=g.lat+", "+g.lon}};
$("g-me").onclick=ev=>{const b=ev.target;if(!navigator.geolocation){b.textContent="Konum desteklenmiyor";return}b.textContent="Konumun alınıyor…";navigator.geolocation.getCurrentPosition(p=>{const R=6371,r=x=>x*Math.PI/180,a=r(p.coords.latitude),c=r(g.lat),dl=r(g.lon-p.coords.longitude),dd=c-a,h=Math.sin(dd/2)**2+Math.cos(a)*Math.cos(c)*Math.sin(dl/2)**2,km=2*R*Math.asin(Math.sqrt(h));$("gdist").innerHTML="Bulunduğun yere kuş uçuşu uzaklık: <b>"+(km<10?km.toFixed(1):Math.round(km).toLocaleString("tr"))+" km</b>"+(g.precision!=="school"?" (takım konumu yaklaşık)":"")+' · <a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&origin='+p.coords.latitude+","+p.coords.longitude+"&destination="+g.lat+","+g.lon+'">Rotayı aç</a>';b.textContent="📍 Bana uzaklığı"},()=>{b.textContent="Konum izni verilmedi"},{timeout:10000})};
const css=document.createElement("link");css.rel="stylesheet";css.href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css";document.head.appendChild(css);
await new Promise((ok,no)=>{const sc=document.createElement("script");sc.src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js";sc.onload=ok;sc.onerror=no;document.head.appendChild(sc)}).catch(()=>null);
if(!window.L){$("bigmap").innerHTML='<iframe title="Harita" style="width:100%;height:100%;border:0" src="https://www.openstreetmap.org/export/embed.html?bbox='+(g.lon-.05)+","+(g.lat-.03)+","+(g.lon+.05)+","+(g.lat+.03)+"&layer=mapnik&marker="+g.lat+","+g.lon+'"></iframe>';return}
const Z={school:15,city:11,country:5}[g.precision]||11,T="https://tile.openstreetmap.org/{z}/{x}/{y}.png",AT='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const mk=(id,o)=>{const m=window.L.map(id,Object.assign({scrollWheelZoom:!1,attributionControl:!0},o)).setView([g.lat,g.lon],Z);window.L.tileLayer(T,{maxZoom:19,attribution:AT}).addTo(m);g.precision==="school"?window.L.marker([g.lat,g.lon]).addTo(m).bindPopup("<b>"+e(document.querySelector("h1").textContent)+"</b><br>"+e(g.label)):window.L.circle([g.lat,g.lon],{radius:g.precision==="city"?2500:80000,color:"#3366cc"}).addTo(m);return m};
$("bigmap")&&mk("bigmap",{});if($("minimap")){mk("minimap",{zoomControl:!1,dragging:!1,doubleClickZoom:!1,boxZoom:!1,keyboard:!1,touchZoom:!1,attributionControl:!1}).setZoom(Math.max(3,Z-3));$("minimap").onclick=()=>{const b=$("bigmap");b&&b.scrollIntoView({behavior:"smooth",block:"center"})}}})();
})();</script>
<script>(function(){var N=${n},ls=function(k){try{return localStorage.getItem(k)}catch(e){return null}};var key=ls("bmArchiveKey");if(!key&&ls("bmAdmin")!=="1")return;
var H=[];try{H=JSON.parse(localStorage.getItem("bmHidPh")||"[]")}catch(e){}document.querySelectorAll("img[data-ph]").forEach(function(o){if(H.indexOf(o.getAttribute("data-ph"))>=0){var a=o.parentNode.tagName==="A"?o.parentNode:o;a.remove()}});
function tok(){if(key)return Promise.resolve(key);return new Promise(function(ok,no){function s(u){var e=document.createElement("script");e.src="https://www.gstatic.com/firebasejs/9.22.0/firebase-"+u+"-compat.js";document.head.appendChild(e);return new Promise(function(a,b){e.onload=a;e.onerror=b})}s("app").then(function(){return s("auth")}).then(function(){if(!firebase.apps.length)firebase.initializeApp({apiKey:"AIzaSyCCzFW5si5r2YWg2zPj20jwNJlGvRONy3I",authDomain:"bumpermediaapi.firebaseapp.com",projectId:"bumpermediaapi",appId:"1:497666236805:web:b48513b977523f2138a4ec"});var un=firebase.auth().onAuthStateChanged(function(u){un();if(!u)return no(new Error("Giriş yok"));u.getIdToken().then(ok,no)})}).catch(no)})}
tok().then(function(t){document.querySelectorAll(".sch-ok").forEach(function(b){b.style.display="inline-block";b.onclick=function(){if(!confirm("Bu takımın okulu bu mu? Onaylanınca eşleşme 'elle' olarak kaydedilir."))return;b.disabled=true;fetch("/api/world-archive/kb/school-set",{method:"POST",headers:{Authorization:"Bearer "+t,"Content-Type":"application/json"},body:JSON.stringify({team:N,schoolId:b.getAttribute("data-id")})}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||("HTTP "+r.status));b.textContent="Onaylandı ✓";var w=b.previousElementSibling;w&&w.remove()})}).catch(function(e){b.disabled=false;alert("Kaydedilemedi: "+e.message)})}});document.querySelectorAll("img[data-ph]").forEach(function(im){var host=im.parentNode.tagName==="A"?im.parentNode:im,w=document.createElement("span");w.className="phx";w.style.cssText="position:relative;display:"+(im.classList.contains("ibi")?"block":"inline-block");host.parentNode.insertBefore(w,host);w.appendChild(host);var x=document.createElement("button");x.type="button";x.textContent="✕";x.title="Fotoğrafı sil (yönetici)";x.style.cssText="position:absolute;top:4px;right:4px;width:28px;height:28px;border-radius:50%;border:0;background:rgba(200,0,0,.85);color:#fff;font-size:15px;line-height:28px;cursor:pointer;padding:0;z-index:2";
x.onclick=function(ev){ev.preventDefault();ev.stopPropagation();if(!confirm("Bu fotoğraf silinsin mi?"))return;x.disabled=true;var u=im.getAttribute("data-ph");fetch("/api/world-archive/kb/team-photo-remove",{method:"POST",headers:{Authorization:"Bearer "+t,"Content-Type":"application/json"},body:JSON.stringify({n:N,url:u})}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||("HTTP "+r.status));document.querySelectorAll("img[data-ph]").forEach(function(o){if(o.getAttribute("data-ph")===u){var sp=o.closest("span.phx");sp?sp.remove():o.remove()}});H.push(u);try{localStorage.setItem("bmHidPh",JSON.stringify(H.slice(-300)))}catch(e){}})}).catch(function(e){x.disabled=false;alert("Silinemedi: "+e.message)})};w.appendChild(x)})}).catch(function(){})})()</script></body></html>`;
}

// TBA'daki robot/takim fotograflari (imgur, cdphotothread, instagram): son 4 sezon, en fazla 16 foto, 3 sn sinir
async function tbaPhotosFor(t) {
  const T = require("./_tba");
  const now = new Date().getFullYear(), Y = (t.yearsParticipated || []).map(Number).filter((y) => y >= 2000 && y <= now + 1).sort((a, b) => b - a).slice(0, 4);
  if (!Y.length) Y.push(now);
  const one = (y) => T.tba("/team/frc" + t.number + "/media/" + y, 24 * 3600000).then((l) => T.media(l, t.number, y).photos.filter((p) => p.url).map((p) => ({ url: p.url, view: p.view_url, year: y }))).catch(() => []);
  const all = await Promise.race([Promise.all(Y.map(one)), new Promise((ok) => setTimeout(() => ok([]), 3000))]);
  const seen = new Set(); return [].concat(...all).filter((p) => /^https:\/\//.test(p.url) && !seen.has(p.url) && seen.add(p.url)).slice(0, 16);
}

module.exports = async function handler(req, res) {
  const n = parseInt(String((req.query || {}).n || ""), 10);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  if (!(n > 0 && n < 100000)) return res.status(404).send("<!doctype html><meta charset=utf-8><title>Bulunamadı</title><p>Takım bulunamadı. <a href=\"/\">Bumper Media</a></p>");
  try {
    const d = await W.data();
    const t = await W.team(d, n, { site: true });
    if (!t) return res.status(404).send("<!doctype html><meta charset=utf-8><title>Bulunamadı</title><p>" + n + " numaralı takım bulunamadı. <a href=\"/\">Bumper Media</a></p>");
    const ip = String((req.headers || {})["x-forwarded-for"] || "").split(",")[0].trim() || "x";
    let w = null;
    try { w = await WK.wikiFor(t, { generate: !limited(ip, 20) }); } catch (e) { w = await WK.wikiFor(t, { generate: false }).catch(() => null); }
    res.setHeader("Cache-Control", w && w.ai && !w.stale ? "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400" : "public, max-age=60, s-maxage=120");
    const KB = require("./_kb");
    const [L, hist, tbaPhotos, rm, school] = await Promise.all([KB.linker().catch(() => null), KB.teamHistory(n).catch(() => null), tbaPhotosFor(t).catch(() => []), KB.teamPhotosRemoved().catch(() => ({})), require("./_school").getSchool(n).catch(() => null)]);
    const linked = await require("./_hub").teamData(t).catch(() => []);
    return res.status(200).send(page(t, w, { L, hist, tbaPhotos, hidden: rm[n] || [], school, linked }));
  } catch (e) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(500).send("<!doctype html><meta charset=utf-8><title>Hata</title><p>Sayfa oluşturulamadı. <a href=\"/\">Bumper Media</a></p>");
  }
};
module.exports.page = page;
module.exports.tbaPhotosFor = tbaPhotosFor;
