// Bumper Media - 5651 sayili Kanun kapsaminda trafik (IP) kaydi.
//
// Kullanici gonderi / yanit paylastiginda site bu adrese haber verir. Fonksiyon:
//   1. Firebase oturum jetonunu (ID token) Google'in acik anahtarlariyla dogrular,
//      yani kaydin gercekten o kullaniciya ait oldugundan emin olur.
//   2. IP adresini istemciden degil, Vercel'in sunucu basliklarindan alir (degistirilemez).
//   3. Kaydi servis hesabiyla Firestore'daki "ip_logs" koleksiyonuna yazar.
//      Bu koleksiyona siteden kimse erisemez; sadece Firebase konsolundan / super admin okur.
//
// Vercel ortam degiskeni:
//   FIREBASE_SERVICE_ACCOUNT = Firebase servis hesabi JSON dosyasinin tamami
//
// Kayitlar 2 yil saklanir (expireAt alani; Firestore TTL politikasi ile otomatik silinir).
// Yalnizca yetkili adli/idari mercilerin resmi talebi uzerine paylasilir.

const crypto = require('crypto');

const PROJECT_ID = 'bumpermediaapi';
const KEEP_MS = 2 * 365 * 24 * 60 * 60 * 1000;
const KINDS = new Set(['thread', 'reply']);
const ALLOWED_ORIGINS = [
  /^https:\/\/(www\.)?bumpermedia\.online$/,
  /^https:\/\/bumper4-1(-[a-z0-9-]+)?\.vercel\.app$/,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
];

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

function b64urlDecode(s) {
  return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}
function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

// --- Firebase ID token dogrulama (ek paket gerekmez) ---
let certCache = { at: 0, certs: null };
async function googleCerts() {
  if (certCache.certs && Date.now() - certCache.at < 3600e3) return certCache.certs;
  const r = await fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
  if (!r.ok) throw new Error('certs');
  certCache = { at: Date.now(), certs: await r.json() };
  return certCache.certs;
}

async function verifyIdToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('format');
  const header = JSON.parse(b64urlDecode(parts[0]).toString('utf8'));
  const payload = JSON.parse(b64urlDecode(parts[1]).toString('utf8'));
  if (header.alg !== 'RS256') throw new Error('alg');
  const certs = await googleCerts();
  const pem = certs[header.kid];
  if (!pem) throw new Error('kid');
  const ok = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]),
    crypto.createPublicKey(pem), b64urlDecode(parts[2]));
  if (!ok) throw new Error('signature');
  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== PROJECT_ID) throw new Error('aud');
  if (payload.iss !== 'https://securetoken.google.com/' + PROJECT_ID) throw new Error('iss');
  if (!(payload.exp > now - 60) || !(payload.iat < now + 300)) throw new Error('exp');
  if (!payload.sub) throw new Error('sub');
  return payload;
}

// --- Servis hesabi ile Google erisim jetonu ---
let accessCache = { at: 0, token: null };
async function serviceToken() {
  if (accessCache.token && Date.now() - accessCache.at < 50 * 60e3) return accessCache.token;
  const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || 'null');
  if (!sa || !sa.client_email || !sa.private_key) throw new Error('no_service_account');
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now, exp: now + 3600,
  }));
  const sig = b64url(crypto.sign('RSA-SHA256', Buffer.from(head + '.' + claims), sa.private_key));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + head + '.' + claims + '.' + sig,
  });
  const j = await r.json();
  if (!r.ok || !j.access_token) throw new Error('oauth');
  accessCache = { at: Date.now(), token: j.access_token };
  return j.access_token;
}

function clientIp(req) {
  const h = req.headers;
  const xff = String(h['x-vercel-forwarded-for'] || h['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || String(h['x-real-ip'] || (req.socket && req.socket.remoteAddress) || '');
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = [];
  for await (const c of req) { chunks.push(c); if (chunks.length > 50) break; }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

module.exports = async function handler(req, res) {
  const origin = req.headers.origin || '';
  if (origin && ALLOWED_ORIGINS.some((re) => re.test(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  }
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'POST') return send(res, 405, { error: 'Yalnızca POST' });

  let user;
  try {
    user = await verifyIdToken(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  } catch (e) {
    return send(res, 401, { error: 'Oturum doğrulanamadı' });
  }

  let data;
  try { data = await readBody(req); } catch (e) { return send(res, 400, { error: 'Geçersiz istek' }); }
  const kind = String(data.kind || '');
  const docId = String(data.docId || '');
  if (!KINDS.has(kind) || !/^[A-Za-z0-9_-]{1,128}$/.test(docId)) return send(res, 400, { error: 'Geçersiz kayıt' });

  const now = Date.now();
  const doc = {
    fields: {
      uid: { stringValue: user.sub },
      email: { stringValue: String(user.email || '') },
      kind: { stringValue: kind },
      docPath: { stringValue: (kind === 'thread' ? 'forum_threads/' : 'forum_replies/') + docId },
      ip: { stringValue: clientIp(req) },
      userAgent: { stringValue: String(req.headers['user-agent'] || '').slice(0, 400) },
      country: { stringValue: String(req.headers['x-vercel-ip-country'] || '') },
      at: { timestampValue: new Date(now).toISOString() },
      expireAt: { timestampValue: new Date(now + KEEP_MS).toISOString() },
    },
  };

  try {
    const token = await serviceToken();
    const r = await fetch(
      'https://firestore.googleapis.com/v1/projects/' + PROJECT_ID + '/databases/(default)/documents/ip_logs',
      { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(doc) });
    if (!r.ok) return send(res, 502, { error: 'Kayıt yazılamadı' });
    return send(res, 200, { ok: true });
  } catch (e) {
    return send(res, e.message === 'no_service_account' ? 503 : 502, { error: 'Kayıt servisi hazır değil' });
  }
};
