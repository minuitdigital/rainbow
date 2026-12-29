// L'héliodon : les cas de la planche, les bords de la porte et les pôles.
//     node build/check_heliodon.mjs

import { ciel, solar, sunElev, SUN_MAX } from '../src/sky.js';

let faux = 0;
const dit = (nom, ok, vu) => { if (!ok) faux++; console.log((ok ? '✓ ' : '✗ ') + nom.padEnd(38) + vu); };
const hm = m => (m == null ? 'rien de 24 h' : `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')}`);
const cas = (nom, lat, lon, t, quand, h, min, ...couloir) => {
  const c = ciel(lon, lat, solar(new Date(t)), ...couloir);
  dit(nom, c.quand === quand && Math.abs(c.h - h) <= 1 && (min == null ? c.min == null : Math.abs(c.min - min) <= 6),
      `${c.quand}, ${c.h.toFixed(1)}°, ${hm(c.min)}`);
};
// Les trois de la planche, à l'heure du lieu.
cas('Paris, 28 déc., 14 h 30', 48.86, 2.35, '2026-12-28T13:30Z', 'possible', 15, 145);
cas('Quito, 28 déc., midi', -0.18, -78.47, '2026-12-28T17:00Z', 'haut', 67, 190);
cas('Le Caire, 28 déc., 19 h 24', 30.04, 31.24, '2026-12-28T17:24Z', 'couche', -29, 691);
cas('le pôle Nord en décembre', 90, 0, '2026-12-28T12:00Z', 'couche', -23, null);
cas('le pôle Sud en décembre', -90, 0, '2026-12-28T12:00Z', 'possible', 23, null);
// SENSIBILITÉ à – : le couloir va de 10° à 20°.
cas('Paris, 14 h 30, couloir serré', 48.86, 2.35, '2026-12-28T13:30Z', 'possible', 15, 58, 10, 20);
cas('Paris, 16 h, sous le couloir', 48.86, 2.35, '2026-12-28T15:00Z', 'bas', 6.7, 55, 10, 20);
cas('Paris, 9 h 30, sous le couloir', 48.86, 2.35, '2026-12-28T08:30Z', 'bas', 4.9, 48, 10, 20);
cas('Quito, midi, couloir serré', -0.18, -78.47, '2026-12-28T17:00Z', 'haut', 67, 289, 10, 20);

// Partout : ce qui est annoncé arrive bien à la minute dite.
let n = 0, pire = 0;
for (let lat = -88; lat <= 88; lat += 8) for (let h = 0; h < 24; h += 1.7) for (const mois of [0, 3, 6, 9]) for (const [lo, hi] of [[0, SUN_MAX], [10, 20]]) {
  const sun = solar(new Date(Date.UTC(2026, mois, 12, 0, h * 60))), c = ciel(20, lat, sun, lo, hi);
  if (c.min == null) continue;
  const plus = { decl: sun.decl, sublon: sun.sublon - c.min / 4 }, e = sunElev(20, lat, plus);
  pire = Math.max(pire, Math.min(...(c.quand === 'couche' ? [0] : [0, lo, hi]).map(b => Math.abs(e - b)))); n++;
}
dit('la durée annoncée tombe sur un bord', pire < 0.01, `${n} cas, au pire ${pire.toFixed(4)}°`);
for (const [x, q] of [[-0.1, 'couche'], [0.1, 'possible'], [41.9, 'possible'], [42.1, 'haut']])
  dit(`soleil à ${x}°`, ciel(0, 0, { decl: 0, sublon: 90 - x }).quand === q, ciel(0, 0, { decl: 0, sublon: 90 - x }).quand);
console.log(faux ? `\n${faux} faux.` : '\nL’héliodon tient.');
process.exit(faux ? 1 : 0);
