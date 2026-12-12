// FRC oyunlari 1992–2022 (kaynak: https://first-a-holics.com/frc-games/ – oyun kilavuzlari, programlar,
// yilliklar, kit listeleri). Belge listesi _seeds_games.json'da (sayfadan ayiklandi); her sezon "kickoff"
// kategorisine bir sayfa olarak eklenir. Ozetler Turkce, kisa ve kendi cumlelerimizle.
const DATA = require("./_seeds_games.json");
// Saha/puanlama notlari ve gorseller: /oyun-arsivi (Team358 arsiv goruntuleri)
const OYUN = require("./_seeds_oyun.json");
// 2019–2026 sezonlari: Wikipedia ozetleri (Ingilizce metin; ozetler Turkce)
const WIKI = require("./_seeds_wiki.json");
const WK = { "Number of teams": "Takım sayısı", "Number of regionals": "Regional sayısı", "Number of district events": "District etkinliği", "Championship location": "Şampiyona yeri", "Champions": "Şampiyon ittifak", "Chairman's Award winner": "Chairman's Award", "Impact Award winner": "FIRST Impact Award", "Woodie Flowers Award winner": "Woodie Flowers Award" };
const EXTRA = [{ year: 2023, name: "Charged Up" }, { year: 2024, name: "Crescendo" }, { year: 2025, name: "Reefscape" }, { year: 2026, name: "Rebuilt" }].map((g) => Object.assign({ docs: [] }, g));
const { slug } = require("./_seeds_fyev");
const SRC = { url: "https://first-a-holics.com/frc-games/", title: "FRC Games – FIRST-a-Holics arşivi" };
const ARCH = { url: "https://www.firstinspires.org/resource-library/frc/archived-game-documentation", title: "FIRST – arşivlenmiş oyun belgeleri" };
const FRC = { url: "https://bumpermedia.online/kaynaklar/kurulus/first-robotics-competition", title: "FIRST Robotics Competition" };
const ALL = { url: "https://bumpermedia.online/kaynaklar/kickoff", title: "Tüm FRC sezonları ve oyunları" };
const D = {
  1992: "FRC'nin ilk sezonu. Mısır taneleriyle kaplı sahada robotlar tenis toplarını toplayıp kendi bölgelerine taşıdı; yarışma New Hampshire'da yapıldı.",
  1993: "Halı kaplı sahada robotların topları toplayıp hedefe taşıdığı ikinci FRC oyunu.",
  1994: "Robotların topları merkezdeki kuleye yerleştirmeye çalıştığı oyun.",
  1995: "Robotların topları rampadan yukarı taşıyıp hedefe ulaştırdığı oyun.",
  1996: "Altıgen sahada robotların topları hedeflere taşıdığı oyun.",
  1997: "Robotların şişme halkaları (toroid) merkezdeki hedefe yerleştirdiği oyun.",
  1998: "Robotların topları sahanın ortasındaki hedeflere yerleştirdiği, insan oyuncuların da puana katkı yaptığı oyun.",
  1999: "Robotların şişme \"floppy\" parçaları hedefe taşıdığı ve merkezdeki platform için mücadele ettiği; ittifak (alliance) fikrinin öne çıktığı oyun.",
  2000: "Adı FIRST'ün iş birliği içinde rekabet (coopertition) fikrinden gelen; robotların topları hedeflere taşıyıp maç sonunda tırmandığı oyun.",
  2001: "Dört takımın tek ittifak olarak birlikte puan topladığı, köprüyü dengeleme fikrine dayanan oyun.",
  2002: "Robotların hedef kalelerini bölgelere taşıyıp topları içlerine doldurduğu oyun.",
  2003: "Robotların plastik kutuları istifleyip devirdiği, rampanın tepesi için mücadele ettiği oyun.",
  2004: "Robotların topları hedeflere attığı ve maç sonunda bara asıldığı oyun.",
  2005: "Robotların üçgen parçaları (tetra) 3x3 hedef ızgarasına yerleştirdiği, XOX mantığıyla oynanan oyun.",
  2006: "Robotların topları yüksek kaleye fırlattığı, atış mekanizmalarının ön plana çıktığı oyun.",
  2007: "Robotların şişme halkaları merkezdeki rafa (rack) asarak sıra oluşturduğu oyun.",
  2008: "Robotların büyük topları (trackball) pist etrafında taşıyıp üst geçidin üzerinden aşırdığı yarış oyunu.",
  2009: "Ay temalı oyun: kaygan zeminde robotlar rakip robotların römorklarına top attı.",
  2010: "Futbol topları ve sahadaki tümseklerle oynanan, maç sonunda tırmanma bölümü olan oyun.",
  2011: "Robotların şişme halkaları FIRST logosu biçiminde dizdiği, sonunda minibot yarışının yapıldığı oyun.",
  2012: "Basketbol temalı oyun: robotlar topları potalara atıp maç sonunda köprülerde dengelendi.",
  2013: "Robotların diskleri (frisbee) kalelere fırlatıp piramide tırmandığı oyun.",
  2014: "Büyük toplarla oynanan, ittifak içi pas ve asist puanlarının öne çıktığı oyun.",
  2015: "Geri dönüşüm temalı oyun: robotlar kutuları (tote) istifleyip üzerine çöp kutuları koydu; ittifaklar rakiple doğrudan karşılaşmadı.",
  2016: "Ortaçağ kalesi temalı oyun: robotlar engelleri aşıp rakip kaleye taş (boulder) attı ve kaleyi kuşattı.",
  2017: "Steampunk temalı oyun: robotlar zeplinlere dişli ve yakıt taşıyıp maç sonunda ipe tırmandı.",
  2018: "Video oyunu temalı oyun: robotlar küpleri (power cube) terazi ve anahtarlara yerleştirip maç sonunda tırmandı.",
  2019: "Uzay temalı oyun: robotlar roketlere ve kargo gemisine kapak (hatch panel) ve kargo yerleştirdi; başta \"Sandstorm\" bölümü vardı.",
  2020: "Robotların toplarını (power cell) hedeflere attığı, kontrol panelini çevirip jeneratöre tırmandığı oyun. Sezon COVID-19 nedeniyle yarıda kaldı.",
  2021: "COVID-19 nedeniyle Infinite Recharge oyunu, takımların kendi alanlarında yaptığı beceri yarışmalarıyla uzaktan sürdürüldü.",
  2022: "Robotların topları (cargo) merkezdeki hedefe (hub) attığı ve maç sonunda hangar barlarına tırmandığı oyun.",
  2023: "Enerji temalı oyun: robotlar koni ve küpleri (cone, cube) ızgaralara (grid) yerleştirdi, maç sonunda şarj istasyonunda (charging station) dengelendi.",
  2024: "Müzik temalı oyun: robotlar halka biçimindeki notaları (note) hoparlöre (speaker) ve amfiye (amp) attı, maç sonunda sahnedeki zincirlere tırmandı.",
  2025: "Mercan resifi temalı oyun: robotlar mercanları (coral) resifin kollarına yerleştirdi, yosun toplarını (algae) işlemciye ve mavnadaki ağa attı, maç sonunda mavnaya tırmandı.",
  2026: "Arkeoloji temalı oyun: robotlar köpük topları (fuel) sırayla etkinleşen kendi hedeflerine (hub) attı, maç sonunda merdiven biçimindeki kuleye (tower) üç basamağa kadar tırmandı.",
};
const GAMES = DATA.concat(EXTRA).map((g) => {
  const W = WIKI[g.year];
  const wf = W ? Object.entries(W.info).filter(([k, v]) => WK[k] && v).map(([k, v]) => ({ k: WK[k], v: v.slice(0, 300) })) : [];
  const name = g.name, id = "frc-" + g.year + "-" + slug(name.replace(/\(\d{4}\)/, ""));
  const docs = g.docs.map((d) => ({ url: d.url, title: d.title }));
  const contents = g.docs.filter((d) => d.items && d.items.length).map((d) => d.title + ": " + d.items.join(", ")).join("\n");
  const kinds = new Set(g.docs.map((d) => /manual|rules|game/i.test(d.title) ? "oyun kılavuzu" : /kit|kop/i.test(d.title) ? "kit listesi" : /yearbook/i.test(d.title) ? "yıllık" : /program/i.test(d.title) ? "etkinlik programı" : /update/i.test(d.title) ? "güncellemeler" : null).filter(Boolean));
  return {
    cat: "kickoff", id, ids: [slug(g.year + " " + name), "frc-" + g.year], url: null, soft: true,
    seed: {
      title: g.year + " – " + name,
      summary: name + ", " + g.year + " FIRST Robotics Competition sezonunun oyunudur. " + (D[g.year] || ""),
      year: g.year, seasons: [g.year],
      facts: [{ k: "Sezon", v: String(g.year) }, { k: "Oyun", v: name }].concat(docs.length ? [{ k: "Arşivdeki belge", v: docs.length + " belge" + (kinds.size ? " (" + [...kinds].join(", ") + ")" : "") }] : [], wf),
      sections: [
        { title: "Oyun", level: 1, text: D[g.year] || name + " oyunu." },
        docs.length ? { title: "Belgeler", level: 1, text: "Bu sezonun oyun kılavuzu, güncellemeleri, etkinlik programları ve diğer resmî belgeleri (FIRST telif hakkıyla, başvuru amacıyla arşivlenmiştir) aşağıdaki Bağlantılar bölümündedir. Toplam " + docs.length + " belge." } : null,
        OYUN[g.year] ? { title: "Saha ve puanlama", level: 1, text: (OYUN[g.year].badge + "\n" + OYUN[g.year].text).trim() + "\n\nGörseller: Team358.org arşivi – https://bumpermedia.online/oyun-arsivi#s" + g.year } : null,
        contents ? { title: "Belge içerikleri", level: 2, text: contents.slice(0, 5900) } : null,
        W ? { title: "Wikipedia özeti (İngilizce)", level: 1, text: W.lead + "\n\nKaynak: " + W.url } : null,
        ...(W ? W.sections.map((x) => ({ title: x.title, level: Math.min((x.level || 1) + 1, 3), text: x.text })) : []),
      ].filter(Boolean),
      photos: [].concat(g.cover ? [g.cover] : [], W && W.logo ? [W.logo] : [], OYUN[g.year] ? OYUN[g.year].photos.map((p) => p.url) : []),
      links: [ALL, FRC].concat(W ? [{ url: W.url, title: "Wikipedia – " + g.name + " (" + g.year + ")" }] : [], OYUN[g.year] ? [{ url: "https://bumpermedia.online/oyun-arsivi#s" + g.year, title: "Saha ve oyun arşivi (görseller)" }] : [], docs, g.year >= 2009 ? [ARCH] : []),
      sources: (g.docs.length ? [SRC] : []).concat(W ? [{ url: W.url, title: "Wikipedia – " + g.name }] : []),
      tags: ["FRC", "oyun", "sezon", String(g.year)],
    },
  };
});
module.exports = { GAMES };
