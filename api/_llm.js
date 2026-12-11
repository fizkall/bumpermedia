// Yapay zeka saglayici zinciri. Bir saglayicinin/modelin tokeni ya da hiz siniri biterse
// (429, 413, 5xx, gecersiz anahtar) sira ile bir sonrakine gecer; hepsi biterse son hatayi doner.
// Hepsi OpenAI uyumlu /chat/completions ucu kullanir. Anahtarlar Vercel ortam degiskenlerinde durur;
// anahtari olmayan saglayici atlanir. Ayni saglayici icin virgulle ayrilmis birden fazla anahtar verilebilir.
//
//   GROQ_API_KEY        (zorunlu degil ama varsayilan)  ornek: "gsk_a,gsk_b"
//   CEREBRAS_API_KEY    CEREBRAS_MODEL   (varsayilan gpt-oss-120b)
//   GEMINI_API_KEY      GEMINI_MODEL     (varsayilan gemini-2.5-flash)
//   OPENROUTER_API_KEY  OPENROUTER_MODEL (varsayilan openai/gpt-oss-120b)
//   MISTRAL_API_KEY     MISTRAL_MODEL    (varsayilan mistral-small-latest)
//   OPENAI_API_KEY      OPENAI_MODEL     (varsayilan gpt-4o-mini)
//   AI_PROVIDER_ORDER   istege bagli, ornek: "groq,cerebras,gemini,openrouter,mistral,openai"

// llama-3.1-8b-instant Groq'tan kaldirildi (model yok hatasi veriyordu)
const GROQ_MODELS = ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'openai/gpt-oss-20b'];

const PROVIDERS = {
  groq: { url: 'https://api.groq.com/openai/v1/chat/completions', key: 'GROQ_API_KEY', models: (asked) => [asked, ...GROQ_MODELS.filter((m) => m !== asked)].filter(Boolean) },
  cerebras: { url: 'https://api.cerebras.ai/v1/chat/completions', key: 'CEREBRAS_API_KEY', models: () => [process.env.CEREBRAS_MODEL || 'gpt-oss-120b'] },
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', key: 'GEMINI_API_KEY', models: () => [process.env.GEMINI_MODEL || 'gemini-2.5-flash'] },
  openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', key: 'OPENROUTER_API_KEY', models: () => [process.env.OPENROUTER_MODEL || 'openai/gpt-oss-120b'] },
  mistral: { url: 'https://api.mistral.ai/v1/chat/completions', key: 'MISTRAL_API_KEY', models: () => [process.env.MISTRAL_MODEL || 'mistral-small-latest'] },
  openai: { url: 'https://api.openai.com/v1/chat/completions', key: 'OPENAI_API_KEY', models: () => [process.env.OPENAI_MODEL || 'gpt-4o-mini'] },
};
const DEFAULT_ORDER = ['groq', 'cerebras', 'gemini', 'openrouter', 'mistral', 'openai'];

// Biten saglayici/model/anahtar bir sure atlanir (sunucu ornegi basina).
const cooldown = new Map();
const lastErr = new Map(); // saglayici -> son hata (ekranda neden beklediğini göstermek icin)
function why(step, status, j) {
  const m = String((j && j.error && (j.error.message || j.error)) || (j && j.message) || '').replace(/\s+/g, ' ').slice(0, 140);
  const e = step.name + ' ' + status + (m ? ': ' + m : '');
  lastErr.set(step.name, e);
  console.warn('[llm] ' + e + ' (' + step.model + ')');
}
function cooling(id, now) { const t = cooldown.get(id); if (t && t > now) return true; if (t) cooldown.delete(id); return false; }

function keysOf(envName) {
  return String(process.env[envName] || '').split(',').map((s) => s.trim()).filter(Boolean);
}

// Denenecek (saglayici, model, anahtar) listesi.
function plan(askedModel, env) {
  const order = String((env || process.env).AI_PROVIDER_ORDER || '').split(',').map((s) => s.trim().toLowerCase()).filter((p) => PROVIDERS[p]);
  const list = [];
  for (const name of order.length ? order : DEFAULT_ORDER) {
    const p = PROVIDERS[name];
    const keys = keysOf(p.key);
    if (!keys.length) continue;
    for (const model of p.models(askedModel)) {
      keys.forEach((key, ki) => list.push({ name, url: p.url, model, key, id: name + '|' + model + '|' + ki }));
    }
  }
  return list;
}

function bodyFor(step, body) {
  const b = Object.assign({}, body, { model: step.model });
  // reasoning_effort yalnizca gpt-oss modellerinde var; digerleri reddedebilir.
  if (!/gpt-oss/.test(step.model)) delete b.reasoning_effort;
  if (b.reasoning_effort && b.max_tokens < 1200) b.max_tokens = 1200;
  return b;
}

// Bu hata baska saglayiciya gecmeyi gerektiriyor mu? (kota, hiz siniri, sunucu hatasi, anahtar sorunu, model yok)
function shouldFallback(status) {
  return status === 429 || status === 413 || status === 401 || status === 403 || status === 404 || status === 408 || status >= 500;
}

function coolFor(status, j, headers) {
  const msg = String((j && j.error && (j.error.message || j.error)) || '');
  if (status === 401 || status === 403) return 30 * 60e3;
  if (status === 404) return 60 * 60e3;
  if (/per day|daily|quota|TPD|RPD|credit|billing|insufficient/i.test(msg)) return 20 * 60e3;
  const ra = Number(headers && headers.get && headers.get('retry-after')) || 0;
  if (status === 429) return Math.min(Math.max(ra, 20), 300) * 1000;
  return 30e3;
}

async function chat(body, opts) {
  opts = opts || {};
  const doFetch = opts.fetch || fetch;
  const deadline = Date.now() + (opts.budgetMs || 50000);
  const steps = plan(body.model);
  if (!steps.length) return { status: 500, json: { error: 'Yapay zeka şu an yapılandırılmamış' } };
  let last = null, tried = 0;
  for (const step of steps) {
    const now = Date.now();
    if (now > deadline - 1500) break;
    if (cooling(step.id, now)) continue;
    tried++;
    let r, j;
    try {
      r = await doFetch(step.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + step.key },
        body: JSON.stringify(bodyFor(step, body)),
        signal: AbortSignal.timeout(Math.max(2000, Math.min(25000, deadline - now))),
      });
      j = await r.json().catch(() => ({}));
    } catch (e) {
      cooldown.set(step.id, Date.now() + 30e3);
      why(step, 'ağ', { error: String(e && e.message || e) });
      last = { status: 502, json: { error: { message: step.name + ': ulaşılamadı' } } };
      continue;
    }
    const content = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    const calls = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.tool_calls;
    if (r.ok && (content || (Array.isArray(calls) && calls.length))) return { status: 200, json: Object.assign(j, { provider: step.name, model: j.model || step.model }) };
    if (r.ok && !content) { last = { status: 502, json: { error: { message: step.name + ': boş cevap' } } }; continue; }
    // 'model yok' (404) hatasi, daha anlamli bir hatanin (kota vb.) ustune yazilmasin
    if (!(r.status === 404 && last)) last = { status: r.status, json: j };
    why(step, r.status, j);
    if (!shouldFallback(r.status)) return { status: r.status, json: j }; // 400 gibi istek hatasi: baska saglayicida da olur
    cooldown.set(step.id, Date.now() + coolFor(r.status, j, r.headers));
  }
  if (last) return last;
  const now2 = Date.now();
  const waits = [...new Set(steps.map((s) => s.name))].map((n) => {
    const left = Math.max(0, ...steps.filter((s) => s.name === n).map((s) => (cooldown.get(s.id) || 0) - now2));
    return n + ' ' + Math.ceil(left / 1000) + 'sn' + (lastErr.get(n) ? ' (' + lastErr.get(n).replace(n + ' ', '') + ')' : '');
  }).join(' · ');
  return { status: 429, json: { error: { message: (tried ? 'Yapay zeka kotası doldu, biraz sonra tekrar denenecek' : 'Tüm yapay zeka sağlayıcıları şu an beklemede, biraz sonra tekrar denenecek') + (waits ? ' — ' + waits : '') } } };
}

module.exports = { chat, plan, PROVIDERS, _cooldown: cooldown, _lastErr: lastErr };
