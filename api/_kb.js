// FRC Kaynaklari: kurallar, veriler, yarismalar, off-season'lar, kickoff/sezonlar, parcalar (fotografli),
// projeler, hibeler, kuruluslar, sirketler, olaylar. Arastirma APK'si (/arastirma) toplar, buraya yukler.
// Depo: kb/<kategori>.json = { updatedAt, items: { <id>: kayit } }  (birikimli: eski kayit silinmez, ustune yazilir)
//       kb/sources.json   = kullanicinin ekledigi kaynak linkleri (APK her taramada bunlari da gezer)
"use strict";
const S = require("./_store");

const CATS = {
  kural: { tr: "Kurallar", one: "Kural", d: "Oyun kılavuzları, kural değişiklikleri, Team Update'ler" },
  veri: { tr: "Veriler", one: "Veri", d: "FRC veri kaynakları, istatistik siteleri ve API'ler" },
  yarisma: { tr: "Yarışmalar", one: "Yarışma", d: "Resmî FRC regional, district ve şampiyona yarışmaları" },
  offseason: { tr: "Off-season'lar", one: "Off-season", d: "Sezon dışı yarışmalar ve etkinlikler" },
  kickoff: { tr: "Kickoff'lar ve sezonlar", one: "Sezon", d: "Her sezonun oyunu, kickoff tarihi ve temel kuralları" },
  parca: { tr: "Parçalar", one: "Parça", d: "Robot parçaları: fotoğraf, açıklama, üretici ve kullanıldığı sezonlar" },
  proje: { tr: "Projeler", one: "Proje", d: "Takımların açık kaynak kod, CAD ve teknik projeleri" },
  hibe: { tr: "Hibeler", one: "Hibe", d: "Takımlara verilen hibeler, burslar ve destek programları" },
  kurulus: { tr: "Kuruluşlar", one: "Kuruluş", d: "FIRST ve FRC ile ilgili vakıflar, dernekler, topluluklar" },
  kisi: { tr: "Kişiler", one: "Kişi", d: "FIRST ve FRC dünyasından kişiler: kurucular, mentorlar, mühendisler, gönüllüler" },
  sirket: { tr: "Şirketler", one: "Şirket", d: "FRC parça üreticileri, sponsorlar ve tedarikçiler" },
  olay: { tr: "Haberler", one: "Haber", d: "FRC dünyasındaki duyurular, haberler ve önemli olaylar" },
  wiki: { tr: "Wiki", one: "Wiki", d: "API ile gönderilen ham veriden derlenen sayfalar; canlı veri ve komutlarla" },
};
const MAX_ITEMS = 20000;
const slug = (s) => String(s || "").toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
// Windows-1252 sayfalarin UTF-8 okunmasindan kalan "�" karakterleri: shouldn�t -> shouldn’t, " � " -> " – "
const fixEnc = (t) => (t.indexOf("\uFFFD") < 0 ? t : t.replace(/ \uFFFD /g, " – ").replace(/(\p{L})\uFFFD(\p{L})/gu, "$1’$2").replace(/\uFFFD/g, "\""));
const str = (v, n) => (v == null ? "" : fixEnc(String(v).replace(/\u0000/g, "")).trim().slice(0, n));
const httpUrl = (u) => { const s = str(u, 1000); return /^https?:\/\/[^\s"'<>]+$/i.test(s) ? s : ""; };
const years = (v) => [...new Set((Array.isArray(v) ? v : String(v || "").split(/[,\s]+/)).map((x) => parseInt(x, 10)).filter((y) => y >= 1992 && y <= 2100))].sort();
const isoDate = (v) => { const s = str(v, 40); return /^\d{4}-\d{2}-\d{2}/.test(s) && !isNaN(Date.parse(s)) ? s.slice(0, 10) : ""; };

// Gelen kaydi temizle (bilinmeyen alanlar atilir; extra en fazla 30 basit alan)
function cleanContact(c) {
  if (!c || typeof c !== "object") return undefined;
  const arr = (v, n, f) => [...new Set((Array.isArray(v) ? v : [v]).map((x) => str(x, n)).filter(f))];
  const o = { email: arr(c.email, 120, (x) => /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(x)).slice(0, 5), phone: arr(c.phone, 40, (x) => x.replace(/\D/g, "").length >= 7).slice(0, 4), address: str(c.address, 300), social: {} };
  if (c.social && typeof c.social === "object") for (const [k, v] of Object.entries(c.social).slice(0, 10)) { const u = httpUrl(v); if (/^[a-z]{2,20}$/.test(k) && u) o.social[k] = u; }
  if (!o.email.length) delete o.email; if (!o.phone.length) delete o.phone; if (!o.address) delete o.address; if (!Object.keys(o.social).length) delete o.social;
  return Object.keys(o).length ? o : undefined;
}
function clean(r, cat) {
  const title = str(r.title || r.name || r.baslik, 200);
  if (!title) return null;
  const o = {
    id: slug(r.id || title) || null, category: cat, title,
    summary: str(r.summary || r.about || r.hakkinda, 2000), body: str(r.body || r.text, 20000),
    seasons: years(r.seasons || r.sezonlar), year: parseInt(r.year, 10) || null,
    date: isoDate(r.date), endDate: isoDate(r.endDate),
    city: str(r.city, 100), country: str(r.country, 80), location: str(r.location, 200),
    url: httpUrl(r.url), vendor: str(r.vendor || r.manufacturer || r.uretici, 120), partNumber: str(r.partNumber || r.sku, 80),
    price: str(r.price, 40), amount: str(r.amount, 80), deadline: isoDate(r.deadline),
    tags: [...new Set((Array.isArray(r.tags) ? r.tags : []).map((x) => str(x, 40)).filter(Boolean))].slice(0, 30),
    teams: [...new Set((Array.isArray(r.teams) ? r.teams : []).map((x) => parseInt(x, 10)).filter((n) => n > 0 && n < 100000))].slice(0, 200),
    links: (Array.isArray(r.links) ? r.links : []).map((l) => (typeof l === "string" ? { url: httpUrl(l) } : { url: httpUrl(l && l.url), title: str(l && l.title, 160) })).filter((l) => l.url).slice(0, cat === "kickoff" ? 120 : 40),
    sources: (Array.isArray(r.sources) ? r.sources : [r.source]).map((l) => (typeof l === "string" ? { url: httpUrl(l) } : { url: httpUrl(l && l.url), title: str(l && l.title, 160), date: isoDate(l && l.date) || undefined })).filter((l) => l && l.url).slice(0, 20),
    facts: (Array.isArray(r.facts) ? r.facts : []).map((f) => ({ k: str(f && (f.k || f.key), 60), v: str(f && (f.v || f.value), 400) })).filter((f) => f.k && f.v).slice(0, 40),
    sections: (Array.isArray(r.sections) ? r.sections : []).map((x) => ({ title: str(x && x.title, 120), level: Math.min(3, Math.max(1, parseInt(x && x.level, 10) || 1)), text: str(x && x.text, 6000) })).filter((x) => x.title).slice(0, 40),
    contact: cleanContact(r.contact),
    photos: (Array.isArray(r.photos) ? r.photos : []).map((p) => (typeof p === "string" ? p : p && p.url)).map((p) => (/^\/\//.test(String(p || "")) ? "https:" + p : p)).filter((p) => /^data:image\//.test(String(p || "")) || httpUrl(p)).slice(0, 20),
  };
  if (r.extra && typeof r.extra === "object" && !Array.isArray(r.extra)) {
    const e = {};
    for (const [k, v] of Object.entries(r.extra).slice(0, 30)) if (/^[A-Za-z0-9_]{1,40}$/.test(k) && ["string", "number", "boolean"].includes(typeof v)) e[k] = typeof v === "string" ? str(v, 500) : v;
    if (Object.keys(e).length) o.extra = e;
  }
  if (!o.year && o.seasons.length === 1) o.year = o.seasons[0];
  if (!o.id) o.id = "kayit-" + Date.now().toString(36);
  for (const k of Object.keys(o)) if (o[k] === "" || o[k] == null || (Array.isArray(o[k]) && !o[k].length)) delete o[k];
  return slim(o);
}
// Ustune birlestir: bos alan eskiyi silmez; listeler birlesir; sezonlar birlesir
function mergeItem(old, add) {
  const o = Object.assign({}, old || {});
  for (const [k, v] of Object.entries(add)) {
    if (k === "seasons") o.seasons = [...new Set([...(o.seasons || []), ...v])].sort();
    else if (["tags", "teams"].includes(k)) o[k] = [...new Set([...(o[k] || []), ...v])];
    else if (["photos"].includes(k)) o[k] = [...new Set([...(o[k] || []), ...v])].slice(0, 30);
    else if (["links", "sources"].includes(k)) { const m = new Map((o[k] || []).map((l) => [l.url, l])); for (const l of v) m.set(l.url, Object.assign({}, m.get(l.url) || {}, l)); o[k] = [...m.values()].slice(0, 40); }
    else if (k === "sections" && Array.isArray(v) && Array.isArray(o.sections)) { const m = new Map(o.sections.map((x) => [x.title, x])); for (const x of v) m.set(x.title, Object.assign({}, m.get(x.title) || {}, x)); o.sections = [...m.values()].slice(0, 80); }
    else if (k === "facts" && Array.isArray(v) && Array.isArray(o.facts)) { const m = new Map(o.facts.map((x) => [x.k, x])); for (const x of v) m.set(x.k, x); o.facts = [...m.values()].slice(0, 60); }
    else if (k === "extra") o.extra = Object.assign({}, o.extra || {}, v);
    else if (k === "contact") o.contact = Object.assign({}, o.contact || {}, v, { social: Object.assign({}, (o.contact || {}).social || {}, v.social || {}) });
    else o[k] = v;
  }
  return o;
}

// Bellek onbellegi (her ornek icin 5 dk); yazmadan sonra sifirlanir
const MEM = new Map();
async function readCat(cat, fresh) {
  const c = MEM.get(cat);
  if (!fresh && c && Date.now() - c.t < 300000) return c.v;
  const v = (await S.getJson("kb/" + cat + ".json", { fresh }).catch(() => null)) || { items: {} };
  if (!v.items) v.items = {};
  MEM.set(cat, { t: Date.now(), v });
  return v;
}
async function writeCat(cat, v) {
  v.updatedAt = new Date().toISOString();
  await S.putJson("kb/" + cat + ".json", v);
  MEM.set(cat, { t: Date.now(), v });
  LINKER = null;
}

async function putPhoto(cat, id, i, dataUrl) {
  const m = /^data:image\/(webp|png|jpe?g);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!m) return null;
  const buf = Buffer.from(m[2], "base64");
  if (buf.length < 100 || buf.length > 1500000) return null;
  const ext = m[1] === "jpeg" ? "jpg" : m[1];
  const name = "kb-media/" + cat + "/" + id.slice(0, 60) + "/" + i + "-" + Date.now().toString(36) + "." + ext;
  return S.putBuffer(name, buf, "image/" + (ext === "jpg" ? "jpeg" : ext), { maxAge: 86400 * 30 });
}

// { items: [{ category, title, ... }] }  -> kategori basina oku-birlestir-yaz

// Tekil kayitlar: ayni varligi anlatan daginik kayitlar tek kayitta birlestirilir.
// absorb: bu id'ler ya da adreslerle gelen kayitlar ayri kayit olmaz, hedefin kaynaklarina eklenir; eski adresler hedefe yonlenir.
const FY_PHOTO = "https://fyf.org.tr/wp-content/uploads/2025/07/Fikret-Yuksel-Grandpa-2.png";
const CANON = [
  {
    cat: "kurulus", id: "fikret-yuksel-vakfi",
    ids: ["frcturkiye-org-fikretyukselvakfi", "fikretyukselfoundation-org-hakkimizda", "fyf-org-tr-hakkimizda", "fikretyukselfoundation-org-ana"],
    url: /^https?:\/\/(www\.)?((fyf\.org\.tr|fyev\.org|fikretyukselfoundation\.org)\/(hakkimizda\/?|about-us\/?)?|frcturkiye\.org\/fikretyukselvakfi\/?)$/i,
    seed: {
      title: "Fikret Yüksel Vakfı",
      summary: "Fikret Yüksel Vakfı (Fikret Yüksel Foundation, FYF), Darüşşafaka mezunu mühendis Fikret Yüksel'in 1998'de kurduğu eğitim vakfıdır. FIRST programlarının Türkiye'deki resmî yürütücüsüdür: FRC ve FTC takımlarını, Türkiye'deki regional yarışmaları, kickoff'ları, hibeleri ve gönüllü ağını yönetir.",
      sections: [
        { title: "Kuruluş", text: "Vakıf 1998'de, Darüşşafaka mezunu inşaat mühendisi Fikret Yüksel tarafından Türkiye'de eğitime destek amacıyla kuruldu. Fikret Yüksel İTÜ, MIT ve Harvard'da inşaat, yapı ve zemin mühendisliği okumuş; Alaska Boru Hattı'nın yer üstü bölümlerinin tasarımı dahil Türkiye ve ABD'de birçok mühendislik projesinde çalışmıştı." },
        { title: "Darüşşafaka yılları (2001–2007)", text: "Fikret Yüksel'in 2001'deki vefatından sonra vakfı kızı Susan Burchard ve eşi Gary Burchard yönetmeye başladı. 2007'ye kadar her yıl, Fikret Yüksel'in mezun olduğu ve minnettar olduğu Darüşşafaka'ya bağış yaptılar." },
        { title: "FIRST ile tanışma: Takım 360", text: "2005'te Burchard ailesinin oğlu Alex Burchard, Tacoma'da (Washington, ABD) liseye başladı ve okulunun FRC takımı 360'a katıldı; CAD, mekanik ve 3D animasyon alanlarında çalıştı. Susan ve Gary Burchard, takımı izlerken FIRST'ün değerlerini ve gençlerin iş birliğiyle nasıl geliştiğini görüp programı Türkiye'ye taşımaya karar verdi." },
        { title: "İlk Türk takımı: 2905 (2008–2009)", text: "2008'den itibaren Darüşşafaka'ya yapılan bağışların bir kısmı okulda bir FRC takımı kurulması şartına bağlandı. Aynı yıl Darüşşafaka'dan bir öğretmen ve iki öğrenci programı ABD'de yerinde inceledi. Yazın Takım 360'tan bir grup İstanbul'a gelerek Takım 2905'in laboratuvarını kurdu ve yaz kampı düzenledi. Takım 2905 ilk sezonunu 2009'da Seattle'da yarışarak tamamladı; Türkiye'nin bugün hâlâ aktif en eski FRC takımıdır." },
        { title: "Takımların çoğalması", text: "Sonraki yıllarda Anıl Cici gibi mezunlar farklı okullarda yeni takımlar kurdu (Takım 3390, 3646 ve diğerleri). Gary Burchard her yıl Türkiye'ye gelerek takımlara mentorluk yaptı, vakıf maddi destek sağladı. 2015'te Türkiye'deki takım sayısı 8'e ulaştı." },
        { title: "Off-season dönemi (2015–2018)", text: "Sponsor bulmayı kolaylaştırmak ve FRC'yi topluma tanıtmak için 2015'te Türkiye'deki ilk off-season etkinliği düzenlendi; Alex Burchard ve Ayşe Selçok Kaya organizasyonu desteklemek için İstanbul'a geldi. Off-season yarışmaları 2018'e kadar büyüyerek sürdü." },
        { title: "Resmî regional yarışmalar (2018–)", text: "2018'de Türkiye'nin ilk resmî FRC regional yarışması olan İstanbul Regional yapıldı. Takım sayısı arttıkça etkinlik sayısı da arttı: 2026 sezonunda Türkiye'de sekiz ayrı regional etkinlik düzenlendi. Bumper Media dünya arşivine göre 2026'da Türkiye'de 34 ilde yaklaşık 264 aktif FRC takımı var; en çok takım İstanbul'da (143)." },
        { title: "FIRST Tech Challenge", text: "Vakıf 2024'te, daha fazla çocuğun programla tanışması için FTC'nin Türkiye ayağını yürütmeye başladı ve iki yılda 700'den fazla çocuğa ulaştı. 2025-2026 DECODE sezonundan itibaren FTC Türkiye'de resmî ve uluslararası katılıma açık olarak yapılıyor; Türkiye'deki resmî FTC etkinlikleri ortaokul öğrencilerine ayrılmıştır. Aralık 2025'te ilk FTC Türkiye Şampiyonası düzenlendi." },
        { title: "Fikret Yüksel Eğitim Vakfı (2025)", text: "Fikret Yüksel Foundation'ın 27 yıllık birikimi, Aralık 2025'te \"Eğitimle Yükselen Gelecek\" lansmanıyla Türkiye'de \"Fikret Yüksel Eğitim Vakfı\" (fyev.org) adıyla resmî bir vakıf olarak kuruldu. Yeni vakfın amacı bilim, teknoloji, sanat, spor ve yapay zekâ gibi alanlarda tüm yaş gruplarına eğitim, yarışma, kamp ve atölye çalışmaları düzenlemek ve gönüllülüğü yaygınlaştırmaktır." },
        { title: "Rakamlarla", text: "Vakfın verilerine göre programlara 5.750 öğrenci katılıyor ve kadın katılım oranı %47. 2023-2024 sezonunda yaklaşık 5.200 öğrenci ve 800'den fazla gönüllü yer aldı." },
        { title: "Takımlara destekler", text: "Takımlara sürdürülebilirlik hibeleri verir; kickoff düzenleme başvurularını, KOP (Kit of Parts) dağıtımını, şase (drive base) seçeneklerini ve FYF Portal üzerinden takım/mentor kayıtlarını yürütür. Mentor konferansları, gönüllü programları ve FRC/FTC Planlama Komitesi vakfın yürüttüğü çalışmalardandır. LOCTITE, Siemens, Türk-Alman Üniversitesi gibi sponsorluklar ve Cisco Networking Academy iş birliği gibi programlar duyurur; faaliyetler Yüksel A.Ş.'nin kârları ve kurumsal sponsorluklarla finanse edilir." },
        { title: "Vizyon ve misyon", text: "Vizyon: Türk gençliğini STEAM alanlarında yetkin, yenilikçi ve problem çözebilen bireyler olarak 21. yüzyıla ve ötesine hazırlamak. Misyon: topluluktan alınan güçle öğrencilere ilham vererek eğitimlerine destek olmak ve Türkiye'nin büyümesine katkıda bulunmak. Vakıf, FIRST'ün \"Bir Robottan Daha Fazlası\" sloganını ve Duyarlı Profesyonellik (Gracious Professionalism) ile İş Birliği İçinde Rekabet (Coopertition) ilkelerini benimser." },
        { title: "Açık kaynak projeler", text: "GitHub'da fikretyukselit hesabı altında FRC/FTC etkinlik fotoğrafçıları için fyf-photo-culler gibi açık kaynak araçlar yayımlar." },
      ],
      facts: [
        { k: "Kuruluş", v: "1998" }, { k: "Kurucu", v: "Fikret Yüksel" }, { k: "Kısaltma", v: "FYF" },
        { k: "Rolü", v: "FIRST Türkiye dağıtım ortağı (FRC, FTC)" }, { k: "İlk FRC sezonu", v: "2009 (Seattle)" },
        { k: "Türkiye'de ilk resmî regional", v: "2018" }, { k: "Türkiye'de vakıf olarak kuruluş", v: "Aralık 2025 (Fikret Yüksel Eğitim Vakfı)" },
        { k: "İlk Türk FRC takımı", v: "2905 (Darüşşafaka, 2009)" }, { k: "İlk off-season", v: "2015" }, { k: "FTC Türkiye", v: "2024'ten beri (resmî: 2025-2026)" }, { k: "2026 regional sayısı", v: "8" },
      ],
      links: [
        { url: "https://fyf.org.tr/", title: "fyf.org.tr – resmî site" },
        { url: "https://www.fikretyukselfoundation.org/", title: "fikretyukselfoundation.org" },
        { url: "https://frcturkiye.org/", title: "FRC Türkiye duyuruları" },
        { url: "https://bumpermedia.online/kaynaklar/turkiye", title: "Türkiye'deki tüm yarışmalar ve off-season'lar" },
        { url: "https://www.fikretyukselfoundation.org/gecmis-regional-etkinlikleri/", title: "Bölgesel yarışmalar arşivi 2015–2026" },
        { url: "https://github.com/fikretyukselit", title: "GitHub: fikretyukselit" },
        { url: "https://bumpermedia.online/kaynaklar/kisi/fikret-yuksel", title: "Kurucu: Fikret Yüksel" },
      ],
      sources: [
        { url: "https://fyf.org.tr/hakkimizda/", title: "Hakkımızda – Fikret Yüksel Vakfı (tarihçe)" },
        { url: "https://www.fikretyukselfoundation.org/hakkimizda/", title: "Hakkımızda – Fikret Yüksel Foundation" },
        { url: "https://frcturkiye.org/fikretyukselvakfi/", title: "Fikret Yüksel Vakfı – FRC Türkiye" },
        { url: "https://frcturkiye.org/duyurular/12-12-2025/", title: "Fikret Yüksel Eğitim Vakfı lansmanı" },
        { url: "https://frcturkiye.org/duyurular/24-06-2024/", title: "2023-2024 sezonu değerlendirmesi" },
      ],
      photos: ["https://frcturkiye.org/wp-content/uploads/2020/11/fikretyuksel.png", "https://fyf.org.tr/wp-content/uploads/2025/07/family.png", "https://fyf.org.tr/wp-content/uploads/2025/07/Members-of-360-along-with-Ayse-and-Anil-standing-along-the-bosphorus-under-the-first-bridge-in-Istanbul-Summer-2008.jpg", "https://fyf.org.tr/wp-content/uploads/2025/07/360-in-Portland-2006-Aim-High.jpg"],
      tags: ["Fikret Yüksel", "FYF", "FIRST Türkiye", "FRC", "FTC", "vakıf", "Türkiye"],
      country: "Türkiye", seasons: [2009, 2018, 2024, 2025, 2026],
    },
  },
  {
    cat: "kisi", id: "fikret-yuksel", ids: [], url: null,
    seed: {
      title: "Fikret Yüksel",
      summary: "Fikret Yüksel (ö. 2001), Darüşşafaka mezunu Türk inşaat mühendisidir. İTÜ, MIT ve Harvard'da okudu; Alaska Boru Hattı'nın tasarımı dahil Türkiye ve ABD'de birçok projede çalıştı. 1998'de Fikret Yüksel Vakfı'nı kurdu; vakıf bugün FRC ve FTC'yi Türkiye'de yürütmektedir.",
      sections: [
        { title: "Eğitim ve kariyer", text: "Darüşşafaka'dan (ebeveynlerinden birini ya da ikisini kaybetmiş, maddi durumu yetersiz çocuklar için parasız yatılı okul) mezun oldu. İstanbul Teknik Üniversitesi, Massachusetts Institute of Technology (MIT) ve Harvard'da inşaat, yapı ve zemin mühendisliği okudu. Alaska Boru Hattı'nın yer üstündeki bölümlerinin önemli kısımlarının tasarımı dahil, Türkiye ve ABD'de çeşitli mühendislik projelerinde çalıştı." },
        { title: "Fikret Yüksel Vakfı", text: "1998'de Türkiye'de eğitime destek amacıyla vakfı kurdu. 2001'deki vefatından sonra vakfı kızı Susan Burchard ve damadı Gary Burchard yönetti; önce Darüşşafaka'ya bağışlarla, 2008'den itibaren de FIRST programlarıyla Türk öğrencilerine destek oldular. Torunu Alex Burchard bugün vakfın Yönetim Kurulu Başkanıdır." },
      ],
      facts: [{ k: "Vefat", v: "2001" }, { k: "Okul", v: "Darüşşafaka" }, { k: "Üniversite", v: "İTÜ, MIT, Harvard" }, { k: "Meslek", v: "İnşaat (yapı ve zemin) mühendisi" }, { k: "Önemli proje", v: "Alaska Boru Hattı (yer üstü bölümleri)" }, { k: "Kurduğu", v: "Fikret Yüksel Vakfı (1998)" }, { k: "Ailesi", v: "Kızı Susan Burchard, torunu Alex Burchard" }],
      links: [{ url: "https://bumpermedia.online/kaynaklar/kurulus/fikret-yuksel-vakfi", title: "Fikret Yüksel Vakfı" }],
      sources: [
        { url: "https://fyf.org.tr/hakkimizda/", title: "Hakkımızda – Fikret Yüksel Vakfı" },
        { url: "https://www.fikretyukselfoundation.org/hakkimizda/", title: "Hakkımızda – Fikret Yüksel Foundation" },
        { url: "https://frcturkiye.org/fikretyukselvakfi/", title: "Fikret Yüksel Vakfı – FRC Türkiye" },
      ],
      photos: [FY_PHOTO],
      tags: ["Fikret Yüksel", "kurucu", "FYF", "Türkiye"], country: "Türkiye",
    },
  },
  {
    cat: "kurulus", id: "first",
    ids: ["first-organization", "first-vakfi", "firstinspires-org-ana"],
    url: /^https?:\/\/((en|tr)\.wikipedia\.org\/wiki\/FIRST_\(organization\)|(www\.)?firstinspires\.org\/?)$/i,
    seed: {
      title: "FIRST (For Inspiration and Recognition of Science and Technology)",
      summary: "FIRST, gençleri bilim ve teknolojiye özendirmek için mucit Dean Kamen'in 1989'da ABD'de kurduğu kâr amacı gütmeyen kuruluştur. FIRST LEGO League (FLL), FIRST Tech Challenge (FTC) ve FIRST Robotics Competition (FRC) programlarını yürütür. Türkiye'de FRC ve FTC'yi Fikret Yüksel Vakfı, FLL'yi Bilim Kahramanları Derneği düzenler.",
      sections: [
        { title: "Programlar", text: "FIRST LEGO League (4–16 yaş: Discover, Explore, Challenge), FIRST Tech Challenge (ortaokul ve lise, küçük robotlar, 2'ye 2 ittifak) ve FIRST Robotics Competition (lise, büyük robotlar, 3'e 3 ittifak). Ayrı bir kuruluş olan FIRST Global, ülkeler arası FIRST Global Challenge'ı düzenler." },
        { title: "Değerler", text: "FIRST'ün temel ilkeleri \"Gracious Professionalism\" (nazik profesyonellik) ve \"Coopertition\" (rekabet içinde iş birliği)dir; Woodie Flowers tarafından yaygınlaştırılmıştır." },
      ],
      facts: [{ k: "Kuruluş", v: "1989, ABD" }, { k: "Kurucu", v: "Dean Kamen" }, { k: "Merkez", v: "Manchester, New Hampshire (ABD)" }, { k: "Programlar", v: "FLL, FTC, FRC" }, { k: "Türkiye", v: "FRC/FTC: Fikret Yüksel Vakfı · FLL: Bilim Kahramanları Derneği" }],
      links: [
        { url: "https://www.firstinspires.org/", title: "firstinspires.org – resmî site" },
        { url: "https://bumpermedia.online/kaynaklar/kurulus/first-robotics-competition", title: "FIRST Robotics Competition (FRC)" },
        { url: "https://bumpermedia.online/kaynaklar/kurulus/first-tech-challenge", title: "FIRST Tech Challenge (FTC)" },
        { url: "https://bumpermedia.online/kaynaklar/kurulus/first-lego-league", title: "FIRST LEGO League (FLL)" },
        { url: "https://bumpermedia.online/kaynaklar/kurulus/first-global", title: "FIRST Global" },
      ],
      sources: [{ url: "https://en.wikipedia.org/wiki/FIRST_(organization)", title: "FIRST (organization) – Wikipedia" }, { url: "https://www.firstinspires.org/", title: "FIRST" }],
      tags: ["FIRST", "Dean Kamen", "FRC", "FTC", "FLL"], country: "ABD",
    },
  },
  {
    cat: "kurulus", id: "first-robotics-competition",
    ids: ["tr-first-robotik-yarismasi", "frcturkiye-org-ana", "frc", "first-robotik-yarismasi"],
    url: /^https?:\/\/((en|tr)\.wikipedia\.org\/wiki\/(FIRST_Robotics_Competition|FIRST_Robotik_Yar%C4%B1%C5%9Fmas%C4%B1)|(www\.)?firstinspires\.org\/robotics\/frc\/?|frcturkiye\.org\/?)$/i,
    seed: {
      title: "FIRST Robotics Competition (FRC)",
      summary: "FIRST Robotics Competition (FRC), FIRST'ün lise öğrencilerine yönelik uluslararası robotik yarışmasıdır. Her ocak ayında kickoff'ta yeni oyun açıklanır; takımlar kısa sürede büyük bir robot tasarlayıp üretir ve 3'e 3 ittifaklarla regional, district ve şampiyona maçlarında yarışır. Türkiye'de Fikret Yüksel Vakfı tarafından yürütülür.",
      sections: [
        { title: "Tarihçe", text: "İlk FRC yarışması 1992'de New Hampshire'da yapıldı. Program, Dean Kamen ve MIT profesörü Woodie Flowers'ın öncülüğünde büyüdü; bugün dünyanın dört bir yanından binlerce takım katılıyor." },
        { title: "Sezon", text: "Sezon ocak başında kickoff ile açılır. Takımlar oyun kılavuzunu (Game Manual) inceler, robotu tasarlar ve üretir; şubat–nisan arasında regional ya da district etkinliklerinde yarışır. Başarılı takımlar nisan sonunda Houston'daki FIRST Championship'e gider. Robotlar 3'e 3 ittifaklar halinde, 15 saniyelik otonom ve ardından sürücü kontrollü bölümden oluşan maçlar oynar." },
        { title: "Ödüller", text: "Sahadaki başarının yanında Impact Award (eski adıyla Chairman's Award), Engineering Inspiration, Rookie All-Star ve teknik ödüller gibi takımın topluluk etkisini ve mühendislik sürecini ödüllendiren ödüller verilir." },
        { title: "Türkiye'de FRC", text: "Türkiye'de FRC'yi Fikret Yüksel Vakfı yürütür (frcturkiye.org). Vakıf 2009'da ilk FRC sezonunu tamamladı, 2018'de Türkiye'nin ilk resmî regional yarışmasını düzenledi. Bumper Media dünya arşivine göre 2026'da Türkiye'de 34 ilde yaklaşık 264 aktif takım var; en çok takım İstanbul'da." },
      ],
      facts: [{ k: "Düzenleyen", v: "FIRST" }, { k: "İlk yarışma", v: "1992" }, { k: "Yaş grubu", v: "Lise (14–18)" }, { k: "Maç biçimi", v: "3'e 3 ittifak" }, { k: "Şampiyona", v: "FIRST Championship, Houston" }, { k: "Türkiye yürütücüsü", v: "Fikret Yüksel Vakfı" }, { k: "Türkiye aktif takım (2026)", v: "≈264 (34 il)" }],
      links: [
        { url: "https://www.firstinspires.org/robotics/frc", title: "FRC – firstinspires.org" },
        { url: "https://frcturkiye.org/", title: "FRC Türkiye" },
        { url: "https://www.thebluealliance.com/", title: "The Blue Alliance (sonuçlar)" },
        { url: "https://www.statbotics.io/", title: "Statbotics (EPA)" },
        { url: "https://bumpermedia.online/kaynaklar/kickoff", title: "Sezonlar ve oyunlar" },
        { url: "https://bumpermedia.online/kaynaklar/turkiye", title: "Türkiye'deki FRC yarışmaları" },
        { url: "https://bumpermedia.online/kaynaklar/kurulus/fikret-yuksel-vakfi", title: "Fikret Yüksel Vakfı" },
      ],
      sources: [{ url: "https://en.wikipedia.org/wiki/FIRST_Robotics_Competition", title: "FIRST Robotics Competition – Wikipedia" }, { url: "https://tr.wikipedia.org/wiki/FIRST_Robotik_Yar%C4%B1%C5%9Fmas%C4%B1", title: "FIRST Robotik Yarışması – Vikipedi" }, { url: "https://frcturkiye.org/", title: "FRC Türkiye" }],
      tags: ["FRC", "FIRST", "robotik", "lise", "Türkiye"],
    },
  },
  {
    cat: "kurulus", id: "first-tech-challenge",
    ids: ["ftc", "tr-first-tech-challenge", "first-tech-challenge-turkiye"],
    url: /^https?:\/\/((en|tr)\.wikipedia\.org\/wiki\/FIRST_Tech_Challenge|(www\.)?firstinspires\.org\/robotics\/ftc\/?)$/i,
    seed: {
      title: "FIRST Tech Challenge (FTC)",
      summary: "FIRST Tech Challenge (FTC), FIRST'ün ortaokul ve lise öğrencilerine (7–12. sınıf) yönelik robotik yarışmasıdır. Takımlar 18 inçlik küpe sığan robotlar tasarlayıp programlar ve 2'ye 2 ittifaklarla yarışır. Türkiye'de 2025-2026 sezonundan beri Fikret Yüksel Vakfı tarafından resmî olarak düzenlenir.",
      sections: [
        { title: "Tarihçe", text: "Program 2004-2005'te FIRST Vex Challenge adıyla pilot olarak başladı, 2008'de FIRST Tech Challenge adını aldı. FRC'ye göre daha küçük ve daha düşük maliyetli bir platform sunar." },
        { title: "Oyun ve robot", text: "Maçlar 12×12 ft sahada, 30 saniyelik otonom ve 2 dakikalık sürücü bölümüyle oynanır. Robotlar başlangıçta 18×18×18 inçlik bir küpe sığmalıdır. Takımlar REV, goBILDA gibi kitlerle robot yapar, Android tabanlı kontrol sistemiyle Java ya da blok kodla programlar. Teknik defter (Engineering Portfolio) ödüllerde önemli rol oynar." },
        { title: "Türkiye'de FTC", text: "Fikret Yüksel Vakfı, FTC'yi 2025-2026 DECODE sezonuyla Türkiye'de resmî ve uluslararası katılıma açık olarak başlattı; Türkiye'deki resmî FTC etkinliklerine katılım ortaokul seviyesiyle sınırlandırıldı. Aralık 2025'te FIRST Tech Challenge Türkiye Şampiyonası yapıldı." },
      ],
      facts: [{ k: "Düzenleyen", v: "FIRST" }, { k: "Başlangıç", v: "2005 (FIRST Vex Challenge), 2008'den beri FTC" }, { k: "Yaş grubu", v: "7–12. sınıf" }, { k: "Maç biçimi", v: "2'ye 2 ittifak" }, { k: "Robot boyutu", v: "18×18×18 inç" }, { k: "Türkiye", v: "2025-2026'dan beri resmî (Fikret Yüksel Vakfı)" }],
      links: [
        { url: "https://www.firstinspires.org/robotics/ftc", title: "FTC – firstinspires.org" },
        { url: "https://ftc-events.firstinspires.org/", title: "FTC Events (sonuçlar)" },
        { url: "https://ftcscout.org/", title: "FTCScout (istatistik)" },
        { url: "https://bumpermedia.online/kaynaklar/kurulus/fikret-yuksel-vakfi", title: "Fikret Yüksel Vakfı" },
      ],
      sources: [{ url: "https://en.wikipedia.org/wiki/FIRST_Tech_Challenge", title: "FIRST Tech Challenge – Wikipedia" }, { url: "https://frcturkiye.org/duyurular/28-03-2025/", title: "FTC Türkiye ön talep duyurusu" }, { url: "https://frcturkiye.org/duyurular/25-12-2025/", title: "FTC Türkiye Şampiyonası duyurusu" }],
      tags: ["FTC", "FIRST", "robotik", "ortaokul", "Türkiye"],
    },
  },
  {
    cat: "kurulus", id: "first-lego-league",
    ids: ["firstlegoleague-org-ana", "fll", "first-lego-league-challenge"],
    url: /^https?:\/\/((en|tr)\.wikipedia\.org\/wiki\/FIRST_Lego_League|(www\.)?firstlegoleague\.org\/?|(www\.)?firstinspires\.org\/robotics\/fll\/?)$/i,
    seed: {
      title: "FIRST LEGO League (FLL)",
      summary: "FIRST LEGO League (FLL), FIRST ile LEGO Group'un 4–16 yaş arası çocuklar için yürüttüğü bilim ve robotik programıdır. Her sezon gerçek bir bilimsel temaya dayanır; takımlar LEGO robotlarıyla masa üstü Robot Oyunu oynar ve bir İnovasyon Projesi sunar. Türkiye'de Bilim Kahramanları Derneği tarafından düzenlenir.",
      sections: [
        { title: "Bölümler", text: "Discover (4–6 yaş, LEGO DUPLO), Explore (6–10 yaş, LEGO Education SPIKE Essential) ve Challenge (9–16 yaş, LEGO Education SPIKE Prime ile yarışma). Challenge'da takımlar 2,5 dakikalık Robot Oyunu, İnovasyon Projesi, Robot Tasarımı ve Temel Değerler üzerinden değerlendirilir." },
        { title: "Sezon temaları", text: "2019-20 CITY SHAPER · 2020-21 RePLAY · 2021-22 CARGO CONNECT · 2022-23 SUPERPOWERED · 2023-24 MASTERPIECE · 2024-25 SUBMERGED · 2025-26 UNEARTHED · 2026-27 BIOGLOW." },
        { title: "Türkiye'de FLL", text: "Türkiye'de FLL, Bilim Kahramanları Derneği tarafından \"Bilim Kahramanları Buluşuyor\" adıyla düzenlenir. Dernek ayrıca okullara yönelik FIRST LEGO League Future Edition programını yürütür." },
      ],
      facts: [{ k: "Düzenleyen", v: "FIRST ve LEGO Group" }, { k: "Kuruluş", v: "1998" }, { k: "Yaş grubu", v: "4–16" }, { k: "Bölümler", v: "Discover, Explore, Challenge" }, { k: "2026-27 teması", v: "BIOGLOW" }, { k: "Türkiye düzenleyicisi", v: "Bilim Kahramanları Derneği" }],
      links: [
        { url: "https://www.firstlegoleague.org/", title: "firstlegoleague.org" },
        { url: "https://www.bilimkahramanlaribulusuyor.org/", title: "Bilim Kahramanları Buluşuyor (FLL Türkiye)" },
        { url: "https://www.bilimkahramanlari.org/", title: "Bilim Kahramanları Derneği" },
        { url: "https://bumpermedia.online/kaynaklar/parca?q=FLL", title: "FLL setleri ve masa parçaları" },
      ],
      sources: [{ url: "https://en.wikipedia.org/wiki/FIRST_Lego_League", title: "FIRST Lego League – Wikipedia" }, { url: "https://www.firstlegoleague.org/", title: "FIRST LEGO League" }, { url: "https://www.bilimkahramanlaribulusuyor.org/", title: "Bilim Kahramanları Buluşuyor" }],
      tags: ["FLL", "FIRST", "LEGO", "robotik", "Türkiye"],
    },
  },
  {
    cat: "kurulus", id: "bilim-kahramanlari-dernegi",
    ids: ["bilimkahramanlaribulusuyor-org-bilim-kahramanlari-bulusuyor", "bilimkahramanlaribulusuyor-org-ana", "bilimkahramanlari-org-ana"],
    url: /^https?:\/\/(www\.)?(bilimkahramanlari\.org|bilimkahramanlaribulusuyor\.org)\/?$/i,
    seed: {
      title: "Bilim Kahramanları Derneği",
      summary: "Bilim Kahramanları Derneği, \"Her çocuk mucit doğar\" söylemiyle bilimi toplumun odağına taşımak için gönüllülerin kurduğu, İstanbul merkezli bir dernektir. FIRST LEGO League'i Türkiye'de \"Bilim Kahramanları Buluşuyor\" adıyla düzenler.",
      sections: [
        { title: "Faaliyetler", text: "Bilim Kahramanları Buluşuyor / FIRST LEGO League Challenge turnuvaları, okullara yönelik FIRST LEGO League Future Edition programı ve üniversite rektörleriyle birlikte verilen Genç Bilim İnsanı Ödülleri." },
      ],
      facts: [{ k: "Merkez", v: "İstanbul" }, { k: "Program", v: "FIRST LEGO League (Türkiye)" }, { k: "Etkinlik adı", v: "Bilim Kahramanları Buluşuyor" }],
      links: [{ url: "https://www.bilimkahramanlari.org/", title: "bilimkahramanlari.org" }, { url: "https://www.bilimkahramanlaribulusuyor.org/", title: "bilimkahramanlaribulusuyor.org" }, { url: "https://bumpermedia.online/kaynaklar/kurulus/first-lego-league", title: "FIRST LEGO League" }],
      sources: [{ url: "https://www.bilimkahramanlari.org/", title: "Bilim Kahramanları Derneği" }, { url: "https://www.bilimkahramanlaribulusuyor.org/bilim-kahramanlari-bulusuyor/", title: "Bilim Kahramanları Buluşuyor" }],
      tags: ["FLL", "Bilim Kahramanları", "dernek", "Türkiye"], country: "Türkiye", city: "İstanbul",
    },
  },
  {
    cat: "kurulus", id: "first-global",
    ids: ["first-global-challenge", "first-global-ana"],
    url: /^https?:\/\/((en|tr)\.wikipedia\.org\/wiki\/FIRST_Global(_Challenge)?|(www\.)?first\.global\/?(fgc\/?)?)$/i,
    seed: {
      title: "FIRST Global",
      summary: "FIRST Global, Dean Kamen'in kurduğu, gençleri bilim ve teknolojiye yönlendirmeyi amaçlayan kâr amacı gütmeyen bir kuruluştur. Her yıl \"robot olimpiyatları\" olarak bilinen FIRST Global Challenge'ı düzenler: her ülke tek bir lise milli takımıyla katılır. Türkiye de milli takımla yarışır.",
      sections: [
        { title: "FIRST Global Challenge", text: "İlki 16–18 Temmuz 2017'de Washington D.C.'de (DAR Constitution Hall) yapıldı. Sonraki yıllarda Meksiko, Dubai, Cenevre, Singapur, Atina ve Panama gibi şehirlerde düzenlendi; 2020 ve 2021'de çevrim içi yapıldı. 2026 yarışması 7–10 Ekim 2026'da, 190'dan fazla ülkenin katılımıyla yapılacak. Her yılın teması dünya sorunlarına (su, enerji, okyanuslar, sürdürülebilirlik gibi) odaklanır." },
        { title: "Biçim", text: "Her ülke bir milli takım gönderir. Takımlar aynı robot kitiyle başlar ve maçları ülkeler arası ittifaklarla oynar; amaç rekabet kadar uluslararası iş birliğidir." },
        { title: "Yönetim", text: "Kuruluşun 2017'deki ilk başkanı eski ABD Kongre üyesi ve emekli amiral Joe Sestak'tı; 2017 yarışmasından sonra görevden ayrıldı." },
        { title: "Türkiye", text: "Türkiye, FIRST Global Challenge'a ülkenin farklı bölgelerinden öğrencilerden oluşan \"Team Türkiye\" milli takımıyla katılır (2026 dahil)." },
      ],
      facts: [{ k: "Kurucu", v: "Dean Kamen" }, { k: "Yarışma", v: "FIRST Global Challenge (yıllık)" }, { k: "İlk yarışma", v: "16–18 Temmuz 2017, Washington D.C." }, { k: "Katılım", v: "Her ülkeden bir milli takım (190+ ülke)" }, { k: "2026", v: "7–10 Ekim 2026" }, { k: "Türkiye", v: "Team Türkiye" }],
      links: [{ url: "https://first.global/", title: "first.global – resmî site" }, { url: "https://first.global/fgc/", title: "FIRST Global Challenge" }, { url: "https://first.global/category/2026-nations/", title: "2026 ülke takımları" }, { url: "https://bumpermedia.online/kaynaklar/kurulus/first", title: "FIRST" }],
      sources: [
        { url: "https://en.wikipedia.org/wiki/FIRST_Global_Challenge", title: "FIRST Global Challenge – Wikipedia" },
        { url: "https://first.global/press-releases/first-global-inaugurates-the-worlds-first-international-robot-olympics-at-dar-constitution-hall/", title: "FIRST Global: 2017 ilk yarışma basın bülteni" },
        { url: "https://first.global/fgc/", title: "FIRST Global Challenge" },
        { url: "https://first.global/category/2026-nations/", title: "FIRST Global 2026 ülkeleri (Team Türkiye)" },
      ],
      tags: ["FIRST Global", "robot olimpiyatları", "milli takım", "Türkiye"], seasons: [2017, 2026],
    },
  },
];
// Vakfin yonetim ve onur kurulu kisileri (fyev.org/hakkimizda)
const FYEV = require("./_seeds_fyev");
CANON.push(...FYEV.PEOPLE);
// FIRST yonetimi (firstinspires.org/about/leadership) + Dean Kamen, Woodie Flowers
const FIRSTL = require("./_seeds_first");
CANON.push(...FIRSTL.PEOPLE);
const GAMES = require("./_seeds_games");
CANON.push(...GAMES.GAMES);
CANON.push(...require("./_seeds_wpilib").WPILIB);
{
  const v = CANON.find((c) => c.id === "first").seed;
  v.sections.push({ title: "Yönetim", level: 1, text: "FIRST'ü bir Yönetim Kurulu (Board of Directors) ve üst yönetim ekibi yönetir; Onursal Direktörler, Kıdemli Danışmanlar ve Yönetim Danışma Kurulu destek verir. Kişilerin sayfaları Kişiler bölümündedir." }, ...FIRSTL.BOARD);
  v.facts.push({ k: "Yönetim Kurulu Başkanı", v: "Laurie Leshin" }, { k: "Geçici CEO", v: "Donald Bossi" });
  v.sources.push(FIRSTL.SRC);
  v.links.push({ url: "https://bumpermedia.online/kaynaklar/kisi/dean-kamen", title: "Kurucu: Dean Kamen" }, { url: "https://bumpermedia.online/kaynaklar/kisi/woodie-flowers", title: "Woodie Flowers" });
}
{
  const v = CANON.find((c) => c.id === "fikret-yuksel-vakfi").seed;
  v.sections.push({ title: "Yönetim", level: 1, text: "Vakfın yönetim organları Mütevelli Heyeti, Yönetim Kurulu ve iş dünyası ile akademiden gönüllülerin yer aldığı Onur Kurulu'dur. Kişilerin ayrıntılı sayfaları Kişiler bölümündedir." }, ...FYEV.BOARD);
  v.facts.push({ k: "Mütevelli Heyeti Başkanı", v: "Susan Burchard" }, { k: "Yönetim Kurulu Başkanı", v: "Alex Francis Burchard" }, { k: "Öğrenci", v: "5.750" }, { k: "Kadın katılım oranı", v: "%47" }, { k: "Web", v: "fyev.org, fyf.org.tr" });
  v.links.unshift({ url: "https://www.fyev.org/", title: "fyev.org – Fikret Yüksel Eğitim Vakfı" });
  v.sources.unshift(FYEV.SRC);
  for (const c of FYEV.PEOPLE) v.links.push({ url: "https://bumpermedia.online/kaynaklar/kisi/" + c.id, title: c.seed.title + " – " + c.seed.facts[0].v });
  v.url = "https://www.fyev.org/";
  v.summary = v.summary.replace("FRC ve FTC takımlarını", "Vakıf, misyonunu öğrencilere ilham vererek eğitimlerine destek olmak, vizyonunu Türk gençliğini STEAM alanlarında 21. yüzyıla hazırlamak olarak tanımlar. FRC ve FTC takımlarını");
}
// 2027 Turkiye regional'leri: frcturkiye.org etkinlik sayfalarindan (TBA kaydinin ustune eklenir, basligi ezmez)
{
  const SEZ = "FRC 2027 BIOCORE™ (FIRST® CANOPY™ 2026-2027 sezonu)";
  const AT = { yer: "Ataköy Atletizm Salonu", adres: "Bakırköy / İstanbul", harita: "https://maps.app.goo.gl/5q8s1oAXkSgSFzut6" };
  const R = [
    ["2027tuak", "ankara", "Ankara Regional", "2027-03-19", "2027-03-21", "19-21 Mart 2027", { yer: "ODTÜ GVO Lisesi Spor Salonu", adres: "İhsan Doğramacı Bulvarı No:5, Çankaya / Ankara", harita: "https://www.google.com/maps/search/?api=1&query=ODT%C3%9C%20GVO%20Spor%20Salonu%20%C4%B0hsan%20Do%C4%9Framac%C4%B1%20Bulvar%C4%B1%20No%3A5%20%C3%87ankaya%20Ankara" }, "Ankara", "https://frcturkiye.org/wp-content/uploads/2024/10/ankara-acik@4x.png", 80231, 3],
    ["2027tuis", "istanbul", "İstanbul Regional", "2027-03-26", "2027-03-28", "26-28 Mart 2027", AT, "İstanbul", "https://frcturkiye.org/wp-content/uploads/2023/02/istanbul.png", 80152, 4],
    ["2027tuis2", "bosphorus", "Bosphorus Regional", "2027-03-26", "2027-03-28", "26-28 Mart 2027", AT, "İstanbul", "https://frcturkiye.org/wp-content/uploads/2023/11/bosphorus-regional-logo-renkli.png", 80175, 4],
    ["2027tuis3", "marmara", "Marmara Regional", "2027-04-02", "2027-04-04", "2-4 Nisan 2027", AT, "İstanbul", "https://frcturkiye.org/wp-content/uploads/2024/02/marmara-acik.png", 80215, 5],
    ["2027tuhc", "halic", "Haliç Regional", "2027-04-02", "2027-04-04", "2-4 Nisan 2027", AT, "İstanbul", "https://frcturkiye.org/wp-content/uploads/2023/11/halic.png", 80205, 5],
    ["2027tuiz", "izmir", "İzmir Regional", "2027-04-09", "2027-04-11", "9-11 Nisan 2027", { yer: "İzmir Yüksek Teknoloji Enstitüsü (İYTE) Spor Salonu", adres: "Gülbahçe, Urla / İzmir", harita: "https://www.google.com/maps/search/?api=1&query=%C4%B0YTE%20Kapal%C4%B1%20Spor%20Salonu%20G%C3%BClbah%C3%A7e%20Urla%20%C4%B0zmir" }, "İzmir", "https://frcturkiye.org/wp-content/uploads/2022/02/izmir-regional-logo-renkli.png", 82022, 6],
  ];
  for (const [key, slug, name, d1, d2, tarih, Y, city, logo, vol, wk] of R) {
    const page = "https://frcturkiye.org/2027-" + slug + "-regional/";
    const code = key.slice(4).toUpperCase();
    CANON.push({
      cat: "yarisma", id: "tba-" + key, ids: [], url: new RegExp("^https?://(www\\.)?frcturkiye\\.org/2027-" + slug + "-regional/?$", "i"), soft: true,
      seed: {
        title: "2027 " + name,
        summary: "2027 " + name + ", Fikret Yüksel Vakfı'nın Türkiye'de düzenlediği resmî FIRST Robotics Competition yarışmasıdır. " + tarih + " tarihlerinde " + Y.yer + "'nda (" + Y.adres + ") yapılır. Oyun: " + SEZ + ".",
        date: d1, endDate: d2, year: 2027, seasons: [2027], city, country: "Türkiye", location: Y.yer + ", " + Y.adres,
        facts: [{ k: "Tarih", v: tarih }, { k: "Yer", v: Y.yer }, { k: "Adres", v: Y.adres }, { k: "Hafta", v: wk + ". hafta" }, { k: "Sezon / oyun", v: SEZ }, { k: "Etkinlik kodu", v: code + " (TBA: " + key + ")" }, { k: "Düzenleyen", v: "Fikret Yüksel Vakfı" }],
        sections: [{ title: "2027 etkinlik bilgisi", text: name + " " + tarih + " tarihlerinde " + Y.yer + "'nda yapılacak. Etkinlikte gönüllü olmak için FIRST gönüllü sistemine başvurulur; resmî duyuru frcturkiye.org'dadır." }],
        links: [
          { url: page, title: "2027 " + name + " – FRC Türkiye (resmî duyuru)" },
          { url: "https://frc-events.firstinspires.org/2027/" + code, title: "FIRST resmî etkinlik sayfası (" + code + ")" },
          { url: "https://www.thebluealliance.com/event/" + key, title: "The Blue Alliance: " + key },
          { url: "https://my.firstinspires.org/Volunteers/Wizard/Search/2?EventId=" + vol, title: "Etkinlikte gönüllü ol" },
          { url: Y.harita, title: "Haritada aç: " + Y.yer },
          { url: "https://bumpermedia.online/kaynaklar/turkiye", title: "Türkiye'deki tüm yarışmalar" },
        ],
        sources: [{ url: page, title: "2027 " + name + " – FIRST Robotics Competition Türkiye", date: "2026-11-01" }],
        photos: [logo],
        tags: ["2027", "regional", "BIOCORE", "Türkiye", city, "Fikret Yüksel Vakfı"],
      },
    });
  }
}

function canonFor(it) {
  if (!it) return null;
  for (const c of CANON) { if (c.cat === it.category && c.id === it.id) return null; if (c.ids.includes(it.id) || (c.url && it.url && c.url.test(it.url))) return c; }
  return null;
}
function canonRedirect(id) { for (const c of CANON) if (c.ids.includes(String(id))) return "/kaynaklar/" + c.cat + "/" + c.id; return null; }
// Hedef kayitlari olustur, daginik kopyalari icine kat (bir kez; sonra yalnizca yeni gelenler)
// Tohum metni degisince kayit yeniden yazilir (surum = metnin kisa ozeti)
function canonVer(c) { const j = JSON.stringify(c.seed); let h = 0; for (let i = 0; i < j.length; i++) h = (h * 31 + j.charCodeAt(i)) | 0; return "v" + (h >>> 0).toString(36); }
// Cop kayitlar: giris/oturum ekranlari ve elle silinmesi istenenler (iceri alinmaz, varsa silinir)
const JUNK_IDS = new Set(["frc-qa-firstinspires-org-ana"]);
const JUNK_TITLE = /^(sign in|sign-in|log ?in|login|giriş yap|oturum aç|access denied|403 forbidden|404 not found|just a moment)\b/i;
function isJunk(it) { return !!it && (JUNK_IDS.has(it.id) || JUNK_TITLE.test(String(it.title || "").trim())); }
let CANON_AT = 0;
async function applyCanon(force) {
  if (!force && Date.now() - CANON_AT < 10 * 60e3) return { skipped: true };
  CANON_AT = Date.now();
  const out = { created: 0, absorbed: 0 };
  // Her kategori bir kez okunur, degisenler bir kez yazilir
  const V = {}, dirty = new Set();
  for (const cat of Object.keys(CATS)) V[cat] = await readCat(cat, true);
  const T = new Map();
  for (const c of CANON) {
    const tv = V[c.cat];
    let t = tv.items[c.id];
    const ver = canonVer(c);
    if (!t || (t.canon !== ver && !t.edited)) {
      const sd = clean(Object.assign({ id: c.id }, c.seed), c.cat), old = t || {};
      if (c.soft && t) { const add = Object.assign({}, sd); delete add.title; if (old.summary) delete add.summary; t = mergeItem(old, add); } else
      t = Object.assign({}, old, sd);
      for (const k of ["sources", "links"]) { const mp = new Map((sd[k] || []).map((l) => [l.url, l])); for (const l of old[k] || []) if (l && l.url && !mp.has(l.url)) mp.set(l.url, l); t[k] = [...mp.values()].slice(0, 40); }
      if (old.photosRemoved && t.photos) { const rm = new Set(old.photosRemoved); t.photos = t.photos.filter((p) => !rm.has(p)); if (!t.photos.length) delete t.photos; }
      delete t.aiIrrelevant; t.addedAt = old.addedAt || new Date().toISOString(); t.updatedAt = new Date().toISOString(); t.aiAt = new Date().toISOString(); t.aiBy = "elle"; t.canon = ver;
      tv.items[c.id] = t; dirty.add(c.cat); out.created++;
    }
    T.set(c, t);
  }
  for (const cat of Object.keys(CATS)) {
    for (const [id, it] of Object.entries(V[cat].items)) {
      if (isJunk(Object.assign({}, it, { id }))) { delete V[cat].items[id]; dirty.add(cat); out.junk = (out.junk || 0) + 1; continue; }
      const c = canonFor(Object.assign({}, it, { category: cat, id }));
      if (!c) continue;
      const t = T.get(c);
      const refs = [].concat(it.url ? [{ url: it.url, title: it.title }] : [], it.sources || []);
      const m = (k, add) => { const mp = new Map((t[k] || []).map((l) => [l.url, l])); for (const l of add) if (l && l.url && !mp.has(l.url)) mp.set(l.url, l); t[k] = [...mp.values()].slice(0, 40); };
      m("sources", refs); m("links", it.links || []);
      if ((!t.photos || !t.photos.length) && it.photos && it.photos.length) t.photos = it.photos.slice(0, 4);
      t.mergedFrom = [...new Set([...(t.mergedFrom || []), cat + "/" + id])].slice(0, 50);
      t.updatedAt = new Date().toISOString();
      delete V[cat].items[id]; dirty.add(cat); dirty.add(c.cat); out.absorbed++;
    }
  }
  for (const cat of dirty) await writeCat(cat, V[cat]);
  if (dirty.size) { STORE_C = null; DOCS = null; }
  out.written = [...dirty];
  return out;
}
async function importItems(list, opts) {
  opts = opts || {};
  await applyCanon().catch(() => null); await seedNewsOnce().catch((e) => console.warn("[news-seed]", e.message));
  const out = { ok: 0, skipped: 0, photos: 0, byCategory: {}, ids: [], refs: [] };
  const groups = new Map();
  const src = (Array.isArray(list) ? list : []).slice(0, 500);
  out.refs = src.map(() => null);
  for (let k = 0; k < src.length; k++) {
    const r = src[k];
    const cat = CATS[r && r.category] ? r.category : null;
    let c = cat && clean(r, cat);
    if (!c || isJunk(c)) { out.skipped++; continue; }
    const cn = canonFor(c);
    if (cn) { const lk = c.links; c = { id: cn.id, category: cn.cat, title: cn.seed.title, sources: [].concat(c.url ? [{ url: c.url, title: c.title }] : [], c.sources || []).slice(0, 20) }; if (lk && lk.length) c.links = lk; }
    const ccat = cn ? cn.cat : cat;
    Object.defineProperty(c, "_k", { value: k, enumerable: false });
    if (!groups.has(ccat)) groups.set(ccat, []);
    groups.get(ccat).push(c);
  }
  for (const [cat, items] of groups) {
    const v = await readCat(cat, true);
    for (const it of items) {
      // Veri adresli fotograflar R2'ye yuklenir, yerine /m/ adresi yazilir
      if (it.photos) {
        const ph = [];
        for (let i = 0; i < it.photos.length; i++) {
          const p = it.photos[i];
          if (/^data:/.test(p)) { const u = await putPhoto(cat, it.id, i, p).catch(() => null); if (u) { ph.push(u); out.photos++; } }
          else ph.push(p);
        }
        it.photos = ph;
        if (!ph.length) delete it.photos;
      }
      const old = v.items[it.id];
      if (!old && Object.keys(v.items).length >= MAX_ITEMS) { out.skipped++; continue; }
      const merged = Object.assign(mergeItem(old, it), { updatedAt: new Date().toISOString(), addedAt: (old && old.addedAt) || new Date().toISOString(), by: opts.by || undefined });
      // Yeni icerik geldi: yapay zeka duzenlemesi yeniden yapilsin (Turkce ozet kalir, basliklar tekrar duzenlenir)
      // Sadece ozet/metin gercekten degistiyse yeniden duzenlenir (ayni sayfa tekrar okununca yapay zeka harcanmaz)
      if (old && old.edited) { for (const k of EDITORIAL) { if (old[k] === undefined) delete merged[k]; else merged[k] = old[k]; } merged.edited = true; merged.category = old.category || merged.category; }
      else if (old && old.aiAt) { if (old.title && it.title !== old.title) merged.title = old.title; const ch = (k) => it[k] && String(it[k]).slice(0, 500) !== String(old[k] || "").slice(0, 500); if (ch("summary") || ch("body")) delete merged.aiAt; else merged.aiAt = old.aiAt; }
      v.items[it.id] = merged;
      out.ok++; out.byCategory[cat] = (out.byCategory[cat] || 0) + 1; out.ids.push(cat + "/" + it.id); out.refs[it._k] = cat + "/" + it.id;
    }
    await writeCat(cat, v);
  }
  out.ids = out.ids.slice(0, 500);
  return out;
}
async function removeItems(ids) {
  const by = new Map();
  for (const x of (Array.isArray(ids) ? ids : []).slice(0, 500)) { const [c, id] = String(x).split("/"); if (CATS[c] && id) { if (!by.has(c)) by.set(c, []); by.get(c).push(id); } }
  let n = 0;
  for (const [c, list] of by) { const v = await readCat(c, true); for (const id of list) if (v.items[id]) { delete v.items[id]; n++; } await writeCat(c, v); }
  return { removed: n };
}

// Kullanicinin ekledigi kaynak linkleri
async function sources() { return (await S.getJson("kb/sources.json", { fresh: true }).catch(() => null)) || { list: [] }; }
async function editSources(body) {
  const v = await sources();
  const m = new Map((v.list || []).map((x) => [x.url, x]));
  for (const x of (Array.isArray(body.add) ? body.add : []).slice(0, 200)) {
    const url = httpUrl(x && (x.url || x));
    if (!url) continue;
    m.set(url, { url, category: CATS[x.category] ? x.category : "auto", note: str(x.note, 200), addedAt: (m.get(url) || {}).addedAt || new Date().toISOString() });
  }
  for (const u of Array.isArray(body.remove) ? body.remove : []) m.delete(String(u));
  v.list = [...m.values()].slice(0, 1000);
  v.updatedAt = new Date().toISOString();
  await S.putJson("kb/sources.json", v);
  return v;
}

// TBA'dan bir sezonun tum etkinlikleri -> yarisma / offseason kayitlari (sunucuda, TBA anahtari burada)
const ETYPE = { 0: "Regional", 1: "District", 2: "District Championship", 3: "Championship Division", 4: "Championship Finals", 5: "District Championship Division", 6: "Festival of Champions", 7: "Remote", 99: "Off-season", 100: "Preseason" };
async function tbaEvents(year, opts) {
  const T = require("./_tba");
  const y = parseInt(year, 10);
  if (!(y >= 1992 && y <= 2100)) throw new Error("Geçersiz yıl");
  const evs = (await T.tba("/events/" + y, 3600000)) || [];
  const items = evs.map((e) => ({
    id: "tba-" + e.key, category: e.event_type === 99 || e.event_type === 100 ? "offseason" : "yarisma",
    title: (e.name || e.key) + (String(e.name || "").includes(String(y)) ? "" : " " + y), year: y, seasons: [y],
    date: e.start_date, endDate: e.end_date, city: e.city, country: e.country,
    location: [e.location_name, e.address].filter(Boolean).join(", "),
    summary: [ETYPE[e.event_type] || e.event_type_string || "Etkinlik", e.district && e.district.display_name ? e.district.display_name + " bölgesi" : "", e.week != null ? "Hafta " + (e.week + 1) : "", [e.city, e.country].filter(Boolean).join(", ")].filter(Boolean).join(" · "),
    url: e.website || "https://www.thebluealliance.com/event/" + e.key,
    tags: [ETYPE[e.event_type] || "", e.district ? e.district.abbreviation : "", "TBA"].filter(Boolean),
    links: [{ url: "https://www.thebluealliance.com/event/" + e.key, title: "The Blue Alliance" }].concat(e.gmaps_url ? [{ url: e.gmaps_url, title: "Harita" }] : []),
    sources: [{ url: "https://www.thebluealliance.com/event/" + e.key, title: "The Blue Alliance: " + (e.name || e.key) }],
    extra: { eventKey: e.key, eventCode: e.event_code, eventType: e.event_type, week: e.week == null ? -1 : e.week + 1 },
  }));
  if (opts && opts.dry) return { year: y, count: items.length, items };
  let ok = 0;
  for (let i = 0; i < items.length; i += 400) ok += (await importItems(items.slice(i, i + 400), opts)).ok;
  return { year: y, events: items.length, imported: ok, offseason: items.filter((x) => x.category === "offseason").length };
}

// ---- TBA gibi takvim/listeler: etkinligin takimlari, takimin yarisma gecmisi ----
const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);
const evCat = (t) => (t === 99 || t === 100 ? "offseason" : "yarisma");
async function eventTeams(key) {
  const T = require("./_tba");
  const l = await withTimeout(T.tba("/event/" + key + "/teams/simple", 6 * 3600000).catch(() => null), 5000);
  return Array.isArray(l) ? l.map((t) => ({ n: t.team_number, name: t.nickname || t.name || "", loc: [t.city, t.state_prov, t.country].filter(Boolean).join(", ") })).sort((a, b) => a.n - b.n) : null;
}
function eventTeamsHtml(list) {
  if (!list) return '<p class="mu">Takım listesi şu an alınamadı (The Blue Alliance).</p>';
  if (!list.length) return '<p class="mu">Bu etkinliğe henüz takım kaydı yok.</p>';
  return `<div class="tt">${list.map((t) => `<a class="tr wl" href="/takim/${t.n}"><img loading="lazy" src="/api/world/team/${t.n}/logo" alt="" onerror="this.style.visibility='hidden'"><b>${t.n}</b><span>${esc(t.name)}</span><small>${esc(t.loc)}</small></a>`).join("")}</div>`;
}
async function teamHistory(n) {
  const T = require("./_tba");
  const [ev, aw] = await withTimeout(Promise.all([T.tba("/team/frc" + n + "/events/simple", 6 * 3600000).catch(() => null), T.tba("/team/frc" + n + "/awards", 6 * 3600000).catch(() => null)]), 5000) || [];
  if (!Array.isArray(ev)) return null;
  const A = {}; for (const a of aw || []) (A[a.event_key] = A[a.event_key] || []).push(a.name);
  return ev.map((e) => ({ key: e.key, year: e.year, name: e.name, date: e.start_date, type: e.event_type, cat: evCat(e.event_type), place: [e.city, e.country].filter(Boolean).join(", "), awards: A[e.key] || [] }))
    .sort((a, b) => b.year - a.year || String(b.date).localeCompare(String(a.date)));
}
async function eventItemFromTba(key) {
  const T = require("./_tba");
  const e = await withTimeout(T.tba("/event/" + key, 6 * 3600000).catch(() => null), 5000);
  if (!e || !e.key) return null;
  const y = e.year;
  return { id: "tba-" + e.key, category: evCat(e.event_type), title: (e.name || e.key) + (String(e.name || "").includes(String(y)) ? "" : " " + y), year: y, seasons: [y], date: e.start_date, endDate: e.end_date, city: e.city, country: e.country,
    location: [e.location_name, e.address].filter(Boolean).join(", "), summary: [ETYPE[e.event_type] || "Etkinlik", e.district && e.district.display_name ? e.district.display_name + " bölgesi" : "", e.week != null ? "Hafta " + (e.week + 1) : "", [e.city, e.country].filter(Boolean).join(", ")].filter(Boolean).join(" · "),
    url: e.website || "https://www.thebluealliance.com/event/" + e.key, tags: [ETYPE[e.event_type] || "", e.district ? e.district.abbreviation : "", "TBA"].filter(Boolean),
    links: [{ url: "https://www.thebluealliance.com/event/" + e.key, title: "The Blue Alliance" }], sources: [{ url: "https://www.thebluealliance.com/event/" + e.key, title: "The Blue Alliance: " + (e.name || e.key) }],
    extra: { eventKey: e.key, eventCode: e.event_code, eventType: e.event_type, week: e.week == null ? -1 : e.week + 1 } };
}

// ---- Okuma / arama ----
const fold = (s) => String(s || "").toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i");
const hay = (it) => fold([it.title, it.summary, it.summaryTr, it.vendor, it.partNumber, it.city, it.country, (it.tags || []).join(" ")].join(" "));
async function all(cats) {
  const out = [];
  for (const c of cats || Object.keys(CATS)) { const v = await readCat(c); for (const it of Object.values(v.items)) out.push(it); }
  return out;
}
const FAMOUS_RE = /^(?:(?:REV|CTRE|WCP|AndyMark|NI|Limelight)\s+)?(roboRIO|SystemCore|Kraken X\d+|Falcon 500|Minion|Talon (?:FX|FXS|SRX)|Victor SPX|CANcoder|Pigeon 2|CANivore|CANdle|CANrange|NEO(?: 550| Vortex| Brushless)?|SPARK (?:MAX|Flex)|Power Distribution Hub|Pneumatic Hub|Through Bore Encoder|MAXSwerve|MK4i|MK4n|MK5|Limelight|Vivid|VH-109|Radio Power Module)\b/i;
// Onay: parcalar ve projeler hep gorunur; digerleri yalnizca onaylanmissa (elle onay, elle duzenleme,
// elle yazilmis kayit ya da TBA'nin resmi etkinlik verisi) sitede ve API'de gosterilir.
const OPEN_CATS = new Set(["parca", "proje"]);
function approved(it) { return !!it && (OPEN_CATS.has(it.category) || !!it.approved || !!it.edited || !!it.canon || /^tba-/.test(String(it.id || ""))); }
async function approveItems(ids, value) {
  const by = new Map(); let n = 0;
  for (const x of (Array.isArray(ids) ? ids : []).slice(0, 2000)) { const [c, id] = String(x).split("/"); if (CATS[c] && id) { if (!by.has(c)) by.set(c, []); by.get(c).push(id); } }
  for (const [c, list] of by) { const v = await readCat(c, true); for (const id of list) { const it = v.items[id]; if (!it) continue; if (value === false) delete it.approved; else { it.approved = true; it.approvedAt = new Date().toISOString(); } n++; } await writeCat(c, v); }
  STORE_C = null; DOCS = null; TREV = null; LINKER = null;
  return { ok: true, changed: n };
}
function famousPart(it) { return it.category === "parca" && ((it.tags || []).includes("Ünlü parça") || FAMOUS_RE.test(it.title || "")) ? 1 : 0; }
function brief(it) {
  const o = { id: it.id, category: it.category, title: it.title };
  for (const k of ["summary", "year", "seasons", "date", "endDate", "city", "country", "vendor", "partNumber", "price", "amount", "deadline", "url", "tags"]) if (it[k] != null) o[k] = k === "summary" ? String(it[k]).slice(0, 400) : it[k];
  if (it.summaryTr) o.summary = String(it.summaryTr).slice(0, 400);
  if (it.aiIrrelevant) o.aiIrrelevant = true;
  if (!approved(it)) o.pending = true;
  if (it.aiAt) o.aiAt = it.aiAt;
  if (famousPart(it)) o.famous = true;
  if (it.photos && it.photos.length) o.photo = it.photos[0];
  if (it.logo && !it.aiIrrelevant) { o.logo = it.logo; if (!o.photo) o.photo = it.logo; }
  return o;
}
async function search(q) {
  await applyCanon().catch(() => null); await seedNewsOnce().catch((e) => console.warn("[news-seed]", e.message));
  q = q || {};
  q = q || {};
  const cats = String(q.category || "").split(",").filter((c) => CATS[c]);
  let list = await all(cats.length ? cats : null);
  const words = fold(q.q).split(/\s+/).filter(Boolean).slice(0, 8);
  if (words.length) list = list.filter((it) => { const h = hay(it); return words.every((w) => h.includes(w)); });
  const season = parseInt(q.season || q.year, 10);
  if (season) list = list.filter((it) => it.year === season || (it.seasons || []).includes(season));
  if (q.vendor) { const v = fold(q.vendor); list = list.filter((it) => fold(it.vendor).includes(v)); }
  if (q.tag) { const t = fold(q.tag); list = list.filter((it) => (it.tags || []).some((x) => fold(x) === t)); }
  if (q.team) { const n = parseInt(q.team, 10); list = list.filter((it) => (it.teams || []).includes(n)); }
  if (q.all !== true) list = list.filter(approved);
  if (q.pending === "1") list = list.filter((it) => !approved(it)); else if (q.pending === "0") list = list.filter(approved);
  if (q.has === "photo") list = list.filter((it) => it.photos && it.photos.length);
  if (q.ai === "1") list = list.filter((it) => it.aiAt); else if (q.ai === "0") list = list.filter((it) => !it.aiAt);
  const sort = q.sort === "ai" ? (a, b) => String(b.aiAt || "").localeCompare(String(a.aiAt || "")) : q.sort === "title" ? (a, b) => a.title.localeCompare(b.title, "tr") : q.sort === "date" ? (a, b) => String(b.date || b.year || "").localeCompare(String(a.date || a.year || "")) : (a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
  // Parcalarda: unlu parcalar (roboRIO, SystemCore, Kraken, NEO...) once, sonra fotografli olanlar
  if (q.category === "parca" && !q.sort) list.sort((a, b) => (famousPart(b) - famousPart(a)) || ((b.photos && b.photos.length ? 1 : 0) - (a.photos && a.photos.length ? 1 : 0)) || sort(a, b));
  else list.sort(sort);
  const limit = Math.min(200, Math.max(1, parseInt(q.limit, 10) || 50)), offset = Math.max(0, parseInt(q.offset, 10) || 0);
  return { total: list.length, offset, limit, hasMore: offset + limit < list.length, items: list.slice(offset, offset + limit).map(q.full ? (x) => x : brief), categories: Object.keys(CATS) };
}
async function get(cat, id) { if (!CATS[cat]) return null; const v = await readCat(cat); return v.items[id] || null; }
// Arastirma uygulamasi icin: zaten olan kayitlar (tekrar arastirmamak icin)
async function known() {
  const out = [];
  for (const it of await all()) out.push([it.category + "/" + it.id, it.url || "", String(it.updatedAt || "").slice(0, 10)]);
  return { count: out.length, items: out };
}
// ---- Depo kullanimi ve veri optimizasyonu ----
const R2_FREE = 10 * 1024 ** 3; // Cloudflare R2 ucretsiz kota: 10 GB
let STORE_C = null;
async function storageInfo(fresh) {
  if (!fresh && STORE_C && Date.now() - STORE_C.t < 600000) return STORE_C.v;
  let cursor, total = 0, files = 0; const by = {};
  for (let i = 0; i < 200; i++) {
    const r = await S.list({ cursor, limit: 1000 });
    for (const b of r.blobs) { const k = b.pathname.split("/")[0] + (b.pathname.includes("/") ? "/" : ""); by[k] = by[k] || { files: 0, bytes: 0 }; by[k].files++; by[k].bytes += b.size; total += b.size; files++; }
    if (!r.hasMore) break; cursor = r.cursor;
  }
  const gb = (x) => Math.round((x / 1024 ** 3) * 1000) / 1000;
  const v = { backend: S.backend ? S.backend() : "", files, usedBytes: total, usedMB: Math.round(total / 1024 / 1024 * 10) / 10, usedGB: gb(total), limitGB: 10, freeGB: gb(Math.max(0, R2_FREE - total)), percent: Math.round(total / R2_FREE * 10000) / 100,
    byFolder: Object.entries(by).sort((a, b) => b[1].bytes - a[1].bytes).map(([k, x]) => ({ folder: k, files: x.files, MB: Math.round(x.bytes / 1024 / 1024 * 100) / 100 })), at: new Date().toISOString() };
  STORE_C = { t: Date.now(), v };
  return v;
}
// Gereksiz alanlari at: bos degerler, magaza ic etiketleri, ozetin aynisi olan govde, anlamsiz ozetler, tekrar eden foto/link
const JUNK_TAG = /^(combinedListing|SEARCHANISE|Migrated Product$|View All$|All Products$|hidden$|__|filter[-_:]|meta-|YGroup_|badge[-_:]|_)/i;
function slim(it) {
  const o = {};
  for (const [k, v] of Object.entries(it)) {
    if (v == null || v === "" || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length)) continue;
    o[k] = v;
  }
  if (o.tags) { o.tags = [...new Set(o.tags.filter((t) => t && !JUNK_TAG.test(t)))]; if (!o.tags.length) delete o.tags; }
  for (const k of ["summary", "body"]) if (/^(documentation|description|details|overview|features|specifications?)$/i.test(String(o[k] || "").trim())) delete o[k];
  if (o.body && o.summary) { const b = o.body.replace(/\s+/g, " ").trim(), sm = o.summary.replace(/\s+/g, " ").trim(); if (b === sm || sm.startsWith(b) || (b.startsWith(sm) && b.length - sm.length < 80)) delete o.body; }
  if (o.photos) o.photos = [...new Set(o.photos)];
  for (const k of ["links", "sources"]) if (o[k]) { const m = new Map(); for (const l of o[k]) if (l && l.url && !m.has(l.url)) m.set(l.url, l); o[k] = [...m.values()]; }
  if (o.sections) { o.sections = o.sections.filter((x) => x && x.title && String(x.text || "").trim()); if (!o.sections.length) delete o.sections; }
  if (o.facts) { const m = new Map(); for (const f of o.facts) if (f && f.k && f.v && !m.has(f.k)) m.set(f.k, f); o.facts = [...m.values()]; if (!o.facts.length) delete o.facts; }
  return o;
}
async function optimize() {
  const out = { before: 0, after: 0, categories: {} };
  out.canon = await applyCanon(true).catch((e) => ({ error: String(e.message || e) }));
  for (const c of Object.keys(CATS)) {
    const v = await readCat(c, true);
    const b = JSON.stringify(v).length;
    for (const [id, it] of Object.entries(v.items)) v.items[id] = slim(fixDeep(it));
    const a = JSON.stringify(v).length;
    if (a < b) await writeCat(c, v);
    out.before += b; out.after += Math.min(a, b);
    out.categories[c] = { items: Object.keys(v.items).length, KB_before: Math.round(b / 1024), KB_after: Math.round(Math.min(a, b) / 1024) };
  }
  out.savedKB = Math.round((out.before - out.after) / 1024); out.before = Math.round(out.before / 1024) + " KB"; out.after = Math.round(out.after / 1024) + " KB";
  STORE_C = null;
  return out;
}

async function stats() {
  const out = {};
  let total = 0, updatedAt = null;
  for (const c of Object.keys(CATS)) {
    const v = await readCat(c); const vals = Object.values(v.items); const n = vals.filter((x) => approved(Object.assign({ category: c }, x))).length;
    out[c] = { name: CATS[c].tr, count: n, pending: vals.length - n, updatedAt: v.updatedAt || null }; total += n;
    if (v.updatedAt && (!updatedAt || v.updatedAt > updatedAt)) updatedAt = v.updatedAt;
  }
  return { total, updatedAt, categories: out };
}


// ---- Yapay zeka ile duzenleme: dogru kategori, temiz baslik, Turkce ozet ve bolum basliklari, bilgi kutusu ----
const AI_SYS = "Sen bir FRC (FIRST Robotics Competition) ansiklopedisi editörüsün. Sana otomatik toplanmış bir kayıt verilecek. " +
  "Yalnızca kayıtta yazanları kullan, bilgi uydurma. Yalnızca JSON döndür:\n" +
  "{\"relevant\":true/false (kayıt FRC, FIRST, robotik eğitimi, FRC parçası/şirketi/takımı/kişisi ile gerçekten ilgili mi),\n" +
  "\"category\":\"kural|veri|yarisma|offseason|kickoff|parca|proje|hibe|kurulus|kisi|sirket|olay\",\n" +
  "\"title\":\"temiz başlık (site adı, 'Shop', '| Home' gibi ekler olmadan; özel adlar ve ürün adları çevrilmez)\",\n" +
  "\"summary_tr\":\"Türkçe 2-4 cümlelik ansiklopedik özet\",\n" +
  "\"section_titles\":[\"verilen her bölüm başlığının sırasıyla Türkçesi\"],\n" +
  "\"facts\":[{\"k\":\"Türkçe etiket\",\"v\":\"değer\"}] (en fazla 10; kuruluş yılı, ülke, üretici, sezon, kişi rolü gibi kayıtta geçen önemli bilgiler),\n" +
  "\"contact\":{\"email\":[],\"phone\":[],\"address\":\"\"} (yalnızca metinde/verilen iletişim verisinde açıkça yazan resmî iletişim bilgileri),\n" +
  "\"photo_ok\":[konuyla gerçekten ilgili fotoğrafların sıra numaraları (0'dan); logo, ikon, bayrak, reklam, alakasız kişi/yer fotoğrafı, süs görseli olanları ÇIKAR; hiçbiri uygun değilse []],\n" +
    "\"seasons\":[metinde FRC sezonu olarak geçen yıllar], \"teams\":[metinde geçen FRC takım numaraları], \"vendor\":\"parça ise üretici\", \"tags\":[\"en fazla 6 kısa Türkçe etiket\"]}\n" +
  "Kategoriler: kural=oyun kuralları/kılavuz, veri=istatistik siteleri/API/yazılım kütüphaneleri, yarisma=resmî yarışma etkinliği, offseason=sezon dışı etkinlik, kickoff=sezon oyunu/kickoff, parca=satılan robot parçası, proje=açık kaynak kod/CAD projesi, hibe=hibe/burs/destek programı, kurulus=vakıf/dernek/takım/topluluk/okul (kurum), kisi=gerçek bir insan (kurucu, mentor, mühendis, iş insanı, gönüllü; biyografi), sirket=şirket/sponsor/üretici, olay=haber/duyuru/forum konusu.";
const AI_ARTICLE = "\nBu kayıt bir web sitesinden alındı; metinde menü, çerez uyarısı, iletişim formu, 'abone ol', telif satırı gibi site kalıntıları olabilir. " +
  "Ek olarak \"article\":[{\"title\":\"Türkçe bölüm başlığı\",\"text\":\"Türkçe ansiklopedik paragraflar\"}] alanını yaz: kaynaktaki bilgileri Wikipedia makalesi gibi, üçüncü şahıs ve tarafsız dille (\"biz\", \"vakfımız\" gibi ifadeler olmadan) yeniden düzenle; " +
  "site kalıntılarını, çerez/form/iletişim formu metinlerini at; yalnızca kaynakta geçen bilgileri kullan; 2-6 bölüm (örn. Tarihçe, Faaliyetler, FRC ile ilişkisi, Misyon ve vizyon). " +
  "Başlık sayfanın değil kaydın konusunun adı olsun ('Hakkımızda', 'Ana Sayfa', 'About' gibi başlıkları kurumun/ürünün adıyla değiştir).";
const isWiki = (it) => (it.tags || []).includes("Wikipedia") || /wikipedia\.org/.test(it.url || "");
function aiInput(it) {
  const o = { title: it.title, category: it.category, url: it.url || "", vendor: it.vendor || "", summary: String(it.summary || "").slice(0, 1500),
    facts: (it.facts || []).slice(0, 15), sections: (it.sections || []).slice(0, 30).map((x) => ({ title: x.title, text: String(x.text || "").slice(0, 300) })),
    body: String(it.body || "").slice(0, isWiki(it) ? 1500 : 6000), tags: it.tags || [], seasons: it.seasons || [],
    photos: (it.photos || []).map((u, i) => i + ": " + String(u).split("?")[0].split("/").slice(-2).join("/")), contact: it.contact || null };
  if (!isWiki(it)) o.sections = (it.sections || []).slice(0, 30).map((x) => ({ title: x.title, text: String(x.text || "").slice(0, 1200) }));
  return JSON.stringify(o).slice(0, isWiki(it) ? 14000 : 24000);
}
// Kurum/sirket sitesinden iletisim bilgisi (ana sayfa + iletisim sayfasi), sunucuda
const CONTACT_CATS = ["kurulus", "sirket", "hibe", "veri", "offseason"];
function contactFromHtml(html, base) {
  const txt = String(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ");
  const email = new Set(), phone = new Set(), social = {};
  for (const m of String(html).matchAll(/href=["']mailto:([^"'?]+)/gi)) email.add(decodeURIComponent(m[1]).trim().toLowerCase());
  for (const m of String(html).matchAll(/href=["']tel:([^"']+)/gi)) phone.add(m[1].replace(/[^\d+]/g, ""));
  for (const m of txt.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g)) if (!/\.(png|jpe?g|webp|gif)$|example|sentry|wixpress/i.test(m[0])) email.add(m[0].toLowerCase());
  for (const m of txt.matchAll(/(?:\+90|0)\s?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}|\+1[\s.-]?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g)) phone.add(m[0].replace(/[^\d+]/g, ""));
  for (const m of String(html).matchAll(/href=["'](https?:\/\/(?:www\.|tr\.)?(instagram\.com|twitter\.com|x\.com|linkedin\.com|youtube\.com|facebook\.com|tiktok\.com)\/[^"'?#]+)/gi)) { if (/sharer|share|intent|login|policies|privacy/i.test(m[1])) continue; const k = m[2].replace(/\.com$/, "").replace(/^x$/, "twitter"); if (!social[k]) social[k] = m[1]; }
  const ad = /<address[^>]*>([\s\S]*?)<\/address>/i.exec(html);
  let address = ad ? ad[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300) : "";
  if (!address) { const m = /(?:Adres|Address)\s*:?\s*(.{15,140}?(?:\d{5}|Türkiye|Turkey|USA|İstanbul|Ankara|İzmir)(?:[^.|•]{0,30}?(?:Türkiye|Turkey|USA))?)(?=\s|$)/i.exec(txt); if (m) address = m[1].trim(); }
  const contactLink = (/href=["']([^"']*(?:iletisim|iletişim|contact)[^"']*)["']/i.exec(html) || [])[1];
  return { c: cleanContact({ email: [...email], phone: [...phone], address, social }), contactLink: contactLink ? (() => { try { return new URL(contactLink, base).href; } catch (e) { return ""; } })() : "" };
}
async function siteContact(url) {
  const get = async (u) => { const r = await fetch(u, { headers: { "User-Agent": "Mozilla/5.0 (compatible; BumperMediaBot/1.0)" }, signal: AbortSignal.timeout(6000), redirect: "follow" }); if (!r.ok) throw new Error(r.status); return (await r.text()).slice(0, 600000); };
  let home; try { home = new URL(url).origin; } catch (e) { return null; }
  const a = contactFromHtml(await get(url).catch(() => ""), url);
  let c = a.c || {};
  const link = a.contactLink && a.contactLink.startsWith(home) ? a.contactLink : "";
  if ((!c.email || !c.phone) && link) { const b = contactFromHtml(await get(link).catch(() => ""), link); if (b.c) c = Object.assign({}, b.c, c, { social: Object.assign({}, b.c.social || {}, c.social || {}) }); }
  return cleanContact(c);
}
// Etkinlik/kurum sitesinden kapak fotografi (og:image) ve logo
const BAD_MEDIA = /favicon|sprite|pixel|1x1|spacer|blank|placeholder|loader|spinner|flag|payment|gravatar|wp-includes|emoji|\.svg(\?|$)|data:/i;
function mediaFromHtml(html, base) {
  const abs = (u) => { try { const x = new URL(String(u || "").replace(/&amp;/g, "&").trim(), base).href; return /^https?:/.test(x) ? x : ""; } catch (e) { return ""; } };
  const meta = (n) => { const m = new RegExp('<meta[^>]+(?:property|name)=["\']' + n + '["\'][^>]*>', "i").exec(html); const c = m && /content=["\']([^"\']+)/i.exec(m[0]); return c ? abs(c[1]) : ""; };
  const photos = [meta("og:image"), meta("og:image:url"), meta("twitter:image")].filter((u) => u && !BAD_MEDIA.test(u));
  let logo = "";
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) { const t = m[0]; if (!/logo/i.test(t)) continue; const s2 = /\s(?:data-src|src)=["\']([^"\']+)/i.exec(t); const u = s2 && abs(s2[1]); if (u && !/data:/.test(u)) { logo = u; break; } }
  if (!logo) { const m = /<link[^>]+rel=["\'](?:apple-touch-icon|apple-touch-icon-precomposed)["\'][^>]*>/i.exec(html); const h = m && /href=["\']([^"\']+)/i.exec(m[0]); if (h) logo = abs(h[1]); }
  return { photos: [...new Set(photos)].slice(0, 3), logo };
}
async function siteMedia(url) {
  if (!httpUrl(url) || /thebluealliance\.com|firstinspires\.org|frc-events|wikipedia\.org|youtube\.com|facebook\.com|instagram\.com/i.test(url)) return null;
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; BumperMediaBot/1.0)" }, signal: AbortSignal.timeout(5000), redirect: "follow" });
  if (!r.ok || !/html/i.test(r.headers.get("content-type") || "")) return null;
  return mediaFromHtml((await r.text()).slice(0, 400000), r.url || url);
}
const MEDIA_CATS = ["yarisma", "offseason", "kurulus", "hibe", "sirket", "parca"];
const needMedia = (cat, it) => MEDIA_CATS.includes(cat) && !it.mediaAt && !it.aiIrrelevant && (cat !== "parca" || !(it.photos || []).length);
function applyMedia(cat, cur, m) {
  cur.mediaAt = new Date().toISOString();
  if (!m) return;
  if (m.logo && !cur.logo && cat !== "parca") cur.logo = m.logo; // parcada sitenin logosu degil urun fotografi istenir
  if (m.photos.length) { const rm = new Set(cur.photosRemoved || []); const add = m.photos.filter((p) => !rm.has(p)); if (add.length) cur.photos = [...new Set([...(cur.photos || []), ...add])].slice(0, 30); }
}
async function ensureMedia(cat, it) {
  if (!needMedia(cat, it)) return it;
  let m = null; try { m = await siteMedia(it.url); } catch (e) {}
  const v = await readCat(cat, true), cur = v.items[it.id]; if (!cur) return it;
  applyMedia(cat, cur, m);
  await writeCat(cat, v);
  return Object.assign({}, it, { mediaAt: cur.mediaAt, logo: cur.logo, photos: cur.photos });
}
// Toplu: fotografi/logosu olmayan kayitlar icin siteden kapak fotografi ve logo (6 paralel)
async function mediaBatch({ category, budgetMs = 50000 } = {}) {
  const t0 = Date.now(), cats = category && MEDIA_CATS.includes(category) ? [category] : MEDIA_CATS;
  let done = 0, found = 0, left = 0;
  for (const c of cats) {
    if (Date.now() - t0 > budgetMs - 8000) { for (const c2 of cats.slice(cats.indexOf(c))) left += Object.values((await readCat(c2, true)).items).filter((x) => needMedia(c2, x)).length; break; }
    const v = await readCat(c, true);
    const todo = Object.values(v.items).filter((x) => needMedia(c, x));
    const res = new Map(); let i = 0;
    const worker = async () => { while (i < todo.length && Date.now() - t0 < budgetMs - 8000) { const it = todo[i++]; let m = null; try { m = await siteMedia(it.url); } catch (e) {} res.set(it.id, m); } };
    await Promise.all(Array.from({ length: 6 }, worker));
    if (res.size) {
      const v2 = await readCat(c, true);
      for (const [id, m] of res) { const cur = v2.items[id]; if (!cur) continue; applyMedia(c, cur, m); done++; if (m && (m.photos.length || m.logo)) found++; }
      await writeCat(c, v2);
    }
    left += todo.length - res.size;
  }
  return { done, found, left };
}
async function aiOne(it) {
  if (CONTACT_CATS.includes(it.category) && it.url && !isWiki(it) && !(it.contact && (it.contact.email || it.contact.phone))) {
    try { const c = await siteContact(it.url); if (c) it = Object.assign({}, it, { contact: Object.assign({}, c, it.contact || {}) }); } catch (e) {}
  }
  const LLM = require("./_llm");
  const web = !isWiki(it);
  const r = await LLM.chat({ messages: [{ role: "system", content: AI_SYS + (web ? AI_ARTICLE : "") }, { role: "user", content: aiInput(it) }], temperature: 0.2, max_tokens: web ? 3500 : 1400 }, { budgetMs: 25000 });
  if (r.status !== 200) throw new Error((r.json && r.json.error && (r.json.error.message || r.json.error)) || "HTTP " + r.status);
  const t = String(r.json.choices[0].message.content || "");
  const j = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
  return { j, provider: r.json.provider, it };
}
function aiApply(it, j, provider) {
  const o = Object.assign({}, it);
  if (j.title && str(j.title, 200)) o.title = str(j.title, 200);
  if (j.summary_tr) o.summaryTr = str(j.summary_tr, 1500);
  if (Array.isArray(j.section_titles) && o.sections) o.sections = o.sections.map((x, i) => (j.section_titles[i] && str(j.section_titles[i], 120) ? Object.assign({}, x, { titleTr: str(j.section_titles[i], 120) }) : x));
  if (Array.isArray(j.facts)) { const have = new Set((o.facts || []).map((f) => f.k.toLowerCase())); const add = j.facts.map((f) => ({ k: str(f && f.k, 60), v: str(f && f.v, 400) })).filter((f) => f.k && f.v && !have.has(f.k.toLowerCase())).slice(0, 10); if (add.length) o.facts = (o.facts || []).concat(add).slice(0, 50); }
  const ys = years(j.seasons); if (ys.length) o.seasons = [...new Set([...(o.seasons || []), ...ys])].sort();
  const tm = (Array.isArray(j.teams) ? j.teams : []).map((x) => parseInt(x, 10)).filter((n) => n > 0 && n < 100000); if (tm.length) o.teams = [...new Set([...(o.teams || []), ...tm])].slice(0, 200);
  if (j.vendor && !o.vendor) o.vendor = str(j.vendor, 120);
  if (Array.isArray(j.tags)) o.tags = [...new Set([...(o.tags || []), ...j.tags.map((x) => str(x, 40)).filter(Boolean).slice(0, 6)])].slice(0, 30);
  if (Array.isArray(j.photo_ok) && o.photos && o.photos.length) { const keep = new Set(j.photo_ok.map((x) => parseInt(x, 10))); const ok = o.photos.filter((_, i) => keep.has(i)), bad = o.photos.filter((_, i) => !keep.has(i)); if (bad.length) o.photosRemoved = [...new Set([...(o.photosRemoved || []), ...bad])].slice(0, 30); if (ok.length) o.photos = ok; else delete o.photos; }
  if (j.contact) { const c = cleanContact(j.contact); if (c) o.contact = Object.assign({}, c, o.contact || {}, { social: Object.assign({}, c.social || {}, (o.contact || {}).social || {}) }); }
  if (Array.isArray(j.article)) { const art = j.article.map((x) => ({ title: str(x && x.title, 120), text: str(x && x.text, 6000) })).filter((x) => x.title && x.text).slice(0, 12); if (art.length) o.article = art; }
  if (j.relevant === false) { o.aiIrrelevant = true; o.tags = [...new Set([...(o.tags || []), "Alakasız olabilir"])]; } else delete o.aiIrrelevant;
  o.aiAt = new Date().toISOString(); o.aiBy = provider || "";
  const cat = CATS[j.category] ? j.category : it.category;
  return { item: o, cat };
}
async function aiBatch(opts) {
  opts = opts || {};
  const t0 = Date.now(), budget = opts.budgetMs || 45000;
  const cats = opts.category && CATS[opts.category] ? [opts.category] : Object.keys(CATS);
  const want = new Set((Array.isArray(opts.ids) ? opts.ids : []).map(String));
  const todo = [];
  for (const c of cats) { const v = await readCat(c, true); for (const it of Object.values(v.items)) { const key = c + "/" + it.id; if (want.size ? want.has(key) : it.edited || c === "wiki" ? false : (c === "parca" && !opts.category && !famousPart(it)) ? false : opts.force ? true : !it.aiAt) todo.push(key); } }
  const out = { done: 0, moved: 0, irrelevant: 0, errors: 0, lastError: null, left: todo.length, changes: [] };
  const queue = todo.slice(0, Math.max(1, Math.min(200, opts.limit || 60)));
  const results = [];
  let qi = 0;
  async function worker() {
    while (qi < queue.length && Date.now() - t0 < budget - 38000) {
      const key = queue[qi++]; const [c, id] = key.split("/");
      const v = await readCat(c); const it = v.items[id]; if (!it) continue;
      try { const x = await aiOne(it); results.push({ from: c, id, r: aiApply(x.it, x.j, x.provider) }); }
      catch (e) { out.errors++; out.lastError = String(e.message || e); if (/kota|429|beklemede|yapılandırılmamış/i.test(out.lastError)) { qi = queue.length; } }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  // Yaz: kategori basina bir kez; kategori degisenler tasinir
  const touched = new Map();
  const getV = async (c) => { if (!touched.has(c)) touched.set(c, await readCat(c, true)); return touched.get(c); };
  for (const x of results) {
    const src = await getV(x.from), it = x.r.item;
    if (x.r.cat !== x.from) {
      const dst = await getV(x.r.cat); delete src.items[x.id];
      it.category = x.r.cat; dst.items[x.id] = dst.items[x.id] ? Object.assign(mergeItem(dst.items[x.id], it), { aiAt: it.aiAt }) : it; out.moved++;
      out.changes.push({ id: x.id, from: x.from, to: x.r.cat, title: it.title });
    } else src.items[x.id] = it;
    if (it.aiIrrelevant) out.irrelevant++;
    out.done++;
  }
  for (const [c, v] of touched) await writeCat(c, v);
  out.left = Math.max(0, todo.length - out.done);
  return out;
}
// Kisileri kurumlardan ayir (yapay zekasiz, hizli): bilgi kutusunda dogum/olum, ozette "(born 1952)" / "(d. 1952)" / "(1949–2019)"
const PERSON_FACT = /^(born|died|doğum|doğdu|ölüm|öldü|spouse|eş|children|çocuk(lar)?|alma mater|education|eğitim|occupation|occupations|meslek|nationality|uyruk)$/i;
function looksPerson(it) {
  const f = (it.facts || []).filter((x) => PERSON_FACT.test(String(x.k).trim())).length;
  if (f >= 2 || (it.facts || []).some((x) => /^(born|doğum|died|ölüm)$/i.test(String(x.k).trim()))) return true;
  const sm = String(it.summary || "").slice(0, 300);
  if (/\((?:born|b\.|d\.|doğum|doğ\.)\s[^)]*\d{4}|\(\s*\d{4}\s*[–-]\s*\d{4}\s*\)|\(\d{1,2}\s\w+\s\d{4}\s*[–-]/i.test(sm)) return true;
  // "X Y is an American engineer/inventor/founder..." / "Türk iş insanı, mühendis..."
  return /^[^.]{3,80}?\b(is|was) (an?|the) ([A-Z][\w-]+ ){0,3}(engineer|inventor|entrepreneur|businessman|businesswoman|business ?person|founder|co-founder|philanthropist|professor|educator|scientist|physicist|author|writer|politician|executive|investor|mentor|teacher|designer|astronaut|ceo|president|chairman|racing driver|lecturer)\b/i.test(sm)
    || /\b(türk|amerikalı)?\s*(iş insanı|işinsanı|iş adamı|mühendis|mucit|girişimci|hayırsever|akademisyen|bilim insanı|öğretmen|yazar|siyasetçi)(dir|dır|tir|tır)?[.,]/i.test(sm.slice(0, 200)) && /\(d\.|doğum|\d{4}\)/i.test(sm);

}
function fixDeep(x) { if (typeof x === "string") return fixEnc(x); if (Array.isArray(x)) return x.map(fixDeep); if (x && typeof x === "object") { const o = {}; for (const k in x) o[k] = fixDeep(x[k]); return o; } return x; }
async function reclassPeople() {
  // bakim: eski kayitlardaki bozuk karakterleri duzelt
  let fixed = 0;
  for (const c of Object.keys(CATS)) {
    const v = await readCat(c, true); let ch = false;
    for (const [id, it] of Object.entries(v.items)) { const j = JSON.stringify(it); if (j.indexOf("\\ufffd") < 0 && j.indexOf("\uFFFD") < 0) continue; v.items[id] = fixDeep(it); ch = true; fixed++; }
    if (ch) await writeCat(c, v);
  }
  const dst = await readCat("kisi", true); let moved = 0;
  for (const c of ["kurulus", "sirket", "olay", "veri"]) {
    const v = await readCat(c, true); let ch = false;
    for (const [id, it] of Object.entries(v.items)) if (looksPerson(it)) { delete v.items[id]; dst.items[id] = Object.assign(dst.items[id] ? mergeItem(dst.items[id], it) : it, { category: "kisi" }); ch = true; moved++; }
    if (ch) await writeCat(c, v);
  }
  if (moved) await writeCat("kisi", dst);
  return { moved, fixed };
}
// Sayfa acilinca (takim sayfasi gibi): duzenlenmemis kayit o an yapay zeka ile duzeltilir ve kaydedilir
const AI_TRY = new Map(), AI_IP = new Map();
function ipLimited(ip, max) { const now = Date.now(), m = (AI_IP.get(ip) || []).filter((t) => now - t < 3600000); if (m.length >= max) return true; m.push(now); AI_IP.set(ip, m); return false; }
// Yuklenen dosya parcasi: yapay zeka kategoriyi, basligi, Turkce ozeti ve makaleyi yazar; bir parca = bir AI cagrisi

// Haber dosyasi: bir metindeki (or. Gemini/ChatGPT sohbeti, haber taslaklari) her haberi ayri "olay" kaydi yapar.
// Ayni haberin Turkce/Ingilizce surumleri tek kayit olur; yonetici yukledigi icin kayitlar dogrudan onayli yayina girer.
const NEWS_SYS = "Sen bir FRC/FTC/FLL haber editörüsün. Verilen metin bir sohbetten ya da taslaklardan alınmış haber metinleri içerir. " +
  "Metindeki HER AYRI HABERİ çıkar. Aynı haberin Türkçe ve İngilizce sürümleri, kısa/uzun başlık denemeleri TEK haberdir: başlık ve açıklamayı metinde yazıldığı gibi al (Türkçesini title/summary'ye, İngilizcesini title_en/summary_en'e koy; yalnızca bir dil varsa diğerini boş bırak, çeviri uydurma). " +
  "Sohbet soruları, yorumlar, nasıl yapılır açıklamaları, prompt taslakları, kişiler hakkında araştırmalar ve haber olmayan her şeyi atla. Uydurma bilgi ekleme; metinde olmayan tarih/yer yazma. " +
  "Yalnızca şu JSON'u döndür: {\"news\":[{\"title\":\"Türkçe başlık\",\"title_en\":\"İngilizce başlık (varsa)\",\"summary\":\"Türkçe açıklama (metindeki gibi)\",\"summary_en\":\"İngilizce açıklama (varsa)\",\"date\":\"YYYY-MM-DD ya da boş\",\"city\":\"\",\"country\":\"\",\"organizer\":\"düzenleyen takım/kurum\",\"teams\":[takım numaraları],\"tags\":[\"FRC\",...],\"links\":[\"metinde geçen http adresleri\"]}]}";
// Yapay zekasiz: "Başlık/Açıklama" ya da "Title/Description" bicimli dosya, ya da tek gonderi (ilk satir baslik)

// Tek seferlik haber yuklemesi: Bumper Media Gemini haber arsivi (133 haber). Depoda isaret varsa bir daha calismaz.
let NEWS_SEED_AT = 0;
async function seedNewsOnce() {
  if (Date.now() - NEWS_SEED_AT < 10 * 60e3) return; NEWS_SEED_AT = Date.now();
  const flag = await S.getJson("kb/seed-news1.json", { fresh: true }).catch(() => null);
  if (flag && flag.done) return;
  const list = require("./_seeds_news1.json");
  let ok = 0; for (let i = 0; i < list.length; i += 30) ok += (await addNews(list.slice(i, i + 30), "haber arşivi (Gemini)")).ok;
  await S.putJson("kb/seed-news1.json", { done: true, ok, at: new Date().toISOString() }); // ayni basliklar birlesir, tekrar calismasi zararsiz
}
async function newsParse(o) {
  o = o || {};
  const P = require("./_news_parse");
  const text = String(o.text || "").slice(0, 3e6);
  let news = Array.isArray(o.news) ? o.news : o.post ? P.parsePost(text) : P.parseNews(text);
  if (o.post && Array.isArray(o.photos) && news[0]) news = [Object.assign({}, news[0], { photos: o.photos.filter((p) => typeof p === "string" && p.length < 3e6).slice(0, 6) })].concat(news.slice(1));
  if (!news.length) return { ok: 0, found: 0, reason: "metinde haber bulunamadı" };
  let ok = 0, ids = [], titles = [], pages = [];
  for (let i = 0; i < news.length; i += 30) { const r = await addNews(news.slice(i, i + 30), o.by || "haber"); ok += r.ok; ids = ids.concat(r.ids); titles = titles.concat(r.titles); pages = pages.concat(r.pages || []); }
  return { ok, found: news.length, ids, titles, pages };
}
async function newsImport(o) {
  o = o || {};
  const text = str(o.text, 12000).replace(/\\?\[span\\?_\d+\\?\]\((start|end)\\?_span\)/g, "");
  if (text.replace(/\s+/g, " ").length < 60) return { ok: 0, skipped: 1, reason: "metin çok kısa" };
  const LLM = require("./_llm");
  const r = await LLM.chat({ messages: [{ role: "system", content: NEWS_SYS }, { role: "user", content: text }], temperature: 0.1, max_tokens: 4000 }, { budgetMs: 25000 });
  if (r.status !== 200) throw new Error((r.json && r.json.error && (r.json.error.message || r.json.error)) || "HTTP " + r.status);
  const t = String(r.json.choices[0].message.content || "");
  let j; try { j = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); } catch (e) { return { ok: 0, skipped: 1, reason: "yapay zekâ yanıtı okunamadı" }; }
  const out = await addNews(j.news, "haber dosyası");
  if (!out.ok) return { ok: 0, skipped: 1, reason: "bu parçada haber yok" };
  return Object.assign(out, { provider: r.json.provider });
}
// Yapilandirilmis haber listesini "olay" kaydi olarak ekler ve onaylar (panel, APK ve MCP kullanir)
async function addNews(news, by) {
  const list = (Array.isArray(news) ? news : []).slice(0, 30).map((n) => {
    n = n || {};
    const title = str(n && (n.title || n.title_en), 200); if (!title) return null;
    const en = str(n.summary_en, 4000), sections = en || n.title_en ? [{ title: "English", level: 1, text: (n.title_en ? str(n.title_en, 200) + "\n\n" : "") + (en || "") }] : [];
    const facts = [].concat(n.organizer ? [{ k: "Düzenleyen", v: str(n.organizer, 200) }] : [], n.title_en ? [{ k: "İngilizce başlık", v: str(n.title_en, 200) }] : []);
    return { category: "olay", title, summary: str(n.summary || n.summary_en, 3000), sections, date: n.date, city: n.city, country: n.country,
      location: n.location, teams: n.teams, tags: [].concat(n.tags || [], ["Bumper Media haberi"]), facts: facts.concat(n.when ? [{ k: "Tarih", v: str(n.when, 120) }] : []),
      links: (n.links || []).map((u) => ({ url: u })), photos: Array.isArray(n.photos) ? n.photos.slice(0, 6) : undefined };
  }).filter(Boolean);
  if (!list.length) return { ok: 0, ids: [], titles: [] };
  const imp = await importItems(list, { by: by || "haber" });
  // Metin zaten editorden geldi: toplu yapay zeka duzenlemesi bunlari yeniden yazmasin
  if (imp.ids.length) { const v = await readCat("olay", true), now = new Date().toISOString(); for (const k of imp.ids) { const it = v.items[k.split("/")[1]]; if (it && !it.aiAt) it.aiAt = now; } await writeCat("olay", v); await approveItems(imp.ids, true); }
  const pages = imp.ids.map((x) => SITE + keyPath(x));
  const indexnow = pages.length ? await require("./_indexnow").news(pages).catch(() => null) : null; // Bing/Yandex'e aninda bildir
  return { ok: imp.ok, ids: imp.ids, titles: list.map((x) => x.title), pages, indexnow };
}
async function fileImport(o) {
  o = o || {};
  const name = str(o.name, 120).replace(/\.[a-z0-9]{1,5}$/i, "") || "dosya", text = str(o.text, 12000);
  if (text.replace(/\s+/g, " ").length < 40) return { ok: 0, skipped: 1, reason: "metin çok kısa" };
  const part = Math.max(1, parseInt(o.part, 10) || 1), total = Math.max(part, parseInt(o.total, 10) || 1);
  const base = clean({ id: "dosya-" + name + (total > 1 ? "-" + part : ""), title: name + (total > 1 ? " (" + part + "/" + total + ")" : ""), body: text, tags: ["Yüklenen dosya"] }, "olay");
  const x = await aiOne(base); const r = aiApply(x.it, x.j, x.provider);
  const cat = r.cat, v = await readCat(cat, true), old = v.items[base.id];
  v.items[base.id] = Object.assign(mergeItem(old, Object.assign(r.item, { category: cat })), { updatedAt: new Date().toISOString(), addedAt: (old && old.addedAt) || new Date().toISOString(), by: "dosya" });
  await writeCat(cat, v);
  return { ok: 1, id: base.id, category: cat, title: r.item.title, irrelevant: !!r.item.aiIrrelevant };
}
async function aiFixOne(cat, id, ip) {
  const key = cat + "/" + id, last = AI_TRY.get(key);
  if (last && Date.now() - last < 600000) return null; // ayni kayit icin 10 dk icinde tekrar deneme yok
  if (ipLimited(ip || "x", 5)) return null;
  AI_TRY.set(key, Date.now());
  const v0 = await readCat(cat, true), it = v0.items[id];
  if (!it || it.aiAt) return null;
  const x = await aiOne(it);
  const r = aiApply(x.it, x.j, x.provider);
  const v = await readCat(cat, true); if (!v.items[id]) return null;
  if (r.cat !== cat) {
    const dst = await readCat(r.cat, true); delete v.items[id];
    r.item.category = r.cat; dst.items[id] = dst.items[id] ? Object.assign(mergeItem(dst.items[id], r.item), { aiAt: r.item.aiAt }) : r.item;
    await writeCat(r.cat, dst);
  } else v.items[id] = r.item;
  await writeCat(cat, v);
  return { cat: r.cat, item: r.item };
}
// ---- Sayfalar: /kaynaklar, /kaynaklar/<kategori>, /kaynaklar/<kategori>/<id> ----
const SITE = "https://bumpermedia.online";
// Haberler (olay kategorisi) kendi adresinde: /haber/<id>; diger kayitlar /kaynaklar/<kategori>/<id>
const keyPath = (k) => (String(k).startsWith("olay/") ? "/haber/" + String(k).slice(5) : "/kaynaklar/" + k);
const itemPath = (it) => keyPath(it.category + "/" + it.id);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const imgSrc = (u) => (/^\/m\//.test(u) || httpUrl(u) ? u : "");
const P = require("./_panel");
const KB_PANEL = `main{max-width:1180px!important;padding:18px 16px 40px!important}
.card{background:var(--p-surf)!important;border:1px solid var(--p-line)!important;border-radius:20px!important;padding:14px!important;transition:border-color .15s,transform .15s}
.card:hover{border-color:color-mix(in srgb,var(--p-g) 45%,var(--p-line))!important;transform:translateY(-1px)}
.card img{border-radius:14px!important;background:var(--p-raise)!important}
.card h3{font-weight:700}.card h3 a{color:var(--p-ink)}
.chip{border:1px solid var(--p-line)!important;background:var(--p-hov);border-radius:999px!important;padding:2px 10px!important;color:var(--p-ink)}
.info{background:var(--p-surf)!important;border:1px solid var(--p-line)!important;border-radius:20px!important;padding:12px!important}
.info .ib{background:var(--p-plate)!important;color:#FFB800;border-radius:12px;margin:0 0 10px!important;padding:8px!important}
.info th{color:var(--p-mute);font-weight:600;font-size:.85em}
.info td,.info th{border-top:1px solid var(--p-line);padding:5px 6px}
.toc{background:var(--p-surf)!important;border:1px solid var(--p-line)!important;border-radius:16px!important;padding:12px 18px!important}
.rt tr{border-top:1px solid var(--p-line)!important}
.tt{border-top:0!important;gap:8px}
.tt .tr{background:var(--p-surf);border:1px solid var(--p-line)!important;border-radius:14px;padding:9px 10px!important}
.tt .tr:hover{border-color:color-mix(in srgb,var(--p-g) 45%,var(--p-line))!important;background:var(--p-surf)!important}
.tt .tr b{color:#FFB800!important;background:var(--p-plate);border:1px solid rgba(255,184,0,.3);border-radius:8px;text-align:center;padding:3px 0;align-self:center;font-variant-numeric:tabular-nums}
details.sec{background:var(--p-surf);border:1px solid var(--p-line)!important;border-radius:18px;padding:4px 16px;margin:10px 0}
details.sec>summary h2{margin:12px 0}
form:not(.psearch) input:not([type=checkbox]):not([type=radio]),form textarea,form select{background:var(--p-surf)!important;border:1px solid var(--p-line)!important;border-radius:12px!important;color:var(--p-ink)!important;padding:9px 14px!important}
main>form input[name=q]{width:min(420px,100%)!important}
table{border-color:var(--p-line)}
.gal img{border-radius:14px!important}
ol.refs a{color:var(--p-g)}`;
function shell(title, desc, canon, body, head) {
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} – Bumper Media</title><meta name="description" content="${esc(String(desc).slice(0, 300))}"><link rel="canonical" href="${SITE + canon}"><link rel="icon" href="/favicon.ico"><meta name="robots" content="max-image-preview:large"><link rel="alternate" type="application/rss+xml" title="Bumper Media FRC Haberleri" href="${SITE}/haberler/rss.xml">${head || ""}
${P.MODE}
<style>:root{--bg:#fff;--fg:#202122;--mu:#54595d;--ln:#a2a9b1;--a:#3366cc;--card:#f8f9fa}@media (prefers-color-scheme:dark){:root:not([data-mode=light]){--bg:#101418;--fg:#eaecf0;--mu:#a2a9b1;--ln:#3a3f45;--a:#88a3e8;--card:#1a1f24}}:root[data-mode=dark]{--bg:#101418;--fg:#eaecf0;--mu:#a2a9b1;--ln:#3a3f45;--a:#88a3e8;--card:#1a1f24}
body{margin:0;font:15px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--bg);color:var(--fg)}main{max-width:1100px;margin:0 auto;padding:16px}a{color:var(--a);text-decoration:none}h1{font:400 2rem Georgia,serif;border-bottom:1px solid var(--ln);margin:.4em 0}h2{font:400 1.35rem Georgia,serif;border-bottom:1px solid var(--ln);margin-top:26px}.mu{color:var(--mu);font-size:.88em}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}.card{background:var(--card);border:1px solid var(--ln);border-radius:10px;padding:12px;overflow:hidden}.card img{width:100%;height:150px;object-fit:contain;background:#fff;border-radius:6px}.card h3{margin:.3em 0;font-size:1.02rem}
.chip{display:inline-block;border:1px solid var(--ln);border-radius:20px;padding:1px 9px;margin:2px;font-size:.82em}.info{float:right;width:300px;max-width:100%;margin:0 0 12px 16px;border:1px solid var(--ln);background:var(--card);padding:10px;font-size:.9em}.info img{width:100%;background:#fff}.info th{text-align:left;padding-right:8px;vertical-align:top}
ol.refs{font-size:.9em}ol.refs li{margin:4px 0}form input{padding:7px 10px;border:1px solid var(--ln);border-radius:8px;background:var(--bg);color:var(--fg);width:260px;max-width:100%}.gal{display:flex;flex-wrap:wrap;gap:8px}.gal img{height:140px;background:#fff;border-radius:6px}.info .ib{font-weight:700;text-align:center;padding:4px;background:var(--ln);margin:-10px -10px 8px}.info table{width:100%;border-collapse:collapse}.info tr{border-top:1px solid var(--ln)}.info th,.info td{padding:5px 4px}
details.sec{border-bottom:1px solid var(--ln);clear:none}details.sec>summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:8px}details.sec>summary::-webkit-details-marker{display:none}details.sec>summary::before{content:"›";display:inline-block;font-size:1.4em;color:var(--mu);transition:transform .15s;width:14px}details.sec[open]>summary::before{transform:rotate(90deg)}details.sec>summary h2,details.sec>summary h3{border:0;margin:12px 0}details.sec details.sec{margin-left:14px;border-bottom:0}
.toc{display:inline-block;border:1px solid var(--ln);background:var(--card);padding:8px 14px;margin:10px 0;font-size:.92em}.toc ol{margin:4px 0;padding-left:20px}.rt{width:100%;border-collapse:collapse;font-size:.88em}.rt th{text-align:left;width:150px;vertical-align:top;padding:5px 8px 5px 0;color:var(--mu)}.rt td{padding:5px 0;word-break:break-word}.rt tr{border-top:1px solid var(--ln)}
.info .lg{text-align:center;padding:6px 0}.info .lg img{max-width:160px;max-height:110px;width:auto;object-fit:contain;background:#fff;border-radius:6px;padding:4px}.tt .tr img{width:34px;height:34px;object-fit:contain;background:#fff;border-radius:6px;grid-row:span 2}.tt .tr.wl{grid-template-columns:40px 56px 1fr}
.tt{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));border-top:1px solid var(--ln)}.tt .tr{display:grid;grid-template-columns:62px 1fr;column-gap:8px;padding:7px 4px;border-bottom:1px solid var(--ln);color:var(--fg)}.tt .tr:hover{background:var(--card)}.tt .tr b{color:var(--a);grid-row:span 2}.tt .tr small{color:var(--mu)}
@media(max-width:640px){.info{float:none;width:auto;margin:0 0 12px}}</style>${P.style({ "--bg": "bg", "--fg": "ink", "--mu": "mute", "--ln": "line", "--a": "g", "--card": "surf" }, KB_PANEL)}</head>
<body>${P.topbar(/^\/haberler/.test(canon) ? "haberler" : /^\/kaynaklar\/belgeler/.test(canon) ? "belgeler" : "wiki", /^\/haberler/.test(canon) ? { action: "/kaynaklar", ph: "Wiki'de ara" } : null)}<main>${body}
<p class="mu" style="margin-top:30px">Bu sayfalar <a href="/indir/bumper-arastirma.apk">Bumper Araştırma</a> uygulamasıyla açık kaynaklardan toplanır; her kaydın kaynakçası sayfanın altında verilir.</p></main></body></html>`;
}
// Kaynakca: numarali, site adi ve erisim tarihiyle (Vikipedi bicimine yakin)
function kaynakca(it) {
  const seen = new Set(), refs = [];
  for (const l of [].concat(it.sources || [], it.url ? [{ url: it.url, title: it.title + " – resmî sayfa" }] : [])) { if (l && l.url && !seen.has(l.url)) { seen.add(l.url); refs.push(l); } }
  if (!refs.length) return "";
  const day = String(it.updatedAt || it.addedAt || "").slice(0, 10);
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };
  return `<h2>Kaynakça</h2><ol class="refs">${refs.map((l) => `<li>"<a rel="nofollow noopener" href="${esc(l.url)}">${esc(l.title || l.url)}</a>". <i>${esc(host(l.url))}</i>.${l.date ? " " + esc(l.date) + "." : ""}${day ? " Erişim tarihi: " + esc(day) + "." : ""}</li>`).join("")}</ol>`;
}
function card(it) {
  const ph = (it.photos && it.photos.map(imgSrc).find(Boolean)) || (it.logo && httpUrl(it.logo));
  const meta = [it.vendor, it.year || (it.seasons && it.seasons.join(", ")), it.date, [it.city, it.country].filter(Boolean).join(", ")].filter(Boolean).join(" · ");
  return `<div class="card">${ph ? `<a href="${esc(itemPath(it))}"><img loading="lazy" src="${esc(ph)}" alt="${esc(it.title)}"></a>` : ""}<h3><a href="${esc(itemPath(it))}">${esc(it.title)}</a></h3>${meta ? `<div class="mu">${esc(meta)}</div>` : ""}${it.summary ? `<div>${esc(String(it.summary).slice(0, 180))}${it.summary.length > 180 ? "…" : ""}</div>` : ""}</div>`;
}
const SOC = { instagram: "Instagram", twitter: "X (Twitter)", linkedin: "LinkedIn", youtube: "YouTube", facebook: "Facebook", tiktok: "TikTok", github: "GitHub" };
function contactRows(c) {
  if (!c) return [];
  const r = [];
  if (c.email && c.email.length) r.push(["E-posta", c.email.map((e) => `<a href="mailto:${esc(e)}">${esc(e)}</a>`).join("<br>")]);
  if (c.phone && c.phone.length) r.push(["Telefon", c.phone.map((p) => `<a href="tel:${esc(p)}">${esc(p)}</a>`).join("<br>")]);
  if (c.address) r.push(["Adres", esc(c.address)]);
  if (c.social && Object.keys(c.social).length) r.push(["Sosyal medya", Object.entries(c.social).map(([k, u]) => `<a rel="nofollow noopener" href="${esc(u)}">${esc(SOC[k] || k)}</a>`).join(" · ")]);
  return r;
}

// Belgeler ve kaynaklar: tum kayitlardaki baglanti/kaynaklari turune gore toplar (PDF, video, CAD, kod...)
const DOC_TYPES = { pdf: "📄 PDF", belge: "📝 Belge / tablo", sunum: "📊 Sunum", arsiv: "🗜️ Arşiv (zip)", video: "🎬 Video", cad: "📐 CAD", kod: "💻 Kod", site: "🌐 Web sayfası" };
function docType(u) {
  const x = String(u).toLowerCase().split(/[?#]/)[0];
  if (/\.pdf$/.test(x)) return "pdf";
  if (/\.(ppt|pptx|key|odp)$/.test(x) || /docs\.google\.com\/presentation/.test(x)) return "sunum";
  if (/\.(doc|docx|xls|xlsx|csv|odt|ods|rtf|txt)$/.test(x) || /docs\.google\.com\/(document|spreadsheets)/.test(x)) return "belge";
  if (/\.(zip|rar|7z|tar|gz)$/.test(x)) return "arsiv";
  if (/youtube\.com|youtu\.be|vimeo\.com|\.(mp4|wmv|mov|avi|webm)$/.test(x)) return "video";
  if (/cad\.onshape\.com|grabcad\.com|\.(step|stp|stl|sldprt|sldasm|iges|igs|f3d)$/.test(x)) return "cad";
  if (/github\.com|gitlab\.com|bitbucket\.org/.test(x)) return "kod";
  return "site";
}
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };
let DOCS = null;
async function docIndex() {
  if (DOCS && Date.now() - DOCS.at < 5 * 60e3) return DOCS;
  const map = new Map(), hosts = new Map();
  for (const it of await all()) {
    if (!approved(it)) continue;
    const ref = { category: it.category, id: it.id, title: it.title };
    const year = it.year || (it.seasons && it.seasons[0]) || (it.date ? parseInt(String(it.date).slice(0, 4), 10) : null) || null;
    const ls = [].concat(it.links || [], it.sources || [], it.url ? [{ url: it.url, title: it.title }] : []);
    const seenHost = new Set();
    for (const l of ls) {
      if (!l || !l.url) continue;
      const h = hostOf(l.url); if (!h) continue;
      if (!seenHost.has(h)) { seenHost.add(h); hosts.set(h, (hosts.get(h) || 0) + 1); }
      let d = map.get(l.url);
      if (!d) { d = { url: l.url, title: l.title || "", type: docType(l.url), host: h, year, items: [] }; map.set(l.url, d); }
      if (!d.title && l.title) d.title = l.title;
      if (d.items.length < 5 && !d.items.some((r) => r.id === ref.id && r.category === ref.category)) d.items.push(ref);
    }
  }
  const list = [...map.values()];
  const counts = {}; for (const k of Object.keys(DOC_TYPES)) counts[k] = 0; for (const d of list) counts[d.type]++;
  DOCS = { at: Date.now(), list, counts, hosts: [...hosts.entries()].sort((a, b) => b[1] - a[1]).map(([host, items]) => ({ host, items })) };
  return DOCS;
}
async function docs(q) {
  q = q || {};
  const ix = await docIndex();
  let list = ix.list;
  const tur = String(q.tur || q.type || "");
  if (DOC_TYPES[tur]) list = list.filter((d) => d.type === tur); else if (!q.site) list = list.filter((d) => d.type !== "site");
  if (q.site) { const h = String(q.site).toLowerCase(); list = list.filter((d) => d.host === h || d.host.endsWith("." + h)); }
  const y = parseInt(q.sezon || q.year, 10); if (y) list = list.filter((d) => d.year === y);
  const words = fold(q.q).split(/\s+/).filter(Boolean).slice(0, 8);
  if (words.length) list = list.filter((d) => { const t = fold(d.title + " " + d.url + " " + d.items.map((r) => r.title).join(" ")); return words.every((w) => t.includes(w)); });
  list = list.slice().sort((a, b) => (b.year || 0) - (a.year || 0) || String(a.title || a.url).localeCompare(String(b.title || b.url), "tr"));
  const limit = Math.min(200, Math.max(1, parseInt(q.limit, 10) || 100)), offset = Math.max(0, parseInt(q.offset, 10) || 0);
  return { total: list.length, offset, limit, hasMore: offset + limit < list.length, types: DOC_TYPES, counts: ix.counts, hosts: ix.hosts.slice(0, 80), items: list.slice(offset, offset + limit) };
}
async function docsPage(q) {
  const r = await docs(Object.assign({}, q, { limit: 100 }));
  const qs = (o) => { const p = Object.assign({ tur: q.tur, site: q.site, sezon: q.sezon, q: q.q }, o); const s = Object.entries(p).filter(([, v]) => v).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&"); return "/kaynaklar/belgeler" + (s ? "?" + s : ""); };
  const chips = `<p><a class="chip" href="${qs({ tur: "", site: "" })}"${!q.tur ? ' style="font-weight:700"' : ""}>Tüm belgeler</a>${Object.entries(DOC_TYPES).map(([k, t]) => `<a class="chip" href="${qs({ tur: k })}"${q.tur === k ? ' style="font-weight:700"' : ""}>${t} (${r.counts[k]})</a>`).join("")}</p>`;
  const rows = r.items.map((d) => `<li><span class="chip">${esc(DOC_TYPES[d.type])}</span> <a rel="nofollow noopener" target="_blank" href="${esc(d.url)}"><b>${esc(d.title || d.url)}</b></a> <span class="mu">· ${esc(d.host)}${d.year ? " · " + d.year : ""}</span><br><span class="mu">Geçtiği kayıt: ${d.items.map((x) => `<a href="/kaynaklar/${x.category}/${esc(x.id)}">${esc(x.title)}</a>`).join(", ")}</span></li>`).join("");
  const hosts = r.hosts.map((h) => `<a class="chip" href="${qs({ site: h.host, tur: "" })}">${esc(h.host)} <span class="mu">${h.items}</span></a>`).join("");
  return shell("Belgeler ve kaynaklar – FRC Kaynakları", "FRC kılavuzları, PDF'ler, oyun animasyonları, CAD ve kod bağlantıları ile kaynak siteler tek yerde.", "/kaynaklar/belgeler",
    `<h1>Belgeler ve kaynaklar</h1><p class="mu">Wiki kayıtlarındaki tüm belge ve bağlantılar türüne göre. Dosyalar kaynağından açılır, burada saklanmaz.</p>
<form action="/kaynaklar/belgeler">${q.tur ? `<input type="hidden" name="tur" value="${esc(q.tur)}">` : ""}<input name="q" value="${esc(q.q || "")}" placeholder="Ara: manual, 2019, swerve, CAD…"></form>
${chips}${q.site ? `<p>Site: <b>${esc(q.site)}</b> · <a href="${qs({ site: "" })}">kaldır</a></p>` : ""}
<h2>${r.total} sonuç</h2><ol class="refs" start="${r.offset + 1}">${rows || '<p class="mu">Bu filtrede belge yok.</p>'}</ol>
${r.offset ? `<a href="${qs({ offset: Math.max(0, r.offset - r.limit) })}">← Önceki</a> ` : ""}${r.hasMore ? `<a href="${qs({ offset: r.offset + r.limit })}">Sonraki →</a>` : ""}
<h2>Kaynak siteler</h2><p class="mu">Kayıtların en çok dayandığı siteler (sayı = kaç kayıtta geçtiği). Tıklayınca o sitenin bağlantıları listelenir.</p><p>${hosts}</p>`);
}

// ---- Turkiye'deki tum FRC etkinlikleri (TBA + wiki'deki TBA disi off-season'lar) ----
const TR_RE = /^(turkey|türkiye|turkiye)$/i;
let TREV = null;
async function trEvents() {
  if (TREV && Date.now() - TREV.at < 3600e3) return TREV.list;
  const T = require("./_tba");
  const now = new Date().getFullYear();
  const years = []; for (let y = 2009; y <= now + 1; y++) years.push(y);
  const lists = await Promise.all(years.map((y) => withTimeout(T.tba("/events/" + y, 6 * 3600e3).catch(() => null), 9000)));
  const out = [];
  lists.forEach((evs, i) => { for (const e of evs || []) if (TR_RE.test(String(e.country || "").trim())) out.push({ key: e.key, year: years[i], name: e.name || e.key, date: e.start_date || "", endDate: e.end_date || "", city: e.city || "", type: ETYPE[e.event_type] || e.event_type_string || "Etkinlik", off: e.event_type === 99 || e.event_type === 100, cat: evCat(e.event_type), id: "tba-" + e.key }); });
  // Wiki'de olup TBA'da olmayan Turkiye etkinlikleri (eski off-season'lar vb.)
  for (const it of await all(["yarisma", "offseason"])) {
    if (/^tba-/.test(it.id) || !approved(it) || !TR_RE.test(String(it.country || "").trim()) || !it.date) continue;
    out.push({ key: "", year: parseInt(it.date, 10), name: it.title, date: it.date, endDate: it.endDate || "", city: it.city || "", type: it.category === "offseason" ? "Off-season" : "Yarışma", off: it.category === "offseason", cat: it.category, id: it.id });
  }
  out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  TREV = { at: Date.now(), list: out };
  return out;
}
function trEventsHtml(list) {
  const by = new Map(); for (const e of list) { if (!by.has(e.year)) by.set(e.year, []); by.get(e.year).push(e); }
  const reg = list.filter((e) => !e.off).length, off = list.length - reg;
  const first = list.length ? Math.min(...list.map((e) => e.year)) : null;
  const row = (e) => `<li><span class="mu">${esc(e.date ? e.date.slice(5).split("-").reverse().join(".") : "")}${e.endDate && e.endDate !== e.date ? "–" + esc(e.endDate.slice(5).split("-").reverse().join(".")) : ""}</span> <a href="/kaynaklar/${e.cat}/${esc(e.id)}">${esc(e.name)}</a> <span class="chip">${esc(e.off ? "Off-season" : e.type)}</span>${e.city ? ` <span class="mu">· ${esc(e.city)}</span>` : ""}</li>`;
  return `<p><b>${list.length}</b> etkinlik · <b>${reg}</b> resmî yarışma · <b>${off}</b> off-season${first ? " · " + first + "'den bu yana" : ""}</p>` +
    [...by.entries()].sort((a, b) => b[0] - a[0]).map(([y, es]) => `<h3>${y} <span class="mu">(${es.length})</span></h3><ul>${es.map(row).join("")}</ul>`).join("") +
    `<p class="mu">Kaynak: The Blue Alliance; TBA'da olmayan etkinlikler wiki kayıtlarından. Eksik bir etkinlik varsa araştırma uygulamasıyla eklenebilir.</p>`;
}
async function trEventsPage() {
  const list = await trEvents();
  return shell("Türkiye'deki FRC yarışmaları ve off-season'lar – FRC Kaynakları", "Türkiye'de yapılan tüm FIRST Robotics Competition regional yarışmaları ve off-season etkinlikleri, yıl yıl.", "/kaynaklar/turkiye",
    `<h1>Türkiye'deki FRC yarışmaları ve off-season'lar</h1><p class="mu">Fikret Yüksel Vakfı'nın düzenlediği resmî regional yarışmalar ile takımların ve vakfın off-season etkinlikleri. Bkz. <a href="/kaynaklar/kurulus/fikret-yuksel-vakfi">Fikret Yüksel Vakfı</a>.</p>${trEventsHtml(list)}`);
}

// ---- Elle duzenleme (admin paneli) ----
// Duzenlenen kayit "edited" isaretlenir: tarayici/yapay zeka/birlestirme basligini, ozetini ve bolumlerini bir daha ezmez.
const EDIT_KEYS = ["title", "summary", "body", "url", "year", "date", "endDate", "city", "country", "location", "vendor", "partNumber", "price", "amount", "deadline", "tags", "teams", "links", "sources", "facts", "sections", "photos", "seasons", "contact"];
const EDITORIAL = ["title", "summary", "summaryTr", "body", "sections", "facts", "tags", "article"];
async function editItem(key, patch, opts) {
  opts = opts || {};
  const [cat, id] = String(key || "").split("/");
  if (!CATS[cat] || !id) throw Object.assign(new Error("Geçersiz kayıt"), { code: 400 });
  const v = await readCat(cat, true);
  const old = v.items[id];
  if (!old) throw Object.assign(new Error("Kayıt bulunamadı"), { code: 404 });
  patch = patch || {};
  const merged = Object.assign({}, old);
  for (const k of EDIT_KEYS) if (k in patch) merged[k] = patch[k];
  const c = clean(Object.assign({}, merged, { id }), cat);
  if (!c) throw Object.assign(new Error("Başlık boş olamaz"), { code: 400 });
  const out = Object.assign({}, old);
  for (const k of EDIT_KEYS) if (k in patch) { if (c[k] == null) delete out[k]; else out[k] = c[k]; }
  if ("logo" in patch) { const u = httpUrl(patch.logo); if (u) out.logo = u; else delete out.logo; }
  if ("summary" in patch) delete out.summaryTr;
  if ("sections" in patch || "body" in patch) delete out.article;
  if (out.tags) { out.tags = out.tags.filter((t) => t !== "Alakasız olabilir"); if (!out.tags.length) delete out.tags; }
  delete out.aiIrrelevant;
  const now = new Date().toISOString();
  Object.assign(out, { edited: true, editedAt: now, editedBy: String(opts.by || "admin").slice(0, 80), updatedAt: now, aiAt: old.aiAt || now });
  let dest = cat;
  if (patch.category && CATS[patch.category] && patch.category !== cat) {
    dest = patch.category; out.category = dest;
    const dv = await readCat(dest, true);
    if (dv.items[id]) throw Object.assign(new Error("Hedef kategoride aynı adlı kayıt var"), { code: 409 });
    dv.items[id] = out; delete v.items[id];
    await writeCat(dest, dv); await writeCat(cat, v);
  } else { v.items[id] = out; await writeCat(cat, v); }
  STORE_C = null; DOCS = null; TREV = null;
  return { ok: true, key: dest + "/" + id, page: "/kaynaklar/" + dest + "/" + encodeURIComponent(id), item: out };
}

// Takim sayfasi fotograflari (arsiv + TBA): yonetici gizler; liste R2'de
const TPR_KEY = "kb/team-photos-removed.json"; let TPR = null, TPR_AT = 0;
async function teamPhotosRemoved() {
  if (TPR && Date.now() - TPR_AT < 60e3) return TPR;
  TPR = (await S.getJson(TPR_KEY).catch(() => null)) || {}; TPR_AT = Date.now(); return TPR;
}
async function removeTeamPhoto(n, url, by) {
  n = parseInt(n, 10); url = String(url || "");
  if (!(n > 0 && n < 100000) || !/^(https:\/\/|\/)/.test(url) || url.length > 2000) throw Object.assign(new Error("Geçersiz istek"), { code: 400 });
  const m = (await S.getJson(TPR_KEY).catch(() => null)) || {};
  m[n] = [...new Set([...(m[n] || []), url])].slice(-200);
  await S.putJson(TPR_KEY, m); TPR = m; TPR_AT = Date.now();
  return { ok: true, hidden: m[n].length, by: String(by || "").slice(0, 40) };
}

// Yonetici: bir fotografi kayittan kaldirir (tekrar eklenmesin diye photosRemoved'a yazilir)
async function removePhoto(key, url, by) {
  const [cat, id] = String(key || "").split("/");
  if (!CATS[cat] || !id || !url) throw Object.assign(new Error("Geçersiz istek"), { code: 400 });
  const v = await readCat(cat, true), it = v.items[id];
  if (!it) throw Object.assign(new Error("Kayıt bulunamadı"), { code: 404 });
  const u = String(url), before = (it.photos || []).length;
  it.photos = (it.photos || []).filter((p) => p !== u && imgSrc(p) !== u);
  if (it.photos.length === before) throw Object.assign(new Error("Fotoğraf bu kayıtta yok"), { code: 404 });
  if (!it.photos.length) delete it.photos;
  it.photosRemoved = [...new Set([...(it.photosRemoved || []), u])].slice(-50);
  it.updatedAt = new Date().toISOString(); it.photoEditBy = String(by || "admin").slice(0, 80);
  await writeCat(cat, v); STORE_C = null; DOCS = null;
  return { ok: true, left: (it.photos || []).length };
}

// ---- Wiki gibi duzenleme: herkes oneri gonderir, yonetici onaylayinca yayina girer ----
const SUG_KEY = "kb/suggestions.json";
const SUG_FIELDS = ["title", "summary", "sections", "facts", "links", "sources", "photos", "tags", "year", "date", "endDate", "city", "country", "url", "vendor", "partNumber", "price"];
async function readSug() { return (await S.getJson(SUG_KEY, { fresh: true }).catch(() => null)) || { list: [] }; }
async function suggest(body, ip) {
  body = body || {};
  if (body.website) return { ok: true }; // bot tuzagi
  if (ipLimited("sug|" + ip, 10)) throw Object.assign(new Error("Çok fazla öneri; bir saat sonra tekrar dene"), { code: 429 });
  const isNew = !!body.isNew;
  let cat = String(body.category || ""), id = "", old = null;
  if (isNew) { if (!CATS[cat]) throw Object.assign(new Error("Kategori seç"), { code: 400 }); }
  else {
    [cat, id] = String(body.key || "").split("/");
    old = CATS[cat] && id ? await get(cat, id) : null;
    if (!old || !approved(old)) throw Object.assign(new Error("Sayfa bulunamadı"), { code: 404 });
  }
  const raw = body.patch || {}, patch = {};
  for (const k of SUG_FIELDS) if (k in raw) patch[k] = raw[k];
  const c = clean(Object.assign({}, old || {}, patch, { id: id || "oneri" }), cat);
  if (!c) throw Object.assign(new Error("Başlık boş olamaz"), { code: 400 });
  const diff = {}, before = {};
  for (const k of Object.keys(patch)) { const nv = c[k] == null ? null : c[k], ov = old && old[k] != null ? old[k] : null; if (JSON.stringify(nv) !== JSON.stringify(ov)) { diff[k] = nv; before[k] = ov; } }
  if (!Object.keys(diff).length) throw Object.assign(new Error("Değişiklik yok"), { code: 400 });
  if (JSON.stringify(diff).length > 60000) throw Object.assign(new Error("Öneri çok uzun"), { code: 413 });
  const v = await readSug();
  if (v.list.filter((x) => x.status === "bekliyor").length >= 500) throw Object.assign(new Error("Öneri kuyruğu dolu, sonra tekrar dene"), { code: 503 });
  const sid = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const ipH = require("crypto").createHash("sha256").update(String(ip) + "|bm").digest("hex").slice(0, 12);
  v.list.unshift({ sid, isNew, category: cat, key: isNew ? null : cat + "/" + id, title: c.title, patch: diff, before, note: str(body.note, 300), name: str(body.name, 60), ip: ipH, at: new Date().toISOString(), status: "bekliyor" });
  v.list = v.list.slice(0, 1500);
  await S.putJson(SUG_KEY, v);
  return { ok: true, sid };
}
async function suggestions(status) { const v = await readSug(); return { list: v.list.filter((x) => !status || x.status === status).slice(0, 200), pending: v.list.filter((x) => x.status === "bekliyor").length }; }
async function resolveSuggestion(sid, action, by) {
  const v = await readSug();
  const x = v.list.find((y) => y.sid === sid);
  if (!x) throw Object.assign(new Error("Öneri bulunamadı"), { code: 404 });
  if (x.status !== "bekliyor") throw Object.assign(new Error("Bu öneri zaten " + x.status), { code: 409 });
  let r = null;
  if (action === "uygula") {
    const who = "öneri" + (x.name ? ": " + x.name : "") + " · onay: " + (by || "admin");
    if (x.isNew) {
      const imp = await importItems([Object.assign({ category: x.category }, x.patch)], { by: who });
      const key = imp.ids && imp.ids[0];
      if (!key) throw Object.assign(new Error("Sayfa oluşturulamadı"), { code: 400 });
      await editItem(key, {}, { by: who }); await approveItems([key], true);
      r = { key, page: "/kaynaklar/" + key };
    } else r = await editItem(x.key, x.patch, { by: who });
    x.status = "uygulandı";
  } else x.status = "reddedildi";
  x.resolvedAt = new Date().toISOString(); x.resolvedBy = String(by || "admin").slice(0, 80);
  await S.putJson(SUG_KEY, v);
  return { ok: true, status: x.status, page: r && r.page };
}
function editPage(q, it) {
  const isNew = !it;
  const fx = (a) => (a || []).map((f) => f.k + ": " + f.v).join("\n");
  const lx = (a) => (a || []).map((l) => l.url + (l.title ? " | " + l.title : "")).join("\n");
  const sx = (a) => (a || []).map((x) => (x.level === 2 ? "### " : "## ") + (x.titleTr || x.title) + "\n" + (x.text || "")).join("\n\n");
  const V = it || {};
  const F = [["title", "Başlık", "in", V.title], ["summary", "Özet (giriş paragrafı)", "ta", V.summaryTr || V.summary, 4], ["sections", "Bölümler – her bölüm \"## Başlık\" satırıyla başlar, altına metin yazılır (alt başlık: ###)", "ta", sx(V.sections), 16], ["facts", "Bilgi kutusu – her satır \"Anahtar: değer\"", "ta", fx(V.facts), 6], ["links", "Bağlantılar – her satır \"adres | başlık\"", "ta", lx(V.links), 4], ["sources", "Kaynaklar – her satır \"adres | başlık\" (bilginin nereden geldiği)", "ta", lx(V.sources), 4], ["photos", "Fotoğraflar – her satıra bir resim adresi", "ta", (V.photos || []).join("\n"), 3], ["tags", "Etiketler (virgülle)", "in", (V.tags || []).join(", ")], ["year", "Yıl", "in", V.year || ""], ["city", "Şehir", "in", V.city || ""], ["country", "Ülke", "in", V.country || ""], ["url", "Resmî site", "in", V.url || ""]];
  const field = (f) => `<label for="f-${f[0]}"><b>${esc(f[1])}</b></label>${f[2] === "ta" ? `<textarea id="f-${f[0]}" rows="${f[4]}">${esc(f[3] || "")}</textarea>` : `<input id="f-${f[0]}" value="${esc(f[3] == null ? "" : f[3])}">`}`;
  const css = `<style>.ed label{display:block;margin:14px 0 4px}.ed input,.ed textarea,.ed select{width:100%;box-sizing:border-box;padding:9px 10px;border:1px solid var(--ln);border-radius:8px;background:var(--bg);color:var(--fg);font:inherit}.ed textarea{font-family:ui-monospace,Menlo,monospace;font-size:.9em}.ed button{margin-top:16px;padding:10px 18px;border-radius:10px;border:0;background:var(--a);color:#fff;font:inherit;font-weight:700;cursor:pointer}.ed .hp{position:absolute;left:-9999px}</style>`;
  const js = `<script>(function(){var $=function(i){return document.getElementById(i)};var V=${JSON.stringify(Object.fromEntries(F.map((f) => [f[0], f[3] == null ? "" : String(f[3])])))};
function links(t){return t.split("\\n").map(function(l){var p=l.split("|");var u=p[0].trim();return u?{url:u,title:(p.slice(1).join("|")||"").trim()||undefined}:null}).filter(Boolean)}
function facts(t){return t.split("\\n").map(function(l){var i=l.indexOf(":");return i>0?{k:l.slice(0,i).trim(),v:l.slice(i+1).trim()}:null}).filter(function(f){return f&&f.k&&f.v})}
function secs(t){var o=[],c=null;t.split("\\n").forEach(function(l){var m=/^(#{2,3})\\s+(.+)$/.exec(l);if(m){c={title:m[2].trim(),level:m[1].length===3?2:1,text:""};o.push(c)}else if(c)c.text+=(c.text?"\\n":"")+l});o.forEach(function(x){x.text=x.text.trim()});return o.filter(function(x){return x.title&&x.text})}
$("ed").onsubmit=async function(e){e.preventDefault();var p={};Object.keys(V).forEach(function(k){var r=$("f-"+k).value;if(r===V[k])return;var v;if(k==="links"||k==="sources")v=links(r);else if(k==="facts")v=facts(r);else if(k==="sections")v=secs(r);else if(k==="photos")v=r.split("\\n").map(function(x){return x.trim()}).filter(Boolean);else if(k==="tags")v=r.split(",").map(function(x){return x.trim()}).filter(Boolean);else v=r.trim();p[k]=v});
var b=$("go"),m=$("msg");if(!Object.keys(p).length){m.textContent="Bir şey değiştirmedin.";return}b.disabled=true;m.textContent="Gönderiliyor…";
try{var r=await fetch("/api/world/kb/suggest",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({key:${JSON.stringify(it ? it.category + "/" + it.id : "")},isNew:${isNew},category:$("f-category")?$("f-category").value:undefined,patch:p,note:$("note").value,name:$("name").value,website:$("website").value})});var j=await r.json().catch(function(){return{}});if(!r.ok)throw new Error(j.error||("HTTP "+r.status));m.innerHTML="✅ Teşekkürler! Önerin yöneticiye iletildi; onaylanınca sayfada görünecek.";$("ed").reset()}catch(err){m.textContent="Gönderilemedi: "+err.message;b.disabled=false}}})();</script>`;
  return shell((isNew ? "Yeni sayfa öner" : "Düzenle: " + it.title) + " – FRC Kaynakları", "FRC Kaynakları wiki'sine katkıda bulun", "/kaynaklar/duzenle",
    `${css}<h1>${isNew ? "Yeni sayfa öner" : "Düzenle: " + esc(it.title)}</h1><p class="mu">FRC Kaynakları herkesin katkısına açık bir wiki. Değişikliğin yöneticiye öneri olarak gider; onaylanınca yayına girer. Lütfen bilginin kaynağını da yaz.${it ? ` · <a href="/kaynaklar/${it.category}/${esc(it.id)}">Sayfaya dön</a>` : ""}</p>
<form id="ed" class="ed">${isNew ? `<label for="f-category"><b>Kategori</b></label><select id="f-category">${Object.entries(CATS).map(([k, c]) => `<option value="${k}"${q.kategori === k ? " selected" : ""}>${esc(c.tr)}</option>`).join("")}</select>` : ""}${F.map(field).join("")}
<label for="note"><b>Değişiklik özeti</b> <span class="mu">(ne değiştirdin, neden?)</span></label><input id="note" maxlength="300"><label for="name"><b>Adın / takımın</b> <span class="mu">(isteğe bağlı)</span></label><input id="name" maxlength="60"><input id="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
<button id="go" type="submit">Öneriyi gönder</button> <span id="msg" class="mu"></span></form>${js}`);
}
async function page(req, res, parts) {
  const [cat, id] = parts;
  const q = req.query || {};
  let html, code = 200, SHORT = false;
  await applyCanon().catch(() => null); await seedNewsOnce().catch((e) => console.warn("[news-seed]", e.message));
  // Haberler: eski /kaynaklar/olay/<id> adresi kalici olarak /haber/<id>'e; liste /haberler'e
  if (cat === "olay" && q.via !== "haber") { res.setHeader("Location", id ? "/haber/" + encodeURIComponent(id) : "/haberler"); res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=604800"); return res.status(301).end(); }
  if (id && canonRedirect(id)) { res.setHeader("Location", canonRedirect(id)); res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=86400"); return res.status(301).end(); }
  if (cat === "duzenle" && !id) {
    const k = String(q.k || "").split("/"); let it = null;
    if (k[0] && k[1]) { it = CATS[k[0]] ? await get(k[0], k[1]) : null; if (!it || !approved(it)) it = undefined; }
    if (it === undefined) { code = 404; html = shell("Bulunamadı", "Sayfa bulunamadı", "/kaynaklar", `<h1>Sayfa bulunamadı</h1><p><a href="/kaynaklar/duzenle">Yeni sayfa öner</a></p>`); }
    else html = editPage(q, it);
    res.setHeader("X-Robots-Tag", "noindex");
  } else if (cat === "turkiye" && !id) {
    html = await trEventsPage();
  } else if (cat === "belgeler" && !id) {
    html = await docsPage(q);
  } else if (!cat) {
    const st = await stats();
    const r = await search({ q: q.q, limit: 24 });
    html = shell("FRC Kaynakları", "FRC kuralları, yarışmalar, off-season'lar, kickoff'lar, robot parçaları, projeler, hibeler, kuruluşlar, şirketler ve olaylar.", "/kaynaklar",
      `<h1>FRC Kaynakları</h1><p class="mu">${st.total} kayıt${st.updatedAt ? " · son güncelleme " + esc(st.updatedAt.slice(0, 10)) : ""}</p>
<form action="/kaynaklar"><input name="q" value="${esc(q.q || "")}" placeholder="Ara: swerve, 2024, REV, hibe…"></form><p><a href="/kaynaklar/duzenle" rel="nofollow">➕ Yeni sayfa öner</a> <span class="mu">· Herkes düzenleyebilir; değişiklikler onaylanınca yayına girer.</span></p>
<h2>Kategoriler</h2><div class="grid"><div class="card"><h3><a href="/kaynaklar/turkiye">🇹🇷 Türkiye'deki yarışmalar</a></h3><div class="mu">Türkiye'de yapılan tüm FRC regional ve off-season'lar, yıl yıl</div></div><div class="card"><h3><a href="/kaynaklar/belgeler">📄 Belgeler ve kaynaklar</a></h3><div class="mu">PDF kılavuzlar, oyun animasyonları, CAD, kod ve kaynak siteler</div></div>${Object.entries(CATS).map(([k, c]) => `<div class="card"><h3><a href="/kaynaklar/${k}">${esc(c.tr)}</a> <span class="mu">(${st.categories[k].count})</span></h3><div class="mu">${esc(c.d)}</div></div>`).join("")}</div>
<h2>${q.q ? "Arama sonuçları (" + r.total + ")" : "Son eklenenler"}</h2><div class="grid">${r.items.map(card).join("") || '<p class="mu">Henüz kayıt yok.</p>'}</div>`);
  } else if (CATS[cat] && !id) {
    const r = await search({ category: cat, q: q.q, season: q.sezon, limit: 200, offset: q.offset, sort: ["yarisma", "offseason", "kickoff", "olay"].includes(cat) ? "date" : "title" });
    const ss = [...new Set((await all([cat])).flatMap((x) => x.seasons || (x.year ? [x.year] : [])))].sort((a, b) => b - a).slice(0, 30);
    html = shell(CATS[cat].tr + " – FRC Kaynakları", CATS[cat].d, "/kaynaklar/" + cat,
      `<h1>${esc(CATS[cat].tr)}</h1><p class="mu">${esc(CATS[cat].d)} · ${r.total} kayıt</p><form action="/kaynaklar/${cat}"><input name="q" value="${esc(q.q || "")}" placeholder="Bu kategoride ara"></form>
${ss.length ? `<p>${ss.map((y) => `<a class="chip" href="/kaynaklar/${cat}?sezon=${y}">${y}</a>`).join("")}</p>` : ""}<div class="grid">${r.items.map(card).join("") || '<p class="mu">Henüz kayıt yok.</p>'}</div>
${r.hasMore ? `<p><a href="/kaynaklar/${cat}?offset=${r.offset + r.limit}${q.q ? "&q=" + encodeURIComponent(q.q) : ""}">Sonraki sayfa →</a></p>` : ""}`);
  } else {
    let it = CATS[cat] && id ? await get(cat, String(id)) : null;
    let aiNow = false; if (it && !it.aiAt) SHORT = true;
    // Ziyaretle yapay zeka: botlar/onizlemeler tetiklemez, parcalar tetiklemez (gece toplu duzenlenir), saatlik genel sinir var
    const ua = String((req.headers || {})["user-agent"] || "");
    if (it && approved(it) && !it.aiAt && !q.ham && cat !== "parca" && cat !== "wiki" && !/bot|crawl|spider|slurp|preview|fetch|curl|wget|python|headless|facebookexternalhit|whatsapp|telegram/i.test(ua) && !ipLimited("__all__", 20)) {
      const ip = String((req.headers || {})["x-forwarded-for"] || "").split(",")[0].trim() || "x";
      try { const f = await aiFixOne(cat, String(id), ip); if (f) { aiNow = true; if (f.cat !== cat) { res.setHeader("Location", "/kaynaklar/" + f.cat + "/" + encodeURIComponent(id)); res.setHeader("Cache-Control", "no-store"); return res.status(302).end(); } it = f.item; SHORT = false; } } catch (e) {}
    }
    if (it && !approved(it)) { code = 404; html = shell("Onay bekliyor", "Bu kayıt henüz onaylanmadı", "/kaynaklar", `<h1>Bu kayıt onay bekliyor</h1><p>Kayıt yönetici onayından sonra yayımlanacak.</p><p><a href="/kaynaklar">FRC Kaynakları</a></p>`); res.setHeader("X-Robots-Tag", "noindex"); res.setHeader("Content-Type", "text/html; charset=utf-8"); res.setHeader("Cache-Control", "public, max-age=60"); return res.status(code).send(html); }
    // Kategorisi (yapay zeka ile) degismis kayit: yeni adresine yonlendir
    if (!it && id) { for (const c of Object.keys(CATS)) { if (c !== cat && (await get(c, String(id)))) { res.setHeader("Location", "/kaynaklar/" + c + "/" + encodeURIComponent(id)); res.setHeader("Cache-Control", "public, max-age=300, s-maxage=3600"); return res.status(301).end(); } } }
    if (!it && /^tba-\d{4}[a-z0-9]+$/.test(String(id || ""))) {
      const e = await eventItemFromTba(String(id).slice(4)).catch(() => null);
      if (e) { await importItems([e], { by: "tba" }).catch(() => null); if (e.category !== cat) { res.setHeader("Location", "/kaynaklar/" + e.category + "/" + encodeURIComponent(id)); res.setHeader("Cache-Control", "public, max-age=300, s-maxage=3600"); return res.status(301).end(); } it = (await get(cat, String(id))) || e; SHORT = true; }
    }
    if (!it) { code = 404; html = shell("Bulunamadı", "Kayıt bulunamadı", "/kaynaklar", `<h1>Kayıt bulunamadı</h1><p><a href="/kaynaklar">FRC Kaynakları</a></p>`); }
    else {
      if (!it.mediaAt && it.updatedAt) { it = await withTimeout(ensureMedia(cat, it).catch(() => it), 7000) || it; }
      const ph = it.aiIrrelevant ? [] : (it.photos || []).map(imgSrc).filter(Boolean);
      const rows = [["Kategori", `<a href="/kaynaklar/${cat}">${esc(CATS[cat].one)}</a>`], ["Üretici", esc(it.vendor || "")], ["Parça no", esc(it.partNumber || "")], ["Fiyat", esc(it.price || "")], ["Miktar", esc(it.amount || "")],
        ["Sezon", (it.seasons || (it.year ? [it.year] : [])).map((y) => `<a href="/kaynaklar/${cat}?sezon=${y}">${y}</a>`).join(", ")], ["Tarih", esc([it.date, it.endDate].filter(Boolean).join(" – "))], ["Son başvuru", esc(it.deadline || "")],
        ["Yer", esc([it.location, it.city, it.country].filter(Boolean).join(", "))], ["Takımlar", (it.teams || []).slice(0, 30).map((n) => `<a href="/takim/${n}">${n}</a>`).join(", ")], ["Site", it.url ? `<a rel="nofollow noopener" href="${esc(it.url)}">${esc(it.url.replace(/^https?:\/\//, "").slice(0, 40))}</a>` : ""]].filter((r) => r[1])
        .concat((it.facts || []).filter((f) => !(cat === "olay" && /^İngilizce başlık$/i.test(f.k))).map((f) => [esc(f.k), esc(f.v)]))
        .concat(contactRows(it.contact));
      const trList = it.id === "fikret-yuksel-vakfi" ? await trEvents().catch(() => null) : null;
      const evTeams = it.extra && it.extra.eventKey && /^\d{4}[a-z0-9]+$/.test(it.extra.eventKey) ? { list: await eventTeams(it.extra.eventKey) } : null;
      const L = await linker().catch(() => null), self = itemPath(it), used = new Set();
      let paras = (t) => String(t || "").split(/\n{2,}/).map((x) => x.trim()).filter(Boolean).slice(0, 80).map((p) => /^•/.test(p) ? "<ul>" + p.split(/\n+/).map((l) => "<li>" + esc(l.replace(/^•\s*/, "")) + "</li>").join("") + "</ul>" : "<p>" + esc(p).replace(/\n/g, "<br>") + "</p>").join("");
      const NEWS = cat === "olay";
      const HUB = cat === "wiki";
      if (NEWS || HUB) paras = newsParas;
      const body = linkHtml(L, paras(it.body), { self, used });
      const sum = linkHtml(L, it.summaryTr ? paras(it.summaryTr) + (it.summary ? `<details class="sec"><summary><h3>Orijinal metin</h3></summary>${paras(it.summary)}</details>` : "") : it.summary ? paras(it.summary) : "<p>Henüz açıklama yok.</p>", { self, used });
      const art = Array.isArray(it.article) && it.article.length ? it.article : null;
      let pl = 0; const secs = (art ? art.map((x) => ({ title: x.title, level: 1, text: x.text })) : it.sections || []).map((x, i) => { const level = Math.min(x.level || 1, pl + 1); pl = level; return { ...x, level, id: "b" + (i + 1) }; });
      const toc = secs.length >= 3 ? `<nav class="toc"><b>İçindekiler</b><ol>${secs.filter((x) => x.level === 1).map((x) => `<li><a href="#${x.id}">${esc(x.titleTr || x.title)}</a></li>`).join("")}</ol></nav>` : "";
      const one = (x) => { const H = x.level === 1 ? "h2" : "h3"; return `<details class="sec l${x.level}" id="${x.id}"><summary><${H}>${esc(x.titleTr || x.title)}${x.titleTr && x.titleTr !== x.title ? ` <span class="mu" style="font-size:.6em">(${esc(x.title)})</span>` : ""}</${H}></summary>${linkHtml(L, paras(x.text), { self, used })}`; };
      let secHtml = "", depth = 0;
      for (const x of secs) { while (depth >= x.level) { secHtml += "</details>"; depth--; } secHtml += one(x); depth = x.level; }
      while (depth-- > 0) secHtml += "</details>";
      const RAW = { category: "Kategori", title: "Başlık", summary: "Özet", summaryTr: "Türkçe özet (YZ)", url: "Adres", vendor: "Üretici", partNumber: "Parça no", price: "Fiyat", amount: "Miktar", year: "Yıl", seasons: "Sezonlar", date: "Tarih", endDate: "Bitiş", deadline: "Son başvuru", city: "Şehir", country: "Ülke", location: "Yer", teams: "Takımlar", tags: "Etiketler", logo: "Logo", mediaAt: "Görsel tarama", photos: "Fotoğraflar", links: "Bağlantılar", sources: "Kaynaklar", extra: "Ek alanlar", facts: "Bilgi kutusu", contact: "İletişim", photosRemoved: "Elenen fotoğraflar", sections: "Bölümler", article: "YZ makalesi", body: "Metin", addedAt: "İlk eklenme", updatedAt: "Son güncelleme", by: "Ekleyen", aiAt: "YZ düzenlemesi", aiBy: "YZ sağlayıcı" };
      const rawVal = (k, v) => k === "contact" ? contactRows(v).map(([a, b]) => a + ": " + b).join("<br>") : k === "photosRemoved" ? v.length + " fotoğraf (alakasız diye elendi)" : k === "article" ? v.length + " bölüm" : k === "sections" ? v.length + " bölüm, " + v.reduce((n, x) => n + x.text.length, 0) + " karakter" : k === "body" ? String(v).length + " karakter" : k === "summary" || k === "summaryTr" ? String(v).slice(0, 300) + (String(v).length > 300 ? "…" : "")
        : k === "facts" ? v.length + " satır" : k === "photos" ? v.map((u, i) => `<a rel="nofollow noopener" href="${esc(imgSrc(u) || "#")}">${i + 1}</a>`).join(" ") : k === "links" || k === "sources" ? v.map((l) => `<a rel="nofollow noopener" href="${esc(l.url)}">${esc(l.title || l.url)}</a>`).join("<br>")
        : k === "url" ? `<a rel="nofollow noopener" href="${esc(v)}">${esc(v)}</a>` : k === "extra" ? Object.entries(v).map(([a, b]) => esc(a) + ": " + esc(b)).join("<br>") : Array.isArray(v) ? esc(v.join(", ")) : k === "by" ? esc(String(v).replace(/^apikey:.*/, "API anahtarı").replace(/^[A-Za-z0-9]{20,}$/, "yönetici")) : esc(v);
      const raw = `<details class="sec raw"><summary><h2>Toplanan veri</h2></summary><p class="mu">Bu sayfanın arkasındaki kaydın tüm alanları. Makine okuması için: <a href="/api/world/kb/${cat}/${encodeURIComponent(it.id)}">JSON</a></p><table class="rt">${Object.keys(RAW).filter((k) => it[k] != null && !(Array.isArray(it[k]) && !it[k].length)).map((k) => `<tr><th>${RAW[k]}</th><td>${rawVal(k, it[k])}</td></tr>`).join("")}</table></details>`;
      html = shell(NEWS ? it.title : it.title + " – " + CATS[cat].one, it.summaryTr || it.summary || it.title, itemPath(it),
        `<h1>${esc(it.title)}</h1>${NEWS ? newsByline(it) : ""}<p class="mu">${esc(CATS[cat].one)} · FRC Kaynakları · <a href="/kaynaklar/duzenle?k=${cat}/${encodeURIComponent(it.id)}" rel="nofollow">✏️ Düzenle</a></p><div class="info">${ph[0] ? `<img data-ph="${esc(ph[0])}" src="${esc(ph[0])}" alt="${esc(it.title)}">` : ""}<div class="ib">${esc(it.title)}</div>${it.logo && httpUrl(it.logo) && !it.aiIrrelevant ? `<div class="lg"><img src="${esc(it.logo)}" alt="${esc(it.title)} logosu" referrerpolicy="no-referrer" onerror="this.parentNode.remove()"></div>` : ""}<table>${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join("")}</table></div>
${sum}${HUB ? `<details class="sec" id="canli" open><summary><h2>Canlı veri</h2></summary><div data-bm-wiki="${esc(it.id)}" data-bm-limit="60"><p class="mu">Yükleniyor…</p></div><p class="mu">API: <a href="/api/v1/wiki/fetch/${esc(it.id)}">/api/v1/wiki/fetch/${esc(it.id)}</a> · MCP: <code>bumper_read_wiki</code> · <a href="/api/v1/wiki/fetch/${esc(it.id)}?format=md">Markdown (.md)</a></p></details><script src="/wiki-sync-client.js" defer></script>` : ""}${evTeams != null ? `<details class="sec" id="takimlar" open><summary><h2>Takımlar${evTeams.list ? " (" + evTeams.list.length + ")" : ""}</h2></summary>${eventTeamsHtml(evTeams.list)}<p class="mu">Kaynak: The Blue Alliance · <a rel="nofollow noopener" href="https://www.thebluealliance.com/event/${esc(it.extra.eventKey)}#teams">TBA'da aç</a></p></details>` : ""}${toc}${art ? "" : body}${secHtml}${trList ? `<details class="sec" id="etkinlikler" open><summary><h2>Düzenlediği yarışmalar ve off-season'lar</h2></summary>${trEventsHtml(trList)}<p><a href="/kaynaklar/turkiye">Ayrı sayfada aç →</a></p></details>` : ""}
${art && (it.sections || it.body) ? `<details class="sec raw"><summary><h2>Kaynak sayfanın metni</h2></summary><p class="mu">Yukarıdaki makale yapay zekâ ile bu metinden yazıldı.</p>${paras(it.body)}${(it.sections || []).map((x) => `<h3>${esc(x.title)}</h3>${paras(x.text)}`).join("")}</details>` : ""}
${ph.length > 1 ? `<details class="sec"><summary><h2>Fotoğraflar (${ph.length})</h2></summary><div class="gal">${ph.map((u) => `<img loading="lazy" data-ph="${esc(u)}" src="${esc(u)}" alt="${esc(it.title)}">`).join("")}</div></details>` : ""}
${it.tags ? `<p>${it.tags.map((t) => `<span class="chip">${esc(t)}</span>`).join("")}</p>` : ""}
${it.links ? `<details class="sec"><summary><h2>Bağlantılar</h2></summary><ul>${it.links.map((l) => `<li><a rel="nofollow noopener" href="${esc(l.url)}">${esc(l.title || l.url)}</a></li>`).join("")}</ul></details>` : ""}
${it.contact ? `<details class="sec" id="iletisim"><summary><h2>İletişim</h2></summary><table class="rt">${contactRows(it.contact).map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join("")}</table><p class="mu">Kurumun kendi sitesinden alındı.</p></details>` : ""}
${raw}
<script>(function(){var K="${cat}/${esc(it.id)}",ls=function(k){try{return localStorage.getItem(k)}catch(e){return null}};var key=ls("bmArchiveKey");if(!key&&ls("bmAdmin")!=="1")return;
var H=[];try{H=JSON.parse(localStorage.getItem("bmHidPh")||"[]")}catch(e){}document.querySelectorAll("img[data-ph]").forEach(function(o){if(H.indexOf(o.getAttribute("data-ph"))>=0){var a=o.parentNode.tagName==="A"?o.parentNode:o;a.remove()}});
function tok(){if(key)return Promise.resolve(key);return new Promise(function(ok,no){function s(u){var e=document.createElement("script");e.src="https://www.gstatic.com/firebasejs/9.22.0/firebase-"+u+"-compat.js";document.head.appendChild(e);return new Promise(function(a,b){e.onload=a;e.onerror=b})}s("app").then(function(){return s("auth")}).then(function(){if(!firebase.apps.length)firebase.initializeApp({apiKey:"AIzaSyCCzFW5si5r2YWg2zPj20jwNJlGvRONy3I",authDomain:"bumpermediaapi.firebaseapp.com",projectId:"bumpermediaapi",appId:"1:497666236805:web:b48513b977523f2138a4ec"});var un=firebase.auth().onAuthStateChanged(function(u){un();if(!u)return no(new Error("Giriş yok"));u.getIdToken().then(ok,no)})}).catch(no)})}
tok().then(function(t){document.querySelectorAll("img[data-ph]").forEach(function(im){var w=document.createElement("span");w.style.cssText="position:relative;display:"+(im.closest(".info")?"block":"inline-block");im.parentNode.insertBefore(w,im);w.appendChild(im);var x=document.createElement("button");x.type="button";x.textContent="\u2715";x.title="Fotoğrafı sil (yönetici)";x.style.cssText="position:absolute;top:4px;right:4px;width:28px;height:28px;border-radius:50%;border:0;background:rgba(200,0,0,.85);color:#fff;font-size:15px;line-height:28px;cursor:pointer;padding:0;z-index:2";
x.onclick=function(){if(!confirm("Bu fotoğraf silinsin mi?"))return;x.disabled=true;fetch("/api/world-archive/kb/photo-remove",{method:"POST",headers:{Authorization:"Bearer "+t,"Content-Type":"application/json"},body:JSON.stringify({key:K,url:im.getAttribute("data-ph")})}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||("HTTP "+r.status));document.querySelectorAll("img[data-ph]").forEach(function(o){if(o.getAttribute("data-ph")===im.getAttribute("data-ph"))o.parentNode.remove()});H.push(im.getAttribute("data-ph"));try{localStorage.setItem("bmHidPh",JSON.stringify(H.slice(-300)))}catch(e){}})}).catch(function(e){x.disabled=false;alert("Silinemedi: "+e.message)})};w.appendChild(x)})}).catch(function(){})})()</script>
<script>(function(){function o(){var h=location.hash.slice(1),e=h&&document.getElementById(h);if(e&&e.tagName==="DETAILS"){for(var p=e;p;p=p.parentElement)if(p.tagName==="DETAILS")p.open=true;e.scrollIntoView()}}addEventListener("hashchange",o);o();if(matchMedia("(min-width:900px)").matches)document.querySelectorAll("details.sec:not(.raw)").forEach(function(d){d.open=true})})()</script>
${kaynakca(it)}
<p class="mu">Son güncelleme: ${esc(String(it.updatedAt || "").slice(0, 10))}${it.aiAt && !HUB ? " · Başlıklar ve özet yapay zekâ ile düzenlendi (" + esc(String(it.aiAt).slice(0, 10)) + "); kaynaklara göre doğrula." : ""}</p>`, NEWS ? newsHead(it, ph) + NEWS_CSS : HUB ? NEWS_CSS : "");
    }
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", code === 200 ? (!SHORT ? "public, max-age=300, s-maxage=1800, stale-while-revalidate=86400" : "public, max-age=30, s-maxage=60") : "public, max-age=60, s-maxage=600");
  return res.status(code).send(html);
}
// ---- Wiki baglantilari: metinde gecen kaynak adlari ilgili /kaynaklar sayfasina link olur ----
let LINKER = null;
async function linker() {
  if (LINKER && Date.now() - LINKER.t < 300000) return LINKER;
  const items = (await all()).filter(approved);
  const byKey = new Map();
  for (const it of items) {
    const t = String(it.title || "").trim();
    if (t.length < 4 || t.length > 80 || /^\d+$/.test(t)) continue;
    const k = t.toLocaleLowerCase("tr");
    if (!byKey.has(k)) byKey.set(k, { url: itemPath(it), title: t, it });
  }
  const keys = [...byKey.keys()].sort((a, b) => b.length - a.length).slice(0, 4000);
  const rx = keys.length ? new RegExp("(?<![\\p{L}\\p{N}])(" + keys.map((k) => esc(k).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")(?![\\p{L}\\p{N}])", "giu") : null;
  LINKER = { t: Date.now(), byKey, rx, items };
  return LINKER;
}
// HTML icindeki duz metne (etiket ve <a> icleri haric) link ekler; her ad sayfada bir kez baglanir
function linkHtml(L, html, opts) {
  if (!L || !L.rx || !html) return html;
  opts = opts || {};
  const used = opts.used || new Set();
  let inA = 0;
  return String(html).split(/(<[^>]+>)/).map((part) => {
    if (part[0] === "<") { if (/^<a[\s>]/i.test(part)) inA++; else if (/^<\/a>/i.test(part)) inA = Math.max(0, inA - 1); return part; }
    if (inA || !part.trim()) return part;
    return part.replace(L.rx, (m) => {
      const k = m.toLocaleLowerCase("tr").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
      const e = L.byKey.get(k);
      if (!e || used.has(k) || e.url === opts.self) return m;
      used.add(k);
      if (opts.found) opts.found.set(e.url, e);
      return '<a class="kbl" href="' + e.url + '" title="' + esc(e.title) + '">' + m + "</a>";
    });
  }).join("");
}
// ---- Google News uyumu: NewsArticle verisi, /haberler, RSS ve haber site haritasi ----
const absImg = (u) => (!u ? null : /^\/m\//.test(u) ? SITE + u : httpUrl(u) ? u : null);
const pubOf = (it) => it.addedAt || it.updatedAt || (it.date ? it.date + "T09:00:00Z" : null);
const trDate = (iso) => { try { return new Date(iso).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch (e) { return String(iso).slice(0, 10); } };
const ldj = (o) => JSON.stringify(o).replace(/</g, "\\u003c");
const PUBLISHER = { "@type": "NewsMediaOrganization", name: "Bumper Media", url: SITE + "/", logo: { "@type": "ImageObject", url: SITE + "/icon-512.png", width: 512, height: 512 }, sameAs: ["https://instagram.com/bumpermedia_tr", "https://instagram.com/bumpermedia_", "https://www.linkedin.com/company/%C3%A7evnet/", "https://www.bumperapi.online/"] };
// Haber metnini duzgun listele: "Baslik:" satirlari ara baslik, "Etiket: deger" satirlari bilgi tablosu, "-/•" satirlari madde
const NEWS_CSS = `<style>.nw h3.nh{font:600 1.05rem system-ui,sans-serif;margin:18px 0 6px;padding-left:10px;border-left:3px solid var(--a)}.nw .kv{display:grid;grid-template-columns:minmax(110px,32%) 1fr;margin:6px 0 12px;border:1px solid var(--ln);border-radius:10px;overflow:hidden}.nw .kv dt,.nw .kv dd{margin:0;padding:8px 10px;border-top:1px solid var(--ln)}.nw .kv dt{color:var(--mu);font-weight:600;background:var(--card)}.nw .kv dt:first-of-type,.nw .kv dt:first-of-type+dd{border-top:0}.nw ul{padding-left:20px}.nw ul li{margin:4px 0}.nw p.lead{font-size:1.08em}@media(max-width:520px){.nw .kv{grid-template-columns:1fr}.nw .kv dd{border-top:0;padding-top:0}}</style>`;
function newsParas(t) {
  const lines = String(t || "").replace(/\r/g, "").split("\n").map((l) => l.trim()), out = [];
  let kv = [], ul = [], lead = true;
  const flush = () => { if (kv.length) out.push(`<dl class="kv">${kv.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join("")}</dl>`); if (ul.length) out.push(`<ul>${ul.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`); kv = []; ul = []; };
  for (const l of lines.slice(0, 400)) {
    if (!l) { flush(); continue; }
    if (/^etiketler\s*:/i.test(l) || /^(#[\p{L}\p{N}_]+\s*)+$/u.test(l)) continue; // etiketler zaten cip olarak gosteriliyor
    let m;
    if ((m = l.match(/^(?:[-•*▪●◦✅✔️📌➡️▶️]+|\d{1,2}[.)])\s*(.+)$/u)) && !/^\d{1,2}[.)]\d/.test(l)) { if (kv.length) flush(); ul.push(m[1]); continue; }
    if (l.length <= 70 && /[:：]$/.test(l) && !/https?:$/i.test(l)) { flush(); out.push(`<h3 class="nh">${esc(l.replace(/[:：]$/, ""))}</h3>`); lead = false; continue; }
    if ((m = l.match(/^([^:：]{2,40}?)\s*[:：]\s+(.+)$/)) && !/https?$/i.test(m[1]) && m[1].split(/\s+/).length <= 4 && m[2].length <= 180) { if (ul.length) flush(); kv.push([m[1], m[2]]); continue; }
    flush();
    if ((m = l.match(/^([^:：]{2,40}?)\s*[:：]\s+(.+)$/)) && !/https?$/i.test(m[1]) && m[1].split(/\s+/).length <= 4) out.push(`<p><b>${esc(m[1])}:</b> ${esc(m[2])}</p>`);
    else out.push(`<p${lead ? ' class="lead"' : ""}>${esc(l)}</p>`);
    lead = false;
  }
  flush();
  return out.length ? `<div class="nw">${out.join("")}</div>` : "";
}
function newsByline(it) {
  const p = pubOf(it), m = it.updatedAt && it.updatedAt !== p ? it.updatedAt : null;
  return `<p class="mu">Yazan: <a href="/hakkimizda" rel="author">Bumper Media Haber Masası</a>${p ? ` · Yayın: <time datetime="${esc(p)}">${esc(trDate(p))}</time>` : ""}${m ? ` · Güncelleme: <time datetime="${esc(m)}">${esc(trDate(m))}</time>` : ""}</p>`;
}
function newsHead(it, ph) {
  const url = SITE + itemPath(it);
  const imgs = (ph || []).map(absImg).filter(Boolean).slice(0, 3);
  if (!imgs.length) imgs.push(SITE + "/og.png");
  const desc = String(it.summaryTr || it.summary || it.title).replace(/\s+/g, " ").slice(0, 300);
  const pub = pubOf(it), mod = it.updatedAt || pub;
  const ld = { "@context": "https://schema.org", "@type": "NewsArticle", mainEntityOfPage: { "@type": "WebPage", "@id": url }, url, headline: String(it.title).slice(0, 110), description: desc, image: imgs, inLanguage: "tr",
    datePublished: pub, dateModified: mod, articleSection: "FRC", keywords: (it.tags || []).join(", ") || undefined,
    author: [{ "@type": "Organization", name: "Bumper Media Haber Masası", url: SITE + "/hakkimizda" }], publisher: PUBLISHER,
    contentLocation: it.city || it.location ? { "@type": "Place", name: [it.location, it.city, it.country].filter(Boolean).join(", ") } : undefined };
  const bc = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Bumper Media", item: SITE + "/" }, { "@type": "ListItem", position: 2, name: "Haberler", item: SITE + "/haberler" }, { "@type": "ListItem", position: 3, name: String(it.title).slice(0, 110), item: url }] };
  return `<meta property="og:type" content="article"><meta property="og:site_name" content="Bumper Media"><meta property="og:title" content="${esc(it.title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${esc(imgs[0])}"><meta name="twitter:card" content="summary_large_image">${pub ? `<meta property="article:published_time" content="${esc(pub)}">` : ""}${mod ? `<meta property="article:modified_time" content="${esc(mod)}">` : ""}<meta property="article:section" content="FRC"><script type="application/ld+json">${ldj(ld)}</script><script type="application/ld+json">${ldj(bc)}</script>`;
}
async function newsItems() {
  return (await all(["olay"])).filter(approved).map((it) => ({ it, pub: pubOf(it) })).filter((x) => x.pub && !isNaN(Date.parse(x.pub))).sort((a, b) => Date.parse(b.pub) - Date.parse(a.pub));
}
async function newsPage(req, res) {
  const q = req.query || {};
  const L = await newsItems();
  const per = 30, pg = Math.max(1, parseInt(q.sayfa, 10) || 1), rows = L.slice((pg - 1) * per, pg * per);
  const item = ({ it, pub }) => {
    const ph = (it.photos || []).map(imgSrc).find(Boolean);
    return `<article class="card" style="margin:10px 0;display:flex;gap:12px">${ph ? `<a href="/haber/${esc(it.id)}" style="flex:none"><img loading="lazy" src="${esc(ph)}" alt="${esc(it.title)}" style="width:140px;height:96px;object-fit:cover"></a>` : ""}<div><h2 style="margin:0;font-size:1.15rem;border:0"><a href="/haber/${esc(it.id)}">${esc(it.title)}</a></h2><div class="mu"><time datetime="${esc(pub)}">${esc(trDate(pub))}</time>${it.city ? " · " + esc(it.city) : ""}</div><div>${esc(String(it.summaryTr || it.summary || "").replace(/\s+/g, " ").slice(0, 220))}…</div></div></article>`;
  };
  const head = `<meta property="og:type" content="website"><meta property="og:title" content="FRC Haberleri – Bumper Media"><meta property="og:image" content="${SITE}/og.png"><script type="application/ld+json">${ldj({ "@context": "https://schema.org", "@type": "CollectionPage", name: "FRC Haberleri", url: SITE + "/haberler", isPartOf: { "@type": "WebSite", name: "Bumper Media", url: SITE + "/" }, publisher: PUBLISHER })}</script>`;
  const html = shell("FRC Haberleri", "Bumper Media FRC haberleri: Türkiye ve dünyadan FIRST Robotics Competition duyuruları, off-season'lar, kickoff'lar, atölyeler ve takım haberleri.", "/haberler" + (pg > 1 ? "?sayfa=" + pg : ""),
    `<h1>FRC Haberleri</h1><p class="mu">Bumper Media Haber Masası · ${L.length} haber · <a href="/haberler/rss.xml">RSS</a></p>
<div>${rows.map(item).join("") || '<p class="mu">Henüz haber yok.</p>'}</div>
<p>${pg > 1 ? `<a href="/haberler${pg > 2 ? "?sayfa=" + (pg - 1) : ""}">← Daha yeni</a> ` : ""}${pg * per < L.length ? `<a href="/haberler?sayfa=${pg + 1}">Daha eski →</a>` : ""}</p>`, head);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=300, s-maxage=600");
  return res.status(200).send(html);
}
const xesc = (s) => String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));
async function newsRss(req, res) {
  const L = (await newsItems()).slice(0, 50);
  const items = L.map(({ it, pub }) => {
    const u = SITE + "/haber/" + it.id, im = (it.photos || []).map(absImg).find(Boolean);
    return `<item><title>${xesc(it.title)}</title><link>${u}</link><guid isPermaLink="true">${u}</guid><pubDate>${new Date(pub).toUTCString()}</pubDate><dc:creator>Bumper Media Haber Masası</dc:creator><description>${xesc(String(it.summaryTr || it.summary || "").slice(0, 1000))}</description>${im ? `<media:content url="${xesc(im)}" medium="image"/>` : ""}</item>`;
  }).join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>Bumper Media – FRC Haberleri</title><link>${SITE}/haberler</link><atom:link href="${SITE}/haberler/rss.xml" rel="self" type="application/rss+xml"/><description>Türkiye ve dünyadan FIRST Robotics Competition haberleri</description><language>tr</language>${L[0] ? `<lastBuildDate>${new Date(L[0].pub).toUTCString()}</lastBuildDate>` : ""}<image><url>${SITE}/icon-512.png</url><title>Bumper Media – FRC Haberleri</title><link>${SITE}/haberler</link></image>
${items}
</channel></rss>`;
  res.setHeader("Content-Type", "application/rss+xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=300, s-maxage=600");
  return res.status(200).send(xml);
}
// Google News site haritasi: yalnizca son 2 gunun haberleri (Google'in kurali), en fazla 1000
async function newsSitemap(req, res) {
  const cut = Date.now() - 2 * 86400000;
  const L = (await newsItems()).filter((x) => Date.parse(x.pub) >= cut).slice(0, 1000);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${L.map(({ it, pub }) => `<url><loc>${SITE}/haber/${xesc(it.id)}</loc><news:news><news:publication><news:name>Bumper Media</news:name><news:language>tr</news:language></news:publication><news:publication_date>${xesc(new Date(pub).toISOString())}</news:publication_date><news:title>${xesc(it.title)}</news:title></news:news></url>`).join("\n")}
</urlset>`;
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=600, s-maxage=900");
  return res.status(200).send(xml);
}

// Bir takimla ilgili kayitlar: kayitta takim numarasi gecenler
function forTeam(L, n) { return (L && L.items ? L.items : []).filter((it) => (it.teams || []).includes(n)).slice(0, 60); }

async function sitemapUrls() {
  const out = ["/haberler", "/kaynaklar", "/kaynaklar/belgeler", "/kaynaklar/turkiye", ...Object.keys(CATS).map((c) => "/kaynaklar/" + c)];
  for (const it of await all()) if (approved(it)) out.push(itemPath(it));
  return out;
}

module.exports = { itemPath, keyPath, newsPage, newsRss, newsSitemap, newsItems, removeTeamPhoto, teamPhotosRemoved, removePhoto, newsParse, addNews, newsImport, suggest, suggestions, resolveSuggestion, approved, approveItems, editItem, trEvents, applyCanon, canonFor, CANON, docs, docType, fileImport, storageInfo, optimize, slim, mediaBatch, eventItemFromTba, teamHistory, eventTeams, reclassPeople, looksPerson, aiFixOne, aiBatch, aiApply, known, tbaEvents, linker, linkHtml, forTeam, CATS, clean, mergeItem, importItems, removeItems, sources, editSources, search, get, stats, page, sitemapUrls, brief, _mem: MEM };
