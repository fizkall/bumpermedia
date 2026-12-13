# Wiki Hub kurulumu ve kullanımı

Bumper Media Wiki Hub; ham veriyi wiki sayfasına derler, wiki sayfalarına canlı veri basar ve her yeni
veri kümesini/komutu hem REST API'ye hem MCP sunucusuna otomatik ekler.

| Parça | Dosya | Not |
|---|---|---|
| API + derleyici + kayıt defteri | `api/_hub.js`, rotalar `api/v1.js` | Ayrı `server.js` yok: Hobby planında 12 fonksiyon dolu, rotalar mevcut `/api/v1` yönlendiricisinde |
| Dinamik MCP sunucusu | `api/mcp.js` (canlı `/mcp`) + `mcp-server.js` (isteğe bağlı yerel stdio) | Kayıtlı her komut `bumper_exec_<ad>` olarak listelenir |
| Wiki istemcisi | `wiki-sync-client.js` | `/kaynaklar/wiki/*` sayfalarında kendiliğinden çalışır |
| Kayıt defteri kopyası | `mcp-tools-registry.json`, `CLAUDE.md` bloğu | `scripts/hub-sync.mjs` + `.github/workflows/hub-sync.yml` |

Varsayılanlar:
- API adresi `https://bumpermedia.online/api/v1`.
- Wiki türü: Bumper'ın kendi web wiki'si (FRC Kaynakları, kategori `wiki`).
- Anahtar değişkeni `BUMPER_MEDIA_API_KEY`.

## 1. Kurulum

1. **Sunucu tarafı:** Ek ayar gerekmez. `main`'e push edilince Vercel yayınlar. Veri R2'de durur:
   - `hub/registry.json`: kayıt defteri;
   - `hub/data/<slug>.json`: veri kümeleri;
   - sayfalar `kb/wiki`'de.
2. **Yazma anahtarı:** bumpermedia.online > Ayarlar > Geliştirici API'den **yönetici hesabıyla** bir `bm_` anahtarı al.
   Anahtarı yalnızca kendi bilgisayarında ortam değişkeni olarak tut, sohbete ya da repoya koyma:
   ```bash
   export BUMPER_MEDIA_API_KEY='bm_...'
   ```
3. **Claude'a MCP olarak bağla.** Okuma için anahtar gerekmez:
   ```bash
   claude mcp add --transport http bumper https://bumpermedia.online/mcp
   ```
   Yazma araçları da yerelde lazımsa, yerel stdio sunucusunu ekle:
   ```bash
   claude mcp add bumper-hub -e BUMPER_MEDIA_API_KEY="$BUMPER_MEDIA_API_KEY" -- node "$PWD/mcp-server.js"
   ```
4. **Kayıt defteri kopyası:** GitHub Actions'taki "Hub sync" iş akışı her gün çalışır. Elle çalıştırmak için:
   ```bash
   node scripts/hub-sync.mjs
   ```

## 2. Test ve tetikleme

Çalışma kuralları:
- Komutlar sırayla çalıştırılır. Yazma komutları `BUMPER_MEDIA_API_KEY` ister, okuma komutları anahtarsızdır.
- Örnek veriler yalnızca denemelik. İşin bitince 2.7'deki silme komutunu çalıştır.

### 2.1 Markdown'ı wiki sayfasına derle
```bash
curl -sS -X POST https://bumpermedia.online/api/v1/ingest -H "X-BM-Auth-Key: $BUMPER_MEDIA_API_KEY" -H "Content-Type: application/json" -d '{"slug":"hub-deneme","content":"# Hub Deneme\n\nWiki Hub deneme sayfası.\n\n## Bilgiler\nKaynak: API\nDurum: Deneme\n\n## Liste\n- birinci\n- ikinci"}'
```

### 2.2 Tablo verisini derle: sayfa, veri kümesi ve otomatik komut
Bu çağrı `bumper_exec_hub_deneme_tablo` aracını ve `GET /api/v1/commands/hub_deneme_tablo` ucunu oluşturur.
```bash
curl -sS -X POST https://bumpermedia.online/api/v1/ingest -H "X-BM-Auth-Key: $BUMPER_MEDIA_API_KEY" -H "Content-Type: application/json" -d '{"title":"Hub Deneme Tablo","summary":"Deneme veri kümesi.","data":[{"team":254,"country":"USA"},{"team":6232,"country":"Türkiye"}]}'
```

### 2.2b Veriyi takımlara bağla
Takım numarasıyla. `team` sütunu kendiliğinden bağlanır:
```bash
curl -sS -X POST https://bumpermedia.online/api/v1/ingest -H "X-BM-Auth-Key: $BUMPER_MEDIA_API_KEY" -H "Content-Type: application/json" -d '{"title":"Hub Deneme Robotlar","data":[{"team":6232,"robot":"Deneme","agirlik_kg":52}]}'
```
Konumla, örneğin bölge suç oranı. Takımın şehri, yoksa eyaleti/ili eşleşir:
```bash
curl -sS -X POST https://bumpermedia.online/api/v1/ingest -H "X-BM-Auth-Key: $BUMPER_MEDIA_API_KEY" -H "Content-Type: application/json" -d '{"title":"Hub Deneme Bolge","source":"https://ornek.kaynak/veri","year":2024,"attach":{"by":"place","note":"100 bin kişi başına; bölgeyi anlatır, takımı değil"},"data":[{"country":"USA","state":"CA","city":"San Jose","crime_rate":2400},{"country":"Türkiye","state":"İstanbul","city":"","crime_rate":900}]}'
```
Takımın bağlı verilerini oku. Aynı veri takım sayfasında "Bağlı veriler" bölümünde de görünür:
```bash
curl -sS https://bumpermedia.online/api/world/team/6232/data
```

### 2.2c Puan / oran formülü (istediğin an)
Formül güvenlidir: kod çalıştırmaz, yalnızca sütunlardan hesaplar. Sonuç takım sayfasında "Bağlı veriler" altında puan, sıra ve yüzdelik dilim olarak görünür.
- Kullanılabilenler: sütun adları (boşluklu ad: `` `sütun adı` ``), sayılar, `+ - * / % ^`, `< <= > >= == !=`, `&& || !`, `koşul ? a : b`.
- Fonksiyonlar: `min max sum avg abs sqrt log ln log10 log2 exp round floor ceil clamp if pow ratio count len has num`.
  - `count(sütun)`: ";" ile ayrılmış listedeki farklı öğe sayısı.
  - `ratio(a,b)`: a/b oranı. Sıfıra bölme 0 verir.
  - Eksik değer 0 sayılır.
- `scale`:
  - `minmax`: 0–100 (varsayılan).
  - `percentile`: kayıtların yüzde kaçından yüksek.
  - `raw`: formülün kendi değeri, oran için.
- `higher_is: worse`: düşük değer daha iyi demek (örn. suç oranı).

Önce kaydetmeden dene (anahtarsız):
```bash
curl -sS "https://bumpermedia.online/api/v1/score/bolge-osb-ve-sanayi-kayitlari?formula=osb_sayisi*2%2Bcount(sanayi_adlari)&scale=minmax"
```
Kaydet. Veriyi yeniden göndermek gerekmez:
```bash
curl -sS -X POST https://bumpermedia.online/api/v1/score/bolge-osb-ve-sanayi-kayitlari -H "X-BM-Auth-Key: $BUMPER_MEDIA_API_KEY" -H "Content-Type: application/json" -d '{"label":"Sanayi puanı","formula":"osb_sayisi*2 + count(sanayi_adlari)","scale":"minmax","description":"OSB iki kat ağırlıklı"}'
```
Notlar:
- Birden çok puan: `{"score":[{...},{...}]}` (en fazla 5).
- Kaldırmak: `{"remove":true}`.
- MCP aracı: `bumper_set_score`. Ingest sırasında `"score":{...}` alanıyla da verilebilir.
- Puanlar komutta sıralanabilir: `GET /api/v1/commands/{ad}?sort=sanayi_puani`.

### 2.2d Veriyi Markdown dosyası olarak gönder ve indir
Bir `.md` dosyasındaki tablo, sayfa ve veri kümesi olur. Baştaki ayarlar isteğe bağlıdır:
```markdown
---
title: Bölge Fabrikaları
attach: team
yil: 2025
puan: fabrika * 10
puan_adi: Fabrika puanı
puan_olcek: raw
---

Açıklama metni.

| team | fabrika | adlar |
|---|---|---|
| 6014 | 3 | F1; F2; F3 |
```
Gönder:
```bash
curl -sS -X POST https://bumpermedia.online/api/v1/ingest -H "X-BM-Auth-Key: $BUMPER_MEDIA_API_KEY" -H "Content-Type: text/markdown" --data-binary @veri.md
```
- Her sayfa `.md` olarak inebilir: `GET /api/v1/wiki/fetch/{slug}?format=md`. Wiki sayfasındaki "Markdown (.md)" bağlantısı aynı dosyayı verir.
- İndirilen dosya düzenlenip aynı şekilde geri gönderilebilir.
- Puan sütunu her zaman formülden yeniden hesaplanır.
- Birden çok puan için dosyaya ```` ```puan ```` bloğu içinde JSON yaz.

### 2.3 Yeni komutu elle kaydet (route: takımın okul verisi)
```bash
curl -sS -X POST https://bumpermedia.online/api/v1/commands/register -H "X-BM-Auth-Key: $BUMPER_MEDIA_API_KEY" -H "Content-Type: application/json" -d '{"name":"takim_okulu","kind":"route","route":"team/{team}/school","title":"Team school","description":"School and indicators of an FRC team (USA graduation rate, Turkey LGS).","params":[{"name":"team","type":"integer","required":true,"description":"FRC team number"}]}'
```

### 2.4 API ile oku
```bash
curl -sS https://bumpermedia.online/api/v1/commands
```
```bash
curl -sS "https://bumpermedia.online/api/v1/commands/hub_deneme_tablo?country=turkiye"
```
```bash
curl -sS "https://bumpermedia.online/api/v1/commands/takim_okulu?team=33"
```
```bash
curl -sS https://bumpermedia.online/api/v1/wiki/fetch/hub-deneme-tablo
```

### 2.5 MCP ile oku (JSON-RPC)
```bash
curl -sS -X POST https://bumpermedia.online/mcp -H "Content-Type: application/json" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```
```bash
curl -sS -X POST https://bumpermedia.online/mcp -H "Content-Type: application/json" -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"bumper_exec_hub_deneme_tablo","arguments":{"country":"USA"}}}'
```
```bash
curl -sS -X POST https://bumpermedia.online/mcp -H "Content-Type: application/json" -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"bumper_read_wiki","arguments":{"slug":"hub-deneme-tablo"}}}'
```

Claude'a doğal dille de söylenebilir:
- "bumper_query_data ile komutları listele"
- "bumper_ingest_and_compile ile şu metni wiki'ye derle: …"

### 2.6 Repodaki kayıt defteri kopyasını ve CLAUDE.md'yi güncelle
```bash
node scripts/hub-sync.mjs
```

### 2.7 Deneme komutlarını sil
```bash
curl -sS -X POST https://bumpermedia.online/api/v1/commands/unregister -H "X-BM-Auth-Key: $BUMPER_MEDIA_API_KEY" -H "Content-Type: application/json" -d '{"name":"hub_deneme_tablo"}'
```
Deneme sayfaları `/kaynaklar/wiki/hub-deneme` ve `/kaynaklar/wiki/hub-deneme-tablo`'da kalır. Bunları yönetici panelinden ya da `POST /api/world-archive/kb/delete` ile sil.

## 3. Komut tanımı

```json
{
  "name": "kucuk_harf_ad",
  "kind": "dataset | wiki | route",
  "title": "...",
  "description": "...",
  "source": "veri ya da sayfa slug'ı (dataset, wiki)",
  "route": "team/{team}/school (route; izinli kökler: team, teams, kb, stats, active, countries, schools, status)",
  "page": "bağlı wiki sayfası: canlı veri bu sayfada görünür",
  "params": [{ "name": "team", "type": "integer", "required": true, "description": "...", "enum": [], "column": "Sütun Adı", "match": "contains | exact" }]
}
```

Sınırlar:
- En fazla 200 komut, komut başına 12 parametre.
- Veri kümesi başına 20.000 satır; bir sorgu en fazla 200 satır döndürür.
- `limit`, `offset` ve `q` her dataset komutunda hazır gelir; bu adlar parametre olarak tanımlanamaz.

## 4. Güvenlik
- **Okuma:** anahtarsız (MCP ile aynı), IP başına dakikada 120 istek.
- **Yazma:** yalnızca yönetici `bm_` anahtarıyla.
- **Komutlar:** bildirimsel; kod çalıştırmaz, dış adres çağırmaz. `route` yalnızca Bumper'ın kendi salt okunur dünya API'sine gider.
- **Wiki sayfaları:** yapay zekânın toplu düzenlemesine girmez; gönderdiğin metin olduğu gibi kalır.
