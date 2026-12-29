# L'étude des villes : la part des heures de porte ouverte où la météo,
# de 2017 à 2025, permet un arc. À part : ni le robot ni la page ne l'appellent.
#
#     python build/etude_villes.py SORTIE.json
#
# Ajouter une ville : une ligne dans VILLES, puis relancer. Les villes déjà
# dans SORTIE.json, au même point, ne sont pas redemandées. Si la règle
# change, effacer SORTIE.json. Coupé en route, le script reprend.
#
# Quota : compté par adresse IP. Le relevé quotidien tourne chez GitHub ;
# depuis cette machine, ce script ne lui prend rien.

import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np

from make_weather import sun_elevation

API = "https://archive-api.open-meteo.com/v1/archive"
# Pas 2016 : l'archive y vient d'ERA5 (25 km), et de l'ECMWF IFS (9 km) ensuite.
ANS = range(2017, 2026)
VARS = ("precipitation", "snowfall", "direct_normal_irradiance")
SOLEIL_MAX, EAU_MIN, DNI_MIN = 42.0, 0.2, 120.0

# Coût lu dans l'en-tête X-RateLimit-Cost : 3 variables sur 10, par tranche
# de 14 jours ; puis un petit appel pour la case.
COUT = (len(ANS) * 365.25 + 2) / 14 * 3 / 10 + 1
# La moitié du plafond du jour : un relevé à la main (4 050) passe encore.
COUT_MAX = 5000
CADENCE_S = 9           # une ville toutes les 9 s : moins de 600 appels par minute

# Les trois premières sont les contrôles, en jours par an, sur la période du
# §17 B de POUR-ORCA. Quito : le §17 B donne 220,2 ; 227,6 accepté par
# l'auteur le 29/12/2026 (l'écart est tout entier en février et mars).
ANS_CONTROLE = range(2016, 2026)
CONTROLE = {"Paris": 67.0, "Quito": 227.6, "Le Caire": 9.0}
ECART_MAX = 1.0

VILLES = [
    ("Paris", 48.86, 2.35, "océanique"),
    ("Quito", -0.18, -78.47, "équateur, 2 850 m"),
    ("Le Caire", 30.04, 31.24, "désert"),
    ("Vancouver", 49.28, -123.12, "côte pluvieuse au pied des montagnes"),
    ("Chicago", 41.88, -87.63, "plaine, orages d'été"),
    ("Denver", 39.74, -104.99, "altitude, sec, orages"),
    ("La Havane", 23.11, -82.37, "Caraïbes, averses tropicales"),
    ("Manaus", -3.12, -60.02, "forêt équatoriale"),
    ("Lima", -12.05, -77.04, "désert de côte, brume"),
    ("Buenos Aires", -34.60, -58.38, "plaine humide"),
    ("Ushuaia", -54.80, -68.30, "froid, vent, soleil bas"),
    ("Bergen", 60.39, 5.32, "fjord, pluie très fréquente"),
    ("Tromsø", 69.65, 18.96, "arctique"),
    ("Niamey", 13.51, 2.11, "Sahel, courte saison de pluie"),
    ("Kinshasa", -4.32, 15.31, "équatorial"),
    ("Addis-Abeba", 9.03, 38.74, "haut plateau, 2 350 m"),
    ("Le Cap", -33.92, 18.42, "été sec"),
    ("Saint-Denis de La Réunion", -20.88, 55.45, "île à relief, alizés"),
    ("Riyad", 24.71, 46.68, "désert"),
    ("Tachkent", 41.30, 69.24, "steppe sèche"),
    ("Mumbai", 19.08, 72.88, "mousson"),
    ("Lhassa", 29.65, 91.14, "haut plateau, 3 650 m"),
    ("Singapour", 1.35, 103.82, "équatorial"),
    ("Séoul", 37.57, 126.98, "mousson tempérée"),
    ("Iakoutsk", 62.03, 129.73, "Sibérie, continental extrême"),
    ("Cairns", -16.92, 145.77, "tropical, côte"),
    ("Alice Springs", -23.70, 133.88, "désert intérieur"),
    ("Hobart", -42.88, 147.33, "océanique du sud"),
    ("Suva (Fidji)", -18.14, 178.44, "île tropicale"),
    ("Hilo (Hawaï)", 19.72, -155.08, "île à relief, alizés"),
]


def ask(**params):
    url = API + "?" + urllib.parse.urlencode(params, safe=",")
    for left in (2, 1, 0):
        try:
            with urllib.request.urlopen(url, timeout=180) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            # Un refus de quota ne s'insiste pas : ce qui est fait est gardé.
            if e.code < 500 or not left:
                sys.exit(f"Open-Meteo refuse ({e.code}) : "
                         f"{e.read().decode(errors='replace')}\n"
                         "Relancer plus tard : l'étude reprendra ici.")
        except OSError:
            if not left:
                raise
        time.sleep(15)


def case(lat, lon, model, jour):
    """La case d'un modèle : son centre, et son altitude moyenne (sans
    `elevation=nan`, l'API rend l'altitude du point, pas celle de la case)."""
    d = ask(latitude=lat, longitude=lon, models=model, hourly="precipitation",
            start_date=jour, end_date=jour, elevation="nan")
    return {"lat": round(d["latitude"], 3), "lon": round(d["longitude"], 3),
            "altitude_m": d["elevation"]}


def compte(lat, lon, hourly, ans=ANS):
    """Applique la règle. `hourly` : les listes de l'API, heures UTC."""
    pluie, neige, dni = (np.array(hourly[v], dtype=float) for v in VARS)
    # Arrondi : 0,3 - 0,1 doit atteindre 0,2.
    eau = np.round(pluie - neige * 10 / 7, 3)
    avant = np.concatenate(([np.nan], eau[:-1]))

    # Chaque valeur couvre l'heure qui précède : son milieu est à t - 30 min.
    milieu = [datetime.fromisoformat(t) - timedelta(minutes=30)
              for t in hourly["time"]]
    soleil = np.array([float(sun_elevation(lat, lon, m)) for m in milieu])
    local = [m + timedelta(hours=lon / 15) for m in milieu]
    an = np.array([m.year for m in local])
    mois = np.array([m.month for m in local])
    heure = np.array([m.hour for m in local])
    jour = np.array([m.toordinal() for m in local])

    porte = ((soleil > 0) & (soleil <= SOLEIL_MAX)
             & (an >= ans[0]) & (an <= ans[-1]))
    trou = porte & np.isnan(eau + avant + dni)
    porte &= ~trou
    oui = porte & (np.fmax(eau, avant) >= EAU_MIN) & (dni >= DNI_MIN)

    def part(masque):
        n = int(porte[masque].sum())
        return round(100 * int(oui[masque].sum()) / n, 1) if n else None

    def jours(masque):
        return len(set(jour[oui & masque]))

    m12 = range(1, 13)
    par_mois = [part(mois == m) for m in m12]
    pic = max((p, -m) for m, p in zip(m12, par_mois) if p is not None)
    return {
        "heures_porte": int(porte.sum()),
        "heures_comptees": int(oui.sum()),
        "heures_sans_donnee": int(trou.sum()),
        "moyenne": part(porte),
        "par_mois": par_mois,
        "heures_porte_par_mois": [int(porte[mois == m].sum()) for m in m12],
        "par_heure_solaire": [part(heure == h) for h in range(24)],
        "heures_porte_par_heure_solaire":
            [int(porte[heure == h].sum()) for h in range(24)],
        "pic": {"mois": -pic[1], "valeur": pic[0]},
        "jours_par_an": round(jours(porte) / len(ans), 1),
        "jours_par_mois": [round(jours(mois == m) / len(ans), 1) for m in m12],
        "jours_de_chaque_annee": {str(a): jours(an == a) for a in ans},
    }


def verifie_regle():
    """Un jour fabriqué, à l'équateur : la règle seule, sans réseau."""
    t0 = datetime(2020, 3, 20)
    h = {"time": [(t0 + timedelta(hours=k)).isoformat() for k in range(24)],
         "precipitation": [0.0] * 24, "snowfall": [0.0] * 24,
         "direct_normal_irradiance": [500.0] * 24}
    h["precipitation"][8] = 0.2     # de 7 h à 8 h : compte, et l'heure suivante
    h["precipitation"][12] = 5.0    # soleil trop haut
    h["precipitation"][16] = 1.0    # neige : ne compte pas
    h["snowfall"][16] = 0.7
    h["precipitation"][17] = 0.1    # trop peu
    r = compte(0.0, 0.0, h)
    assert r["heures_comptees"] == 2 and r["jours_par_an"] == 0.1, r
    assert r["par_heure_solaire"][7] == r["par_heure_solaire"][8] == 100, r


def main():
    verifie_regle()
    sortie = Path(sys.argv[1])
    fait = {}
    if sortie.exists():
        fait = {v["ville"]: v for v in
                json.loads(sortie.read_text(encoding="utf-8"))["villes"]}

    reste = [v for v in VILLES if v[0] not in fait
             or (fait[v[0]]["lat"], fait[v[0]]["lon"]) != v[1:3]]
    cout = len(reste) * COUT
    print(f"{len(reste)} villes à relever, {len(VILLES) - len(reste)} gardées. "
          f"Environ {cout:.0f} appels, {cout / 100:.0f} % du plafond du jour.")
    if cout > COUT_MAX:
        reste = reste[:int(COUT_MAX / COUT)]
        print(f"Trop pour un passage : {len(reste)} villes, relancer demain.")

    for nom, lat, lon, climat in reste:
        debut = time.monotonic()
        # Un jour de marge de chaque côté : l'heure solaire déborde de l'UTC.
        ans = ANS_CONTROLE if nom in CONTROLE else ANS
        d = ask(latitude=lat, longitude=lon, hourly=",".join(VARS),
                start_date=f"{ans[0] - 1}-12-31",
                end_date=f"{ANS[-1] + 1}-01-01", timezone="UTC")
        r = compte(lat, lon, d["hourly"])
        fait[nom] = {"ville": nom, "lat": lat, "lon": lon, "climat": climat, **r,
                     "case": case(lat, lon, "ecmwf_ifs", "2020-06-01")}
        print(f"  {nom:26} {r['moyenne']:5} %   pic {r['pic']['valeur']:5} % "
              f"(mois {r['pic']['mois']:2})   {r['jours_par_an']:5} j/an", flush=True)

        if nom in CONTROLE:
            j = compte(lat, lon, d["hourly"], ANS_CONTROLE)["jours_par_an"]
            print(f"    contrôle {ANS_CONTROLE[0]}-{ANS_CONTROLE[-1]} : {j} jours "
                  f"par an, {CONTROLE[nom]} attendus", flush=True)
            if abs(j - CONTROLE[nom]) > ECART_MAX:
                sys.exit(f"CONTRÔLE MANQUÉ : {nom}. Rien d'écrit pour cette "
                         "ville, arrêt.")

        sortie.write_text(json.dumps({
            "regle": "part des heures de porte ouverte (0° < soleil <= 42°, au "
                     "milieu de l'heure) avec au moins 0,2 mm d'eau liquide dans "
                     "l'heure ou la précédente et un rayonnement direct normal "
                     "d'au moins 120 W/m²",
            "unites": "moyenne, par_mois, par_heure_solaire et pic : sur 100 "
                      "heures de porte ouverte ; null = porte jamais ouverte",
            "ordre": "mois de janvier à décembre ; heure solaire moyenne du lieu, "
                     "0 = de 0 h à 1 h",
            "periode": f"{ANS[0]}-{ANS[-1]}",
            "source": "Open-Meteo.com, archive-api, CC-BY 4.0 ; modèle "
                      "ECMWF IFS, maille d'environ 9 km",
            "villes": [fait[v[0]] for v in VILLES if v[0] in fait],
        }, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        time.sleep(max(0, CADENCE_S - (time.monotonic() - debut)))


if __name__ == "__main__":
    main()
