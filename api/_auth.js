// Ortak Firebase ID token dogrulama (api/log.js ve api/ai.js kullanir).
// "_" ile basladigi icin Vercel bunu ayri bir adres olarak yayinlamaz.
const crypto = require('crypto');

const PROJECT_ID = 'bumpermediaapi';

function b64urlDecode(s) {
  return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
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

function bearer(req) {
  return String((req.headers && req.headers.authorization) || '').replace(/^Bearer\s+/i, '');
}

// firestore.rules icindeki verifiedUser() ile ayni kural: e-postasi dogrulanmis ya da Google/GitHub ile giris.
function isVerified(payload) {
  const prov = payload && payload.firebase && payload.firebase.sign_in_provider;
  return !!payload && (payload.email_verified === true || prov === 'google.com' || prov === 'github.com');
}

module.exports = { verifyIdToken, bearer, isVerified, PROJECT_ID };
