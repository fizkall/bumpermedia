# Bumper Media – Claude için proje notları

FRC (FIRST Robotics Competition) sitesi: **bumpermedia.online**. Kullanıcıyla Türkçe ve kısa yazış.

## Yayın ve sınırlar
- Statik site GitHub Pages'te: `.github/workflows/pages.yml` + `scripts/pages-build.mjs` (HTML'e /api isteklerini `https://api.bumpermedia.online`'a yönlendiren betik ekler). DNS Hostinger'da.
- Sunucu tarafı Render'da: servis `bumpermedia-api` (Frankfurt, free), `node server.js`; vercel.json kurallarını ve `api/*.js` fonksiyonlarını çalıştırır. Adres `api.bumpermedia.online` (CNAME → bumpermedia-api.onrender.com).
- `main`'e her push hem Pages'e hem Render'a yayınlanır. Vercel projesi `bumper_4-1` kapalı (fair use, DEPLOYMENT_DISABLED).
- Eski Vercel düzeni: `api/` altında 12 fonksiyon; yeni dosya açmak yerine yeni uçları mevcut
  yönlendiricilere ekle (`api/v1.js`, `api/world.js`, `api/world-archive.js`, `api/mcp.js`).
  `_` ile başlayan dosyalar modüldür, fonksiyon sayılmaz. Fonksiyon süresi en fazla 60 sn.
- Depolama: Cloudflare R2, `api/_store.js` (`getJson`, `putJson`). Çalışma anında dosya sistemine yazılamaz.
- Runtime logları yalnızca 1 saat tutulur.

## Testler
```bash
node --test tests/world.test.mjs tests/archive*.test.* tests/llm.test.mjs tests/mcp*.test.* tests/school.test.mjs tests/hub.test.mjs
```
- MCP araç açıklamaları İngilizce ve Türkçe karakter içermemeli (`tests/mcp.test.mjs`); sabit araç sayısı 31.

## Güvenlik
- Anahtar, token ya da parola isteme, tekrar etme, commit'leme. Gizli değerler Vercel ortam değişkenlerine girer.
- Yazma uçları yalnızca yönetici hesabının `bm_` anahtarıyla çalışır (`SUPER_ADMIN`).

## Wiki Hub (çift yönlü wiki + kendini genişleten komutlar)
Kod: `api/_hub.js` · Testler: `tests/hub.test.mjs` · Kurulum: `SETUP.md`

**Okuma (anahtarsız)**
- `GET /api/v1/wiki/fetch/{slug}`: sayfa (Markdown dahil) ve bağlı komutların canlı sonucu.
- `GET /api/v1/commands`: kayıtlı komutlar; `GET /api/v1/commands/{ad}?param=..&q=..&limit=..`: komutu çalıştırır.
- MCP (`https://bumpermedia.online/mcp`): `bumper_read_wiki`, `bumper_query_data` ve her komut için `bumper_exec_{ad}`.

**Yazma (yönetici `bm_` anahtarı, başlık `X-BM-Auth-Key`)**
- `POST /api/v1/ingest {title?, slug?, summary?, content | data, tags?, source?, command?, commands?}`
  - Ham veri `/kaynaklar/wiki/{slug}` sayfasına derlenir.
  - Markdown kuralları: `#` başlık, `##` bölüm, listeler ve tablolar madde satırına dönüşür.
  - JSON kuralları: düz alanlar bilgi kutusuna, iç içe yapılar bölümlere gider.
  - Nesne dizisi (tablo veri) ayrıca veri kümesi olarak saklanır ve **otomatik komut** olur: `bumper_exec_{slug}`.
  - Aynı slug yeniden gönderilirse sayfa değişir.
  - **Takıma bağlama** (`attach`): tablo satırları takımlara bağlanır; takım sayfasında "Bağlı veriler", `GET /api/world/team/{n}/data`,
    `get_world_team_detail include=data` ve `get_team_full_profile.linked_data` içinde görünür.
    - `team`: takım numarası sütunu (`team`, `team_number`, `takim`... adlı sütun kendiliğinden bağlanır).
    - `{by:"place", city?, state?, country?, note?, fields?, label?}`: takımın konumuyla eşleşir (şehir, yoksa eyalet/il; `CA` = California, Turkey = Türkiye).
      Suç oranı gibi bölge verileri böyle bağlanır; sayfada "bölgeyi anlatır, takımı değil" notu çıkar.
    - `attach:false` bağlantıyı kaldırır; `attach_note`, `year` gösterilir.
- Puan/oran: `POST /api/v1/score/{slug} {label, formula, scale: minmax|percentile|raw, higher_is}`, ya da ingest içinde `score`.
  - İstenen an çalışır; `{remove:true}` kaldırır.
  - Önizleme anahtarsız: `GET /api/v1/score/{slug}?formula=`.
  - MCP aracı: `bumper_set_score`.
  - Formül `api/_formula.js` ile çözülür. eval yoktur; fonksiyon listesi oradadır.
  - Sonuç takım sayfasında puan, sıra ve yüzdelik olarak görünür.
- Markdown dosyası: `Content-Type: text/markdown` ile gönderilir.
  - Ön ayar `---` bloğunda: title, attach, yil, puan, puan_adi, puan_olcek.
  - Tablo veri kümesi olur.
  - İndirme: `GET /api/v1/wiki/fetch/{slug}?format=md`.
- `POST /api/v1/commands/register {name, kind, ...}`, `POST /api/v1/commands/unregister {name}`.
  - `kind: dataset`: veri kümesinde süzme (`source` = slug).
  - `kind: wiki`: sayfayı döndürür.
  - `kind: route`: Bumper dünya API'sinin salt okunur yolu, örn. `team/{team}/school`.
  - Komutlar bildirimseldir: kod çalıştırmaz, dış adres çağırmaz.
- MCP yönetici araçları: `bumper_ingest_and_compile`, `bumper_register_command`.

**Kurallar**
- Yeni komut eklemek için kod yazma; `register` ucunu ya da MCP aracını kullan. Kayıt anında API'de ve MCP'de görünür.
- Canlı kayıt defteri R2'de (`hub/registry.json`). `mcp-tools-registry.json` ve aşağıdaki blok onun kopyasıdır.
  `node scripts/hub-sync.mjs` ya da günlük GitHub Action ile güncellenir; elle düzenleme.
- Bir komutu kullanmadan önce `bumper_query_data` (argümansız) ile güncel listeyi al; aşağıdaki liste bir gün geride olabilir.

<!-- HUB:START (scripts/hub-sync.mjs tarafindan uretilir; elle duzenleme) -->

### Kayıtlı Wiki Hub komutları (1)

- `bumper_exec_bolge_osb_ve_sanayi_kayitlari` · `GET /api/v1/commands/bolge_osb_ve_sanayi_kayitlari` · parametreler: team:integer, country:string, state:string, city:string, osb_sayisi:integer, sanayi_sayisi:integer, osb_adlari:string, sanayi_adlari:string — dataset ← bolge-osb-ve-sanayi-kayitlari
  Query the 'Bölge OSB ve Sanayi Kayıtları' dataset from Bumper Media Wiki (553 rows; columns: team, country, state, city, osb_sayisi, sanayi_sayisi, osb_adlari, sanayi_adlari, sorgu, kaynak). Filters match case-insensitively; q searches all columns.

<!-- HUB:END -->
