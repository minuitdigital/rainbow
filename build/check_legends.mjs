// Les lieux de croyance se voient-ils ? `node build/check_legends.mjs`.
//
// Une légende bien écrite peut ne jamais s'allumer, sans que la carte le dise.
// Pour chaque lieu, balaie une journée à quatre dates, SENSIBILITÉ à + et
// LÉGENDES à 100 : combien de temps, à quelle hauteur de soleil, à quel chiffre.

import { LEGENDS } from '../src/legends.js';
import { solar, sunElev, legendSquares, SUN_MAX } from '../src/sky.js';

const carres = legendSquares(1.5);

/** Quatre dates : les solstices et les équinoxes encadrent toute l'année. */
const DATES = ['2026-03-21', '2026-06-21', '2026-09-22', '2026-12-21'];

/** Le pas du balayage, en minutes. Cinq suffit : la porte dure des heures. */
const STEP = 5;

let muets = 0;

for (const jour of DATES) {
  console.log('\n===== ' + jour + ' — croyance « légende » à 100 % =====');

  for (const l of LEGENDS) {
    // Le chiffre se lit au centre du carré de 1°, comme sur la carte.
    const v = Math.round(100 * carres[Math.floor(l.lat + 90) * 360 + Math.floor(l.lon + 180)]);
    let minutes = 0, hBas = Infinity, hHaut = -Infinity;

    for (let m = 0; v > 0 && m < 1440; m += STEP) {
      const d = new Date(jour + 'T00:00:00Z');
      d.setUTCMinutes(m);
      const h = sunElev(l.lon, l.lat, solar(d));
      if (h <= 0 || h > SUN_MAX) continue;
      minutes += STEP;
      if (h < hBas)  hBas  = h;
      if (h > hHaut) hHaut = h;
    }

    const vu = minutes > 0;
    if (!vu) muets++;
    console.log(
      (vu ? '  vu   ' : '  MUET ') + l.nom.padEnd(18) +
      String(v).padStart(4) + ' %' +
      ' · ' + String(Math.round(minutes / 60 * 10) / 10).padStart(4) + ' h/jour' +
      (vu ? ' · soleil ' + hBas.toFixed(1) + '° à ' + hHaut.toFixed(1) + '°'
          : ''));
  }
}

console.log(muets === 0
  ? '\nTous les lieux de croyance s’allument. Chacun quand sa porte est ouverte.'
  : `\n✗ ${muets} lieu(x) ne s’allument jamais : trop faibles, ou porte fermée ce jour-là.`);

process.exit(muets === 0 ? 0 : 1);
