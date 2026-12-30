# La donnée fine de trois jours réels, pour juger l'algorithme sur une planche.
# À part : ni le robot ni la page ne l'appellent.
#
#     pip install numpy scipy pillow omfiles      (Python 64 bits)
#     python build/make_fine.py 2026-12-28 DOSSIER            relève
#     python build/make_fine.py 2026-12-28 DOSSIER --poids    mesure seulement
#
# Source : ICON mondial (DWD) par Open-Meteo, sur AWS, sans clé ni quota,
# gardé sept jours. Le jour demandé, la veille et le lendemain, à l'heure.

import json
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

S3 = "https://openmeteo.s3.amazonaws.com"
MODEL = "dwd_icon_global_native"
# nom chez nous : (nom Open-Meteo, facteur vers l'entier rangé)
VARS = {"pluie": ("rain", 10), "averses": ("showers", 10),
        "soleil_direct": ("direct_radiation", 1)}
BLOCK = 2 << 20
INDEX_DEG = 0.125


class Blocks:
    """Lecture à distance par blocs de 2 Mo : le lecteur demande des morceaux
    d'un kilo-octet, une requête chacun prendrait des minutes par fichier."""

    def __init__(self):
        self.got = {}

    def ask(self, path, **kw):
        for left in (3, 2, 1, 0):
            try:
                with urllib.request.urlopen(
                        urllib.request.Request(path, **kw), timeout=60) as r:
                    return r.headers, r.read()
            except OSError:
                if not left:
                    raise
                time.sleep(3)

    def size(self, path):
        return int(self.ask(path, method="HEAD")[0]["Content-Length"])

    def block(self, path, i):
        if i not in self.got:
            span = f"bytes={i * BLOCK}-{(i + 1) * BLOCK - 1}"
            self.got[i] = self.ask(path, headers={"Range": span})[1]
        return self.got[i]

    def cat_file(self, path, start, end, **_):
        a, z = start // BLOCK, (end - 1) // BLOCK
        data = b"".join(self.block(path, i) for i in range(a, z + 1))
        return data[start - a * BLOCK:end - a * BLOCK]


def run_for(hour, last_run):
    """Le passage le plus frais qui porte cette heure. Jamais son premier
    pas : pluie et soleil sont des cumuls de l'heure écoulée, il est vide."""
    h = hour - timedelta(hours=1)
    return min(h.replace(hour=h.hour // 6 * 6), last_run)


def fetch(hour, last_run):
    from omfiles import OmFileReader
    run = run_for(hour, last_run)
    url = f"{S3}/data_spatial/{MODEL}/{run:%Y/%m/%d/%H%MZ}/{hour:%Y-%m-%dT%H%M}.om"
    root = OmFileReader.from_fsspec(Blocks(), url)
    out = []
    for name, k in VARS.values():
        a = root.get_child_by_name(name)[:].ravel() * k
        q = np.rint(a)
        assert np.isfinite(a).all() and a.min() >= 0 and np.abs(a - q).max() < 0.05, url
        out.append(q.astype(np.uint16))
    return out


def unit(lat, lon):
    la, lo = np.radians(lat), np.radians(lon)
    return np.stack([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)], -1)


def centres(deg):
    return (np.arange(round(180 / deg)) * deg - 90 + deg / 2,
            np.arange(round(360 / deg)) * deg - 180 + deg / 2)


def nearest(lat, lon, deg):
    """Pour chaque case d'une grille régulière, le numéro du triangle le plus
    proche. Ligne 0 au sud, colonne 0 à -180°, comme weather.png."""
    from scipy.spatial import cKDTree
    glat, glon = np.meshgrid(*centres(deg), indexing="ij")
    return cKDTree(unit(lat, lon)).query(unit(glat, glon), workers=-1)[1].astype(np.int32)


def gather(ref, dest):
    from omfiles import OmFileReader
    hours = [ref + timedelta(hours=h) for h in range(-24, 48)]
    last_run = ref + timedelta(hours=12)

    url = f"{S3}/data/{MODEL}/static/coordinates.om"
    co = OmFileReader.from_fsspec(Blocks(), url)
    lat, lon = (co.get_child_by_name(n)[:].ravel() for n in ("lat", "lon"))
    np.savez_compressed(dest / "grille.npz", lat=lat, lon=lon,
                        index_0125=nearest(lat, lon, INDEX_DEG))
    print("grille écrite", flush=True)

    def save(d):
        day = hours[d * 24:(d + 1) * 24]
        with ThreadPoolExecutor(8) as ex:
            got = list(ex.map(lambda h: fetch(h, last_run), day))
        np.savez_compressed(dest / f"fin-{day[0]:%Y-%m-%d}.npz",
                            **{n: np.stack([g[i] for g in got])
                               for i, n in enumerate(VARS)})
        print(f"{day[0]:%Y-%m-%d} écrit", flush=True)

    with ThreadPoolExecutor(3) as ex:
        list(ex.map(save, range(3)))

    iso = "%Y-%m-%dT%H:%M:%SZ"
    (dest / "fin.json").write_text(json.dumps({
        "modele": "ICON mondial (DWD), environ 13 km, grille en triangles",
        "cases": int(lat.size),
        "fichiers": [f"fin-{hours[i]:%Y-%m-%d}.npz" for i in (0, 24, 48)],
        "forme": "(24 heures, cases)",
        "unites": {"pluie": "dixieme de mm en une heure, eau liquide",
                   "averses": "dixieme de mm en une heure, eau liquide",
                   "soleil_direct": "W/m2, plan horizontal, moyenne de l'heure"},
        "heures": [h.strftime(iso) for h in hours],
        "chaque_valeur": "couvre l'heure qui PRECEDE l'heure indiquee",
        "passages": [run_for(h, last_run).strftime(iso) for h in hours],
        "index_0125": "grille reguliere de 0,125 deg : 1440 lignes du sud au nord, "
                      "2880 colonnes de -180 a 180",
        "source": "Deutscher Wetterdienst (DWD), par Open-Meteo.com, CC-BY 4.0"
    }, indent=2) + "\n", encoding="utf-8")


def weigh(ref, dest):
    """Ce que pèserait le fichier de la page : un PNG comme weather.png (pluie
    en R, clarté en G), 72 heures, chaque case étant la moyenne des triangles."""
    from PIL import Image
    from make_weather import clear_sky_direct, sun_elevation
    g = np.load(dest / "grille.npz")
    lat, lon = g["lat"], g["lon"]
    days = [np.load(p) for p in sorted(dest.glob("fin-*.npz"))]
    wet = np.concatenate([d["pluie"] + d["averses"] for d in days])
    sun = np.concatenate([d["soleil_direct"] for d in days])

    def one(deg):
        la, lo = centres(deg)
        ny, nx = la.size, lo.size
        cell = (np.minimum((lat + 90) / deg, ny - 1).astype(int) * nx
                + np.minimum((lon + 180) / deg, nx - 1).astype(int))
        n = np.bincount(cell, minlength=ny * nx)
        hole = np.flatnonzero(n == 0)
        near = nearest(lat, lon, deg).ravel()[hole] if hole.size else hole
        glat, glon = np.meshgrid(la, lo, indexing="ij")

        def mean(v):
            m = np.bincount(cell, v, ny * nx) / np.maximum(n, 1)
            m[hole] = v[near]
            return m.reshape(ny, nx)

        atlas = np.zeros((72 * ny, nx, 3), np.uint8)
        for k in range(72):
            top = clear_sky_direct(sun_elevation(glat, glon,
                                   ref + timedelta(hours=k - 24.5)))
            part = atlas[k * ny:(k + 1) * ny]
            part[..., 0] = np.rint(255 * (1 - np.exp(-mean(wet[k]) / 12)))
            part[..., 1] = np.rint(255 * np.where(
                top > 3, np.clip(mean(sun[k]) / np.maximum(top, 1e-3), 0, 1), 0))
        path = dest / f"_poids-{deg}.png"
        Image.fromarray(atlas).save(path)
        size = path.stat().st_size
        path.unlink()
        print(f"{deg}° : {nx} x {ny}, 72 h, {size / 1e6:.1f} Mo "
              f"({hole.size} cases sans triangle)", flush=True)

    with ThreadPoolExecutor(3) as ex:
        list(ex.map(one, (0.25, 0.5, 1.0)))


if __name__ == "__main__":
    ref = datetime.fromisoformat(sys.argv[1]).replace(tzinfo=timezone.utc)
    dest = Path(sys.argv[2])
    dest.mkdir(parents=True, exist_ok=True)
    (weigh if "--poids" in sys.argv else gather)(ref, dest)
