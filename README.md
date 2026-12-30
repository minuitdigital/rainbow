# Estimateur d'arcs-en-ciel

Une carte du monde où s'allument les endroits où un arc-en-ciel est sur le
point de paraître.

C'est une œuvre, pas un produit : un tableau, une plaque d'inox sablé et,
derrière, un écran LCD ; des boutons, des interrupteurs et un joystick sous
la main du spectateur. Ce dépôt en contient la carte, qui tourne aussi dans
un navigateur, sur ordinateur et sur téléphone :
<https://minuitdigital.github.io/rainbow/>

Le sujet est poétique avant d'être scientifique. Mais le calcul repose sur
de vraies prévisions météo. La carte estime, elle ne prédit pas.

## La carte

Projection **Equal Earth** : chaque pays y garde sa surface réelle. Le nord
est toujours en haut. Pas de frontières, des villes. Le relief et les fonds
marins en aplats de gris, sur papier blanc.

Là où un arc peut paraître, une **tache** s'allume. Elle est faite de
carrés. De loin, un grand carré porte le chiffre de son meilleur endroit.
Approchez : il se découpe, jusqu'à 14 km de côté. De près, les carrés
faibles s'effacent, il reste le cœur.

La couleur dit le chiffre : une même valeur a la même couleur partout.

## Le calcul

```
Arc-en-ciel = soleil × le plus fort de (météo, légende, chance)
```

**La porte.** Le soleil doit se tenir entre l'horizon et 42°. Au-delà, le
centre de l'arc passe sous l'horizon et il n'y a plus rien à voir. Cette
seule contrainte dessine un anneau autour de la Terre. C'est la seule partie
exacte du calcul.

**La croyance.** La porte ouverte, il y a trois raisons d'y croire. Dans
chaque carré, une seule parle : la plus forte. Elles ne s'ajoutent pas.

- **météo** — la pluie, et la **trouée** : le rayonnement direct qui arrive
  au sol. C'est ce qui est vrai.
- **légende** — la croyance attachée au lieu. C'est ce qu'on raconte.
- **chance** — des carrés au hasard. C'est ce qui n'a pas de raison.

Au départ, la météo parle seule. Le spectateur règle les trois.

Le chiffre s'appelle la **présence** : une chance de trouver un arc, de 1 à
100. Un mot l'accompagne, de « À peine… » à « J'en suis sûr ! ».

## La météo

Le **relevé** vient du modèle ICON du service météo allemand (DWD), par
Open-Meteo : la pluie et le rayonnement direct, heure par heure, en cases de
14 km, sur toute la Terre, d'hier à trois jours.

Quatre fois par jour, un robot le lit, calcule la note de chaque case et
publie un petit fichier par heure. La page n'appelle aucun service : elle lit
ces fichiers. Si une heure manque, la pluie est simulée, et la page l'écrit.

## Les lieux de croyance

Vingt-trois endroits où l'on croit beaucoup à l'arc-en-ciel. Chacun dit sa
croyance quand on s'approche, et chacun dit d'où elle vient. Quand rien
n'est établi, la carte l'écrit : « sans source ».

Seize photos d'arcs sont posées là où elles ont été prises.

## Les étiquettes

Une tache porte une étiquette, posée sur son point le plus fort : le chiffre
et son mot. Le **piéton** porte le sien : la valeur de la carte sous ses
pieds. Un arc-en-ciel n'existe pas *à un endroit*, il existe *pour
quelqu'un*.

Quand le piéton arrive sur une tache, elle dit de quel côté regarder et la
ville la plus proche. Au plus près, elle dit le temps qu'il reste.

## Se déplacer

| | |
|---|---|
| glisser | à gauche et à droite, sans fin ; en haut et en bas, jusqu'aux pôles |
| deux doigts | zoomer, sur un écran tactile |
| molette | zoom vers le curseur, jusqu'à ×32 |
| double-clic | zoom ×2 ; avec Maj, on recule |
| flèches | déplacement par pas |
| `+` `−` | zoom |
| `0` | recentrer |
| `i` | afficher ou cacher l'interface |
| `?` | l'explication |
| `f` | plein écran |

## Ouvrir la page chez soi

Un double-clic sur `index.html` ne suffit pas : il faut un serveur.

```bash
python serve.py
```

puis <http://localhost:8000>. Pas `python -m http.server`, dont le cache
mélange les versions. Le relevé n'est pas dans le dépôt : sans lui, la pluie
est simulée.

## Sources et crédits

- Projection **Equal Earth** — Šavrič, Patterson & Jenny (2018)
- Altitudes et bathymétrie — **ETOPO 2022**, NOAA NCEI
- Traits de côte, lacs, lieux habités — **Natural Earth**
- Pluie et rayonnement direct — [Weather data by Open-Meteo.com](https://open-meteo.com/),
  licence CC-BY 4.0 ; modèle ICON, DWD
- Typographie — **Fragment Mono** ; **Iosevka** pour les étiquettes
- Les sources des lieux de croyance sont dans `src/legends.js`, lieu par lieu
- Les auteurs et les licences des photos sont dans `src/photos.js`
