// =========================================================================
//  L'ENCRE
//
//  Le calque 2D sur la carte peinte : côtes, réticule, étiquettes, lieux.
//  Tous partagent LA LISTE D'ENCOMBREMENT, remplie par ordre de priorité :
//  réticule et panneau, étiquettes d'arc, hauts lieux, villes. Une ville
//  qui gênerait un arc disparaît, jamais l'inverse.
// =========================================================================

import { DEG, RAD, M, fy, fyp, clamp1, flatten, matT, geoVec, angDist } from './projection.js';
import { arcLevel } from './son.js';
import { view, scale, sx, sy, gait, coastWidth, r12, centreVec } from './view.js';
import { zones } from './zones.js';
import { valueAt, motDe } from './carres.js';
import { CITY, tierAt, placeLine } from './ground.js';
import { LEGEND_POINTS } from './sky.js';
import { COAST } from '../data/coast.js';

const FACE = '"Fragment Mono", ui-monospace, monospace';

let ink = null;

export function initInk(canvas) {
  ink = canvas.getContext('2d');
  // Le canevas ne charge pas une police de lui-même : Fragment Mono (texte près d'un haut lieu).
  document.fonts?.load('16px "Fragment Mono"').catch(() => {});
  return ink;
}

/**
 * L'emprise du panneau, en pixels d'écran : aucune étiquette n'y est écrite.
 * Mesurée par redimensionnement, pas par image (calcul de mise en page).
 */
let railBox = null;

/**
 * L'union des BOÎTES, pas la colonne (toujours pleine hauteur). À rappeler
 * quand un registre se plie ou se déplie.
 */
export function measureRail() {
  railBox = null;
  for (const box of document.querySelectorAll('.rail .box')) {
    const r = box.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    railBox = railBox
      ? [Math.min(railBox[0], r.left), Math.min(railBox[1], r.top),
         Math.max(railBox[2], r.right), Math.max(railBox[3], r.bottom)]
      : [r.left, r.top, r.right, r.bottom];
  }
}

/** À appeler après chaque redimensionnement : le canvas perd sa transformée. */
export function rescale() {
  ink.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  sprites.clear();
  measureRail();
}

// ---------------------------------------------------------- les côtes

/** Rayon utile autour du centre, en degrés. Dézoomé, le test coûterait plus que le tracé. */
function visibleRadius() {
  if (view.zoom < 2) return 181;
  return Math.min(181, Math.hypot(view.W / 2, view.H / 2) / scale() * 75 + 15);
}

// Niveaux de détail, éclaircis une fois au chargement : un point n'est
// gardé que s'il s'écarte du précédent d'au moins `tol` degrés. Les
// vecteurs unitaires sont précalculés au passage.
const LOD = [0, 0.04, 0.1, 0.25, 0.6];

function prepare(rings) {
  for (const ring of rings) {
    const p = ring.p, n = p.length / 2;
    ring.lod = LOD.map(tol => {
      const keep = [];
      let lx = 1e9, ly = 1e9;
      for (let i = 0; i < n; i++) {
        const lon = p[2*i], lat = p[2*i+1];
        const d = Math.max(Math.abs(lon - lx) * Math.cos(lat * DEG), Math.abs(lat - ly));
        if (i === 0 || i === n - 1 || d >= tol) { keep.push(i); lx = lon; ly = lat; }
      }
      const v = new Float32Array(keep.length * 3);
      keep.forEach((i, k) => {
        const cp = Math.cos(p[2*i+1] * DEG);
        v[3*k]   = cp * Math.cos(p[2*i] * DEG);
        v[3*k+1] = cp * Math.sin(p[2*i] * DEG);
        v[3*k+2] = Math.sin(p[2*i+1] * DEG);
      });
      return v;
    });
  }
}
prepare(COAST.coast);
prepare(COAST.lakes);

/** Le niveau le plus clair dont l'écart reste sous un demi-pixel. */
function lodFor() {
  const tol = 0.5 * RAD / (scale() * view.dpr);
  let k = 0;
  while (k + 1 < LOD.length && LOD[k + 1] <= tol) k++;
  return k;
}

function drawRings(rings, radius, centre, Rt, width, alpha) {
  ink.lineWidth = width;
  ink.strokeStyle = `rgba(20,22,26,${alpha})`;
  ink.lineJoin = 'round';
  ink.lineCap = 'round';
  ink.beginPath();

  // Equal Earth déroulée ici : `flatten` allouerait un tableau par point.
  const r0 = Rt[0], r1 = Rt[1], r2 = Rt[2], r3 = Rt[3], r4 = Rt[4],
        r5 = Rt[5], r6 = Rt[6], r7 = Rt[7], r8 = Rt[8];
  const s = scale(), cxW = view.W / 2 + view.ox, cyH = view.H / 2;
  const lod = lodFor();

  for (const ring of rings) {
    // Écartement par boîte englobante, quand elle est assez petite pour
    // que son rayon veuille dire quelque chose.
    const b = ring.b;
    if (radius < 180 && Math.max(b[1] - b[0], b[3] - b[2]) < 300) {
      const rr = Math.hypot(b[1] - b[0], b[3] - b[2]) / 2 + 1;
      if (angDist((b[0] + b[1]) / 2, (b[2] + b[3]) / 2, centre) - rr > radius) continue;
    }

    const v = ring.lod[lod];
    let started = false, prev = 0;
    for (let i = 0; i < v.length; i += 3) {
      const x = v[i], y = v[i+1], z = v[i+2];
      const q0 = r0*x + r3*y + r6*z;
      const q1 = r1*x + r4*y + r7*z;
      const q2 = r2*x + r5*y + r8*z;
      const lam = Math.atan2(q1, q0);
      const th = Math.asin(M * clamp1(q2));
      // Le trait passe derrière le méridien opposé : on lève le crayon.
      const deg = lam * RAD;
      if (started && Math.abs(deg - prev) > 180) started = false;
      prev = deg;
      const X = lam * Math.cos(th) / (M * fyp(th)) * s + cxW;
      const Y = -fy(th) * s + cyH;
      if (!started) { ink.moveTo(X, Y); started = true; } else ink.lineTo(X, Y);
    }
  }
  ink.stroke();
}

// ------------------------------------------------------- les étiquettes

// Arc dessiné à la main, en gris. Quatre bandes espacées : l'écart doit
// rester supérieur à l'épaisseur du trait, sinon elles se referment.
const ARC = ['#14171c', '#474e57', '#7a818b', '#adb4be'];
const GLYPH = 24;
const MAX_CALLOUTS = 8;

function arcGlyph(cx, by) {
  ink.lineCap = 'butt';
  ink.strokeStyle = 'rgba(255,255,255,0.95)';
  ink.lineWidth = 13;
  ink.beginPath(); ink.arc(cx, by, 5.8, Math.PI, 0); ink.stroke();
  ink.lineWidth = 1.25;
  for (let i = 0; i < ARC.length; i++) {
    ink.strokeStyle = ARC[i];
    ink.beginPath();
    ink.arc(cx, by, 9.4 - i * 2.5, Math.PI, 0);
    ink.stroke();
  }
}

const overlaps = (box, boxes) => {
  for (const b of boxes)
    if (box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]) return true;
  return false;
};

/**
 * Une étiquette : chiffre et durée, phrase, lieu. Première des quatre
 * diagonales qui tient sans chevaucher ; sinon false, et elle est abandonnée.
 */
function drawCallout(x, y, l1, l2, l3, alpha, boxes) {
  ink.font = `12px ${FACE}`;
  const t1 = ink.measureText(l1).width;
  ink.font = `italic 10px ${FACE}`;
  const w2 = ink.measureText(l2).width;
  ink.font = `9px ${FACE}`;
  const w3 = l3 ? ink.measureText(l3).width : 0;

  const tw = Math.max(t1 + GLYPH, w2, w3), LEAD = 17, BAR = Math.max(62, tw + 8);
  const TOP = l3 ? 46 : 34;        // la ligne de lieu pousse la boîte d'un cran

  let dx = 1, dy = -1, ok = false;
  for (const [cx, cy] of [[1,-1], [-1,-1], [1,1], [-1,1]]) {
    const ex = x + cx * LEAD, bx = ex + cx * BAR, by = y + cy * LEAD;
    const box = [Math.min(ex, bx) - 4, by - TOP, Math.max(ex, bx) + 4, by + 6];
    if (box[0] < 6 || box[2] > view.W - 6 || box[1] < 6 || box[3] > view.H - 6) continue;
    if (overlaps(box, boxes)) continue;
    dx = cx; dy = cy; boxes.push(box); ok = true; break;
  }
  if (!ok) return false;

  const ex = x + dx * LEAD, ey = y + dy * LEAD, bx = ex + dx * BAR;
  ink.globalAlpha = alpha;

  ink.lineCap = 'butt';
  ink.strokeStyle = 'rgba(20,22,26,0.78)';
  ink.lineWidth = 1;
  ink.beginPath();
  ink.moveTo(x + dx * 4, y + dy * 4);
  ink.lineTo(ex, ey);
  ink.lineTo(bx, ey);
  ink.stroke();

  ink.fillStyle = 'rgba(14,17,22,0.95)';
  ink.beginPath(); ink.arc(x, y, 2.1, 0, 6.2832); ink.fill();

  ink.textBaseline = 'alphabetic';
  ink.lineJoin = 'round';
  const tx = ex + dx * 3;
  const y1 = ey - (l3 ? 30 : 18), y2 = ey - (l3 ? 18 : 6), y3 = ey - 6;

  // Un halo blanc : le texte doit rester lisible par-dessus une tache.
  const halo = (txt, px, py) => {
    ink.strokeStyle = 'rgba(255,255,255,0.95)';
    ink.lineWidth = 4;
    ink.strokeText(txt, px, py);
  };

  ink.font = `12px ${FACE}`;
  ink.textAlign = dx > 0 ? 'left' : 'right';
  arcGlyph(dx > 0 ? tx + 11 : tx - t1 - 12, y1);
  const lx = dx > 0 ? tx + GLYPH : tx;
  halo(l1, lx, y1);
  ink.fillStyle = '#0d1015';
  ink.fillText(l1, lx, y1);

  ink.font = `italic 10px ${FACE}`;
  halo(l2, tx, y2);
  ink.fillStyle = '#565d66';
  ink.fillText(l2, tx, y2);

  if (l3) {
    ink.font = `9px ${FACE}`;
    halo(l3, tx, y3);
    ink.fillStyle = '#8c939d';
    ink.fillText(l3, tx, y3);
  }

  ink.globalAlpha = 1;
  return true;
}

function drawCallouts(boxes, Rt) {
  const all = [];
  for (const z of zones) {
    const f = flatten(Rt, geoVec(z.lon, z.lat));
    if (Math.abs(f[2]) > 179.1) continue;           // derrière la coupure
    const X = sx(f[0]), Y = sy(f[1]);
    if (X < -40 || X > view.W + 40 || Y < -40 || Y > view.H + 40) continue;
    all.push({ X, Y, a: z.a, e: z.est, ph: z.phrase, lon: z.lon, lat: z.lat });
  }
  all.sort((a, b) => b.e.v - a.e.v);

  let n = 0;
  for (const c of all) {
    if (n >= MAX_CALLOUTS) break;
    // Trop près d'une boîte occupée : on n'essaie même pas.
    let near = false;
    for (const b of boxes) {
      const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
      if (Math.hypot(cx - c.X, cy - c.Y) < 96) { near = true; break; }
    }
    if (near) continue;

    const pct = Math.round(c.e.v * 100) + ' %  ' + motDe(c.e.v * 100);
    const dur = c.e.min == null ? ''
      : c.e.min >= 90 ? '  ·  ' + Math.round(c.e.min / 60 * 10) / 10 + ' h'
      : '  ·  ' + Math.round(c.e.min) + ' min';

    if (drawCallout(c.X, c.Y, pct + dur, c.ph,
                    placeLine(c.lon, c.lat, view.zoom), c.a, boxes)) n++;
  }
}


// ----------------------------------------------------- les hauts lieux
// Muets de loin, ils disent leur nom en s'approchant, puis la croyance.

const LEG_NAME_ZOOM = 2.5;
const LEG_SAY_ZOOM  = 5;

// Taille de référence du glyphe ; tout, traits compris, est mis à
// l'échelle par `view.look.icon`.
const GLYPH_PX = 15;

// Les six couleurs du petit arc (son). Les grains et le trait prennent
// celles du proto 1.2, fondues de l'une à l'autre.
const BANDS = ['#e23b3b', '#f08a24', '#f2c53d', '#47a95f', '#3a7bd5', '#7a4cc4'];
const ARC6 = [[232, 66, 59], [243, 154, 43], [242, 212, 58], [73, 179, 91], [47, 127, 208], [122, 75, 176]];

/** t de 0 (rouge) à 1 (violet), fondu entre les six. */
export function arcColour(t) {
  const x = Math.min(1, Math.max(0, t)) * 5, i = Math.min(4, Math.floor(x)), f = x - i;
  const a = ARC6[i], b = ARC6[i + 1];
  return `rgb(${a[0] + (b[0] - a[0]) * f | 0},${a[1] + (b[1] - a[1]) * f | 0},${a[2] + (b[2] - a[2]) * f | 0})`;
}

// LES GRAINS (POUR-ORCA §9). Chaque haut lieu visible en émet au hasard :
// carrés alignés sur les pixels, partis dans tous les sens, freinés, qui
// apparaissent et s'éteignent en douceur. Décalages en px d'écran.
const ICON0 = 20;              // view.look.icon à ICÔNES d'usine (58 %) : r12.taille y vaut
const grains = new Map();      // haut lieu -> [{x, y, vx, vy, b, life, c}]
let grainAt = 0, grainDt = 0;  // horloge des grains, en s

/** Vrai tant qu'il y a des grains à faire vivre : la boucle doit tourner. */
export const grainsLive = () => grains.size > 0;

function drawGrains(l, X, Y, now) {
  const S = r12.taille * view.look.icon / ICON0;
  let a = grains.get(l);
  if (!a) grains.set(l, a = []);
  if (Math.random() < r12.cadence * grainDt) {
    const t = Math.random() * 6.2832, sp = r12.vitesse * (0.4 + Math.random() * 0.6), r = Math.random() * S * 1.5;
    a.push({ x: Math.cos(t) * r, y: Math.sin(t) * r, vx: Math.cos(t) * sp, vy: Math.sin(t) * sp,
             b: now, life: r12.vie * (0.6 + Math.random() * 0.8), c: arcColour(Math.random()) });
  }
  let n = 0;
  for (const p of a) {
    const f = (now - p.b) / p.life;
    if (f >= 1) continue;
    a[n++] = p;
    p.x += p.vx * grainDt; p.y += p.vy * grainDt; p.vx *= 1 - 0.6 * grainDt;
    const sz = S * (1 - 0.45 * f);
    ink.globalAlpha = Math.pow(Math.sin(Math.PI * f), 0.7);
    ink.fillStyle = p.c;
    ink.fillRect(Math.round(X + p.x - sz / 2), Math.round(Y + p.y - sz / 2), Math.ceil(sz), Math.ceil(sz));
  }
  a.length = n;
  ink.globalAlpha = 1;
}

// PRÈS D'UN HAUT LIEU (POUR-ORCA §9). Le plus proche du piéton, à moins de
// `r12.portee` fois la portée d'une légende, dit son nom, sa phrase et sa source (la frappe) ;
// il émet des anneaux à six bandes.
const halos = [];              // { l, b } : le lieu, la naissance en s
let haloWait = 0;

/** Vrai tant qu'un anneau grandit : la boucle doit tourner. */
export const halosLive = () => halos.length > 0;

/** Le lieu de croyance le plus proche du piéton et sa proximité, de 1 au centre à 0.
 *  Des cordes et non des angles : l'écart est sous le pixel. */
function nearest() {
  const g = centreVec();
  const far = r12.portee * view.look.portee * DEG;
  let best = null, bp = 0;
  for (const l of LEGEND_POINTS) {
    const p = 1 - Math.hypot(g[0] - l.v[0], g[1] - l.v[1], g[2] - l.v[2]) / far;
    if (p > bp) { bp = p; best = l; }
  }
  return [best, bp];
}

function drawHalos(Rt, now) {
  const bw = Math.max(1, r12.rayon / 40);
  let n = 0;
  ink.lineWidth = bw;
  for (const h of halos) {
    const f = (now - h.b) / r12.duree;
    if (f >= 1) continue;
    halos[n++] = h;
    const q = flatten(Rt, h.l.v);
    if (Math.abs(q[2]) > 179.1) continue;
    const X = sx(q[0]), Y = sy(q[1]), rad = 4 + f * r12.rayon;
    ink.globalAlpha = (1 - f) * (1 - f);
    for (let k = 0; k < 6; k++) {               // rouge dehors
      ink.strokeStyle = BOW[k];
      ink.beginPath(); ink.arc(X, Y, Math.max(0.5, rad - k * bw), 0, 6.2832); ink.stroke();
    }
  }
  halos.length = n;
  ink.globalAlpha = 1;
}

function wrapText(t, max) {
  const out = [];
  let line = '';
  for (const w of t.split(' ')) {
    const tt = line ? line + ' ' + w : w;
    if (ink.measureText(tt).width > max && line) { out.push(line); line = w; } else line = tt;
  }
  out.push(line);
  return out;
}

// La frappe (DECISIONS §13) : le nom puis la phrase s'écrivent lettre à lettre,
// et s'effacent quatre fois plus vite en partant ; un autre lieu attend que
// l'ancien soit effacé.
const tw = { l: null, n: 0 };

/** L'emprise de ce texte à la dernière image, ou null. */
let nearBox = null;

/** Vrai tant qu'un texte de haut lieu est à l'écran : la boucle doit tourner. */
export const typeLive = () => tw.l !== null;

function drawNear(near, p, Rt, boxes, dt, now) {
  const v = r12.frappe;
  if (p > 0 && near === tw.l) tw.n += dt * v;
  else if (p > 0 && !tw.l) { tw.l = near; tw.n = 0; }
  else if (tw.l) { tw.n -= dt * v * 4; if (tw.n <= 0) { tw.l = p > 0 ? near : null; tw.n = 0; } }
  const l = tw.l;
  if (!l) return;
  const full = l.nom.length + 1 + l.dit.length;
  tw.n = Math.min(full + 12, tw.n);
  const q = flatten(Rt, l.v);
  if (Math.abs(q[2]) > 179.1) return;
  const n = Math.floor(tw.n), done = n >= full;
  const sz = r12.nom, sp = 13;
  const x = Math.min(view.W - 340, sx(q[0]) + 18), y = Math.max(sz + 4, sy(q[1]) - 48);
  const say = (t, X, Y) => { ink.strokeText(t, X, Y); ink.fillText(t, X, Y); };
  ink.textAlign = 'left'; ink.textBaseline = 'alphabetic';
  ink.lineWidth = 4; ink.lineJoin = 'round';
  ink.strokeStyle = 'rgba(244,243,239,0.92)';   // liseré papier : lisible sur les terres
  ink.fillStyle = K;
  ink.font = `400 ${sz}px ${FACE}`;
  const name = l.nom.slice(0, n);
  say(name, x, y);
  let cx = x + ink.measureText(name).width, cy = y, ch = sz;
  ink.font = `400 ${sp}px ${FACE}`;
  const phr = l.dit.slice(0, Math.max(0, n - l.nom.length - 1));
  const lines = phr ? wrapText(phr, 300) : [];
  lines.forEach((t, i) => {
    cy = y + sp * 1.7 + i * sp * 1.3; say(t, x, cy);
    cx = x + ink.measureText(t).width; ch = sp;
  });
  if (!done || Math.floor(now * 2) % 2) ink.fillRect(cx + 2, cy - ch * 0.75, 1.5, ch * 0.85);   // le curseur
  let ys = cy;
  if (done) {
    ink.font = `400 11px ${FACE}`;
    ink.fillStyle = '#8a8984';
    ys = y + sp * 1.7 + lines.length * sp * 1.3 + 4;
    say('Source : ' + (l.src ? l.src.qui : '(sans source)'), x, ys);
  }
  boxes.push(nearBox = [x - 4, y - sz, x + 304, ys + 4]);   // les villes, tracées après, s'écartent
}

function drawLegends(boxes, Rt) {
  const say = view.zoom >= LEG_SAY_ZOOM;
  const named = view.zoom >= LEG_NAME_ZOOM;
  const now = performance.now() / 1000;
  grainDt = Math.min(0.05, now - grainAt);
  grainAt = now;
  const before = new Set(grains.keys());
  const gk = view.look.icon / GLYPH_PX;       // l'encombrement suit le glyphe
  const [near, p] = nearest();
  if (p > 0) {
    haloWait += grainDt;
    if (haloWait >= 1 / (0.3 + p * r12.anneaux)) { haloWait = 0; halos.push({ l: near, b: now }); }
  } else haloWait = 0;
  drawHalos(Rt, now);

  ink.textAlign = 'left';
  ink.textBaseline = 'alphabetic';

  for (const l of LEGEND_POINTS) {
    const f = flatten(Rt, l.v);
    if (Math.abs(f[2]) > 179.1) continue;
    const X = sx(f[0]), Y = sy(f[1]);
    if (X < 14 * gk || X > view.W - 14 * gk || Y < 16 * gk || Y > view.H - 10 * gk) continue;

    ink.font = `10px ${FACE}`;
    const wn = named ? ink.measureText(l.nom).width : 0;
    ink.font = `italic 10px ${FACE}`;
    const wd = say ? ink.measureText(l.dit).width : 0;

    // Le piéton passe SUR le haut lieu, comme sur un calque : ni décalage ni
    // recul. La boîte du réticule (boxes[0]) est donc ignorée ici.
    const tw = Math.max(wn, wd);
    const box = [X - 13 * gk, Y - 12 * gk,
                 X + 13 * gk + (tw ? tw + 6 : 0),
                 Y + 12 * gk + (say ? 10 : 0)];
    if (overlaps(box, boxes.slice(1))) continue;
    boxes.push(box);

    drawGrains(l, X, Y, grainAt);
    before.delete(l);

    if (!named || (p > 0 && l === near)) continue;   // celui-là parle plus gros, plus bas
    const tx = X + 17 * gk;
    ink.strokeStyle = 'rgba(255,255,255,0.95)';

    ink.font = `10px ${FACE}`;
    ink.lineWidth = 4;
    ink.strokeText(l.nom, tx, Y + 3);
    ink.fillStyle = '#4b525b';
    ink.fillText(l.nom, tx, Y + 3);

    if (!say) continue;
    ink.font = `italic 10px ${FACE}`;
    ink.lineWidth = 4;
    ink.strokeText(l.dit, tx, Y + 15);
    ink.fillStyle = '#565d66';
    ink.fillText(l.dit, tx, Y + 15);
  }
  for (const l of before) grains.delete(l);       // hors de vue : plus de grains
  drawNear(near, p, Rt, boxes, grainDt, now);
}

// ---------------------------------------------------------- les villes

const MAX_PLACES = 44;

// Les étiquettes de ville sont des IMAGES : un texte cerné de blanc, tracé
// à chaque image, coûtait sur le Pi plus que tout le reste de l'encre.
// Écrites une fois, recopiées ensuite. Cache vidé si le dpr change ou si
// la police arrive après coup.
const sprites = new Map();
const SPR_X = 4, SPR_Y = 12, SPR_H = 24;

function citySprite(i) {
  let sp = sprites.get(i);
  if (sp) return sp;
  const cap = CITY.tier[i] === 0;               // une capitale : un cran plus franc
  const font = `${cap ? 10 : 9}px ${FACE}`;
  const label = CITY.name[i];
  ink.font = font;
  const tw = ink.measureText(label).width;
  const w = Math.ceil(tw + SPR_X + 12), k = view.dpr;
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(w * k);
  cv.height = Math.ceil(SPR_H * k);
  const g = cv.getContext('2d');
  g.setTransform(k, 0, 0, k, SPR_X * k, SPR_Y * k);   // origine = le point
  g.font = font;
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(255,255,255,0.92)';
  g.lineWidth = 3;
  g.strokeText(label, 6, 3);
  g.fillStyle = cap ? '#5f666f' : '#858c96';
  g.fillText(label, 6, 3);
  g.fillStyle = cap ? 'rgba(20,22,26,0.70)' : 'rgba(20,22,26,0.42)';
  g.beginPath();
  g.arc(0, 0, cap ? 1.9 : 1.3, 0, 6.2832);
  g.fill();
  sp = { cv, w, tw };
  sprites.set(i, sp);
  return sp;
}
document.fonts?.addEventListener?.('loadingdone', () => sprites.clear());

function drawPlaces(boxes, Rt) {
  const top = tierAt(view.zoom);
  if (top < 0) return;

  let placed = 0;
  for (let i = 0; i < CITY.n && placed < MAX_PLACES; i++) {
    const tier = CITY.tier[i];
    if (tier > top) continue;

    const f = flatten(Rt, [CITY.vec[i*3], CITY.vec[i*3+1], CITY.vec[i*3+2]]);
    if (Math.abs(f[2]) > 179.1) continue;
    // Au pixel entier : une image recopiée entre deux pixels serait floue.
    const X = Math.round(sx(f[0])), Y = Math.round(sy(f[1]));
    if (X < 6 || X > view.W - 6 || Y < 14 || Y > view.H - 6) continue;

    const sp = citySprite(i);
    const box = [X - 5, Y - 10, X + sp.tw + 10, Y + 6];
    if (overlaps(box, boxes)) continue;
    boxes.push(box);

    ink.drawImage(sp.cv, X - SPR_X, Y - SPR_Y, sp.w, SPR_H);
    placed++;
  }
}

// ------------------------------------------------------------ le réticule
//  LE PIÉTON : un arc-en-ciel n'existe que pour quelqu'un. Même figure que
//  celle du panneau. Repère local : origine entre les pieds, y négatif
//  vers le haut, hauteur 20.

// Proportions de pictogramme : la tête vaut un cinquième de la hauteur.
const WALKER_TORSO = [[-1.9, -17.2], [2.1, -17.0], [2.5, -13.0],
                      [2.1, -9.6], [-2.2, -9.8], [-2.2, -13.4]];
const WALKER_HEAD = [0.4, -19.2, 2.1];

// LA FOULÉE. Hanche et genou. À la phase de repos (π/2), le calcul doit
// retomber sur le dessin d'index.html : les deux figures restent la même.
// Bras du même côté que la jambe voisine (lisible à quinze pixels) ; genou
// plié en envol seulement. Le pied reste au sol : la figure est relevée
// d'autant, d'où le dandinement.
const HIP      = [[-0.5, -9.7], [0.7, -9.7]];
const SHOULDER = [[-1.7, -16.2], [1.7, -16.2]];
const THIGH = 4.95, SHIN = 4.45, ARM = 5.4;
const SWING = 0.47, ARM_SWING = 0.50, KNEE = 0.72;
const GROUND = -1.3;

function walkerGait(phase) {
  const s = Math.sin(phase), c = Math.cos(phase);
  const limbs = [];

  for (let i = 0; i < 2; i++) {
    const w = i ? 1 : -1;                          // arrière, puis avant
    const [ax, ay] = SHOULDER[i], a = w * ARM_SWING * s;
    limbs.push([[ax, ay], [ax + ARM * Math.sin(a), ay + ARM * Math.cos(a)]]);
  }

  let low = -Infinity;
  for (let i = 0; i < 2; i++) {
    const w = i ? 1 : -1;
    const [hx, hy] = HIP[i];
    const t = w * SWING * s;                       // la cuisse
    const f = KNEE * Math.max(0, w * c);           // le genou, en envol
    const kx = hx + THIGH * Math.sin(t), ky = hy + THIGH * Math.cos(t);
    const fx = kx + SHIN * Math.sin(t - f), fy = ky + SHIN * Math.cos(t - f);
    if (fy > low) low = fy;
    limbs.push([[hx, hy], [kx, ky], [fx, fy]]);
  }

  return { limbs, lift: GROUND - low };
}

/** Le piéton debout sur (cx, cy), à l'échelle k. */
function drawWalker(cx, cy, k, phase) {
  const { limbs: WALKER_LIMBS, lift } = walkerGait(phase);
  const P = (x, y) => [cx + x * k, cy + (y + lift) * k];
  const X = (x, y) => P(x, y)[0], Y = (x, y) => P(x, y)[1];

  // Deux passes : halo blanc, puis encre — lisible par-dessus une tache.
  for (const pass of [0, 1]) {
    const halo = pass === 0;
    const paint = halo ? 'rgba(255,255,255,0.95)' : 'rgba(20,22,26,0.78)';
    ink.lineCap = 'round';
    ink.lineJoin = 'round';
    ink.strokeStyle = paint;
    ink.fillStyle = paint;

    for (const limb of WALKER_LIMBS) {
      ink.lineWidth = (limb.length > 2 ? 2.6 : 2.0) * k + (halo ? 2.0 * k : 0);
      ink.beginPath();
      limb.forEach(([x, y], i) => (i ? ink.lineTo(X(x, y), Y(x, y))
                                     : ink.moveTo(X(x, y), Y(x, y))));
      ink.stroke();
    }

    ink.beginPath();
    WALKER_TORSO.forEach(([x, y], i) => (i ? ink.lineTo(X(x, y), Y(x, y))
                                           : ink.moveTo(X(x, y), Y(x, y))));
    ink.closePath();
    if (halo) { ink.lineWidth = 2.0 * k; ink.stroke(); }
    ink.fill();

    ink.beginPath();
    ink.arc(X(WALKER_HEAD[0], WALKER_HEAD[1]), Y(WALKER_HEAD[0], WALKER_HEAD[1]),
            (WALKER_HEAD[2] + (halo ? 0.9 : 0)) * k, 0, 6.2832);
    ink.fill();
  }
}

// ---------------------------------------------------------- les repères
// REPÈRE pose une icône tirée d'une collection, jamais deux fois de suite
// la même (src/panel.js). Les douze de icones.html (projet Claude), recopiées
// telles quelles. `s` : la taille, `t` : le temps en s.

const K = '#1a1a1a';
const ICON_PX = 34;            // côté d'une icône à ICÔNES d'usine, comme dans le proto
const BOW = ARC6.map(c => `rgb(${c})`);
let g;                         // = ink, posé par drawReperes

const lw = s => g.lineWidth = Math.max(1.2, s * .06);
function eyes(x, y, s, sl) {
  g.fillStyle = K; g.strokeStyle = K;
  if (sl) {
    lw(s);
    g.beginPath(); g.arc(x - s * .12, y, s * .06, 0, Math.PI); g.stroke();
    g.beginPath(); g.arc(x + s * .12, y, s * .06, 0, Math.PI); g.stroke();
    return;
  }
  g.beginPath(); g.arc(x - s * .12, y, s * .045, 0, 7); g.arc(x + s * .12, y, s * .045, 0, 7); g.fill();
}
function smile(x, y, s) { g.strokeStyle = K; lw(s * .85); g.beginPath(); g.arc(x, y, s * .1, 0.2, Math.PI - 0.2); g.stroke(); }
function cloud(x, y, s, f) {
  const sh = () => {
    g.beginPath(); g.arc(x - s * .22, y + s * .05, s * .2, 0, 7); g.arc(x + s * .25, y + s * .05, s * .2, 0, 7);
    g.moveTo(x + s * .27, y - s * .08); g.arc(x, y - s * .08, s * .27, 0, 7); g.rect(x - s * .22, y - s * .05, s * .47, s * .3);
  };
  // Le contour à double épaisseur, puis l'aplat par-dessus : il n'en reste que le bord.
  g.lineWidth = Math.max(1.2, s * .06) * 2; g.strokeStyle = K; g.lineJoin = 'round'; sh(); g.stroke();
  g.fillStyle = f; sh(); g.fill();
}
function sun(x, y, s, t, r) {
  g.strokeStyle = '#f2b51c'; lw(s * 1.3);
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4 + t * .6;
    g.beginPath(); g.moveTo(x + Math.cos(a) * s * r * 1.25, y + Math.sin(a) * s * r * 1.25);
    g.lineTo(x + Math.cos(a) * s * r * 1.85, y + Math.sin(a) * s * r * 1.85); g.stroke();
  }
  g.fillStyle = '#ffd23a'; g.strokeStyle = K; lw(s); g.beginPath(); g.arc(x, y, s * r, 0, 7); g.fill(); g.stroke();
}
function drop(x, y, s, f) {
  g.fillStyle = f || '#5aa9e6'; g.strokeStyle = K; lw(s);
  g.beginPath(); g.moveTo(x, y - s * .42);
  g.bezierCurveTo(x + s * .1, y - s * .2, x + s * .3, y, x + s * .3, y + s * .14);
  g.arc(x, y + s * .14, s * .3, 0, Math.PI);
  g.bezierCurveTo(x - s * .3, y, x - s * .1, y - s * .2, x, y - s * .42); g.fill(); g.stroke();
}
function rain(x, y, s, t, n, sl) {
  g.strokeStyle = '#2f7fd0'; lw(s); g.lineCap = 'round';
  for (let k = 0; k < n; k++) {
    const ph = ((t * 1.6 + k * .37) % 1), xx = x + (k - (n - 1) / 2) * s * .2, yy = y + ph * s * .3;
    g.globalAlpha = 1 - ph; g.beginPath(); g.moveTo(xx, yy); g.lineTo(xx - sl * s * .06, yy + s * .11); g.stroke();
  }
  g.globalAlpha = 1; g.lineCap = 'butt';
}
function bow(x, y, s, r0, bw, a0, a1) {
  for (let k = 0; k < 6; k++) { g.strokeStyle = BOW[k]; g.lineWidth = bw; g.beginPath(); g.arc(x, y, r0 - k * bw, a0, a1); g.stroke(); }
}

export const ICONS = [
  (x, y, s, t) => {                                   // 1 · soleil à lunettes
    sun(x, y, s, t, .27); g.fillStyle = K;
    g.fillRect(x - s * .2, y - s * .06, s * .16, s * .08); g.fillRect(x + s * .04, y - s * .06, s * .16, s * .08);
    g.fillRect(x - s * .05, y - s * .05, s * .1, s * .025); smile(x, y + s * .02, s);
  },
  (x, y, s, t) => {                                   // 2 · la trouée
    const b = Math.sin(t * 1.5) * s * .03;
    sun(x + s * .12, y - s * .1 + b, s, t * .5, .2); eyes(x + s * .12, y - s * .14 + b, s * .7);
    cloud(x - s * .05, y + s * .12, s * .9, '#fff');
  },
  (x, y, s, t) => {                                   // 3 · nuage qui dort
    cloud(x, y, s, '#fff'); eyes(x, y + s * .03, s, true);
    g.fillStyle = K; g.font = `600 ${s * .22}px system-ui`; g.fillText('z', x + s * .3, y - s * .3 - Math.sin(t * 2) * s * .05);
  },
  (x, y, s, t) => {                                   // 4 · nuage qui pleut
    rain(x, y + s * .12, s, t, 3, 0); cloud(x, y - s * .1, s, '#dfe3e8'); eyes(x, y - s * .07, s * .8);
  },
  (x, y, s, t) => {                                   // 5 · nuage d'orage, l'éclair clignote
    cloud(x, y - s * .12, s * .85, '#9aa0a6');
    if (Math.sin(t * 5) > -.6) {
      g.fillStyle = '#ffd23a'; g.strokeStyle = K; lw(s * .8);
      g.beginPath(); g.moveTo(x + s * .05, y); g.lineTo(x - s * .12, y + s * .24); g.lineTo(x, y + s * .24);
      g.lineTo(x - s * .08, y + s * .46); g.lineTo(x + s * .16, y + s * .16); g.lineTo(x + s * .03, y + s * .16);
      g.lineTo(x + s * .12, y); g.closePath(); g.fill(); g.stroke();
    }
  },
  (x, y, s, t) => {                                   // 6 · goutte contente
    const b = Math.abs(Math.sin(t * 3)) * s * .05;
    drop(x, y - b, s); eyes(x, y + s * .1 - b, s); smile(x, y + s * .14 - b, s);
  },
  (x, y, s, t) => {                                   // 7 · parapluie
    g.save(); g.translate(x, y); g.rotate(Math.sin(t * 2) * .12);
    g.fillStyle = '#e8423b'; g.strokeStyle = K; lw(s);
    g.beginPath(); g.arc(0, 0, s * .4, Math.PI, 0);
    for (let k = 3; k >= 0; k--) g.arc(-s * .3 + k * s * .2, 0, s * .1, 0, Math.PI, true);
    g.fill(); g.stroke();
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, s * .36); g.arc(-s * .08, s * .36, s * .08, 0, Math.PI); g.stroke();
    g.restore();
  },
  (x, y, s, t) => {                                   // 8 · giboulée
    sun(x - s * .2, y - s * .2, s, t, .15); rain(x + s * .08, y + s * .12, s * .9, t, 3, 1);
    cloud(x + s * .1, y - s * .05, s * .75, '#fff');
  },
  (x, y, s) => {                                      // 9 · arc entre deux nuages
    bow(x, y + s * .2, s, s * .42, s * .07, Math.PI, 0);
    cloud(x - s * .36, y + s * .22, s * .45, '#fff'); cloud(x + s * .36, y + s * .22, s * .45, '#fff');
  },
  (x, y, s) => {                                      // 10 · arc double, le second inversé
    g.globalAlpha = .55;
    for (let k = 0; k < 6; k++) {
      g.strokeStyle = BOW[5 - k]; g.lineWidth = s * .04;
      g.beginPath(); g.arc(x, y + s * .25, s * (.47 - k * .04), Math.PI, 0); g.stroke();
    }
    g.globalAlpha = 1; bow(x, y + s * .25, s, s * .3, s * .045, Math.PI, 0);
  },
  (x, y, s, t) => {                                   // 11 · arc qui sourit, et cligne
    bow(x, y + s * .22, s, s * .42, s * .07, Math.PI, 0);
    eyes(x, y - s * .02, s * .9, Math.sin(t * 1.3) > .95); smile(x, y + s * .02, s * .9);
  },
  (x, y, s, t) => {                                   // 12 · la goutte et le prisme
    g.strokeStyle = '#fff'; g.lineWidth = s * .07;
    g.beginPath(); g.moveTo(x - s * .48, y - s * .2); g.lineTo(x - s * .1, y - s * .05); g.stroke();
    g.strokeStyle = K; lw(s * .5);
    g.beginPath(); g.moveTo(x - s * .48, y - s * .2); g.lineTo(x - s * .1, y - s * .05); g.stroke();
    drop(x - s * .05, y, s * .75, '#cfe6f7');
    const p = (Math.sin(t * 2) + 1) / 2;
    for (let k = 0; k < 6; k++) {
      g.strokeStyle = BOW[k]; g.lineWidth = s * .035;
      g.beginPath(); g.moveTo(x + s * .08, y + s * .08); g.lineTo(x + s * .45, y + s * (k * .07) + p * s * .02); g.stroke();
    }
  }
];

/** Vrai s'il y a une icône à l'écran : elles bougent, la boucle doit tourner. */
let iconsShown = false, iconsPop = false;
export const iconsLive = () => iconsShown;
/** Une icône en train d'apparaître : à pleine cadence, pas à vingt images. */
export const iconsPopping = () => iconsPop;

// L'effacement (POUR-ORCA §9) : l'icône rétrécit en 0,15 s ; ses grains partent
// du centre dans tous les sens, freinés, éteints en `r12.eclatVie` s.
const gone = [];               // { r, b, parts: [{ x, y, vx, vy, c }] }, b en s
let goneAt = 0;

/** Le côté d'une icône à l'écran, en px. */
export const iconPx = () => ICON_PX * view.look.icon / ICON0;

/** Une icône que le piéton vient d'effacer (src/panel.js, `pietine`). */
export function eraseIcon(r) {
  const parts = [];
  for (let i = 0; i < r12.eclats; i++) {
    const t = Math.random() * 6.2832, v = r12.eclatV * (4 + 3 * Math.random()) / 7;   // 40 à 70 px/s d'usine
    parts.push({ x: 0, y: 0, vx: Math.cos(t) * v, vy: Math.sin(t) * v, c: arcColour(Math.random()) });
  }
  gone.push({ r, b: performance.now() / 1000, parts });
}

function drawGone(Rt, S, now) {
  const dt = Math.min(0.05, now - goneAt), G = r12.taille * view.look.icon / ICON0, drag = Math.exp(-4 * dt);
  goneAt = now;
  let n = 0;
  for (const e of gone) {
    const f = now - e.b;
    if (f >= Math.max(0.15, r12.eclatVie)) continue;
    gone[n++] = e;
    iconsPop = true;
    const q = flatten(Rt, geoVec(e.r.lon, e.r.lat));
    if (Math.abs(q[2]) > 179.1) continue;
    const X = sx(q[0]), Y = sy(q[1]) - S * .55;
    if (f < 0.15) {
      const k = 1 - f / 0.15;
      ink.save(); ink.translate(X, Y); ink.scale(k, k);
      ICONS[e.r.k % ICONS.length](0, 0, S, now);
      ink.restore();
    }
    const u = f / r12.eclatVie;
    if (u >= 1) continue;
    ink.globalAlpha = 1 - u;
    for (const p of e.parts) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= drag; p.vy *= drag;
      ink.fillStyle = p.c;
      ink.fillRect(Math.round(X + p.x - G / 2), Math.round(Y + p.y - G / 2), Math.ceil(G), Math.ceil(G));
    }
    ink.globalAlpha = 1;
  }
  gone.length = n;
}

function drawReperes(Rt) {
  const S = iconPx(), now = performance.now() / 1000;
  iconsShown = iconsPop = false;
  g = ink;
  ink.textAlign = 'left';
  ink.textBaseline = 'alphabetic';
  for (const r of view.reperes) {
    const f = flatten(Rt, geoVec(r.lon, r.lat));
    if (Math.abs(f[2]) > 179.1) continue;
    const X = sx(f[0]), Y = sy(f[1]);
    if (X < -S || X > view.W + S || Y < -S || Y > view.H + S) continue;
    iconsShown = true;
    // L'apparition : l'icône grossit, dépasse un peu, puis se pose.
    const a = Math.min(1, (Date.now() - r.at) / 350), k = (a < 1 ? 1 + Math.sin(a * Math.PI) * 0.35 : 1) * Math.min(1, a * 3);
    if (a < 1) iconsPop = true;
    if (k <= 0) continue;
    ink.save();
    ink.translate(X, Y - S * .55);
    ink.scale(k, k);
    ICONS[r.k % ICONS.length](0, 0, S, now);
    ink.restore();
  }
  drawGone(Rt, S, now);
}

// ------------------------------------------------- les traits d'ARC-EN-CIEL
// Accrochés à la carte (lon / lat) ; la teinte suit la distance dessinée à
// l'écran, un tour rouge → violet → rouge tous les `r12.tour` px.

/** Les 36 teintes d'un tour, rouge → violet → rouge : 10 px chacune au réglage
 *  d'usine, l'épaisseur du trait. Les segments d'une même teinte partent d'un seul `stroke`. */
const CYC = Array.from({ length: 36 }, (_, k) => {
  const x = k / 6, i = Math.floor(x), f = x - i, a = ARC6[i], b = ARC6[(i + 1) % 6];
  return `rgb(${a[0] + (b[0] - a[0]) * f | 0},${a[1] + (b[1] - a[1]) * f | 0},${a[2] + (b[2] - a[2]) * f | 0})`;
});
const cycColour = t => CYC[Math.round((t - Math.floor(t)) * 36) % 36];

/** À chaque image pendant un dessin : un point tous les 2 px parcourus. */
export function recordTrait(lon, lat) {
  const t = view.traits[view.traits.length - 1];
  const last = t.pts[t.pts.length - 1];
  // `v` : le vecteur, gardé pour ne pas refaire la trigonométrie à chaque image.
  if (!last) { t.pts.push({ lon, lat, d: t.d0, v: geoVec(lon, lat) }); return; }
  const f = flatten(matT(view.R), last.v);
  const dd = Math.hypot(sx(f[0]) - view.W / 2 - view.ox, sy(f[1]) - view.H / 2);
  if (dd >= 2) t.pts.push({ lon, lat, d: last.d + dd, v: geoVec(lon, lat) });
}

function paintTraits(g, Rt) {
  const w = r12.trait, { W, H } = view;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = w;
  for (const t of view.traits) {
    let prev = null, colour = '';
    const end = t.pts.length - 1;
    for (let i = 0; i <= end; i++) {
      const p = t.pts[i];
      const f = flatten(Rt, p.v);
      const q = [sx(f[0]), sy(f[1]), f[2], p.d];
      if (!end) {                               // un appui sans pas : un point
        g.fillStyle = cycColour(p.d / r12.tour);
        g.beginPath(); g.arc(q[0], q[1], w / 2, 0, 6.2832); g.fill();
      }
      // Dézoomé, les points s'entassent : un sommet tous les 2 px suffit.
      if (prev && i < end && Math.abs(q[0] - prev[0]) + Math.abs(q[1] - prev[1]) < 2) continue;
      // Pas de ligne à travers le bord de la carte, ni hors de l'écran.
      const cut = !prev || Math.abs(q[2] - prev[2]) > 180
        || (Math.max(q[0], prev[0]) < -w || Math.min(q[0], prev[0]) > W + w
            || Math.max(q[1], prev[1]) < -w || Math.min(q[1], prev[1]) > H + w);
      const c = cycColour(q[3] / r12.tour);
      if (cut || c !== colour) {
        if (colour) g.stroke();
        colour = '';
        if (!cut) { g.strokeStyle = colour = c; g.beginPath(); g.moveTo(prev[0], prev[1]); }
      }
      if (!cut) g.lineTo(q[0], q[1]);
      prev = q;
    }
    if (colour) g.stroke();
  }
}

// Les traits en image, refaite seulement quand la carte ou les traits
// changent : au repos, les grains redessinent l'encre vingt fois par seconde.
const trCv = document.createElement('canvas');
const trG = trCv.getContext('2d');
let trKey = '', trLast = null;

function drawTraits(Rt) {
  if (!view.traits.length) return;
  const { W, H, dpr } = view, last = view.traits[view.traits.length - 1];
  const key = [...view.R, view.zoom, W, H, view.ox, dpr, view.traits.length,
               last.pts.length, r12.trait, r12.tour].join();
  if (key !== trKey || last !== trLast) {     // `last` : MAISON a pu tout effacer
    trKey = key; trLast = last;
    if (trCv.width !== Math.round(W * dpr) || trCv.height !== Math.round(H * dpr)) {
      trCv.width = Math.round(W * dpr); trCv.height = Math.round(H * dpr);
    }
    trG.setTransform(dpr, 0, 0, dpr, 0, 0);
    trG.clearRect(0, 0, W, H);
    paintTraits(trG, Rt);
  }
  ink.drawImage(trCv, 0, 0, W, H);
}

/** Le piéton, par rapport à la taille commune des icônes. */
const WALKER_SCALE = 1.25;

/** Du sommet de la tête au sol, en unités de la figure. */
const WALKER_H = -(WALKER_HEAD[1] - WALKER_HEAD[2]);

// LA FLÈCHE tourne autour du piéton et dit où l'on va, au cap de
// `gait.angle`. Absente avant le premier pas ; garde ensuite le dernier cap.
function drawArrow(cx, cy, S) {
  if (!gait.moved) return;
  // gait.angle est le cap de la TÊTE, opposé au déplacement : (−sin, cos).
  const a = gait.angle, ux = -Math.sin(a), uy = Math.cos(a);
  const ox = cx, oy = cy - S / 2;               // le milieu de la figure
  const r = S * 0.85, L = S * 0.32, W = S * 0.22;
  const tx = ox + ux * (r + L / 2), ty = oy + uy * (r + L / 2);
  const bx = ox + ux * (r - L / 2), by = oy + uy * (r - L / 2);
  ink.beginPath();
  ink.moveTo(tx, ty);
  ink.lineTo(bx - uy * W, by + ux * W);
  ink.lineTo(bx + uy * W, by - ux * W);
  ink.closePath();
  ink.lineJoin = 'round';
  ink.strokeStyle = 'rgba(255,255,255,0.95)';
  ink.lineWidth = Math.max(2, S * 0.12);
  ink.stroke();
  ink.fillStyle = 'rgba(20,22,26,0.78)';
  ink.fill();
}

// LE PETIT ARC autour du point : six anneaux, rouge dehors, dont chacune
// s'allume avec sa note (src/son.js). Il rend les notes lisibles.
function drawArc(cx, cy, k) {
  ink.lineWidth = 1.8 * k;
  for (let i = 0; i < 6; i++) {
    const a = arcLevel(i);
    if (a < 0.01) continue;
    ink.globalAlpha = a;
    ink.strokeStyle = BANDS[i];
    ink.beginPath();
    ink.arc(cx, cy, (20 - i * 2.2) * k, 0, 6.2832);
    ink.stroke();
  }
  ink.globalAlpha = 1;
}

function drawReticle(cx, cy) {
  const k = view.look.icon / GLYPH_PX;
  drawArc(cx, cy, k);

  // Un point, sans croix : il marque l'endroit exact sans occuper de direction.
  ink.beginPath();
  ink.arc(cx, cy, 2.4 * k, 0, 6.2832);
  ink.strokeStyle = 'rgba(255,255,255,0.95)';
  ink.lineWidth = 2 * k;
  ink.stroke();
  // Encre par défaut ; une teinte franche le garde visible sur une tache
  // irisée, qui passe par tous les gris.
  const d = view.look.dot;
  ink.fillStyle = d <= 0.02 ? 'rgba(20,22,26,0.92)'
                            : `hsl(${Math.round(d * 360)} 78% 44%)`;
  ink.fill();

  // Le piéton fait un quart de plus que les autres icônes ; sa flèche le suit.
  const S = view.look.icon * WALKER_SCALE;
  drawWalker(cx, cy, S / WALKER_H, gait.phase);
  drawArrow(cx, cy, S);
}

/**
 * Le chiffre du carré sous le piéton et son mot, sous ses pieds ; plus bas si
 * le texte d'un haut lieu y est déjà. Rend la boîte.
 */
function drawHere(cx, cy, [lon, lat]) {
  const v = Math.round(valueAt(lon, lat) * 100);
  const text = v + ' %' + (v ? '  ' + motDe(v) : '');
  ink.font = `12px ${FACE}`;
  ink.textAlign = 'center';
  ink.textBaseline = 'top';
  ink.lineJoin = 'round';
  ink.strokeStyle = 'rgba(255,255,255,0.95)';
  ink.lineWidth = 4;
  const w = ink.measureText(text).width / 2 + 4;
  let y = cy + 22 * view.look.icon / GLYPH_PX;     // sous le petit arc
  if (nearBox && overlaps([cx - w, y - 3, cx + w, y + 15], [nearBox])) y = nearBox[3] + 4;
  ink.strokeText(text, cx, y);
  ink.fillStyle = '#0d1015';
  ink.fillText(text, cx, y);
  return [cx - w, y - 3, cx + w, y + 15];
}

// --------------------------------------------------------------- la passe

export function trace(centre) {
  const { W, H } = view;
  ink.clearRect(0, 0, W, H);

  // Les coupures de l'admin, une par poste — pour savoir lequel coûte.
  const cut = view.cut;
  if (cut.ink) { grains.clear(); return; }

  const Rt = matT(view.R);
  if (view.coasts === 'encre') {
    const lw = coastWidth();
    const radius = visibleRadius();
    drawRings(COAST.coast, radius, centre, Rt, lw, 0.92);
    drawRings(COAST.lakes, radius, centre, Rt, lw * 0.8, 0.5);
  }

  // Les traits, puis le repère SOUS le piéton : le piéton se tient dessus.
  drawTraits(Rt);
  drawReperes(Rt);

  const cx = W / 2 + view.ox, cy = H / 2;

  // Emprise du réticule : un carré centré, la flèche pouvant tourner tout autour.
  const rk = view.look.icon / GLYPH_PX;
  const boxes = [
    [cx - 24 * rk, cy - 24 * rk, cx + 24 * rk, cy + 24 * rk]
  ];
  if (railBox) boxes.push(railBox);               // le panneau
  boxes.push(drawHere(cx, cy, centre));
  nearBox = null;                                 // drawLegends le repose
  if (!cut.callouts) drawCallouts(boxes, Rt);
  drawLegends(boxes, Rt);
  drawReticle(cx, cy);                            // le piéton passe au-dessus des hauts lieux
  if (!cut.places) drawPlaces(boxes, Rt);
}
