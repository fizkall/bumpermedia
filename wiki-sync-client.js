/* Bumper Media Wiki Sync Client
 * Wiki sayfalarinin canli veriyi API (ya da MCP) uzerinden cekip sayfaya basmasi icin istemci.
 *
 * Tarayici: <div data-bm-wiki="slug"></div> + <script src="https://bumpermedia.online/wiki-sync-client.js" defer></script>
 *   -> GET /api/v1/wiki/fetch/<slug> sonucundaki canli komut verisini tablo olarak basar (60 sn'de bir yeniler).
 *   data-bm-refresh="0" yenilemeyi kapatir; data-bm-limit="50" satir sayisi.
 * Node / arka plan servisi:
 *   const { BumperWikiSync } = require("./wiki-sync-client.js");
 *   const c = new BumperWikiSync();                        // varsayilan: https://bumpermedia.online
 *   await c.fetchPage("ornek-takimlar");                   // REST
 *   await c.run("ornek_takimlar", { country: "Türkiye" });  // REST komut
 *   await c.mcp("bumper_read_wiki", { slug: "ornek-takimlar" }); // MCP JSON-RPC (ayni veri)
 *   await c.ingest({ title, content | data }, process.env.BUMPER_MEDIA_API_KEY); // yazma (yonetici anahtari)
 * Okuma anahtarsizdir; yazma yalnizca yonetici bm_ anahtariyla calisir (anahtari tarayiciya koyma).
 */
(function (root) {
  "use strict";
  var DEFAULT_BASE = "https://bumpermedia.online";

  function BumperWikiSync(opts) {
    opts = opts || {};
    this.base = String(opts.base || (typeof location !== "undefined" && /bumpermedia\.online$/.test(location.hostname) ? location.origin : DEFAULT_BASE)).replace(/\/+$/, "");
    this.timeoutMs = opts.timeoutMs || 15000;
  }
  BumperWikiSync.prototype._req = function (path, init) {
    var ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var t = ctl ? setTimeout(function () { ctl.abort(); }, this.timeoutMs) : null;
    init = init || {};
    if (ctl) init.signal = ctl.signal;
    return fetch(this.base + path, init).then(function (r) {
      return r.text().then(function (s) {
        var j; try { j = s ? JSON.parse(s) : null; } catch (e) { j = { error: s.slice(0, 200) }; }
        if (!r.ok) { var e = new Error((j && j.error) || ("HTTP " + r.status)); e.status = r.status; e.body = j; throw e; }
        return j;
      });
    }).finally(function () { if (t) clearTimeout(t); });
  };
  BumperWikiSync.prototype.fetchPage = function (slug, opts) {
    var q = opts && opts.limit ? "?limit=" + encodeURIComponent(opts.limit) : "";
    return this._req("/api/v1/wiki/fetch/" + String(slug).split("/").map(encodeURIComponent).join("/") + q);
  };
  BumperWikiSync.prototype.commands = function () { return this._req("/api/v1/commands"); };
  BumperWikiSync.prototype.run = function (name, args) {
    var qs = Object.keys(args || {}).filter(function (k) { return args[k] != null && args[k] !== ""; })
      .map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(args[k]); }).join("&");
    return this._req("/api/v1/commands/" + encodeURIComponent(name) + (qs ? "?" + qs : ""));
  };
  // MCP (Streamable HTTP, JSON yanit): ayni okuma araclari
  BumperWikiSync.prototype.mcp = function (tool, args) {
    return this._req("/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method: "tools/call", params: { name: tool, arguments: args || {} } }) })
      .then(function (j) {
        var r = j && j.result; if (!r) throw new Error((j && j.error && j.error.message) || "MCP yanıtı yok");
        var txt = r.content && r.content[0] && r.content[0].text; var out; try { out = JSON.parse(txt); } catch (e) { out = txt; }
        if (r.isError) throw new Error(typeof out === "string" ? out : JSON.stringify(out));
        return out;
      });
  };
  BumperWikiSync.prototype._post = function (path, body, key) {
    if (!/^bm_/.test(String(key || ""))) return Promise.reject(new Error("Yönetici bm_ anahtarı gerekli (BUMPER_MEDIA_API_KEY)"));
    return this._req(path, { method: "POST", headers: { "Content-Type": "application/json", "X-BM-Auth-Key": key }, body: JSON.stringify(body) });
  };
  BumperWikiSync.prototype.ingest = function (input, key) { return this._post("/api/v1/ingest", input, key); };
  BumperWikiSync.prototype.register = function (def, key) { return this._post("/api/v1/commands/register", def, key); };

  // ---------- Tarayici: sayfaya basma (innerHTML yok; tum veri metin olarak) ----------
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = String(text); return e; }
  function cell(v) { return v == null ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v); }
  function table(rows) {
    var cols = []; rows.slice(0, 50).forEach(function (r) { Object.keys(r).forEach(function (k) { if (cols.indexOf(k) < 0 && cols.length < 12) cols.push(k); }); });
    var t = el("table", "rt"), h = el("tr"); cols.forEach(function (c) { h.appendChild(el("th", null, c)); }); t.appendChild(h);
    rows.forEach(function (r) { var tr = el("tr"); cols.forEach(function (c) { tr.appendChild(el("td", null, cell(r[c]))); }); t.appendChild(tr); });
    var w = el("div"); w.style.overflowX = "auto"; w.appendChild(t); return w;
  }
  function render(box, data) {
    box.textContent = "";
    var live = (data && data.live) || [];
    if (!live.length) { box.appendChild(el("p", "mu", "Bu sayfaya bağlı canlı komut yok.")); return; }
    live.forEach(function (x) {
      box.appendChild(el("h3", null, x.command + (x.total != null ? " (" + x.total + " kayıt)" : "")));
      if (x.error) box.appendChild(el("p", "mu", "Hata: " + x.error));
      else if (x.skipped) box.appendChild(el("p", "mu", "Parametre gerekli: " + x.api));
      else if (x.rows && x.rows.length) box.appendChild(table(x.rows));
      else if (x.result != null) box.appendChild(el("pre", null, JSON.stringify(x.result, null, 2).slice(0, 4000)));
      else box.appendChild(el("p", "mu", "Kayıt yok."));
      if (x.api) { var p = el("p", "mu"); var a = el("a", null, x.api); a.href = x.api; p.appendChild(document.createTextNode("API: ")); p.appendChild(a); box.appendChild(p); }
    });
    box.appendChild(el("p", "mu", "Güncellendi: " + new Date(data.fetchedAt || Date.now()).toLocaleTimeString("tr-TR")));
  }
  function hydrate(client) {
    var boxes = document.querySelectorAll("[data-bm-wiki]");
    Array.prototype.forEach.call(boxes, function (box) {
      var slug = box.getAttribute("data-bm-wiki"), limit = parseInt(box.getAttribute("data-bm-limit"), 10) || 20;
      var every = box.getAttribute("data-bm-refresh") === "0" ? 0 : 60000;
      var load = function () {
        client.fetchPage(slug, { limit: limit }).then(function (d) { render(box, d); })
          .catch(function () { return client.mcp("bumper_read_wiki", { slug: slug, limit: limit }).then(function (d) { render(box, d); }); })
          .catch(function (e) { box.textContent = ""; box.appendChild(el("p", "mu", "Canlı veri alınamadı: " + e.message)); });
      };
      load();
      if (every) setInterval(function () { if (!document.hidden) load(); }, every);
    });
  }

  root.BumperWikiSync = BumperWikiSync;
  if (typeof module !== "undefined" && module.exports) module.exports = { BumperWikiSync: BumperWikiSync };
  if (typeof document !== "undefined") {
    var go = function () { hydrate(new BumperWikiSync()); };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
  }
})(typeof window !== "undefined" ? window : globalThis);
