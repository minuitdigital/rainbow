// =========================================================================
//  LE PASSÉ RECALCULÉ
//
//  Les vingt-quatre dernières heures sous le réticule, recalculées et non
//  mémorisées : le ciel est une fonction pure du lieu et de l'instant.
//  Axe du temps logarithmique : la dernière minute prend la moitié.
// =========================================================================

import { dateAt, elapsedHours, heureAt } from './view.js';
import { solar, sunElev } from './sky.js';
import { partsAt } from './carres.js';

/** La profondeur de champ, en heures simulées. */
export const AGE_MAX = 24;

const NPAST = 320;

/** Âge (h) en deçà duquel on ne comprime plus : 36 s. */
const TAU = 0.01;
const LNSPAN = Math.log1p(AGE_MAX / TAU);

/** Âge en heures → abscisse de 0 (le plus vieux) à 1 (maintenant). */
export const posOf = age => 1 - Math.log1p(Math.max(0, age) / TAU) / LNSPAN;

/**
 * Échantillons du plus ancien au plus récent, reconstruits en place par
 * `recall` : les dessinateurs le lisent, ils ne le gardent pas.
 *
 *    t     heure simulée absolue
 *    h     hauteur du soleil, en degrés
 *    m l c les trois propositions du carré, de 0 à 1, NON pondérées
 *
 *  Les boutons s'appliquent au tracé. Elles avancent d'heure en heure, comme
 *  la carte ; la hauteur du soleil, elle, est celle de l'instant.
 */
export const past = [];

/**
 * Refait les vingt-quatre dernières heures en (lon, lat). Points espacés
 * selon l'axe, pas selon le temps : même finesse partout à l'écran.
 */
export function recall(lon, lat) {
  const now = elapsedHours();
  const hours = new Map();             // une seule fois par heure de la carte
  const at = h => {
    const k = heureAt(h);
    if (!hours.has(k)) hours.set(k, partsAt(lon, lat, k));
    past.push({ t: h, h: sunElev(lon, lat, solar(dateAt(h))), ...hours.get(k) });
  };

  past.length = 0;
  for (let i = NPAST; i >= 1; i--) at(now - TAU * Math.expm1(LNSPAN * (i / NPAST)));
  at(now);
  return past;
}
