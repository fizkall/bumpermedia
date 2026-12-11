// Bumper Media - yapay zeka ve web arama araci.
// Anahtarlar tarayiciya hic gitmez; Vercel ortam degiskenlerinde durur:
//   GROQ_API_KEY, TAVILY_API_KEY (+ istege bagli yedek saglayicilar: bkz. _llm.js)
// Yalnizca giris yapmis kullanicilar: Authorization: Bearer <Firebase ID token>.
// Istek govdesi:
//   { kind: "chat",   body: { model, messages, max_tokens, temperature, reasoning_effort, ... }, tools: true? }
//     tools:true ise yapay zeka MCP veri araclarini (_mcp_tools.js) kendisi cagirir; cevapta tools_used listesi doner.
//   { kind: "search", query: "..." }

const { verifyIdToken, bearer } = require('./_auth');
const LLM = require('./_llm');
const MCP = require('./_mcp_tools');

// Sitenin yapay zekasi MCP araclarini (TBA + Statbotics + Bumper OSINT) kendisi cagirabilir.
const AI_TOOLS = MCP.TOOLS.map((t) => ({ type: 'function', function: { name: t.name, description: String(t.description).slice(0, 1000), parameters: t.inputSchema } }));
const TOOL_SYS = 'Bumper Media veri araçların var (The Blue Alliance, Statbotics EPA, Bumper Media OSINT). Bir FRC takımı, etkinliği, maçı, ödülü, sıralaması ya da sezonu hakkında soru gelirse cevaplamadan önce uygun aracı çağır; sayıları, sıralamaları ve sonuçları uydurma, araç sonucuna dayan. Genel sorularda araç çağırma. Cevapta verinin hangi kaynaktan geldiğini kısaca belirt.';
const MAX_ROUNDS = 4, MAX_CALLS = 4, MAX_RESULT = 12000;
function checkArgs(tool, a) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) a = {};
  const s = tool.inputSchema || {}, out = {};
  for (const k of Object.keys(a)) if (s.properties && s.properties[k] && a[k] !== null && a[k] !== '') out[k] = a[k];
  for (const r of s.required || []) if (out[r] === undefined) throw new MCP.ToolError('Eksik parametre: ' + r);
  return out;
}
async function runTool(tc) {
  const name = tc && tc.function && tc.function.name;
  const tool = MCP.TOOLS.find((t) => t.name === name);
  let args = {};
  try { args = JSON.parse((tc.function && tc.function.arguments) || '{}'); } catch (e) {}
  if (!tool) return { name: String(name || '?'), args, ok: false, text: 'Bilinmeyen araç' };
  try {
    const v = await Promise.race([tool.run(checkArgs(tool, args)), new Promise((_, rej) => setTimeout(() => rej(new MCP.ToolError('Araç zaman aşımına uğradı')), 20000))]);
    let text = JSON.stringify(v);
    if (text.length > MAX_RESULT) text = text.slice(0, MAX_RESULT) + '…(kısaltıldı)';
    return { name, args, ok: true, text };
  } catch (e) {
    return { name, args, ok: false, text: 'Hata: ' + (e instanceof MCP.ToolError ? e.message : 'araç çalışamadı') };
  }
}
async function chatWithTools(body) {
  const started = Date.now(), budget = 55000, used = [];
  const msgs = body.messages.slice();
  const si = msgs.findIndex((m) => m.role === 'system');
  if (si >= 0) msgs[si] = { role: 'system', content: msgs[si].content + '\n\n' + TOOL_SYS }; else msgs.unshift({ role: 'system', content: TOOL_SYS });
  for (let round = 0; ; round++) {
    const left = budget - (Date.now() - started);
    const last = round >= MAX_ROUNDS || left < 12000;
    const b = Object.assign({}, body, { messages: msgs });
    if (!last) { b.tools = AI_TOOLS; b.tool_choice = 'auto'; }
    const out = await LLM.chat(b, { budgetMs: Math.max(8000, left) });
    if (out.status !== 200) return used.length ? out : LLM.chat(body);
    const m = out.json.choices[0].message || {};
    const calls = Array.isArray(m.tool_calls) ? m.tool_calls : [];
    if (!calls.length || last) { out.json.tools_used = used; return out; }
    msgs.push({ role: 'assistant', content: m.content || '', tool_calls: calls });
    const res = await Promise.all(calls.map((tc, i) => (i < MAX_CALLS ? runTool(tc) : Promise.resolve({ name: tc.function && tc.function.name, ok: false, text: 'Atlandı: tek turda en fazla ' + MAX_CALLS + ' araç' }))));
    calls.forEach((tc, i) => { msgs.push({ role: 'tool', tool_call_id: tc.id, content: res[i].text }); used.push({ name: res[i].name, args: res[i].args || {}, ok: res[i].ok }); });
  }
}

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
      // Groq'un tokeni/hiz siniri biterse diger Groq modellerine ve anahtari girilmis diger saglayicilara gecer.
      const out = data.tools === true ? await chatWithTools(body) : await LLM.chat(body);
      if (out.json && out.json.provider) res.setHeader('X-AI-Provider', out.json.provider + ' ' + (out.json.model || ''));
      return send(res, out.status, out.json);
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
module.exports._chatWithTools = chatWithTools;
