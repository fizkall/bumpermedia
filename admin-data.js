/* Admin paneli > Data: FRC Kaynakları ve dünya arşivi verileri.
   Okuma herkese açık /api/world/kb uçlarından; silme, link ve TBA içe aktarma /api/world-archive (yönetici Firebase oturumu) üzerinden. */
(function () {
  "use strict";
  var CATS = { kural: "Kurallar", veri: "Veri kaynakları", yarisma: "Yarışmalar", offseason: "Off-season", kickoff: "Kickoff", parca: "Parçalar", proje: "Projeler", hibe: "Hibeler", kurulus: "Kuruluşlar", kisi: "Kişiler", sirket: "Şirketler", olay: "Olaylar" };
  var st = { cat: "", q: "", offset: 0 };
  function h(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function toast(m) { try { showToast(m); } catch (e) { alert(m); } }
  async function admin(path, body) {
    var u = firebase.auth().currentUser;
    if (!u) throw new Error("Giriş yapmalısın");
    var t = await u.getIdToken();
    var r = await fetch("/api/world-archive/" + path, { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + t, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(j.error || "HTTP " + r.status);
    return j;
  }
  async function pub(path) { var r = await fetch("/api/world/" + path + (path.indexOf("?") < 0 ? "?" : "&") + "_=" + Date.now(), { cache: "no-store" }); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }
  var CSS = "<style>.bd-g{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px;margin:8px 0 14px}.bd-c{border:1px solid var(--br2);border-radius:12px;padding:10px;background:var(--bg2);cursor:pointer}.bd-c b{display:block;font-size:20px}.bd-c span{font-size:12px;color:var(--tx2)}.bd-c.on{border-color:var(--gold)}" +
    ".bd-row{display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 10px}.bd-row input,.bd-row select{flex:1;min-width:120px;padding:9px 10px;border-radius:10px;border:1px solid var(--br2);background:var(--bg2);color:var(--tx);font:inherit}" +
    ".bd-b{padding:9px 14px;border-radius:10px;border:1px solid var(--br2);background:var(--bg2);color:var(--tx);font:inherit;cursor:pointer;text-decoration:none;display:inline-block}.bd-b.p{background:var(--gold);color:#111;border-color:var(--gold);font-weight:600}" +
    ".bd-it{display:flex;gap:10px;align-items:center;padding:9px 0;border-bottom:1px solid var(--br2)}.bd-it img,.bd-it .ph{width:52px;height:52px;border-radius:8px;object-fit:cover;background:var(--bg3,#222);flex:none;display:flex;align-items:center;justify-content:center;font-size:20px}" +
    ".bd-it .t{flex:1;min-width:0}.bd-it .t a{color:var(--tx);font-weight:600;text-decoration:none}.bd-it .t div{font-size:12px;color:var(--tx3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bd-s{font-size:12px;color:var(--tx3)}.bd-h{font-size:13px;font-weight:700;margin:16px 0 4px}</style>";

  window.renderAdminData = async function () {
    try { localStorage.setItem("bmAdmin", "1"); } catch (e) {}
    setMid(adminBackHeader("Data"), CSS + '<div id="bd" class="bd-s">Yükleniyor…</div>');
    var box = document.getElementById("bd");
    try { await admin("kb/reclass", {}); } catch (e) {}
    try {
      var r = await Promise.all([pub("kb"), pub("status").catch(function () { return null; })]);
      var kb = r[0], w = r[1], html = "";
      if (w) html += '<div class="bd-h">Dünya takım arşivi</div><div class="bd-g">' +
        '<div class="bd-c" onclick="window.open(\'/api/world/teams?format=csv\')"><b>' + (w.teamCount || 0) + '</b><span>Takım (CSV indir)</span></div>' +
        '<div class="bd-c"><b>' + (w.activeTeams != null ? w.activeTeams : "–") + '</b><span>Aktif</span></div>' +
        '<div class="bd-c"><b>' + (w.passiveTeams != null ? w.passiveTeams : "–") + '</b><span>Pasif</span></div>' +
        '<div class="bd-c"><b>' + h(w.storage || "?") + '</b><span>Depo' + (w.lastError ? " · hata: " + h(w.lastError) : "") + '</span></div></div>';
      html += '<div class="bd-h">FRC Kaynakları · ' + (kb.total || 0) + ' kayıt</div><div class="bd-s">Son güncelleme: ' + (kb.updatedAt ? new Date(kb.updatedAt).toLocaleString("tr-TR") : "—") + ' · <a href="/kaynaklar" target="_blank">Sitede aç</a></div><div class="bd-g">';
      html += '<div class="bd-c' + (st.cat ? "" : " on") + '" data-c=""><b>' + (kb.total || 0) + '</b><span>Tümü</span></div>';
      for (var c in CATS) html += '<div class="bd-c' + (st.cat === c ? " on" : "") + '" data-c="' + c + '"><b>' + ((kb.categories && kb.categories[c] && kb.categories[c].count) || 0) + "</b><span>" + CATS[c] + "</span></div>";
      html += '</div><div class="bd-row"><input id="bd-q" placeholder="Ara (başlık, açıklama, üretici…)" value="' + h(st.q) + '"><button class="bd-b p" id="bd-go">Ara</button></div><div id="bd-list" class="bd-s"></div>';
      html += '<div class="bd-h">Yapay zekâ ile düzenle</div><div class="bd-s">Her kaydı okuyup doğru kategoriye taşır, başlığı temizler, Türkçe özet ve bölüm başlıkları yazar, bilgi kutusunu doldurur; FRC ile ilgisi olmayanları "Alakasız olabilir" diye işaretler (silmez). Seçili kategoriye ya da tümüne uygulanır.</div>' +
        '<div class="bd-row"><button class="bd-b p" id="bd-ai">✨ Düzenlenmemişleri düzenle</button><label class="bd-s" style="display:flex;gap:6px;align-items:center;flex:0 0 auto"><input type="checkbox" id="bd-aiforce"> Hepsini yeniden</label><button class="bd-b" id="bd-aistop" disabled>Durdur</button></div><div id="bd-ailog" class="bd-s"></div>' +
        '<div class="bd-row"><button class="bd-b" id="bd-irr">⚠ "Alakasız olabilir" işaretlileri göster</button><button class="bd-b" id="bd-aidone">✨ Düzenlenenleri göster</button><button class="bd-b" id="bd-pend">⏳ Onay bekleyenler</button></div>';
      html += '<div class="bd-h">📝 Önerilen değişiklikler (wiki)</div><div class="bd-s">Ziyaretçiler sayfalardaki "✏️ Düzenle" ya da "Yeni sayfa öner" ile değişiklik önerir; sen uygulayınca yayına girer.</div><div id="bd-sug" class="bd-s">Yükleniyor…</div>';
      html += '<div class="bd-h">Depo (Cloudflare R2)</div><div id="bd-store" class="bd-s">Ölçülüyor…</div><div class="bd-row"><button class="bd-b p" id="bd-opt">🧹 Veriyi optimize et</button> <button class="bd-b" id="bd-t358">📜 Sezon arşivini çek (Team 358)</button></div><div id="bd-optlog" class="bd-s"></div>';
      html += '<div class="bd-h">📰 Haber ekle</div><div class="bd-s">Gönderi metnini yapıştır: ilk satır başlık, kalanı açıklama (ya da "Başlık:/Açıklama:" ve İngilizcesi "Title:/Description:"). Gönderi fotoğrafını seç, Ekle\'ye bas; doğrudan yayına girer.</div>' +
        '<div class="bd-row"><textarea id="bd-ntext" rows="7" style="flex:1;min-width:0;padding:9px 10px;border-radius:10px;border:1px solid var(--br2);background:var(--bg2);color:var(--tx);font:inherit" placeholder="Başlık&#10;&#10;Açıklama metni…"></textarea></div>' +
        '<div class="bd-row"><input type="file" id="bd-nphoto" accept="image/*" multiple><button class="bd-b p" id="bd-ngo">📰 Haberi ekle</button></div><div id="bd-nprev" class="bd-row"></div><div id="bd-nlog" class="bd-s"></div>';
      html += '<div class="bd-h">Dosya yükle · yapay zekâ sıralasın</div><div class="bd-s">PDF, TXT, MD, CSV, JSON, HTML (Word için önce PDF olarak kaydet). Dosya parçalara bölünür; her parçayı yapay zekâ okuyup doğru kategoriye koyar, Türkçe özet ve makale yazar. Her parça 1 yapay zekâ kullanımıdır.</div>' +
        '<div class="bd-row"><input type="file" id="bd-file" multiple accept=".pdf,.txt,.md,.csv,.json,.html,.htm,.xml"><button class="bd-b p" id="bd-fgo">📄 Yükle ve sırala</button></div><label class="bd-s" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="bd-fnews"> 📰 Haber dosyası: içindeki her haberi ayrı kayıt yap ("Başlık/Açıklama" ya da "Title/Description" yazan sohbet/taslak dosyası; yapay zekâ kullanmaz, Türkçe + İngilizce sürüm birlikte saklanır, doğrudan yayına girer)</label><div id="bd-flog" class="bd-s"></div>';
      html += '<div class="bd-h">Veri ekle</div><div class="bd-row"><a class="bd-b p" href="/arastirma" target="_blank">Araştırma ekranını aç</a><a class="bd-b" href="/indir/bumper-arastirma.apk">Uygulamayı indir (APK)</a></div>' +
        '<div class="bd-row"><input id="bd-year" type="number" placeholder="Sezon (ör. 2025)" value="' + new Date().getFullYear() + '"><button class="bd-b" id="bd-tba">TBA etkinliklerini çek</button></div>' +
        '<div class="bd-h">Kaynak linkleri</div><div class="bd-s">Araştırma her çalıştığında bu linkler okunur ve sayfaya dönüşür.</div><div class="bd-row"><input id="bd-url" placeholder="https://…"><select id="bd-ucat"><option value="auto">Otomatik</option>' +
        Object.keys(CATS).map(function (k) { return '<option value="' + k + '">' + CATS[k] + "</option>"; }).join("") + '</select><button class="bd-b p" id="bd-add">Ekle</button></div><div id="bd-src" class="bd-s">Yükleniyor…</div>';
      box.className = ""; box.innerHTML = html;
      box.querySelectorAll(".bd-c[data-c]").forEach(function (el) { el.onclick = function () { st.cat = el.getAttribute("data-c"); st.offset = 0; box.querySelectorAll(".bd-c[data-c]").forEach(function (x) { x.classList.toggle("on", x === el); }); list(); }; });
      document.getElementById("bd-go").onclick = function () { st.q = document.getElementById("bd-q").value.trim(); st.offset = 0; list(); };
      document.getElementById("bd-q").onkeydown = function (e) { if (e.key === "Enter") document.getElementById("bd-go").click(); };
      document.getElementById("bd-tba").onclick = async function () {
        var b = this; b.disabled = true; b.textContent = "Çekiliyor…";
        try { var j = await admin("kb/tba-events", { year: +document.getElementById("bd-year").value }); toast("TBA: " + (j.events || 0) + " etkinlik (" + (j.offseason || 0) + " off-season) eklendi"); renderAdminData(); }
        catch (e) { toast("Hata: " + e.message); b.disabled = false; b.textContent = "TBA etkinliklerini çek"; }
      };
      document.getElementById("bd-add").onclick = async function () {
        var u = document.getElementById("bd-url").value.trim(); if (!/^https?:\/\//.test(u)) return toast("Geçerli bir link gir");
        try { await admin("kb/sources", { add: [{ url: u, category: document.getElementById("bd-ucat").value }] }); document.getElementById("bd-url").value = ""; toast("Link eklendi"); sources(); } catch (e) { toast("Hata: " + e.message); }
      };
      (async function () {
        var el = document.getElementById("bd-store");
        try { var x = await admin("kb/storage?fresh=1");
          el.innerHTML = "<b>" + (x.usedGB < 1 ? x.usedMB + " MB" : x.usedGB + " GB") + "</b> kullanılıyor · <b>" + x.freeGB + " GB</b> boş (" + x.limitGB + " GB ücretsiz kotanın %" + x.percent + "'i) · " + x.files + " dosya" +
            '<div style="margin-top:6px">' + x.byFolder.slice(0, 8).map(function (f) { return h(f.folder) + " " + f.MB + " MB (" + f.files + ")"; }).join(" · ") + "</div>";
        } catch (e) { el.textContent = "Ölçülemedi: " + e.message; }
      })();
      document.getElementById("bd-opt").onclick = async function () {
        var b = this, lg = document.getElementById("bd-optlog"); b.disabled = true; b.textContent = "Optimize ediliyor…";
        try { var j = await admin("kb/optimize", {}); lg.innerHTML = "Önce " + j.before + " → sonra " + j.after + " (<b>" + j.savedKB + " KB</b> kazanıldı). Boş alanlar, mağaza iç etiketleri, özetin aynısı olan metinler, tekrarlanan foto/link ve bozuk karakterler temizlendi."; }
        catch (e) { lg.textContent = "Hata: " + e.message; }
        b.disabled = false; b.textContent = "🧹 Veriyi optimize et";
      };
      document.getElementById("bd-t358").onclick = async function () {
        var b = this, lg = document.getElementById("bd-optlog"); b.disabled = true;
        try { for (var i = 0; i < 6; i++) { b.textContent = "Çekiliyor… (" + (i + 1) + ")"; var j = await admin("kb/team358", {}); lg.innerHTML = "Eklenen sezonlar: <b>" + (j.years.join(", ") || "-") + "</b> · kalan " + j.left + (j.errors.length ? " · hata: " + h(j.errors.join("; ")) : ""); if (!j.left || !j.years.length) break; } }
        catch (e) { lg.textContent = "Hata: " + e.message; }
        b.disabled = false; b.textContent = "📜 Sezon arşivini çek (Team 358)";
      };
      async function fileText(f) {
        if (/\.pdf$/i.test(f.name) || f.type === "application/pdf") {
          if (!window.pdfjsLib) await new Promise(function (ok, no) { var sc = document.createElement("script"); sc.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"; sc.onload = ok; sc.onerror = function () { no(new Error("PDF okuyucu yüklenemedi")); }; document.head.appendChild(sc); });
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
          var pdf = await window.pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise, out = [];
          for (var i = 1; i <= Math.min(pdf.numPages, 300); i++) { var pg = await pdf.getPage(i); var tc = await pg.getTextContent(); out.push(tc.items.map(function (x) { return x.str; }).join(" ")); }
          return out.join("\n\n");
        }
        var t = await f.text();
        if (/\.html?$/i.test(f.name)) { var d = new DOMParser().parseFromString(t, "text/html"); d.querySelectorAll("script,style,nav,footer").forEach(function (e) { e.remove(); }); t = d.body ? d.body.innerText || d.body.textContent : t; }
        return t;
      }
      function chunks(t, n) { var out = [], paras = t.replace(/\r/g, "").split(/\n\s*\n/), cur = ""; paras.forEach(function (p) { if ((cur + "\n\n" + p).length > n && cur) { out.push(cur); cur = ""; } while (p.length > n) { out.push(p.slice(0, n)); p = p.slice(n); } cur = cur ? cur + "\n\n" + p : p; }); if (cur.trim()) out.push(cur); return out; }
      function shrink(f) { return new Promise(function (ok, no) { var u = URL.createObjectURL(f), im = new Image(); im.onload = function () { var k = Math.min(1, 1600 / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); ok(c.toDataURL("image/jpeg", 0.85)); }; im.onerror = function () { no(new Error(f.name + " okunamadı")); }; im.src = u; }); }
      document.getElementById("bd-nphoto").onchange = function () { var pv = document.getElementById("bd-nprev"); pv.innerHTML = ""; [].slice.call(this.files, 0, 6).forEach(function (f) { var i = document.createElement("img"); i.src = URL.createObjectURL(f); i.style.cssText = "height:80px;border-radius:8px"; pv.appendChild(i); }); };
      document.getElementById("bd-ngo").onclick = async function () {
        var b = this, lg = document.getElementById("bd-nlog"), t = document.getElementById("bd-ntext").value.trim();
        if (!t) { toast("Önce metni yapıştır"); return; }
        b.disabled = true; b.textContent = "Ekleniyor…";
        try {
          var ph = []; var fs2 = document.getElementById("bd-nphoto").files; for (var i = 0; i < Math.min(fs2.length, 6); i++) ph.push(await shrink(fs2[i]));
          var j = await admin("kb/news", { text: t, post: true, photos: ph });
          if (!j.ok) throw new Error(j.reason || "eklenemedi");
          lg.innerHTML = "✅ Eklendi: " + j.titles.map(function (x, k) { return '<a href="' + h(j.pages[k] || "#") + '" target="_blank">' + h(x) + "</a>"; }).join(" · ");
          document.getElementById("bd-ntext").value = ""; document.getElementById("bd-nphoto").value = ""; document.getElementById("bd-nprev").innerHTML = ""; toast("Haber yayında");
        } catch (e) { lg.textContent = "Hata: " + e.message; }
        b.disabled = false; b.textContent = "📰 Haberi ekle";
      };
      document.getElementById("bd-fgo").onclick = async function () {
        var b = this, lg = document.getElementById("bd-flog"), fs = document.getElementById("bd-file").files;
        if (!fs.length) { toast("Önce dosya seç"); return; }
        b.disabled = true; var lines = [], ok = 0, news = document.getElementById("bd-fnews").checked;
        var say = function (m) { lines.unshift(m); lg.innerHTML = lines.slice(0, 40).map(h).join("<br>"); };
        for (var k = 0; k < fs.length; k++) {
          var f = fs[k];
          try {
            say(f.name + ": okunuyor…");
            if (news) { var jn = await admin("kb/news", { name: f.name, text: await fileText(f) }); ok += jn.ok; say(jn.found ? "✓ " + f.name + ": " + jn.found + " haber bulundu, " + jn.ok + " kayıt eklendi/güncellendi" : "– " + f.name + ": " + (jn.reason || "haber bulunamadı")); continue; }
            var parts = chunks(await fileText(f), 8000);
            if (parts.length > 40 && !confirm(f.name + " " + parts.length + " parçaya bölündü (" + parts.length + " yapay zekâ kullanımı). Devam edilsin mi?")) { say(f.name + ": iptal edildi"); continue; }
            for (var i = 0; i < parts.length; i++) {
              b.textContent = f.name.slice(0, 20) + " " + (i + 1) + "/" + parts.length;
              try { var j = await admin("kb/file", { name: f.name, text: parts[i], part: i + 1, total: parts.length }); if (j.ok) { ok++; say("✓ " + j.title + " → " + (CATS[j.category] || j.category) + (j.irrelevant ? " (alakasız olabilir)" : "")); } else say("– " + f.name + " parça " + (i + 1) + ": " + (j.reason || "atlandı")); }
              catch (e) { say("✗ " + f.name + " parça " + (i + 1) + ": " + e.message); if (/kota|429|beklemede/i.test(e.message)) { i = parts.length; k = fs.length; } }
            }
          } catch (e) { say("✗ " + f.name + ": " + e.message); }
        }
        say("Bitti: " + ok + " kayıt eklendi"); b.disabled = false; b.textContent = "📄 Yükle ve sırala";
      };
      var aiStop = false;
      sugList();
      document.getElementById("bd-aistop").onclick = function () { aiStop = true; this.disabled = true; };
      document.getElementById("bd-pend").onclick = function () { st.pend = st.pend ? 0 : 1; st.offset = 0; this.textContent = st.pend ? "✕ Tüm kayıtlar" : "⏳ Onay bekleyenler"; list(); document.getElementById("bd-list").scrollIntoView({ behavior: "smooth" }); };
      document.getElementById("bd-aidone").onclick = function () { st.ai = st.ai ? 0 : 1; st.offset = 0; this.textContent = st.ai ? "✕ Tüm kayıtlar" : "✨ Düzenlenenleri göster"; list(); document.getElementById("bd-list").scrollIntoView({ behavior: "smooth" }); };
      document.getElementById("bd-irr").onclick = function () { st.ai = 0; st.q = "Alakasız olabilir"; st.cat = ""; st.offset = 0; document.getElementById("bd-q").value = st.q; list(); };
      document.getElementById("bd-ai").onclick = async function () {
        var b = this, lg = document.getElementById("bd-ailog"), force = document.getElementById("bd-aiforce").checked;
        if (force && !confirm("Daha önce düzenlenenler de yeniden düzenlensin mi? (" + (st.cat ? CATS[st.cat] : "tüm kategoriler") + ")")) return;
        b.disabled = true; aiStop = false; document.getElementById("bd-aistop").disabled = false;
        var tot = { done: 0, moved: 0, irrelevant: 0 }, ids = null, same = 0, lastLeft = -1;
        try {
          if (force) { ids = []; var off = 0, page; do { page = await pub("kb/search?limit=200&offset=" + off + (st.cat ? "&category=" + st.cat : "")); page.items.forEach(function (x) { ids.push(x.category + "/" + x.id); }); off += 200; } while (page.hasMore && off < 20000); }
          while (!aiStop) {
            var body = ids ? { ids: ids.splice(0, 40) } : { category: st.cat || undefined, limit: 40 };
            if (ids && !body.ids.length) break;
            var j = await admin("kb/ai", body);
            tot.done += j.done; tot.moved += j.moved; tot.irrelevant += j.irrelevant;
            var left = ids ? ids.length : j.left;
            lg.innerHTML = "Düzenlenen: <b>" + tot.done + "</b> · kategorisi değişen: " + tot.moved + " · alakasız olabilir: " + tot.irrelevant + " · kalan: " + left + (j.lastError ? '<br><span style="color:#e74c3c">' + h(j.lastError) + "</span>" : "") +
              (j.changes && j.changes.length ? "<br>" + j.changes.slice(0, 5).map(function (c) { return h(c.title) + ": " + CATS[c.from] + " → " + CATS[c.to]; }).join("<br>") : "");
            if (!left) break;
            if (j.lastError && /kota|429|beklemede/i.test(j.lastError)) {
              // Dakikalik sinir: en kisa bekleme kadar bekle, sonra kaldigi yerden otomatik devam et
              if (ids && !j.done) ids = body.ids.concat(ids);
              var secs = (j.lastError.match(/(\d+)sn/g) || []).map(function (x) { return parseInt(x, 10); });
              var wait = Math.min(Math.max(secs.length ? Math.min.apply(null, secs) : 60, 10), 600);
              if (!j.done && ++same >= 20) { lg.innerHTML += "<br>Yapay zekâ uzun süredir cevap vermiyor; sonra kaldığı yerden devam edebilirsin."; break; }
              for (var w = wait; w > 0 && !aiStop; w--) { lg.setAttribute("data-w", w); var wl = document.getElementById("bd-aiwait"); if (!wl) { wl = document.createElement("div"); wl.id = "bd-aiwait"; lg.appendChild(wl); } wl.textContent = "⏳ Sınır doldu, " + w + " sn sonra otomatik devam…"; await new Promise(function (r) { setTimeout(r, 1000); }); }
              continue;
            }
            if (!j.done) { if (++same >= 3) { lg.innerHTML += "<br>Yapay zekâ şu an cevap vermiyor; biraz sonra kaldığı yerden devam edebilirsin."; break; } } else same = 0;
          }
          toast("Yapay zekâ düzenlemesi: " + tot.done + " kayıt"); list();
        } catch (e) { lg.textContent = "Hata: " + e.message; }
        b.disabled = false; document.getElementById("bd-aistop").disabled = true;
      };
      list(); sources();
    } catch (e) { box.textContent = "Yüklenemedi: " + e.message; }
  };


  // ---- Elle duzenleme formu ----
  function linesToLinks(t) { return String(t || "").split("\n").map(function (l) { var p = l.split("|"); var u = p[0].trim(); return u ? { url: u, title: (p.slice(1).join("|") || "").trim() || undefined } : null; }).filter(Boolean); }
  function linksToLines(a) { return (a || []).map(function (l) { return l.url + (l.title ? " | " + l.title : ""); }).join("\n"); }
  function factsToLines(a) { return (a || []).map(function (f) { return f.k + ": " + f.v; }).join("\n"); }
  function linesToFacts(t) { return String(t || "").split("\n").map(function (l) { var i = l.indexOf(":"); return i > 0 ? { k: l.slice(0, i).trim(), v: l.slice(i + 1).trim() } : null; }).filter(function (f) { return f && f.k && f.v; }); }
  function secsToText(a) { return (a || []).map(function (x) { return (x.level === 2 ? "### " : "## ") + x.title + "\n" + (x.text || ""); }).join("\n\n"); }
  function textToSecs(t) { var out = [], cur = null; String(t || "").split("\n").forEach(function (l) { var m = /^(#{2,3})\s+(.+)$/.exec(l); if (m) { cur = { title: m[2].trim(), level: m[1].length === 3 ? 2 : 1, text: "" }; out.push(cur); } else if (cur) cur.text += (cur.text ? "\n" : "") + l; }); out.forEach(function (x) { x.text = x.text.trim(); }); return out.filter(function (x) { return x.title && x.text; }); }
  async function editor(key) {
    var it;
    try { it = await admin("kb/item?key=" + encodeURIComponent(key)); } catch (e) { toast("Açılamadı: " + e.message); return; }
    var F = [["title", "Başlık", "in"], ["summary", "Özet", "ta", 4], ["url", "Resmî adres", "in"], ["year", "Yıl", "in"], ["seasons", "Sezonlar (virgülle)", "in"], ["date", "Tarih (YYYY-AA-GG)", "in"], ["endDate", "Bitiş tarihi", "in"], ["city", "Şehir", "in"], ["country", "Ülke", "in"], ["location", "Yer / adres", "in"], ["vendor", "Üretici", "in"], ["partNumber", "Parça no", "in"], ["price", "Fiyat", "in"], ["amount", "Miktar", "in"], ["deadline", "Son başvuru", "in"], ["tags", "Etiketler (virgülle)", "in"], ["teams", "Takım numaraları (virgülle)", "in"], ["logo", "Logo adresi", "in"],
      ["photos", "Fotoğraflar (her satıra bir adres)", "ta", 3], ["facts", "Bilgi kutusu (her satır: Anahtar: değer)", "ta", 6], ["sections", "Bölümler (## Başlık, altına metin; alt başlık için ###)", "ta", 14], ["body", "Ek metin", "ta", 4], ["links", "Bağlantılar (her satır: adres | başlık)", "ta", 5], ["sources", "Kaynaklar (her satır: adres | başlık)", "ta", 4]];
    var val = function (k) { var v = it[k]; if (k === "photos") return (v || []).join("\n"); if (k === "facts") return factsToLines(v); if (k === "sections") return secsToText(v); if (k === "links" || k === "sources") return linksToLines(v); if (Array.isArray(v)) return v.join(", "); return v == null ? "" : String(v); };
    var ov = document.createElement("div");
    ov.id = "bd-ed";
    ov.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.6);overflow:auto;padding:16px";
    ov.innerHTML = '<div style="max-width:760px;margin:0 auto;background:var(--bg,#111);color:var(--tx,#eee);border:1px solid var(--br2,#333);border-radius:14px;padding:16px">' +
      '<div class="bd-row" style="justify-content:space-between;align-items:center"><b style="font-size:18px">✏️ Kaydı düzenle</b><span><a class="bd-b" target="_blank" href="/kaynaklar/' + h(key) + '">Sayfayı aç</a> <button class="bd-b" id="bd-edx">Kapat</button></span></div>' +
      '<div class="bd-s">Kaydettiğin alanlar korunur: tarayıcı, yapay zekâ ve otomatik birleştirme bu kaydın başlığını, özetini ve bölümlerini bir daha değiştirmez. ' + (it.edited ? "Son elle düzenleme: " + h(String(it.editedAt || "").slice(0, 16).replace("T", " ")) : "") + '</div>' +
      '<label class="bd-s">Kategori</label><div class="bd-row"><select id="bd-ed-category">' + Object.keys(CATS).map(function (c) { return '<option value="' + c + '"' + (c === it.category ? " selected" : "") + ">" + CATS[c] + "</option>"; }).join("") + "</select></div>" +
      F.map(function (f) { return '<label class="bd-s" for="bd-ed-' + f[0] + '">' + f[1] + '</label><div class="bd-row">' + (f[2] === "ta" ? '<textarea id="bd-ed-' + f[0] + '" rows="' + f[3] + '" style="flex:1;width:100%;padding:9px 10px;border-radius:10px;border:1px solid var(--br2);background:var(--bg2);color:var(--tx);font:inherit">' + h(val(f[0])) + "</textarea>" : '<input id="bd-ed-' + f[0] + '" value="' + h(val(f[0])) + '">') + "</div>"; }).join("") +
      '<div class="bd-row"><button class="bd-b p" id="bd-eds">💾 Kaydet</button><button class="bd-b" id="bd-edc">İptal</button><span id="bd-edm" class="bd-s"></span></div></div>';
    document.body.appendChild(ov);
    var close = function () { ov.remove(); };
    document.getElementById("bd-edx").onclick = close; document.getElementById("bd-edc").onclick = close;
    document.getElementById("bd-eds").onclick = async function () {
      var b = this, m = document.getElementById("bd-edm"), patch = {};
      F.forEach(function (f) {
        var raw = document.getElementById("bd-ed-" + f[0]).value;
        if (raw === val(f[0])) return; // degismeyen alan gonderilmez
        var k = f[0], v;
        if (k === "photos") v = raw.split("\n").map(function (x) { return x.trim(); }).filter(Boolean);
        else if (k === "facts") v = linesToFacts(raw);
        else if (k === "sections") v = textToSecs(raw);
        else if (k === "links" || k === "sources") v = linesToLinks(raw);
        else if (k === "tags" || k === "seasons" || k === "teams") v = raw.split(",").map(function (x) { return x.trim(); }).filter(Boolean);
        else v = raw.trim();
        patch[k] = v;
      });
      var cat = document.getElementById("bd-ed-category").value; if (cat !== it.category) patch.category = cat;
      if (!Object.keys(patch).length) { m.textContent = "Değişiklik yok."; return; }
      if (patch.category && !confirm("Kayıt " + CATS[patch.category] + " kategorisine taşınsın mı?")) return;
      b.disabled = true; m.textContent = "Kaydediliyor…";
      try { var r = await admin("kb/edit", { key: key, patch: patch }); toast("Kaydedildi"); close(); list(); if (confirm("Kaydedildi. Sayfayı açayım mı?")) window.open(r.page, "_blank"); }
      catch (e) { m.textContent = "Hata: " + e.message; b.disabled = false; }
    };
  }
  function fmtVal(v) {
    if (v == null || v === "") return "<i>(boş)</i>";
    if (Array.isArray(v)) return v.map(function (x) { return typeof x === "object" ? (x.k ? h(x.k) + ": " + h(x.v) : x.url ? h(x.url) + (x.title ? " | " + h(x.title) : "") : "<b>" + h(x.title) + "</b><br>" + h(x.text)) : h(x); }).join("<br>");
    return h(v);
  }
  async function sugList() {
    var el = document.getElementById("bd-sug"); if (!el) return;
    try {
      var j = await admin("kb/suggestions?status=bekliyor");
      if (!j.list.length) { el.innerHTML = "Bekleyen öneri yok."; return; }
      el.innerHTML = "<b>" + j.pending + "</b> öneri bekliyor" + j.list.map(function (x) {
        var link = x.isNew ? "🆕 Yeni sayfa · " + h(x.category) : '<a href="/kaynaklar/' + h(x.key) + '" target="_blank">' + h(x.key) + "</a>";
        return '<div style="border:1px solid var(--br2,#333);border-radius:10px;padding:10px;margin:8px 0"><b>' + h(x.title) + "</b> · " + link + "<br><small>" + h(x.name || "anonim") + " · " + new Date(x.at).toLocaleString("tr-TR") + (x.note ? " · “" + h(x.note) + "”" : "") + "</small>" +
          Object.keys(x.patch).map(function (k) { return '<div style="margin-top:6px"><b>' + h(k) + '</b><div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:.85em"><div style="background:rgba(231,76,60,.12);padding:6px;border-radius:6px;max-height:200px;overflow:auto">' + fmtVal(x.before && x.before[k]) + '</div><div style="background:rgba(46,204,113,.12);padding:6px;border-radius:6px;max-height:200px;overflow:auto">' + fmtVal(x.patch[k]) + "</div></div></div>"; }).join("") +
          '<div class="bd-row"><button class="bd-b p" data-sa="' + h(x.sid) + '">✅ Uygula</button><button class="bd-b" data-sr="' + h(x.sid) + '">✕ Reddet</button></div></div>';
      }).join("");
      el.querySelectorAll("[data-sa],[data-sr]").forEach(function (b) { b.onclick = async function () { var ok = b.hasAttribute("data-sa"); b.disabled = true; try { var r = await admin("kb/suggest-resolve", { sid: b.getAttribute(ok ? "data-sa" : "data-sr"), action: ok ? "uygula" : "reddet" }); toast(ok ? "Uygulandı, sitede yayında" : "Reddedildi"); sugList(); if (ok) list(); } catch (e) { toast("Hata: " + e.message); b.disabled = false; } }; });
    } catch (e) { el.textContent = "Öneriler alınamadı: " + e.message; }
  }
  async function list() {
    var el = document.getElementById("bd-list"); if (!el) return;
    el.textContent = "Yükleniyor…";
    try {
      var p = "kb/search?limit=50&offset=" + st.offset + (st.pend ? "&pending=1" : "") + (st.cat ? "&category=" + st.cat : "") + (st.q ? "&q=" + encodeURIComponent(st.q) : "") + (st.ai ? "&ai=1&sort=ai" : "");
      var j = await admin(p);
      if (!j.items.length) { el.innerHTML = 'Kayıt yok. <a href="/arastirma" target="_blank">Araştırmayı başlat</a> ya da yukarıdan link ekle.'; return; }
      el.innerHTML = '<div class="bd-s">' + (st.ai ? "✨ Yapay zekânın düzenledikleri (en yeni önce) · " : "") + j.total + " kayıt · " + (st.offset + 1) + "–" + (st.offset + j.items.length) + "</div>" + j.items.map(function (it) {
        var url = "/kaynaklar/" + it.category + "/" + encodeURIComponent(it.id);
        var meta = [CATS[it.category], it.vendor, it.year || (it.seasons || []).join(", "), it.date].filter(Boolean).join(" · ");
        return '<div class="bd-it">' + (it.photo ? '<img loading="lazy" src="' + h(it.photo) + '" alt="">' : '<div class="ph">🗂️</div>') +
          '<div class="t"><a href="' + url + '" target="_blank">' + h(it.title) + "</a>" + (it.pending ? ' <span style="color:#f1c40f">⏳ onay bekliyor</span>' : "") + (it.aiIrrelevant ? ' <span style="color:#e67e22">⚠ alakasız olabilir</span>' : it.aiAt ? " ✨" : "") + "<div>" + h(meta) + (st.ai && it.aiAt ? " · ✨ " + h(String(it.aiAt).slice(0, 16).replace("T", " ")) : "") + "</div><div>" + h(it.summary || "") + "</div></div>" +
          '<button class="bd-b" data-ap="' + h(it.category + "/" + it.id) + '" data-v="' + (it.pending ? "1" : "0") + '" title="' + (it.pending ? "Onayla (sitede göster)" : "Onayı kaldır (sitede gizle)") + '">' + (it.pending ? "✅" : "↩") + '</button><button class="bd-b" data-ed="' + h(it.category + "/" + it.id) + '" title="Elle düzenle">✏️</button><button class="bd-b" data-ai="' + h(it.category + "/" + it.id) + '" title="Yapay zekâ ile düzenle">✨</button><button class="bd-b" data-del="' + h(it.category + "/" + it.id) + '" title="Sil">🗑</button></div>';
      }).join("") + '<div class="bd-row">' + ((st.q || st.cat) ? '<button class="bd-b" id="bd-bulk" style="border-color:#c0392b;color:#e74c3c">Bu listedeki ' + j.total + ' kaydın hepsini sil</button>' : "") + (st.pend && j.total ? '<button class="bd-b" id="bd-apall" style="border-color:#27ae60;color:#2ecc71">✅ Bu listedeki ' + j.total + ' kaydın hepsini onayla</button>' : "") + (st.offset ? '<button class="bd-b" id="bd-prev">← Önceki</button>' : "") + (j.hasMore ? '<button class="bd-b" id="bd-next">Sonraki →</button>' : "") + "</div>";
      el.querySelectorAll("[data-del]").forEach(function (b) {
        b.onclick = async function () {
          if (!confirm("Bu kayıt silinsin mi?")) return;
          try { await admin("kb/delete", { ids: [b.getAttribute("data-del")] }); b.closest(".bd-it").remove(); toast("Silindi"); } catch (e) { toast("Hata: " + e.message); }
        };
      });
      el.querySelectorAll("[data-ap]").forEach(function (b) { b.onclick = async function () { var on = b.getAttribute("data-v") === "1"; b.disabled = true; try { await admin("kb/approve", { ids: [b.getAttribute("data-ap")], value: on }); toast(on ? "Onaylandı, sitede görünüyor" : "Onay kaldırıldı, sitede gizlendi"); list(); } catch (e) { toast("Hata: " + e.message); b.disabled = false; } }; });
      el.querySelectorAll("[data-ed]").forEach(function (b) { b.onclick = function () { editor(b.getAttribute("data-ed")); }; });
      el.querySelectorAll("[data-ai]").forEach(function (b) {
        b.onclick = async function () { b.disabled = true; b.textContent = "…"; try { var j = await admin("kb/ai", { ids: [b.getAttribute("data-ai")] }); toast(j.done ? "Düzenlendi" + (j.moved ? " ve " + CATS[j.changes[0].to] + " kategorisine taşındı" : "") : "Olmadı: " + (j.lastError || "yapay zekâ cevap vermedi")); list(); } catch (e) { toast("Hata: " + e.message); b.disabled = false; b.textContent = "✨"; } };
      });
      var apall = document.getElementById("bd-apall");
      if (apall) apall.onclick = async function () {
        if (!confirm(j.total + " kayıt onaylanıp sitede gösterilsin mi?" + (st.q ? "\nArama: " + st.q : "") + (st.cat ? "\nKategori: " + CATS[st.cat] : ""))) return;
        apall.disabled = true;
        try { var ids = [], off = 0, pg; do { pg = await admin("kb/search?limit=200&pending=1&offset=" + off + (st.cat ? "&category=" + st.cat : "") + (st.q ? "&q=" + encodeURIComponent(st.q) : "")); pg.items.forEach(function (x) { ids.push(x.category + "/" + x.id); }); off += 200; } while (pg.hasMore && off < 20000);
          var n = 0; for (var i = 0; i < ids.length; i += 1000) n += (await admin("kb/approve", { ids: ids.slice(i, i + 1000), value: true })).changed;
          toast(n + " kayıt onaylandı"); list(); } catch (e) { toast("Hata: " + e.message); apall.disabled = false; }
      };
      var bulk = document.getElementById("bd-bulk");
      if (bulk) bulk.onclick = async function () {
        if (!confirm(j.total + " kayıt kalıcı olarak silinsin mi?" + (st.q ? "\nArama: " + st.q : "") + (st.cat ? "\nKategori: " + CATS[st.cat] : ""))) return;
        bulk.disabled = true; bulk.textContent = "Siliniyor…";
        try {
          var ids = [], off = 0, page;
          do { page = await pub("kb/search?limit=200&offset=" + off + (st.cat ? "&category=" + st.cat : "") + (st.q ? "&q=" + encodeURIComponent(st.q) : "")); page.items.forEach(function (x) { ids.push(x.category + "/" + x.id); }); off += 200; } while (page.hasMore && off < 5000);
          var del = 0; for (var i = 0; i < ids.length; i += 400) del += (await admin("kb/delete", { ids: ids.slice(i, i + 400) })).removed || 0;
          toast(del + " kayıt silindi"); st.offset = 0; renderAdminData();
        } catch (e) { toast("Hata: " + e.message); bulk.disabled = false; }
      };
      var pv = document.getElementById("bd-prev"), nx = document.getElementById("bd-next");
      if (pv) pv.onclick = function () { st.offset = Math.max(0, st.offset - 50); list(); };
      if (nx) nx.onclick = function () { st.offset += 50; list(); };
    } catch (e) { el.textContent = "Liste yüklenemedi: " + e.message; }
  }

  async function sources() {
    var el = document.getElementById("bd-src"); if (!el) return;
    try {
      var j = await admin("kb/sources");
      var L = j.list || [];
      if (!L.length) { el.textContent = "Henüz link yok."; return; }
      el.innerHTML = L.map(function (x) {
        return '<div class="bd-it" style="padding:6px 0"><div class="t"><a href="' + h(x.url) + '" target="_blank" rel="noopener">' + h(x.url) + "</a><div>" + h(CATS[x.category] || "Otomatik") + "</div></div>" +
          '<button class="bd-b" data-rm="' + h(x.url) + '">Sil</button></div>';
      }).join("");
      el.querySelectorAll("[data-rm]").forEach(function (b) {
        b.onclick = async function () { try { await admin("kb/sources", { remove: [b.getAttribute("data-rm")] }); sources(); } catch (e) { toast("Hata: " + e.message); } };
      });
    } catch (e) { el.textContent = "Linkler alınamadı: " + e.message; }
  }
})();
