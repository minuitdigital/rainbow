// =========================================================================
//  LES CARRÉS — ce que la carte montre, chiffre par chiffre (POUR-ORCA §26 et §34)
//
//      arc-en-ciel = soleil × le plus fort de (météo, légende, chance)
//
//  Trois couches de petits carrés de 14 km, versées dans les pixels de formes.js :
//  un pixel vaut le plus fort de ce qu'il contient. La carte les peint, les étiquettes,
//  le piéton, la LED et le son les lisent : couleur et chiffre ne peuvent pas
//  diverger.
//  Tout avance d'heure en heure, comme la donnée : le soleil est pris au
//  milieu de l'heure.
// =========================================================================

import { solar, sunElev, meteoAt, chanceAt, LEGEND_POINTS, SUN_MAX } from './sky.js';
import { view, centre, couloir, heureNow, wxOn, driftAt } from './view.js';
import { notesDe, notesVues, noteEn, enAttente } from './weather.js';
import { verser, versFins, disque, montrer, niveau, valeur, enPlus } from './formes.js';

const NX = 360, N = NX * 180;
const lonOf = i => i % NX - 179.5, latOf = i => Math.floor(i / NX) - 89.5;

/** Le soleil de l'heure k (heures depuis 1970 ; k couvre l'heure qui précède). */
export const sunOf = k => solar(new Date((k - 0.5) * 3600000));

/** La note de la donnée fine → un chiffre entier, rendu de 0 à 1. `trait90` est la note qui vaut 90. */
const chiffre = note => Math.min(100, Math.round(note * 90 / view.look.trait90)) / 100;

// ------------------------------------------------------- les dix mots
// Mot pour mot TEXTES §4.
const MOTS = ['À peine…', 'Bof…', 'Timide…', 'Ça se peut', 'Ça vient !', 'Ça chauffe !',
              'Je le sens !', "J'y crois !", 'Presque sûr !', "J'en suis sûr !"];

/** Le mot d'un chiffre de 0 à 100 ; rien à 0. */
export const motDe = v => (v < 1 ? '' : MOTS[Math.min(9, Math.floor(v / 10))]);

// -------------------------------------------------- les trois propositions

// Chacune est une COUCHE : la liste de ses petits carrés, avec leur valeur (0 à 100)
// et la hauteur du soleil. LÉGENDES : calculée une fois pour toutes. MÉTÉO et CHANCE :
// quand l'heure change. Les boutons ne recalculent rien : ils dosent et ils masquent.

const RAYON_CHANCE = 0.7;                    // degrés

/** Le hasard fixe d'un petit carré, de 0 à 1 : les bords d'une tache ne sont pas un cercle. */
const grain = p => { p = Math.imul(p ^ 0x5bd1e995, 0x2c1b3c6d); p ^= p >>> 15; return (Math.imul(p, 0x297a2d39) >>> 0) / 4294967296; };
/** Une tache de croyance : pleine au centre, de moins en moins forte jusqu'à son rayon. */
const pente = (d, rayon) => Math.max(0, Math.min(1, 1.08 - d / rayon));
const tache = (lon, lat, rayon, v) => {
  const g = Math.round(lon * 97 + lat * 991), u = grain(g) * 6.28, w = grain(g + 1) * 6.28;   // sa forme à elle
  return disque(lon, lat, rayon, (d, p, a) => (d < 0.09 ? v
    : v * pente(d * (1.18 + 0.26 * Math.sin(2 * a + u) + 0.16 * Math.sin(5 * a + w)), rayon) * (0.68 + 0.32 * grain(p))));
};

// LA PLUIE SIMULÉE : le bruit de sky.js, posé tous les degrés et adouci entre deux, sur
// les cases de la vraie donnée. En mode dev, et pour une heure que le relevé n'a pas.
const MX = 2880;

/** La note simulée d'une case de 0,125°, de 0 à 255. `noeud(i)` : le bruit au centre de la case de 1° n° i. */
function adoucie(x, y, noeud) {
  const fx = (x + 0.5) / 8 - 0.5, fy = Math.max(0, Math.min(179, (y + 0.5) / 8 - 0.5));
  const x0 = Math.floor(fx), y0 = Math.min(178, Math.floor(fy)), u = fx - x0, w = fy - y0;
  const a = y0 * NX + (x0 + NX) % NX, b = y0 * NX + (x0 + 1) % NX;
  return Math.round(255 * ((noeud(a) * (1 - u) + noeud(b) * u) * (1 - w) + (noeud(a + NX) * (1 - u) + noeud(b + NX) * u) * w));
}

/** Toute la Terre, près de la porte seulement : { i, v }, comme un fichier d'heure.
 *  shortcut: vingt fois plus de cases qu'une vraie heure, 0,3 s ; à alléger si le mode dev accroche sur le Pi. */
function simuler(k) {
  const sun = sunOf(k), d = driftAt(k), bruit = new Float32Array(N), pres = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const h = sunElev(lonOf(i), latOf(i), sun);
    if (h < -3 || h > SUN_MAX + 3) continue;               // la marge : les voisins d'une case de la porte
    pres[i] = h > -1.5 && h < SUN_MAX + 1.5;
    bruit[i] = meteoAt(lonOf(i), latOf(i), sun, d);
  }
  const is = [], vs = [], noeud = i => bruit[i];
  for (let y = 0; y < 1440; y++) for (let X = 0; X < NX; X++) {
    if (!pres[(y >> 3) * NX + X]) continue;
    for (let x = X * 8; x < X * 8 + 8; x++) { const v = adoucie(x, y, noeud); if (v) { is.push(y * MX + x); vs.push(v); } }
  }
  return { i: Int32Array.from(is), v: Uint8Array.from(vs) };
}

/** La même, pour une seule case. */
function simulee(c, k) {
  const sun = sunOf(k), d = driftAt(k), x = c % MX;
  return adoucie(x, (c - x) / MX, i => meteoAt(lonOf(i), latOf(i), sun, d));
}

/** Les notes d'une heure ; null : elles arrivent ; false : pas dans le relevé, la pluie est simulée. */
const source = (k, demande) => (wxOn() ? demande(k) : enAttente() ? null : false);

let simule = false;
/** L'heure affichée est-elle jouée sur une pluie simulée ? */
export const pluieSimulee = () => simule;

let legendes = null, legPortee = 0;
function coucheLegendes() {
  if (legPortee !== view.look.portee) {
    legPortee = view.look.portee;
    legendes = fondre(LEGEND_POINTS.map(l => tache(l.lon, l.lat, legPortee, 100)));
  }
  return legendes;
}

/** Les tirages d'une heure, bouton au plus haut ; `i` : la case de 1° qui a tiré. */
const tirages = new Map();
function tirer(k) {
  if (!tirages.has(k)) {
    const out = [];
    for (let i = 0; i < N; i++) if (chanceAt(i, k, 100, view.look.hasard)) {
      out.push({ i, lon: lonOf(i) + grain(i * 7 + k) - 0.5, lat: latOf(i) + grain(i * 13 + k) - 0.5 });
    }
    tirages.set(k, out);
  }
  return tirages.get(k);
}

function fondre(listes) {
  const n = listes.reduce((a, l) => a + l.p.length, 0), p = new Int32Array(n), v = new Uint8Array(n);
  let o = 0;
  for (const l of listes) { p.set(l.p, o); v.set(l.v, o); o += l.p.length; }
  return { p, v };
}

/** Les trois propositions sous un point, à une heure quelconque. */
export function partsAt(lon, lat, k) {
  const sun = sunOf(k), [lo, hi] = couloir(), h = sunElev(lon, lat, sun), b = view.belief;
  if (h <= lo || h > hi) return { m: 0, l: 0, c: 0 };
  const loin = q => Math.hypot(q.lat - lat, ((q.lon - lon + 540) % 360 - 180) * Math.cos(lat * Math.PI / 180));
  const n = source(k, notesDe), ici = enPlus(lon, lat);
  let l = 0, c = 0;
  for (const q of LEGEND_POINTS) l = Math.max(l, pente(loin(q), view.look.portee));
  if (b.c > 0) for (const q of tirer(k)) {
    const d = loin(q);
    if (d < RAYON_CHANCE) c = Math.max(c, chanceAt(q.i, k, b.c, view.look.hasard) * pente(d, RAYON_CHANCE));
  }
  // Une heure passée hors du relevé ne vaut rien, sauf si toute la carte est simulée.
  const m = n ? chiffre(noteEn(n, ici) / 255) : n === false && simule ? Math.round(simulee(ici, k) / 2.55) / 100 : 0;
  return { m, l, c };
}

/** Le plus fort des trois, boutons compris : { v, qui }, qui = 'm', 'l' ou 'c'. */
export function plusFort(p) {
  let v = 0, qui = 'm';
  for (const q of ['m', 'l', 'c']) {
    const x = p[q] * view.belief[q] / 100;
    if (x > v) { v = x; qui = q; }
  }
  return { v, qui };
}

// ------------------------------------------------------------- la grille

/** Ce que la carte montre au centre de chaque case de 1°, de 0 à 100. Ligne 0 au sud. */
export const shown = new Uint8Array(N);

let top = 0, vues = null, serie = 0, keyMeteo = '', keyChance = '', keyGrid = '', niv = 0, meteo = null, chance = null;

/** Refait ce qui a changé, et rien d'autre. */
export function compose() {
  const k = heureNow(), notes = source(k, notesVues), borne = couloir(), b = view.belief, s = niveau();
  if (notes !== vues) { vues = notes; serie++; }          // arrivées, remplacées, ou perdues
  simule = notes === false;
  const key = [k, serie, ...borne, b.m, b.l, b.c, view.look.trait90, view.look.portee, view.look.hasard].join();
  if (key === keyGrid && s === niv) return;
  if (key !== keyGrid) {
    keyGrid = key;
    // L'heure a changé (ou un réglage de l'admin) : la météo.
    const km = [k, serie, view.look.trait90].join();
    if (km !== keyMeteo) { 
      keyMeteo = km;
      meteo = simule ? versFins(simuler(k), n => Math.round(n / 2.55))
            : notes && versFins(notes, n => Math.round(chiffre(n / 255) * 100));
    }
    // L'heure, ou le bouton CHANCE : il choisit combien de tirages comptent.
    const kc = [k, b.c, view.look.hasard].join();
    if (kc !== keyChance) {
      keyChance = kc;
      chance = b.c > 0 && fondre(tirer(k).map(q => [q, chanceAt(q.i, k, b.c, view.look.hasard)])
        .filter(([, v]) => v).map(([q, v]) => tache(q.lon, q.lat, RAYON_CHANCE, v * 100)));
    }
    const couches = [];
    if (meteo && b.m > 0) couches.push([meteo, b.m]);
    if (b.l > 0) couches.push([coucheLegendes(), b.l]);
    if (chance && b.c > 0) couches.push([chance, b.c]);
    top = verser(couches, borne, sunOf(k), k);
  }
  niv = s;
  montrer(s, shown);
}

/** Le chiffre affiché sous un point, de 0 à 1. */
export const valueAt = (lon, lat) => valeur(lon, lat) / 100;

/** Le plus fort de la Terre en ce moment, de 0 à 1. */
export const strongest = () => top / 100;

// ------------------------------------------------------------- la couleur
// Une valeur, une couleur. `v` de 0 à 1 ; rien (0) sous le seuil de l'admin.

/** La force de l'encre : ce que la LED lit aussi. */
export function peint(v) {
  const s = view.look.seuil;
  if (v <= 0 || v < s) return 0;
  return Math.min(1, (0.30 + 0.70 * Math.min(1, (v - s) / Math.max(1 - s, 1e-3))) * view.look.tache);
}

/** La couleur peinte sur le papier, [r, v, b] de 0 à 1 ; blanche hors d'une tache ou COULEUR sur –. */
export function teinte(v) {
  const L = view.look, force = L.grey > 0.5 ? 0 : peint(v);
  if (!force) return [1, 1, 1];
  const over = Math.min(1, (v - L.seuil) / Math.max(1 - L.seuil, 1e-3));
  let k = over * 0.75 + L.franges;
  if (view.pal) k = Math.floor(k * view.pal + 0.5) / view.pal;
  const c = [0, 2.0944, 4.1888].map(p => 0.5 + 0.5 * Math.cos(6.28318 * k + p));
  const m = (c[0] + c[1] + c[2]) * 0.3333;
  return c.map(a => {
    const h = Math.max(0, Math.min(1, 0.10 + 0.90 * (m + (a - m) * L.sat)));
    return 1 + (h - 1) * force;
  });
}

const lum = c => c.map(a => (a <= 0.04045 ? a / 12.92 : ((a + 0.055) / 1.055) ** 2.4))
  .reduce((s, a, i) => s + a * [0.2126, 0.7152, 0.0722][i], 0);

/** La même, éclaircie jusqu'à ce que le noir s'y lise (contraste 9), pour le fond d'une étiquette. */
export function fondDe(v) {
  let c = teinte(v);
  while ((lum(c) + 0.05) / 0.05 < 9) c = c.map(a => a + (1 - a) * 0.04);
  return `rgb(${c.map(a => Math.round(a * 255)).join(' ')})`;
}

/** Le piéton est dans le couloir. Dehors, rien ne peut s'allumer sous lui. */
export function dansCouloir() {
  const h = sunElev(...centre(), sunOf(heureNow())), [lo, hi] = couloir();
  return h > lo && h <= hi;
}
