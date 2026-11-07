// Coklu takim uctan uca testi: siteyi (index.html) Firebase emulatorune baglayip gercek fonksiyonlari calistirir.
// Calistirma (Java gerekir):  cd tests && npm run e2e
import { createRequire } from 'module';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import http from 'http';
import fs from 'fs';
import path from 'path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const FB = path.join(ROOT, 'tests/node_modules/firebase');
const PROJECT = 'bumpermediaapi';

const env = await initializeTestEnvironment({
  projectId: PROJECT,
  firestore: { host: '127.0.0.1', port: 8085, rules: fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8') },
});
const seed = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const read = async (p) => { let v = null; await seed(async (d) => { const s = await getDoc(doc(d, p)); v = s.exists() ? s.data() : null; }); return v; };

// Auth emulatorunde kullanici olustur (e-posta dogrulanmis).
async function mkUser(email) {
  const base = 'http://127.0.0.1:9099';
  const r = await fetch(`${base}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'Sifre-12345', returnSecureToken: true }) }).then((r) => r.json());
  await fetch(`${base}/emulator/v1/projects/${PROJECT}/accounts/${r.localId}`, { method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ emailVerified: true }) }).catch(() => {});
  await fetch(`${base}/identitytoolkit.googleapis.com/v1/accounts:update?key=x`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ localId: r.localId, emailVerified: true }) });
  return r.localId;
}

const CAP = await mkUser('kaptan@test.dev');
const MEM = await mkUser('uye@test.dev');
const C2 = await mkUser('kaptan2@test.dev');

await seed(async (d) => {
  // Eski sistem kaptani: sadece profilinde takim var, uyelik belgesi yok.
  await setDoc(doc(d, `users/${CAP}/profile/main`), { teamCode: 'T1', role: 'Kaptan', displayName: 'Kaptan' });
  await setDoc(doc(d, 'discover_profiles/T1'), { name: 'Alpha', active: true });
  await setDoc(doc(d, 'discover_profiles/T2'), { name: 'Beta', active: true });
  // Uye, Beta takiminda zaten uye (yeni sistem).
  await setDoc(doc(d, `teams/T2/members/${C2}`), { role: 'Kaptan' });
  await setDoc(doc(d, `teams/T2/members/${MEM}`), { role: 'Üye' });
  await setDoc(doc(d, `users/${MEM}/teams/T2`), { role: 'Üye', teamName: 'Beta' });
  // Uyenin Alpha'ya katilma istegi
  await setDoc(doc(d, 'team_join_requests/jr1'), { uid: MEM, teamCode: 'T1', status: 'pending', name: 'Uye', email: 'uye@test.dev' });
});

// Siteyi sun; Firebase SDK'yi yerelden ver.
const srv = http.createServer((q, r) => {
  const p = q.url.split('?')[0];
  if (p === '/' || p === '/index.html') { r.setHeader('Content-Type', 'text/html'); return fs.createReadStream(path.join(ROOT, 'index.html')).pipe(r); }
  r.statusCode = 404; r.end();
}).listen(8769);

const browser = await chromium.launch();
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('✓', name); } else { fail++; console.log('✗', name, extra); } };

async function openAs(email) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('  [sayfa hatası]', e.message.slice(0, 160)));
  await page.route('**/*', (route) => {
    const u = route.request().url();
    const m = u.match(/gstatic\.com\/firebasejs\/[^/]+\/(firebase-[a-z-]+\.js)/);
    if (m && fs.existsSync(path.join(FB, m[1]))) return route.fulfill({ path: path.join(FB, m[1]), contentType: 'application/javascript' });
    if (u.startsWith('http://localhost:8769/') || u.startsWith('http://127.0.0.1:')) return route.continue();
    return route.abort();
  });
  await page.goto('http://localhost:8769/');
  await page.evaluate(async ({ email }) => {
    await loadFirebaseSDK();
    if (!firebase.apps.length) firebase.initializeApp(FB_CONFIG);
    firebase.firestore().useEmulator('127.0.0.1', 8085);
    firebase.auth().useEmulator('http://127.0.0.1:9099', { disableWarnings: true });
    await initFB();
    try { localStorage.setItem('bm_sess', '1'); } catch (e) {}
    await firebase.auth().signInWithEmailAndPassword(email, 'Sifre-12345');
  }, { email });
  await page.waitForFunction(() => window.currentUID || (typeof currentUID !== 'undefined' && currentUID), null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => loadMyTeamCode());
  return page;
}

// 1) Eski kaptan girer -> uyelik belgesi olusur
const pc = await openAs('kaptan@test.dev');
let m = await read(`teams/T1/members/${CAP}`);
ok('eski kaptan girişte yeni yapıya taşındı', m && m.role === 'Kaptan', JSON.stringify(m));
ok('kaptan arayüzde yönetici sayılıyor', await pc.evaluate(() => isTeamManager()));

// 2) Kaptan katilma istegini kabul eder
await pc.evaluate((u) => acceptJoinRequest('jr1', u, 'T1'), MEM);
m = await read(`teams/T1/members/${MEM}`);
ok('kabul edilen üyenin üyelik belgesi oluştu', m && m.role === 'Üye', JSON.stringify(m));
const mir = await read(`users/${MEM}/teams/T1`);
ok('üyenin "takımlarım" listesine eklendi', mir && mir.teamName === 'Alpha', JSON.stringify(mir));
ok('katılma isteği kapandı', (await read('team_join_requests/jr1'))?.status === 'active');

// 3) Uye girer (profili yok) -> ilk takimi aktif olur
const pm = await openAs('uye@test.dev');
let prof = await read(`users/${MEM}/profile/main`);
ok('üyenin aktif takımı ayarlandı', prof && ['T1', 'T2'].includes(prof.teamCode), JSON.stringify(prof));
const teams = await pm.evaluate(() => bmMyTeams().then((a) => a.map((x) => x.code + ':' + x.name).sort().join(',')));
ok('üye iki takımını da görüyor', teams === 'T1:Alpha,T2:Beta', teams);

// 4) Takim degistir
const target = prof.teamCode === 'T1' ? 'T2' : 'T1';
await pm.evaluate((t) => bmSwitchTeam(t), target);
prof = await read(`users/${MEM}/profile/main`);
ok('üye takım değiştirdi', prof.teamCode === target && prof.role === 'Üye', JSON.stringify(prof));
const html = await pm.evaluate(() => bmTeamSwitchHtml());
ok('takım seçici iki takımı listeliyor', /Alpha/.test(html) && /Beta/.test(html) && /<select/.test(html));
ok('Takım kur / katıl düğmesi var', /Takım kur \/ katıl/.test(html));

// 5) Kaptan uyenin Alpha rolunu degistirir
await pc.evaluate(async () => { await loadTeamMembersSimple(); });
const members = await pc.evaluate(() => teamMembers.map((x) => x.uid));
ok('kaptan üye listesinde yeni üyeyi görüyor', members.includes(MEM), JSON.stringify(members));
await pc.evaluate((u) => changeMemberRoleNew(u, 'Mentör'), MEM);
m = await read(`teams/T1/members/${MEM}`);
ok('kaptan üyenin rolünü değiştirdi', m.role === 'Mentör', JSON.stringify(m));

// 6) Kaptan, sadece uye oldugu takimda yonetici degil
await seed(async (d) => { await setDoc(doc(d, `teams/T2/members/${CAP}`), { role: 'Üye' }); await setDoc(doc(d, `users/${CAP}/teams/T2`), { role: 'Üye', teamName: 'Beta' }); });
await pc.evaluate(() => bmSwitchTeam('T2'));
ok('ikinci takımda yönetici sayılmıyor', !(await pc.evaluate(() => isTeamManager())));
await pc.evaluate(() => bmSwitchTeam('T1'));
ok('ilk takıma dönünce yine kaptan', await pc.evaluate(() => isTeamManager()));

// 7) Uye Beta'dan ayrilir
await pm.evaluate(() => bmSwitchTeam('T2'));
await pm.evaluate(() => { window.showConfirmModal = (msg, fn) => fn(); });
await pm.evaluate(() => loadTeamMembersSimple().then(() => bmLeaveTeam()));
await pm.waitForTimeout(1500);
ok('üye takımdan ayrıldı (üyelik silindi)', !(await read(`teams/T2/members/${MEM}`)));
prof = await read(`users/${MEM}/profile/main`);
ok('ayrılınca diğer takımı (Alpha) aktif oldu', prof.teamCode === 'T1', JSON.stringify(prof));

console.log(`\n${pass} geçti, ${fail} kaldı`);
await browser.close(); srv.close(); await env.cleanup();
process.exit(fail ? 1 : 0);
