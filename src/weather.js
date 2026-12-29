// =========================================================================
//  LA VRAIE MÉTÉO
//
//  La note de chaque carré de 1°, heure par heure : chargement, lecture.
//  Aucune dépendance. Sans réseau ni fichier, RIEN NE CASSE : retour au bruit.
//
//  ESSAI (POUR-ORCA §26 A) : trois jours fixes, du 27 au 29 décembre 2026.
//  Le jour du milieu est joué comme aujourd'hui, à l'heure qu'il est.
// =========================================================================

// data/carres.png, écrit par build/make_carres.py : 72 tranches d'une heure,
// de 360 × 180. LIGNE 0 = LATITUDE -89,5. La note sur 16 bits : R fort, G faible.
// Chaque tranche couvre l'heure qui PRÉCÈDE la sienne.

const PNG = 'data/carres.png';
const META = 'data/carres.json';

/** On redemande le fichier toutes les 6 h. */
const REFRESH_MS = 6 * 3600 * 1000;

/**
 * La grille en mémoire, ou null tant qu'elle n'est pas là.
 *
 *    px      Uint8Array RGBA, nt tranches de ny lignes de nx pixels
 *    t0      millisecondes UTC du premier pas de temps
 *    stepMs  la durée d'un pas
 *    ref     0 h UTC du jour joué comme aujourd'hui
 */
let grid = null;

/** Appelé quand la grille arrive ou change. Posé par initWeather. */
let onArrival = () => {};

/** Où en est le téléchargement. Posé par initWeather également. */
let note = () => {};

let checking = false, checkedAt = 0;

/**
 * UN HORODATAGE SANS FUSEAU EST UNE HEURE LOCALE pour Date.parse, et
 * Open-Meteo en rend. Le script pose le Z ; ceci couvre les autres cas.
 */
function utcOf(s) {
  if (typeof s !== 'string') return NaN;
  const t = /Z$|[+-]\d{2}:?\d{2}$/.test(s) ? s
          : s.length === 16 ? s + ':00Z'
          : s + 'Z';
  return Date.parse(t);
}

/** La grille est-elle utilisable ? */
export const hasWeather = () => grid !== null;

const DAY = 86400000;

/** De l'horloge réelle au jour joué, en ms : des jours entiers. */
export const dayShift = () =>
  grid ? grid.ref - Math.floor(Date.now() / DAY) * DAY : 0;

/** La dernière heure couverte, en heures depuis 1970. */
export const lastHour = () => grid.t0 / 3600000 + grid.nt - 1;

/** La raison du dernier échec, ou null quand tout va bien. */
let trouble = null;

/** Pour le registre DONNÉES. Sans grille, `trouble` dit pourquoi. */
export function weatherInfo() {
  return {
    grid: grid && { t0: grid.t0, nt: grid.nt, nx: grid.nx, ny: grid.ny,
                    made: grid.made, stepMs: grid.stepMs },
    trouble,
    checkedAt,
    nextCheck: checkedAt ? checkedAt + REFRESH_MS : 0
  };
}

/** La note du carré de 1° n° i pour l'heure k (heures depuis 1970), de 0 à 1. */
export function wxNote(k, i) {
  const n = grid ? k - grid.t0 / 3600000 : -1;
  if (n < 0 || n >= grid.nt) return 0;
  const o = (n * grid.nx * grid.ny + i) * 4;
  return (grid.px[o] * 256 + grid.px[o + 1]) / 65535;
}

// ------------------------------------------------------------ l'arrivée

/**
 * Lire les octets d'un PNG passe par un canvas ; `createImageBitmap`
 * décompresse hors du fil principal.
 */
async function decode(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error('carres.png : ' + res.status);

  // Octets comptés au passage, pour afficher la progression.
  const total = +res.headers.get('content-length') || 0;
  const chunks = [];
  let got = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    note('météo', { got, total });
  }

  const blob = new Blob(chunks);
  const bmp = await createImageBitmap(blob);

  const cv = document.createElement('canvas');
  cv.width = bmp.width;
  cv.height = bmp.height;
  const g = cv.getContext('2d', { willReadFrequently: false });
  g.drawImage(bmp, 0, 0);
  bmp.close?.();
  return { data: g.getImageData(0, 0, cv.width, cv.height).data,
           w: cv.width, h: cv.height };
}

/** Prend la grille si elle est nouvelle. Ne lève jamais. */
async function pull() {
  if (checking) return;
  checking = true;
  try {
    const res = await fetch(META, { cache: 'no-cache' });
    if (!res.ok) return;
    const meta = await res.json();

    // Déjà cette grille-là : rien à décoder ni à téléverser.
    if (grid && grid.made === meta.made) return;

    const { data, w, h } = await decode(PNG);
    if (w !== meta.nx || h !== meta.ny * meta.nt)
      throw new Error(`carres.png fait ${w}x${h}, le relevé annonce ` +
                      `${meta.nx}x${meta.ny * meta.nt}`);

    grid = {
      px: data, nx: meta.nx, ny: meta.ny, nt: meta.nt,
      made: meta.made,
      t0: utcOf(meta.t0),
      stepMs: meta.step_h * 3600000,
      ref: utcOf(meta.reference + 'T00:00:00Z')
    };
    trouble = null;
    note('météo', null);
    onArrival();
  } catch (e) {
    // La page continue avec son bruit fractal, mais `trouble` reste
    // affiché : le spectateur doit savoir que la pluie n'est plus vraie.
    trouble = /404/.test(e.message) ? 'aucun relevé publié'
            : /NetworkError|Failed to fetch/i.test(e.message) ? 'serveur injoignable'
            : e.message;
    if (!grid) console.info('météo : pas de grille (%s)', e.message);
    note('météo', null);
  } finally {
    checking = false;
    checkedAt = Date.now();
  }
}

/**
 * Une fois au démarrage ; `arrived` redessine quand la grille tombe. Pas
 * de minuterie : `keepFresh`, appelé par la boucle d'images, ne tourne
 * jamais quand la carte dort.
 */
export function initWeather(arrived, loading) {
  onArrival = arrived || (() => {});
  note = loading || (() => {});
  pull();
}

/** Depuis la boucle d'images ; agit toutes les six heures. */
export function keepFresh() {
  if (!checking && Date.now() - checkedAt > REFRESH_MS) pull();
}
