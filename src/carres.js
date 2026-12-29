// =========================================================================
//  LES CARRÉS — ce que la carte montre, chiffre par chiffre (POUR-ORCA §26)
//
//      arc-en-ciel = soleil × le plus fort de (météo, légende, chance)
//
//  Une seule grille de 1°, calculée ici, versée dans les pixels de formes.js :
//  un pixel vaut la plus forte de ses cases. La carte les peint, les étiquettes,
//  le piéton, la LED et le son les lisent : couleur et chiffre ne peuvent pas
//  diverger.
//  Tout avance d'heure en heure, comme la donnée : le soleil est pris au
//  milieu de l'heure.
// =========================================================================

import { solar, sunElev, meteoAt, legendSquares, chanceAt, SUN_MAX } from './sky.js';
import { view, centre, couloir, heureNow, wxOn, driftAt } from './view.js';
import { wxNote } from './weather.js';
import { versPixels, valeur, pixSous, casesDe, aRecevoir, recevoir } from './formes.js';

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

/**
 * Météo, légende et chance dans un carré de 1°, de 0 à 1, NON pondérées :
 * les boutons s'appliquent ensuite. Couloir entier et vraie météo : la note
 * connaît déjà la porte, case par case. Sinon le centre du carré décide.
 */
function propose(i, h, k, borne, wx, sun, out) {
  const [lo, hi] = borne, open = h > lo && h <= hi;
  const b = view.belief;
  out[0] = wx ? (open || (lo <= 0 && hi >= SUN_MAX) ? chiffre(wxNote(k, i)) : 0)
              : open && b.m > 0 ? meteoAt(lonOf(i), latOf(i), sun, driftAt(k)) : 0;
  out[1] = open && b.l > 0 ? legende(i) : 0;
  out[2] = open && b.c > 0 ? chanceAt(i, k, b.c, view.look.hasard) : 0;
}

let leg = null, legPortee = 0;
/** Les lieux de croyance ne bougent pas : refait seulement si la portée change. */
function legende(i) {
  if (legPortee !== view.look.portee) leg = legendSquares(legPortee = view.look.portee);
  return leg[i];
}

/** Les trois propositions d'une heure quelconque, dans le pixel AFFICHÉ sous un point. */
export function partsAt(lon, lat, k) {
  const sun = sunOf(k), borne = couloir(), wx = wxOn(), one = [0, 0, 0], best = [0, 0, 0];
  for (const j of casesDe(...pixSous(lon, lat))) {
    propose(j, sunElev(lonOf(j), latOf(j), sun), k, borne, wx, sun, one);
    for (let q = 0; q < 3; q++) if (one[q] > best[q]) best[q] = one[q];
  }
  return { m: best[0], l: best[1], c: best[2] };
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

const elev = new Float32Array(N);
/** La grille de 1°, de 0 à 100. Ligne 0 au sud. */
export const grille = new Uint8Array(N);
/** Ce que la carte montre au centre de chaque case de 1°, de 0 à 100. Ligne 0 au sud. */
export const shown = new Uint8Array(N);

let top = 0, keyHour = '', keyGrid = '', recus = 0, versees = -1;

/** Refait ce qui a changé. */
export function compose() {
  const k = heureNow(), wx = wxOn(), borne = couloir(), b = view.belief;
  const sun = sunOf(k);

  if (keyHour !== '' + k) {
    keyHour = '' + k;
    for (let i = 0; i < N; i++) elev[i] = sunElev(lonOf(i), latOf(i), sun);
  }

  const key = [k, wx, ...borne, b.m, b.l, b.c, view.look.trait90, view.look.portee, view.look.hasard].join();
  if (key === keyGrid && versees === recus) return;
  if (key !== keyGrid) {
    keyGrid = key;
    const p = [0, 0, 0];
    top = 0;
    for (let i = 0; i < N; i++) {
      propose(i, elev[i], k, borne, wx, sun, p);
      grille[i] = Math.round(Math.max(p[0] * b.m, p[1] * b.l, p[2] * b.c));
      if (grille[i] > top) top = grille[i];
    }
  }
  versees = recus;
  versPixels(grille, shown);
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

// ---------------------------------------------------------- le chargement
// À l'arrêt, le détail arrive : un temps, l'antenne, puis la barre, et les pixels
// se divisent, près du piéton d'abord. Ce qui est reçu le reste.
// shortcut: la durée est simulée, à remplacer par les vrais octets avec la source en direct (POUR-ORCA §23 D)

const ATTEND = 300, ECOUTE = 1100, COUPEE = 2200, PLEINE = 250;   // ms
const SOUS = 45;                             // px : « sous le piéton »

/** Ce qui se dessine à la place du chiffre (ink.js) : `phase` null, 'antenne', 'barre'
 *  ou 'coupee', depuis quand ; `debut` du signal ; `p`, la barre, de 0 à 1 ; `muet` :
 *  le détail est déjà là sous le piéton, le reste arrive sans rien dire. */
export const signal = { phase: null, depuis: 0, debut: 0, p: 0, muet: false };
let queue = null, since = 0;

/** La carte bouge, ou la durée change : on attendra de nouveau. */
export const restart = () => { queue = null; signal.phase = null; };

function phase(f, now) {
  if (signal.phase === f) return;
  if (!signal.phase) signal.debut = now;
  signal.phase = f; signal.depuis = now;
}

/** Le piéton est dans le couloir. Dehors, rien ne peut s'allumer sous lui : ni chiffre, ni chargement. */
export function dansCouloir() {
  const h = sunElev(...centre(), sunOf(heureNow())), [lo, hi] = couloir();
  return h > lo && h <= hi;
}

/** À l'arrêt. Rend le délai avant la prochaine image, en ms, ou 0. */
export function divide(now) {
  if (!dansCouloir()) { restart(); return 0; }   // HORAIRE et SENSIBILITÉ peuvent l'en sortir en plein chargement
  if (!queue) {
    queue = aRecevoir(); since = now; signal.p = 0;
    signal.muet = !queue.some(q => q.d < SOUS);
  }
  const t = now - since, fini = () => { queue = []; signal.phase = null; return 0; };
  if (!queue.length && !signal.phase) return 0;
  if (t < ATTEND) return ATTEND - t;
  if (t < ATTEND + ECOUTE) { phase('antenne', now); return 60; }
  if (!navigator.onLine) {
    phase('coupee', now);
    return now - signal.depuis > COUPEE ? fini() : 60;
  }
  phase('barre', now);
  const recu = (now - signal.depuis) / (view.look.charge * 1000);
  signal.p = Math.min(1, recu);
  while (queue.length && queue[queue.length - 1].at <= recu) { recevoir(queue.pop()); recus++; }
  return now - signal.depuis > view.look.charge * 1000 + PLEINE ? fini() : 33;
}
