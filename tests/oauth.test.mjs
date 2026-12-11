// Girisli MCP (/mcp/team) + OAuth testleri. Blob, Firebase, securetoken ve Firestore REST sahte. Calistir: npm run oauth (tests/ icinde)
import { createRequire } from "module";
import crypto from "crypto";
const require = createRequire(import.meta.url);
const Module = require("module");

// ---------- Sahte Vercel Blob ----------
const HOST = "https://abcstore.public.blob.vercel-storage.com/";
const store = new Map();
const fakeBlob = {
  put: async (p, b) => { store.set(p, b); return { url: HOST + p }; },
  del: async (u) => { [].concat(u).forEach((x) => store.delete(String(x).replace(HOST, ""))); },
  list: async ({ prefix }) => ({ blobs: [...store.keys()].filter((k) => k.startsWith(prefix)).map((k) => ({ url: HOST + k })), hasMore: false }),
};
const orig = Module._resolveFilename;
Module._resolveFilename = function (r, ...a) { return r === "@vercel/blob" ? r : orig.call(this, r, ...a); };
require.cache["@vercel/blob"] = { id: "@vercel/blob", filename: "@vercel/blob", loaded: true, exports: fakeBlob };
process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_ABCstore_secretpart";

// ---------- Sahte Firebase dogrulama ----------
const auth = require("../api/_auth.js");
auth.verifyIdToken = async (t) => { if (t === "IDTOKEN_U1") return { sub: "U1", email_verified: true }; throw new Error("bad"); };

// ---------- Sahte Firestore (kullanici adina, kurallar taklit) ----------
const enc = (v) => {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  if (typeof v === "object") return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
  return { stringValue: String(v) };
};
const doc = (path, obj) => ({ name: "projects/p/databases/(default)/documents/" + path, fields: enc(obj).mapValue.fields });
const DB = {
  "users/U1/profile/main": { teamCode: "TB", displayName: "Ali Veli", username: "ali" },
  "teams/TB/teamData/scouting": { entries: [
    { id: "a", team: "254", match: "Q1", auto: 10, tele: 40, end: 10, def: 4, notes: "çok hızlı", by: "U9", byName: "Ayşe", ts: 2 },
    { id: "b", team: "254", match: "Q5", auto: 14, tele: 50, end: 12, def: 5, notes: "", by: "U9", byName: "Ayşe", ts: 3 },
    { id: "c", team: "6064", match: "Q2", auto: 5, tele: 20, end: 0, def: 0, notes: "sol taraf zayıf", by: "U1", byName: "Ali", ts: 1 },
  ] },
  "teams/TB/teamData/calendar": { events: [{ id: "e1", title: "Bosphorus Regional", type: "yarisma", date: "2099-03-10", time: "09:00", place: "İstanbul", by: "U1", byName: "Ali" }, { id: "e0", title: "Eski", date: "2000-01-01" }] },
  "teams/TB/teamData/meetings": { meetings: [{ title: "Haftalık", date: "2099-03-01T18:00", rsvp: { U1: "yes", U2: "yes", U3: "no" } }] },
  "teams/TB/teamData/kanban": { tasks: [{ id: "k1", title: "Şasi", desc: "kaynak", status: "doing", priority: "high", due: "2000-01-01", assigneeUid: "U7", assigneeDept: "Mekanik" }, { id: "k2", title: "Kod", status: "done" }] },
  "teams/TB/teamData/ideas": { ideas: [{ text: "Swerve", votes: 3, authorName: "Ali", authorUID: "U1" }, { text: "Tank", votes: 9, authorName: "Ece", authorUID: "U2" }] },
  "teams/TB/teamData/milestones": { items: [{ label: "CAD", status: "done" }] },
  "teams/TB/teamData/finance": { budget: 100000, expenses: [{ title: "Motor", vendor: "REV", amount: 20000, date: "2026-01-01", spenderName: "Ali", spenderUID: "U1" }] },
  "teams/TB/teamData/sponsors": { sponsors: [{ name: "ACME", amount: 50000, status: "anlaşıldı", note: "" }] },
  "teams/TB/members/U1": { role: "Kaptan" },
  "teams/TX/members/U1": { role: "Üye" },
  // Kurallar butceyi tum uyelere okutuyor: TX'te U1 sade uye ama Firestore yine de verir
  "teams/TX/teamData/finance": { budget: 5, expenses: [] },
  "teams/TX/teamData/sponsors": { sponsors: [] },
};
const LIST = { "users/U1/teams": [["TB", { role: "Kaptan", teamName: "Takım B" }], ["TX", { role: "Üye", teamName: "Takım X" }]] };
const DENY = new Set(["teams/ZZ/teamData/scouting", "teams/ZZ/teamData/finance"]);
let SECURETOKEN_FAIL = false;

global.fetch = async (url, opt = {}) => {
  url = String(url);
  if (url.startsWith(HOST)) { const k = url.slice(HOST.length).split("?")[0]; return store.has(k) ? new Response(store.get(k)) : new Response("nf", { status: 404 }); }
  if (url.startsWith("https://securetoken.googleapis.com/")) {
    const b = new URLSearchParams(opt.body);
    if (SECURETOKEN_FAIL || b.get("refresh_token") !== "FIREBASE_REFRESH_U1_zzzzzzzzzzzzzzzzzzzzzzzzzzzzzz") return new Response(JSON.stringify({ error: { message: "INVALID_REFRESH_TOKEN" } }), { status: 400 });
    return new Response(JSON.stringify({ id_token: "IDT_U1", user_id: "U1", expires_in: "3600" }));
  }
  if (url.includes("firestore.googleapis.com")) {
    if ((opt.headers || {}).Authorization !== "Bearer IDT_U1") return new Response("{}", { status: 401 });
    const path = decodeURIComponent(url.split("/documents/")[1].split("?")[0]);
    if (DENY.has(path)) return new Response("{}", { status: 403 });
    if (LIST[path]) return new Response(JSON.stringify({ documents: LIST[path].map(([id, o]) => doc(path + "/" + id, o)) }));
    if (DB[path]) return new Response(JSON.stringify(doc(path, DB[path])));
    return new Response("{}", { status: 404 });
  }
  throw new Error("beklenmeyen istek: " + url);
};

const oauth = require("../api/oauth.js");
const mcp = require("../api/mcp.js");

// ---------- Yardimcilar ----------
function call(h, { method = "POST", query = {}, headers = {}, body } = {}) {
  return new Promise((resolve) => {
    const res = { headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { let j = null; try { j = b ? JSON.parse(b) : null; } catch (e) { j = b; } resolve({ status: this.statusCode, headers: this.headers, body: j }); } };
    h({ method, query, headers: Object.assign({ "content-type": "application/json", "x-forwarded-for": "10.1.1." + Math.floor(Math.random() * 250) }, headers), body }, res);
  });
}
const team = (token, msg) => call(mcp, { query: { scope: "team" }, headers: token ? { authorization: "Bearer " + token } : {}, body: msg });
const tool = async (token, name, args) => { const r = await team(token, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args || {} } }); return { r, isError: r.body.result && r.body.result.isError, data: r.body.result ? (() => { try { return JSON.parse(r.body.result.content[0].text); } catch (e) { return r.body.result.content[0].text; } })() : null }; };

let pass = 0, fail = 0;
const t = (n, c, info) => { if (c) { pass++; console.log("  ✓ " + n); } else { fail++; console.log("  ✗ " + n, info !== undefined ? JSON.stringify(info).slice(0, 300) : ""); } };

// ---------- Kesif ----------
console.log("KEŞİF");
let r = await call(oauth, { method: "GET", query: { op: "meta" } });
t("yetki sunucusu metadata", r.status === 200 && r.body.issuer === "https://bumpermedia.online" && r.body.code_challenge_methods_supported.includes("S256") && r.body.registration_endpoint);
r = await call(oauth, { method: "GET", query: { op: "prm" } });
t("korunan kaynak metadata", r.body.resource === "https://bumpermedia.online/mcp/team" && r.body.authorization_servers[0] === "https://bumpermedia.online");
r = await team(null, { jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
t("jetonsuz /mcp/team -> 401 + WWW-Authenticate", r.status === 401 && /resource_metadata="https:\/\/bumpermedia\.online\/\.well-known\/oauth-protected-resource\/mcp\/team"/.test(r.headers["www-authenticate"]));
r = await team("bmat_" + "x".repeat(43), { jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
t("geçersiz jeton -> 401 invalid_token", r.status === 401 && /invalid_token/.test(r.headers["www-authenticate"]));
r = await call(mcp, { body: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
t("herkese açık /mcp hâlâ girişsiz ve 15 araç", r.status === 200 && r.body.result.tools.length === 15);

// ---------- Istemci kaydi ----------
console.log("KAYIT");
r = await call(oauth, { query: { op: "register" }, body: { redirect_uris: ["https://evil.example/cb"], client_name: "X" } });
t("izinsiz yönlendirme adresi reddedilir", r.status === 400);
r = await call(oauth, { query: { op: "register" }, body: { redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "client_secret_post" } });
t("gizli istemci reddedilir", r.status === 400);
r = await call(oauth, { query: { op: "register" }, body: { redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], client_name: "Claude" } });
t("Claude kaydı 201", r.status === 201 && /^bmc_/.test(r.body.client_id));
const CID = r.body.client_id, RU = "https://claude.ai/api/mcp/auth_callback";
r = await call(oauth, { method: "GET", query: { op: "client", client_id: CID, redirect_uri: RU } });
t("onay sayfası istemci bilgisi", r.body.client_name === "Claude" && r.body.redirect_host === "claude.ai");
r = await call(oauth, { method: "GET", query: { op: "client", client_id: CID, redirect_uri: "https://claude.com/api/mcp/auth_callback" } });
t("kayıtsız yönlendirme adresi reddedilir", r.status === 400);

// ---------- Yetki kodu + jeton ----------
console.log("YETKİ");
const verifier = crypto.randomBytes(40).toString("base64url");
const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
const authBody = { client_id: CID, redirect_uri: RU, code_challenge: challenge, code_challenge_method: "S256", state: "st123", resource: "https://bumpermedia.online/mcp/team", id_token: "IDTOKEN_U1", refresh_token: "FIREBASE_REFRESH_U1_zzzzzzzzzzzzzzzzzzzzzzzzzzzzzz" };
r = await call(oauth, { query: { op: "authorize" }, body: authBody });
t("Origin'siz onay reddedilir", r.status === 403);
r = await call(oauth, { query: { op: "authorize" }, headers: { origin: "https://bumpermedia.online" }, body: Object.assign({}, authBody, { id_token: "BAD" }) });
t("geçersiz giriş reddedilir", r.status === 401);
r = await call(oauth, { query: { op: "authorize" }, headers: { origin: "https://bumpermedia.online" }, body: Object.assign({}, authBody, { code_challenge_method: "plain" }) });
t("PKCE plain reddedilir", r.status === 400);
r = await call(oauth, { query: { op: "authorize" }, headers: { origin: "https://bumpermedia.online" }, body: authBody });
if (!r.body.redirect) console.log("authorize yanıtı:", r.status, JSON.stringify(r.body));
const red = new URL(r.body.redirect);
t("kod + state + iss ile yönlendirme", red.origin + red.pathname === RU && red.searchParams.get("state") === "st123" && /^bmcode_/.test(red.searchParams.get("code")) && red.searchParams.get("iss") === "https://bumpermedia.online");
t("Firebase yenileme jetonu düz metin saklanmaz", ![...store.values()].some((v) => v.includes("FIREBASE_REFRESH_U1_zzzzzzzzzzzzzzzzzzzzzzzzzzzzzz")));
const CODE = red.searchParams.get("code");
const form = (o) => ({ headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(o).toString() });
r = await call(oauth, Object.assign({ query: { op: "token" } }, form({ grant_type: "authorization_code", code: CODE, redirect_uri: RU, client_id: CID, code_verifier: "y".repeat(50) })));
t("yanlış PKCE doğrulayıcı reddedilir", r.status === 400 && r.body.error === "invalid_grant");
r = await call(oauth, { query: { op: "authorize" }, headers: { origin: "https://bumpermedia.online" }, body: authBody });
const CODE2 = new URL(r.body.redirect).searchParams.get("code");
r = await call(oauth, Object.assign({ query: { op: "token" } }, form({ grant_type: "authorization_code", code: CODE2, redirect_uri: RU, client_id: CID, code_verifier: verifier })));
t("doğru kodla jeton alınır", r.status === 200 && /^bmat_/.test(r.body.access_token) && /^bmrt_/.test(r.body.refresh_token) && r.body.token_type === "Bearer", r.body);
let AT = r.body.access_token, RT = r.body.refresh_token;
r = await call(oauth, Object.assign({ query: { op: "token" } }, form({ grant_type: "authorization_code", code: CODE2, redirect_uri: RU, client_id: CID, code_verifier: verifier })));
t("kod ikinci kez kullanılamaz", r.status === 400);
t("jetonların kendisi depoda yok", ![...store.keys()].some((k) => k.includes(AT) || k.includes(RT)));

// ---------- Girisli MCP ----------
console.log("TAKIM ARAÇLARI");
r = await team(AT, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
t("girişli initialize", r.status === 200 && r.body.result.serverInfo.name === "bumper-media-team");
r = await team(AT, { jsonrpc: "2.0", id: 2, method: "tools/list" });
t("20 araç (15 açık + 5 takım)", r.body.result.tools.length === 20, r.body.result.tools.map((x) => x.name));
let x = await tool(AT, "get_my_teams");
t("takımlarım: 2 takım, aktif TB", x.data.teams.length === 2 && x.data.teams.find((y) => y.team_code === "TB").active && x.data.user.name === "Ali Veli");
x = await tool(AT, "get_team_scouting");
t("scouting özeti: 254 en üstte, ortalamalar", x.data.summary[0].team === 254 && x.data.summary[0].avg_total === 68 && x.data.summary[0].entries === 2, x.data.summary);
t("scouting: UID sızmaz", !JSON.stringify(x.data).includes("U9") && !JSON.stringify(x.data).includes("\"by\":\"U"));
x = await tool(AT, "get_team_scouting", { team_number: 6064 });
t("scouting filtre", x.data.total_entries === 1 && x.data.recent_entries[0].notes === "sol taraf zayıf");
x = await tool(AT, "get_team_schedule", { from: "2099-01-01", days: 120 });
t("takvim + toplantı sıralı, eskiler hariç", x.data.count === 2 && x.data.items[0].kind === "toplantı" && x.data.items[0].rsvp.yes === 2 && x.data.items[1].title === "Bosphorus Regional");
x = await tool(AT, "get_team_tasks");
t("görevler: geciken işaretli, fikirler oy sırası", x.data.tasks[0].overdue === true && x.data.ideas[0].text === "Tank" && x.data.task_counts.doing === 1 && !JSON.stringify(x.data).includes("U7"));
x = await tool(AT, "get_team_finance");
t("bütçe (yönetici)", x.data.budget === 100000 && x.data.spent === 20000 && x.data.remaining === 80000 && x.data.sponsor_total === 50000 && !JSON.stringify(x.data).includes("spenderUID"));
x = await tool(AT, "get_team_finance", { team_code: "TX" });
t("üye olduğu ama yönetmediği takımda bütçe reddedilir (kurallar izin verse bile)", x.isError && /yöneticilerine/.test(x.data), x.data);
x = await tool(AT, "get_team_scouting", { team_code: "ZZ" });
t("üyesi olmadığı takım reddedilir", x.isError && /erişimin yok/.test(x.data));
x = await tool(AT, "get_team_scouting", { team_code: "../x" });
t("geçersiz takım kodu", x.isError);
x = await tool(AT, "search_bumper_media_intel", { query: "x", category: "scouting" });
t("herkese açık araçlar girişli uçta da çalışır", !x.isError && x.data.category === "scouting");

// ---------- Yenileme, iptal, oturum sonu ----------
console.log("YENİLEME / İPTAL");
r = await call(oauth, Object.assign({ query: { op: "token" } }, form({ grant_type: "refresh_token", refresh_token: RT, client_id: CID })));
t("yenileme jetonu ile yeni jetonlar", r.status === 200 && r.body.access_token !== AT && r.body.refresh_token !== RT);
const AT2 = r.body.access_token;
r = await call(oauth, Object.assign({ query: { op: "token" } }, form({ grant_type: "refresh_token", refresh_token: RT, client_id: CID })));
t("eski yenileme jetonu tekrar kullanılamaz", r.status === 400);
r = await call(oauth, Object.assign({ query: { op: "token" } }, form({ grant_type: "password" })));
t("desteklenmeyen grant_type", r.status === 400 && r.body.error === "unsupported_grant_type");
// Firebase oturumu kapanmis (yenileme jetonu gecersiz) yeni bir baglanti
r = await call(oauth, { query: { op: "authorize" }, headers: { origin: "https://bumpermedia.online" }, body: Object.assign({}, authBody, { refresh_token: "FIREBASE_REFRESH_REVOKED_zzzzzzzzzzzzzzzzzzzzzz" }) });
const CODE3 = new URL(r.body.redirect).searchParams.get("code");
r = await call(oauth, Object.assign({ query: { op: "token" } }, form({ grant_type: "authorization_code", code: CODE3, redirect_uri: RU, client_id: CID, code_verifier: verifier })));
const AT3 = r.body.access_token;
x = await team(AT3, { jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "get_my_teams", arguments: {} } });
t("Firebase oturumu bitince 401 (yeniden giriş)", x.status === 401 && /invalid_token/.test(x.headers["www-authenticate"]));
r = await call(oauth, Object.assign({ query: { op: "revoke" } }, form({ token: AT })));
t("iptal 200", r.status === 200);
await new Promise((res) => setTimeout(res, 10));
// sunucu ornegi onbellegini atlamak icin yeni bir jetonla dogrula: iptal edilen jeton depoda yok
t("iptal edilen jeton depodan silindi", ![...store.keys()].some((k) => k === "oauth/at/" + crypto.createHash("sha256").update(AT).digest("hex") + ".json"));

console.log(`\n${pass} geçti, ${fail} kaldı`);
process.exit(fail ? 1 : 0);
