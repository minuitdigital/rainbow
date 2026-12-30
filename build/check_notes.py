# Les fichiers du robot, sans réseau : la fin à 78 h, les heures gardées, les pannes.
#
#     python build/check_notes.py         quelques secondes, mêmes paquets que make_notes.py

import json
import tempfile
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

import make_notes as m

H = m.H
P = datetime(2026, 12, 28, 12, tzinfo=timezone.utc)
lues = []


def modele(passage, dernier_pas=180):
    """Un passage : toutes les heures jusqu'à 78, puis une sur trois."""
    m.dernier = lambda: (passage, {passage + k * H for k in range(dernier_pas + 1) if k <= 78 or k % 3 == 0})


def lire(heure, passage):
    lues.append(heure)
    v = np.array([passage.day * 4 + passage.hour // 6], "u2")  # la valeur dit de quel passage elle vient
    return v, v * 0, v


def photo(d):
    return {f.name: f.read_bytes() for f in d.rglob("*") if f.is_file()}


def echoue(d, maintenant):
    avant = photo(d)
    try:
        m.relever(d, maintenant)
    except (Exception, SystemExit):
        assert photo(d) == avant, "un échec a touché aux fichiers"
        return
    raise AssertionError("l'échec n'a pas été vu")


dernier = m.dernier
m.fetch, m.grille = lire, lambda: None
m.cases = lambda eau, avant, soleil, heure, idx: eau.astype("u1")

with tempfile.TemporaryDirectory() as tmp:
    d = Path(tmp)
    modele(P)
    m.relever(d, P + 6.7 * H)
    un, fiche = photo(d / "heures"), json.loads((d / "heures.json").read_text(encoding="utf-8"))
    assert (fiche["t0"], fiche["t1"], fiche["made"]) == (
        "2026-12-27T18:00:00Z", "2026-12-31T18:00:00Z", "2026-12-28T12:00:00Z")
    assert min(un) == "2026122718.bin" and max(un) == "2026123118.bin" and len(un) == 97
    assert max(lues) == P + 78 * H, "une valeur de 3 heures a été lue"

    m.relever(d, P + 8 * H)
    assert photo(d / "heures") == un, "le même passage a été refait"

    # Les pannes, au passage suivant : AWS muet, une heure absente, un fichier absent, un passage inachevé.
    Q, tard = P + 6 * H, P + 10.7 * H

    def muet(*_):
        raise OSError("AWS en panne")
    m.dernier = muet
    echoue(d, tard)
    modele(Q, 40)
    echoue(d, tard)
    modele(Q)
    m.fetch = lambda h, p: muet() if h == Q + 50 * H else lire(h, p)
    echoue(d, tard)
    m.fetch = lire
    m.dernier, m.Blocks.ask = dernier, lambda *_: (None, b'{"completed": false}')
    echoue(d, tard)

    # Puis le passage arrive : les heures passées restent, les autres sont refaites.
    modele(Q)
    m.relever(d, tard)
    deux, limite = photo(d / "heures"), f"{Q:%Y%m%d%H}.bin"
    assert min(deux) == "2026122722.bin" and max(deux) == "2027010100.bin" and len(deux) == 99
    assert all((deux[n] == un[n]) == (n <= limite) for n in deux if n in un)

print("ok : fin à 78 h, heures passées gardées, quatre pannes sans dégât")
