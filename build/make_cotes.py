# Les côtes et les grands lacs, Natural Earth 1:10 m (domaine public), en trois finesses.
#
#     python make_cotes.py DOSSIER_GEOJSON SORTIE.bin
#     (ne_10m_coastline.geojson, ne_10m_lakes.geojson : github.com/nvkelso/natural-earth-vector)
#
# SORTIE, en gzip : pour chaque finesse et chaque sorte (côtes, lacs), le nombre de
# traits, puis chaque trait : son nombre de points, puis les écarts de longitude et de
# latitude en millièmes de degré. Tout en entiers à sept bits par octet.

import gzip
import json
import math
import sys
from pathlib import Path

import numpy as np

FINESSES = [(0.12, 0.25), (0.02, 0.01), (0.0035, 0.00015)]   # écart toléré, aire minimale (degrés)
AIRE_LAC = [4.0, 0.25, 0.02]


def traits(f):
    out = []
    for x in json.loads(Path(f).read_text(encoding="utf-8"))["features"]:
        g = x["geometry"]
        if not g:
            continue
        c = g["coordinates"]
        out += {"LineString": [c], "MultiLineString": c, "Polygon": c,
                "MultiPolygon": [r for p in c for r in p]}[g["type"]]
    return [np.array(p, float)[:, :2] for p in out]


def simplifie(p, tol):
    """Douglas-Peucker, les longitudes comptées à leur vraie largeur."""
    q = p * [max(math.cos(math.radians(p[:, 1].mean())), 0.1), 1]
    garde = np.zeros(len(p), bool)
    garde[[0, -1]] = True
    pile = [(0, len(p) - 1)]
    while pile:
        i, j = pile.pop()
        if j <= i + 1:
            continue
        a, d = q[i], q[j] - q[i]
        n, r = d @ d, q[i + 1:j] - q[i]
        t = np.clip(r @ d / n, 0, 1) if n else np.zeros(len(r))
        e = ((r - t[:, None] * d) ** 2).sum(1)
        k = int(e.argmax())
        if e[k] > tol * tol:
            k += i + 1
            garde[k] = True
            pile += [(i, k), (k, j)]
    return p[garde]


def aire(p):
    x, y = p[:, 0] * math.cos(math.radians(p[:, 1].mean())), p[:, 1]
    return abs(np.dot(x, np.roll(y, -1)) - np.dot(np.roll(x, -1), y)) / 2


out = bytearray()


def ecrit(x):
    while x > 127:
        out.append(x & 127 | 128)
        x >>= 7
    out.append(x)


src = Path(sys.argv[1])
cotes, lacs = traits(src / "ne_10m_coastline.geojson"), traits(src / "ne_10m_lakes.geojson")
for n, (tol, petit) in enumerate(FINESSES):
    for quoi, seuil in ((cotes, petit), (lacs, AIRE_LAC[n])):
        gard = [np.rint(simplifie(p, tol) * 1000).astype(int) for p in quoi
                if aire(p) >= seuil or not np.allclose(p[0], p[-1])]
        gard = [p for p in gard if len(p) > 1]
        ecrit(len(gard))
        px = py = 0
        for p in gard:
            ecrit(len(p))
            for x, y in p.tolist():
                for d in (x - px, y - py):
                    ecrit(d * 2 if d >= 0 else -d * 2 - 1)
                px, py = x, y
        print(f"finesse {n} : {len(gard)} traits, {sum(map(len, gard))} points")
Path(sys.argv[2]).write_bytes(gzip.compress(bytes(out), 9))
print(f"{Path(sys.argv[2]).stat().st_size / 1e3:.0f} Ko")
