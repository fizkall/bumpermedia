// Wiki Hub: derleyici, ingest -> wiki sayfasi + veri kumesi + otomatik komut, kayit defteri, calistirma,
// okuma (fetchWiki) ve MCP dinamik araclari. Depo bellekte, ag yok.
// Calistir: node tests/hub.test.mjs
import { createRequire } from "module";
const require = createRequire(import.meta.url);
let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) pass++; else { fail++; console.log("KALDI:", m, x === undefined ? "" : JSON.stringify(x).slice(0, 400)); } };
const throwsAsync = async (f, re, m) => { try { await f(); ok(false, m + " (hata bekleniyordu)"); } catch (e) { ok(re.test(String(e.message)), m, e.message); } };

globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => "" });
const STORE = {};
const S = require("../api/_store.js");
S.enabled = () => true;
S.getJson = async (k) => (STORE[k] ? JSON.parse(JSON.stringify(STORE[k])) : null);
S.putJson = async (k, v) => { STORE[k] = JSON.parse(JSON.stringify(v)); };
S.del = async (ks) => { for (const k of [].concat(ks)) delete STORE[k]; };
S.list = async () => ({ blobs: [], hasMore: false });
const H = require("../api/_hub.js");
const KB = require("../api/_kb.js");

// --- derleyici: Markdown ---
const md = H.compile({ content: "# Okul Özeti\n\nFRC takımlarının okul verisi.\n\nİkinci paragraf **kalın**.\n\n## Kaynaklar\n- NCES CCD\n- LGS 2026\n\n## Tablo\n| Ülke | Takım |\n|---|---|\n| USA | 4077 |\n| TR | 96 |" });
ok(md.item.title === "Okul Özeti" && md.slug === "okul-ozeti", "başlık ve slug", md.item);
ok(md.item.summary === "FRC takımlarının okul verisi." && md.item.body === "İkinci paragraf kalın.", "özet + gövde, ** temizlenir", md.item);
ok(md.item.sections.length === 2 && md.item.sections[0].text === "• NCES CCD\n• LGS 2026", "liste -> madde", md.item.sections);
ok(md.item.sections[1].text === "• Ülke: USA · Takım: 4077\n• Ülke: TR · Takım: 96", "tablo -> madde satırları", md.item.sections[1]);
ok(md.item.category === "wiki" && md.item.tags.includes("Wiki Hub"), "kategori wiki + etiket");

// --- derleyici: JSON ---
const js = H.compile({ title: "Takım Sayıları", data: { yil: 2026, toplam: 3900, ulkeler: [{ ulke: "USA", takim: 2500 }, { ulke: "TR", takim: 120 }], notlar: { kaynak: "TBA" } } });
ok(js.item.facts.some((f) => f.k === "Yil" && f.v === "2026") && js.item.facts.some((f) => f.k === "Toplam"), "skaler alanlar -> bilgi kutusu", js.item.facts);
ok(js.table && js.table.rows.length === 2 && js.item.sections.some((s) => s.title === "Ulkeler" && /Ulke: USA · Takim: 2500/.test(s.text)), "iç içe dizi -> tablo bölümü", js.item.sections);
ok(js.item.sections.some((s) => s.title === "Notlar" && s.text === "Kaynak: TBA"), "iç içe nesne -> bölüm");
const arr = H.compile({ title: "Liste", content: JSON.stringify([{ a: 1, b: "x" }, { a: 2, b: "y" }]) });
ok(arr.table && arr.item.facts[0].v === "2", "JSON metin içerik de tablo olarak okunur", arr.item.facts);
try { H.compile({ content: "başlıksız metin" }); ok(false, "başlık zorunlu"); } catch (e) { ok(/Başlık/.test(e.message), "başlık zorunlu"); }

// --- ingest: sayfa + veri kumesi + otomatik komut ---
const rows = [
  { team: 254, name: "The Cheesy Poofs", country: "USA", state: "California" },
  { team: 6232, name: "Bora Robotics", country: "Türkiye", state: "İstanbul" },
  { team: 1453, name: "Fatih Robotik", country: "Türkiye", state: "İstanbul" },
];
const r1 = await H.ingest({ title: "Örnek Takımlar", summary: "Deneme veri kümesi.", data: rows, tags: ["deneme"] }, "test");
ok(r1.ok && r1.key === "wiki/ornek-takimlar" && r1.rows === 3, "ingest sonucu", r1);
ok(r1.commands.length === 1 && r1.commands[0].name === "ornek_takimlar" && r1.commands[0].mcp_tool === "bumper_exec_ornek_takimlar" && r1.commands[0].api === "/api/v1/commands/ornek_takimlar", "otomatik komut", r1.commands);
const p1 = r1.commands[0].params.map((p) => p.name + ":" + p.type).join(",");
ok(p1 === "team:integer,name:string,country:string,state:string", "sütunlardan parametreler", p1);
const it = await KB.get("wiki", "ornek-takimlar");
ok(it && it.approved && it.title === "Örnek Takımlar", "wiki sayfası yayımlandı (onaylı)", it);

// calistirma
let x = await H.execCommand("ornek_takimlar", { country: "türkiye" });
ok(x.total === 2 && x.rows.every((r) => r.country === "Türkiye"), "metin filtresi (büyük/küçük harf, Türkçe)", x);
x = await H.execCommand("ornek_takimlar", { team: "254" });
ok(x.total === 1 && x.rows[0].name === "The Cheesy Poofs", "tam sayı filtresi", x);
x = await H.execCommand("ornek_takimlar", { q: "fatih istanbul" });
ok(x.total === 1 && x.rows[0].team === 1453, "serbest arama", x);
x = await H.execCommand("ornek_takimlar", { limit: 1, offset: 1 });
ok(x.rows.length === 1 && x.total === 3 && x.rows[0].team === 6232, "sayfalama", x);
await throwsAsync(() => H.execCommand("yok_boyle"), /Komut yok/, "olmayan komut");
await throwsAsync(() => H.execCommand("ornek_takimlar", { team: "abc" }), /tam sayı/, "tür denetimi");

// okuma: sayfa + bagli canli veri
const w = await H.fetchWiki("ornek-takimlar");
ok(w.page.key === "wiki/ornek-takimlar" && /^---\ntitle: Örnek Takımlar\nslug: ornek-takimlar\n---\n\n# Örnek Takımlar/.test(w.page.markdown) && /\| 254 \| The Cheesy Poofs \|/.test(w.page.markdown) && w.page.url.endsWith("/kaynaklar/wiki/ornek-takimlar"), "fetchWiki sayfa + Markdown", w.page);
ok(w.live.length === 1 && w.live[0].command === "ornek_takimlar" && w.live[0].total === 3, "fetchWiki canlı veri", w.live);
await throwsAsync(() => H.fetchWiki("yok-boyle"), /bulunamadı/, "olmayan sayfa 404");
await throwsAsync(() => H.fetchWiki("../x"), /Geçersiz/, "geçersiz slug");

// yeniden ingest: sayfa degisir, satirlar birikmez
const r2 = await H.ingest({ title: "Örnek Takımlar", data: rows.slice(0, 2) }, "test");
const it2 = await KB.get("wiki", "ornek-takimlar");
ok(r2.rows === 2 && it2.facts.find((f) => f.k === "Kayıt sayısı").v === "2" && it2.facts.filter((f) => f.k === "Kayıt sayısı").length === 1, "yeniden ingest değiştirir", it2.facts);
ok((await H.execCommand("ornek_takimlar", {})).total === 2, "veri kümesi güncellendi");

// --- kayit defteri ---
let reg = await H.registerCommand({ name: "takim_okulu", kind: "route", route: "team/{team}/school", description: "Team school", params: [{ name: "team", type: "integer", required: true }] }, "test");
ok(reg.ok && reg.created && reg.command.route === "team/{team}/school", "route komutu", reg);
await throwsAsync(() => H.registerCommand({ name: "kotu", kind: "route", route: "https://evil.example/x", params: [] }, "t"), /route/, "dış adres reddedilir");
await throwsAsync(() => H.registerCommand({ name: "kotu2", kind: "route", route: "team/{team}/school", params: [] }, "t"), /zorunlu parametre/, "şablon parametresi zorunlu");
await throwsAsync(() => H.registerCommand({ name: "Kötü Ad", kind: "wiki", source: "x" }, "t"), /name/, "geçersiz ad");
await throwsAsync(() => H.registerCommand({ name: "register", kind: "wiki", source: "x" }, "t"), /name/, "ayrılmış ad");
await throwsAsync(() => H.registerCommand({ name: "olmayan_veri", kind: "dataset", source: "yok" }, "t"), /Veri kümesi yok/, "olmayan veri kümesi");
await throwsAsync(() => H.registerCommand({ name: "pp", kind: "wiki", source: "x", params: [{ name: "limit" }] }, "t"), /parametre/, "ayrılmış parametre");
reg = await H.registerCommand({ name: "okul_sayfasi", kind: "wiki", source: "ornek-takimlar", description: "Page" }, "test");
x = await H.execCommand("okul_sayfasi", {});
ok(x.page && x.page.title === "Örnek Takımlar", "wiki komutu sayfayı döndürür", x);
await throwsAsync(() => H.execCommand("takim_okulu", {}), /Eksik parametre: team/, "route komutu zorunlu parametre");

const list = await H.listCommands();
ok(list.count === 3 && list.commands.map((c) => c.name).join(",") === "okul_sayfasi,ornek_takimlar,takim_okulu" && list.mcp_tools.length === 3, "komut listesi", list.commands.map((c) => c.name));
ok(list.mcp_tools.find((t) => t.name === "bumper_exec_takim_okulu").inputSchema.required[0] === "team", "MCP şeması zorunlu alan");
const block = H.claudeBlock(list);
ok(/HUB:START/.test(block) && /bumper_exec_ornek_takimlar/.test(block) && /HUB:END/.test(block), "CLAUDE.md bloğu");
ok((await H.unregisterCommand("okul_sayfasi")).removed === "okul_sayfasi" && (await H.listCommands()).count === 2, "komut silme");

// --- MCP: dinamik araclar listelenir ve calisir ---
const MCP = require("../api/mcp.js");
const tl = await MCP.handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "1.1.1.1", {});
const names = tl.result.tools.map((t) => t.name);
ok(names.includes("bumper_exec_ornek_takimlar") && names.includes("bumper_read_wiki") && names.includes("bumper_query_data"), "tools/list dinamik araçlar", names.slice(-6));
const call = await MCP.handle({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "bumper_exec_ornek_takimlar", arguments: { country: "USA" } } }, "1.1.1.2", {});
const body = JSON.parse(call.result.content[0].text);
ok(!call.result.isError && body.total === 1 && body.rows[0].team === 254, "dinamik araç çağrısı", call.result);
const rw = await MCP.handle({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "bumper_read_wiki", arguments: { slug: "ornek-takimlar", limit: 1 } } }, "1.1.1.3", {});
ok(!rw.result.isError && JSON.parse(rw.result.content[0].text).live[0].rows.length === 1, "bumper_read_wiki", rw.result);
const qd = await MCP.handle({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "bumper_query_data", arguments: {} } }, "1.1.1.4", {});
ok(JSON.parse(qd.result.content[0].text).count === 2, "bumper_query_data liste", qd.result);
const bad = await MCP.handle({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "bumper_query_data", arguments: { command: "yok_boyle" } } }, "1.1.1.5", {});
ok(bad.result.isError && /Komut yok/.test(bad.result.content[0].text), "olmayan komut isError döner", bad.result);

// --- takima baglanan veri ---
const ta = await H.ingest({ title: "Takım Robot Bilgisi", data: [{ team: 6232, robot: "Bora", agirlik_kg: 52 }, { team: 254, robot: "Poof", agirlik_kg: 54 }] }, "test");
ok(ta.attach && ta.attach.by === "team" && ta.attach.columns.team === "team", "takım sütunu otomatik bağlanır", ta.attach);
const pl = await H.ingest({ title: "Bölge Suç Oranı", source: "https://example.org/suc", year: 2024, attach: { by: "place", note: "100 bin kişi başına; bölgeyi anlatır" },
  data: [{ country: "USA", state: "CA", city: "San Jose", crime_rate: 2400 }, { country: "USA", state: "CA", city: "", crime_rate: 2900 }, { country: "Türkiye", state: "İstanbul", city: "Kadıköy", crime_rate: 900 }] }, "test");
ok(pl.attach && pl.attach.by === "place" && pl.attach.columns.city === "city" && pl.attach.columns.state === "state" && pl.attach.columns.country === "country", "konum bağlama sütunları", pl.attach);
let td = await H.teamData({ number: 254, city: "San Jose", state: "California", country: "USA" });
const rob = td.find((x) => x.dataset === "takim-robot-bilgisi"), cr = td.find((x) => x.dataset === "bolge-suc-orani");
ok(rob && rob.scope === "team" && rob.values.map((v) => v.key).join(",") === "robot,agirlik_kg", "takım numarasıyla eşleşme", td);
ok(cr && cr.scope === "city" && cr.values[0].value === 2400 && cr.note === "100 bin kişi başına; bölgeyi anlatır" && cr.year === 2024 && cr.source === "https://example.org/suc", "şehir eşleşmesi (CA = California)", cr);
td = await H.teamData({ number: 999, city: "Fresno", state: "California", country: "USA" });
ok(td.length === 1 && td[0].scope === "state" && td[0].values[0].value === 2900, "şehir yoksa eyalet satırı", td);
td = await H.teamData({ number: 6232, city: "Kadıköy", state: "İstanbul", country: "Turkey" });
ok(td.some((x) => x.scope === "city" && x.values[0].value === 900) && td.some((x) => x.scope === "team"), "Türkiye: Turkey = Türkiye, Türkçe harfler", td);
ok((await H.teamData({ number: 5, city: "Paris", state: "", country: "France" })).length === 0, "eşleşme yoksa boş");
await throwsAsync(() => H.ingest({ title: "Kotu Bag", attach: { by: "place" }, data: [{ a: 1 }] }, "t"), /şehir ya da eyalet/, "konum sütunu yoksa hata");
const un = await H.ingest({ title: "Takım Robot Bilgisi", attach: false, data: [{ team: 6232, robot: "Bora" }] }, "test");
ok(un.attach && un.attach.removed && !(await H.teamData({ number: 6232, city: "x", state: "y", country: "z" })).some((x) => x.dataset === "takim-robot-bilgisi"), "attach:false bağlantıyı kaldırır", un.attach);
{ const lc = await H.listCommands(); ok(lc.team_datasets.length === 2 && lc.team_datasets.some((x) => x.slug === "ornek-takimlar"), "komut listesinde bağlı veri kümeleri (ilk tablo da team sütunuyla bağlandı)", lc.team_datasets); }

// --- REST: api/v1.js ---
const V1 = require("../api/v1.js");
const call1 = async (method, p, query, body, headers) => {
  const res = { code: 0, h: {}, body: "", setHeader(k, v) { this.h[k] = v; }, status(c) { this.code = c; return this; }, send(b) { this.body = b; return this; }, end() { return this; }, redirect() { return this; } };
  await V1({ method, query: Object.assign({ p }, query || {}), headers: headers || { "x-forwarded-for": "9.9.9." + Math.floor(Math.random() * 250) }, body }, res);
  return { code: res.code, json: res.body ? JSON.parse(res.body) : null };
};
let v = await call1("GET", "commands");
ok(v.code === 200 && v.json.count === 4, "GET /api/v1/commands", v);
v = await call1("GET", "commands/ornek_takimlar", { country: "usa" });
ok(v.code === 200 && v.json.total === 1, "GET /api/v1/commands/{ad}", v);
v = await call1("GET", "commands/yok_boyle");
ok(v.code === 404, "olmayan komut 404", v);
v = await call1("GET", "wiki/fetch/ornek-takimlar");
ok(v.code === 200 && v.json.page.title === "Örnek Takımlar" && v.json.live.length === 1, "GET /api/v1/wiki/fetch/{slug}", v);
v = await call1("POST", "ingest", {}, { title: "x", content: "y" });
ok(v.code === 403, "POST ingest anahtarsız 403", v);
v = await call1("POST", "commands/register", {}, { name: "abc", kind: "wiki", source: "x" }, { "x-bm-auth-key": "bm_" + "a".repeat(43) });
ok(v.code === 403, "POST register geçersiz anahtar 403", v);
v = await call1("GET", "ingest");
ok(v.code === 405, "GET ingest 405", v);

// --- puan formulu (guvenli, eval yok) ---
const FX = require("../api/_formula.js");
const fr = (f, r) => FX.compile(f).run(r || {});
ok(fr("1 + 2 * 3 ^ 2") === 19 && fr("(1+2)*3") === 9 && fr("-2^2") === -4, "öncelik ve üs");
ok(fr("a / b", { a: 5, b: 0 }) === 0 && fr("x + 1", {}) === 1 && fr("a*2", { a: "3,5" }) === 7, "sıfıra bölme 0, eksik 0, virgüllü sayı");
ok(fr("count(l)", { l: "A; B; a; C" }) === 3 && fr("len(s)", { s: "abcd" }) === 4 && fr("has(s)", { s: "" }) === 0, "count / len / has");
ok(fr("if(a > 2, 10, 20)", { a: 3 }) === 10 && fr("a > 2 ? 1 : 2", { a: 1 }) === 2 && fr("max(1, a, 3) + min(4, 2)", { a: 7 }) === 9 && fr("clamp(150, 0, 100)") === 100, "if, ?:, min/max/clamp");
ok(fr("`osb sayisi` * 2", { "osb sayisi": 4 }) === 8 && fr("round(ratio(a, b) * 100, 1)", { a: 1, b: 3 }) === 33.3, "boşluklu sütun ve oran");
for (const bad of ["process.exit()", "constructor", "a[0]", "x => 1", "require('fs')", "this.x", "a = 1", "foo(1)", "1 +", "'a'"]) {
  let threw = false, val; try { val = FX.compile(bad).run({}); } catch (e) { threw = true; }
  ok(threw || val === 0, "güvensiz ifade çalışmaz: " + bad, val);
}
ok(FX.compile("constructor").run({}) === 0, "constructor adı yalnızca sütun (0)");
await throwsAsync(async () => FX.compile("a".repeat(500)), /en fazla/, "uzun formül reddedilir");

// --- puan: ingest ile, sonradan, onizleme, kaldirma ---
const osb = [
  { team: 6014, country: "Türkiye", city: "Istanbul", osb_sayisi: 9, sanayi_sayisi: 4, osb_adlari: "A OSB; B OSB; A OSB; C OSB" },
  { team: 5993, country: "Türkiye", city: "Bakirkoy", osb_sayisi: 0, sanayi_sayisi: 0, osb_adlari: "" },
  { team: 6232, country: "Türkiye", city: "Ankara", osb_sayisi: 3, sanayi_sayisi: 2, osb_adlari: "X; Y" },
];
await throwsAsync(() => H.ingest({ title: "OSB Bölge", data: osb, score: { formula: "osb*2" } }, "t"), /bilinmeyen sütun: osb/, "formülde bilinmeyen sütun hata (yazmadan)");
ok(!STORE["hub/data/osb-bolge.json"], "hatalı puan hiçbir şey yazmaz");
const oi = await H.ingest({ title: "OSB Bölge", data: osb, score: { label: "Sanayi puanı", formula: "osb_sayisi*2 + sanayi_sayisi + count(osb_adlari)" } }, "t");
ok(oi.scores && oi.scores[0].name === "sanayi_puani" && oi.scores[0].stats.max === 25 && oi.scores[0].stats.min === 0, "ingest ile puan", oi.scores);
let tdo = (await H.teamData({ number: 6014, city: "Istanbul", country: "Turkey" })).find((x) => x.dataset === "osb-bolge");
ok(tdo && tdo.scores[0].value === 100 && tdo.scores[0].rank === 1 && tdo.scores[0].percentile === 100 && tdo.scores[0].formula, "takım verisinde puan (0-100, sıra, yüzdelik)", tdo && tdo.scores);
tdo = (await H.teamData({ number: 6232 })).find((x) => x.dataset === "osb-bolge");
ok(tdo && tdo.scores[0].value === 40 && tdo.scores[0].rank === 2, "orta takım minmax 40", tdo && tdo.scores);
const ex = await H.execCommand("osb_bolge", { sort: "sanayi_puani", order: "asc" });
ok(ex.rows.map((r) => r.team).join(",") === "5993,6232,6014" && ex.rows[2].sanayi_puani === 100 && ex.scores[0].label === "Sanayi puanı", "komutta puan sütunu + sort", ex.rows);
await throwsAsync(() => H.execCommand("osb_bolge", { sort: "yok" }), /sort/, "bilinmeyen sort hata");
const dry = await H.setScore("osb-bolge", { formula: "ratio(sanayi_sayisi, osb_sayisi)", label: "Oran", scale: "raw" }, "t", { dry: true });
ok(dry.dry_run && dry.scores[0].top[0].oran === 0.67 && dry.scores[0].top[0].team === 6232 && dry.columns.includes("osb_sayisi"), "önizleme (kaydetmez)", dry.scores);
ok(STORE["hub/data/osb-bolge.json"].scores[0].name === "sanayi_puani", "önizleme kaydı değiştirmez");
const set2 = await H.setScore("osb-bolge", [{ formula: "osb_sayisi", label: "OSB", scale: "percentile" }, { formula: "sanayi_sayisi", name: "az_sanayi", higher_is: "worse" }], "t");
tdo = (await H.teamData({ number: 5993 })).find((x) => x.dataset === "osb-bolge");
ok(set2.scores.length === 2 && tdo.scores[0].value === 0 && tdo.scores[1].name === "az_sanayi" && tdo.scores[1].value === 100 && tdo.scores[1].rank === 1, "sonradan puan: yüzdelik + düşük iyi", tdo && tdo.scores);
await H.ingest({ title: "OSB Bölge", data: osb.slice(0, 2) }, "t");
ok(STORE["hub/data/osb-bolge.json"].scores.length === 2 && STORE["hub/data/osb-bolge.json"].scores[0].stats.n === 2, "yeniden gönderimde puan korunur ve yeniden hesaplanır");
const rm = await H.setScore("osb-bolge", null, "t");
ok(rm.removed && !(STORE["hub/data/osb-bolge.json"].scores || []).length, "puan kaldırma");
await throwsAsync(() => H.setScore("yok-boyle", { formula: "1" }, "t"), /Veri kümesi yok/, "olmayan veri kümesi");

// --- Markdown dosyasi: on ayar + tablo -> veri kumesi + puan ---
const mdFile = "---\ntitle: Bölge Fabrikaları\nattach: team\nyil: 2025\npuan: fabrika * 10\npuan_adi: Fabrika puanı\npuan_olcek: raw\n---\n\nTakım bölgelerindeki fabrika sayısı.\n\n## Tablo\n| team | fabrika | adlar |\n|---|---|---|\n| 6014 | 3 | F1; F2; F3 |\n| 5993 | 1 | F9 |\n";
const mi = await H.ingest({ content: mdFile }, "t");
ok(mi.slug === "bolge-fabrikalari" && mi.rows === 2 && mi.attach && mi.attach.by === "team" && mi.attach.year === 2025 && mi.scores[0].label === "Fabrika puanı", "md: ön ayar, tablo veri kümesi, bağlama, puan", mi);
tdo = (await H.teamData({ number: 6014 })).find((x) => x.dataset === "bolge-fabrikalari");
ok(tdo && tdo.scores[0].value === 30 && tdo.values.find((x) => x.key === "fabrika").value === 3, "md tablosu sayıları sayı olur, puan ham değer", tdo);
const mdBlock = "# Blok Puan\n\n| team | a |\n|---|---|\n| 1 | 5 |\n| 2 | 7 |\n\n```puan\n{\"formula\": \"a\", \"label\": \"A puanı\", \"scale\": \"minmax\"}\n```\n";
const mb = await H.ingest({ content: mdBlock }, "t");
ok(mb.scores && mb.scores[0].name === "a_puani" && STORE["hub/data/blok-puan.json"].scores[0].values[1][1] === 100, "md: ```puan JSON bloğu", mb);
const exp = (await H.fetchWiki("bolge-fabrikalari", { live: false })).page;
ok(/^---\ntitle: Bölge Fabrikaları\nslug: bolge-fabrikalari\npuan: fabrika \* 10/.test(exp.markdown) && /\| team \| fabrika \| adlar \| fabrika_puani \|/.test(exp.markdown) && /\| 6014 \| 3 \| F1; F2; F3 \| 30 \|/.test(exp.markdown) && exp.markdown_url === "/api/v1/wiki/fetch/bolge-fabrikalari?format=md", "md dışa aktarma (puan sütunuyla)", exp.markdown);
const back = await H.ingest({ content: exp.markdown }, "t");
ok(back.rows === 2 && !STORE["hub/data/bolge-fabrikalari.json"].columns.includes("fabrika_puani") && back.scores[0].stats.max === 30, "dışa aktarılan md geri gönderilebilir (puan sütunu atılır)", STORE["hub/data/bolge-fabrikalari.json"].columns);
{ const u = H.compile({ title: "Uzun", data: [{ a: 1, b: "x;y;z;t;u" }] }).item.sections[0].text; ok(u === "• A: 1 · B: x; y; z … (+2)", "sayfada uzun liste kısaltılır", u); }

// --- REST: puan ve md ---
v = await call1("GET", "score/osb-bolge", { formula: "osb_sayisi + 1" });
ok(v.code === 200 && v.json.dry_run && v.json.scores[0].stats.max === 10, "GET /api/v1/score önizleme", v);
v = await call1("POST", "score/osb-bolge", {}, { formula: "1" });
ok(v.code === 403, "POST score anahtarsız 403", v);
{
  const res = { code: 0, h: {}, body: "", setHeader(k, x) { this.h[k] = x; }, status(c) { this.code = c; return this; }, send(b) { this.body = b; return this; } };
  await V1({ method: "GET", query: { p: "wiki/fetch/bolge-fabrikalari", format: "md" }, headers: { "x-forwarded-for": "8.8.8.8" } }, res);
  ok(res.code === 200 && /text\/markdown/.test(res.h["Content-Type"]) && /^---\ntitle: Bölge Fabrikaları/.test(res.body), "GET ?format=md Markdown dosyası", res);
}

// --- repodaki varsayilan puan (api/_data/hub-scores.json) ---
await H.ingest({ title: "Bölge OSB ve Sanayi Kayıtları", data: osb }, "t");
ok(STORE["hub/data/bolge-osb-ve-sanayi-kayitlari.json"].scores === undefined, "varsayılan puan depoya yazılmaz");
tdo = (await H.teamData({ number: 6014 })).find((x) => x.dataset === "bolge-osb-ve-sanayi-kayitlari");
ok(tdo && tdo.scores[0].label === "Sanayi puanı" && tdo.scores[0].value === 100, "varsayılan puan okuma anında uygulanır", tdo && tdo.scores);
ok(tdo.values[0].label === "Tahmini OSB sayısı" && !tdo.values.some((x) => x.key === "osb_adlari" || x.key === "city"), "repodaki ad ve alan ayarı", tdo.values);
await H.ingest({ title: "Bölge OSB ve Sanayi Kayıtları", data: [{ team: 1, country: "Türkiye", state: "Ankara", city: "Ankara", osb_sayisi: 10, sanayi_sayisi: 0, osb_adlari: "Ostim OSB; Ostim OSB Camii; OSB Cad.; İvedik Organize Sanayi Bölgesi; OSB Metro Durağı", sanayi_adlari: "" }] }, "t");
tdo = (await H.teamData({ number: 77777, city: "Ankara", state: "Ankara", country: "Turkey" })).find((x) => x.dataset === "bolge-osb-ve-sanayi-kayitlari");
ok(tdo && tdo.scope === "city" && tdo.values.find((x) => x.key === "osb_tahmini").value === 4 && tdo.values.find((x) => x.key === "osb_listesi").value === "Ostim OSB; İvedik Organize Sanayi Bölgesi", "çöp kayıt ayıklama, tahmin ve şehir yedeği", tdo);
ok(!(await H.teamData({ number: 77777, city: "Ankara", state: "Ankara", country: "Turkey" })).some((x) => x.dataset === "ornek-takimlar"), "takıma özel veride şehir yedeği yok");
await H.setScore("bolge-osb-ve-sanayi-kayitlari", null, "t");
tdo = (await H.teamData({ number: 1 })).find((x) => x.dataset === "bolge-osb-ve-sanayi-kayitlari");
ok(tdo && !tdo.scores.length, "kaldırılan puan varsayılanla geri gelmez", tdo && tdo.scores);

console.log(`hub: ${pass} geçti, ${fail} kaldı`);
if (fail) process.exit(1);
