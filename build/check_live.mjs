// Le site en ligne est-il entier, et la météo fraîche ? (POUR-ORCA §34 E)
//
//     node build/check_live.mjs [ADRESSE]      une dizaine de secondes, sans navigateur

import { gunzipSync } from 'node:zlib';

const SITE = process.argv[2] || 'https://minuitdigital.github.io/rainbow/', HEURE = 3600000;
let bad = 0;
const check = (ok, what, more = '') => { console.log((ok ? '✓ ' : '✗ ') + what + (more ? ' — ' + more : '')); if (!ok) bad++; };
const lire = async f => { const r = await fetch(new URL(f, SITE), { cache: 'no-store' }); if (!r.ok) throw new Error(f + ' : ' + r.status); return Buffer.from(await r.arrayBuffer()); };

// Tout ce que la page appelle, de proche en proche.
const vus = new Set(['index.html']), manque = [];
for (const f of vus) {
  let t = '';
  try { const b = await lire(f); if (/\.(html|js|css)$/.test(f)) t = b.toString(); } catch (e) { manque.push(e.message); continue; }
  const pose = u => { if (!/^(data:|https?:|#)/.test(u)) vus.add(new URL(u, new URL(f, 'http://x/')).pathname.slice(1)); };
  if (f.endsWith('.html')) for (const m of t.matchAll(/(?:src|href)="([^"?#]+)"/g)) pose(m[1]);
  if (f.endsWith('.css')) for (const m of t.matchAll(/url\(['"]?([^'")]+)/g)) pose(m[1]);
  if (f.endsWith('.js')) {
    for (const m of t.matchAll(/^(?:import|export)[^'"]*?from '(\.[^']+)'/gm)) pose(m[1]);
    for (const m of t.matchAll(/'((?:data|photos)\/[\w./-]+\.\w+)'/g)) vus.add(m[1]);
  }
}
await lire('admin/').catch(e => manque.push(e.message));
check(vus.size > 20 && !manque.length, 'aucun fichier ne manque', manque.join(', ') || vus.size + ' fichiers, et /admin');

const fiche = JSON.parse(await lire('data/heures.json')), k0 = Date.parse(fiche.t0) / HEURE, k1 = Date.parse(fiche.t1) / HEURE;
const age = (Date.now() - Date.parse(fiche.made)) / HEURE, k = Math.ceil(Date.now() / HEURE);
check(age < 24, 'le relevé est frais', `passage ${fiche.made}, il y a ${age.toFixed(1)} h`);
check(k - 24 >= k0 && k + 24 <= k1, 'hier, maintenant et demain y sont', `du ${fiche.t0} au ${fiche.t1}`);
const abimes = [];
let poids = 0;
await Promise.all(Array.from({ length: 8 }, async (_, n) => {
  for (let j = k0 + n; j <= k1; j += 8) {
    const f = `data/heures/${new Date(j * HEURE).toISOString().slice(0, 13).replace(/\D/g, '')}.bin`;
    try { const b = await lire(f), o = gunzipSync(b); poids += b.length; if (!(o.readUInt32LE(0) * 2 + 4 <= o.length)) throw new Error(f + ' : abîmé'); } catch (e) { abimes.push(e.message); }
  }
}));
check(!abimes.length, 'chaque heure se lit', abimes.slice(0, 3).join(', ') || `${k1 - k0 + 1} fichiers, ${(poids / 1e6).toFixed(1)} Mo`);
process.exit(bad ? 1 : 0);
