# Le robot (POUR-ORCA §34 B) : la note de chaque case de 0,125°, heure par heure,
# toute la Terre. Le calcul est celui de VISUELS\proto-carres\notes_listes.py.
#
#     pip install numpy scipy pillow omfiles      (Python 64 bits)
#     python build/make_notes.py
#
# Écrit data/heures/AAAAMMJJHH.bin, un fichier par heure UTC (elle couvre l'heure qui
# PRÉCÈDE), puis data/heures.json. Tout est calculé avant d'écrire : une panne, ou un
# passage du modèle à moitié publié, laisse les fichiers d'avant.

import gzip
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter

from make_carres import LAT, OUT, notes, sin_elevation
from make_fine import INDEX_DEG, MODEL, S3, Blocks, fetch, nearest

AVANT, HORAIRE = 24, 78  # après 78 h, le modèle n'a plus qu'une valeur toutes les 3 heures
H = timedelta(hours=1)
ISO = "%Y-%m-%dT%H:%M:%SZ"


def near(n, km):
    """La moyenne des environs : gaussienne, même distance partout, par bandes de latitude."""
    s = km / 13.9
    out, r = gaussian_filter(n, (s, 0), mode=("nearest", "wrap")), np.zeros_like(n)
    c = np.maximum(np.cos(np.radians(LAT)), .1)
    b = np.round(np.log(1 / c) / .15).astype(int)
    for q in np.unique(b):
        m = np.where(b == q)[0]
        r[m] = gaussian_filter(out[m], (0, s * np.exp(q * .15)), mode=("nearest", "wrap"))
    return r


def cases(eau, avant, soleil, heure, idx):
    """Les notes d'une heure, de 0 à 255. `eau`, et `avant` l'heure d'avant, en dixièmes de mm."""
    n = notes(np.maximum(eau, avant)[idx] / 10, soleil[idx].astype("f4"),
              sin_elevation(heure, heure.hour - .5)).astype("f4")
    return np.rint(np.sqrt(n * near(n, 20)) * 255).astype("u1")  # zéro reste zéro


def liste(a):
    """Le nombre de cases non nulles (4 octets), leurs valeurs, puis les écarts entre
    leurs numéros, sept bits par octet. Ligne 0 au sud, colonne 0 à -180 degrés."""
    a = a.ravel()
    i = np.flatnonzero(a)
    b = bytearray()
    for x in np.diff(i, prepend=0).tolist():
        while x > 127:
            b.append(x & 127 | 128)
            x >>= 7
        b.append(x)
    return len(i).to_bytes(4, "little") + a[i].tobytes() + bytes(b)


def grille():
    from omfiles import OmFileReader
    co = OmFileReader.from_fsspec(Blocks(), f"{S3}/data/{MODEL}/static/coordinates.om")
    return nearest(*(co.get_child_by_name(n)[:].ravel() for n in ("lat", "lon")), INDEX_DEG)


def dernier():
    """Le dernier passage du modèle, et les heures qu'il porte."""
    d = json.loads(Blocks().ask(f"{S3}/data_spatial/{MODEL}/latest.json")[1])
    if not d["completed"]:
        raise SystemExit("passage du modèle à moitié publié : rien n'est changé")
    return (datetime.fromisoformat(d["reference_time"]),
            {datetime.fromisoformat(t) for t in d["valid_times"]})


def relever(data, maintenant):
    passage, portees = dernier()
    dossier, fiche = data / "heures", data / "heures.json"
    if fiche.exists():
        fait = datetime.fromisoformat(json.loads(fiche.read_text(encoding="utf-8"))["made"])
        if fait >= passage:
            print(f"rien à faire : le passage {fait:%d/%m %Hh} est déjà là", flush=True)
            return

    debut, fin = maintenant.replace(minute=0, second=0, microsecond=0) - AVANT * H, passage + HORAIRE * H
    heures = [debut + k * H for k in range((fin - debut) // H + 1)]
    fichier = {h: dossier / f"{h:%Y%m%d%H}.bin" for h in heures}
    # Le modèle n'a pas d'heure passée : celles déjà faites se gardent ; s'il en manque,
    # `fetch` les prend dans le passage d'avant.
    a_faire = [h for h in heures if h > passage or not fichier[h].exists()]
    if trous := [f"{h:%d/%m %Hh}" for h in a_faire if h > passage and h not in portees]:
        raise SystemExit(f"heures absentes du passage : {', '.join(trous)} ; rien n'est changé")

    besoin = sorted({g for h in a_faire for g in (h - H, h)})

    def lire(h):
        pluie, averses, soleil = fetch(h, passage)
        return pluie + averses, soleil

    with ThreadPoolExecutor(8) as ex:
        champs = dict(zip(besoin, ex.map(lire, besoin)))
    idx = grille()
    neufs = {fichier[h]: gzip.compress(liste(cases(champs[h][0], champs[h - H][0], champs[h][1], h, idx)), 9)
             for h in a_faire}

    dossier.mkdir(parents=True, exist_ok=True)
    for f, octets in neufs.items():
        f.write_bytes(octets)
    fiche.write_text(json.dumps({
        "t0": debut.strftime(ISO), "t1": fin.strftime(ISO), "made": passage.strftime(ISO),
        "chaque_valeur": "couvre l'heure qui PRECEDE l'heure indiquee",
        "source": "Deutscher Wetterdienst (DWD), par Open-Meteo.com, CC-BY 4.0"
    }, indent=2) + "\n", encoding="utf-8")
    for f in set(dossier.glob("*.bin")) - set(fichier.values()):
        f.unlink()
    print(f"passage {passage:%d/%m %Hh} : {len(heures)} heures, du {debut:%d/%m %Hh} au {fin:%d/%m %Hh} UTC ; "
          f"{len(a_faire)} calculées, {len(heures) - len(a_faire)} gardées ; "
          f"{sum(f.stat().st_size for f in fichier.values()) / 1e6:.1f} Mo", flush=True)


if __name__ == "__main__":
    relever(OUT, datetime.now(timezone.utc))
