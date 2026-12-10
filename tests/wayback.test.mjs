// Wayback/logo/wiki yardimcilari: sahte fetch ile
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const WB = require("../api/_wayback.js");
const LLM = require("../api/_llm.js");

test("llm: model verilmezse undefined model denenmez", () => {
  const steps = LLM.plan(undefined, { AI_PROVIDER_ORDER: "groq" });
  process.env.GROQ_API_KEY = "x";
  const s2 = LLM.plan(undefined);
  delete process.env.GROQ_API_KEY;
  assert.ok(s2.length > 0 && s2.every((s) => s.model));
  assert.equal(steps.length, 0);
});

test("wayback: kayit listesi ve kayittan veri", async () => {
  const real = global.fetch;
  global.fetch = async (u) => {
    u = String(u);
    if (u.includes("/cdx/")) return new Response(JSON.stringify([["timestamp", "original", "statuscode"], ["20190101000000", "http://ex-team.org/", "200"], ["20240301000000", "http://ex-team.org/", "200"]]), { status: 200 });
    if (u.includes("id_/")) return new Response('<html><title>Team 9999</title><img src="/logo.png" class="logo"><a href="https://instagram.com/team9999">ig</a> team 9999 info@ex-team.org</html>', { status: 200, headers: { "content-type": "text/html" } });
    return new Response("", { status: 404 });
  };
  try {
    const l = await WB.snapshots("https://ex-team.org");
    assert.equal(l.count, 2);
    assert.equal(l.snapshots[0].ts, "20240301000000");
    const again = await WB.snapshots("https://ex-team.org");
    assert.equal(again.count, 2);
    const d = await WB.snapshot("https://ex-team.org", "20190101000000", 9999);
    assert.equal(d.ok, true);
    assert.equal(d.title, "Team 9999");
    assert.match(d.social.instagram, /team9999/);
    assert.ok(d.email.includes("info@ex-team.org"));
    assert.match(d.logo, /^https:\/\/web\.archive\.org\/web\/20190101000000im_\//);
    assert.equal((await WB.snapshot("https://ex-team.org", "abc", 1)).ok, false);
    assert.equal((await WB.snapshots("http://127.0.0.1")).snapshots.length, 0);
  } finally { global.fetch = real; }
});

test("logo: arsiv logosu dogrudan, olmayan icin onbellekli null", async () => {
  assert.equal(await WB.logoFor({ number: 1, logo: "/team-media/1/logo.webp" }), "/team-media/1/logo.webp");
  const real = global.fetch; global.fetch = async () => new Response("", { status: 404 });
  try { assert.equal(await WB.logoFor({ number: 99123 }), null); assert.equal(await WB.logoFor({ number: 99123 }), null); } finally { global.fetch = real; }
});
