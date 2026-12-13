#!/usr/bin/env python3
"""FRC Okul Verisi uygulamasinin "Tum ulkeler" CSV'sinden api/_data/school-seed.json uretir.

Kullanim: python3 scripts/build-school-seed.py frc_okul_TUMU_hepsi_YYYY-MM-DD.csv

Cikti, depodaki school/teams.json ile ayni kayit bicimindedir ({ teams: { [no]: school } }).
_school.js depoda kaydi olmayan takimlar icin bu dosyayi kullanir; depo (haftalik is,
LGS yuklemesi, yonetici duzeltmeleri) her zaman onceliklidir.
Sadece gercek okul verisi tasiyan satirlar alinir (ABD: NCES eslesmesi, Turkiye: LGS satiri);
geri kalan durumlar (okul disi kurum, birlesik takim, okul yok) zaten canli olarak hesaplanir.
"""
import csv
import json
import sys
from datetime import date

ATTR_US = "Urban Institute Education Data Portal (NCES CCD, EDFacts), Open Data Commons Attribution"
ATTR_LGS = "2026 LGS taban puanları"
CCD_YEAR = 2022
LGS_YEAR = 2026

US_STATUS = {"Otomatik eşleşti": "auto", "Onay bekliyor": "review", "Elle onaylandı": "manual"}
TR_STATUS = {"LGS listesinde": "auto", "Özel/BİLSEM – LGS yok": "private", "LGS listesinde yok": "none"}


def num(v):
    v = (v or "").strip()
    if not v:
        return None
    try:
        f = float(v)
    except ValueError:
        return None
    return int(f) if f.is_integer() else f


def s(v):
    v = (v or "").strip()
    return v or None


def build(path):
    at = date.today().isoformat()
    out = {}
    lgs_n = 0
    with open(path, encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    # LGS yuzdelik dilimi uygulamada FRC okullari icinde (ulke geneli) hesaplandi
    lgs_scope = sum(1 for r in rows if r["ulke"] == "Turkey" and num(r["lgs_taban_en_yuksek"]) is not None)
    for r in rows:
        n = num(r["takim_no"])
        if not n:
            continue
        label = r["eslesme"]
        if r["ulke"] == "USA" and label in US_STATUS and s(r["nces_id"]):
            match = {"status": US_STATUS[label], "by": "uygulama", "at": at}
            if num(r["guven"]) is not None:
                match["confidence"] = num(r["guven"])
            ind = []
            if num(r["mezuniyet_orani"]) is not None:
                ind.append({"key": "grad_rate", "label": "Mezuniyet oranı", "value": num(r["mezuniyet_orani"]), "unit": "%",
                            "source": "EDFacts", "year": num(r["mezuniyet_yili"]), "percentile": num(r["mezuniyet_eyalet_dilimi"]), "scope": "state"})
            if num(r["ucretsiz_indirimli_ogle_yuzde"]) is not None:
                ind.append({"key": "frl_pct", "label": "Ücretsiz/indirimli öğle", "value": num(r["ucretsiz_indirimli_ogle_yuzde"]), "unit": "%",
                            "source": "NCES CCD", "year": CCD_YEAR})
            out[n] = {"name": s(r["okul_adi_ccd"]), "sourceName": s(r["okul_bumper"]), "country": "USA", "source": "nces", "id": s(r["nces_id"]),
                      "type": s(r["okul_turu"]), "city": None, "enrollment": num(r["ogrenci_sayisi"]), "match": match, "indicators": ind, "attribution": ATTR_US}
        elif r["ulke"] == "Turkey" and label in TR_STATUS:
            st = TR_STATUS[label]
            hi, lo = num(r["lgs_taban_en_yuksek"]), num(r["lgs_taban_en_dusuk"])
            ind = []
            if hi is not None:
                lgs_n += 1
                ind.append({"key": "lgs_max", "label": "LGS taban (en yüksek)", "value": hi, "source": "LGS", "year": LGS_YEAR,
                            "percentile": num(r["lgs_dilim"]), "scope": "country", "scopeSize": lgs_scope})
                if lo is not None:
                    ind.append({"key": "lgs_min", "label": "LGS taban (en düşük)", "value": lo, "source": "LGS", "year": LGS_YEAR})
            out[n] = {"name": s(r["lgs_okul"]) or (s(r["okul_bumper"]) if st != "auto" else None), "sourceName": s(r["okul_bumper"]), "country": "Turkey",
                      "source": "lgs", "city": s(r["lgs_il_ilce"]), "type": "Devlet" if hi is not None else ("Özel / BİLSEM" if st == "private" else None),
                      "match": {"status": st, "by": "uygulama", "at": at}, "indicators": ind, "attribution": ATTR_LGS}
    for v in out.values():  # bos alanlari at
        for k in [k for k, x in v.items() if x is None]:
            del v[k]
    return {"generatedAt": at, "source": "FRC Okul Verisi uygulaması (CSV dışa aktarımı)", "count": len(out), "lgsCount": lgs_n,
            "teams": {str(k): out[k] for k in sorted(out)}}


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    data = build(sys.argv[1])
    with open("api/_data/school-seed.json", "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print(data["count"], "takım,", data["lgsCount"], "LGS puanlı")
