// Sitenin yapay zekasi MCP araclarini cagirabiliyor mu: arac cagrisi -> sonuc -> son cevap
import { createRequire } from "module";
const require = createRequire(import.meta.url);
process.env.GROQ_API_KEY = "gsk_test";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.error("HATA:", m); } };
const MCP = require("../api/_mcp_tools.js");
const tool = MCP.TOOLS.find((t) => t.name === "get_team_full_profile");
let gotArgs = null; tool.run = async (a) => { gotArgs = a; return { team: { number: a.team_number, nickname: "The Cheesy Poofs" }, epa: 99.5 }; };
const sent = [];
global.fetch = async (url, o) => {
  const b = JSON.parse(o.body); sent.push(b);
  const J = (x) => ({ ok: true, status: 200, json: async () => x, headers: { get: () => null } });
  if (sent.length === 1) return J({ model: b.model, choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "get_team_full_profile", arguments: JSON.stringify({ team_number: 254, uydurma: 1 }) } }, { id: "c2", type: "function", function: { name: "yok_boyle_arac", arguments: "{}" } }] } }] });
  return J({ model: b.model, choices: [{ message: { role: "assistant", content: "254 The Cheesy Poofs, EPA 99.5 (Statbotics)." } }] });
};
const AI = require("../api/ai.js");
const out = await AI._chatWithTools({ model: "openai/gpt-oss-120b", messages: [{ role: "system", content: "Asistan" }, { role: "user", content: "254 nasıl?" }], max_tokens: 500 });
ok(out.status === 200 && /Cheesy/.test(out.json.choices[0].message.content), "son cevap " + JSON.stringify(out.json));
ok(sent[0].tools && sent[0].tools.length === MCP.TOOLS.length && /araçların var/.test(sent[0].messages[0].content), "araclar ve talimat gonderildi");
ok(gotArgs && gotArgs.team_number === 254 && !("uydurma" in gotArgs), "arac dogru argumanla " + JSON.stringify(gotArgs));
const tm = sent[1].messages.filter((m) => m.role === "tool");
ok(tm.length === 2 && tm[0].tool_call_id === "c1" && /Cheesy/.test(tm[0].content) && /Bilinmeyen/.test(tm[1].content), "arac sonuclari modele dondu");
ok(out.json.tools_used.length === 2 && out.json.tools_used[0].ok && !out.json.tools_used[1].ok, "tools_used " + JSON.stringify(out.json.tools_used));
console.log(pass + " geçti, " + fail + " kaldı"); process.exit(fail ? 1 : 0);
