// Panel tasarımı: sunucuda üretilen sayfalar (wiki, takım, takım listesi, haberler) için ortak koyu panel görünümü.
// Her sayfa kendi değişken adlarını kullanır; burada o adlar panel renklerine bağlanır.
"use strict";

const TOK = {
  dark: "--p-bg:#0b0c0e;--p-surf:#141518;--p-raise:#1b1d21;--p-hov:#22252a;--p-ink:#eceef1;--p-mute:#8b9099;--p-line:rgba(255,255,255,.08);--p-g:#FFB800;--p-gd:rgba(255,184,0,.14);--p-lime:#9be15d;--p-amber:#f0a93b;--p-plate:#0b0c0e;color-scheme:dark",
  light: "--p-bg:#eef0f3;--p-surf:#ffffff;--p-raise:#f5f6f8;--p-hov:#eceef2;--p-ink:#121418;--p-mute:#5b626c;--p-line:rgba(10,12,16,.1);--p-g:#d99a00;--p-gd:rgba(233,168,0,.14);--p-lime:#3fa34d;--p-amber:#d9821a;--p-plate:#16181c;color-scheme:light",
};

// map: { sayfanınDeğişkeni: "panel anahtarı" }, örn. { "--bg": "bg", "--a": "g" }
function vars(map) {
  const m = Object.entries(map || {}).map(([k, v]) => k + ":var(--p-" + v + ")").join(";");
  return `:root:not(#_){${TOK.dark}${m ? ";" + m : ""}}:root[data-mode=light]:not(#_){${TOK.light}}`;
}

const BASE = `body{font-family:Inter,-apple-system,"Segoe UI",system-ui,sans-serif!important;background:radial-gradient(900px 460px at 100% -10%,var(--p-gd),transparent 60%),var(--p-bg)!important;background-attachment:fixed!important;color:var(--p-ink);letter-spacing:-.005em}
a{color:var(--p-g)}
h1{font:750 2rem/1.2 Inter,system-ui,sans-serif!important;letter-spacing:-.02em;border:0!important}
h2{font:700 1.2rem/1.3 Inter,system-ui,sans-serif!important;letter-spacing:-.01em;border:0!important;display:flex;align-items:center;gap:10px}
h2::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--p-g);box-shadow:0 0 10px var(--p-g);flex:none}
.pbar{position:sticky;top:0;z-index:50;display:flex;align-items:center;gap:12px;padding:10px 16px;background:color-mix(in srgb,var(--p-bg) 86%,transparent);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-bottom:1px solid var(--p-line)}
.pbrand{display:flex;align-items:center;gap:9px;color:var(--p-ink)!important;text-decoration:none!important;font-weight:750;white-space:nowrap}
.plogo{width:30px;height:30px;border-radius:9px;background:var(--p-g);color:#111;display:flex;align-items:center;justify-content:center;font:800 15px/1 Inter,system-ui}
.ptabs{display:flex;gap:2px;padding:3px;background:var(--p-surf);border:1px solid var(--p-line);border-radius:12px;overflow-x:auto;scrollbar-width:none;min-width:0}
.ptabs::-webkit-scrollbar{display:none}
.ptabs a{color:var(--p-mute)!important;text-decoration:none!important;padding:6px 12px;border-radius:9px;font-size:.86rem;white-space:nowrap}
.ptabs a:hover{color:var(--p-ink)!important;background:var(--p-hov)}
.ptabs a.on{background:var(--p-g);color:#111!important;font-weight:650}
.psearch{margin-left:auto;position:relative;flex:0 1 260px;min-width:0}
.psearch input{width:100%!important;box-sizing:border-box;background:var(--p-surf) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='15' height='15' fill='none' stroke='%238b9099' stroke-width='2' stroke-linecap='round'%3E%3Ccircle cx='6.5' cy='6.5' r='4.8'/%3E%3Cpath d='m10.2 10.2 3.3 3.3'/%3E%3C/svg%3E") no-repeat 12px 50%!important;border:1px solid var(--p-line)!important;border-radius:12px!important;color:var(--p-ink)!important;padding:8px 34px 8px 34px!important;font:inherit;font-size:.88rem;outline:0}
.psearch input:focus{border-color:color-mix(in srgb,var(--p-g) 55%,transparent)!important;box-shadow:0 0 0 3px var(--p-gd)}
.psearch kbd{position:absolute;right:9px;top:50%;transform:translateY(-50%);font:600 .7rem/1 Inter,system-ui;color:var(--p-mute);border:1px solid var(--p-line);border-radius:6px;padding:3px 6px;pointer-events:none}
.pmode{flex:none;width:36px;height:36px;border-radius:50%;border:1px solid var(--p-line);background:var(--p-surf);color:var(--p-ink);cursor:pointer;font-size:15px;line-height:1}
.pmode:hover{border-color:var(--p-g);color:var(--p-g)}
.pills{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 14px}
.pill{display:inline-flex;align-items:center;gap:7px;padding:6px 13px;border:1px solid var(--p-line);border-radius:999px;background:var(--p-surf);font-size:.8rem;color:var(--p-mute);white-space:nowrap}
.pill::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--p-g);box-shadow:0 0 8px var(--p-gd)}
.pill.ok::before{background:var(--p-lime);box-shadow:0 0 8px var(--p-lime)}
.pill b{color:var(--p-ink);font-weight:700;font-size:.92rem}
.plate{display:inline-block;background:var(--p-plate);color:#FFB800;border:1px solid rgba(255,184,0,.3);box-shadow:inset 0 -2px 0 rgba(255,184,0,.35);border-radius:8px;padding:3px 8px;font:750 .85rem/1.2 Inter,system-ui;letter-spacing:.02em;font-variant-numeric:tabular-nums}
@media (max-width:760px){.pbar{flex-wrap:wrap;padding:10px 12px;gap:8px}.ptabs{order:3;flex:1 1 100%}.psearch{flex:1 1 auto}h1{font-size:1.6rem!important}}`;

const TABS = [["wiki", "/kaynaklar", "Wiki"], ["takimlar", "/takimlar", "Takımlar"], ["harita", "/#/osint/harita", "Harita"], ["haberler", "/haberler", "Haberler"], ["belgeler", "/kaynaklar/belgeler", "Belgeler"], ["analiz", "/analiz", "Analiz"]];

// Üst çubuk: logo, sekmeler, arama (⌘K veya /), açık/koyu düğmesi
function topbar(active, search) {
  const s = search || { action: "/kaynaklar", ph: "Wiki'de ara" };
  return `<header class="pbar"><a class="pbrand" href="/"><span class="plogo">B</span>Bumper Media</a><nav class="ptabs" aria-label="Bölümler">${TABS.map(([k, h, t]) => `<a href="${h}"${k === active ? ' class="on" aria-current="page"' : ""}>${t}</a>`).join("")}</nav><form class="psearch" action="${s.action}" role="search"><input name="q" id="pq" placeholder="${s.ph}" aria-label="${s.ph}" autocomplete="off"><kbd>/</kbd></form><button class="pmode" type="button" id="pmode" title="Açık / koyu" aria-label="Açık veya koyu görünüm">◐</button></header>
<script>(function(){var d=document.documentElement,b=document.getElementById("pmode"),q=document.getElementById("pq");b&&(b.onclick=function(){var l=d.getAttribute("data-mode")!=="light";l?d.setAttribute("data-mode","light"):d.setAttribute("data-mode","dark");try{localStorage.setItem("bmMode",l?"light":"dark")}catch(e){}});document.addEventListener("keydown",function(e){var t=e.target&&e.target.tagName;if(q&&((e.key==="/"&&!/INPUT|TEXTAREA|SELECT/.test(t))||((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"))){e.preventDefault();q.focus()}})})()</script>`;
}

// Sayfa başında: kayıtlı mod (varsayılan koyu)
const MODE = `<script>try{var m=localStorage.getItem("bmMode");document.documentElement.setAttribute("data-mode",m==="light"?"light":"dark")}catch(e){document.documentElement.setAttribute("data-mode","dark")}</script>`;

function style(map, extra) {
  return `<style id="panel">${vars(map)}\n${BASE}\n${extra || ""}</style>`;
}

module.exports = { style, topbar, MODE, vars, BASE };
