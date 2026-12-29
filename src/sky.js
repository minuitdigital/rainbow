// =========================================================================
//  LE CIEL — le soleil, puis les trois propositions. Fonctions pures.
//  La porte est le soleil, entre 0 et 42° : exacte, rien d'autre ne l'ouvre.
//  Dedans, toutes les hauteurs valent pareil. La carte se compose dans
//  src/carres.js ; la météo d'ici est le BRUIT du mode dev, la vraie est
//  dans weather.js.
// =========================================================================

import { DEG, RAD, wrap180, geoVec } from './projection.js';
import { LEGENDS } from './legends.js';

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
// La même règle pour tous les lieux : ni force ni rayon propres (DECISIONS §30).

export const LEGEND_POINTS = LEGENDS.map(l => ({
  v: geoVec(l.lon, l.lat), nom: l.nom, dit: l.dit, src: l.src || null, lon: l.lon, lat: l.lat }));

/** L'écart d'un point à un lieu, en degrés ; `dlon` et `dlat` : leurs différences. */
const ecart = (l, dlon, dlat) => Math.hypot(dlat, dlon * Math.cos(l.lat * DEG));

/**
 * Ce que vaut la légende dans chaque carré de 1°, de 0 à 1 : 1 dans celui du
 * lieu, puis de moins en moins jusqu'à `portee` degrés. Le plus fort gagne.
 */
export function legendSquares(portee) {
  const out = new Float32Array(360 * 180), n = Math.ceil(portee);
  for (const l of LEGEND_POINTS) {
    const x0 = Math.floor(l.lon + 180), y0 = Math.floor(l.lat + 90);
    const m = Math.min(179, Math.ceil(portee / Math.cos(l.lat * DEG)));
    for (let y = Math.max(0, y0 - n); y <= Math.min(179, y0 + n); y++)
      for (let x = x0 - m; x <= x0 + m; x++) {
        const v = x === x0 && y === y0 ? 1
                : 1 - ecart(l, x - 179.5 - l.lon, y - 89.5 - l.lat) / portee;
        const i = y * 360 + (x + 360) % 360;
        if (v > out[i]) out[i] = v;
      }
  }
  return out;
}

/**
 * Le ciel d'un point, pour l'héliodon : `h`, la hauteur du soleil ; `quand`,
 * 'possible' (dans le couloir, de lo à hi ; la porte entière par défaut), 'haut',
 * 'bas' (levé, mais sous un couloir resserré) ou 'couche' ; `min`, les minutes
 * avant que ça change, ou null si rien ne change de 24 heures.
 */
export function ciel(lon, lat, sun, lo = 0, hi = SUN_MAX) {
  const h = sunElev(lon, lat, sun);
  if (h > lo && h <= hi) return { h, quand: 'possible', min: openFor(lon, lat, sun, lo, hi) };
  const quand = h > hi ? 'haut' : h > 0 ? 'bas' : 'couche', phi = lat * DEG, dec = sun.decl * DEG;
  const H = wrap180(lon - sun.sublon);
  // Les minutes avant que le soleil passe à `bord`, en montant (-1) ou en
  // descendant (1) ; NaN s'il n'y passe jamais. 15° d'angle horaire par heure.
  const passe = (bord, sens) => {
    const c = (Math.sin(bord * DEG) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
    return ((sens * Math.acos(c) * RAD - H + 720) % 360) * 4;
  };
  // Trop bas : il monte vers le couloir, ou il se couche ; le premier des deux.
  const fins = quand === 'haut' ? [passe(hi, 1)] : quand === 'couche' ? [passe(0, -1)] : [passe(lo, -1), passe(0, 1)];
  const min = Math.min(...fins.filter(Number.isFinite));
  return { h, quand, min: Number.isFinite(min) ? min : null };
}

/** Le lieu de croyance le plus proche, à moins de `portee` degrés ; sinon null. */
export function nearestLegend(lon, lat, portee) {
  let best = null, bd = portee;
  for (const l of LEGEND_POINTS) {
    const d = ecart(l, wrap180(lon - l.lon), lat - l.lat);
    if (d < bd) { bd = d; best = l; }
  }
  return best;
}

// ============================================================= LA CHANCE
// Des carrés de 1° tirés au hasard, d'autres à chaque heure (DECISIONS §30).

/** Un tirage de 0 à 1, en entiers : le même partout. */
function hasard(a) {
  a = Math.imul(a ^ (a >>> 16), 0x45d9f3b);
  a = Math.imul(a ^ (a >>> 16), 0x45d9f3b);
  return ((a ^ (a >>> 16)) >>> 0) / 4294967296;
}

/** Le jour de la planche-croyance : ce jour-là, les mêmes tirages qu'elle. */
const K_PLANCHE = Date.UTC(2026, 11, 28) / 3600000;

/**
 * CHANCE dans le carré de 1° n° i, à l'heure k, bouton à `c` (0 à 100) : 0, ou
 * un chiffre de 0 à 1 à multiplier par le bouton. `part` : la part des carrés
 * tirés à l'équateur, bouton à 100. Monter le bouton ajoute des carrés sans
 * déplacer les autres ; un carré tiré dit au moins 1.
 */
export function chanceAt(i, k, c, part) {
  const d = k - K_PLANCHE, jour = Math.floor(d / 24);
  const g = i * 24 + d - jour * 24 + jour * 1555200 | 0;      // 64 800 carrés × 24 h
  if (hasard(g) >= part * Math.cos((Math.floor(i / 360) - 89.5) * DEG) * c / 100) return 0;
  const u = hasard(g ^ 0x9e3779b9);
  return Math.max(u * u, 1 / c);
}
