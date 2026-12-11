// FIRST yonetimi (kaynak: https://www.firstinspires.org/about/leadership – Aralik 2026).
// Veriler _seeds_first.json'da (sayfadan ayiklandi); her kisi "kisi" kategorisine eklenir.
// soft: ayni kisi zaten varsa (or. Vikipedi kaydi) basligi ve ozeti korunur, gorev bilgisi eklenir.
const DATA = require("./_seeds_first.json");
const { slug } = require("./_seeds_fyev");
const SRC = { url: "https://www.firstinspires.org/about/leadership", title: "FIRST Leadership – firstinspires.org" };
const FIRST = { url: "https://bumpermedia.online/kaynaklar/kurulus/first", title: "FIRST" };
const clean = (n) => n.replace(/,?\s*Ph\.D\./g, "").replace(/\(.*?\)/g, "").replace(/["“”]/g, "").replace(/^General\s+/, "").trim();

const PEOPLE = DATA.filter((p) => !/^Woodie Flowers/.test(p.name)).map((p) => {
  const name = clean(p.name), roles = p.role.split(";").map((x) => x.trim());
  return {
    cat: "kisi", id: slug(name), ids: [], url: null, soft: true,
    seed: {
      title: name,
      summary: name + ", " + roles.join(" ve ") + " olarak görev yapıyor" + (p.title ? ". Asıl görevi: " + p.title : "") + ".",
      facts: [{ k: "FIRST'teki görevi", v: roles.join("; ") }].concat(p.title ? [{ k: "Kurum / unvan", v: p.title }] : [], p.title2 && p.title2 !== p.title ? [{ k: "FIRST unvanı", v: p.title2 }] : []),
      sections: p.bio ? [{ title: "Özgeçmiş (FIRST'ün İngilizce tanıtımından)", text: p.bio }] : [],
      links: [FIRST, SRC], sources: [SRC],
      tags: ["FIRST", "FIRST yönetimi"],
    },
  };
});

// Elle yazilan iki kurucu figur
PEOPLE.push({
  cat: "kisi", id: "dean-kamen", ids: [], url: /^https?:\/\/(en|tr)\.wikipedia\.org\/wiki\/Dean_Kamen$/i,
  seed: {
    title: "Dean Kamen",
    summary: "Dean Kamen (d. 1951), ABD'li mucit ve girişimcidir. 1989'da gençleri bilim ve teknolojiye özendirmek için FIRST'ü kurdu; FIRST Robotics Competition, FTC, FLL ve FIRST Global onun girişimiyle doğdu.",
    sections: [
      { title: "Buluşları", text: "Üniversite yıllarında taşınabilir ilaç infüzyon pompasını (AutoSyringe) geliştirdi. 1982'de DEKA Research & Development'ı kurdu. iBOT tekerlekli sandalye ve Segway kişisel taşıtı en bilinen buluşları arasındadır. 2000'de ABD Ulusal Teknoloji Madalyası'nı aldı." },
      { title: "FIRST", text: "1989'da FIRST'ü kurdu; ilk FRC yarışması 1992'de New Hampshire'da yapıldı. Woodie Flowers ile birlikte programın \"Gracious Professionalism\" ve \"Coopertition\" kültürünü şekillendirdi. Uluslararası FIRST Global Challenge'ı başlatan FIRST Global'in de kurucusudur." },
    ],
    facts: [{ k: "Doğum", v: "1951, ABD" }, { k: "Meslek", v: "Mucit, girişimci" }, { k: "Kurduğu", v: "FIRST (1989), DEKA (1982), FIRST Global" }, { k: "Ödül", v: "ABD Ulusal Teknoloji Madalyası (2000)" }],
    links: [FIRST, { url: "https://bumpermedia.online/kaynaklar/kurulus/first-global", title: "FIRST Global" }],
    sources: [{ url: "https://en.wikipedia.org/wiki/Dean_Kamen", title: "Dean Kamen – Wikipedia" }],
    tags: ["FIRST", "kurucu", "mucit"], country: "ABD",
  },
});
PEOPLE.push({
  cat: "kisi", id: "woodie-flowers", ids: [], url: /^https?:\/\/(en|tr)\.wikipedia\.org\/wiki\/Woodie_Flowers$/i,
  seed: {
    title: "Woodie Flowers",
    summary: "Woodie Flowers (1943–2019), MIT makine mühendisliği profesörü ve FIRST'ün kurucu isimlerinden biridir. FIRST kültürünün temeli olan \"Gracious Professionalism\" kavramını yaygınlaştırdı; FIRST Yönetim Danışma Kurulu'nun onursal başkanıydı.",
    sections: [
      { title: "MIT", text: "MIT'de uzun yıllar makine mühendisliği dersleri verdi; öğrencilerin sınırlı malzemeyle robot tasarlayıp yarıştırdığı tasarım dersiyle tanındı. Bu ders, FRC'nin yarışma biçimine ilham verdi." },
      { title: "FIRST", text: "Dean Kamen ile birlikte FRC'nin gelişimine öncülük etti, uzun yıllar FIRST'ün seçkin danışmanı (Distinguished Advisor) ve Executive Advisory Board onursal başkanı oldu. FRC'de mentorlara verilen Woodie Flowers Finalist Award onun adını taşır. 2019'da hayatını kaybetti." },
    ],
    facts: [{ k: "Yaşam", v: "1943 – 2019" }, { k: "Kurum", v: "MIT (makine mühendisliği)" }, { k: "FIRST'teki görevi", v: "EAB Onursal Başkanı ve Seçkin Danışman" }, { k: "Adını taşıyan ödül", v: "Woodie Flowers Finalist Award (FRC)" }],
    links: [FIRST, { url: "https://bumpermedia.online/kaynaklar/kurulus/first-robotics-competition", title: "FIRST Robotics Competition" }],
    sources: [SRC, { url: "https://en.wikipedia.org/wiki/Woodie_Flowers", title: "Woodie Flowers – Wikipedia" }],
    tags: ["FIRST", "MIT", "Gracious Professionalism"], country: "ABD",
  },
});

const GT = { "FIRST Yönetim Kurulu (Board of Directors) üyesi": "Yönetim Kurulu", "FIRST üst yönetim ekibi üyesi": "Üst yönetim ekibi", "FIRST Onursal Direktörü": "Onursal Direktörler", "FIRST Kıdemli Danışmanı": "Kıdemli Danışmanlar", "FIRST Yönetim Danışma Kurulu (Executive Advisory Board) üyesi": "Yönetim Danışma Kurulu" };
const GROUPS = Object.keys(GT);
const BOARD = GROUPS.map((g) => ({ title: GT[g], level: 2, text: DATA.filter((p) => p.role.split(";").some((r) => r.trim().startsWith(g))).map((p) => clean(p.name) + (p.title ? " – " + p.title : "")).join("\n") }));

module.exports = { PEOPLE, BOARD, SRC };
