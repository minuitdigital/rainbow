// =========================================================================
//  LES ZONES — les sommets de la carte, chacun son étiquette
//
//  Quelques fois par seconde : prendre les carrés les plus forts à l'écran,
//  les apparier aux étiquettes vivantes. Une étiquette est PLANTÉE en
//  longitude et latitude ; elle ne glisse que si le cœur de sa tache est
//  nettement ailleurs. Le chiffre écrit est celui du carré, sans rien y
//  ajouter. Le dessin est dans ink.js.
// =========================================================================

import { DEG, RAD, wrap180, flatten, geoVec, matT } from './projection.js';
import { view, sx, sy, scale, couloir } from './view.js';
import { openFor, sunElev, SUN_MAX } from './sky.js';
import { shown, tailleOf, valueAt } from './carres.js';

const NX = 360, N = NX * 180;
const ECART = 120;              // px entre deux sommets
const NAITRE = 600;             // ms : un sommet qui passe n'a pas d'étiquette
const PAS = 3, PAUSE = 3000;    // le chiffre : 3 points au moins, 3 s au moins
const LOIN = 1000, REPOS = 4000;   // ms : le cœur est ailleurs ; puis on ne bouge plus
const OUVRE = 40, FERME = 90;   // px du piéton à la tache : le détail
const SERRE = 34;               // px entre les points d'une même tache
const MAX = 12;

/**
 * Les étiquettes vivantes, la plus ancienne en premier. Réassigné à chaque
 * passe : liaison vive.
 *    lon lat     où est le point ; tlon tlat : où il va
 *    num         le chiffre écrit ; a : l'opacité
 *    pres        px du piéton au bord de la tache
 *    ouv         le détail est ouvert
 *    sub         [moyenne, basse], ou null
 *    dir min     le côté où regarder (0 = N, 2 = E), les minutes restantes
 */
export let zones = [];
let attente = new Map();        // case d'un sommet nouveau -> depuis quand

/** Le côté où regarder, à l'opposé du soleil : 0 = N, 2 = E… */
function cote(lon, lat, sun) {
  const d = sun.decl * DEG, p = lat * DEG, H = (lon - sun.sublon) * DEG;
  const az = Math.atan2(-Math.sin(H) * Math.cos(d),
                        Math.cos(p) * Math.sin(d) - Math.sin(p) * Math.cos(d) * Math.cos(H)) * RAD;
  return Math.round((az + 180) / 45) % 8;
}

// ------------------------------------------------------------- le balayage

/** Une passe sur l'écran : px de chaque case de 1° allumée, calculés une fois. */
function regard() {
  const Rt = matT(view.R), px = new Map();
  const cx = view.W / 2 + view.ox, cy = view.H / 2;
  /** { x, y, d } : le centre de la case à l'écran, son bord au piéton ; null hors de l'écran. */
  const at = i => {
    let q = px.get(i);
    if (q !== undefined) return q;
    const f = flatten(Rt, geoVec(i % NX - 179.5, Math.floor(i / NX) - 89.5));
    const x = sx(f[0]), y = sy(f[1]);
    q = Math.abs(f[2]) > 179.1 || x < 0 || y < 0 || x > view.W || y > view.H ? null
      : { x, y, d: Math.max(0, Math.hypot(x - cx, y - cy) - 0.7 * DEG * scale()) };
    px.set(i, q);
    return q;
  };
  return at;
}

const voisines = i => {
  const x = i % NX, out = [];
  for (let dy = -NX; dy <= NX; dy += NX) {
    if (i - x + dy < 0 || i - x + dy >= N) continue;
    for (let dx = -1; dx <= 1; dx++) if (dx || dy) out.push(i - x + dy + (x + dx + NX) % NX);
  }
  return out;
};

/** Les cases de proche en proche depuis i, tant que `garde` dit oui. */
function repandre(i, garde) {
  const vu = new Set([i]), pile = [i];
  while (pile.length) for (const j of voisines(pile.pop()))
    if (!vu.has(j) && garde(j)) { vu.add(j); pile.push(j); }
  return vu;
}

/**
 * Les sommets à l'écran, du plus fort au plus faible, à ECART px au moins :
 * des cases sans voisine plus forte. Un plateau n'en est qu'un, à son milieu.
 */
function sommets(at) {
  const fini = new Uint8Array(N), cand = [], seuil = view.look.seuil * 100;
  for (let i = 0; i < N; i++) {
    if (!shown[i] || shown[i] < seuil || fini[i] || !at(i)) continue;
    const v = shown[i], plateau = repandre(i, j => shown[j] === v);
    let haut = true, mx = 0, my = 0, n = 0;
    for (const j of plateau) {
      fini[j] = 1;
      if (haut && voisines(j).some(k => shown[k] > v)) haut = false;
      const q = at(j);
      if (q) { mx += q.x; my += q.y; n++; }
    }
    if (!haut) continue;
    let best = i, bd = Infinity;
    for (const j of plateau) {
      const q = at(j), d = q ? Math.hypot(q.x - mx / n, q.y - my / n) : Infinity;
      if (d < bd) { bd = d; best = j; }
    }
    const s = tailleOf(best), x = best % NX, y = Math.floor(best / NX), q = at(best);
    // Le milieu du carré affiché, et non de la case de 1° ; q reste assez juste.
    cand.push({ i: best, v, x: q.x, y: q.y,
                lon: x - x % s - 180 + s / 2, lat: y - y % s - 90 + s / 2 });
  }
  // À égalité, le plus près du piéton : l'ordre ne dépend pas du balayage.
  cand.sort((a, b) => b.v - a.v || at(a.i).d - at(b.i).d);
  const out = [];
  for (const c of cand) {
    if (out.length >= MAX) break;
    if (out.every(p => Math.hypot(p.x - c.x, p.y - c.y) >= ECART)) out.push(c);
  }
  // La tache d'un sommet : ce qui tient à lui et vaut au moins sa moitié. Il n'y
  // a pas de seuil : sans cette limite, les carrés pâles couvriraient un continent.
  for (const p of out) {
    p.cases = repandre(p.i, j => shown[j] * 2 >= p.v && at(j));
    p.pres = Infinity;
    for (const j of p.cases) p.pres = Math.min(p.pres, at(j).d);
  }
  return out;
}

/** Le chiffre d'un point : il ne change que de 3 points au moins, toutes les 3 s au plus. */
function chiffre(o, now) {
  const n = Math.round(valueAt(o.tlon, o.tlat) * 100);
  if (o.num == null || (n && Math.abs(n - o.num) >= PAS && now - o.numAt >= PAUSE)) { o.num = n; o.numAt = now; }
  return Math.abs(n - o.num) >= PAS;            // il reste à changer
}

/** La moyenne et la basse de la tache ouverte, posées sur leur point s'il y a la place. */
function moyenneBasse(z, at, now) {
  const p = z.p, moi = { x: view.W / 2 + view.ox, y: view.H / 2 }, pris = [{ x: z.X, y: z.Y }];
  z.sub ??= [null, null];
  let vit = false;
  [0.5, 0.12].forEach((f, r) => {
    let o = z.sub[r], ok = false;
    if (p && z.ouv) {
      const but = p.v / 2 * (1 + f), libre = q => pris.every(a => Math.hypot(a.x - q.x, a.y - q.y) >= SERRE);
      const vaut = o ? valueAt(o.tlon, o.tlat) * 100 : 0;
      if (o && o.X != null && Math.abs(vaut - but) <= 5 && libre({ x: o.X, y: o.Y })) ok = true;
      else {
        let best = null, bd = 5;
        for (const j of p.cases) {
          const q = at(j), d = Math.abs(shown[j] - but);
          if (d < bd && libre(q) && Math.hypot(q.x - moi.x, q.y - moi.y) >= 44) { bd = d; best = j; }
        }
        if (best !== null) {
          const lon = best % NX - 179.5, lat = Math.floor(best / NX) - 89.5, q = at(best);
          if (!o) o = z.sub[r] = { lon, lat, a: 0 };
          o.tlon = lon; o.tlat = lat; o.num = null; o.X = q.x; o.Y = q.y;
          ok = true;
        }
      }
      // Cinq points d'écart au moins avec la valeur du dessus.
      if (ok && Math.min(...pris.map(a => a.v ?? z.num)) - Math.round(valueAt(o.tlon, o.tlat) * 100) < 5) ok = false;
    }
    if (!o) return;
    o.a = ok ? Math.min(1, o.a + 0.2) : o.a - 0.2;
    if (o.a <= 0) { z.sub[r] = null; return; }
    if (o.a < 1) vit = true;
    if (!ok) return;
    if (chiffre(o, now)) vit = true;
    pris.push({ x: o.X, y: o.Y, v: o.num });
  });
  return vit;
}

/**
 * Une passe : les sommets, l'appariement, les glissades, les fondus. `sun` :
 * celui de l'instant. true tant qu'il faut repasser sans attendre un geste.
 */
export function scan(sun) {
  const now = performance.now(), at = regard(), P = sommets(at);
  let vit = false;

  for (const z of zones) {
    z.p = null;
    if (z.X == null) { z.seen = true; vit = true; continue; }     // pas encore tracée
    z.seen = false;
    if (z.X < -60 || z.Y < -60 || z.X > view.W + 60 || z.Y > view.H + 60) { z.a = 0; continue; }
    // Son sommet : le plus proche, à moins de 120 px ou dans la même tache.
    let p = null, bd = Infinity;
    const ici = Math.floor(z.tlat + 90) * NX + Math.min(359, Math.floor(z.tlon + 180));
    for (const q of P) {
      const d = Math.hypot(q.x - z.X, q.y - z.Y);
      if (!q.z && d < bd && (d < ECART || q.cases.has(ici))) { bd = d; p = q; }
    }
    if (!p) continue;
    const v = Math.round(valueAt(z.tlon, z.tlat) * 100);
    if (p.v - v >= PAS) z.loin ??= now; else z.loin = null;
    if (z.loin) vit = true;
    // Le point est sorti de la tache, ou le cœur est ailleurs depuis une seconde.
    if (v * 2 < p.v || (z.loin && now - z.loin >= LOIN && now - (z.glisse ?? -1e9) >= REPOS)) {
      z.tlon = p.lon; z.tlat = p.lat; z.glisse = now; z.loin = null; z.numAt = -1e9;
    }
    z.seen = true; z.p = p; p.z = z; z.pres = p.pres;
  }

  // Les nouvelles, si aucune étiquette vivante n'est à côté.
  const neuves = new Map();
  for (const p of P) {
    if (p.z || zones.some(z => z.seen && z.X != null && Math.hypot(z.X - p.x, z.Y - p.y) < ECART)) continue;
    const t = attente.get(p.i) ?? now;
    neuves.set(p.i, t);
    vit = true;
    if (now - t < NAITRE) continue;
    zones.push({ lon: p.lon, lat: p.lat, tlon: p.lon, tlat: p.lat, a: 0, seen: true, p, pres: p.pres, X: p.x, Y: p.y });
  }
  attente = neuves;

  // Une seule ouverte ; elle le reste jusqu'à ce qu'on s'en éloigne vraiment.
  const vues = zones.filter(z => z.seen);
  const ouverte = vues.find(z => z.ouv && z.pres < FERME)
    || vues.filter(z => z.pres < OUVRE).sort((a, b) => a.pres - b.pres)[0];
  for (const z of zones) z.ouv = z === ouverte;

  for (const z of zones) {
    z.a = z.seen ? Math.min(1, z.a + 0.2) : Math.max(0, z.a - 0.15);
    if (z.a < 1) vit = true;
    if (!z.seen) continue;
    if (chiffre(z, now)) vit = true;
    const h = sunElev(z.tlon, z.tlat, sun);
    z.dir = h > 0 && h <= SUN_MAX ? cote(z.tlon, z.tlat, sun) : null;
    z.min = openFor(z.tlon, z.tlat, sun, ...couloir());
    if (moyenneBasse(z, at, now)) vit = true;
  }
  zones = zones.filter(z => z.a > 0.01);
  return vit;
}
