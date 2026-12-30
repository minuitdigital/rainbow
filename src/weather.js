// =========================================================================
//  LA VRAIE MÉTÉO
//
//  Les notes du robot (build/make_notes.py), un petit fichier par heure UTC, toute la
//  Terre : chargement, lecture. Aucune dépendance. Une heure qui manque est dite absente,
//  la pluie est alors simulée (carres.js) : sans réseau ni fichier, RIEN NE CASSE.
// =========================================================================

const META = 'data/heures.json';
const HEURE = 3600000;

/** On redemande la fiche toutes les heures : le robot passe quatre fois par jour, à des heures incertaines. */
const REFRESH_MS = HEURE;
/** Un fichier d'heure manqué se redemande au bout d'une minute. */
const REESSAI_MS = 60000;
/** Un réseau qui ne répond plus ne doit pas laisser l'heure en attente pour toujours. */
const PATIENCE_MS = 20000;

const CASES = 2880 * 1440;

/**
 * Le relevé, ou null tant qu'il n'est pas là : `made`, le passage du modèle ; `k0` et `k1`,
 * sa première et sa dernière heure, en heures depuis 1970. Chacune couvre l'heure qui PRÉCÈDE.
 */
let grid = null;

/** Par heure : { n, va, at } : ses notes (null : en route ; false : absente), une demande en cours, l'heure de l'échec. */
let heures = new Map();
let voulue = 0;                              // la dernière heure demandée

/** Appelé quand le relevé ou une heure arrive, ou manque. Posé par initWeather. */
let onArrival = () => {};

let checking = false, checkedAt = 0;

/** La raison du dernier échec, ou null quand tout va bien. */
let trouble = null;

/** Le relevé est-il là ? */
export const hasWeather = () => grid !== null;

/** Pas encore de réponse : ni vraie météo, ni aveu qu'elle manque. */
export const enAttente = () => !grid && !checkedAt;

/** Pour le registre DONNÉES. Sans relevé, `trouble` dit pourquoi. */
export const weatherInfo = () =>
  ({ grid, trouble, nextCheck: checkedAt ? checkedAt + REFRESH_MS : 0 });

const demander = async url => {
  const res = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(PATIENCE_MS) });
  if (!res.ok) throw new Error(url.split('?')[0] + ' : ' + res.status);
  return res;
};

/**
 * Une heure : seulement les cases de 0,125° qui valent quelque chose, { i, v }, i de 0 à
 * 2880 x 1440 (ligne 0 au sud), v de 1 à 255. Le fichier, en gzip : leur nombre (4 octets),
 * les v, puis les écarts entre les i, sept bits par octet. Lève si le fichier est abîmé.
 */
async function lire(k, made) {
  const nom = new Date(k * HEURE).toISOString().slice(0, 13).replace(/\D/g, '');
  const res = await demander(`data/heures/${nom}.bin?${made}`);
  const o = new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const nb = new DataView(o.buffer).getUint32(0, true);
  if (4 + 2 * nb > o.length) throw new Error(nom + ' : fichier abîmé');
  const i = new Int32Array(nb);
  let q = 4 + nb, at = 0;
  for (let j = 0; j < nb; j++) {
    let x = 0, d = 0;
    for (;;) { const c = o[q++]; x |= (c & 127) << d; if (!(c > 127)) break; d += 7; }
    i[j] = at += x;
  }
  if (q !== o.length || at >= CASES) throw new Error(nom + ' : fichier abîmé');
  return { i, v: o.slice(4, 4 + nb) };
}

/** Les notes de l'heure k ; null : elles arrivent ; false : absente du relevé, manquante ou abîmée. */
export function notesDe(k) {
  if (!grid || k < grid.k0 || k > grid.k1) return false;
  let e = heures.get(k);
  if (!e) heures.set(k, e = { n: null, va: false, at: 0 });
  if (!e.n && !e.va && Date.now() - e.at > REESSAI_MS) {
    e.va = true;
    lire(k, grid.made).then(n => { e.n = n; }, err => { e.n = false; e.at = Date.now(); trouble = err.message; })
      .then(() => { e.va = false; onArrival(); });
  }
  return e.n;
}

/** L'heure affichée, et d'avance la suivante. */
export function notesVues(k) {
  voulue = k;
  const n = notesDe(k);
  if (n) notesDe(k + 1);
  return n;
}

/** La note d'une seule case, de 0 à 255. */
export function noteEn(notes, c) {
  let a = 0, b = notes.i.length;
  while (a < b) { const m = (a + b) >> 1; if (notes.i[m] < c) a = m + 1; else b = m; }
  return notes.i[a] === c ? notes.v[a] : 0;
}

/** Prend le relevé s'il est nouveau. Ne lève jamais. */
export async function relire() {
  if (checking) return;
  checking = true;
  try {
    const meta = await (await demander(META)).json();
    const k0 = Date.parse(meta.t0) / HEURE, k1 = Date.parse(meta.t1) / HEURE;
    if (!(k0 <= k1) || !Date.parse(meta.made)) throw new Error('heures.json : fichier abîmé');
    if (grid?.made !== meta.made) {
      // L'heure affichée d'abord : la carte ne se vide pas quand un relevé remplace l'autre.
      const neuves = new Map();
      if (grid && voulue >= k0 && voulue <= k1) {
        const n = await lire(voulue, meta.made).catch(() => null);
        if (n) neuves.set(voulue, { n, va: false, at: 0 });
      }
      grid = { made: meta.made, k0, k1 };
      heures = neuves;
    }
    trouble = null;
  } catch (e) {
    // La page continue, mais `trouble` reste affiché dans l'admin.
    trouble = /404/.test(e.message) ? 'aucun relevé publié'
            : e instanceof TypeError || e.name === 'TimeoutError' ? 'serveur injoignable'
            : e.message;
    if (!grid) console.info('météo : pas de relevé (%s)', e.message);
  } finally {
    checking = false;
    checkedAt = Date.now();
    onArrival();
  }
}

/**
 * Une fois au démarrage ; `arrived` redessine à chaque arrivée. Pas de minuterie :
 * `keepFresh`, appelé par la boucle d'images, ne tourne jamais quand la carte dort.
 */
export function initWeather(arrived) {
  onArrival = arrived;
  relire();
}

/** Depuis la boucle d'images ; agit une fois par heure. */
export function keepFresh() {
  if (!checking && Date.now() - checkedAt > REFRESH_MS) relire();
}
