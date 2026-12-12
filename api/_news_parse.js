// Haber taslaklarini (Gemini/ChatGPT sohbeti, "Başlık: / Açıklama:" ya da "Title: / Description:" bicimli metin)
// yapay zeka olmadan ayiklar. Ayni haberin Turkce ve Ingilizce surumleri tek kayitta birlesir;
// ayni haberin yeniden yazilmis surumlerinden en sonuncusu kalir.
const norm = (s) => String(s || "").toLocaleLowerCase("tr").replace(/[`*_]/g, "").replace(/\s+/g, " ").trim();
const LABEL = [
  [/^(türkçe |tr )?(haber )?başlı[kğ]ı?$|^başlık \(tr\)$/, "title", "tr"],
  [/^(english |ingilizce |en )?(news )?(title|headline|başlık)$|^title \(en\)$/, "title", "en"],
  [/^(türkçe |tr )?açıklama(sı)?$|^(haber )?metni?$|^gönderi( metni)?$/, "summary", "tr"],
  [/^(english |ingilizce |en )?(description|caption|post)$|^ingilizce açıklama$/, "summary", "en"],
  [/^(organizatör|düzenleyen|organizer|organiser|organizer\/institution|kurum|konum \/ kurum|ev sahibi|host)$/, "organizer"],
  [/^(yer|konum|location|venue|mekan|mekân)$/, "location"],
  [/^(tarih|date|tarih ve saat|date & time|date and time)$/, "date"],
  [/^(tarih ve yer|date & location|date and location)$/, "dateloc"],
  [/^(etiketler|tags|hashtags|hashtag'ler)$/, "tags"],
  [/^(kaynak|source)$/, "source"],
];
function labelOf(raw) { const k = norm(raw).replace(/:$/, "").trim(); for (const [re, f, lang] of LABEL) if (re.test(k)) return { f, lang }; return null; }
const trChars = /[çğıöşüÇĞİÖŞÜ]/;
const isTr = (s) => trChars.test(s) || /\b(ve|bir|için|ile|olarak|duyurdu|etkinliği|takımı)\b/i.test(s);
const words = (s) => new Set(norm(s).replace(/[^\p{L}\p{N} ]/gu, " ").split(" ").filter((w) => w.length > 3));
// Diller arasi benzerlik: ozel isimler ve sayilar (iki dilde de aynidir)
const fold = (w) => w.toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/'.*$/, "");
const names = (s) => new Set((String(s || "").replace(/[`*_#"“”()!?:,.]/g, " ").match(/(?:\p{Lu}[\p{L}\p{N}'’-]{2,}|\d{2,})/gu) || []).map(fold).filter((w) => !/^(the|and|for|ile|bir|frc|ftc|first|fll|team|takım|takımı|robotics|robotik)$/.test(w)));
function simX(a, b) { const A = names(a), B = names(b); if (!A.size || !B.size) return 0; let n = 0; for (const w of A) if (B.has(w)) n++; return n / Math.min(A.size, B.size); }
function sim(a, b) { const A = words(a), B = words(b); if (!A.size || !B.size) return 0; let n = 0; for (const w of A) if (B.has(w)) n++; return n / Math.min(A.size, B.size); }
const clip = (s, n) => String(s || "").replace(/\*\*|`/g, "").replace(/\\([_*#\[\]()`.+-])/g, "$1").replace(/^\s*[-*]\s+/gm, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, n);
const junkLine = (l) => /^\s*\d{6,}\.(png|jpe?g|webp)/i.test(l) || /^\s*(Plaintext|Uploaded image not shown|Image redacted for sharing|•+)\s*$/.test(l) || /^\s*```\s*$/.test(l);

// Metni haber parcalarina boler: her parca {lang, title, summary, ...}
function pieces(text) {
  const out = []; let cur = null, field = null, verLang = null;
  const blocks = String(text || "").replace(/\r/g, "").split(/^(?:## Soru:.*|-{3,}|#{1,3} .*(?:Versiyon|Version|Sürüm)\S*.*)$/mi);
  const heads = String(text || "").replace(/\r/g, "").match(/^(?:## Soru:.*|-{3,}|#{1,3} .*(?:Versiyon|Version|Sürüm)\S*.*)$/gmi) || [];
  let qi = 0, q = "";
  blocks.forEach((b, bi) => {
    const h = bi > 0 ? heads[bi - 1] : "";
    if (/^## Soru:/.test(h)) { qi++; q = h.replace(/^## Soru:\s*/, ""); }
    verLang = /versiyon|version|sürüm/i.test(h) ? (/türkçe|turkish|tr\b/i.test(h) ? "tr" : /english|ingilizce|en\b/i.test(h) ? "en" : null) : null;
    cur = null; field = null;
    const lines = b.split("\n").filter((l) => !junkLine(l));
    let labeled = false;
    for (const l of lines) {
      const m = /^\s*(?:[-*]\s+)?\*\*([^*\n]{2,45}?)\*\*\s*:?\s*(.*)$/.exec(l) || /^\s*(?:[-*]\s+)?(Başlık|Açıklama|Title|Description|Etiketler|Tags)\s*:\s*(.*)$/i.exec(l);
      const lb = m && labelOf(m[1]);
      if (lb) {
        labeled = true;
        if (lb.f === "title") { cur = { lang: verLang || lb.lang, title: m[2], qi, q }; out.push(cur); field = "title"; continue; }
        if (!cur) { cur = { lang: verLang || lb.lang || null, title: "", qi, q }; out.push(cur); }
        if (lb.f === "summary" && lb.lang && !cur.lang) cur.lang = lb.lang;
        field = lb.f; cur[field] = (cur[field] ? cur[field] + "\n" : "") + m[2]; continue;
      }
      if (m && /^#{1,4}\s/.test(l)) { field = null; continue; }
      if (cur && field && field !== "title" && (field === "summary" || l.trim())) { cur[field] = (cur[field] || "") + "\n" + l; continue; }
      if (cur && field === "title" && l.trim() && !/^\s*[-*]\s+\*\*/.test(l)) { /* baslik tek satir; sonraki duz satirlar aciklama sayilmaz */ }
    }
    // Etiketsiz surum blogu: ilk paragraf baslik, kalan aciklama
    if (!labeled && verLang) {
      const paras = lines.join("\n").split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p && !/^#{1,4}\s/.test(p));
      if (paras.length >= 2 && paras[0].length <= 220) out.push({ lang: verLang, title: paras[0], summary: paras.slice(1).join("\n\n"), qi, q });
    }
  });
  return out.filter((p) => clip(p.title, 300).length >= 8);
}
// Soru "İng"/"İngilizce"/"Türkçe" gibi bir ceviri istegiyse cevap, onceki cevaptaki haberlerin cevirisidir
const TRANS_EN = /^(i̇|i)n?g|^ingi?l|^english|^en$/i, TRANS_TR = /^t[üu]rk[çc]e|^tr$/i;
function parseNews(text) {
  const stories = [];
  const ps = pieces(text).map((p) => {
    const title = clip(p.title, 200).replace(/^["“]|["”]$/g, ""), summary = clip(p.summary, 3500);
    const tags = String(p.tags || "").match(/#[\p{L}\p{N}_]+/gu) || [];
    return { qi: p.qi, q: norm(p.q), lang: p.lang || (isTr(title + " " + summary) ? "tr" : "en"), title, summary,
      organizer: clip(p.organizer, 200), location: clip(p.location || p.dateloc, 200), date: clip(p.date || (p.location ? "" : p.dateloc), 120), tags: tags.map((t) => t.slice(1)).slice(0, 20) };
  });
  const byQ = new Map(); for (const p of ps) { if (!byQ.has(p.qi)) byQ.set(p.qi, []); byQ.get(p.qi).push(p); }
  let prev = []; // onceki cevabin haberleri
  const put = (s, p) => { s[p.lang] = { title: p.title, summary: p.summary }; for (const k of ["organizer", "location", "date"]) if (p[k]) s[k] = p[k]; if (p.tags.length) s.tags = [...new Set([...(s.tags || []), ...p.tags])].slice(0, 20); };
  for (const [, group] of byQ) {
    const q = group[0].q, cur = [];
    const trans = TRANS_EN.test(q) || TRANS_TR.test(q) || /ing(ilizce)?\s*(ve|&)\s*t[üu]rk|tr\s*(ve|&)\s*ing|^img|^i̇mg/.test(q);
    group.forEach((p, k) => {
      let s = null;
      // 1) ceviri cevabi: onceki cevaptaki k. haberin diger dili (ayni sira)
      if (trans && prev.length) { const cand = prev[Math.min(k, prev.length - 1)]; if (cand && (!cand[p.lang] || cand[p.lang === "tr" ? "en" : "tr"])) s = cand; }
      // 2) ayni cevapta iki dil yan yana (Türkçe sonra İngilizce)
      if (!s) { const last = cur[cur.length - 1]; const lp = group[k - 1]; if (last && lp && lp.lang !== p.lang && (!last[p.lang] || last._new) && simX(lp.title + " " + lp.summary, p.title + " " + p.summary) >= 0.1) s = last; }
      // 3) yeniden yazim (daha kisa baslik vb.): ayni dilde benzer haber -> en son surum kalir
      if (!s) s = stories.slice(-6).reverse().find((x) => x[p.lang] && sim(x[p.lang].title + " " + x[p.lang].summary, p.title + " " + p.summary) >= 0.45) || null;
      // 4) diger dilde benzer haber (isim/sayi ortakligi)
      if (!s) s = stories.slice(-6).reverse().find((x) => !x[p.lang] && x[p.lang === "tr" ? "en" : "tr"] && simX(x[p.lang === "tr" ? "en" : "tr"].title + " " + x[p.lang === "tr" ? "en" : "tr"].summary, p.title + " " + p.summary) >= 0.4) || null;
      if (!s) { s = {}; stories.push(s); }
      put(s, p); if (!cur.includes(s)) cur.push(s);
    });
    prev = cur;
  }
  return stories.map((s) => {
    const tr = s.tr || {}, en = s.en || {}, all = [tr.title, tr.summary, en.title, en.summary].join(" ");
    const teams = [...new Set((all.match(/(?:#|Team |Takım )(\d{2,5})\b/g) || []).map((x) => parseInt(x.replace(/\D/g, ""), 10)))].filter((n) => n > 0 && n < 20000).slice(0, 20);
    const iso = /\b(20\d\d)-(\d\d)-(\d\d)\b/.exec(s.date || "");
    const links = [...new Set((all.match(/https?:\/\/[^\s)>\]"']+/g) || []))].slice(0, 10);
    const loc = s.location || "";
    return {
      title: tr.title || en.title, summary: tr.summary || en.summary || "", title_en: tr.title ? en.title : undefined, summary_en: tr.title ? en.summary : undefined,
      date: iso ? iso[0] : undefined, when: s.date && !iso ? s.date : undefined, location: loc || undefined, organizer: s.organizer, teams, tags: s.tags, links,
    };
  }).filter((n) => n.title && (n.summary || n.title_en));
}
// Tek bir gonderi metni: etiketli degilse ilk satir baslik, kalani aciklama
function parsePost(text) {
  const n = parseNews(text);
  if (n.length) return n;
  const lines = String(text || "").replace(/\r/g, "").split("\n").map((l) => l.trim());
  while (lines.length && !lines[0]) lines.shift();
  if (!lines.length) return [];
  const title = clip(lines.shift().replace(/^#+\s*/, ""), 200), summary = clip(lines.join("\n"), 3500);
  if (title.length < 4) return [];
  const all = title + " " + summary;
  const tags = (summary.match(/#[\p{L}_][\p{L}\p{N}_]*/gu) || []).map((t) => t.slice(1)).slice(0, 20);
  const teams = [...new Set((all.match(/(?:#|Team |Takım )(\d{2,5})\b/g) || []).map((x) => parseInt(x.replace(/\D/g, ""), 10)))].filter((x) => x > 0 && x < 20000).slice(0, 20);
  return [{ title, summary, tags, teams, links: [...new Set(all.match(/https?:\/\/[^\s)>\]"']+/g) || [])].slice(0, 10) }];
}
module.exports = { parseNews, parsePost, _pieces: pieces };
