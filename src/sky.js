// =========================================================================
//  LE CIEL — le soleil, puis les trois propositions. Fonctions pures.
//  La porte est le soleil, entre 0 et 42° : exacte, rien d'autre ne l'ouvre.
//  Dedans, toutes les hauteurs valent pareil. La carte se compose dans
//  src/carres.js ; la météo d'ici est le BRUIT du mode dev, la vraie est
//  dans weather.js.
// =========================================================================

import { DEG, RAD, wrap180, geoVec } from './projection.js';
import { LEGENDS, LEGEND_FLOOR } from './legends.js';

/** Au-delà, le centre de l'arc passe sous l'horizon. */
export const SUN_MAX = 42;

// ------------------------------------------------------------- le soleil

/**
 * Déclinaison et longitude subsolaire. Suffisant : on n'est pas un éphéméride.
 * L'équation du temps (`eot`, minutes) est celle de build/make_carres.py :
 * sans elle, la porte serait décalée d'un demi-degré des carrés.
 */
export function solar(date) {
  const n = (date - Date.UTC(date.getUTCFullYear(), 0, 0)) / 86400000;
  const utc = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  const b = 2 * Math.PI * (Math.floor(n) - 81) / 364;
  const eot = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  return {
    decl: -23.44 * Math.cos(2 * Math.PI * (n + 10) / 365.24),
    sublon: -15 * (utc + eot / 60 - 12)
  };
}

/** Hauteur du soleil au-dessus de l'horizon, en degrés. */
export const sunElev = (lon, lat, sun) => {
  const d = sun.decl * DEG, p = lat * DEG, Hh = (lon - sun.sublon) * DEG;
  return Math.asin(Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(Hh)) * RAD;
};

/**
 * Combien de temps le soleil reste entre `lo` et `hi` degrés, en minutes ;
 * par défaut, la porte. C'est la seule valeur exacte que la carte affiche :
 * elle ne dépend que du soleil. null s'il n'en sort pas, ou n'y est pas.
 */
export function openFor(lon, lat, sun, lo = 0, hi = SUN_MAX) {
  const h = sunElev(lon, lat, sun);
  if (h <= lo || h > hi) return null;
  const phi = lat * DEG, dec = sun.decl * DEG;
  const Hn = wrap180(lon - sun.sublon);
  const cs = Math.cos(phi) * Math.cos(dec);
  if (Math.abs(cs) < 1e-7) return null;
  const sp = Math.sin(phi) * Math.sin(dec);

  let Hx = null;
  if (Hn < 0) {                                   // le soleil monte encore
    const c42 = (Math.sin(hi * DEG) - sp) / cs;
    if (c42 >= -1 && c42 <= 1) {
      const H42 = Math.acos(c42) * RAD;
      if (-H42 > Hn) Hx = -H42;
    }
  }
  if (Hx === null) {
    const c0 = (Math.sin(lo * DEG) - sp) / cs;
    if (c0 < -1 || c0 > 1) return null;
    Hx = Math.acos(c0) * RAD;
  }
  const d = Hx - Hn;
  return d > 0 ? d / 15 * 60 : null;              // 15° d'angle horaire par heure
}

// --------------------------------------------------------------- le bruit
const fract = v => v - Math.floor(v);

function hash31(x, y, z) {
  x = fract(x * 0.3183099 + 0.1) * 17;
  y = fract(y * 0.3183099 + 0.2) * 17;
  z = fract(z * 0.3183099 + 0.3) * 17;
  return fract(x * y * z * (x + y + z));
}

function vnoise(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let fx = x - ix, fyy = y - iy, fz = z - iz;
  fx = fx*fx*(3-2*fx); fyy = fyy*fyy*(3-2*fyy); fz = fz*fz*(3-2*fz);
  const L = (a, b, t) => a + (b - a) * t;
  return L(L(L(hash31(ix,iy,iz),     hash31(ix+1,iy,iz),     fx),
             L(hash31(ix,iy+1,iz),   hash31(ix+1,iy+1,iz),   fx), fyy),
           L(L(hash31(ix,iy,iz+1),   hash31(ix+1,iy,iz+1),   fx),
             L(hash31(ix,iy+1,iz+1), hash31(ix+1,iy+1,iz+1), fx), fyy), fz);
}

/** Trois octaves : des motifs de 1 770, 830 et 405 km. Rien de plus fin. */
export const fbm = (x, y, z) =>
  0.56 * vnoise(x, y, z)
  + 0.29 * vnoise(x*2.13, y*2.13, z*2.13)
  + 0.15 * vnoise(x*4.37, y*4.37, z*4.37);

/** La fréquence du champ de pluie sur la sphère unité. */
const FIELD_FREQ = 3.6;

const smooth01 = (t, a, b) => {
  const u = (t - a) / (b - a);
  return u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u);
};

// ====================================================== LA MÉTÉO SIMULÉE
//  Le mode « dev », et la page tant que la donnée n'est pas arrivée.

/** La trouée : une climatologie inventée. */
function gapAt(lat, sun) {
  const a = (lat - sun.decl * 0.45) / 9.5;
  const b = (Math.abs(lat) - 48) / 15;
  return 0.14 + 0.92 * Math.exp(-a * a) + 0.74 * Math.exp(-b * b);
}

/** MÉTÉO simulée, de 0 à 1. */
export function meteoAt(lon, lat, sun, drift) {
  const p = lat * DEG, lo = lon * DEG, cl = Math.cos(p);
  const rain = smooth01(fbm(cl * Math.cos(lo) * FIELD_FREQ + drift,
                            cl * Math.sin(lo) * FIELD_FREQ,
                            Math.sin(p) * FIELD_FREQ), 0.44, 0.70);
  if (rain <= 0) return 0;
  return 1 - Math.exp(-rain * (gapAt(lat, sun) / 1.2) * 6);
}

// ============================================================ LA LÉGENDE
// Des cordes et non des angles : l'écart est sous le pixel, et on évite
// un arc-cosinus par point.

const LEG = LEGENDS.map(l => {
  const v = geoVec(l.lon, l.lat);
  const chord = l.r * DEG;                    // approximation corde ≈ angle
  return { v, q: chord * chord, f: l.f, nom: l.nom, dit: l.dit,
           src: l.src || null, lon: l.lon, lat: l.lat };
});

export const LEGEND_POINTS = LEG;

/** Ce que vaut un haut lieu en `g` (vecteur unitaire). */
function pull(l, g) {
  const dx = g[0] - l.v[0], dy = g[1] - l.v[1], dz = g[2] - l.v[2];
  return l.f * Math.exp(-(dx*dx + dy*dy + dz*dz) / l.q);
}

/**
 * La force du haut lieu le plus fort : un maximum, pas une somme. 0 loin de
 * tous : un plancher partout allumerait la porte entière (« une légende
 * ajoute une zone », DECISIONS §26).
 */
export function legendAt(lon, lat) {
  const g = geoVec(lon, lat);
  let v = 0;
  for (const l of LEG) {
    const e = pull(l, g);
    if (e > LEGEND_FLOOR && e > v) v = e;
  }
  return v > 1 ? 1 : v;
}

/** Le haut lieu dont on est le plus proche, s'il compte encore ici. */
export function nearestLegend(lon, lat) {
  const g = geoVec(lon, lat);
  let best = null, bv = LEGEND_FLOOR;
  for (const l of LEG) {
    const e = pull(l, g);
    if (e > bv) { bv = e; best = l; }
  }
  return best;
}

// ============================================================= LA CHANCE
// Un champ plus lent que la météo, sans rapport avec elle, seuillé serré :
// des poches, pas un voile.

const CHANCE_FREQ = 0.62;                     // ~2 850 km de motif

export function chanceAt(lon, lat, driftC) {
  const p = lat * DEG, lo = lon * DEG, cl = Math.cos(p);
  const f = FIELD_FREQ * CHANCE_FREQ;
  const raw = fbm(cl * Math.cos(lo) * f + driftC + 41,
                  cl * Math.sin(lo) * f + 17,
                  Math.sin(p) * f + 7);
  return smooth01(raw, 0.46, 0.76);
}
