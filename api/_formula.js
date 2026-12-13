// Guvenli puan formulu: eval/Function YOK. Kucuk bir ifade cozumleyici (recursive descent).
//   Sayilar, sutun adlari (bosluklu ad: `sutun adi`), + - * / % ^, parantez,
//   < <= > >= == !=, && || !, fonksiyonlar (FN listesi).
//   Eksik/sayisal olmayan deger 0 sayilir; sifira bolme 0 verir.
//   count(sutun): ";" "," ya da satir sonuyla ayrilmis oge sayisi. len(sutun): metin uzunlugu.
"use strict";
const MAX_LEN = 400, MAX_DEPTH = 40, MAX_NODES = 300;
const FN = {
  min: [1, 20], max: [1, 20], sum: [1, 20], avg: [1, 20], abs: [1, 1], sqrt: [1, 1], log: [1, 1], ln: [1, 1], log10: [1, 1], log2: [1, 1], exp: [1, 1],
  round: [1, 2], floor: [1, 1], ceil: [1, 1], clamp: [3, 3], if: [3, 3], count: [1, 1], len: [1, 1], has: [1, 1], num: [1, 1], pow: [2, 2], ratio: [2, 2],
};
const E = (m) => Object.assign(new Error("Formül: " + m), { code: 400 });

function tokenize(s) {
  const out = []; let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    const num = /^(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?/.exec(s.slice(i));
    if (num) { out.push({ t: "n", v: Number(num[0]) }); i += num[0].length; continue; }
    if (c === "`") { const j = s.indexOf("`", i + 1); if (j < 0) throw E("kapanmayan `"); out.push({ t: "id", v: s.slice(i + 1, j) }); i = j + 1; continue; }
    const id = /^[A-Za-z_À-ɏ][A-Za-z0-9_À-ɏ]*/.exec(s.slice(i));
    if (id) { out.push({ t: "id", v: id[0] }); i += id[0].length; continue; }
    const op = /^(<=|>=|==|!=|&&|\|\||[-+*/%^(),<>!?:])/.exec(s.slice(i));
    if (op) { out.push({ t: "op", v: op[0] }); i += op[0].length; continue; }
    throw E("beklenmeyen karakter '" + c + "'");
  }
  return out;
}

// Cozumleme -> agac: {n}|{c: sutun}|{u: op, a}|{b: op, l, r}|{f: ad, args}|{q: kosul, a, b}
function parse(src) {
  src = String(src == null ? "" : src).trim();
  if (!src) throw E("boş");
  if (src.length > MAX_LEN) throw E("en fazla " + MAX_LEN + " karakter");
  const tk = tokenize(src); let p = 0, nodes = 0;
  const peek = () => tk[p], isOp = (v) => tk[p] && tk[p].t === "op" && tk[p].v === v;
  const node = (o, d) => { if (++nodes > MAX_NODES) throw E("çok uzun"); if (d > MAX_DEPTH) throw E("çok iç içe"); return o; };
  const BIN = [["||"], ["&&"], ["==", "!="], ["<", "<=", ">", ">="], ["+", "-"], ["*", "/", "%"]];
  function ternary(d) {
    const c = binary(0, d);
    if (isOp("?")) { p++; const a = ternary(d + 1); if (!isOp(":")) throw E("':' bekleniyor"); p++; return node({ q: c, a, b: ternary(d + 1) }, d); }
    return c;
  }
  function binary(lv, d) {
    if (lv >= BIN.length) return unary(d);
    let l = binary(lv + 1, d + 1);
    while (peek() && peek().t === "op" && BIN[lv].includes(peek().v)) { const op = tk[p++].v; l = node({ b: op, l, r: binary(lv + 1, d + 1) }, d); }
    return l;
  }
  function unary(d) {
    if (isOp("-") || isOp("+") || isOp("!")) { const op = tk[p++].v; return node({ u: op, a: unary(d + 1) }, d); }
    return power(d);
  }
  function power(d) { const b = atom(d + 1); if (isOp("^")) { p++; return node({ b: "^", l: b, r: unary(d + 1) }, d); } return b; }
  function atom(d) {
    const x = tk[p++];
    if (!x) throw E("eksik ifade");
    if (x.t === "n") return node({ n: x.v }, d);
    if (x.t === "op" && x.v === "(") { const e = ternary(d + 1); if (!isOp(")")) throw E("')' bekleniyor"); p++; return e; }
    if (x.t === "id") {
      if (isOp("(")) {
        const f = x.v.toLowerCase(); if (!FN[f]) throw E("bilinmeyen fonksiyon " + x.v + " (izinli: " + Object.keys(FN).join(", ") + ")");
        p++; const args = [];
        if (!isOp(")")) for (;;) { args.push(ternary(d + 1)); if (isOp(",")) { p++; continue; } break; }
        if (!isOp(")")) throw E("')' bekleniyor"); p++;
        if (args.length < FN[f][0] || args.length > FN[f][1]) throw E(f + "() argüman sayısı yanlış");
        if (["count", "len", "has", "num"].includes(f) && !("c" in args[0])) throw E(f + "() bir sütun adı alır");
        return node({ f, args }, d);
      }
      if (/^(true|false)$/i.test(x.v)) return node({ n: /^true$/i.test(x.v) ? 1 : 0 }, d);
      return node({ c: x.v }, d);
    }
    throw E("beklenmeyen '" + x.v + "'");
  }
  const tree = ternary(0);
  if (p < tk.length) throw E("fazla ifade: '" + tk[p].v + "'");
  return tree;
}
function columns(tree, acc) {
  acc = acc || new Set();
  if (!tree || typeof tree !== "object") return acc;
  if ("c" in tree) acc.add(tree.c);
  for (const k of ["a", "b", "l", "r", "q"]) if (tree[k] && typeof tree[k] === "object") columns(tree[k], acc);
  for (const x of tree.args || []) columns(x, acc);
  return acc;
}
const toNum = (v) => { if (typeof v === "number") return Number.isFinite(v) ? v : 0; if (typeof v === "boolean") return v ? 1 : 0; if (v == null || v === "") return 0; const n = Number(String(v).replace(",", ".").replace(/[%\s]/g, "")); return Number.isFinite(n) ? n : 0; };
const items = (v) => v == null || v === "" ? [] : String(v).split(/[;\n]|,(?!\d)/).map((x) => x.trim()).filter(Boolean);
const fin = (x) => (Number.isFinite(x) ? x : 0);
function evalNode(n, row) {
  if ("n" in n) return n.n;
  if ("c" in n) return toNum(row[n.c]);
  if ("q" in n) return evalNode(n.q, row) ? evalNode(n.a, row) : evalNode(n.b, row);
  if ("u" in n) { const a = evalNode(n.a, row); return n.u === "-" ? -a : n.u === "!" ? (a ? 0 : 1) : a; }
  if ("b" in n) {
    if (n.b === "&&") return evalNode(n.l, row) && evalNode(n.r, row) ? 1 : 0;
    if (n.b === "||") return evalNode(n.l, row) || evalNode(n.r, row) ? 1 : 0;
    const l = evalNode(n.l, row), r = evalNode(n.r, row);
    switch (n.b) {
      case "+": return l + r; case "-": return l - r; case "*": return l * r;
      case "/": return r === 0 ? 0 : l / r; case "%": return r === 0 ? 0 : l % r; case "^": return fin(Math.pow(l, r));
      case "<": return l < r ? 1 : 0; case "<=": return l <= r ? 1 : 0; case ">": return l > r ? 1 : 0; case ">=": return l >= r ? 1 : 0;
      case "==": return l === r ? 1 : 0; case "!=": return l !== r ? 1 : 0;
    }
  }
  if ("f" in n) {
    const raw = n.args[0] && "c" in n.args[0] ? row[n.args[0].c] : undefined;
    if (n.f === "count") return new Set(items(raw).map((x) => x.toLocaleLowerCase("tr"))).size;
    if (n.f === "len") return raw == null ? 0 : String(raw).length;
    if (n.f === "has") return raw == null || raw === "" || raw === 0 || raw === "0" ? 0 : 1;
    if (n.f === "num") return toNum(raw);
    if (n.f === "if") return evalNode(n.args[0], row) ? evalNode(n.args[1], row) : evalNode(n.args[2], row);
    const a = n.args.map((x) => evalNode(x, row));
    switch (n.f) {
      case "min": return Math.min(...a); case "max": return Math.max(...a); case "sum": return a.reduce((s, x) => s + x, 0); case "avg": return a.reduce((s, x) => s + x, 0) / a.length;
      case "abs": return Math.abs(a[0]); case "sqrt": return a[0] < 0 ? 0 : Math.sqrt(a[0]);
      case "log": case "ln": return a[0] <= 0 ? 0 : Math.log(a[0]); case "log10": return a[0] <= 0 ? 0 : Math.log10(a[0]); case "log2": return a[0] <= 0 ? 0 : Math.log2(a[0]);
      case "exp": return fin(Math.exp(Math.min(a[0], 700)));
      case "round": { const k = Math.pow(10, Math.max(0, Math.min(6, Math.round(a[1] || 0)))); return Math.round(a[0] * k) / k; }
      case "floor": return Math.floor(a[0]); case "ceil": return Math.ceil(a[0]);
      case "clamp": return Math.min(Math.max(a[0], a[1]), a[2]); case "pow": return fin(Math.pow(a[0], a[1]));
      case "ratio": return a[1] === 0 ? 0 : a[0] / a[1];
    }
  }
  return 0;
}
function compile(src) { const tree = parse(src); return { tree, columns: [...columns(tree)], run: (row) => fin(evalNode(tree, row || {})) }; }
module.exports = { compile, parse, FUNCTIONS: Object.keys(FN), toNum };
