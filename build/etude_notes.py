# Poser le 90 (POUR-ORCA §26 G) : la note brute de la météo, pluie × soleil,
# avant tout trait. À part : ni le robot ni la page ne l'appellent.
#
#     python build/etude_notes.py DOSSIER_DE_LA_DONNEE_FINE
#
# Trente villes, 2017-2025, heure par heure ; puis les carrés de 1° des trois
# jours de donnée fine. Écrit etude-notes.json dans ce dossier, et à côté
# etude-notes.npz : les notes elles-mêmes. Une ville déjà dans le .npz n'est
# pas redemandée ; si la règle change, l'effacer.

import json
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np

from etude_villes import ANS, CADENCE_S, COUT, COUT_MAX, VARS, VILLES, ask
from make_carres import notes, sin_elevation, squares, wet
from make_weather import sun_elevation

TRAIT = 0.301
CENTILES = (50, 90, 99, 99.9, 99.99, 99.999)
SEUILS = (0.3, 0.4, 0.5, 0.6, 0.8)
SIN42 = np.sin(np.radians(42))


def notes_ville(lat, lon, hourly):
    """La note de chaque heure de porte ouverte, au point, de 2017 à 2025."""
    pluie, neige, dni = (np.array(hourly[v], dtype=float) for v in VARS)
    eau = np.round(pluie - neige * 10 / 7, 3)
    eau = np.maximum(eau, np.concatenate(([np.nan], eau[:-1])))
    # Chaque valeur couvre l'heure qui précède : son milieu est à t - 30 min.
    milieu = [datetime.fromisoformat(t) - timedelta(minutes=30) for t in hourly["time"]]
    s = np.sin(np.radians([float(sun_elevation(lat, lon, m)) for m in milieu]))
    an = np.array([(m + timedelta(hours=lon / 15)).year for m in milieu])
    garde = (s > 0) & (s <= SIN42) & (an >= ANS[0]) & (an <= ANS[-1]) & ~np.isnan(eau + dni)
    # `notes` attend le soleil sur un plan horizontal et le redresse ; l'epsilon
    # rend 120 W/m² tout juste après l'aller-retour.
    plat = dni * np.maximum(s, 0.035) * (1 + 1e-12)
    return notes(eau[garde], plat[garde], s[garde]).astype(np.float32)


def resume(n):
    """Les chiffres demandés, sur toutes les heures (ou cases) de porte ouverte."""
    lit = n[n > 0]
    c = lambda v: {str(q): round(float(np.percentile(v, q)), 4) for q in CENTILES} if len(v) else None
    return {"nombre": len(n), "centiles": c(n), "la_plus_haute": round(float(n.max()), 4),
            "part_au_dessus_du_trait_pour_cent": round(100 * float((n > TRAIT).mean()), 4),
            "part_non_nulle_pour_cent": round(100 * float((n > 0).mean()), 3),
            "centiles_des_notes_non_nulles": c(lit)}


def villes(cache):
    fait = dict(np.load(cache)) if cache.exists() else {}
    reste = [v for v in VILLES if v[0] not in fait][:int(COUT_MAX / COUT)]
    print(f"{len(reste)} villes à relever, environ {len(reste) * COUT:.0f} appels.", flush=True)
    for nom, lat, lon, _ in reste:
        debut = time.monotonic()
        # Un jour de marge de chaque côté : l'heure solaire déborde de l'UTC.
        d = ask(latitude=lat, longitude=lon, hourly=",".join(VARS), timezone="UTC",
                start_date=f"{ANS[0] - 1}-12-31", end_date=f"{ANS[-1] + 1}-01-01")
        fait[nom] = notes_ville(lat, lon, d["hourly"])
        np.savez_compressed(cache, **fait)
        print(f"  {nom:26} la plus haute {fait[nom].max():.3f}", flush=True)
        time.sleep(max(0, CADENCE_S - (time.monotonic() - debut)))
    return fait


def fins(src):
    """Les trois jours de donnée fine : par heure, et les cases contre les carrés."""
    index = np.load(src / "grille.npz")["index_0125"]
    heures, cases, carres, avant = [], [], [], None
    for f in sorted(src.glob("fin-*.npz")):
        pluie, direct = wet(f, slice(None)), np.load(f)["soleil_direct"]
        jour = datetime.fromisoformat(f.stem[4:])
        for h in range(24):
            eau = pluie[h] if avant is None else np.maximum(pluie[h], avant)
            avant = pluie[h]
            s = sin_elevation(jour, h - 0.5)
            fine = notes(eau[index] / 10, direct[h][index], s)
            carre = squares(fine)
            heures.append({"heure": f"{f.stem[4:]} {h:02} h UTC",
                           "la_plus_haute": round(float(carre.max()), 4),
                           "carres_au_dessus": {str(x): int((carre > x).sum()) for x in SEUILS}})
            porte = (s > 0) & (s <= SIN42)
            cases.append(fine[porte].astype(np.float32))
            carres.append(carre[squares(porte) >= 0.5].astype(np.float32))
        print("  " + f.stem, flush=True)
    return {"par_heure": heures, "carres_de_1_degre": resume(np.concatenate(carres)),
            "cases_de_0125_degre": resume(np.concatenate(cases))}


def verifie_regle():
    """Quatre cases fabriquées : pleine, tout juste, trop peu d'eau, soleil trop haut."""
    s = np.sin(np.radians([30.0, 30.0, 30.0, 43.0]))
    plein = 1361 * 0.7 ** ((1 / s) ** 0.678) * s
    n = notes(np.array([2.0, 0.2, 0.1, 2.0]), plein, s)
    assert np.allclose(n, [1, 0.15, 0, 0]), n


def main(src):
    verifie_regle()
    fait = villes(src / "etude-notes.npz")
    par_ville = {v[0]: resume(fait[v[0]]) for v in VILLES if v[0] in fait}
    (src / "etude-notes.json").write_text(json.dumps({
        "regle": "note = pluie × soleil, de 0 à 1, avant le trait (ALGORITHME §13)",
        "sur_quoi": "toutes les heures de porte ouverte ; une heure sans arc possible vaut 0",
        "trait_actuel": TRAIT,
        "villes": {
            "periode": f"{ANS[0]}-{ANS[-1]}",
            "source": "Open-Meteo.com, archive-api, CC-BY 4.0 ; ECMWF IFS, environ 9 km, un point",
            "toutes_ensemble": resume(np.concatenate([fait[v] for v in par_ville])),
            "par_ville": par_ville},
        "donnee_fine": {"source": "DWD ICON mondial, par Open-Meteo.com, CC-BY 4.0", **fins(src)},
    }, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
