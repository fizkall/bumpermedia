// Bumper Media - dosya yukleme (Vercel Blob).
// Dosya tarayicidan dogrudan Vercel Blob'a gider; bu fonksiyon sadece yukleme izni (token) verir.
//   - Sadece giris yapmis kullanici (Firebase ID token, clientPayload icinde gelir).
//   - Dosya yolu: <klasor>/<kendi-uid>/<dosya>  (baskasinin klasorune yazamaz).
//   - Sadece resim / video; SVG ve HTML yok. Resim 15 MB, video 50 MB.
// Vercel ortam degiskeni: BLOB_READ_WRITE_TOKEN (Blob deposu projeye baglaninca otomatik eklenir).

const { handleUpload } = require('@vercel/blob/client');
const { verifyIdToken, isVerified } = require('./_auth');

const ALLOWED_ORIGINS = [
  /^https:\/\/(www\.)?bumpermedia\.online$/,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
];
const IMAGE_FOLDERS = new Set(['profile-photos', 'profile-banners', 'team-logos', 'team-banners',
  'team-equipment', 'team-workshop', 'bug-reports', 'chat-images', 'post-images']);
const VIDEO_FOLDERS = new Set(['chat-videos', 'post-videos']);
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/avif'];
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
const MB = 1024 * 1024;
const UNVERIFIED_OK = new Set(['profile-photos', 'profile-banners']);
const CALLBACK = 'https://bumpermedia.online/api/upload';

// Kullanici basina dakikada en fazla 20 yukleme izni (sunucu ornegi basina).
const hits = new Map();
function rateLimited(key) {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < 60000);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 20;
}

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > 100000) throw new Error('too_large'); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

module.exports = async function handler(req, res) {
  const origin = req.headers.origin || '';
  if (origin && ALLOWED_ORIGINS.some((re) => re.test(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  }
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'POST') return send(res, 405, { error: 'Yalnızca POST' });

  let body;
  try { body = await readBody(req); } catch (e) { return send(res, 400, { error: 'Geçersiz istek' }); }

  // Tarayicidan gelen izin istekleri bizim sitemizden gelmeli (yukleme-bitti bildirimini Vercel kendisi imzali yollar).
  if (body && body.type === 'blob.generate-client-token' && origin && !ALLOWED_ORIGINS.some((re) => re.test(origin))) {
    return send(res, 403, { error: 'İzin verilmeyen kaynak' });
  }

  try {
    const json = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        let user;
        try { user = await verifyIdToken(String(clientPayload || '')); } catch (e) { throw new Error('Yüklemek için giriş yap'); }
        if (rateLimited(user.sub)) throw new Error('Çok fazla yükleme, biraz bekle');
        const parts = String(pathname || '').split('/');
        // Paylasim/sohbet/takim icerigi yalnizca dogrulanmis hesaplar (firestore.rules verifiedUser ile ayni);
        // dogrulanmamis hesap sadece kendi profil fotografini ve kapagini yukleyebilir.
        if (!isVerified(user) && !UNVERIFIED_OK.has(parts[0])) throw new Error('Yüklemek için e-postanı doğrula');
        if (parts.length !== 3 || parts[1] !== user.sub || !/^[A-Za-z0-9._-]{1,120}$/.test(parts[2])) {
          throw new Error('Geçersiz dosya yolu');
        }
        const folder = parts[0];
        if (IMAGE_FOLDERS.has(folder)) {
          return { allowedContentTypes: IMAGE_TYPES, maximumSizeInBytes: 15 * MB, addRandomSuffix: true,
            cacheControlMaxAge: 31536000, tokenPayload: JSON.stringify({ uid: user.sub }), callbackUrl: CALLBACK };
        }
        if (VIDEO_FOLDERS.has(folder)) {
          return { allowedContentTypes: VIDEO_TYPES, maximumSizeInBytes: 50 * MB, addRandomSuffix: true,
            cacheControlMaxAge: 31536000, tokenPayload: JSON.stringify({ uid: user.sub }), callbackUrl: CALLBACK };
        }
        throw new Error('Geçersiz klasör');
      },
      onUploadCompleted: async () => {},
    });
    return send(res, 200, json);
  } catch (e) {
    return send(res, 400, { error: String((e && e.message) || 'Yükleme izni verilemedi') });
  }
};
