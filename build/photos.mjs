// Télécharge et réduit les photos de src/photos.js qui manquent dans photos/.
//
//     node build/photos.mjs            celles qui manquent
//     node build/photos.mjs rouge.jpg  celle-là, refaite
//
// Il faut ffmpeg (dans le PATH, ou FFMPEG=chemin). Un site qui refuse : la photo
// est nommée à la fin, l'auteur l'enregistre à la main dans photos/. On ne
// contourne pas.

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PHOTOS } from '../src/photos.js';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'photos');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const COTE = 1200;                       // px, le grand côté au plus
const UA = { 'User-Agent': 'photo-fetch/1.0 (node)' };   // aucun nom : c'est un site extérieur

const get = async url => {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`le site répond ${r.status}`);
  return r;
};

/** L'adresse de l'image, d'après celle de sa page. */
async function image(lien) {
  const m = lien.match(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:(.+)$/);
  // Commons sert une réduction toute faite : inutile de prendre l'original de 20 Mo.
  if (m) return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(decodeURIComponent(m[1]))}?width=1920`;
  const page = await (await get(lien)).text();
  const og = page.match(/<meta[^>]+og:image["'][^>]+content=["']([^"']+)/i) || page.match(/<meta[^>]+content=["']([^"']+)["'][^>]+og:image["']/i);
  if (!og) throw new Error('pas d’image annoncée sur la page');
  return new URL(og[1].replaceAll('&amp;', '&'), lien).href.replace(/^http:/, 'https:');
}

mkdirSync(OUT, { recursive: true });
const voulue = process.argv[2], rate = [];
for (const p of PHOTOS) {
  const cible = join(OUT, p.fichier);
  if (voulue ? voulue !== p.fichier : existsSync(cible)) continue;
  const tmp = mkdtempSync(join(tmpdir(), 'photo-'));
  try {
    const r = await get(await image(p.lien));
    if (!/^image\//.test(r.headers.get('content-type') || '')) throw new Error('ce n’est pas une image');
    writeFileSync(join(tmp, 'brut'), Buffer.from(await r.arrayBuffer()));
    execFileSync(FFMPEG, ['-v', 'error', '-y', '-i', join(tmp, 'brut'), '-frames:v', '1', '-map_metadata', '-1',
      '-vf', `scale='min(${COTE},iw)':'min(${COTE},ih)':force_original_aspect_ratio=decrease:flags=lanczos`,
      '-q:v', '4', cible]);
    console.log('✓', p.fichier);
  } catch (e) {
    rate.push(p); console.log('✗', p.fichier, '—', e.message.split('\n')[0]);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  await new Promise(r => setTimeout(r, 1000));   // un site public : une demande à la fois
}
if (rate.length) {
  console.log('\nÀ enregistrer à la main dans photos/ :');
  for (const p of rate) console.log(' ', p.fichier, p.lien);
  process.exit(1);
}
