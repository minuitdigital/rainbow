// =========================================================================
//  LES PIXELS — la tache, collée au monde (POUR-ORCA §29 A)
//
//  Equal Earth est faite de rangées : le long d'un parallèle, tout est à
//  écart égal. On la découpe en rangées de même hauteur, et chaque rangée en
//  pixels aussi larges que hauts : il y en a moins près des pôles, comme dans
//  les grilles des modèles météo. Le nord restant en haut, un pixel est un
//  vrai carré, partout, et il avance avec la Terre. Il se divise en quatre
//  quand on zoome, de 4° à 14 km (POUR-ORCA §34).
//  Ce module tient la grille et le dessin ; les chiffres viennent de carres.js.
// =========================================================================

import { DEG, YMAX, fy, theta, largeur, wrap180, inverseEE, RAD } from './projection.js';
import { view, scale, sy } from './view.js';
import { sunElev } from './sky.js';

const NX = 360, N = NX * 180;                // les cases de 1° de la croyance, ligne 0 au sud
const MX = 2880;                             // les cases de 0,125° de la météo
const RANGS = 44, H4 = 2 * YMAX / RANGS;
const GROS = 32, TAILLES = [32, 16, 8, 4, 2, 1]; // finesses : 1 = 14 km, 32 = 4°
const PLUS = 22;                             // px : au-delà, un carré se divise

/** Par rangée de base : unités de projection par radian, nombre de pixels. */
const K = [], NB = [];
for (let r = 0; r < RANGS; r++) {
  K[r] = largeur(theta(inverseEE(0, -YMAX + (r + 0.5) * H4)[1] * RAD));
  NB[r] = Math.round(2 * Math.PI * K[r] / H4);
}

/** Par finesse : le premier pixel de chaque rangée, la latitude de son milieu ; la rangée
 *  de chaque pixel, sa valeur, et la liste de ceux qui valent quelque chose. */
const DEB = {}, LATS = {}, RANG = {}, val = {}, liste = {}, nb = {};
for (const s of TAILLES) {
  const f = GROS / s, d = DEB[s] = [0], l = LATS[s] = [];
  for (let r = 0; r < RANGS * f; r++) {
    d.push(d[r] + NB[Math.floor(r / f)] * f);
    l.push(inverseEE(0, -YMAX + (r + 0.5) * H4 / f)[1] * RAD);
  }
  const n = d[RANGS * f];
  val[s] = new Uint8Array(n); RANG[s] = new Uint16Array(n); liste[s] = new Int32Array(n); nb[s] = 0;
  for (let r = 0; r < RANGS * f; r++) RANG[s].fill(r, d[r], d[r + 1]);
}

// Un lieu posé sur un degré entier peut être au bord d'un pixel : sans
// arrondi, −60,0000000001 ferait lire le voisin.
const net = v => Math.round(v * 1e5) / 1e5;
const rangFin = lat => Math.max(0, Math.min(GROS * RANGS - 1, Math.floor((fy(theta(net(lat))) + YMAX) / H4 * GROS)));
const colFin = (r, lon) => Math.floor((net(lon) + 540) % 360 / 360 * NB[Math.floor(r / GROS)] * GROS);

/** Le pixel de finesse s sous un point : [s, rangée, colonne]. Pris au plus fin, pour qu'ils s'emboîtent. */
function pixAt(s, lon, lat) {
  const r = rangFin(lat);
  return [s, Math.floor(r / s), Math.floor(colFin(r, lon) / s)];
}

/** Le centre d'un pixel, [lon, lat]. */
export const centrePix = (s, r, i) => [(i + 0.5) / (DEB[s][r + 1] - DEB[s][r]) * 360 - 180, LATS[s][r]];

/** La case de 1° sous un point ; celle de 0,125°. */
export const caseDe = (lon, lat) => Math.min(179, Math.floor(lat + 90)) * NX + Math.min(359, Math.floor(lon + 180));
export const enPlus = (lon, lat) => Math.min(1439, Math.floor((lat + 90) * 8)) * MX + Math.min(2879, Math.floor((lon + 180) * 8));

// Par ligne de la donnée : les rangées fines dont le milieu y tombe, [première, après la dernière].
const RANGEES = Array.from({ length: 1440 }, () => [0, 0]);
LATS[1].forEach((lat, r) => { const q = RANGEES[Math.min(1439, Math.floor((lat + 90) * 8))]; if (!q[1]) q[0] = r; q[1] = r + 1; });

/** LA TAILLE SUIT LE ZOOM : la plus grosse dont le côté tient dans PLUS pixels d'écran. */
let niv = GROS;
export function niveau() {
  let s = GROS;
  while (s > 1 && H4 * scale() * s / GROS > PLUS) s /= 2;
  return s;
}

/** Le pixel affiché sous un point : [finesse, rangée, colonne]. */
export const pixSous = (lon, lat) => pixAt(niv, lon, lat);
/** Le pixel affiché le plus fort de chaque case de 1°. */
const fort = new Int32Array(N), rangFort = new Int16Array(N);
export const pixCase = i => [niv, rangFort[i], fort[i] - DEB[niv][rangFort[i]]];

/** Ce que dit le pixel affiché sous un point, de 0 à 100. */
export function valeur(lon, lat) { const [s, r, i] = pixSous(lon, lat); return val[s][DEB[s][r] + i]; }

/** La météo d'une heure, des cases aux pixels les plus fins. `q` : la case d'où vient chaque pixel. */
export function versFins({ i: cases, v: notes }, chiffre) {
  const t = Uint8Array.from({ length: 256 }, (_, n) => (n ? Math.max(1, chiffre(n)) : 0));
  const nc = cases.length, lon = new Float32Array(nc), lat = new Float32Array(nc), un = new Int32Array(nc);
  let p = new Int32Array(nc * 4), v = new Uint8Array(nc * 4), q = new Int32Array(nc * 4), n = 0;
  const met = (px, j) => {
    if (n === p.length) { const g = A => { const B = new A.constructor(2 * n); B.set(A); return B; }; p = g(p); v = g(v); q = g(q); }
    p[n] = px; v[n] = t[notes[j]]; q[n++] = j;
  };
  for (let j = 0; j < nc; j++) {
    const x = cases[j] % MX, y = (cases[j] - x) / MX, avant = n;
    lon[j] = (x + 0.5) / 8 - 180; lat[j] = (y + 0.5) / 8 - 90; un[j] = (y >> 3) * NX + (x >> 3);
    for (let r = RANGEES[y][0]; r < RANGEES[y][1]; r++) {
      const d = DEB[1][r], m = DEB[1][r + 1] - d, fin = Math.ceil((x + 1) * m / MX - 0.5);
      for (let c = Math.ceil(x * m / MX - 0.5); c < fin; c++) met(d + c, j);
    }
    // Aucune case ne se perd entre deux pixels.
    if (n === avant) { const r = rangFin(lat[j]); met(DEB[1][r] + colFin(r, lon[j]), j); }
  }
  return { p: p.subarray(0, n), v: v.subarray(0, n), q: q.subarray(0, n), lon, lat, un };
}

/** Les pixels les plus fins autour d'un point ; `f(d, p, a)` : ce que vaut le pixel p, à d degrés, dans la direction a. */
export function disque(lon, lat, rayon, f) {
  const ps = [], vs = [], [, r0, c0] = pixAt(1, lon, lat), cl = Math.cos(lat * DEG);
  for (let r = rangFin(Math.max(-90, lat - rayon)); r <= rangFin(Math.min(90, lat + rayon)); r++) {
    const d = DEB[1][r], n = DEB[1][r + 1] - d, w = Math.min(n >> 1, Math.ceil(rayon / Math.max(cl, 0.05) / 360 * n)), c = colFin(r, lon);
    for (let i = c - w; i <= c + w; i++) {
      const j = (i + n) % n, x = wrap180((j + 0.5) / n * 360 - 180 - lon) * cl, y = LATS[1][r] - lat;
      const v = Math.round(f(r === r0 && j === c0 ? 0 : Math.hypot(x, y), d + j, Math.atan2(y, x)));
      if (v > 0) { ps.push(d + j); vs.push(v); }
    }
  }
  return { p: ps, v: vs };
}

/** Le milieu de chaque pixel d'une couche de croyance, et sa case de 1°. */
function situer(c) {
  const n = c.p.length;
  c.lon = new Float32Array(n); c.lat = new Float32Array(n); c.un = new Int32Array(n); c.q = Int32Array.from({ length: n }, (_, j) => j);
  c.p.forEach((p, j) => {
    const r = RANG[1][p], d = DEB[1][r];
    c.lat[j] = LATS[1][r]; c.lon[j] = (p - d + 0.5) / (DEB[1][r + 1] - d) * 360 - 180;
    c.un[j] = caseDe(c.lon[j], c.lat[j]);
  });
}

const fortes = new Uint8Array(N);
let coinFait = false;
/**
 * Pose les couches [liste, bouton] : le plus fort gagne, et chaque gros carré vaut son
 * meilleur endroit. SENSIBILITÉ n'est qu'un masque : la hauteur du soleil est gardée
 * pour l'heure. Rend le plus fort de la Terre.
 */
export function verser(couches, [lo, hi], sun, k) {
  for (const s of TAILLES) { const L = liste[s], w = val[s]; for (let j = 0; j < nb[s]; j++) w[L[j]] = 0; nb[s] = 0; }
  fortes.fill(0); coinFait = false;
  let top = 0;
  for (const [c, bouton] of couches) {
    if (!c.un) situer(c);
    if (c.k !== k) { c.k = k; c.h = new Float32Array(c.lon.length); for (let j = 0; j < c.h.length; j++) c.h[j] = sunElev(c.lon[j], c.lat[j], sun); }
    const { p: P, v: W, q: Q, h, un } = c;
    for (let j = 0; j < P.length; j++) {
      const q = Q[j];
      if (h[q] <= lo || h[q] > hi) continue;
      const v = Math.round(W[j] * bouton / 100);
      if (!v) continue;
      if (v > fortes[un[q]]) fortes[un[q]] = v;
      let p = P[j], r = RANG[1][p], i = p - DEB[1][r];
      for (let s = 1; s <= GROS; s *= 2) {
        const w = val[s];
        if (v <= w[p]) break;                  // déjà plus fort : au-dessus aussi
        if (!w[p]) liste[s][nb[s]++] = p;
        w[p] = v;
        if (s < GROS) { r >>= 1; i >>= 1; p = DEB[2 * s][r] + i; }
      }
      if (v > top) top = v;
    }
  }
  return top;
}

// EN SE RAPPROCHANT, ON NE GARDE QUE LE CŒUR : de loin tout se voit ; de près, un
// carré qui vaut moins de la moitié du plus fort de son coin (300 km) s'efface.
const COIN = 3, PART = 0.5, FONDU = 0.14;
const coin = new Float32Array(N);

/** Le plus fort autour de chaque case de 1°, adouci. */
function voisinage() {
  coinFait = true;
  coin.fill(0);
  const m = fortes, d = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (m[i]) {
    const y = Math.floor(i / NX), x = i % NX, w = Math.min(60, Math.round(COIN / Math.cos((y - 89.5) * DEG)));
    for (let b = Math.max(0, y - COIN); b <= Math.min(179, y + COIN); b++) for (let a = x - w; a <= x + w; a++) {
      const j = b * NX + (a + NX) % NX;
      if (m[i] > d[j]) d[j] = m[i];
    }
  }
  for (let y = 0; y < 180; y++) for (let x = 0; x < NX; x++) {
    const i = y * NX + x;
    if (!d[i]) continue;
    let s = 0, n = 0;
    for (let b = Math.max(0, y - 1); b <= Math.min(179, y + 1); b++) for (let a = x - 1; a <= x + 1; a++) { s += d[b * NX + (a + NX) % NX]; n++; }
    coin[i] = s / n;
  }
}

/** De 0 (de loin) à 1 (au plus fin). `l` : combien de fois les carrés se sont divisés. */
const serre = l => Math.max(0, Math.min(1, (l - 1) / 3));
/** L'opacité d'un carré : 1 au cœur, 0 s'il est trop faible pour son coin. */
const voile = (v, c, k) => (k ? Math.max(0, Math.min(1, (v / Math.max(coin[c], 1) - PART * k) / FONDU + 1)) : 1);

const milieu = {};
/** Le gros pixel sous le centre de chaque case de 1° : fait une fois par taille. */
const sousCases = s => (milieu[s] ??= Int32Array.from({ length: N }, (_, i) => {
  const [, r, c] = pixAt(s, i % NX - 179.5, Math.floor(i / NX) - 89.5);
  return DEB[s][r] + c;
}));

/** Prend la taille s ; `shown` : le plus fort de ce qu'on voit dans chaque case de 1°. */
export function montrer(s, shown) {
  niv = s;
  shown.fill(0);
  const cs = serre(Math.log2(GROS / s) - 1), w = val[s], R = RANG[s], L = liste[s];
  if (cs && !coinFait) voisinage();
  if (s >= 8) {
    const m = sousCases(s);
    for (let i = 0; i < N; i++) {
      const p = m[i], v = w[p];
      if (v && voile(v, i, cs) > 0.5) { shown[i] = v; fort[i] = p; rangFort[i] = R[p]; }
    }
  }
  for (let j = 0; j < nb[s]; j++) {
    const p = L[j], r = R[p], d = DEB[s][r], v = w[p];
    const c = caseDe((p - d + 0.5) / (DEB[s][r + 1] - d) * 360 - 180, LATS[s][r]);
    if (v > shown[c] && voile(v, c, cs) > 0.5) { shown[c] = v; fort[c] = p; rangFort[c] = r; }
  }
}

// ------------------------------------------------------------- le dessin

let cv = null, g = null;
export function initFormes(canvas) { cv = canvas; g = cv.getContext('2d'); }

/** Un pixel à l'écran : { x0, y0, x1, y1 }, au pixel réel, les voisins se touchent ; `autre` :
 *  l'abscisse de son autre moitié s'il est à cheval sur le bord du monde. */
function cadre(s, r, i) {
  const f = GROS / s, b = Math.floor(r / f), n = NB[b] * f, k = K[b] * scale(), cx = view.W / 2 + view.ox;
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
  g.save();
  bordDuMonde(g); g.clip();
  const s = niv, n = DEB[s].length - 1, cs = serre(Math.log2(H4 * scale() / PLUS));
  if (cs && !coinFait) voisinage();
  const gauche = -(view.W / 2 + view.ox), droite = view.W + gauche, un = H4 / (GROS / s);
  // Les rangées et les colonnes à l'écran, et elles seules.
  const r0 = Math.max(0, Math.floor((view.cy - view.H / 2 / scale() + YMAX) / un));
  const r1 = Math.min(n - 1, Math.floor((view.cy + view.H / 2 / scale() + YMAX) / un));
  for (let r = r0; r <= r1; r++) {
    const d = DEB[s][r], m = DEB[s][r + 1] - d, k = K[Math.floor(r * s / GROS)] * scale() * DEG;
    const i0 = Math.floor((view.lon + gauche / k + 180) / 360 * m), larg = Math.min(m, Math.ceil((droite - gauche) / k / 360 * m) + 2);
    const debut = larg === m ? 0 : i0;
    for (let j = 0; j < larg; j++) {
      const i = ((debut + j) % m + m) % m, v = val[s][d + i];
      if (!v) continue;
      const o = cs ? voile(v, caseDe(...centrePix(s, r, i)), cs) : 1;
      if (!o) continue;
      const { x0, y0, x1, y1, autre } = cadre(s, r, i);
      g.globalAlpha = o; g.fillStyle = couleur(v);
      if (x1 > 0 && x0 < view.W) g.fillRect(x0, y0, x1 - x0, y1 - y0);
      if (autre !== null) g.fillRect(autre, y0, x1 - x0, y1 - y0);
    }
  }
  g.restore();
}
