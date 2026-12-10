// Yapay zekanin duzenledigi takim wiki'si
// Takimin tum kaynaklardaki verisi (TBA, arsiv/APK, TR OSINT, takim sitesinden toplanan metin) tek seferde
// yapay zekaya verilir; metinler duzeltilir, ayiklanir ve Blob'a (world/wiki/<n>.json) kaydedilir.
// Sonraki acilislarda kayit dogrudan kullanilir; kaynak veri degisince (parmak izi) yeniden uretilir.
"use strict";
const crypto = require("crypto");
const W = require("./_world");

const VERSION = 3;
const blobName = (n) => "world/wiki/" + n + ".json";
const MEM = new Map(), RUN = new Map();

const cut = (s, n) => String(s || "").replace(/\s+\n/g, "\n").trim().slice(0, n);
function input(t) {
  const sc = t.siteContent || {};
  return {
    number: t.number, name: t.name || "", fullName: cut(t.fullName, 600), school: t.school || "",
    location: [t.city, t.state, t.country].filter(Boolean).join(", "), rookieYear: t.rookieYear || null,
    seasons: (t.yearsParticipated || []).length, awards: (t.awards || []).slice(0, 40).map((a) => a.year + " " + a.name),
    about: cut(t.about, 3000), sponsors: (t.sponsors || []).slice(0, 150).map((x) => cut(x, 200)),
    awardsText: cut(t.awardsText, 3000), contactText: cut(t.contactText, 1500), notes: cut(t.notes, 2500),
    accountNotes: cut(t.accountNotes, 1500), achievements: (t.achievements || []).slice(0, 30),
    siteTitle: cut(sc.title, 200), siteText: cut(sc.text, 7000),
  };
}
const hasText = (x) => !!(x.about || x.sponsors.length || x.awardsText || x.contactText || x.notes || x.accountNotes || x.siteText || x.fullName.length > 80);
// TBA canli alanlari (oduller, sezon sayisi) parmak izine girmez: TBA gecici olarak cevap vermezse gereksiz yeniden uretim olmasin
const fp = (x) => crypto.createHash("sha1").update(VERSION + JSON.stringify(Object.assign({}, x, { awards: 0, seasons: 0 }))).digest("hex").slice(0, 16);

const SYS = "ÇIKTI DİLİ: TÜRKÇE. lead, about, achievements, contact ve notes alanlarını kaynak metin İngilizce olsa bile mutlaka Türkçeye çevirerek yaz. Sen bir FIRST Robotics Competition (FRC) takım ansiklopedisinin editörüsün. Sana bir takım hakkında farklı kaynaklardan toplanmış ham, dağınık, tekrarlı ve bazen bozuk veriler verilecek (TBA, takımın web sitesinden kazınmış metin, arşiv notları). Görevin bunları düzeltip ayıklamak. Kurallar: Yalnızca verilerde açıkça yazanları kullan, hiçbir şey uydurma ya da tahmin etme. Menü, çerez uyarısı, telif satırı, 'devamını oku' gibi site artıklarını, tekrarları ve takımla ilgisiz metni at. Yazım ve büyük/küçük harf hatalarını düzelt. Metinleri Türkçe ve nesnel yaz (özel adlar, ödül ve sponsor adları özgün dilinde kalsın). Yalnızca JSON döndür: {\"lead\":\"takımı tanıtan 2-3 cümlelik ansiklopedik giriş\",\"about\":\"takım hakkında 1-3 kısa paragraf (paragraflar arası \\n\\n); veri yoksa boş\",\"sponsors\":[\"temizlenmiş, tekrarsız sponsor adları\"],\"achievements\":[\"yıl – başarı (en fazla 12; yalnızca sitede/notlarda geçen, awards listesindekileri ASLA yazma)\"],\"contact\":\"adres, telefon gibi temiz iletişim bilgisi; yoksa boş\",\"notes\":\"okuyucu için önemli diğer bilgiler (kuruluş, okul, kurucular, robot adları vb.); yoksa boş\",\"siteIsTeam\":true/false}. siteText bu takıma ait değilse siteIsTeam false yap ve o metni kullanma.";

function clean(j) {
  const s = (v, n) => (typeof v === "string" ? v.replace(/[*#`]+/g, "").trim().slice(0, n) : "");
  const arr = (v, n, m) => [...new Set((Array.isArray(v) ? v : []).map((x) => s(x, m)).filter(Boolean))].slice(0, n);
  return { lead: s(j.lead, 900), about: s(j.about, 3000), sponsors: arr(j.sponsors, 120, 160), achievements: arr(j.achievements, 40, 240), contact: s(j.contact, 800), notes: s(j.notes, 1500), siteIsTeam: j.siteIsTeam !== false };
}

const norm = (s) => String(s || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9ğüşıöç]+/g, " ").trim();
// Turkce degilse bir kez daha, daha sert talimatla denenir
const looksTr = (s) => !s || /[ğüşıöçĞÜŞİÖÇ]/.test(s) || /\b(bir|ve|takım|ile|olarak|bu)\b/i.test(s);
// Cevaptan JSON cikarir; uzunluk sinirinda yarida kesilmisse acik dize/dizi/nesneleri kapatip kurtarmayi dener
function parseJson(c) {
  c = String(c || ""); const i = c.indexOf("{"); if (i < 0) return null;
  try { return JSON.parse(c.slice(i, c.lastIndexOf("}") + 1)); } catch (e) {}
  let t = c.slice(i), st = [], str = false, esc = false;
  for (const ch of t) {
    if (str) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') str = false; continue; }
    if (ch === '"') str = true; else if (ch === "{" || ch === "[") st.push(ch); else if (ch === "}" || ch === "]") st.pop();
  }
  if (str) t += '"';
  t = t.replace(/[,:]\s*$/, "").replace(/,\s*"[^"]*"\s*$/, "");
  for (let k = st.length - 1; k >= 0; k--) t += st[k] === "{" ? "}" : "]";
  try { return JSON.parse(t); } catch (e) { return null; }
}
async function generate(t, x, h, again) {
  const LLM = require("./_llm");
  const r = await LLM.chat({ messages: [{ role: "system", content: SYS }, { role: "user", content: "Takım verileri (JSON):\n" + JSON.stringify(x) }], temperature: 0.1, max_tokens: 4000 }, { budgetMs: 40000 });
  if (r.status !== 200) throw new Error((r.json && r.json.error && (r.json.error.message || r.json.error)) || "Yapay zekâ HTTP " + r.status);
  let j;
  j = parseJson(r.json && r.json.choices && r.json.choices[0] && r.json.choices[0].message && r.json.choices[0].message.content);
  if (!j) throw new Error("Yapay zekâ cevabı okunamadı");
  if (!again && !looksTr(j.lead + " " + j.about)) return generate(t, Object.assign({}, x, { _uyari: "Önceki cevabın İngilizceydi. Bu sefer bütün metinleri TÜRKÇE yaz." }), h, true);
  // TBA odul listesinin tekrari olan basarilari at (onlar zaten Oduller bolumunde)
  const tw = new Set((t.awards || []).map((a) => a.year + "|" + norm(a.name)));
  j.achievements = (Array.isArray(j.achievements) ? j.achievements : []).filter((x) => { const m = /^(\d{4})\s*[–-]\s*(.+)$/.exec(String(x)); return !(m && tw.has(m[1] + "|" + norm(m[2]))); });
  return Object.assign({ number: t.number, v: VERSION, hash: h, at: new Date().toISOString(), provider: r.json.provider || null, ai: true }, clean(j));
}

// t: W.team(..., {site:true}) ciktisi. opts.generate=false ise sadece kayitli olani dondurur.
async function wikiFor(t, opts) {
  opts = opts || {};
  const n = t.number, x = input(t), h = fp(x);
  if (!hasText(x)) return { number: n, ai: false, hash: h, reason: "Düzenlenecek metin yok" };
  const m = MEM.get(n);
  if (m && m.hash === h && !opts.force) return m;
  const saved = await W.readBlob(blobName(n));
  if (saved && saved.hash === h && saved.v === VERSION && !opts.force) { MEM.set(n, saved); return saved; }
  if (opts.generate === false) return saved ? Object.assign({ stale: true }, saved) : { number: n, ai: false, pending: true };
  if (RUN.has(n)) return RUN.get(n);
  const p = (async () => {
    const w = await generate(t, x, h);
    try { await W.writeBlob(blobName(n), w); } catch (e) { w.unsaved = true; }
    if (MEM.size > 2000) MEM.clear();
    MEM.set(n, w);
    return w;
  })().finally(() => RUN.delete(n));
  RUN.set(n, p);
  return p;
}

module.exports = { wikiFor, input, hasText, fp, clean, VERSION };
