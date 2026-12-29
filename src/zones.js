// =========================================================================
//  LES ZONES — les carrés les plus forts à l'écran, chacun son étiquette
//
//  Quelques fois par seconde : prendre les plus forts, les apparier aux
//  zones vivantes (fondu au lieu de clignotement). Le chiffre écrit est
//  celui du carré, sans rien y ajouter.
// =========================================================================

import { wrap180, flatten, geoVec, matT } from './projection.js';
import { view, sx, sy, couloir, heureNow } from './view.js';
import { openFor, nearestLegend, sunElev } from './sky.js';
import { litSquares, partsAt, plusFort } from './carres.js';
import { terrainAt } from './ground.js';

/** Réassigné à chaque passe : liaison vive. */
export let zones = [];

let nextId = 1;

const hash01 = n => {
  n = Math.imul(n ^ (n >>> 15), 2246822519);
  n = Math.imul(n ^ (n >>> 13), 3266489917);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};

// -------------------------------------------------------- le chiffre porté

/** Le carré, et ce qu'il faut pour sa phrase. La durée est exacte. */
function estimate(p, sun) {
  const { qui } = plusFort(partsAt(p.lon, p.lat, heureNow()));
  const [acc, open] = terrainAt(p.lon, p.lat);
  return { v: p.v, qui, acc, open, h: sunElev(p.lon, p.lat, sun),
           min: openFor(p.lon, p.lat, sun, ...couloir()) };
}

const PHRASES = {
  imminent: ['imminent'],
  nul:      ['personne pour voir', 'pleine mer', 'nul témoin'],
  chance:   ['au hasard', 'un pressentiment', 'rien ne le justifie'],
  soleil:   ['soleil rasant', 'angle juste'],
  averse:   ['averse en cours', "l'averse s'éloigne"],
  horizon:  ['horizon ouvert', 'depuis la crête'],
  trouee:   ['le soleil perce', 'ciel déchiré']
};

const pick = (k, seed) => {
  const l = PHRASES[k];
  return l[Math.floor(seed * 9973) % l.length];
};

/**
 * La phrase dit ce qui PORTE le chiffre, pas ce qu'il vaut. Si c'est la
 * légende, on cite la croyance du lieu.
 */
function phraseFor(p, e, seed) {
  if (e.v > 0.95) return pick('imminent', seed);
  if (e.acc < 0.34) return pick('nul', seed);

  if (e.qui === 'l') {
    // Un carré de 4° porte une légende de n'importe lequel de ses carrés de 1°.
    const L = nearestLegend(p.lon, p.lat, view.look.portee + 3);
    if (L) return L.dit;
  }
  if (e.qui === 'c') return pick('chance', seed);

  if (e.h < 7) return pick('soleil', seed);
  if (e.v > 0.8) return pick('averse', seed);
  if (e.open > 0.86) return pick('horizon', seed);
  return pick('trouee', seed);
}

// ------------------------------------------------------------- le balayage

/** Les carrés les plus forts visibles à l'écran, espacés d'au moins 150 px. */
function findPeaks() {
  const Rt = matT(view.R), found = [];
  for (const p of litSquares(view.look.seuil * 100)) {
    const f = flatten(Rt, geoVec(p.lon, p.lat));
    p.px = sx(f[0]); p.py = sy(f[1]);
    if (p.px > 0 && p.px < view.W && p.py > 0 && p.py < view.H) found.push(p);
  }
  found.sort((a, b) => b.v - a.v);

  const peaks = [];
  for (const c of found) {
    if (peaks.length >= 12) break;
    if (peaks.every(p => Math.hypot(p.px - c.px, p.py - c.py) >= 150)) peaks.push(c);
  }
  return peaks;
}

/**
 * Une passe : détection, appariement, fondu. `sun` : celui de l'instant.
 * true tant qu'un fondu est en cours.
 */
export function scan(sun) {
  const free = zones.slice();
  for (const p of findPeaks()) {
    // La même zone, si le pic n'a pas quitté l'ancien carré de plus de 4°.
    let z = null, bd = 4;
    for (const o of free) {
      const d = Math.max(Math.abs(wrap180(o.lon - p.lon)), Math.abs(o.lat - p.lat));
      if (d < bd) { bd = d; z = o; }
    }
    if (z) free.splice(free.indexOf(z), 1);
    else { z = { seed: hash01(nextId++ * 7919), a: 0 }; zones.push(z); }
    z.lon = p.lon; z.lat = p.lat; z.seen = true;
    z.est = estimate(p, sun);
    z.phrase = phraseFor(p, z.est, z.seed);
  }

  // Celles qu'on n'a pas revues s'effacent, puis s'en vont.
  let fading = false;
  for (const z of zones) {
    z.a = z.seen ? Math.min(1, z.a + 0.18) : Math.max(0, z.a - 0.12);
    if (z.a < 1) fading = true;
    z.seen = false;
  }
  zones = zones.filter(z => z.a > 0.01);
  return fading;
}
