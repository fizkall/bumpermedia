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
  // Mobil uyumlu kart gorunumu: her kayit bir kart; sayilar etiket, ";" listeleri katlanir, uzun metin kisalir
  var CSS = ".bmw-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px;margin:8px 0}"
    + ".bmw-card{border:1px solid var(--ln,#ddd);border-radius:10px;padding:10px 12px;background:var(--card,transparent);min-width:0;overflow-wrap:anywhere}"
    + ".bmw-h{font-weight:700;margin:0 0 6px;display:flex;gap:6px;flex-wrap:wrap;align-items:baseline}.bmw-h a{text-decoration:none}.bmw-h .mu{font-weight:400;font-size:.85em}"
    + ".bmw-chips{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0}.bmw-chip{border:1px solid var(--ln,#ddd);border-radius:999px;padding:1px 9px;font-size:.84em;white-space:nowrap}"
    + ".bmw-chip b{font-weight:700}.bmw-sc{border-color:var(--ac,#2a7);}.bmw-bar{height:5px;border-radius:3px;background:var(--ln,#ddd);margin:2px 0 6px;overflow:hidden}.bmw-bar i{display:block;height:100%;background:var(--ac,#2a7)}"
    + ".bmw-kv{font-size:.88em;margin:4px 0}.bmw-kv>b,.bmw-kv summary{color:var(--mu,#666);font-weight:600}.bmw-kv summary{cursor:pointer}.bmw-kv ul{margin:4px 0;padding-left:18px;max-height:220px;overflow:auto}"
    + ".bmw-more{margin:6px 0}.bmw-score{border:1px solid var(--ln,#ddd);border-radius:10px;padding:10px 12px;margin:8px 0}.bmw-score code{font-size:.9em;overflow-wrap:anywhere}.bmw-score ol{margin:6px 0;padding-left:22px}";
  function style() { if (typeof document === "undefined" || document.getElementById("bmw-css")) return; var st = el("style"); st.id = "bmw-css"; st.textContent = CSS; document.head.appendChild(st); }
  function human(k) { var x = String(k).replace(/[_-]+/g, " ").trim(); return x.charAt(0).toLocaleUpperCase("tr") + x.slice(1); }
  function fold(k) { return String(k).toLocaleLowerCase("tr").replace(/ı/g, "i").replace(/ş/g, "s").replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ö/g, "o").replace(/ü/g, "u"); }
  var TEAM = ["team", "team_number", "teamnumber", "takim", "takim_no", "frc", "frc_team", "team_no"], NAME = ["name", "ad", "isim", "title", "baslik"], PLACE = ["city", "sehir", "ilce", "state", "il", "eyalet", "province", "country", "ulke"];
  function isUrl(v) { return typeof v === "string" && /^https?:\/\/[^\s]+$/i.test(v); }
  function listOf(v) { if (typeof v !== "string" || v.indexOf(";") < 0) return null; var seen = {}, out = []; v.split(/\s*;\s*/).forEach(function (x) { x = x.trim(); var k = x.toLocaleLowerCase("tr"); if (x && !seen[k]) { seen[k] = 1; out.push(x); } }); return out; }
  function link(v) { var a = el("a", null, v.replace(/^https?:\/\/(www\.)?/i, "").slice(0, 60)); a.href = v; a.rel = "nofollow noopener"; a.target = "_blank"; return a; }
  function card(r, scoreNames) {
    var c = el("div", "bmw-card"), keys = Object.keys(r), used = {};
    var tk = keys.filter(function (k) { return TEAM.indexOf(fold(k)) >= 0; })[0], nk = keys.filter(function (k) { return NAME.indexOf(fold(k)) >= 0; })[0];
    var pk = keys.filter(function (k) { return PLACE.indexOf(fold(k)) >= 0 && r[k] != null && r[k] !== ""; });
    var h = el("div", "bmw-h");
    if (tk && r[tk] != null) { var a = el("a", null, "#" + r[tk]); a.href = "/takim/" + encodeURIComponent(r[tk]); h.appendChild(a); used[tk] = 1; }
    if (nk && r[nk] != null) { h.appendChild(el("span", null, String(r[nk]))); used[nk] = 1; }
    if (pk.length) { h.appendChild(el("span", "mu", pk.map(function (k) { used[k] = 1; return r[k]; }).reverse().join(" · "))); }
    if (h.childNodes.length) c.appendChild(h);
    // puanlar once, cubukla
    scoreNames.forEach(function (n) { if (r[n] == null) return; used[n] = 1; var ch = el("div", "bmw-chips"), x = el("span", "bmw-chip bmw-sc"); x.appendChild(el("b", null, human(n) + ": " + r[n])); ch.appendChild(x); c.appendChild(ch);
      var v = Number(r[n]); if (v >= 0 && v <= 100) { var bar = el("div", "bmw-bar"), i = el("i"); i.style.width = v + "%"; bar.appendChild(i); c.appendChild(bar); } });
    var chips = el("div", "bmw-chips");
    keys.forEach(function (k) { if (used[k] || typeof r[k] !== "number" && typeof r[k] !== "boolean") return; used[k] = 1; var x = el("span", "bmw-chip", human(k) + ": "); x.appendChild(el("b", null, typeof r[k] === "boolean" ? (r[k] ? "evet" : "hayır") : r[k].toLocaleString("tr-TR"))); chips.appendChild(x); });
    if (chips.childNodes.length) c.appendChild(chips);
    keys.forEach(function (k) {
      var v = r[k]; if (used[k] || v == null || v === "") return;
      var L = listOf(v), row;
      if (L && L.length > 1) {
        row = el("details", "bmw-kv"); row.appendChild(el("summary", null, human(k) + " (" + L.length + ")"));
        var ul = el("ul"); L.slice(0, 300).forEach(function (x) { ul.appendChild(el("li", null, x)); }); row.appendChild(ul);
      } else if (isUrl(v)) { row = el("div", "bmw-kv"); row.appendChild(el("b", null, human(k) + ": ")); row.appendChild(link(v)); }
      else if (typeof v === "string" && v.length > 140) { row = el("details", "bmw-kv"); row.appendChild(el("summary", null, human(k) + ": " + v.slice(0, 80) + "…")); row.appendChild(el("p", null, v)); }
      else { row = el("div", "bmw-kv"); row.appendChild(el("b", null, human(k) + ": ")); row.appendChild(document.createTextNode(cell(v))); }
      c.appendChild(row);
    });
    return c;
  }
  function cell(v) { return v == null ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v); }
  function cards(rows, scoreNames, first) {
    var w = el("div"), g = el("div", "bmw-cards"); w.appendChild(g);
    var n = 0, add = function (k) { rows.slice(n, n + k).forEach(function (r) { g.appendChild(card(r, scoreNames)); }); n = Math.min(rows.length, n + k); };
    add(first || 12);
    if (n < rows.length) { var b = el("button", "qb bmw-more", "Daha fazla göster"); b.type = "button"; b.onclick = function () { add(24); if (n >= rows.length) b.remove(); }; w.appendChild(b); }
    return w;
  }
  function scoreBox(sc) {
    var d = el("div", "bmw-score");
    d.appendChild(el("h4", null, "Puan: " + sc.label));
    var p = el("p", "mu"); p.appendChild(document.createTextNode("Formül: ")); p.appendChild(el("code", null, sc.formula));
    p.appendChild(document.createTextNode(" · " + (sc.scale === "minmax" ? "0–100 ölçek (en düşük 0, en yüksek 100)" : sc.scale === "percentile" ? "yüzdelik dilim" : "ham değer") + (sc.higher_is === "worse" ? " · düşük daha iyi" : "")));
    d.appendChild(p);
    if (sc.description) d.appendChild(el("p", null, sc.description));
    if (sc.top && sc.top.length) {
      var ol = el("ol"); sc.top.forEach(function (t) { var li = el("li"); var id = Object.keys(t).filter(function (k) { return ["raw", "percentile", "rank", sc.name].indexOf(k) < 0; }).map(function (k) { return k.match(/team|takim/i) ? "#" + t[k] : t[k]; }).filter(function (x) { return x != null && x !== ""; }).join(" · ");
        li.appendChild(el("b", null, String(t[sc.name]))); li.appendChild(document.createTextNode(" — " + id)); ol.appendChild(li); });
      d.appendChild(el("p", "mu", "En yüksek " + sc.top.length + " (" + sc.stats.n + " kayıt):")); d.appendChild(ol);
    }
    return d;
  }
  function render(box, data) {
    style();
    box.textContent = "";
    var page = (data && data.page) || {}, live = (data && data.live) || [];
    (page.scores || []).forEach(function (sc) { box.appendChild(scoreBox(sc)); });
    if (!live.length) { box.appendChild(el("p", "mu", "Bu sayfaya bağlı canlı komut yok.")); }
    live.forEach(function (x) {
      box.appendChild(el("h3", null, x.command + (x.total != null ? " (" + x.total + " kayıt)" : "")));
      if (x.error) box.appendChild(el("p", "mu", "Hata: " + x.error));
      else if (x.skipped) box.appendChild(el("p", "mu", "Parametre gerekli: " + x.api));
      else if (x.rows && x.rows.length) box.appendChild(cards(x.rows, (x.scores || page.scores || []).map(function (s) { return s.name; })));
      else if (x.result != null) box.appendChild(el("pre", null, JSON.stringify(x.result, null, 2).slice(0, 4000)));
      else box.appendChild(el("p", "mu", "Kayıt yok."));
      if (x.api) { var p = el("p", "mu"); var a = el("a", null, x.api); a.href = x.api; p.appendChild(document.createTextNode("API: ")); p.appendChild(a); box.appendChild(p); }
    });
    var f = el("p", "mu", "Güncellendi: " + new Date(data.fetchedAt || Date.now()).toLocaleTimeString("tr-TR"));
    if (page.markdown_url) { f.appendChild(document.createTextNode(" · ")); var m = el("a", null, "Markdown (.md) indir"); m.href = page.markdown_url; m.setAttribute("download", ""); f.appendChild(m); }
    box.appendChild(f);
  }
  function hydrate(client) {
    var boxes = document.querySelectorAll("[data-bm-wiki]");
    Array.prototype.forEach.call(boxes, function (box) {
      var slug = box.getAttribute("data-bm-wiki"), limit = parseInt(box.getAttribute("data-bm-limit"), 10) || 20;
      var every = box.getAttribute("data-bm-refresh") === "0" ? 0 : 60000;
      var load = function () {
        // Veri degismediyse yeniden cizme (acik listeler ve "daha fazla" durumu korunur)
        var show = function (d) { var sig = JSON.stringify([d && d.live, d && d.page && d.page.scores]); if (sig === box._bmSig) return; box._bmSig = sig; render(box, d); };
        client.fetchPage(slug, { limit: limit }).then(show)
          .catch(function () { return client.mcp("bumper_read_wiki", { slug: slug, limit: limit }).then(show); })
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
