// Le miroir : `node build/check_mirror.mjs`.
//
// Les carrés sont calculés une seule fois (src/carres.js) ; le shader les
// peint. Ce qui reste écrit deux fois : la case sous un point, la force de la
// couleur (relue par la LED), la porte et le soleil (page et données). Ce
// script compare les CONSTANTES, lues comme du texte. La règle elle-même se
// contrôle avec build/check_carres.mjs.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = rel => readFileSync(join(ROOT, rel), 'utf8');

const GLSL = src('src/shader.js');
const SKY  = src('src/sky.js');
const CAR  = src('src/carres.js');
const PY   = src('build/make_carres.py');

/** Règle : nom, source et motif, deux fois ; les nombres capturés doivent être égaux, dans l'ordre. */
const RULES = [
  ['la colonne sous un point',
    GLSL, /clamp\(int\(floor\(lon \+ ([\d.]+)\)\), 0, (\d+)\)/,
    CAR,  /(?=Math\.min\(\d+, Math\.floor\(net\(lon\) \+ (\d+)\))Math\.min\((\d+)/],

  ['la ligne sous un point',
    GLSL, /clamp\(int\(floor\(lat \+ ([\d.]+)\)\), 0, (\d+)\)/,
    CAR,  /(?=Math\.min\(\d+, Math\.floor\(net\(lat\) \+ (\d+)\))Math\.min\((\d+)/],

  ['la force du plus faible carré',
    GLSL, /mix\(([\d.]+), 1\.0, over\) \* uTache/,
    CAR,  /\(([\d.]+) \+ 0\.70 \* Math\.min\(1, \(v - s\)/],

  ['la palette, un tour',
    GLSL, /over \* ([\d.]+) \+ uFranges;[\s\S]*?cos\(([\d.]+) \* k \+ vec3\(([\d.]+), ([\d.]+), ([\d.]+)\)\)/,
    CAR,  /over \* ([\d.]+) \+ L\.franges;[\s\S]*?(?=\[(?:[\d.]+), (?:[\d.]+), (?:[\d.]+)\]\.map\(p => 0\.5 \+ 0\.5 \* Math\.cos\(([\d.]+))\[([\d.]+), ([\d.]+), ([\d.]+)\]/],

  ['le plancher de la palette',
    GLSL, /clamp\(([\d.]+) \+ ([\d.]+) \* c, 0\.0, 1\.0\)/,
    CAR,  /Math\.min\(1, ([\d.]+) \+ ([\d.]+) \* \(m \+/],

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
  console.error(`\n${bad} divergence(s). Le chiffre lu sous le réticule ne `
              + 'décrit plus la couleur affichée.');
  process.exit(1);
}
console.log('\nLe miroir tient.');
