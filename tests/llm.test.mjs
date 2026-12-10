// Yapay zeka saglayici zinciri testleri (ag yok, sahte fetch). Calistir: node tests/llm.test.mjs
import { createRequire } from "module";
const require = createRequire(import.meta.url);
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("KALDI:", m); } };
const res = (status, j, h = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => j, headers: { get: (k) => h[k.toLowerCase()] || null } });
const good = (txt) => res(200, { choices: [{ message: { content: txt } }] });
const fresh = () => { delete require.cache[require.resolve("../api/_llm.js")]; return require("../api/_llm.js"); };
const body = { model: "openai/gpt-oss-120b", messages: [{ role: "user", content: "x" }], max_tokens: 400, reasoning_effort: "low" };
const ENV = ["GROQ_API_KEY", "CEREBRAS_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY", "MISTRAL_API_KEY", "OPENAI_API_KEY", "AI_PROVIDER_ORDER"];
const env = (o) => { ENV.forEach((k) => delete process.env[k]); Object.assign(process.env, o); };

// 1) Groq gunluk token bitince ayni anahtarla sonraki Groq modeline gecer
{ env({ GROQ_API_KEY: "g1" }); const L = fresh(); const calls = [];
  const out = await L.chat(body, { fetch: async (u, o) => { const b = JSON.parse(o.body); calls.push(b); return b.model === "openai/gpt-oss-120b" ? res(429, { error: { message: "Rate limit reached ... tokens per day (TPD)" } }) : good("merhaba"); } });
  ok(out.status === 200 && out.json.provider === "groq", "groq yedek modele gecmedi");
  ok(calls[1].model === "llama-3.3-70b-versatile" && !("reasoning_effort" in calls[1]), "llama'ya reasoning_effort gitti / yanlis model");
  // biten model sogumada: ikinci istekte hic denenmez
  calls.length = 0; await L.chat(body, { fetch: async (u, o) => { calls.push(JSON.parse(o.body)); return good("ok"); } });
  ok(calls.length === 1 && calls[0].model === "llama-3.3-70b-versatile", "biten model tekrar denendi"); }

// 2) Groq tamamen bitince diger saglayiciya (gemini) gecer; ikinci Groq anahtari once denenir
{ env({ GROQ_API_KEY: "g1, g2", GEMINI_API_KEY: "gm" }); const L = fresh(); const seen = [];
  const out = await L.chat(body, { fetch: async (u, o) => { seen.push(u.includes("groq") ? "groq:" + o.headers.Authorization.slice(7) : "gemini"); return u.includes("groq") ? res(429, { error: { message: "quota" } }) : good("selam"); } });
  ok(out.status === 200 && out.json.provider === "gemini", "gemini'ye gecmedi");
  ok(seen[0] === "groq:g1" && seen[1] === "groq:g2" && seen[seen.length - 1] === "gemini", "sira yanlis: " + seen.join(",")); }

// 3) 400 (istek hatasi) baska saglayicida da olur: zincir durur
{ env({ GROQ_API_KEY: "g1", GEMINI_API_KEY: "gm" }); const L = fresh(); let n = 0;
  const out = await L.chat(body, { fetch: async () => { n++; return res(400, { error: { message: "bad" } }); } });
  ok(out.status === 400 && n === 1, "400'de zincir durmadi"); }

// 4) Hepsi biterse 429 + anlamli mesaj; anahtar yoksa 500
{ env({ GROQ_API_KEY: "g1" }); const L = fresh();
  const out = await L.chat(body, { fetch: async () => res(503, {}) });
  ok(out.status === 503 || out.status === 429, "hepsi bitince durum yanlis " + out.status);
  const again = await L.chat(body, { fetch: async () => good("x") });
  ok(again.status === 429 && /tekrar denenecek/.test(again.json.error.message), "sogumadaki saglayicilar icin mesaj yok");
  env({}); ok(fresh().plan("x").length === 0 && (await fresh().chat(body)).status === 500, "anahtarsiz 500 donmedi"); }

// 5) Ag hatasi ve bos cevap da yedege gecer; AI_PROVIDER_ORDER sirasi uygulanir
{ env({ GROQ_API_KEY: "g1", MISTRAL_API_KEY: "m1", AI_PROVIDER_ORDER: "mistral,groq" }); const L = fresh(); const seen = [];
  const out = await L.chat(body, { fetch: async (u) => { seen.push(u); if (u.includes("mistral")) throw new Error("net"); return seen.length === 2 ? res(200, { choices: [{ message: { content: "" } }] }) : good("ok"); } });
  ok(seen[0].includes("mistral") && out.status === 200 && out.json.provider === "groq", "sira/ag hatasi yedegi calismadi"); }

console.log(pass + " geçti, " + fail + " kaldı"); if (fail) process.exit(1);
