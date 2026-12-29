// Le miroir : `node build/check_mirror.mjs`.
//
// Ce qui reste écrit deux fois : la projection (page et shader), la porte et le
// soleil (page et données). Ce script compare les CONSTANTES, lues comme du
// texte. La règle des carrés se contrôle avec build/check_carres.mjs.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = rel => readFileSync(join(ROOT, rel), 'utf8');

const GLSL = src('src/shader.js');
const SKY  = src('src/sky.js');
const PROJ = src('src/projection.js');
const PY   = src('build/make_carres.py');

/** Règle : nom, source et motif, deux fois ; les nombres capturés doivent être égaux, dans l'ordre. */
const RULES = [
  ['la projection',
    GLSL, /A1 = ([\d.]+), A2 = (-[\d.]+), A3 = ([\d.]+), A4 = ([\d.]+);/,
    PROJ, /A1 = ([\d.]+), A2 = (-[\d.]+), A3 = ([\d.]+), A4 = ([\d.]+);/],

  ['la porte',
    SKY, /export const SUN_MAX = ([\d.]+);/,
    PY,  /math\.sin\(math\.radians\(([\d.]+)\)\)/],

  ["l'équation du temps",
    SKY, /- (81)\) \/ (364);\s*const eot = ([\d.]+) \* Math\.sin\(2 \* b\) - ([\d.]+) \* Math\.cos\(b\) - ([\d.]+) \* Math\.sin\(b\)/,
    PY,  /- (81)\) \/ (364)\s*eot = ([\d.]+) \* math\.sin\(2 \* b\) - ([\d.]+) \* math\.cos\(b\) - ([\d.]+) \* math\.sin\(b\)/],

  ['la déclinaison',
    SKY, /decl: -([\d.]+) \* Math\.cos\(2 \* Math\.PI \* \(n \+ (\d+)\)/,
    PY,  /-([\d.]+) \* math\.cos\(2 \* math\.pi \* \(n \+ (\d+)\)/],
];

const num = s => Number(s);
let bad = 0;

for (const [label, srcA, reA, srcB, reB] of RULES) {
  const a = srcA.match(reA), b = srcB.match(reB);
  if (!a || !b) {
    console.error(`✗ ${label} — motif introuvable, ${a ? 'second' : 'premier'} fichier`);
    console.error('  (la formule a été réécrite : relire les deux fichiers, '
                + 'puis corriger le motif ici)');
    bad++;
    continue;
  }
  const va = a.slice(1).map(num), vb = b.slice(1).map(num);
  const same = va.length === vb.length && va.every((v, i) => v === vb[i]);
  if (!same) {
    console.error(`✗ ${label}`);
    console.error(`    ${va.join(', ')}  contre  ${vb.join(', ')}`);
    bad++;
  } else {
    console.log(`✓ ${label.padEnd(30)} ${va.join(', ')}`);
  }
}

if (bad) {
  console.error(`\n${bad} divergence(s) : une copie ne suit plus l'autre.`);
  process.exit(1);
}
console.log('\nLe miroir tient.');
