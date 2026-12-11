// Fikret Yuksel Egitim Vakfi kisileri (kaynak: https://www.fyev.org/hakkimizda/ – Aralik 2026)
// Her kisi "kisi" kategorisine tek kayit olarak eklenir; _kb.js CANON listesine katilir.
const SRC = { url: "https://www.fyev.org/hakkimizda/", title: "Hakkımızda – Fikret Yüksel Eğitim Vakfı" };
const VAKIF = { url: "https://bumpermedia.online/kaynaklar/kurulus/fikret-yuksel-vakfi", title: "Fikret Yüksel Vakfı" };
const IMG = "https://www.fyev.org/wp-content/uploads/";

// [ad, vakiftaki gorev(ler), kurum/meslek, kisa ozgecmis, foto yolu, linkedin]
const P = [
  ["Susan Burchard", "Mütevelli Heyeti Başkanı", "", "Fikret Yüksel Eğitim Vakfı Mütevelli Heyeti Başkanı.", "2025/08/square-mom-for-website-768x768-1.webp", ""],
  ["Alex Francis Burchard", "Mütevelli Heyeti üyesi; Yönetim Kurulu Başkanı", "", "Fikret Yüksel Eğitim Vakfı Yönetim Kurulu Başkanı. Türkiye'deki FIRST gönüllü ağına öncülük eder.", "2025/12/2-768x768.png", ""],
  ["Ayşe Selçok Kaya", "Mütevelli Heyeti üyesi; Yönetim Kurulu Başkan Yardımcısı", "", "Fikret Yüksel Eğitim Vakfı Yönetim Kurulu Başkan Yardımcısı.", "2025/12/3-768x768.webp", ""],
  ["Hasan Bilgin", "Yönetim Kurulu asil üyesi", "", "Fikret Yüksel Eğitim Vakfı Yönetim Kurulu asil üyesi.", "2025/12/5-768x768.webp", ""],
  ["Adnan Bayram", "Yönetim Kurulu asil üyesi", "", "Fikret Yüksel Eğitim Vakfı Yönetim Kurulu asil üyesi.", "2025/12/7-768x768.webp", ""],
  ["Müge Tuvay", "Yönetim Kurulu asil üyesi", "", "Fikret Yüksel Eğitim Vakfı Yönetim Kurulu asil üyesi.", "2025/12/6-768x768.webp", ""],
  ["Mustafa Çağatay Kaya", "İktisadi İşletme Genel Müdürü; Yönetim Kurulu yedek üyesi", "", "Fikret Yüksel Eğitim Vakfı İktisadi İşletme Genel Müdürü ve Yönetim Kurulu yedek üyesi.", "2025/12/10-768x768.png", ""],
  ["Esra Ağım Bilgin", "Yönetim Kurulu yedek üyesi", "", "Fikret Yüksel Eğitim Vakfı Yönetim Kurulu yedek üyesi.", "2025/12/8-768x768.png", ""],
  ["Barış Balcı", "Yönetim Kurulu yedek üyesi", "", "Fikret Yüksel Eğitim Vakfı Yönetim Kurulu yedek üyesi.", "2025/12/9-768x768.png", ""],
  ["Ali Eşelioğlu", "Onur Kurulu üyesi", "CoinTR – CEO ve Yönetim Kurulu Üyesi", "Finans, bankacılık ve medyada üst düzey yönetici. Merkez Bankası Genel Müdür Yardımcılığı, Doğan TV Holding Finans Direktörlüğü ve Saray Halı Grubu CFO'luğu yaptı; CoinTR CEO'su.", "2026/05/ali-eselioglu-150x150.png", "https://www.linkedin.com/in/alieselioglu/"],
  ["Burak Kuralkan", "Onur Kurulu üyesi", "LinkedIn İrlanda – Talent Solutions Satış Direktörü", "LinkedIn İrlanda'da Güney ve Doğu Avrupa Talent Solutions satış direktörü; 23 yılı aşkın satış deneyimi, MBA.", "2026/05/burak-kuralkan-150x150.png", "https://www.linkedin.com/in/burakkuralkan"],
  ["Burhan Şengün", "Onur Kurulu üyesi", "Gelecek Nesil Bilim Derneği – Yönetim Kurulu Başkanı (JR. Robotics)", "33 yıllık eğitimci ve STEM lideri. Türkiye'de FIRST Robotics ve Drone Soccer'ın yaygınlaşmasına öncülük etti; 2024 FIRST Foundation Inspire the Future: Global Educator ödülü sahibi.", "2026/05/burhan-sengun-150x150.png", "https://tr.linkedin.com/in/burhansengun"],
  ["Can Kavanoz", "Onur Kurulu üyesi", "YGA – Yönetim Kurulu Üyesi; bağımsız danışman", "Strateji ve ekosistem danışmanı; YGA (Young Guru Academy) Yönetim Kurulu üyesi. Daha önce Komtaş, Accenture, EY Dubai ve Turkcell'de çalıştı.", "2026/05/can-kavanoz-150x150.png", "https://www.linkedin.com/in/cankavanoz/"],
  ["Cem Çelebiler", "Onur Kurulu üyesi", "Turknet – Kurucu ve CEO", "MIT'de elektrik mühendisliği, bilgisayar bilimi ve matematik okudu. 1996'da Turknet'i (eski NetOne) kurdu; 2005-2009'da Türkiye İnternet Derneği Başkanıydı, ECTA Yönetim Kurulu üyesi.", "2026/05/cem-celebiler-150x150.png", "https://www.linkedin.com/in/cem01/"],
  ["Çiğdem Kılıç", "Onur Kurulu üyesi", "Chikara – Kurucu", "Boğaziçi Bilgisayar Mühendisliği mezunu; Garanti BBVA Teknoloji, Broadcom Türkiye ve Softtech'te yöneticilik yaptı. 2024'ten beri Chikara'da üst yönetim danışmanlığı veriyor.", "2026/05/cigdem-kilic-150x150.png", "https://www.linkedin.com/in/%C3%A7i%C4%9Fdem-yurdakul-k%C4%B1l%C4%B1%C3%A7-4834603/"],
  ["Taner Dursun", "Onur Kurulu üyesi", "TÜBİTAK BİLGEM – Blokzincir Laboratuvarı Yöneticisi", "Dr.; İTÜ Bilgisayar Mühendisliği'nden lisans, yüksek lisans ve doktora. TÜBİTAK BİLGEM Blokzincir Laboratuvarı yöneticisi; bilgi güvenliği ve dijital para üzerine çalışıyor.", "2026/05/dr.-taner-dursun-150x150.png", "https://www.linkedin.com/in/taner-dursun/"],
  ["Elif Üstebay Tınar", "Onur Kurulu üyesi", "Girişimci ve yatırımcı", "Doktortakvimi.com'un kurucularından; teknoloji girişimlerine yatırım yapıyor. Vakfa 2018'de jüri olarak başladı, 2021'de Yılın Gönüllüsü seçildi; 2022'den beri kurumsal ilişkiler ve mezun çalışmalarına katkı veriyor.", "2026/05/elif-ustebaytinar-150x150.png", "https://tr.linkedin.com/in/elif-%C3%BCstebay-t%C4%B1nar-02a3a57"],
  ["Göker Gözetlik", "Onur Kurulu üyesi", "Şişecam – Bilgi Teknolojileri Yöneticisi", "Elektronik mühendisi; Şişecam'da bilgi teknolojileri yöneticisi, otomasyon ve dijital dönüşüm alanında çalışıyor.", "2026/05/goker-gozetlik-150x150.png", "https://www.linkedin.com/in/g%C3%B6ker-g%C3%B6zetlik-mba-11905122/"],
  ["Hasan Fehmi Kaya", "Onur Kurulu üyesi", "TECO Energy – Kıdemli Mühendis", "Elektronik mühendisi, robotik yüksek lisansı. ABD Dışişleri Bakanlığı'nda Diplomatic Technology Professional olarak çalıştı; Florida'da TECO Energy'de kıdemli mühendis.", "2026/05/hasan-fehmi-kaya-150x150.png", "https://www.linkedin.com/in/hasan-fehmi-kaya"],
  ["Itır Ürünay Aydoğan", "Onur Kurulu üyesi", "Yapı Kredi – Ekosistem Bankacılığı ve İnovasyon Direktörü", "13 yılı aşkın dijital bankacılık deneyimi; Yapı Kredi Ekosistem Bankacılığı ve İnovasyon Direktörü.", "2026/05/itir-urunay-aydogan-150x150.png", "https://tr.linkedin.com/in/itir-aydogan"],
  ["Kadem Usta", "Onur Kurulu üyesi", "Birikim Pilleri – Genel Müdür; PİLDER Yönetim Kurulu Başkanı", "Batarya ve enerji depolama uzmanı; Birikim Pilleri Genel Müdürü, 2022'den beri PİLDER Yönetim Kurulu Başkanı.", "2026/05/kadem-usta-150x150.png", "https://tr.linkedin.com/in/kademusta"],
  ["Levent Oğuz", "Onur Kurulu üyesi", "Thermo Fisher Scientific – Global İş Geliştirme Müdürü", "Boğaziçi Ekonomi mezunu; Mercedes-Benz, 3M, Solventum ve Thermo Fisher'da üst düzey görevler. İrlanda'dan 60'tan fazla ülkede ticari operasyonları yönetiyor.", "2026/05/levent-oguz-150x150.png", "https://ie.linkedin.com/in/leventoguz"],
  ["Özgür Aslan", "Onur Kurulu üyesi", "Siemens – Dijital Deneyim ve Uygulama Merkezi Yöneticisi", "Makine mühendisi; açık kaynaklı Sigma3D yazıcıyı geliştirdi. 2014-2016'da Darüşşafaka Robot Kulübü'ne mentorluk yaptı, 2015'ten beri FRC'de gönüllü jüri ve jüri danışmanı.", "2026/05/ozgur-aslan-150x150.png", "https://www.linkedin.com/in/ozgur-aslan-3b208815/"],
  ["Itır Erhart", "Onur Kurulu üyesi", "İstanbul Bilgi Üniversitesi – İletişim Fakültesi Dekanı", "Prof. Dr.; Adım Adım ve Açık Açık'ın kurucularından, 2014 Ashoka Fellow. İstanbul Bilgi Üniversitesi İletişim Fakültesi Dekanı.", "2026/05/prof.-dr.-itir-erhart-150x150.png", "https://tr.linkedin.com/in/prof-dr-itir-erhart-090ab41"],
  ["Sabri Tekli", "Onur Kurulu üyesi", "Mersin Organize Sanayi Bölgesi – Yönetim Kurulu Başkanı", "Tekli Orman Ürünleri başta olmak üzere sekiz işletmenin kurucusu; 2009'dan beri Mersin OSB Yönetim Kurulu Başkanı.", "2026/05/sabri-tekli-150x150.png", ""],
  ["Ümit Musa Deniz", "Onur Kurulu üyesi", "Binance Türkiye – Bilgi Teknolojileri", "Finansal teknolojilerde yaklaşık 18 yıllık deneyim; Société Générale, Intertech, Türkiye Varlık Fonu ve Binance Türkiye'de görev aldı.", "2026/05/umit-musa-deniz-150x150.png", "https://www.linkedin.com/in/umitdeniz/"],
  ["Wu Yongxi (Lance)", "Onur Kurulu üyesi", "Huawei Cloud – Ekosistem ve İş Ortakları İş Geliştirme Direktörü", "Telekomünikasyon ve bulut bilişim uzmanı; USTC'de iletişim mühendisliği yüksek lisansı.", "2026/05/wu-yongxi-lance-150x150.png", "https://www.linkedin.com/in/lance-wu-112bb559/"],
  ["Yasin Kocaoğlu", "Onur Kurulu üyesi", "Caudalie Türkiye – Ülke Müdürü", "Boğaziçi İşletme mezunu; 2011'den beri Caudalie Türkiye Ülke Müdürü.", "2026/05/yasin-kocaoglu-150x150.png", "https://www.linkedin.com/in/yasin-kocaoglu-57264221/"],
  ["Zeki Devrim Sırdaş", "Onur Kurulu üyesi; FRC/FTC Planlama Komitesi üyesi", "Avukat; LEGO Education sertifikalı eğitmen", "2009'dan beri FIRST LEGO League takımlarına gönüllü mentor; LEGO Education Academy sertifikalı öğretmen eğitmeni ve vakfın FRC/FTC Planlama Komitesi üyesi.", "2026/05/zeki-devrim-sirdas-150x150.png", "https://tr.linkedin.com/in/zeki-devrim-s%C4%B1rda%C5%9F-a567a613"],
];

const slug = (s) => String(s).toLocaleLowerCase("tr").replace(/\(.*?\)/g, "").replace(/ı/g, "i").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const PEOPLE = P.map(([name, role, org, bio, img, li]) => ({
  cat: "kisi", id: slug(name), ids: [], url: null,
  seed: {
    title: name,
    summary: name + ", Fikret Yüksel Eğitim Vakfı'nda " + role.split(";").map((x) => x.trim()).join(" ve ") + " olarak görev yapıyor. " + (org ? (bio.includes(org.split(" – ")[0]) ? "" : org + ". ") + bio : ""),
    facts: [{ k: "Vakıftaki görevi", v: role }].concat(org ? [{ k: "Kurum", v: org }] : []),
    links: [VAKIF, SRC].concat(li ? [{ url: li, title: "LinkedIn" }] : []),
    sources: [SRC],
    photos: [IMG + img],
    tags: ["Fikret Yüksel Vakfı", /Onur/.test(role) ? "Onur Kurulu" : /Mütevelli/.test(role) ? "Mütevelli Heyeti" : "Yönetim Kurulu", "Türkiye"],
    country: "Türkiye",
  },
}));

// Vakif sayfasina eklenecek yonetim bolumu
const groups = { "Mütevelli Heyeti": (r) => /Mütevelli/.test(r), "Yönetim Kurulu": (r) => /Yönetim Kurulu|İktisadi/.test(r), "Onur Kurulu": (r) => /Onur/.test(r) };
const BOARD = Object.entries(groups).map(([t, f]) => ({ title: t, level: 2, text: P.filter((p) => f(p[1])).map((p) => p[0] + " – " + p[1].split(";").map((x) => x.trim()).filter((x) => t === "Onur Kurulu" || !/Onur/.test(x)).join(", ") + (t === "Onur Kurulu" && p[2] ? " (" + p[2] + ")" : "")).join("\n") }));

module.exports = { PEOPLE, BOARD, slug, SRC };
