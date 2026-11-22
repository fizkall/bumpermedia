// Bumper Media OAuth 2.1 yetkilendirme sunucusu (girisli MCP baglayicisi /mcp/team icin).
//   GET  /.well-known/oauth-authorization-server     -> ?op=meta   (RFC 8414)
//   GET  /.well-known/oauth-protected-resource[/..]  -> ?op=prm    (RFC 9728)
//   POST /oauth/register                             -> ?op=register (RFC 7591, dinamik istemci kaydi)
//   GET  /oauth/authorize                            -> oauth-authorize.html (Bumper girisi + onay)
//   POST /api/oauth?op=authorize                     (onay sayfasindan) yetki kodu uretir
//   POST /oauth/token                                -> ?op=token (authorization_code + PKCE S256, refresh_token)
//   POST /oauth/revoke                               -> ?op=revoke
// Kimlik: Firebase Auth. Erisim jetonu kullanici adina Firestore'u okur; Firestore kurallari aynen uygulanir.
"use strict";

const { verifyIdToken } = require("./_auth");
const S = require("./_oauthstore");

const ISSUER = "https://bumpermedia.online";
const RESOURCE = ISSUER + "/mcp/team";
const SCOPE = "team:read";
const CODE_TTL = 300, AT_TTL = 3600, RT_TTL = 30 * 86400;
const PAGE_ORIGINS = [/^https:\/\/(www\.)?bumpermedia\.online$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];

// Izin verilen yonlendirme adresleri: Claude ve yerel gelistirme (MCP Inspector, Claude Code)
function redirectOk(u) {
  let x; try { x = new URL(u); } catch (e) { return false; }
  if (x.hash) return false;
  if (x.protocol === "https:" && ["claude.ai", "claude.com"].includes(x.hostname) && x.pathname === "/api/mcp/auth_callback") return true;
  if (x.protocol === "http:" && ["localhost", "127.0.0.1"].includes(x.hostname)) return true;
  return false;
}

function send(res, status, obj, extra) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  for (const [k, v] of Object.entries(extra || {})) res.setHeader(k, v);
  res.end(JSON.stringify(obj));
}
const oerr = (res, status, error, desc) => send(res, status, { error, error_description: desc });

async function readBody(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  let text = typeof req.body === "string" ? req.body : Buffer.isBuffer(req.body) ? req.body.toString("utf8") : null;
  if (text == null) {
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 32768) throw new Error("too_large"); chunks.push(c); }
    text = Buffer.concat(chunks).toString("utf8");
  }
  const ct = String(req.headers["content-type"] || "");
  if (/application\/x-www-form-urlencoded/i.test(ct)) return Object.fromEntries(new URLSearchParams(text));
  return text ? JSON.parse(text) : {};
}

const hits = new Map();
function limited(k, max) {
  const now = Date.now();
  if (hits.size > 10000) for (const [x, v] of hits) if (now - v.t > 60000) hits.delete(x);
  const h = hits.get(k);
  if (!h || now - h.t > 60000) { hits.set(k, { t: now, c: 1 }); return false; }
  return ++h.c > max;
}

const metadata = () => ({
  issuer: ISSUER,
  authorization_endpoint: ISSUER + "/oauth/authorize",
  token_endpoint: ISSUER + "/oauth/token",
  registration_endpoint: ISSUER + "/oauth/register",
  revocation_endpoint: ISSUER + "/oauth/revoke",
  response_types_supported: ["code"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["none"],
  revocation_endpoint_auth_methods_supported: ["none"],
  scopes_supported: [SCOPE],
  service_documentation: ISSUER + "/",
});
const protectedResource = () => ({
  resource: RESOURCE,
  authorization_servers: [ISSUER],
  scopes_supported: [SCOPE],
  bearer_methods_supported: ["header"],
  resource_name: "Bumper Media takım verisi",
  resource_documentation: ISSUER + "/",
});

async function getClient(id) {
  if (!/^bmc_[A-Za-z0-9_-]{20,64}$/.test(String(id || ""))) return null;
  return S.getJson("oauth/clients/" + id + ".json");
}

async function issueTokens(base) {
  const at = "bmat_" + S.rand(32), rt = "bmrt_" + S.rand(32);
  const now = Math.floor(Date.now() / 1000);
  await Promise.all([
    S.putJson("oauth/at/" + S.sha(at) + ".json", Object.assign({}, base, { exp: now + AT_TTL })),
    S.putJson("oauth/rt/" + S.sha(rt) + ".json", Object.assign({}, base, { exp: now + RT_TTL })),
  ]);
  return { access_token: at, token_type: "Bearer", expires_in: AT_TTL, refresh_token: rt, scope: base.scope };
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Mcp-Protocol-Version");
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
  const op = String((req.query && req.query.op) || "");
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "x";

  try {
    if (op === "meta") return send(res, 200, metadata(), { "Cache-Control": "public, max-age=3600" });
    if (op === "prm") return send(res, 200, protectedResource(), { "Cache-Control": "public, max-age=3600" });

    // Onay sayfasi icin istemci bilgisi
    if (op === "client" && req.method === "GET") {
      const c = await getClient(req.query.client_id);
      const ru = String(req.query.redirect_uri || "");
      if (!c) return oerr(res, 400, "invalid_client", "Bilinmeyen istemci");
      if (!c.redirect_uris.includes(ru)) return oerr(res, 400, "invalid_request", "Yönlendirme adresi bu istemciye kayıtlı değil");
      return send(res, 200, { client_name: c.client_name, redirect_host: new URL(ru).host });
    }

    if (req.method !== "POST") return oerr(res, 405, "invalid_request", "Desteklenmeyen istek");
    if (limited(op + ":" + ip, op === "token" ? 60 : 20)) return oerr(res, 429, "temporarily_unavailable", "Çok fazla istek");
    let body;
    try { body = await readBody(req); } catch (e) { return oerr(res, 400, "invalid_request", "Gövde çözümlenemedi"); }

    // ---- Dinamik istemci kaydi (RFC 7591) ----
    if (op === "register") {
      const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String) : [];
      if (!uris.length || uris.length > 5 || !uris.every(redirectOk)) return send(res, 400, { error: "invalid_redirect_uri", error_description: "Yönlendirme adresi izinli değil (Claude ya da localhost olmalı)" });
      const authm = body.token_endpoint_auth_method || "none";
      if (authm !== "none") return send(res, 400, { error: "invalid_client_metadata", error_description: "Sadece açık istemciler (token_endpoint_auth_method=none) desteklenir" });
      const c = {
        client_id: "bmc_" + S.rand(24),
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_name: String(body.client_name || "MCP istemcisi").slice(0, 80),
        redirect_uris: uris,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        scope: SCOPE,
      };
      await S.putJson("oauth/clients/" + c.client_id + ".json", c);
      return send(res, 201, c);
    }

    // ---- Onay sayfasindan: yetki kodu uret ----
    if (op === "authorize") {
      const origin = String(req.headers.origin || "");
      if (!PAGE_ORIGINS.some((re) => re.test(origin))) return oerr(res, 403, "access_denied", "İzin verilmeyen kaynak");
      const c = await getClient(body.client_id);
      if (!c) return oerr(res, 400, "invalid_client", "Bilinmeyen istemci");
      const ru = String(body.redirect_uri || "");
      if (!c.redirect_uris.includes(ru)) return oerr(res, 400, "invalid_request", "Yönlendirme adresi kayıtlı değil");
      if (body.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(String(body.code_challenge || ""))) return oerr(res, 400, "invalid_request", "PKCE (S256) gerekli");
      if (body.resource && String(body.resource).replace(/\/$/, "") !== RESOURCE) return oerr(res, 400, "invalid_target", "Bilinmeyen kaynak");
      let user;
      try { user = await verifyIdToken(String(body.id_token || "")); } catch (e) { return oerr(res, 401, "access_denied", "Giriş doğrulanamadı, tekrar giriş yap"); }
      const frt = String(body.refresh_token || "");
      if (frt.length < 20 || frt.length > 4096) return oerr(res, 400, "invalid_request", "Oturum bilgisi eksik");
      const code = "bmcode_" + S.rand(32);
      await S.putJson("oauth/codes/" + S.sha(code) + ".json", {
        uid: user.sub, cid: c.client_id, ru, cc: body.code_challenge, scope: SCOPE,
        frt: S.seal(frt), exp: Math.floor(Date.now() / 1000) + CODE_TTL,
      });
      const u = new URL(ru);
      u.searchParams.set("code", code);
      if (body.state) u.searchParams.set("state", String(body.state));
      u.searchParams.set("iss", ISSUER);
      return send(res, 200, { redirect: u.toString() });
    }

    // ---- Jeton ucu ----
    if (op === "token") {
      const gt = String(body.grant_type || "");
      const now = Math.floor(Date.now() / 1000);
      if (gt === "authorization_code") {
        const code = String(body.code || "");
        if (!/^bmcode_[A-Za-z0-9_-]{30,64}$/.test(code)) return oerr(res, 400, "invalid_grant", "Geçersiz kod");
        const path = "oauth/codes/" + S.sha(code) + ".json";
        const rec = await S.getJson(path);
        if (!rec || rec.used || rec.exp < now) return oerr(res, 400, "invalid_grant", "Kod geçersiz ya da süresi dolmuş");
        await S.delPath(path);
        if (body.client_id && body.client_id !== rec.cid) return oerr(res, 400, "invalid_grant", "Kod bu istemciye ait değil");
        if (body.redirect_uri && body.redirect_uri !== rec.ru) return oerr(res, 400, "invalid_grant", "Yönlendirme adresi eşleşmiyor");
        const v = String(body.code_verifier || "");
        if (!/^[A-Za-z0-9._~-]{43,128}$/.test(v) || require("crypto").createHash("sha256").update(v).digest("base64url") !== rec.cc) return oerr(res, 400, "invalid_grant", "PKCE doğrulaması başarısız");
        return send(res, 200, await issueTokens({ uid: rec.uid, cid: rec.cid, scope: rec.scope, frt: rec.frt }));
      }
      if (gt === "refresh_token") {
        const rt = String(body.refresh_token || "");
        if (!/^bmrt_[A-Za-z0-9_-]{30,64}$/.test(rt)) return oerr(res, 400, "invalid_grant", "Geçersiz yenileme jetonu");
        const path = "oauth/rt/" + S.sha(rt) + ".json";
        const rec = await S.getJson(path);
        if (!rec || rec.exp < now) return oerr(res, 400, "invalid_grant", "Yenileme jetonu geçersiz ya da süresi dolmuş");
        if (body.client_id && body.client_id !== rec.cid) return oerr(res, 400, "invalid_grant", "Jeton bu istemciye ait değil");
        await S.delPath(path); // her kullanimda yenilenir
        return send(res, 200, await issueTokens({ uid: rec.uid, cid: rec.cid, scope: rec.scope, frt: rec.frt }));
      }
      return oerr(res, 400, "unsupported_grant_type", "Desteklenmeyen grant_type");
    }

    // ---- Iptal (RFC 7009): her zaman 200 ----
    if (op === "revoke") {
      const t = String(body.token || "");
      if (/^bmat_/.test(t)) await S.delPath("oauth/at/" + S.sha(t) + ".json");
      if (/^bmrt_/.test(t)) await S.delPath("oauth/rt/" + S.sha(t) + ".json");
      return send(res, 200, {});
    }

    return oerr(res, 404, "invalid_request", "Bilinmeyen işlem");
  } catch (e) {
    console.error("[oauth] " + op + ": " + (e && e.message));
    return oerr(res, 500, "server_error", "Sunucu hatası");
  }
};

module.exports.RESOURCE = RESOURCE;
module.exports.SCOPE = SCOPE;
