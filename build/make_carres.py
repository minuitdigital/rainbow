# Les carrés de la page : la note de chaque carré de 1°, heure par heure, sur
# trois jours, d'après la donnée fine de make_fine.py. La règle : POUR-ORCA §26 B.
#
#     pip install numpy pillow
#     python build/make_carres.py DOSSIER_DE_LA_DONNEE_FINE
#
# Écrit data/carres.png : 72 tranches de 180 lignes (ligne 0 au sud) sur 360
# colonnes (colonne 0 à -180°). La note, de 0 à 1, sur 16 bits : R fort, G faible.

import json
import math
import sys
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "data"
LAT = np.arange(1440) * 0.125 - 90 + 0.0625
LON = np.arange(2880) * 0.125 - 180 + 0.0625


def sin_elevation(day, hour):
    """Le sinus de la hauteur du soleil, sur la grille de 0,125°, à l'heure UTC
    donnée. Déclinaison et équation du temps (minutes) fixes pour la journée,
    comme sur la planche."""
    n = day.timetuple().tm_yday
    d = math.radians(-23.44 * math.cos(2 * math.pi * (n + 10) / 365))
    b = 2 * math.pi * (n - 81) / 364
    eot = 9.87 * math.sin(2 * b) - 7.53 * math.cos(b) - 1.5 * math.sin(b)
    turn = np.radians(15 * (hour + eot / 60 - 12) + LON)
    p = np.radians(LAT)[:, None]
    return np.sin(p) * math.sin(d) + np.cos(p) * math.cos(d) * np.cos(turn)


def notes(water, direct, s):
    """La note de chaque case. `water` en mm, `direct` en W/m² à plat."""
    low = np.maximum(s, 0.035)
    dni = direct / low
    clear = 1361 * 0.7 ** ((1 / low) ** 0.678)
    rain = np.clip(0.15 + 0.85 * (water - 0.2) / 1.8, 0, 1)
    sunny = np.clip(0.15 + 0.85 * (dni / clear - 0.15) / 0.60, 0, 1)
    door = (s > 0) & (s <= math.sin(math.radians(42)))
    # L'eau est rangée en dixièmes : 0,2 tombe juste, à l'arrondi près.
    return np.where(door & (water >= 0.2 - 1e-9) & (dni >= 120), rain * sunny, 0)


def squares(cells):
    return cells.reshape(180, 8, 360, 8).mean(axis=(1, 3))


def wet(path, hours):
    day = np.load(path)
    return day["pluie"][hours] + day["averses"][hours]


def one_day(path, eve):
    """Les 24 tranches d'un jour. `eve` : le fichier de la veille, pour l'heure
    d'avant minuit ; None le premier jour."""
    index = np.load(path.parent / "grille.npz")["index_0125"]
    rain, direct = wet(path, slice(None)), np.load(path)["soleil_direct"]
    before = wet(eve, 23) if eve else rain[0]
    day, out = datetime.fromisoformat(path.stem[4:]), []
    for h in range(24):
        water = np.maximum(rain[h], before)
        before = rain[h]
        out.append(squares(notes(water[index] / 10, direct[h][index],
                                 sin_elevation(day, h - 0.5))))
    return out


def main(src):
    files = sorted(src.glob("fin-*.npz"))
    t0 = datetime.fromisoformat(files[0].stem[4:])
    with ProcessPoolExecutor(3) as ex:
        atlas = sum(ex.map(one_day, files, [None, *files[:-1]]), [])

    q = np.rint(np.concatenate(atlas) * 65535).astype(np.uint16)
    rgb = np.stack([q >> 8, q & 255, np.zeros_like(q)], -1).astype(np.uint8)
    Image.fromarray(rgb).save(OUT / "carres.png", optimize=True)
    (OUT / "carres.json").write_text(json.dumps({
        "t0": t0.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "reference": files[1].stem[4:],
        "nx": 360, "ny": 180, "nt": len(atlas), "step_h": 1,
        "made": json.loads((src / "fin.json").read_text(encoding="utf-8"))["passages"][-1],
        "chaque_valeur": "couvre l'heure qui PRECEDE l'heure indiquee",
        "source": "Deutscher Wetterdienst (DWD), par Open-Meteo.com, CC-BY 4.0"
    }, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
