# APK → Bumper Media veri yükleme API'si

FRC Takım Arşivi APK'sında aranan/toplanan takımlar, "Siteye yükle" deyince doğrudan
bumpermedia.online'a eklenir. Site verileri birleştirir; logo ve fotoğrafları depolar.
Takımın sayfası (`/takim/<no>`) ve OSINT listesi en geç ~2 dakika içinde güncellenir.
Metinler değiştiği için yapay zekâ o takımın sayfasını ilk açılışta baştan düzenler.

---

## 1. Kurulum (site sahibi, bir kez)

1. Uzun ve rastgele bir anahtar üret. En az 24 karakter olmalı, önerilen 64. Örnek:
   - Bilgisayarda: `openssl rand -hex 32`
   - ya da bir şifre yöneticisinin "rastgele şifre üret" özelliği.
2. Vercel → proje **bumper_4-1** → Settings → Environment Variables → **Add**:
   - Key: `ARCHIVE_KEY`
   - Value: ürettiğin anahtar
   - Environment: **Production**
   - **Sensitive** işaretli olsun.
3. Deployments → son yayın → **Redeploy**. Değişken ancak yeni yayında devreye girer.
4. Anahtarı APK'ya, uygulamanın ayarlar ekranından girilecek şekilde koy (aşağıya bak).
   Kodun içine sabit yazma.

Güvenlik:
- Anahtar yalnızca arşive yazabilir: takım ekler, düzenler ve tarama başlatır. Siteye
  başka bir yetki vermez.
- Anahtarı kimseyle paylaşma ve APK'yı başkasına verme. Bir APK açılıp içindeki anahtar
  okunabilir.
- Anahtar sızarsa Vercel'de değerini değiştir, Redeploy et ve APK'ya yenisini gir.
  Eski anahtar hemen geçersiz olur.

---

## 2. Uç noktalar

Temel adres: `https://bumpermedia.online/api/world-archive`

Her istekte gönderilecek başlıklar:

```
Authorization: Bearer <ARCHIVE_KEY>
Content-Type: application/json
```

CORS açıktır; WebView içindeki JavaScript'ten de `fetch` ile çağrılabilir.

| İstek | Ne yapar |
|---|---|
| `GET /api/world-archive` | Anahtarı test eder ve arşiv durumunu döner: `{teams, searched, edited, aiPending, updatedAt}` |
| `POST /api/world-archive/import` | Takımları yükler (asıl kullanılacak uç) |
| `POST /api/world-archive/team/{no}` | Tek takımın alanlarını düzenler veya siler |
| `POST /api/world-archive/scan/{no}` | Sunucu botu takımı tarar: TBA, takım sitesi (kapalıysa Wayback) ve yapay zekâ özeti. 60 sn'ye kadar sürebilir |

### 2.1 Takım yükleme: `POST /import`

Gövde, APK'nın "Dosyaya kaydet" JSON'undaki takım biçimiyle aynıdır:

```json
{
  "takimlar": [
    {
      "no": 2905,
      "isim": "Sultans of Turkiye",
      "okul": "Darüşşafaka Eğitim Kurumları",
      "sehir": "İstanbul", "eyalet": "İstanbul", "ulke": "Türkiye",
      "rookie": 2009,
      "site": "https://www.team2905.com",
      "instagram": "https://instagram.com/sot2905",
      "youtube": "", "x": "", "facebook": "", "tiktok": "", "linkedin": "", "github": "",
      "eposta": "team2905@ornek.com",
      "hakkinda": "Takım hakkında serbest metin",
      "sponsorlar": "Sponsor A\nSponsor B",
      "oduller": "2026 Haliç Regional Winner\n...",
      "iletisim": "Adres / telefon / e-posta metni",
      "notlar": "Kaynaklar ve notlar",
      "hesapNot": "Hesaplarla ilgili notlar",
      "arsiv": "https://web.archive.org/web/2020.../team2905.com",
      "logo": "data:image/webp;base64,....",
      "fotolar": ["data:image/jpeg;base64,....", "https://ornek.com/foto.jpg"],
      "siteVeri": "Takımın sitesinden toplanan düz metin",
      "siteLink": "https://...\nhttps://...",
      "bot": "2026-12-10T20:00:00Z",
      "yzBekle": false,
      "arsivYok": false
    }
  ]
}
```

Alan kuralları:

- `no` zorunlu (1–99999). Diğer bütün alanlar isteğe bağlı.
  `takimlar` yerine `teams` anahtarı da kabul edilir.
- **Boş alan eskiyi silmez.** Yalnızca dolu alanlar yazılır, yani tek bir alanı göndermek
  güvenlidir. Bir alanı silmek için `/team/{no}` kullan (2.2).
- Sosyal hesaplar mevcutlarla birleşir. E-posta ve fotoğraflar eklenir ve tekilleştirilir.
  Sponsor listesi, gönderilirse tamamen yenisiyle değişir.
- Linkli alanlarda (`site`, sosyal) metnin içindeki ilk `http(s)` linki alınır. Not
  eklenmiş değerler de çalışır, örneğin `"http://x.com (site kapanmış)"`. Şemasız alan
  adları (`team2905.com`) `https://` ile tamamlanır.
- `eposta` ve `iletisim` içindeki bütün e-posta adresleri ayıklanır.
- Görseller:
  - `logo`: `data:image/(webp|png|jpeg);base64,...` ya da `https://` link.
  - `fotolar`: data URL ya da `https://` link listesi. Yalnızca ilk 20 data URL yüklenir,
    takım başına en fazla 40 fotoğraf tutulur.
  - Her görsel en fazla **1,5 MB**, ama 300 KB altı önerilir. Göndermeden önce küçült:
    logo ~256 px kare, fotoğraf ~1024 px, WebP kalite 0,65–0,85.
  - Bozuk veya izin verilmeyen biçimdeki görseller sessizce atlanır.
- `siteVeri` en fazla 60.000 karakter tutulur. `siteLink` satır satır linklerdir.

Sınırlar:

- İstek gövdesi en fazla **4,5 MB**.
- İstek başına en fazla **400 takım** işlenir.
- Görsel varsa daha küçük parçalar gönder: **≤ 60 takım ve ≤ 3 MB**.
- İstek en fazla 60 sn sürer.
- Parçaları **sırayla** gönder; aynı anda birden fazla import isteği atma.

Cevap:

```json
{
  "ok": 2, "skipped": 0, "images": 3, "sites": 1,
  "numbers": [2905, 3390],
  "pages": ["https://bumpermedia.online/takim/2905", "https://bumpermedia.online/takim/3390"]
}
```

- `ok`: kaydedilen takım sayısı.
- `skipped`: `no` alanı geçersiz olduğu için atlananlar.
- `images`: yüklenen görsel sayısı.
- `sites`: kaydedilen site metni sayısı.

### 2.2 Tek takımı düzenle: `POST /team/{no}`

```json
{ "name": "Yeni ad", "website": "https://...", "social": { "instagram": "https://..." },
  "about": "...", "sponsors": ["A", "B"], "email": ["a@b.com"], "logo": "https://...",
  "school": "", "city": "", "state": "", "country": "",
  "awardsText": "", "contactText": "", "notes": "", "accountNotes": "", "photos": ["https://..."] }
```

- Yalnızca gönderilen alanlar değişir.
- Boş metin (`""`) o alanı **siler**. Silinen alan, TBA'daki değerin yerine de gizli kalır.
- Bir sosyal hesabı silmek için değerini boş gönder: `"social": { "x": "" }`.
- Cevap: `{ "ok": true, "team": { ...arşivdeki kayıt } }`.

### 2.3 Hatalar

| Kod | Anlamı | Ne yapmalı |
|---|---|---|
| 401 | Anahtar yok veya yanlış (ya da Vercel'de `ARCHIVE_KEY` tanımlı değil) | Ayarlardaki anahtarı kontrol et. Yeniden deneme |
| 400 | Gövde hatalı (`takimlar` dizisi yok) | Biçimi düzelt |
| 413 | Gövde 4,5 MB'tan büyük | Parçayı küçült, görselleri sıkıştır |
| 404 | Yanlış adres | URL'yi kontrol et |
| 429, 5xx, ağ hatası | Geçici sorun | 2 s, 4 s, 8 s, 16 s bekleyerek en fazla 4 kez yeniden dene |
| 502 `{error}` | Sunucuda işlem hatası (mesaj `error` içinde) | Mesajı kullanıcıya göster; bir kez yeniden dene |

---

## 3. Örnek kod

### 3.1 WebView içindeki JavaScript

```js
async function bmUpload(teams, key, onProgress) {
  const API = "https://bumpermedia.online/api/world-archive";
  const H = { "Authorization": "Bearer " + key, "Content-Type": "application/json" };
  // Anahtar testi
  const t = await fetch(API, { headers: H });
  if (t.status === 401) throw new Error("Anahtar geçersiz");
  // ≤60 takım ve ≤3 MB'lık parçalar
  const parts = []; let cur = [], size = 0;
  for (const x of teams) {
    const s = JSON.stringify(x).length;
    if (cur.length && (cur.length >= 60 || size + s > 3e6)) { parts.push(cur); cur = []; size = 0; }
    cur.push(x); size += s;
  }
  if (cur.length) parts.push(cur);
  const total = { ok: 0, skipped: 0, images: 0, pages: [] };
  for (let i = 0; i < parts.length; i++) {
    let r, j;
    for (let a = 0; a < 5; a++) {
      try {
        r = await fetch(API + "/import", { method: "POST", headers: H, body: JSON.stringify({ takimlar: parts[i] }) });
        j = await r.json().catch(() => ({}));
        if (r.ok || (r.status < 500 && r.status !== 429)) break;
      } catch (e) { r = null; }
      await new Promise((res) => setTimeout(res, 2000 * 2 ** a));
    }
    if (!r || !r.ok) throw new Error((j && j.error) || "Yükleme hatası (HTTP " + (r ? r.status : "ağ") + ")");
    total.ok += j.ok; total.skipped += j.skipped; total.images += j.images; total.pages.push(...(j.pages || []));
    onProgress && onProgress(i + 1, parts.length, total);
  }
  return total;
}
```

### 3.2 Kotlin (OkHttp)

```kotlin
val JSON = "application/json".toMediaType()
fun upload(client: OkHttpClient, key: String, teamsJsonArray: String): String {
    val body = "{\"takimlar\":$teamsJsonArray}".toRequestBody(JSON)
    val req = Request.Builder()
        .url("https://bumpermedia.online/api/world-archive/import")
        .header("Authorization", "Bearer $key")
        .post(body).build()
    client.newCall(req).execute().use { r ->
        val text = r.body?.string() ?: ""
        if (!r.isSuccessful) throw IOException("HTTP ${r.code}: $text")
        return text // {"ok":..,"pages":[..]}
    }
}
```

Bu kodu ana iş parçacığında çalıştırma: coroutine `Dispatchers.IO` ya da arka plan
thread'i kullan. OkHttp zaman aşımını en az 70 saniye yap.

---

## 4. Diğer Claude için hazır görev metni

Aşağıdaki metni APK'yı düzenleyecek Claude'a ver. Bu dosyayı da ekle.

> FRC Takım Arşivi APK'sına "Siteye yükle" özelliği ekle. API belgesi ekteki
> `APK-API.md` dosyasında.
> 1. Ayarlara "Bumper Media API anahtarı" alanı ekle. Anahtarı Android'de
>    `EncryptedSharedPreferences` ile ya da en azından özel `SharedPreferences` ile
>    sakla. Koda sabit yazma, loglara yazma.
> 2. Ayarlar ekranına "Bağlantıyı test et" düğmesi koy:
>    `GET https://bumpermedia.online/api/world-archive`. 200 gelirse "Bağlandı", 401 gelirse
>    "Anahtar yanlış" göster.
> 3. Takım listesine ve takım detayına "Siteye yükle" düğmesi koy. Seçili takımlar ya da
>    hepsi, uygulamanın "Dosyaya kaydet" JSON'undaki takım biçimiyle gönderilsin:
>    `POST /api/world-archive/import`, gövde `{ "takimlar": [...] }`.
> 4. Göndermeden önce görselleri küçült: logo 256 px, fotoğraf 1024 px, WebP, her biri
>    300 KB altında. Parçalar ≤ 60 takım ve ≤ 3 MB olsun, sırayla gönderilsin. 429, 5xx ve
>    ağ hatalarında 2-4-8-16 s bekleyerek yeniden dene; 401 ve 400'de durup mesajı göster.
> 5. İlerleme göster ("3/12 parça, 180 takım"). Bitince cevaptaki toplam `ok`, `images` ve
>    `skipped` değerlerini göster. Takım detayında cevaptaki `pages` linkini
>    ("Sitede aç") ver.
> 6. Başarıyla yüklenen takımları işaretle (ör. `siteYuklendi` zamanı). Sonraki
>    "değişenleri yükle" işlemi yalnızca o zamandan sonra değişenleri göndersin.
> 7. Mevcut uygulama davranışını bozma. Yükleme isteğe bağlı olsun, anahtar girilmeden
>    düğmeler devre dışı kalsın.
