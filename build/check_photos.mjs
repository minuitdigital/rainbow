// Refuse une photo sans auteur, licence, lien, position ou fichier.
//     node build/check_photos.mjs

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PHOTOS } from '../src/photos.js';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'photos');

/** [largeur, hauteur] d'un JPEG, ou null. */
export function taille(b) {
  if (b.readUInt16BE(0) !== 0xffd8) return null;
  for (let i = 2; i + 9 < b.length;) {
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

let faux = 0;
const vus = new Set();
for (const p of PHOTOS) {
  const mal = [], f = join(DIR, p.fichier || '?');
  for (const k of ['lieu', 'auteur', 'licence', 'fichier']) if (typeof p[k] !== 'string' || !p[k].trim()) mal.push('sans ' + k);
  if (!/^https:\/\//.test(p.lien || '')) mal.push('sans lien');
  if (!(Math.abs(p.lon) <= 180 && Math.abs(p.lat) <= 90)) mal.push('sans position');
  if (!p.nom !== !p.dit) mal.push('un nom sans phrase, ou l’inverse');
  if (vus.has(p.fichier)) mal.push('fichier en double');
  vus.add(p.fichier);
  let t = null;
  if (!p.fichier || !existsSync(f)) mal.push('image absente de photos/');
  else if (!(t = taille(readFileSync(f)))) mal.push('image illisible');
  else if (Math.max(...t) > 1200) mal.push(`image trop grande, ${t.join(' × ')}`);
  if (mal.length) faux++;
  console.log((mal.length ? '✗ ' : '✓ ') + (p.nom || p.lieu).padEnd(36) + (mal.join(', ') || `${t.join(' × ')}, ${Math.round(statSync(f).size / 1024)} Ko`));
}
for (const f of existsSync(DIR) ? readdirSync(DIR) : []) if (!vus.has(f)) { faux++; console.log('✗ ' + f + ' : dans photos/, mais pas dans la liste'); }
console.log(faux ? `\n${faux} à corriger.` : `\nLes ${PHOTOS.length} photos sont en règle.`);
process.exit(faux ? 1 : 0);
