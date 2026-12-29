// =========================================================================
//  LES CARRÉS — ce que la carte montre, chiffre par chiffre (POUR-ORCA §26)
//
//      arc-en-ciel = soleil × le plus fort de (météo, légende, chance)
//
//  Une seule grille de 1°, calculée ici : le shader la peint, les étiquettes,
//  le piéton, la LED et le son la lisent. Couleur et chiffre ne peuvent donc
//  pas diverger. Un carré de 2° ou de 4° vaut le plus fort de ses carrés de 1°.
//  Tout avance d'heure en heure, comme la donnée : le soleil est pris au
//  milieu de l'heure.
// =========================================================================

import { DEG, wrap180, flatten, geoVec, matT } from './projection.js';
import { solar, sunElev, meteoAt, legendSquares, chanceAt, SUN_MAX } from './sky.js';
import { view, sx, sy, scale, couloir, heureNow, wxOn, driftAt } from './view.js';
import { wxNote } from './weather.js';

const NX = 360, NY = 180, N = NX * NY;
const lonOf = i => i % NX - 179.5, latOf = i => Math.floor(i / NX) - 89.5;

// Un lieu posé sur un degré entier est au bord d'un carré : la rotation de la
// carte (float32) rend −60,0000004 au lieu de −60, et ferait lire le voisin.
const net = v => Math.round(v * 1e5) / 1e5;

/** Le numéro du carré de 1° sous un point. MIROIR de src/shader.js. */
export const caseAt = (lon, lat) =>
  Math.max(0, Math.min(179, Math.floor(net(lat) + 90))) * NX
  + Math.max(0, Math.min(359, Math.floor(net(lon) + 180)));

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

/** Les trois propositions d'une heure quelconque, dans le carré AFFICHÉ sous un point. */
export function partsAt(lon, lat, k) {
  const i = caseAt(lon, lat), s = tailleOf(i), x0 = i % NX, y0 = Math.floor(i / NX);
  const sun = sunOf(k), borne = couloir(), wx = wxOn(), one = [0, 0, 0], best = [0, 0, 0];
  for (let y = y0 - y0 % s, n = y + s; y < n; y++)
    for (let x = x0 - x0 % s, m = x + s; x < m; x++) {
      const j = y * NX + x;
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
const g1 = new Uint8Array(N);
const best = { 2: new Uint8Array(N / 4), 4: new Uint8Array(N / 16) };
/** Ce que la carte montre, de 0 à 100, par carré de 1°. Ligne 0 au sud. */
export const shown = new Uint8Array(N);
/** La taille du carré affiché, en degrés : 4 à l'arrivée, 1 au plus fin. */
const taille = new Uint8Array(N).fill(4);
export const tailleOf = i => view.carre || taille[i];

let top = 0, keyHour = '', keyGrid = '', keyShown = '', divided = 0;

/** Refait ce qui a changé. true si l'image de la carte n'est plus la même. */
export function compose() {
  const k = heureNow(), wx = wxOn(), borne = couloir(), b = view.belief;
  const sun = sunOf(k);

  if (keyHour !== '' + k) {
    keyHour = '' + k;
    for (let i = 0; i < N; i++) elev[i] = sunElev(lonOf(i), latOf(i), sun);
  }

  const key = [k, wx, ...borne, b.m, b.l, b.c, view.look.trait90, view.look.portee, view.look.hasard].join();
  if (key !== keyGrid) {
    keyGrid = key;
    const p = [0, 0, 0];
    top = 0;
    best[2].fill(0);
    best[4].fill(0);
    for (let i = 0; i < N; i++) {
      propose(i, elev[i], k, borne, wx, sun, p);
      const v = Math.round(Math.max(p[0] * b.m, p[1] * b.l, p[2] * b.c));
      g1[i] = v;
      if (v > top) top = v;
      for (const s of [2, 4]) {
        const j = bloc(i, s);
        if (v > best[s][j]) best[s][j] = v;
      }
    }
  }

  const now = key + '|' + view.carre + '|' + divided;
  if (now === keyShown) return false;
  keyShown = now;
  for (let i = 0; i < N; i++) {
    const s = tailleOf(i);
    shown[i] = s === 1 ? g1[i] : best[s][bloc(i, s)];
  }
  return true;
}

/** Le numéro du carré de `s` degrés qui contient le carré de 1° n° i. */
const bloc = (i, s) => Math.floor(Math.floor(i / NX) / s) * (NX / s) + Math.floor(i % NX / s);

/** Le chiffre affiché sous un point, de 0 à 1. */
export const valueAt = (lon, lat) => shown[caseAt(lon, lat)] / 100;

/** Le plus fort de la Terre en ce moment, de 0 à 1. */
export const strongest = () => top / 100;

// ------------------------------------------------------------- la couleur
// MIROIR de src/shader.js, contrôlé par build/check_mirror.mjs : une valeur,
// une couleur. `v` de 0 à 1 ; rien (0) sous le seuil de l'admin.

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

// ----------------------------------------------------------- la division
// À l'arrêt, les carrés se divisent, près du piéton d'abord : 4°, 2°, 1°.
// Ce qui est divisé le reste (DECISIONS §26). La durée est un essai : admin.

const NEAR = { 4: 300, 2: 200 };       // px autour du piéton
let queue = null, since = 0;

/** La carte bouge, ou la durée change : on attendra de nouveau. */
export const restart = () => { queue = null; };

function plan() {
  const Rt = matT(view.R), cx = view.W / 2 + view.ox, cy = view.H / 2;
  const out = [];
  /** L'écart au piéton, en px, du bord du carré et non de son centre. */
  const far = (x, y, s) => {
    const f = flatten(Rt, geoVec(wrap180(x - 180 + s / 2), y - 90 + s / 2));
    return Math.max(0, Math.hypot(sx(f[0]) - cx, sy(f[1]) - cy) - 0.7 * s * DEG * scale());
  };
  for (let y = 0; y < NY; y += 4) for (let x = 0; x < NX; x += 4) {
    const d = far(x, y, 4);
    if (d >= NEAR[4]) continue;
    if (taille[y * NX + x] === 4) out.push({ at: 0.15 + 0.35 * d / NEAR[4], x, y, s: 4 });
    for (let v = 0; v < 4; v += 2) for (let u = 0; u < 4; u += 2) {
      if (taille[(y + v) * NX + x + u] === 1) continue;
      const e = far(x + u, y + v, 2);
      if (e < NEAR[2]) out.push({ at: 0.55 + 0.45 * e / NEAR[2], x: x + u, y: y + v, s: 2 });
    }
  }
  return out.sort((a, b) => b.at - a.at);         // le prochain à la fin
}

/** À l'arrêt. Rend le délai avant la prochaine division, en ms, ou 0. */
export function divide(now) {
  if (view.carre) return 0;
  if (!queue) { queue = plan(); since = now; }
  const dur = view.look.division * 1000;
  while (queue.length && since + queue[queue.length - 1].at * dur <= now) {
    const { x, y, s } = queue.pop();
    for (let v = 0; v < s; v++) taille.fill(s / 2, (y + v) * NX + x, (y + v) * NX + x + s);
    divided++;
  }
  return queue.length ? Math.max(60, since + queue[queue.length - 1].at * dur - now) : 0;
}
