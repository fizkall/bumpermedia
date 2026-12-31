# Bumper FRC Veri Seti

Derleme tarihi: 31 Aralık 2026. Dosyalar UTF-8 CSV'dir; `.gz` olanlar sıkıştırılmıştır (pandas doğrudan okur).

## Türkiye (`turkiye/`): 2018–2026 bütün resmî regionaller + 2027 kadroları

| Dosya | Satır | İçerik |
|---|---|---|
| `etkinlikler.csv` | 35 | Etkinlik kodu, ad, tarih, durum, takım ve maç sayısı |
| `maclar.csv` | 2.308 | Oynanmış maçlar: ittifaklar, puanlar, kazanan |
| `siralamalar.csv` | 1.192 | Sıralama tablosu; o yılın bütün sütunları JSON olarak |
| `ittifaklar.csv` | 712 | İttifak seçimleri (kaptan, seçimler) |
| `oduller.csv` | 722 | Takımların ödülleri |
| `kadrolar.csv` | 1.494 | Hangi takım hangi etkinlikte |
| `bilesen_istatistikleri.csv.gz` | 41.000 | Takım başına puan bileşenleri (TBA COPR) |

## Dünya (`dunya/`)

| Dosya | Satır | İçerik |
|---|---|---|
| `maclar_2002_2019.csv.gz` | 154.369 | Dünyadaki maçlar |
| `kadrolar_1992_2019.csv.gz` | 79.926 | Etkinlik kadroları |
| `oduller_1992_2019.csv.gz` | 36.152 | Ödüller |
| `ittifaklar_2009_2019.csv.gz` | 31.774 | İttifak seçimleri |
| `takimlar_2019.csv.gz` | 6.931 | Dökümdeki takım listesi |

## Site (`site/`): bumpermedia.online reposundaki verinin işlenmiş hâli

| Dosya | Satır | İçerik |
|---|---|---|
| `takimlar.csv` | 2.177 | Takım, okul, konum, sosyal medya, Türkiye regional geçmişi |
| `bekleyen_takimlar.csv` | 1.123 | Sitede "yapay zekâ bekliyor" işaretli takımlar, işlenmiş |
| `okullar.csv` | 4.960 | Takım–okul eşleşmeleri ve okul göstergeleri |
| `chiefdelphi_konulari.csv` | 116 | Türk takımlarının Chief Delphi konuları |
| `sezon_oyunlari.csv` | 31 | Sezonlar ve oyun adları |

### Bekleyenler nasıl işlendi
Kurallarla işlendi, dil modeliyle değil; sonuçlar elle tek tek okunmadı.

- **Takımlar:** Tanıtım cümlesi takımın kendi sitesinden seçildi, uydurulmadı. Sponsor listesinden menü, başlık ve düğme yazıları ayıklandı; yine de tek tük hatalı satır kalabilir. `durum`: `tamam` (tanıtım + sponsor), `kismi`, `veri_yok`.
- **Okullar:** İnceleme bekleyen 756 eşleşme: 274 `onay`, 134 `supheli` (ortak ad yok, okul türü ya da eyaleti farklı), 348 `elle_bak` (kısmi benzerlik). `supheli` ve `elle_bak` satırlarındaki okul göstergelerini kullanmadan önce eşleşmeyi doğrula.

## İşlenmiş tablolar (`islenmis/`)

| Dosya | Satır | İçerik |
|---|---|---|
| `etkinlik_opr.csv.gz` | 75.925 | Etkinlik başına OPR, DPR, CCWM (yalnızca sıralama maçları) |
| `takim_yil.csv.gz` | 38.034 | Takımın her sezonu: maç, galibiyet, güç puanı, sıra, yüzdelik, şampiyonluk, ödül |
| `takim_kariyer.csv` | 6.843 | Takımın bütün yıllarının özeti |
| `yil_ozeti.csv` | 24 | Sezonların puan ortalamaları, farklar, kırmızı kazanma oranı |
| `ittifak_sirasi_sampiyonluk.csv` | 17 | Kaçıncı ittifakın ne sıklıkta şampiyon olduğu |
| `turkiye_ikili_gecmis.csv.gz` | 16.299 | Türkiye 2018–2026: iki takım kaç kez aynı ittifakta, kaç kez rakip |
| `turkiye_2027_takimlar.csv` | 280 | 2027 kadroları, geçmiş gücüne göre sıralı |
| `turkiye_2027_regional_zorluk.csv` | 6 | 2027 regionallerinin geçmiş güce göre zorluğu |
| `tahmin_sinavi.csv` | 93 | Yöntemlerin görmediği maçlardaki isabeti |
| `etkinlik_takvimi.csv` | 2.454 | Dünya etkinliklerinin ad, tarih ve yeri |
| `site_teknoloji.csv` | 859 | Takım sitelerinde adı geçen dil, CAD ve araçlar |

### Nasıl okunur
- **Güç puanı** takımın ittifak puanına tahminî katkısıdır (ridge regresyon, o yılın bütün maçları). `guc_z` bunu yıllar arasında karşılaştırılabilir yapar: 0 ortalama, 2 çok güçlü.
- `kapsam=dunya` satırları (2002–2019) bütün dünyaya, `kapsam=turkiye` satırları (2020+) yalnızca Türkiye regionallerine göredir. **İki grubun `guc_z` değerleri birbiriyle karşılaştırılmaz**; kariyer ortalaması ikisini birlikte alır. Türk takımlarının 2020 sonrası yurt dışı maçları yoktur.
- `sampiyonluk` yalnızca maç verisi olan etkinlikleri sayar; bölüm (division) ve sezon dışı etkinlikler dahildir. Resmî "kazanan" ödülleriyle 1.389 etkinliğin 1.384'ünde aynı çıkar; 2004–2005'teki 5 etkinlikte farklıdır.
- `tahmin_sinavi.csv` içindeki "hep kırmızı" satırı kıyas içindir: elemelerde kırmızı üst sıradaki ittifaktır. Bazı yıllarda bu basit kural OPR'yi geçer.
- 2027 tabloları sadece 2024–2026 Türkiye sonuçlarına bakar; yeni robotu, kadro değişimini ve yeni takımları bilmez.
- `etkinlik_takvimi.csv`: 2002–2012 büyük oranda tamdır, 2013–2019 eksiktir, 2021 yoktur.
- `site_teknoloji.csv`: 0, takımın o aracı kullanmadığı anlamına gelmez; yalnızca sitesinde adı geçmiyordur.

## Bilinen eksikler
- Dünya maçları 2019'da biter: TBA'nın açık dökümü orada duruyor. 2020 sonrası yalnızca Türkiye var.
- 2023 İzmir (`2023tuis3`) için maç verisi yok. 2021'de Türkiye regionali kaydı aranmadı.
- 2027 kadroları derleme günündeki kayıtlardır, değişebilir.
- Dünya dökümünde 21 bozuk maç satırı atlandı; 459 maçın puanı kaynakta yok.
- 2005 öncesinde bazı maçlarda ittifaklar 2 robotludur; üçüncü takım sütunu boştur.
- Sitenin canlı deposundaki (R2) kayıtlar, wiki önerileri dahil, burada yoktur.
- Ödül alan kişilerin adları, e-posta ve telefonlar bilerek çıkarıldı. Sponsor listelerinde bağışçı adı geçebilir.

## Yeniden derleme
```bash
python3 -I veri-seti/arac/derle.py --kazinti <kazınmış sayfalar> --tba <the-blue-alliance-data klasörü> --cd <chiefdelphi.json>
python3 veri-seti/arac/isle.py --kazinti <kazınmış sayfalar>   # numpy + scipy ister
python3 veri-seti/arac/dogrula.py
```

## Kaynaklar
- [The Blue Alliance](https://www.thebluealliance.com) etkinlik sayfaları ve [açık veri dökümü](https://github.com/the-blue-alliance/the-blue-alliance-data) (`LISANS-TBA.txt`)
- [FIRST etkinlik sayfaları](https://frc-events.firstinspires.org)
- Okul göstergeleri: Urban Institute Education Data Portal (NCES CCD, EDFacts), ODC Attribution; Türkiye için 2026 LGS taban puanları
- Chief Delphi ve takımların kendi siteleri
