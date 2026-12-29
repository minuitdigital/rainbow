// =========================================================================
//  LES PIXELS — la tache, collée au monde (POUR-ORCA §29 A)
//
//  Equal Earth est faite de rangées : le long d'un parallèle, tout est à
//  écart égal. On la découpe en rangées de même hauteur, et chaque rangée en
//  pixels aussi larges que hauts : il y en a moins près des pôles, comme dans
//  les grilles des modèles météo. Le nord restant en haut, un pixel est un
//  vrai carré, partout, et il avance avec la Terre. Il se divise en quatre,
//  deux fois : finesse 4 à l'arrivée, puis 2, puis 1.
//  Ce module tient la grille, ce qui est reçu, et le dessin ; les chiffres
//  viennent de carres.js.
// =========================================================================

import { DEG, YMAX, fy, theta, largeur, wrap180, inverseEE, RAD } from './projection.js';
import { view, scale, sy } from './view.js';
import { LEGENDS } from './legends.js';

const NX = 360, N = NX * 180;                // les cases de 1° de la donnée, ligne 0 au sud
const RANGS = 44, H4 = 2 * YMAX / RANGS;

/** Par rangée de base : unités de projection par radian, nombre de pixels. */
const K = [], NB = [];
for (let r = 0; r < RANGS; r++) {
  K[r] = largeur(theta(inverseEE(0, -YMAX + (r + 0.5) * H4)[1] * RAD));
  NB[r] = Math.round(2 * Math.PI * K[r] / H4);
}

/** Par finesse : le premier pixel de chaque rangée, la rangée de chaque pixel, sa valeur. */
const DEB = {}, RANG = {}, val = {};
for (const s of [4, 2, 1]) {
  const f = 4 / s, d = DEB[s] = [0];
  for (let r = 0; r < RANGS * f; r++) d.push(d[r] + NB[Math.floor(r / f)] * f);
  RANG[s] = new Uint8Array(d[RANGS * f]);
  for (let r = 0; r < RANGS * f; r++) RANG[s].fill(r, d[r], d[r + 1]);
  val[s] = new Uint8Array(d[RANGS * f]);
}
/** Ce qui est reçu : 1 si le pixel de finesse 4 (ou 2) est divisé. */
const recu = { 4: new Uint8Array(val[4].length), 2: new Uint8Array(val[2].length) };

// Un lieu posé sur un degré entier peut être au bord d'un pixel : sans
// arrondi, −60,0000000001 ferait lire le voisin.
const net = v => Math.round(v * 1e5) / 1e5;

/** Le pixel de finesse s sous un point. Pris au plus fin, pour que les trois s'emboîtent. */
function pixAt(s, lon, lat) {
  const r = Math.max(0, Math.min(4 * RANGS - 1, Math.floor((fy(theta(net(lat))) + YMAX) / H4 * 4)));
  const n = NB[r >> 2] * 4, i = Math.floor((net(lon) + 540) % 360 / 360 * n);
  return DEB[s][Math.floor(r / s)] + Math.floor(i / s);
}

/** Le centre d'un pixel, [lon, lat]. */
export function centrePix(s, p) {
  const r = RANG[s][p], n = DEB[s][r + 1] - DEB[s][r];
  return [(p - DEB[s][r] + 0.5) / n * 360 - 180, inverseEE(0, -YMAX + (r + 0.5) * H4 * s / 4)[1] * RAD];
}

/** La case de 1° sous un point. */
export const caseDe = (lon, lat) => Math.min(179, Math.floor(lat + 90)) * NX + Math.min(359, Math.floor(lon + 180));
/** Le pixel où tombe le centre de chaque case ; la case sous le centre de chaque pixel fin ; les lieux. */
const pres = {};
for (const s of [4, 2, 1]) pres[s] = Int32Array.from({ length: N }, (_, i) => pixAt(s, i % NX - 179.5, Math.floor(i / NX) - 89.5));
const coeur = Int32Array.from(val[1], (_, p) => caseDe(...centrePix(1, p)));
const LIEUX = LEGENDS.map(l => [pixAt(1, l.lon, l.lat), caseDe(l.lon, l.lat)]);

/** Le pixel affiché sous un point : [finesse, numéro]. */
export function pixSous(lon, lat) {
  const p4 = pixAt(4, lon, lat);
  if (!recu[4][p4]) return [4, p4];
  const p2 = pixAt(2, lon, lat);
  return recu[2][p2] ? [1, pixAt(1, lon, lat)] : [2, p2];
}
/** Le même, sous le centre d'une case de 1°. */
export const pixCase = i => (!recu[4][pres[4][i]] ? [4, pres[4][i]] : !recu[2][pres[2][i]] ? [2, pres[2][i]] : [1, pres[1][i]]);

/** Ce que dit le pixel affiché sous un point, de 0 à 100. */
export function valeur(lon, lat) { const [s, p] = pixSous(lon, lat); return val[s][p]; }

let vu = '', cases = [];
/** Les cases de 1° dont un pixel prend le plus fort. Le même pixel est demandé d'affilée. */
export function casesDe(s, p) {
  if (vu === s + ':' + p) return cases;
  vu = s + ':' + p;
  const out = new Set(), r = RANG[s][p], i = p - DEB[s][r];
  for (let c = 0; c < N; c++) if (pres[s][c] === p) out.add(c);
  for (let v = 0; v < s; v++) for (let u = 0; u < s; u++) out.add(coeur[DEB[1][r * s + v] + i * s + u]);
  for (const [q, c] of LIEUX) if (Math.floor(RANG[1][q] / s) === r && Math.floor((q - DEB[1][RANG[1][q]]) / s) === i) out.add(c);
  return cases = [...out];
}

/** De la grille de 1° aux pixels ; `shown` : ce que chaque case montre. */
export function versPixels(grille, shown) {
  const v1 = val[1];
  for (let p = 0; p < v1.length; p++) v1[p] = grille[coeur[p]];
  for (let i = 0; i < N; i++) if (grille[i] > v1[pres[1][i]]) v1[pres[1][i]] = grille[i];
  for (const [p, c] of LIEUX) if (grille[c] > v1[p]) v1[p] = grille[c];
  for (const s of [2, 4]) {
    const w = val[s / 2], D = DEB[s / 2];
    for (let p = 0; p < val[s].length; p++) {
      const r = RANG[s][p], i = 2 * (p - DEB[s][r]), a = D[2 * r] + i, b = D[2 * r + 1] + i;
      val[s][p] = Math.max(w[a], w[a + 1], w[b], w[b + 1]);
    }
  }
  for (let i = 0; i < N; i++) { const [s, p] = pixCase(i); shown[i] = val[s][p]; }
}

// ------------------------------------------------------------- le dessin

let cv = null, g = null;
export function initFormes(canvas) { cv = canvas; g = cv.getContext('2d'); }

/** Un pixel à l'écran : { x0, y0, x1, y1 }, au pixel réel, les voisins se touchent ; `autre` :
 *  l'abscisse de son autre moitié s'il est à cheval sur le bord du monde. */
function cadre(s, r, i) {
  const f = 4 / s, b = Math.floor(r / f), n = NB[b] * f, k = K[b] * scale(), cx = view.W / 2 + view.ox;
  const lam = wrap180((i + 0.5) / n * 360 - 180 - view.lon) * DEG, demi = Math.PI / n;
  const rond = v => Math.round(v * view.dpr) / view.dpr;
  return { x0: rond(cx + (lam - demi) * k), y0: rond(sy(-YMAX + (r + 1) * H4 / f)),
           x1: rond(cx + (lam + demi) * k), y1: rond(sy(-YMAX + r * H4 / f)),
           autre: Math.abs(lam) + demi > Math.PI ? rond(cx + (lam - demi - Math.sign(lam) * 2 * Math.PI) * k) : null };
}

/** Le bord de la Terre, en chemin. */
export function bordDuMonde(c) {
  c.beginPath();
  for (const s of [1, -1]) for (let a = -90; a <= 90; a += 3) {
    const t = theta(a * s);
    c.lineTo(view.W / 2 + view.ox + s * Math.PI * largeur(t) * scale(), sy(fy(t)));
  }
  c.closePath();
}

/** La tache entière. `teinte` : la couleur d'un chiffre de 0 à 1 (carres.js). */
export function peindre(teinte) {
  const w = Math.round(view.W * view.dpr), h = Math.round(view.H * view.dpr);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  g.clearRect(0, 0, view.W, view.H);
  if (view.cut.tache || view.look.grey > 0.5) return;
  const encre = [], couleur = v => (encre[v] ??= `rgb(${teinte(v / 100).map(a => Math.round(a * 255))})`);
  const pose = (s, r, i) => {
    const p = DEB[s][r] + i, v = val[s][p];
    if (!v) return;                          // rien dedans, à aucune finesse
    if (s > 1 && recu[s][p]) {
      for (let k = 0; k < 4; k++) pose(s / 2, 2 * r + (k >> 1), 2 * i + (k & 1));
      return;
    }
    const { x0, y0, x1, y1, autre } = cadre(s, r, i);
    if (y1 < 0 || y0 > view.H) return;
    g.fillStyle = couleur(v);
    if (x1 > 0 && x0 < view.W) g.fillRect(x0, y0, x1 - x0, y1 - y0);
    if (autre !== null) g.fillRect(autre, y0, x1 - x0, y1 - y0);
  };
  g.save();
  bordDuMonde(g); g.clip();
  for (let r = 0; r < RANGS; r++) for (let i = 0; i < NB[r]; i++) pose(4, r, i);
  g.restore();
}

// ------------------------------------------------------- ce qui se reçoit

const RAYON = 280;                           // px autour du piéton

/** Les pixels à diviser, le prochain à la fin. `at` : quand, de 0 à 1 ; du plus près au plus loin. `d` : à combien de px du piéton. */
export function aRecevoir() {
  const cx = view.W / 2 + view.ox, cy = view.H / 2, out = [];
  const voir = (s, r, i, debut) => {
    const p = DEB[s][r] + i, { x0, y0, x1, y1 } = cadre(s, r, i);
    const d = Math.hypot(Math.max(x0 - cx, 0, cx - x1), Math.max(y0 - cy, 0, cy - y1)) / RAYON;
    if (d >= 1) return;
    if (!recu[s][p]) out.push({ at: debut + 0.48 * d, d: d * RAYON, s, p });
    if (s === 4) for (let k = 0; k < 4; k++) voir(2, 2 * r + (k >> 1), 2 * i + (k & 1), 0.5);
  };
  for (let r = 0; r < RANGS; r++) for (let i = 0; i < NB[r]; i++) voir(4, r, i, 0);
  return out.sort((a, b) => b.at - a.at);
}

export const recevoir = ({ s, p }) => { recu[s][p] = 1; };
