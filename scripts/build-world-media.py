# Dunya takim arsivindeki (frc-takim-arsivi JSON) gomulu logo ve fotograflari
# kucultulmus WebP dosyalarina cevirir. Siteye gomulmez; statik dosya olarak sunulur.
# Kullanim: python3 -I scripts/build-world-media.py <arsiv.json>
# Cikti: team-media/<no>/logo.webp, team-media/<no>/<i>.webp, api/_data/world-media.json
import base64, io, json, os, re, sys
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "team-media")
Image.MAX_IMAGE_PIXELS = 40_000_000

def decode(u):
    m = re.match(r"^data:image/[a-z0-9.+-]+;base64,(.+)$", u or "", re.S | re.I)
    if not m:
        return None
    try:
        im = Image.open(io.BytesIO(base64.b64decode(m.group(1))))
        im.load()
        return im
    except Exception:
        return None

def save(im, path, size, q):
    im = im.convert("RGBA") if im.mode in ("P", "LA", "RGBA") else im.convert("RGB")
    im.thumbnail((size, size))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path, "WEBP", quality=q, method=6)

def main():
    teams = json.load(open(sys.argv[1], encoding="utf-8"))["takimlar"]
    manifest, nl, nf, bad = {}, 0, 0, 0
    for t in teams:
        n = t.get("no")
        if not isinstance(n, int) or n < 1:
            continue
        rec = {}
        lg = t.get("logo")
        if isinstance(lg, str) and lg.startswith("data:"):
            im = decode(lg)
            if im:
                save(im, os.path.join(OUT, str(n), "logo.webp"), 256, 85)
                rec["logo"] = "/team-media/%d/logo.webp" % n
                nl += 1
            else:
                bad += 1
        photos = []
        for i, f in enumerate(t.get("fotolar") or []):
            if not (isinstance(f, str) and f.startswith("data:")):
                continue
            im = decode(f)
            if not im:
                bad += 1
                continue
            p = "%d/%d.webp" % (n, len(photos) + 1)
            save(im, os.path.join(OUT, p), 1024, 65)
            photos.append("/team-media/" + p)
            nf += 1
        if photos:
            rec["photos"] = photos
        if rec:
            manifest[str(n)] = rec
    with open(os.path.join(ROOT, "api", "_data", "world-media.json"), "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, separators=(",", ":"))
    print("%d logo, %d foto, %d bozuk gorsel atlandi" % (nl, nf, bad))

main()
