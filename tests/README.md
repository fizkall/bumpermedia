# Firestore kural testleri

Kurallarda değişiklik yaptıktan sonra yayınlamadan önce çalıştır (Java gerekir):

```
cd tests
npm install
npm test
```

Firestore emülatöründe 141 senaryo dener: uygulamanın gerçek kullanımı izin almalı, saldırılar engellenmeli.

Çoklu takım uçtan uca testi (siteyi emülatöre bağlar, Playwright gerekir):

```
npm run e2e
```
