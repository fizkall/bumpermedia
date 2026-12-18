// Turk FRC takimlarini APK'ya gomer: node android-okul/gen-teams.js
// Kaynak: Bumper dunya arsivi (api/_world). Cikti: app/src/main/assets/teams.json
const path = require("path"), fs = require("fs");
const W = require(path.join(__dirname, "..", "api", "_world"));
(async () => {
  const d = await W.data();
  const L = [...d.byNumber.values()].filter((t) => /^(turkey|türkiye|turkiye)$/i.test(t.country || "")).sort((a, b) => a.number - b.number)
    .map((t) => [t.number, t.name || "", t.school || "", t.city || "", t.state || ""]);
  const out = path.join(__dirname, "app", "src", "main", "assets", "teams.json");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ t: Date.now(), source: "bumpermedia.online dunya arsivi", teams: L }));
  console.log(L.length + " takim -> " + out);
})();
