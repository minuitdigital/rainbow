// Les carrés de la page tiennent-ils la règle ? (POUR-ORCA §26)
//
//     node build/check_carres.mjs                        la règle seule
//     node build/check_carres.mjs …/planche-chiffre.html  et contre la planche
//
// Les vrais modules de la page tournent ici, avec le vrai data/carres.png :
// seuls le navigateur (fetch, canvas) et l'horloge sont imités.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Un PNG RVB 8 bits sans entrelacement → RGBA. */
function readPng(b) {
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20), idat = [];
  if (b[24] !== 8 || b[25] !== 2 || b[28] !== 0) throw new Error('PNG inattendu');
  for (let p = 8; p < b.length;) {
    const n = b.readUInt32BE(p);
    if (b.toString('latin1', p + 4, p + 8) === 'IDAT') idat.push(b.subarray(p + 8, p + 8 + n));
    p += n + 12;
  }
  const raw = inflateSync(Buffer.concat(idat)), row = w * 3;
  const px = new Uint8Array(row * h), data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y++) {
    const type = raw[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const o = y * row + x;
      const a = x >= 3 ? px[o - 3] : 0, u = y ? px[o - row] : 0, c = x >= 3 && y ? px[o - row - 3] : 0;
      const q = a + u - c, pa = Math.abs(q - a), pu = Math.abs(q - u), pc = Math.abs(q - c);
      const add = [0, a, u, (a + u) >> 1, pa <= pu && pa <= pc ? a : pu <= pc ? u : c][type];
      px[o] = raw[y * (row + 1) + 1 + x] + add;
    }
  }
  for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) data[i * 4 + k] = px[i * 3 + k];
  return { width: w, height: h, data };
}

// ------------------------------------------------- le navigateur, imité
const NOW = Date.UTC(2027, 5, 1, 0, 30);           // n'importe quel jour : le 28 est joué
Date.now = () => NOW;
globalThis.fetch = async url => new Response(readFileSync(join(ROOT, url)));
globalThis.createImageBitmap = async blob => readPng(Buffer.from(await blob.arrayBuffer()));
globalThis.document = { createElement: () => {
  let im;
  return { getContext: () => ({ drawImage: b => { im = b; }, getImageData: () => im }) };
} };

const { view, couloir, dateAt, elapsedHours, faceNorth } = await import('../src/view.js');
const { initWeather } = await import('../src/weather.js');
const { compose, shown, sunOf, motDe, valueAt, divide, partsAt, plusFort } = await import('../src/carres.js');
const { sunElev, legendAt } = await import('../src/sky.js');

await new Promise(ok => initWeather(ok));
view.clock = 'meteo';

let bad = 0;
const check = (ok, what, more = '') => {
  console.log((ok ? '✓ ' : '✗ ') + what + (more ? ' — ' + more : ''));
  if (!ok) bad++;
};
/** L'heure H du 28 décembre, carrés de s degrés. La copie de la grille. */
const at = (H, s) => { view.when = H - 1; view.carre = s; compose(); return Uint8Array.from(shown); };
const K0 = Date.UTC(2026, 11, 28) / 3600000;
const lon = i => i % 360 - 179.5, lat = i => Math.floor(i / 360) - 89.5;

// ------------------------------------------------------------- la règle
view.when = 13;
check(dateAt(elapsedHours()).toISOString().startsWith('2026-12-28T13:30'), 'le 28 décembre est joué, à la vraie heure');

const lit = [], high = [];
let coarse = true;
for (let H = 1; H < 24; H++) {
  const g = at(H, 1);
  lit.push(g.filter(v => v).length);
  high.push(g.filter(v => v >= 90).length);
  for (const s of [2, 4]) {
    const G = at(H, s);
    for (let y = 0; y < 180; y += s) for (let x = 0; x < 360; x += s) {
      let m = 0;
      for (let v = 0; v < s; v++) for (let u = 0; u < s; u++) m = Math.max(m, g[(y + v) * 360 + x + u]);
      for (let v = 0; v < s; v++) for (let u = 0; u < s; u++) coarse &&= G[(y + v) * 360 + x + u] === m;
    }
  }
}
check(Math.min(...lit) === 1802 && Math.max(...lit) === 3638, 'carrés de 1° allumés', Math.min(...lit) + ' à ' + Math.max(...lit));
check(Math.min(...high) === 2 && Math.max(...high) === 29, 'carrés à 90 ou plus', Math.min(...high) + ' à ' + Math.max(...high));
check(coarse, 'un carré de 2° ou 4° vaut le plus fort de ses carrés de 1°');

let same = true;
for (const s of [1, 2, 4]) {
  const g = at(14, s);
  for (let i = 0; i < g.length; i += 97)
    same &&= Math.round(100 * plusFort(partsAt(lon(i), lat(i), K0 + 14)).v) === g[i];
}
check(same, 'le passé (panneau) et la carte disent le même chiffre');

view.look.sens = 0;
const [lo, hi] = couloir(), narrow = at(14, 1), sun = sunOf(K0 + 14);
view.belief.l = view.belief.c = 100;
const all = at(14, 1);
const inside = g => g.every((v, i) => { const h = sunElev(lon(i), lat(i), sun); return !v || (h > lo && h <= hi); });
check(lo === 10 && hi === 20, 'SENSIBILITÉ à – : le couloir va de 10° à 20°');
check(narrow.some(v => v) && inside(narrow) && inside(all), 'rien ne s’allume hors du couloir, légendes et chance comprises');
view.look.sens = 1;

const three = at(14, 1);
view.belief = { m: 100, l: 0, c: 0 }; const m = at(14, 1);
view.belief = { m: 0, l: 100, c: 0 }; const l = at(14, 1);
view.belief = { m: 0, l: 0, c: 100 }; const c = at(14, 1);
view.belief = { m: 50, l: 0, c: 0 }; const half = at(14, 1);
view.belief = { m: 0, l: 0, c: 0 }; const none = at(14, 1);
view.belief = { m: 100, l: 0, c: 0 };
check(three.every((v, i) => v === Math.max(m[i], l[i], c[i])), 'la plus forte des trois gagne');
check(l.some(v => v) && l.every((v, i) => !v || legendAt(lon(i), lat(i)) > 0), 'LÉGENDES seul : les hauts lieux, et rien ailleurs');
check(half.every((v, i) => Math.abs(v - m[i] / 2) <= 1) && none.every(v => !v), 'MÉTÉO multiplie ; tout à 0, rien');

// La division : autour du piéton, jusqu'à 1°, sans jamais monter le chiffre.
Object.assign(view, { W: 1024, H: 600, baseScale: 200, zoom: 8 });
const pic = m.indexOf(Math.max(...m));
faceNorth(lon(pic), lat(pic));
const before = at(14, 0);
divide(0);
const wait = divide(3000); compose();
const mid = Uint8Array.from(shown);
divide(10000); compose();
check(wait > 0 && before.every((v, i) => mid[i] <= v && shown[i] <= mid[i]), 'un carré qui se divise ne monte jamais');
check(mid.some((v, i) => v !== before[i]) && [-1, 0, 1].every(d => shown[pic + d] === m[pic + d]), 'à la fin, 1° sous le piéton');
check(motDe(0) === '' && motDe(9) === 'À peine…' && motDe(10) === 'Bof…' && motDe(100) === "J'en suis sûr !", 'les dix mots');
check(valueAt(-180, -90) === shown[0] / 100 && valueAt(180, 90) === shown[359 + 179 * 360] / 100, 'les bords du monde');

// ----------------------------------------------------------- la planche
if (process.argv[2]) {
  const html = readFileSync(process.argv[2], 'utf8');
  const D = JSON.parse(html.slice(html.indexOf('const DATA=') + 11, html.indexOf('const MOTS=')).trim().replace(/;$/, ''));
  for (const s of [1, 2, 4]) {
    let worst = 0, off = 0, total = 0;
    for (let H = 1; H < 24; H++) {
      // En « meilleur » : la planche prend le plus fort de ses carrés de 1°.
      const P = new Uint8Array(64800);
      for (const e of D.tailles[1][H]) {
        const i = e >> 7, x = i % 360, y = Math.floor(i / 360);
        for (let v = y - y % s, n = v + s; v < n; v++) for (let u = x - x % s, q = u + s; u < q; u++)
          P[v * 360 + u] = Math.max(P[v * 360 + u], e & 127);
      }
      at(H, s).forEach((v, i) => {
        worst = Math.max(worst, Math.abs(v - P[i]));
        if (i % s || Math.floor(i / 360) % s) return;
        if (P[i]) total++;
        if (!P[i] !== !v) off++;
      });
    }
    check(worst <= 1 && off <= total / 1000, `planche, 1 h à 23 h, carrés de ${s}°`, `écart le plus grand ${worst} point, ${off} carré(s) sur ${total} allumés d'un seul côté`);
  }
}

console.log(bad ? `\n${bad} contrôle(s) manqué(s).` : '\nLes carrés tiennent.');
process.exit(bad ? 1 : 0);
