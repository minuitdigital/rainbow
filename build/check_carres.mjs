// Les carrés de la page tiennent-ils la règle ? (POUR-ORCA §34 E)
//
//     node build/check_carres.mjs      il faut data/heures/ : python build/make_notes.py
//
// Les vrais modules de la page tournent ici, sur les vrais fichiers du robot, relus à
// part : seuls le réseau et l'horloge sont imités.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HEURE = 3600000, FICHE = JSON.parse(readFileSync(join(ROOT, 'data/heures.json')));
const K0 = Date.parse(FICHE.t0) / HEURE, K1 = Date.parse(FICHE.t1) / HEURE, K = K0 + 30;

// ------------------------------------------------- le navigateur, imité
let now = (K - 0.5) * HEURE;
Date.now = () => now;
globalThis.window = { devicePixelRatio: 1 };
let panne = null;                                   // url -> réponse à la place de la vraie
const lus = [];
globalThis.fetch = async url => {
  lus.push(url);
  return panne?.(url) ?? new Response(readFileSync(join(ROOT, url.split('?')[0])));
};

const { view, couloir, dateAt, elapsedHours, measure } = await import('../src/view.js');
const { initWeather, notesDe, relire } = await import('../src/weather.js');
const { compose, shown, sunOf, motDe, valueAt, partsAt, plusFort, pluieSimulee, strongest } = await import('../src/carres.js');
const { niveau, pixSous, centrePix } = await import('../src/formes.js');
const { sunElev } = await import('../src/sky.js');
const { LEGENDS } = await import('../src/legends.js');

let arrivee = () => {};
initWeather(() => arrivee());
const attendre = async quoi => { for (let n = 0; n < 400 && !quoi(); n++) await new Promise(ok => setTimeout(ok, 5)); return quoi(); };
measure(1024, 600);
view.clock = 'meteo';

let bad = 0;
const check = (ok, what, more = '') => {
  console.log((ok ? '✓ ' : '✗ ') + what + (more ? ' — ' + more : ''));
  if (!ok) bad++;
};
/** Le zoom où les carrés ont la finesse s (1 = 14 km, 32 = 4°). */
const taille = s => { for (view.zoom = 0.5; niveau() > s; view.zoom *= 1.1); compose(); return niveau() === s; };
const TAILLES = [32, 16, 8, 4, 2, 1];
/** Une heure entière, attendue. */
const heure = async k => { now = (k - 0.5) * HEURE - view.when * HEURE; compose(); await attendre(() => notesDe(k) !== null); compose(); };

/** Le fichier, relu sans la page. */
function relu(k) {
  const o = gunzipSync(readFileSync(join(ROOT, `data/heures/${new Date(k * HEURE).toISOString().slice(0, 13).replace(/\D/g, '')}.bin`)));
  const nb = o.readUInt32LE(0), out = new Map();
  for (let j = 0, q = 4 + nb, at = 0; j < nb; j++) {
    let x = 0, m = 1;
    for (;;) { const c = o[q++]; x += (c & 127) * m; m *= 128; if (c < 128) break; }
    out.set(at += x, o[4 + j]);
  }
  return out;
}
const caseDe = (lon, lat) => Math.floor((lat + 90) * 8) * 2880 + Math.floor((lon + 180) * 8);
const milieu = c => [(c % 2880 + 0.5) / 8 - 180, (Math.floor(c / 2880) + 0.5) / 8 - 90];
/** La règle, réécrite : la note 0,78 vaut 90. */
const regle = v => (v ? Math.max(1, Math.min(100, Math.round(v / 255 * 90 / 0.78))) : 0);

// ------------------------------------------------------------- la vraie météo
check(await attendre(() => notesDe(K)), 'le relevé se lit', `${K1 - K0 + 1} heures, passage ${FICHE.made}`);
await heure(K);
check(dateAt(elapsedHours()).getTime() === now && !pluieSimulee(), "l'heure jouée est l'heure réelle, sur la vraie météo");
await attendre(() => lus.length >= 3);
check(lus.length === 3, "elle lit l'heure affichée et la suivante, rien d'autre", lus.slice(1).map(u => u.slice(12, 22)).join(', '));

const ouvert = (lon, lat, k) => { const h = sunElev(lon, lat, sunOf(k)); return h > 0 && h <= 42; };
let faux = [], vus = 0, vingt = [], panneau = 0;
for (let k = K; k < K + 24; k += 3) {
  await heure(k); taille(1);
  const f = relu(k), cles = [...f.keys()];
  for (let n = 0; n < 400; n++) {
    const [lon, lat] = centrePix(...pixSous(...milieu(cles[(n * 7919 + k) % cles.length])));
    // Loin des bords de la porte et des pôles, où deux cases tombent dans un même carré.
    if (Math.abs(lat) > 60 || !ouvert(lon - 0.2, lat, k) || !ouvert(lon + 0.2, lat, k)) continue;
    const page = Math.round(valueAt(lon, lat) * 100), calcul = regle(f.get(caseDe(lon, lat)));
    vus++;
    // Une case sans milieu de carré à elle se pose sur le voisin : il peut monter, jamais baisser.
    if (page !== calcul && !(page > calcul && [-1, 1, -2880, 2880, -2881, -2879, 2879, 2881].some(d => regle(f.get(caseDe(lon, lat) + d)) === page)))
      faux.push(`${lon.toFixed(2)} ${lat.toFixed(2)} : ${page} et non ${calcul}`);
    if (page === calcul && Math.round(plusFort(partsAt(lon, lat, k)).v * 100) !== page && calcul === regle(f.get(caseDe(lon, lat)))) panneau++;
    if (vingt.length < 20 && n % 9 === 0 && page) vingt.push(page);
  }
}
check(vus > 500 && !faux.length, 'le chiffre de la page est celui du calcul', `${vus} endroits dans la porte, sur 8 heures ; ${faux.slice(0, 3).join(' ; ') || 'dont ' + vingt.join(' ')}`);
check(panneau === 0, 'la courbe du panneau dit le même chiffre', panneau + ' écarts');

await heure(K);
view.belief = { m: 100, l: 100, c: 100 };
taille(1);
const fins = [];
for (let lat = -89.95; lat < 90; lat += 0.06) for (let lon = -179.95; lon < 180; lon += 0.09) { const v = valueAt(lon, lat); if (v) fins.push([lon, lat, v]); }
for (const s of TAILLES) {
  const ok = taille(s), max = new Map();
  for (const [lon, lat, v] of fins) { const p = String(pixSous(lon, lat)); if (!(max.get(p) >= v)) max.set(p, v); }
  let ecart = 0;
  for (const [p, v] of max) if (valueAt(...centrePix(...p.split(',').map(Number))) !== v) ecart++;
  check(ok && !ecart && max.size > 50, `finesse ${s} : un carré vaut le plus fort de ce qu'il contient`, max.size + ' carrés');
}

// ------------------------------------------------------------- les boutons
taille(4);
const pris = fins.filter((_, n) => n % 50 === 0);
const lire = (m, l, c) => { view.belief = { m, l, c }; compose(); return pris.map(([x, y]) => Math.round(valueAt(x, y) * 100)); };
const tout = lire(100, 100, 100), m = lire(100, 0, 0), l = lire(0, 100, 0), c = lire(0, 0, 100), demi = lire(50, 0, 0), rien = lire(0, 0, 0), peu = lire(0, 0, 40);
check(tout.every((v, i) => v === Math.max(m[i], l[i], c[i])), 'la plus forte des trois gagne');
check(m.some(v => v) && demi.every((v, i) => Math.abs(v - m[i] / 2) <= 1) && rien.every(v => !v), 'MÉTÉO multiplie ; tout à 0, rien');
check(c.some(v => v) && peu.every((v, i) => v <= Math.max(c[i], 1)), 'baisser CHANCE ne fait rien naître');

view.look.sens = 0; view.belief = { m: 100, l: 100, c: 100 };
taille(1);
const [lo, hi] = couloir(), dehors = fins.filter(([x, y]) => { const h = sunElev(x, y, sunOf(K)); return valueAt(x, y) && (h < lo - 0.15 || h > hi + 0.15); });
check(lo === 10 && hi === 20 && !dehors.length && fins.some(([x, y]) => valueAt(x, y)), 'SENSIBILITÉ à – : rien ne s’allume hors de 10° à 20°');
view.look.sens = 1;

let lieux = 0; faux = [];
for (let k = K; k < K + 24; k++) for (const s of [1, 32]) {
  await heure(k); view.belief = { m: 0, l: 70, c: 0 }; taille(s);
  for (const q of LEGENDS) if (ouvert(q.lon, q.lat, k) && ouvert(q.lon - 0.2, q.lat, k) && ouvert(q.lon + 0.2, q.lat, k)) {
    lieux++;
    if (Math.round(valueAt(q.lon, q.lat) * 100) !== 70) faux.push(`${q.nom} ${valueAt(q.lon, q.lat)}`);
  }
}
check(lieux > 100 && !faux.length && motDe(70) === "J'y crois !", 'LÉGENDES à 70 : 70 sur chaque lieu, tant qu’il est dans la porte', faux[0] || lieux + ' cas');
check(motDe(0) === '' && motDe(9) === 'À peine…' && motDe(10) === 'Bof…' && motDe(100) === "J'en suis sûr !", 'les dix mots');

// ------------------------------------------------------------- les pannes
view.belief = { m: 100, l: 0, c: 0 };
taille(4);
const simulee = async k => { await heure(k); return pluieSimulee() && strongest() > 0; };
view.when = 24;
check(await simulee(K1 + 3), 'HORAIRE sur demain, hors du relevé : pluie simulée');
view.when = 0;
await heure(K1 - 21);
check(!pluieSimulee(), '… et sur maintenant, la vraie météo revient');
check(await simulee(K1 + 5), 'relevé épuisé : pluie simulée');
taille(1);
{ // La courbe et la carte lisent le même bruit ; une case sans carré à elle monte un peu son voisin.
  let n = 0, ecarts = 0;
  for (let lat = -59.9; lat < 60; lat += 3.1) for (let lon = -179; lon < 180; lon += 2.3) {
    const p = centrePix(...pixSous(lon, lat)), k = K1 + 5;
    if (!ouvert(p[0] - 0.2, p[1], k) || !ouvert(p[0] + 0.2, p[1], k)) continue;
    n++; const d = valueAt(...p) - partsAt(...p, k).m; if (d < -0.0101 || d > 0.05) ecarts++;
  }
  check(n > 500 && !ecarts, 'pluie simulée : la courbe et la carte disent le même chiffre', `${ecarts} sur ${n}`);
}
let k = K0 + 60;
const bon = readFileSync(join(ROOT, 'data/heures.json'));
for (const [nom, reponse] of [
  ['manquant', () => new Response('', { status: 404 })],
  ['abîmé', () => new Response(new Uint8Array([31, 139, 8, 0, 1, 2, 3]))],
  ['coupé en route', u => new Response(gzipSync(gunzipSync(readFileSync(join(ROOT, u.split('?')[0]))).subarray(0, 9000)))],
  ['sans réseau', () => { throw new TypeError('Failed to fetch'); }],
]) {
  k += 2;
  panne = u => (u.endsWith('json') ? null : reponse(u));
  const dit = await simulee(k);
  panne = null; now += 61000;
  notesDe(k); await attendre(() => notesDe(k)); compose();
  check(dit && !pluieSimulee(), `fichier d'heure ${nom} : pluie simulée, puis la vraie revient`);
}
// Un nouveau relevé remplace l'ancien sans vider la carte ; une fiche en panne ne l'enlève pas.
await heure(K + 2);
panne = () => new Response('', { status: 404 });
await relire(); compose();
check(!pluieSimulee() && strongest() > 0, 'fiche en panne : le relevé déjà là reste');
let vide = false;
panne = u => (u.endsWith('json') ? new Response(JSON.stringify({ ...JSON.parse(bon), made: '2030-01-01T00:00:00Z' })) : null);
arrivee = () => { compose(); vide ||= !strongest() || pluieSimulee(); };
await relire();
check(!vide && notesDe(K + 2), "un nouveau relevé remplace l'ancien sans vider la carte");

console.log(bad ? `\n${bad} contrôle(s) manqué(s).` : '\nLes carrés tiennent.');
process.exit(bad ? 1 : 0);
