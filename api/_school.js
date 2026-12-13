// Okul verisi: her takimin okulu ve okul gostergeleri (ABD: mezuniyet orani, ogrenci profili; Turkiye: LGS taban puani).
// Veri canli istekte degil, zamanlanmis isle hazirlanip depoda tutulur:
//   school/teams.json      { updatedAt, teams: { [no]: school } }
//   school/us/<fips>.json  { at, ccdYear, gradYear, schools: [...] }   eyaletin tum liseleri (aday ve yuzdelik icin)
//   school/state.json      { states: { [fips]: { at, schools, teams, auto, review, none, error } }, lgs: {...} }
//   school/overrides.json  { [no]: { schoolId|null, at, by } }        yonetici duzeltmeleri; haftalik is bunlari ezmez
// Kural: percentile her zaman scope ile verilir (ABD: eyalet ici, Turkiye: ulke geneli). Ulkeler/eyaletler arasi karsilastirma yok.
const S = require("./_store");

const BASE = "https://educationdata.urban.org/api/v1";
const CCD_YEAR = 2022, GRAD_YEARS = [2019, 2018];
const K_TEAMS = "school/teams.json", K_STATE = "school/state.json", K_OVR = "school/overrides.json";
const kUS = (f) => "school/us/" + f + ".json";
const ATTR_US = "Urban Institute Education Data Portal (NCES CCD, EDFacts), Open Data Commons Attribution";
const ATTR_LGS = "2026 LGS taban puanları";
const WEEK = 7 * 86400e3;
const FIPS = { Alabama: 1, Alaska: 2, Arizona: 4, Arkansas: 5, California: 6, Colorado: 8, Connecticut: 9, Delaware: 10, "District of Columbia": 11, Florida: 12, Georgia: 13, Hawaii: 15, Idaho: 16, Illinois: 17, Indiana: 18, Iowa: 19, Kansas: 20, Kentucky: 21, Louisiana: 22, Maine: 23, Maryland: 24, Massachusetts: 25, Michigan: 26, Minnesota: 27, Mississippi: 28, Missouri: 29, Montana: 30, Nebraska: 31, Nevada: 32, "New Hampshire": 33, "New Jersey": 34, "New Mexico": 35, "New York": 36, "North Carolina": 37, "North Dakota": 38, Ohio: 39, Oklahoma: 40, Oregon: 41, Pennsylvania: 42, "Rhode Island": 44, "South Carolina": 45, "South Dakota": 46, Tennessee: 47, Texas: 48, Utah: 49, Vermont: 50, Virginia: 51, Washington: 53, "West Virginia": 54, Wisconsin: 55, Wyoming: 56, "Puerto Rico": 72 };
const STATUS = ["auto", "review", "manual", "none", "multi", "org", "private", "nodata"];

// ---------- eslestirme ----------
const fold = (s) => String(s || "").toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i");
const STOP = new Set(["the", "of", "and", "at", "for", "high", "school", "schools", "hs", "senior", "sr", "jr", "junior", "secondary", "public", "center", "centre", "campus", "district", "usd", "isd", "cusd", "community", "regional", "county", "jr/sr", "upper", "lower", "middle", "early", "college", "academy", "magnet", "charter", "program", "inc"]);
const ABBR = { st: "saint", mt: "mount", ft: "fort", pt: "point", hts: "heights", tech: "technical", voc: "vocational", ctr: "center", intl: "international", sci: "science", prep: "preparatory", acad: "academy", el: "el", ste: "sainte" };
function tokens(s) { return fold(s).replace(/\./g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).filter(Boolean).map((w) => ABBR[w] || w); }
function core(s) { const t = tokens(s), c = t.filter((w) => !STOP.has(w)); return c.length ? c : t; }
const same = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)));
// 0..1 ad benzerligi (Dice; takim adindaki sehir kelimesi adayda yoksa sayilmaz)
function nameScore(a, b, city) {
  let A = core(a); const B = core(b), C = new Set(tokens(city));
  if (C.size) { const A2 = A.filter((w) => !C.has(w) || B.some((x) => same(w, x))); if (A2.length) A = A2; }
  if (!A.length || !B.length) return 0;
  const hit = A.filter((w) => B.some((x) => same(w, x))).length, hitB = B.filter((x) => A.some((w) => same(w, x))).length;
  let v = (hit + hitB) / (A.length + B.length);
  // Kademe uyusmazligi (lise ~ ortaokul/junior high) cezasi
  const LV = /\b(junior|middle|elementary|intermediate|ortaokul|ilkokul)\b/, ta = tokens(a).join(" "), tb = tokens(b).join(" ");
  if (LV.test(ta) !== LV.test(tb)) v *= 0.7;
  return v;
}
// Okul disi kurum / birlesik takim / okul yok
function classifyTeam(school) {
  const s = String(school || "").trim();
  if (!s) return "none";
  const f = fold(s);
  if (/\b(home ?school(ed|ers)?|homeschool|4-h|4h club|boys (and|&) girls club|ymca|ywca|library|scouts?|makerspace|robotics (club|inc|foundation)|foundation|university|community college|museum|church|association|inc\.?$|llc)\b/.test(f) && !/\b(high|secondary|lisesi?|school)\b.*\b(high|secondary|lisesi?)\b/.test(f) && !/\bhigh school\b/.test(f)) return "org";
  const n = (f.match(/\b(high school|hs|academy|lisesi|secondary school|school)\b/g) || []).length;
  if (n >= 2 && /(&|\/|\band\b|,|;)/.test(s)) return "multi";
  return "school";
}
// Aday okullar arasinda en iyisi: guven >= 0,85 ve ikinciden en az 0,08 fark -> auto; 0,55-0,85 -> review; alti -> none
function matchTeam(team, schools) {
  const cls = classifyTeam(team.school);
  if (cls !== "school") return { status: cls, candidates: [] };
  const tc = fold(team.city).trim();
  const sc = schools.map((s) => {
    let v = nameScore(team.school, s.name, team.city);
    const cityOk = tc && fold(s.city).trim() === tc;
    v = cityOk ? Math.min(1, v + 0.1) : v * 0.85;
    return { s, v: Math.round(v * 1000) / 1000 };
  }).filter((x) => x.v > 0.3).sort((a, b) => b.v - a.v);
  const best = sc[0], second = sc.find((x) => x !== best && x.s.id !== (best && best.s.id));
  const cands = sc.slice(0, 3).map((x) => ({ id: x.s.id, name: x.s.name, city: x.s.city, confidence: x.v }));
  if (!best) return { status: "none", candidates: [] };
  const margin = best.v - (second ? second.v : 0);
  if (best.v >= 0.85 && margin >= 0.08) return { status: "auto", school: best.s, confidence: best.v, candidates: cands };
  if (best.v >= 0.55) return { status: "review", school: best.s, confidence: best.v, candidates: cands };
  return { status: "none", candidates: cands };
}
// Yuzdelik dilim: kendisinden dusuklerin + esitlerin yarisinin orani
function percentile(v, all) { if (v == null || !all.length) return null; let lo = 0, eq = 0; for (const x of all) { if (x < v) lo++; else if (x === v) eq++; } return Math.round((100 * (lo + eq / 2)) / all.length); }

// ---------- ABD: Urban Institute (NCES CCD + EDFacts) ----------
const num = (v) => (typeof v === "number" && v >= 0 ? v : null); // Urban: negatif = eksik/gizli
// Tek sayfa getir (Urban API yavas olabilir; sayfa sayfa ilerler, ilerleme depoya yazilir ve sonraki calismada kaldigi yerden surer)
async function urbanPage(url, end) {
  const r = await fetch(url, { headers: { "User-Agent": "BumperMedia/1.0 (+https://bumpermedia.online)", Accept: "application/json" }, signal: AbortSignal.timeout(Math.max(3000, Math.min(40000, end - Date.now()))) });
  if (!r.ok) { const e = new Error("Urban API HTTP " + r.status); e.status = r.status; throw e; }
  const j = await r.json();
  return { results: j.results || [], next: j.next ? String(j.next).replace(/^http:\/\//, "https://") : null };
}
const DIRF = ["ncessch", "school_name", "city_location", "lea_name", "school_type", "charter", "magnet", "enrollment", "free_or_reduced_price_lunch"];
const GRADK = ["race", "disability", "econ_disadvantaged", "lep", "homeless", "foster_care"];
async function pull(part, end) {
  while (part.url) {
    if (end - Date.now() < 5000) { const e = new Error("süre doldu"); e.partial = true; throw e; }
    let pg;
    try { pg = await urbanPage(part.url, end); }
    catch (e) { if (e.name === "TimeoutError" || e.name === "AbortError") { const x = new Error("süre doldu (sayfa)"); x.partial = true; throw x; } throw e; }
    for (const x of pg.results) {
      if (part.grad) { if (GRADK.every((k) => x[k] == null || x[k] === 99) && num(x.grad_rate_midpt) != null) part.rows.push([String(x.ncessch), x.grad_rate_midpt]); }
      else { const o = {}; for (const k of DIRF) o[k] = x[k]; part.rows.push(o); }
    }
    part.url = pg.next; part.pages = (part.pages || 0) + 1;
    if (part.pages > 80) part.url = null;
  }
  part.done = true;
}
function schoolType(x) { if (x.charter === 1) return "Charter"; if (x.magnet === 1) return "Magnet"; return { 2: "Özel eğitim", 3: "Meslek", 4: "Alternatif" }[x.school_type] || "Devlet"; }
async function fetchState(fips, end) {
  const k = "school/tmp/" + fips + ".json", gq = "&" + GRADK.map((x) => x + "=99").join("&");
  const tmp = (await readJ(k, true)) || { at: new Date().toISOString(), parts: [
    { key: "dir3", url: `${BASE}/schools/ccd/directory/${CCD_YEAR}/?fips=${fips}&school_level=3`, rows: [] },
    { key: "dir4", url: `${BASE}/schools/ccd/directory/${CCD_YEAR}/?fips=${fips}&school_level=4`, rows: [] },
    ...GRAD_YEARS.map((y) => ({ key: "grad" + y, year: y, grad: true, url: `${BASE}/schools/edfacts/grad-rates/${y}/?fips=${fips}${gq}`, rows: [] })) ] };
  try {
    for (const p of tmp.parts) {
      if (p.done) continue;
      if (p.grad && tmp.parts.some((x) => x.grad && x.done && x.rows.length)) { p.done = true; continue; } // onceki yil varsa digerine gerek yok
      try { await pull(p, end); } catch (e) { if (e.partial || !p.grad) throw e; p.done = true; p.error = String(e.message).slice(0, 80); }
    }
  } catch (e) { if (e.partial) { tmp.savedAt = new Date().toISOString(); await S.putJson(k, tmp); e.progress = true; } throw e; }
  const dir = tmp.parts.filter((p) => !p.grad).flatMap((p) => p.rows);
  const gp = tmp.parts.find((p) => p.grad && p.rows.length), gradYear = gp ? gp.year : null;
  const G = new Map((gp ? gp.rows : []).map(([id, v]) => [id, v]));
  S.del && S.del(k).catch(() => {});
  const seen = new Set(), schools = [];
  for (const x of dir) {
    const id = String(x.ncessch || ""); if (!id || seen.has(id)) continue; seen.add(id);
    const enr = num(x.enrollment), frl = num(x.free_or_reduced_price_lunch);
    schools.push({ id, name: x.school_name || "", city: x.city_location || "", district: x.lea_name || "", type: schoolType(x),
      enrollment: enr, frl: enr && frl != null ? Math.round((100 * frl) / enr) : null, grad: G.has(id) ? G.get(id) : null });
  }
  const gall = schools.map((s) => s.grad).filter((v) => v != null);
  for (const s of schools) s.pct = percentile(s.grad, gall);
  return { at: new Date().toISOString(), fips, ccdYear: CCD_YEAR, gradYear, scopeSize: gall.length, schools };
}
function usSchool(team, sch, st, match) {
  const ind = [];
  if (sch.grad != null) ind.push({ key: "grad_rate", label: "Mezuniyet oranı", value: sch.grad, unit: "%", source: "EDFacts", year: st.gradYear, percentile: sch.pct, scope: "state", scopeSize: st.scopeSize });
  if (sch.frl != null) ind.push({ key: "frl_pct", label: "Ücretsiz/indirimli öğle", value: sch.frl, unit: "%", source: "NCES CCD", year: st.ccdYear });
  return { name: sch.name, sourceName: team.school || null, country: "USA", source: "nces", id: sch.id, type: sch.type, city: sch.city, district: sch.district, enrollment: sch.enrollment,
    match, indicators: ind, attribution: ATTR_US };
}
function bare(team, status, extra) {
  return Object.assign({ name: team.school || null, sourceName: team.school || null, country: team.country || null, source: null, match: { status, at: today() }, indicators: [] }, extra || {});
}
const today = () => new Date().toISOString().slice(0, 10);
const W = () => require("./_world");

async function readJ(k, fresh) { try { return (await S.getJson(k, { fresh })) || null; } catch (e) { return null; } }
let MEM = null, MEM_AT = 0;
async function teamsData(fresh) { if (!fresh && MEM && Date.now() - MEM_AT < 300e3) return MEM; MEM = (await readJ(K_TEAMS, fresh)) || { teams: {} }; MEM.teams = MEM.teams || {}; MEM_AT = Date.now(); return MEM; }
// Uygulamadan gelen hazir okul verisi (scripts/build-school-seed.py). Depoda kaydi olan takimda depo onceliklidir.
let SEED = null;
const seedTeams = () => SEED || (SEED = (() => { try { return require("./_data/school-seed.json").teams || {}; } catch (e) { return {}; } })());
const rec = (v, n) => v.teams[n] || seedTeams()[n] || null;
async function saveTeams(v) { v.updatedAt = new Date().toISOString(); await S.putJson(K_TEAMS, v); MEM = v; MEM_AT = Date.now(); }

// Bir eyaleti isle: okullari cek, takimlari eslestir, elle duzeltmeleri uygula
async function processState(name, end, ctx) {
  const fips = FIPS[name]; if (!fips) return { state: name, error: "FIPS yok" };
  const st = await fetchState(fips, end);
  await S.putJson(kUS(fips), st);
  const byId = new Map(st.schools.map((s) => [s.id, s]));
  const teams = ctx.d.teams.filter((t) => t.country === "USA" && t.state === name);
  const cnt = { state: name, fips, schools: st.schools.length, teams: teams.length, auto: 0, review: 0, manual: 0, none: 0, multi: 0, org: 0 };
  for (const t of teams) {
    const o = ctx.ovr[t.number];
    let rec;
    if (o && o.schoolId === null) rec = bare(t, "none", { match: { status: "none", by: "yönetici", at: (o.at || "").slice(0, 10) } });
    else if (o && byId.has(String(o.schoolId))) rec = usSchool(t, byId.get(String(o.schoolId)), st, { status: "manual", confidence: 1, by: "yönetici", at: (o.at || "").slice(0, 10) });
    else {
      const m = matchTeam(t, st.schools);
      rec = m.school ? usSchool(t, m.school, st, { status: m.status, confidence: m.confidence, by: "otomatik", at: today() }) : bare(t, m.status, { country: "USA" });
    }
    cnt[rec.match.status] = (cnt[rec.match.status] || 0) + 1;
    ctx.v.teams[t.number] = rec;
  }
  return cnt;
}
// Haftalik is: en eski (ya da hic islenmemis) eyaletlerden baslar, sure bitene kadar devam eder
async function runUS(o) {
  o = o || {};
  const end = Date.now() + (o.budgetMs || 50000);
  const state = (await readJ(K_STATE, true)) || { states: {} }; state.states = state.states || {};
  // Ayni anda iki calisma ayni dosyayi ezmesin: baska bir calisma 70 sn icinde basladiysa atla
  if (state.lockAt && Date.now() - state.lockAt < 70000) return { ok: true, skipped: "başka bir çalışma sürüyor", processed: [], remaining: null };
  state.lockAt = Date.now(); state.lastStart = { at: new Date().toISOString(), by: o.by || "admin" }; await S.putJson(K_STATE, state);
  try { return await runUSInner(o, end, state); }
  catch (e) { state.lastRun = { at: new Date().toISOString(), ok: 0, error: String((e && e.message) || e).slice(0, 200), results: [] }; console.error("okul isi hata:", state.lastRun.error); return { ok: false, error: state.lastRun.error, processed: [], remaining: null }; }
  finally { state.lockAt = 0; await S.putJson(K_STATE, state).catch(() => {}); }
}
async function runUSInner(o, end, state) {
  const ovr = (await readJ(K_OVR, true)) || {};
  const t0 = Date.now();
  const d = await Promise.race([W().data(), new Promise((_, rj) => setTimeout(() => rj(new Error("takım verisi 25 sn içinde yüklenemedi")), 25000))]);
  const v = await teamsData(true);
  state.lastStart.loadMs = Date.now() - t0;
  const want = o.states && o.states.length ? o.states.map((s) => require("./_states").stateName("usa", s)).filter((s) => FIPS[s]) : Object.keys(FIPS);
  const todo = want.filter((s) => o.force || !(state.states[FIPS[s]] && Date.now() - Date.parse(state.states[FIPS[s]].at || 0) < WEEK && !state.states[FIPS[s]].error))
    .sort((a, b) => Date.parse((state.states[FIPS[a]] || {}).at || 0) - Date.parse((state.states[FIPS[b]] || {}).at || 0));
  const done = []; let progress = false;
  for (const s of todo) {
    if (end - Date.now() < 12000) break;
    try { const c = await processState(s, end - 3000, { d, ovr, v }); state.states[FIPS[s]] = Object.assign({ at: new Date().toISOString() }, c); done.push(c); }
    catch (e) { const er = { at: new Date().toISOString(), state: s, error: String(e.message || e).slice(0, 160), partial: !!e.partial }; if (e.progress) progress = true; if (!e.partial) state.states[FIPS[s]] = er; done.push(er); if (e.partial) break; }
    await saveTeams(v); await S.putJson(K_STATE, state);
  }
  const okN = done.filter((x) => !x.error).length;
  state.lastRun = { at: new Date().toISOString(), ok: okN, results: done.map((x) => x.error ? x.state + ": " + x.error : x.state + ": " + x.schools + " okul, " + x.teams + " takım") };
  await S.putJson(K_STATE, state).catch(() => {});
  console.log("okul isi:", JSON.stringify(state.lastRun));
  return { ok: true, progress: progress || okN > 0, processed: done, remaining: todo.length - done.filter((x) => !x.error).length, statesDone: Object.values(state.states).filter((x) => !x.error).length, statesTotal: Object.keys(FIPS).length };
}

// ---------- Turkiye: LGS dosyasi ----------
const pick = (o, ks) => { for (const k of ks) if (o[k] != null && o[k] !== "") return o[k]; return null; };
const fnum = (v) => { if (v == null || v === "") return null; const n = typeof v === "number" ? v : parseFloat(String(v).replace(",", ".")); return isFinite(n) ? n : null; };
function lgsRows(data) {
  let rows = Array.isArray(data) ? data : data && (data.teams || data.takimlar || data.rows || data.data);
  if (!rows && data && typeof data === "object") rows = Object.entries(data).map(([k, x]) => Object.assign({ team: k }, x));
  return (rows || []).map((x) => {
    const n = parseInt(pick(x, ["team", "takim", "takım", "team_number", "teamNumber", "no", "number"]), 10);
    return n > 0 ? { n, school: pick(x, ["okul", "school", "lgs_okul", "lgsOkul", "name", "ad"]), city: [pick(x, ["il", "city", "sehir"]), pick(x, ["ilce", "ilçe", "district"])].filter(Boolean).join(" / ") || pick(x, ["konum", "yer", "il_ilce"]),
      lo: fnum(pick(x, ["lo", "min", "en_dusuk", "enDusuk", "taban_min", "low"])), hi: fnum(pick(x, ["hi", "max", "en_yuksek", "enYuksek", "taban_max", "high", "taban", "puan"])), note: pick(x, ["not", "note", "aciklama"]), type: pick(x, ["tur", "tür", "type"]) } : null;
  }).filter(Boolean);
}
async function importLgs(data, o) {
  o = o || {};
  const rows = lgsRows(data); if (!rows.length) { const e = new Error("LGS dosyasında takım satırı bulunamadı"); e.code = 400; throw e; }
  const ovr = (await readJ(K_OVR, true)) || {};
  const his = rows.map((r) => r.hi).filter((v) => v != null);
  const v = await teamsData(true), year = o.year || 2026;
  const cnt = { rows: rows.length, withScore: his.length, private: 0, none: 0, auto: 0 };
  for (const r of rows) {
    if (ovr[r.n] && ovr[r.n].schoolId === null) { v.teams[r.n] = { name: null, country: "Turkey", source: "lgs", match: { status: "none", by: "yönetici" }, indicators: [] }; cnt.none++; continue; }
    const note = fold(r.note || "");
    let status = "auto";
    if (r.hi == null && /ozel|bilsem/.test(note)) status = "private";
    else if (r.hi == null && /bulunamad/.test(note)) status = "none";
    else if (!r.school) status = "none";
    const ind = r.hi == null ? [] : [{ key: "lgs_max", label: "LGS taban (en yüksek)", value: r.hi, source: "LGS", year, percentile: percentile(r.hi, his), scope: "country", scopeSize: his.length }]
      .concat(r.lo != null ? [{ key: "lgs_min", label: "LGS taban (en düşük)", value: r.lo, source: "LGS", year }] : []);
    v.teams[r.n] = { name: r.school || null, sourceName: r.school || null, country: "Turkey", source: "lgs", city: r.city || null, type: r.type || (status === "private" ? "Özel / BİLSEM" : "Devlet"),
      match: { status, by: "excel", at: today() }, note: r.note || undefined, indicators: ind, attribution: ATTR_LGS };
    cnt[status] = (cnt[status] || 0) + 1;
  }
  await saveTeams(v);
  const state = (await readJ(K_STATE, true)) || { states: {} }; state.lgs = Object.assign({ at: new Date().toISOString(), year }, cnt); await S.putJson(K_STATE, state);
  return Object.assign({ ok: true }, cnt);
}
async function autoLgs() { // depoda LGS yoksa repodaki dosyayi bir kez yukle
  let f; try { f = require("./_data/lgs_2026_frc_okullari.json"); } catch (e) { return null; }
  const st = await readJ(K_STATE); if (st && st.lgs) return null;
  return importLgs(f).catch(() => null);
}

// ---------- okuma ----------
async function getSchool(n, ctx) {
  n = Number(n);
  const v = (ctx && ctx.v) || (await teamsData());
  const r = rec(v, n); if (r) return r;
  const d = (ctx && ctx.d) || (await W().data());
  const t = d.byNumber.get(n); if (!t) return null;
  const cls = classifyTeam(t.school);
  if (cls === "none") return bare(t, "none");
  if (cls !== "school") return bare(t, cls);
  return bare(t, "nodata", t.country === "Canada" ? { note: "Okul verisi henüz yok" } : t.country === "USA" ? { note: "Eyalet henüz işlenmedi" } : { note: "Bu ülke için okul verisi yok" });
}
async function attach(teams) {
  const v = await teamsData(), d = await W().data();
  return Promise.all(teams.map(async (t) => Object.assign(t, { school: await getSchool(t.number, { v, d }) })));
}
const ind = (s, k) => { const x = s && (s.indicators || []).find((i) => i.key === k); return x ? x.value : null; };
// Liste filtreleri: has_school_data, school_type, min_lgs, min_grad_rate, sort=lgs_max|grad_rate
function wantsSchool(q) { return !!(q.has_school_data || q.school_type || q.min_lgs || q.min_grad_rate || /^(lgs_max|grad_rate)$/.test(String(q.sort || q.sort_by || "")) || /\bschool\b/.test(String(q.include || ""))); }
async function filterTeams(d, q, maxLimit) {
  const Wq = W();
  const base = Object.assign({}, q, { limit: 1e6, maxLimit: 1e6, offset: 0, view: "simple" }); delete base.fields; delete base.sort; if (!/^(lgs_max|grad_rate)$/.test(String(q.sort || q.sort_by || ""))) base.sort = q.sort;
  let list = Wq.query(d, base).teams;
  const v = await teamsData();
  for (const t of list) t.school = await getSchool(t.number, { v, d });
  if (q.has_school_data === "1" || q.has_school_data === true || q.has_school_data === "true") list = list.filter((t) => t.school && t.school.indicators && t.school.indicators.length);
  if (q.school_type) { const ty = String(q.school_type).split(",").map(fold); list = list.filter((t) => t.school && ty.includes(fold(t.school.type))); }
  if (q.min_lgs) list = list.filter((t) => ind(t.school, "lgs_max") >= Number(q.min_lgs));
  if (q.min_grad_rate) list = list.filter((t) => ind(t.school, "grad_rate") >= Number(q.min_grad_rate));
  const sk = String(q.sort || q.sort_by || "");
  if (sk === "lgs_max" || sk === "grad_rate") { const dir = q.order === "asc" ? 1 : -1; list.sort((a, b) => ((ind(a.school, sk) ?? -1) - (ind(b.school, sk) ?? -1)) * dir); }
  const limit = Math.min(Number(maxLimit) || 1000, Math.max(1, parseInt(q.limit, 10) || 100)), offset = Math.max(0, parseInt(q.offset, 10) || 0);
  const page = list.slice(offset, offset + limit);
  return { total: list.length, offset, limit, hasMore: offset + limit < list.length, nextOffset: offset + limit < list.length ? offset + limit : null, teams: page,
    note: "Göstergeler yalnızca aynı scope içinde karşılaştırılabilir (ABD: eyalet, Türkiye: ülke)." };
}
const median = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round(((s[m - 1] + s[m]) / 2) * 100) / 100; };
async function summary(q) {
  q = q || {};
  const d = await W().data(), v = await teamsData();
  const base = { country: q.country || "", state: q.state || "", limit: 1e6, maxLimit: 1e6, view: "simple" };
  const teams = W().query(d, base).teams;
  const by_status = {}, by_type = {}, grad = [], lgs = [];
  for (const t of teams) {
    const s = await getSchool(t.number, { v, d }); if (!s) continue;
    by_status[s.match.status] = (by_status[s.match.status] || 0) + 1;
    if (s.type) { const e = by_type[s.type] || (by_type[s.type] = { type: s.type, teams: 0 }); e.teams++; }
    const g = ind(s, "grad_rate"), l = ind(s, "lgs_max"); if (g != null) grad.push(g); if (l != null) lgs.push(l);
  }
  const st = (await readJ(K_STATE)) || { states: {} };
  const fips = q.state ? FIPS[require("./_states").stateName("usa", q.state)] : null;
  return { country: q.country || null, state: q.state || null, teams: teams.length, by_status, by_type: Object.values(by_type).sort((a, b) => b.teams - a.teams),
    with_indicators: grad.length + lgs.length,
    median: { grad_rate: median(grad), lgs_max: median(lgs) }, counts: { grad_rate: grad.length, lgs_max: lgs.length },
    scope_note: "Göstergeler yalnızca aynı scope içinde karşılaştırılabilir (ABD: eyalet, Türkiye: ülke).",
    processed: fips ? st.states[fips] || null : undefined, lgs: st.lgs || null, attribution: [ATTR_US, ATTR_LGS] };
}
async function status() { const st = (await readJ(K_STATE, true)) || { states: {} }; return { statesDone: Object.values(st.states).filter((x) => !x.error).length, statesTotal: Object.keys(FIPS).length, lastStart: st.lastStart || null, lastRun: st.lastRun || null, running: !!(st.lockAt && Date.now() - st.lockAt < 70000), states: st.states, lgs: st.lgs || null }; }

// ---------- yonetici ----------
async function review(q) {
  q = q || {};
  const d = await W().data(), v = await teamsData();
  const name = q.state ? require("./_states").stateName("usa", q.state) : null, fips = name && FIPS[name];
  const st = fips ? await readJ(kUS(fips)) : null;
  const teams = W().query(d, { country: q.country || "USA", state: q.state || "", limit: 1e6, maxLimit: 1e6, view: "simple" }).teams;
  const out = [];
  for (const t of teams) {
    const s = rec(v, t.number); if (!s || (s.match.status !== "review" && !(q.all && s.match.status === "none"))) continue;
    const full = d.byNumber.get(t.number);
    out.push({ number: t.number, name: t.name, city: t.city, school: full && full.school, current: { id: s.id || null, name: s.name, status: s.match.status, confidence: s.match.confidence ?? null },
      candidates: st ? matchTeam(full, st.schools).candidates : [] });
  }
  return { country: q.country || "USA", state: name, count: out.length, teams: out.slice(0, 500) };
}
async function setOverride(n, schoolId, who) {
  n = Number(n); if (!(n > 0)) { const e = new Error("Geçersiz takım"); e.code = 400; throw e; }
  const ovr = (await readJ(K_OVR, true)) || {};
  ovr[n] = { schoolId: schoolId == null || schoolId === "" ? null : String(schoolId), at: new Date().toISOString(), by: who || "yönetici" };
  await S.putJson(K_OVR, ovr);
  const d = await W().data(), t = d.byNumber.get(n), v = await teamsData(true);
  if (ovr[n].schoolId === null) v.teams[n] = Object.assign(t ? bare(t, "none") : { country: null, indicators: [] }, { match: { status: "none", by: "yönetici", at: today() } });
  else if (t && t.country === "USA" && FIPS[t.state]) {
    const st = await readJ(kUS(FIPS[t.state]), true), sch = st && st.schools.find((s) => s.id === ovr[n].schoolId);
    if (!sch) { const e = new Error("Okul bu eyaletin listesinde yok (eyalet henüz işlenmemiş olabilir)"); e.code = 404; throw e; }
    v.teams[n] = usSchool(t, sch, st, { status: "manual", confidence: 1, by: "yönetici", at: today() });
  } else { const e = new Error("Elle eşleştirme şimdilik yalnızca ABD okulları için"); e.code = 400; throw e; }
  await saveTeams(v);
  return { ok: true, number: n, school: v.teams[n] };
}

module.exports = { getSchool, attach, filterTeams, wantsSchool, summary, status, review, setOverride, runUS, importLgs, autoLgs, lgsRows,
  matchTeam, nameScore, classifyTeam, tokens, core, percentile, FIPS, STATUS, _mem: () => { MEM = null; }, _seed: (x) => { SEED = x; } };
