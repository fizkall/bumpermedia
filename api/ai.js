// Bumper Media - yapay zeka ve web arama araci.
// Groq ve Tavily anahtarlari tarayiciya hic gitmez; Vercel ortam degiskenlerinde durur:
//   GROQ_API_KEY, TAVILY_API_KEY
// Yalnizca giris yapmis kullanicilar: Authorization: Bearer <Firebase ID token>.
// Istek govdesi:
//   { kind: "chat",   body: { model, messages, max_tokens, temperature, reasoning_effort, ... } }
//   { kind: "search", query: "..." }

const { verifyIdToken, bearer } = require('./_auth');

const ALLOWED_ORIGINS = [
  /^https:\/\/(www\.)?bumpermedia\.online$/,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
];

const MODELS = new Set([
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
]);
const DEFAULT_MODEL = 'openai/gpt-oss-120b';
const MAX_INPUT_CHARS = 60000;
const MAX_TOKENS = 4000;

// Sunucu ornegi basina istek sinirlama (dakikada 40 istek / IP, 30 istek / kullanici).
// IP (giris oncesi) ve kullanici sayaclari AYRI tutulur: girissiz istekler kullanici kotasini silemez.
// Tablo dolunca hepsi silinmez, yalnizca suresi gecmis kayitlar atilir.
const ipHits = new Map(), userHits = new Map();
function prune(map, now, cap) {
  if (map.size <= cap) return;
  for (const [k, v] of map) if (!v.length || now - v[v.length - 1] >= 60000) map.delete(k);
  if (map.size > cap) { let n = map.size - cap; for (const k of map.keys()) { if (n-- <= 0) break; map.delete(k); } }
}
function rateLimited(map, key, max, cap) {
  const now = Date.now();
  const list = (map.get(key) || []).filter((t) => now - t < 60000);
  list.push(now);
  map.delete(key); map.set(key, list);
  prune(map, now, cap);
  return list.length > max;
}
const ROLES = new Set(['system', 'user', 'assistant']);

function originOk(req) {
  const o = req.headers.origin || '';
  if (o) return ALLOWED_ORIGINS.some((re) => re.test(o));
  const ref = req.headers.referer || '';
  try {
    return ALLOWED_ORIGINS.some((re) => re.test(new URL(ref).origin));
  } catch (e) {
    return false;
  }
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
  for await (const c of req) {
    size += c.length;
    if (size > 400000) throw new Error('too_large');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

module.exports = async function handler(req, res) {
  const origin = req.headers.origin || '';
  if (origin && ALLOWED_ORIGINS.some((re) => re.test(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'POST') return send(res, 405, { error: 'Yalnızca POST' });
  if (!originOk(req)) return send(res, 403, { error: 'İzin verilmeyen kaynak' });

  const ip = String(req.headers['x-vercel-forwarded-for'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
  if (rateLimited(ipHits, ip, 40, 5000)) return send(res, 429, { error: 'Çok fazla istek, biraz bekle' });

  let user;
  try { user = await verifyIdToken(bearer(req)); } catch (e) {
    return send(res, 401, { error: 'Yapay zekayı kullanmak için giriş yap' });
  }
  if (rateLimited(userHits, user.sub, 30, 20000)) return send(res, 429, { error: 'Çok fazla istek, biraz bekle' });

  let data;
  try { data = await readBody(req); } catch (e) { return send(res, 400, { error: 'Geçersiz istek' }); }

  try {
    if (data.kind === 'chat') {
      const key = process.env.GROQ_API_KEY;
      if (!key) return send(res, 500, { error: 'Yapay zeka şu an yapılandırılmamış' });
      const b = data.body || {};
      if (!Array.isArray(b.messages) || !b.messages.length) return send(res, 400, { error: 'Mesaj yok' });
      const size = JSON.stringify(b.messages).length;
      if (size > MAX_INPUT_CHARS) return send(res, 413, { error: 'Mesaj çok uzun' });
      const body = {
        model: MODELS.has(b.model) ? b.model : DEFAULT_MODEL,
        messages: b.messages.map((m) => ({ role: ROLES.has(m && m.role) ? m.role : 'user', content: typeof (m && m.content) === 'string' ? m.content : String((m && m.content) || '') })),
        max_tokens: Math.min(Number(b.max_tokens) || 1500, MAX_TOKENS),
      };
      if (typeof b.temperature === 'number') body.temperature = Math.max(0, Math.min(2, b.temperature));
      if (['low', 'medium', 'high'].includes(b.reasoning_effort)) body.reasoning_effort = b.reasoning_effort;
      if (b.response_format && b.response_format.type === 'json_object') body.response_format = { type: 'json_object' };
      const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify(body),
      });
      const j = await r.json().catch(() => ({}));
      return send(res, r.status, j);
    }

    if (data.kind === 'search') {
      const key = process.env.TAVILY_API_KEY;
      if (!key) return send(res, 500, { error: 'Web araması şu an yapılandırılmamış' });
      const query = String(data.query || '').slice(0, 400);
      if (!query.trim()) return send(res, 400, { error: 'Arama metni yok' });
      const r = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key: key, query, max_results: 5, search_depth: 'basic' }),
      });
      const j = await r.json().catch(() => ({}));
      return send(res, r.status, j);
    }

    return send(res, 400, { error: 'Bilinmeyen istek türü' });
  } catch (e) {
    return send(res, 502, { error: 'Yapay zeka servisine ulaşılamadı' });
  }
};
