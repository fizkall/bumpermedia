// Ziyaretcinin ulkesi (Vercel'in x-vercel-ip-country basligi) ve buna gore site dili.
//   GET /api/geo -> { country: "TR", lang: "tr" }  (Turkiye disi: "en"; bilinmiyorsa country null, lang null)
// IP adresi okunmaz ve saklanmaz; sadece Vercel'in verdigi iki harfli ulke kodu kullanilir.
"use strict";
module.exports = function handler(req, res) {
  const raw = String((req.headers && req.headers["x-vercel-ip-country"]) || "").toUpperCase();
  const country = /^[A-Z]{2}$/.test(raw) ? raw : null;
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Vary", "x-vercel-ip-country");
  res.end(JSON.stringify({ country, lang: country ? (country === "TR" ? "tr" : "en") : null }));
};
