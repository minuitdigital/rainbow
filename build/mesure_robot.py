# Mesurer le robot avant de l'écrire (POUR-ORCA §34 A) : lire la donnée fine,
# calculer les notes, écrire un fichier par heure. Ne publie rien.
# Le calcul est celui de VISUELS\proto-carres\notes_listes.py, dans les notes.
#
#     pip install numpy scipy pillow omfiles      (Python 64 bits)
#     python build/mesure_robot.py algo SORTIE            les 72 heures de donnees-algo, relues sur AWS
#     python build/mesure_robot.py algo SORTIE DOSSIER    les mêmes, lues dans donnees-algo
#     python build/mesure_robot.py 120 SORTIE             de 24 h avant à 96 h après maintenant

import gzip
import hashlib
import json
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter

from make_carres import LAT, notes, sin_elevation
from make_fine import INDEX_DEG, MODEL, S3, Blocks, fetch, nearest

HORAIRE = 78  # au-delà, le modèle ne donne plus qu'une valeur toutes les trois heures


def dire(titre, texte):
    print(f"::notice title={titre}::{texte}", flush=True)


def memoire():
    try:
        import resource
    except ImportError:  # Windows
        return "?"
    return f"{resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024:.0f} Mo"


def pas(heure, passage):
    """L'heure du fichier qui couvre `heure`, et combien d'heures il cumule."""
    loin = round((heure - passage) / timedelta(hours=1))
    if loin <= HORAIRE:
        return heure, 1
    return heure + timedelta(hours=-loin % 3), 3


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


def telecharger(heures, passage, tmp):
    fichiers = sorted({pas(h, passage)[0] for h in heures})

    def un(h):
        pluie, averses, soleil = fetch(h, passage)
        np.save(tmp / f"{h:%Y%m%d%H}.npy", np.stack([pluie + averses, soleil]))

    with ThreadPoolExecutor(8) as ex:
        list(ex.map(un, fichiers))
    return len(fichiers)


def grille():
    from omfiles import OmFileReader
    co = OmFileReader.from_fsspec(Blocks(), f"{S3}/data/{MODEL}/static/coordinates.om")
    return nearest(*(co.get_child_by_name(n)[:].ravel() for n in ("lat", "lon")), INDEX_DEG)


def calculer(champs, idx, sortie):
    """`champs` : (heure, eau en dixièmes de mm, soleil), dans l'ordre."""
    avant, poids, resume, tout = None, [], [], hashlib.sha256()
    for k, (heure, eau, soleil) in enumerate(champs):
        jour = heure.replace(hour=0)
        n = notes((eau if avant is None else np.maximum(eau, avant))[idx] / 10,
                  soleil[idx].astype("f4"), sin_elevation(jour, heure.hour - .5)).astype("f4")
        avant = eau
        q = np.rint(np.sqrt(n * near(n, 20)) * 255).astype("u1")
        brut = liste(q)
        gz = gzip.compress(brut, 9)
        (sortie / f"{k:03d}.bin").write_bytes(gz)
        poids.append(len(gz))
        tout.update(brut)
        resume.append(f"{np.count_nonzero(q)}:{q.sum()}")
    return poids, resume, tout.hexdigest()


def lire_algo(src):
    for f in sorted(src.glob("fin-*.npz")):
        z = np.load(f)
        eau, soleil = z["pluie"] + z["averses"], z["soleil_direct"]
        for h in range(24):
            yield datetime.fromisoformat(f.stem[4:]).replace(hour=h), eau[h], soleil[h]


def main(quoi, sortie, src=None):
    sortie.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        if src:
            champs, idx = lire_algo(src), np.load(src / "grille.npz")["index_0125"]
        else:
            if quoi == "algo":
                debut, nt = datetime(2026, 12, 27, tzinfo=timezone.utc), 72
                passage = datetime(2026, 12, 28, 12, tzinfo=timezone.utc)
            else:
                nt = int(quoi)
                debut = (datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
                         - timedelta(hours=24))
                d = Blocks().ask(f"{S3}/data_spatial/{MODEL}/latest.json")[1]
                passage = datetime.fromisoformat(json.loads(d)["reference_time"])
            heures = [debut + timedelta(hours=h) for h in range(nt)]
            t = time.perf_counter()
            n = telecharger(heures, passage, tmp)
            dire("téléchargement", f"{time.perf_counter() - t:.0f} s, {n} fichiers pour {nt} heures, "
                 f"depuis {debut:%d/%m %Hh}, passage {passage:%d/%m %Hh}, mémoire au plus {memoire()}")
            t = time.perf_counter()
            idx = grille()
            dire("grille", f"{time.perf_counter() - t:.0f} s, mémoire au plus {memoire()}")

            def lire():
                for h in heures:
                    f, cumul = pas(h, passage)
                    eau, soleil = np.load(tmp / f"{f:%Y%m%d%H}.npy")
                    # shortcut: la pluie des trois heures est répartie également et le soleil
                    # reste leur moyenne ; à décider avant l'étape B.
                    yield h, eau if cumul == 1 else eau / cumul, soleil
            champs = lire()

        t = time.perf_counter()
        poids, resume, somme = calculer(champs, idx, sortie)
        dire("calcul", f"{time.perf_counter() - t:.0f} s, mémoire au plus {memoire()}")
        dire("poids", f"{len(poids)} fichiers, {sum(poids) / 1e6:.2f} Mo en tout, par heure "
             f"{min(poids) / 1e3:.0f} à {max(poids) / 1e3:.0f} Ko, moyenne {np.mean(poids) / 1e3:.0f} Ko")
        dire("empreinte", f"{somme} {' '.join(resume)}")


if __name__ == "__main__":
    h = datetime(2026, 1, 1)
    assert [pas(h + timedelta(hours=k), h) for k in (78, 79, 81, 82)] == [
        (h + timedelta(hours=k), c) for k, c in ((78, 1), (81, 3), (81, 3), (84, 3))]
    main(sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3]) if len(sys.argv) > 3 else None)
