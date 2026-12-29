// =========================================================================
//  LE PANNEAU — estimateur, la carte, héliodon, les données. Algorithme,
//  légendes, réglages et admin par /admin.
//  Tout ce qu'il affiche décrit LE RÉTICULE, le centre de l'écran.
//  Chaque commande de la plaque a une seule entrée : l'objet `plaque`, que
//  la page et le Raspberry Pi appellent. Ne calcule rien du ciel : lit
//  `history.past` et le pose à l'écran.
// =========================================================================

import { view, faceNorth, centre, sx, sy, simDate,
         beat, beatIdle, pixelCount, loadState, ZMAX, zmin, setZoomTarget, r12, couloir, wxOn } from './view.js';
import { ciel, nearestLegend, LEGEND_POINTS, SUN_MAX } from './sky.js';
import { PHOTOS } from './photos.js';
import { pixSous } from './formes.js';
import { flatten, matT, geoVec, angDist } from './projection.js';
import { past, recall, posOf } from './history.js';
import { plusFort, restart, strongest, valueAt, peint, signal, teinte } from './carres.js';
import { evenement, reglage } from './son.js';
import { dayShift, weatherInfo } from './weather.js';
import { gpuMs } from './map.js';
import { measureRail, ICONS, iconPx, eraseIcon } from './ink.js';

/** ZOOM : à –, la Terre dans une demi-hauteur ; à +, ×32. En progression géométrique. */
const zoomDe = t => zmin() * Math.pow(ZMAX / zmin(), t);
/** La position du bouton, de 0 à 100, pour un zoom. */
export const posZoom = z => 100 * Math.log(z / zmin()) / Math.log(ZMAX / zmin());

const byId = id => document.getElementById(id);
const root = document.documentElement;
const cssOf = n => getComputedStyle(root).getPropertyValue(n).trim();
const bound = (v, a, b) => (v < a ? a : v > b ? b : v);
const tween = (a, b, t) => a + (b - a) * t;

/** Posé par initPanel : le panneau ne connaît pas la boucle d'images. */
let repaint = () => {};

/** Posé par initPanel : retaille les deux calques (pixels réels changés). */
let remeasure = () => {};

/** Posé par initPanel : le détail du shader, mesuré à la demande (admin). */
let profile = () => null;

// ================================================================ LA CROYANCE
// Trois boutons INDÉPENDANTS, chacun de 0 à 100, seul : la plus forte des
// trois propositions gagne (carres.js).

const SHARES = [['w-m', 'm', 'o-m'], ['w-l', 'l', 'o-l'], ['w-c', 'c', 'o-c']];

/** Le `sync` de chaque curseur, posé par initPanel. */
const SYNCS = {};

function setBelief(key, v) {
  view.belief[key] = bound(v, 0, 100);
  showBelief();
  repaint();
}

function showBelief() {
  for (const [id, key, out] of SHARES) {
    const input = byId(id), pct = Math.round(view.belief[key]);
    input.value = pct;
    input.style.setProperty('--p', pct + '%');
    byId(out).textContent = pct + ' %';
  }
  saveKnobs();
}

// ================================================================ LES PLIS
// [bouton, corps, ouvert d'usine]. Les registres, puis l'admin sur deux
// niveaux. Un parent replié cache ses enfants sans toucher à leur état.
const FOLDS = [
  ['pli-est',        'corps-est',        true ],
  ['pli-carte',      'corps-carte',      true ],
  ['pli-hel',        'corps-hel',        true ],
  ['pli-src',        'corps-src',        true ],
  ['pli-croy',       'corps-croy',       true ],
  ['pli-leg',        'corps-leg',        false],
  ['pli-reg',        'corps-reg',        false],
  ['pli-adm',        'corps-adm',        true ],

  ['pli-gfx',        'corps-gfx',        true ],
  ['pli-r-tache',    'corps-r-tache',    true ],
  ['pli-r-panneau',  'corps-r-panneau',  false],

  ['pli-dat',        'corps-dat',        true ],
  ['pli-r-temps',    'corps-r-temps',    true ],
  ['pli-data',       'corps-data',       true ],

  ['pli-cost',       'corps-cost',       false]
];

/** id du corps → est-il replié ? */
const folded = {};

function showFold(btnId, bodyId) {
  const body = byId(bodyId), open = !folded[bodyId];
  body.hidden = !open;
  // `.sub` d'abord : sinon plier un sous-registre plierait toute la boîte.
  (body.closest('.sub') || body.closest('.box')).classList.toggle('folded', !open);
  const b = byId(btnId);
  b.textContent = open ? '−' : '+';
  b.setAttribute('aria-expanded', String(open));
  b.setAttribute('aria-label', open ? 'Replier' : 'Déplier');
}

// ============================================================ LES RÉGLAGES

/** Le contraste déplace toute la gamme d'encres d'un coup. */
function setContrast(t) {
  const L = (lo, hi) => `hsl(213 11% ${tween(lo, hi, t).toFixed(1)}%)`;
  root.style.setProperty('--ink',       L(52, 8));
  root.style.setProperty('--ink-soft',  L(68, 40));
  root.style.setProperty('--ink-faint', L(82, 62));
  root.style.setProperty('--rule',      L(93, 74));
}

/**
 * Curseur des aplats en deux moitiés : 0–50 % du papier nu au tirage
 * d'origine, 50–100 % jusqu'à INK_MAX — l'origine tombe au milieu du rail.
 * La mer a une gamme d'encre plus courte, d'où une course plus longue.
 */
const INK_MAX = { land: 2.4, sea: 4.0 };
const inkDepth = (t, kind) =>
  (t <= 0.5 ? t * 2 : 1 + (t - 0.5) * 2 * (INK_MAX[kind] - 1));

const KNOBS = {
  's-alpha':    { fmt: t => Math.round(t * 100) + ' %',
                  apply: t => root.style.setProperty('--alpha', tween(0.02, 0.96, t).toFixed(3)) },

  's-contrast': { fmt: t => Math.round(t * 100) + ' %', apply: setContrast },

  's-colour':   { fmt: t => (t < 0.02 ? 'gris' : Math.round(t * 100) + ' %'),
                  apply: t => { view.look.sat = tween(0, 1.8, t); repaint(); } },

  's-tache':    { fmt: t => Math.round(tween(0.3, 1.6, t) * 100) + ' %',
                  apply: t => { view.look.tache = tween(0.3, 1.6, t); repaint(); } },

  // IRISATION : la palette ne fait qu'un tour ; le bouton la fait tourner (phase, 0 à 1 tour).
  's-franges':  { fmt: t => Math.round(t * 360) + '°',
                  apply: t => { view.look.franges = t; repaint(); } },

  // LA SENSIBILITÉ resserre la porte (DECISIONS §29) : à +, de 0° à 42° ; à –,
  // autour de 15°. Les deux bords glissent en ligne droite (`couloir`, view.js).
  's-sens':     { fmt: t => Math.round(t * 100) + ' %',
                  apply: t => { view.look.sens = t; repaint(); } },

  // Le couloir le plus serré, admin : son centre, et de combien il s'en écarte.
  's-milieu':   { fmt: t => tween(5, 30, t).toFixed(0) + '°',
                  apply: t => { view.look.milieu = tween(5, 30, t); repaint(); } },

  's-butee':    { fmt: t => '± ' + tween(1, 11, t).toFixed(1) + '°',
                  apply: t => { view.look.butee = tween(1, 11, t); repaint(); } },

  // Le seuil de couleur, admin : sous ce chiffre, du papier. 0 = tout se voit.
  's-seuil-c':  { fmt: t => Math.round(t * 100) + ' %',
                  apply: t => { view.look.seuil = t; repaint(); } },

  // Le trait du 90, provisoire : la note météo qui vaut 90 (ALGORITHME §13).
  's-trait90':  { fmt: t => tween(0.01, 1.01, t).toFixed(2).replace('.', ','),
                  apply: t => { view.look.trait90 = tween(0.01, 1.01, t); repaint(); } },

  // LÉGENDES : où s'éteint la tache d'un lieu. CHANCE : le nombre des carrés.
  's-portee':   { fmt: t => tween(0.5, 5.5, t).toFixed(1).replace('.', ',') + '°',
                  apply: t => { view.look.portee = tween(0.5, 5.5, t); repaint(); } },

  's-hasard':   { fmt: t => tween(0, 0.01, t).toFixed(4).replace('.', ','),
                  apply: t => { view.look.hasard = tween(0, 0.01, t); repaint(); } },

  // La barre du chargement, à l'arrêt.
  's-charge':   { fmt: t => (t * 10).toFixed(1).replace('.', ',') + ' s',
                  apply: t => { view.look.charge = t * 10; restart(); repaint(); } },

  // LE COULOIR : écart des points et épaisseur du trait, indépendants.
  // Chiffres valables au monde entier ; de près l'écart s'allonge (uPorte).
  's-ecart':    { fmt: t => Math.round(tween(0.5, 3.0, t) * 12) + ' px',
                  apply: t => { view.look.pas = tween(0.5, 3.0, t); repaint(); } },

  's-trait':    { fmt: t => (tween(0.5, 3.0, t) * 0.8).toFixed(1) + ' px',
                  apply: t => { view.look.trait = tween(0.5, 3.0, t); repaint(); } },

  // LA PROFONDEUR D'ENCRE des aplats : le milieu du curseur est le tirage
  // d'origine (voir inkDepth).
  's-terres':   { fmt: t => Math.round(t * 100) + ' %',
                  apply: t => { view.look.land = inkDepth(t, 'land'); repaint(); } },

  's-mer':      { fmt: t => Math.round(t * 100) + ' %',
                  apply: t => { view.look.sea = inkDepth(t, 'sea'); repaint(); } },

  's-text':     { fmt: t => tween(9, 14, t).toFixed(0) + ' px',
                  apply: t => root.style.setProperty('--ui-pt', tween(9, 14, t).toFixed(1) + 'px') },

  // ICÔNES : la taille de toutes les icônes de la carte.
  's-icon':     { fmt: t => Math.round(t * 100) + ' %',
                  apply: t => { view.look.icon = tween(9, 28, t); repaint(); } },

  's-zoom':     { fmt: t => '×' + zoomDe(t).toFixed(1),
                  apply: t => { view.anchor = null; setZoomTarget(zoomDe(t)); repaint(); } },

  // LE POINT DU RÉTICULE. Zéro : à l'encre (usine). Au-delà, une teinte
  // franche, pour rester visible par-dessus une tache irisée.
  's-point':    { fmt: t => (t <= 0.02 ? 'encre' : Math.round(t * 360) + '°'),
                  apply: t => { view.look.dot = t; repaint(); } },

  // LA VITESSE, en dev seulement : cinq décades. En météo elle se cache
  // et c'est Temps qui dit quand.
  's-time':     { fmt: t => (t <= 0 ? 'figé'
                             : '×' + Math.round(Math.pow(10, t * 5)).toLocaleString('fr-FR')),
                  apply: t => { view.speed = t <= 0 ? 0 : Math.pow(10, t * 5); repaint(); } }
};

// COULEUR. ON, la tache irisée ; OFF, plus de tache (la carte dessous) et le son se tait.
function showCouleur() {
  const on = byId('s-couleur').checked;
  view.look.grey = on ? 0 : 1;
  reglage.gris = !on;
  byId('o-couleur').textContent = on ? 'ON' : 'OFF';
  // Sans teinte, saturation et irisation n'agissent plus : on les éteint.
  for (const k of ['colour', 'franges']) {
    byId('s-' + k).disabled = !on;
    byId('l-' + k).classList.toggle('off', !on);
  }
  repaint();
  saveKnobs();
}

// LE COULOIR. Deux pointillés aux bords du couloir (SENSIBILITÉ) : la fenêtre rendue
// visible. Une région éteinte entre eux manque de pluie ; dehors, d'heure.
// Éteint par défaut.
function showPorte() {
  const on = byId('s-porte').checked;
  view.look.porte = on ? 1 : 0;
  byId('o-porte').textContent = on ? 'ON' : 'OFF';
  // Couloir éteint, ses deux mesures s'éteignent aussi.
  for (const k of ['ecart', 'trait']) {
    byId('s-' + k).disabled = !on;
    byId('l-' + k).classList.toggle('off', !on);
  }
  repaint();
  saveKnobs();
}

// ============================================================ LA PERFORMANCE

function showRig() {
  view.rig = byId('rig-mini').checked ? 'mini' : 'laptop';
  // Pixels réels changés : retailler, un redessin ne suffit pas.
  remeasure();
  saveKnobs();
}

// ================================================================ L'HORLOGE
// L'heure et la pluie vont ensemble : dev (temps inventé, pluie simulée)
// ou météo (temps réel, vraie prévision). La page part toujours en météo, sans
// se souvenir de dev ; elle y reste seulement tant que data/carres.png manque.

let clockWanted = 'meteo';

function showClock() {
  view.clock = byId('clk-meteo').checked ? 'meteo' : 'dev';
  clockWanted = view.clock;
  showTemps();
  remeasure();
}

/** Appelé par main.js quand la grille météo est versée. */
export function weatherArrived() {
  byId('clk-meteo').disabled = false;
  byId('l-meteo').classList.remove('off');
  if (clockWanted === 'meteo' && view.clock !== 'meteo') {
    byId('clk-meteo').checked = true;
    showClock();
  }
}

// TEMPS — le bouton à trois positions, en heures. En dev il s'éteint et
// la vitesse de l'admin reprend la main.
const TEMPS = { hier: -24, maintenant: 0, demain: 24 };

function showTemps() {
  const met = view.clock === 'meteo';
  const pos = Object.keys(TEMPS).find(k => byId('t-' + k).checked) || 'maintenant';
  view.when = TEMPS[pos];
  for (const k of Object.keys(TEMPS)) {
    byId('t-' + k).disabled = !met;
    byId('l-' + k).classList.toggle('off', !met);
  }
  byId('s-time').closest('.dial').hidden = met;        // Vitesse : l'horloge dev seulement
  repaint();
  saveKnobs();
}

/**
 * Les jauges, quatre fois par seconde au plus : écrire dans le document à
 * chaque image fausserait la mesure elle-même.
 */
let gaugeAt = 0;

function showBeat() {
  const t = performance.now();
  if (t - gaugeAt < 250) return;
  gaugeAt = t;

  const rest = beatIdle();
  const ms = v => v.toFixed(v < 10 ? 2 : 1) + ' ms';

  // La boucle s'arrête quand rien ne bouge : « repos », pas une cadence figée.
  byId('g-fps').textContent = rest ? 'repos' : Math.round(beat.fps) + ' im/s';

  // Tiret : le navigateur refuse l'extension de mesure, pas un coût nul.
  const gpu = view.cut.shader ? null : gpuMs();
  byId('g-gpu').textContent = gpu == null ? '—' : ms(gpu);

  byId('g-ms').textContent    = ms(beat.ms);
  byId('g-map').textContent   = ms(beat.map);
  byId('g-ink').textContent   = ms(beat.ink);
  byId('g-panel').textContent = ms(beat.panel);
  byId('g-px').textContent    = (pixelCount() / 1e6).toFixed(2) + ' Mpx';
}

// ============================================================== LES DONNÉES
// Ce qui est arrivé, de quand date la météo, d'où la page est servie.
// Les tailles viennent de `performance.getEntriesByType('resource')`.

/** Les fichiers qui portent le monde, et le nom qu'on leur donne ici. */
const DATA_FILES = [
  ['data/field.png',   'relief'],
  ['data/coast.js',    'côtes'],
  ['data/cities.js',   'villes'],
  ['data/terrain.js',  'terrain'],
  ['data/carres.png',  'météo']
];

const ko = o => o >= 1048576 ? (o / 1048576).toFixed(1) + ' Mo'
                             : Math.round(o / 1024) + ' Ko';

const HH = ms => {
  const d = new Date(ms);
  return `${HHMM(d.getUTCDate())}/${HHMM(d.getUTCMonth() + 1)} ` +
         `${HHMM(d.getUTCHours())}h`;
};

/** Une ligne du registre. `mood` : '' normal, 'deep' détail, 'bad' manquant. */
function dataRow(nom, val, mood) {
  const row = document.createElement('div');
  row.className = 'gauge' + (mood ? ' ' + mood : '');
  const a = document.createElement('span');
  a.textContent = nom;
  const b = document.createElement('em');
  b.textContent = val;
  row.append(a, b);
  return row;
}

/**
 * Reconstruit la liste, une fois par seconde au plus (minuterie
 * d'initPanel). Refabriquer les nœuds est sans risque : rien n'y est
 * cliquable.
 */
function showData() {
  const box = byId('data-list');
  const seen = new Map();
  for (const e of performance.getEntriesByType('resource'))
    seen.set(e.name.split('?')[0], e);

  const rows = [];
  let manque = 0;

  for (const [path, nom] of DATA_FILES) {
    // D'abord ce qui est en route : `performance` ignore une ressource
    // tant qu'elle n'est pas arrivée. map.js et weather.js comptent les
    // octets au passage.
    const live = loadState.get(nom);
    if (live && live.err) {
      rows.push(dataRow(nom, live.err, 'bad'));
      manque++;
      continue;
    }
    if (live) {
      rows.push(dataRow(nom, live.total
        ? `${ko(live.got)} / ${ko(live.total)}`
        : ko(live.got) + '…', 'live'));
      continue;
    }

    // L'entrée peut être indexée par URL absolue selon le serveur.
    const hit = [...seen.entries()].find(([u]) => u.endsWith('/' + path));
    if (!hit) {
      // Météo absente : pas une anomalie, le relevé dessous l'explique.
      rows.push(dataRow(nom, nom === 'météo' ? 'absente' : 'en attente',
                        'deep'));
      continue;
    }
    const e = hit[1];
    // transferSize vaut zéro depuis le cache : se rabattre sur les autres.
    const size = e.transferSize || e.encodedBodySize || e.decodedBodySize || 0;
    rows.push(dataRow(nom, size ? ko(size) : 'en cache', ''));
  }

  // ---- le relevé météo, et sa fraîcheur
  const w = weatherInfo();
  const now = Date.now();
  rows.push(dataRow('—', '', 'rule'));

  if (w.grid) {
    const fin = w.grid.t0 + (w.grid.nt - 1) * w.grid.stepMs;
    const reste = (fin - now - dayShift()) / 3600000;
    rows.push(dataRow('relevé', HH(w.grid.t0) + ' UTC', 'deep'));
    rows.push(dataRow('heure jouée', HH(now + dayShift()) + ' UTC', 'deep'));
    rows.push(dataRow('couvre', `${w.grid.nt} pas · ` +
      (reste >= 0 ? `+${Math.round(reste)} h devant` : 'DÉPASSÉ'),
      reste >= 0 ? 'deep' : 'bad'));
    rows.push(dataRow('maille', `${w.grid.nx}×${w.grid.ny}`, 'deep'));
  } else {
    rows.push(dataRow('relevé', w.trouble || 'en attente',
                      w.trouble ? 'bad' : 'deep'));
    rows.push(dataRow('la pluie est', 'simulée', 'bad'));
  }

  if (w.nextCheck) {
    const dans = Math.max(0, (w.nextCheck - now) / 3600000);
    rows.push(dataRow('prochain test',
      dans >= 1 ? `dans ${Math.round(dans)} h` : `dans ${Math.round(dans * 60)} min`,
      'deep'));
  }

  // ---- d'où la page est servie : site en ligne ou copie locale.
  rows.push(dataRow('servi par',
    location.protocol === 'file:' ? 'un fichier local'
      : (location.host || 'inconnu'), 'deep'));

  if (manque)
    rows.unshift(dataRow('attention', manque > 1 ? `${manque} fichiers absents`
                                                 : '1 fichier absent', 'bad'));

  box.replaceChildren(...rows);
}

// ================================================================= LA NOTE
// Les « ? » de l'admin : `quoi` dit ce qui est mesuré, `pourquoi` sur quoi
// agir. `pre` et `defs` pour une formule.

const NOTES = {
  fps: {
    nom: 'images par seconde',
    quoi: 'La cadence réelle, tout compris — matériel et logiciel ensemble. '
        + "C'est le seul chiffre qui dise si l'expérience est fluide : au-dessus "
        + 'de cinquante on ne sent rien, en dessous de trente le glissé accroche.',
    pourquoi: '« repos » n’est pas un gel. La boucle d’images s’arrête quand '
        + 'rien ne bouge, et c’est exactement ce qui permet au tableau de ne '
        + 'rien consommer sur un mur pendant des années. Bouge la carte et le '
        + 'compteur repart. Si ce chiffre est bas, regarde lequel des deux '
        + 'chronomètres ci-dessous est gros : celui-là est le coupable.'
  },
  gpu: {
    nom: 'shader',
    quoi: 'Le temps que la carte graphique passe à peindre la carte, mesuré '
        + 'par le pilote lui-même et non à la montre. C’est du MATÉRIEL pur : '
        + 'la projection inversée, les aplats, le couloir — tout ce '
        + 'qui est calculé pixel par pixel.',
    pourquoi: 'Il monte avec le nombre de pixels (voir « pixels » plus bas), '
        + 'pas avec la météo : la tache a son calque à elle (« carte »). Pour le faire baisser d’un coup : passer la machine sur '
        + '« mini ». Un tiret veut dire que le navigateur refuse l’extension de '
        + 'mesure — pas que c’est gratuit.'
  },
  js: {
    nom: 'javascript',
    quoi: 'Le temps que le processeur central passe à préparer une image. '
        + 'C’est du LOGICIEL, et c’est la somme exacte des trois lignes en '
        + 'retrait juste en dessous.',
    pourquoi: 'Il ne dépend presque pas de la taille de la fenêtre — un écran '
        + 'deux fois plus grand ne le change pas — mais du nombre de POINTS à '
        + 'parcourir : sommets des côtes, villes, échantillons d’histoire. '
        + 'Si ce chiffre dépasse celui du shader, c’est le JavaScript qu’il '
        + 'faut alléger, pas la carte.'
  },
  map: {
    nom: 'carte',
    quoi: 'Les pixels de la tache, dessinés un à un dans leur calque, et l’envoi '
        + 'des réglages au processeur graphique.',
    pourquoi: 'Il monte avec le nombre de pixels de la tache à l’écran. Il ne dit '
        + 'rien du coût du fond : l’ordre de dessiner rend la main avant que '
        + 'le shader ait commencé son travail, qui est sur la ligne '
        + '« shader ».'
  },
  ink: {
    nom: 'encre',
    quoi: 'Le calque en deux dimensions posé par-dessus la carte : les traits '
        + 'de côte, les villes, les étiquettes d’arc, les lieux de croyance et '
        + 'le piéton du réticule.',
    pourquoi: 'C’est le poste le plus lourd du logiciel au monde entier, parce '
        + 'qu’il reparcourt les sommets des côtes à chaque image. Il BAISSE '
        + 'quand on zoome : moins de côtes tiennent à l’écran. Si tu vois un '
        + 'gros chiffre ici au monde entier et un petit à ×32, c’est le '
        + 'comportement attendu.'
  },
  panel: {
    nom: 'panneau',
    quoi: 'L’héliodon, le graphe, et les vingt-quatre heures passées sous le '
        + 'réticule — recalculées à chaque fois, jamais mémorisées.',
    pourquoi: 'Il ne dépend ni du zoom ni de la taille de l’écran, seulement '
        + 'du nombre de points d’histoire et de la fréquence à laquelle on les '
        + 'refait. Replier le registre ALGORITHME le met presque à zéro : le '
        + 'graphe ne se dessine plus.'
  },
  formule: {
    nom: 'la formule de la présence',
    quoi: 'La présence est le chiffre que la carte peint, de 1 à 100. Voici '
        + 'd’où il vient.',
    pre: 'Arc-en-ciel = soleil × le plus fort de (météo, légende, chance)',
    defs: [
      ['soleil',   'entre l’horizon et 42°'],
      ['météo',    'pluie et rayon de soleil'],
      ['légende',  'lieu de croyance'],
      ['chance',   'hasard']
    ]
  },

  px: {
    nom: 'pixels',
    quoi: 'Combien de pixels RÉELS le shader calcule à chaque image : la '
        + 'largeur par la hauteur de la fenêtre, multipliées par la densité de '
        + 'l’écran.',
    pourquoi: 'C’est le levier le plus brutal de toute la page, et il agit '
        + 'directement sur la ligne « shader ». Sur un écran dense, passer la '
        + 'machine sur « mini » divise ce nombre par QUATRE — et le temps du '
        + 'shader avec lui. Aucun autre réglage n’a cet effet.'
  },
  rig: {
    nom: 'la machine',
    quoi: 'De quel calculateur la page dispose. « laptop » pour l’écran '
        + 'd’atelier, « mini » pour le Raspberry Pi du tableau.',
    pourquoi: 'Deux choses changent, et ce sont les deux qui comptent : les '
        + 'pixels réels passent de deux à un par pixel de page (quatre fois '
        + 'moins de travail pour le shader), et l’intervalle entre deux '
        + 'balayages passe de 200 à 320 millisecondes. Le choix est mémorisé.'
  },
  clock: {
    nom: 'l’horloge',
    quoi: 'D’où vient l’heure, et donc d’où vient la pluie. « dev » invente '
        + 'un temps que le curseur accélère, de la seconde à l’année, et la '
        + 'pluie est un bruit fractal. « météo » suit le temps réel et va '
        + 'chercher la vraie prévision.',
    pourquoi: 'Les deux vont ensemble : un temps inventé ne peut pas aller '
        + 'chercher une prévision, et une vraie prévision ne se laisse pas '
        + 'accélérer dix mille fois. « météo » restera éteint tant que le '
        + 'fichier data/carres.png ne sera pas à côté de la page — une case '
        + 'qui prétendrait brancher des données absentes mentirait.'
  }
};

/** La note ouverte, ou null. */
let noted = null;

function openNote(key) {
  const n = NOTES[key];
  if (!n) return;
  noted = key;
  byId('note-nom').textContent = n.nom;
  byId('note-quoi').textContent = n.quoi;

  // Une formule se lit en bloc, et la feuille s'élargit pour elle : en
  // colonne étroite, elle partirait en défilement horizontal.
  const pre = byId('note-pre');
  pre.textContent = n.pre || '';
  pre.hidden = !n.pre;

  byId('note-sheet').querySelector('.sheet-inner')
    .classList.toggle('narrow', !n.pre);

  // Les symboles juste dessous, un par ligne.
  const defs = byId('note-defs');
  defs.replaceChildren();
  if (n.defs) {
    for (const [sigle, dit] of n.defs) {
      const dt = document.createElement('dt'); dt.textContent = sigle;
      const dd = document.createElement('dd'); dd.textContent = dit;
      defs.append(dt, dd);
    }
  }
  defs.hidden = !n.defs;

  // Sans `pourquoi`, le paragraphe se cache (sinon : « undefined »).
  const pq = byId('note-pourquoi');
  pq.textContent = n.pourquoi || '';
  pq.hidden = !n.pourquoi;

  byId('note-sheet').hidden = false;
  byId('note-close').focus();
}

function closeNote() {
  byId('note-sheet').hidden = true;
  noted = null;
}

// Réglages mémorisés. Le stockage peut être refusé : tout est enveloppé.
// Pour imposer un nouveau défaut d'index.html, incrémenter le numéro.
const STORE_KEY = 'estimateur.reglages.3';
// Seuls le tableau (« ?pi ») et /admin (« ?admin ») se souviennent. La page
// publique repart à chaque visite des défauts du code (DECISIONS §14).
const KEEP = ['pi', 'admin'].some(k => new URLSearchParams(location.search).has(k));

// Le Pi (« ?pi ») reçoit une fois les réglages légers (REPRISE §4) ; ensuite
// l'admin les change librement. Le drapeau survit aux enregistrements.
const PI_LIGHT = { rig: 'mini', gls: 0.85, glsMove: 0.6, coasts: 'aucune' };
let piDone = false;
const PAL = [0, 6, 8, 12];
const COASTS = ['aucune', 'encre', 'shader'];

function saveKnobs() {
  if (!KEEP) return;
  try {
    const o = { belief: view.belief, couleur: byId('s-couleur').checked,
                porte: byId('s-porte').checked,
                iface: byId('p-interface').checked, poeme: byId('p-poeme').checked,
                temps: Object.keys(TEMPS).find(k => byId('t-' + k).checked),
                rig: view.rig, plis: folded,
                cut: view.cut, gls: view.gls, glsMove: view.glsMove,
                pal: view.pal, coasts: view.coasts, pi: piDone, sens: 4 };
    for (const id of Object.keys(KNOBS)) o[id] = +byId(id).value;
    localStorage.setItem(STORE_KEY, JSON.stringify(o));
  } catch (e) { /* sans mémoire, la page marche quand même */ }
}

function loadKnobs() {
  if (!KEEP) return;
  let o = null;
  try { o = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { /* tant pis */ }
  piDone = !!(o && o.pi);
  if (!piDone && new URLSearchParams(location.search).has('pi')) {
    o = Object.assign(o || {}, PI_LIGHT);
    piDone = true;
  }
  if (!o) return;
  // Avant les carrés (« sens » : 1), les trois croyances étaient des parts d'une somme.
  if (!(o.sens >= 2)) delete o.belief;
  // Le trait du 90 est passé de 0,301 à 0,50 (« sens » : 3).
  if (!(o.sens >= 3)) delete o['s-trait90'];
  // CHANCE est passée de 0,0044 à 0,0053 (« sens » : 4).
  if (!(o.sens >= 4)) delete o['s-hasard'];
  // Sur le tableau, la plaque fait foi : ses commandes arrivent du service
  // (js0, GPIO) dès la connexion. On ne garde que l'admin (DECISIONS §14).
  if (new URLSearchParams(location.search).has('pi'))
    for (const k of ['belief', 'couleur', 'porte', 'iface', 'poeme', 'temps',
                     's-terres', 's-mer', 's-franges', 's-sens', 's-icon', 's-zoom']) delete o[k];
  for (const id of Object.keys(KNOBS))
    if (typeof o[id] === 'number') byId(id).value = bound(o[id], 0, 100);
  if (o.belief && typeof o.belief.m === 'number') Object.assign(view.belief, o.belief);
  byId('s-couleur').checked = o.couleur !== false;
  byId('s-porte').checked = !!o.porte;
  byId('p-interface').checked = o.iface !== false;
  byId('p-poeme').checked = !!o.poeme;
  if (o.temps in TEMPS) byId('t-' + o.temps).checked = true;
  byId(o.rig === 'mini' ? 'rig-mini' : 'rig-laptop').checked = true;
  if (o.cut) for (const k of Object.keys(view.cut))
    if (typeof o.cut[k] === 'boolean') view.cut[k] = o.cut[k];
  if ([0.8, 0.85, 0.9, 0.95, 1].includes(o.gls)) view.gls = o.gls;
  if ([0.3, 0.45, 0.6, 1].includes(o.glsMove)) view.glsMove = o.glsMove;
  if (PAL.includes(o.pal)) view.pal = o.pal;
  if (COASTS.includes(o.coasts)) view.coasts = o.coasts;
  if (o.plis) for (const [, bodyId] of FOLDS)
    if (typeof o.plis[bodyId] === 'boolean') folded[bodyId] = o.plis[bodyId];
}

// ================================================================ LE DESSIN

function fitPlot(cv) {
  const w = cv.clientWidth, h = cv.clientHeight, r = view.dpr;
  if (!w || !h) return null;
  if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) {
    cv.width = Math.round(w * r);
    cv.height = Math.round(h * r);
  }
  const g = cv.getContext('2d');
  g.setTransform(r, 0, 0, r, 0, 0);
  g.clearRect(0, 0, w, h);
  return { g, w, h };
}

function dashAcross(g, x0, y0, x1, y1, colour, dash) {
  g.save();
  g.setLineDash(dash || [1, 3]);
  g.strokeStyle = colour;
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(x0, y0 + .5); g.lineTo(x1, y1 + .5); g.stroke();
  g.restore();
}

/** L'étiquette d'un pic : une boîte sur papier, posée au bout d'une tige. */
function peakTag(g, x, y, text, stemTo, plotW) {
  g.font = '9px ' + cssOf('--mono');
  const bw = g.measureText(text).width + 7, bh = 12;
  const bx = bound(Math.round(x - bw / 2), 1, plotW - bw - 1);
  const by = Math.round(y);
  if (stemTo != null) {
    g.strokeStyle = cssOf('--ink-faint');
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(Math.round(x) + .5, by + bh);
    g.lineTo(Math.round(x) + .5, stemTo);
    g.stroke();
  }
  g.fillStyle = cssOf('--paper');
  g.fillRect(bx, by, bw, bh);
  g.strokeStyle = cssOf('--ink-faint');
  g.strokeRect(bx + .5, by + .5, bw - 1, bh - 1);
  g.fillStyle = cssOf('--ink');
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillText(text, bx + 4, by + bh / 2 + .5);
}

/** La valeur courante, contre le bord droit, pointée vers la courbe. */
function nowTag(g, w, y, text) {
  g.font = '12px ' + cssOf('--mono');
  const bw = g.measureText(text).width + 13, bh = 17, x = w - bw - 6;
  g.beginPath();
  g.moveTo(x, y - bh / 2); g.lineTo(x + bw - 6, y - bh / 2);
  g.lineTo(x + bw, y); g.lineTo(x + bw - 6, y + bh / 2);
  g.lineTo(x, y + bh / 2); g.closePath();
  g.fillStyle = cssOf('--paper'); g.fill();
  g.strokeStyle = cssOf('--ink'); g.lineWidth = 1; g.stroke();
  g.fillStyle = cssOf('--ink');
  g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillText(text, x + 6, y + 1);
}

// ------------------------------------------------------------- l'héliodon
// Le dessin est dans index.html ; ici, la hauteur du soleil et les mots
// (TEXTES §1) : des durées, jamais des heures.

const enHeures = m => {
  m = Math.max(1, Math.round(m));
  return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + HHMM(m % 60) : '');
};

const encore = min => (min == null ? '' : ', encore ' + enHeures(min));

/** [à gauche, à droite], d'après `ciel` (sky.js). */
export function motsDuCiel({ h, quand, min }) {
  if (quand === 'couche') return ['SOLEIL COUCHÉ', min == null ? 'ne se lève pas aujourd’hui' : 'se lève dans ' + enHeures(min)];
  return ['SOLEIL À ' + Math.round(h) + '°',
          quand === 'haut' ? 'trop haut' + encore(min) : quand === 'bas' ? 'trop bas' + encore(min)
          : 'arc possible' + (min == null ? ', tout le jour' : encore(min))];
}

/** La porte en jaune ; dedans, le couloir que règle SENSIBILITÉ, en orange. */
let ditCouloir = '';
function showCouloir() {
  const [lo, hi] = couloir();
  if (lo + ',' + hi === ditCouloir) return;
  ditCouloir = lo + ',' + hi;
  const bord = a => `${(120 - 100 * Math.cos(a * Math.PI / 180)).toFixed(1)} ${(148 - 100 * Math.sin(a * Math.PI / 180)).toFixed(1)}`;
  const part = (a, b, c) => `<path d="M120 148L${bord(a)}A100 100 0 0 1 ${bord(b)}Z" fill="${c}"/>`;
  byId('hel-porte').innerHTML = part(0, SUN_MAX, '#ffe27a') + part(lo, hi, '#ff9f1c');
}

let ditSoleil = '';
/** Rend `quand` (sky.js). */
function showHeliodon(lon, lat, sun) {
  showCouloir();
  const c = ciel(lon, lat, sun, ...couloir()), [gauche, droite] = motsDuCiel(c), cle = gauche + droite + c.h.toFixed(1);
  if (cle === ditSoleil) return c.quand;
  ditSoleil = cle;
  byId('h-sun').textContent = gauche.toLowerCase();
  byId('hel').dataset.ciel = c.quand === 'bas' ? 'haut' : c.quand;     // le même arc barré
  byId('hel-g').textContent = gauche;
  byId('hel-d').textContent = droite;
  // Couché, il se dessine juste sous l'horizon.
  const a = Math.max(-9, c.h) * Math.PI / 180, x = (120 - 100 * Math.cos(a)).toFixed(1), y = (148 - 100 * Math.sin(a)).toFixed(1);
  const nuit = c.quand === 'couche';
  byId('hel-rayon').setAttribute('d', `M${x} ${y}L120 148`);
  byId('hel-rayon').setAttribute('stroke-dasharray', nuit ? '2 3' : 'none');
  const s = byId('hel-soleil');
  s.setAttribute('cx', x); s.setAttribute('cy', y); s.setAttribute('fill', nuit ? '#fff' : '#ffd60a');
  return c.quand;
}

// ------------------------------------------------- la carte et les données
// Les mots : TEXTES §1. Rien n'est réécrit tant que rien ne change.

const dits = {};
const dire = (id, t) => { if (dits[id] !== t) { dits[id] = t; byId(id).textContent = t; } };

const MOIS = ['janv.', 'févr.', 'mars', 'avril', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/** De quand date la prévision, à l'heure d'ici ; ou l'aveu que la pluie n'est pas vraie. */
function releve() {
  const { grid, checkedAt } = weatherInfo(), d = grid && new Date(grid.made);
  if (wxOn()) return `${d.getDate()} ${MOIS[d.getMonth()]}, ${d.getHours()} h`;
  if (!grid && !checkedAt) return '—';                        // pas encore demandé
  const jours = d ? Math.floor((Date.now() - d) / 86400000) : 0;
  return (jours >= 4 ? `aucun depuis ${jours} jours · ` : '') + 'la pluie est simulée';
}

function showSources(lon, lat, quand) {
  const fin = pixSous(lon, lat)[0] === 1;
  dire('src-releve', releve());
  dire('src-precision', quand !== 'possible' ? '—'
    : signal.phase === 'coupee' || (!fin && !navigator.onLine) ? 'pas de réseau'
    : signal.phase ? 'en cours' : fin ? 'reçue ici' : '—');
}

/** L'échelle de LA CARTE : dix couleurs, qui suivent IRISATION. */
let ditEchelle = '';
function showEchelle() {
  const h = Array.from({ length: 10 }, (_, i) =>
    `<i style="background:rgb(${teinte(i / 10 + 0.05).map(a => Math.round(a * 255)).join(' ')})"></i>`).join('');
  if (h !== ditEchelle) byId('echelle').innerHTML = ditEchelle = h;
}

// ------------------------------------------------------------- la présence
// Les vingt-quatre dernières heures du carré sous le piéton : les trois raisons
// d'y croire, et la plus forte.

function drawPresence() {
  const fitted = fitPlot(byId('p-idx'));
  if (!fitted || !past.length) return;
  const { g, w, h } = fitted;

  const plotW = w - 30, TOP = 14, BOT = h - 16;
  const yOf = v => BOT - v * (BOT - TOP);

  dashAcross(g, 0, yOf(0.5), plotW, yOf(0.5), cssOf('--ink-faint'));
  dashAcross(g, 0, yOf(1),   plotW, yOf(1),   cssOf('--ink-faint'));
  g.strokeStyle = cssOf('--ink-soft');
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(0, BOT + .5); g.lineTo(plotW, BOT + .5); g.stroke();

  const now = past[past.length - 1].t;
  const X = s => plotW * posOf(now - s.t);

  // Boutons appliqués ici, pas à l'échantillonnage. Les trois partent de zéro,
  // la plus faible par-dessus : aucune ne cache les autres.
  const base = past.map(s => plusFort(s).v);
  const ink3 = { m: cssOf('--meteo'), l: cssOf('--legende'), c: cssOf('--chance') };
  for (let i = 1; i < past.length; i++) {
    const x = X(past[i - 1]), l = X(past[i]) - x + 0.5;
    const trois = ['m', 'l', 'c'].map(q => [Math.min(1, past[i][q] * view.belief[q] / 100), q]);
    for (const [v, q] of trois.sort((p, r) => r[0] - p[0])) {
      g.fillStyle = ink3[q];
      g.fillRect(x, yOf(v), l, BOT - yOf(v));
    }
  }

  // Le trait d'encre : la plus forte, celle que la carte montre.
  g.beginPath();
  past.forEach((s, i) => {
    const x = X(s), y = yOf(Math.min(1, base[i]));
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  });
  g.strokeStyle = cssOf('--ink');
  g.lineWidth = 1;
  g.stroke();

  // les deux derniers pics qui valaient la peine d'être nommés
  const peaks = [];
  for (let i = 3; i < past.length - 3; i++) {
    const v = base[i];
    if (v < 0.25) continue;
    if (v >= base[i-1] && v >= base[i+1] && v > base[i-3] && v > base[i+3]) {
      if (!peaks.length || X(past[i]) - X(past[peaks[peaks.length-1]]) > 50) peaks.push(i);
    }
  }
  for (const i of peaks.slice(-2)) {
    const v = Math.min(1, base[i]);
    peakTag(g, X(past[i]), Math.max(0, yOf(v) - 16), String(Math.round(v * 100)), yOf(v), plotW);
  }

  g.font = '9px ' + cssOf('--mono');
  g.fillStyle = cssOf('--ink-faint');
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  for (const [v, t] of [[1, '100'], [0.5, '50'], [0, '0']]) g.fillText(t, plotW + 4, yOf(v));

  g.textAlign = 'center';
  g.textBaseline = 'top';
  for (const [age, t] of [[24, '1 j'], [6, '6 h'], [1, '1 h']]) {
    const x = plotW * posOf(age);
    if (x < 10 || x > plotW - 64) continue;
    g.fillStyle = cssOf('--ink-faint');
    g.fillText(t, x, BOT + 4);
    dashAcross(g, x, TOP, x, BOT, 'rgba(20,22,26,0.07)');
  }
  g.textAlign = 'right';
  g.fillStyle = cssOf('--ink-soft');
  g.fillText('maintenant', plotW, BOT + 4);

  const end = Math.min(1, base[base.length - 1]);
  nowTag(g, w, yOf(end), String(Math.round(end * 100)));
}

// ============================================================== LES PASTILLES
// Elles ne sélectionnent rien : elles amènent le réticule.

function buildChips() {
  const box = byId('chips');
  for (const l of LEGEND_POINTS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = l.nom;
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => walkTo(l.lon, l.lat));
    box.appendChild(b);
  }
}

// ============================================================ LA PROVENANCE
// Chaque phrase porte un renvoi vers sa source. LE MÊME MARQUEUR POUR
// TOUTES, sourcées ou non : le manque de source ne se voit qu'à l'ouverture.
// En SVG : il n'existe pas de triangle-i en Unicode.
const INFO_SVG =
  '<svg viewBox="0 0 12 11" aria-hidden="true">' +
    '<path d="M6 1 L11.2 10 L0.8 10 Z" fill="none" stroke="currentColor"' +
      ' stroke-width="1" stroke-linejoin="round"/>' +
    '<circle cx="6" cy="5" r="0.62" fill="currentColor"/>' +
    '<path d="M6 6.5 L6 8.6" stroke="currentColor" stroke-width="1.1"' +
      ' stroke-linecap="round"/>' +
  '</svg>';

const LOIN = 'Aucun lieu de croyance ici.';

/** Le lieu de croyance dont la bulle parle. Null quand elle est fermée. */
let shown = null;

/**
 * Le dernier lieu de croyance écrit. Ne réécrire qu'au changement de lieu :
 * refabriqué à chaque image, le bouton deviendrait incliquable.
 */
let saidFor;

function showSaid(leg) {
  if (leg === saidFor) return;
  saidFor = leg;

  const p = byId('said');
  p.textContent = leg ? leg.dit : LOIN;
  if (!leg) return;

  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'src-mark';
  b.innerHTML = INFO_SVG;
  b.title = 'D’où vient cette phrase';
  b.setAttribute('aria-label', b.title);
  b.addEventListener('click', () => openSrc(leg));
  p.append(' ', b);
}

function openSrc(leg) {
  shown = leg;
  byId('src-nom').textContent = leg.nom;
  byId('src-dit').textContent = leg.dit;

  // La boîte cite, elle ne commente pas : la critique vit dans LEGENDES.md.
  const qui = byId('src-qui');
  qui.textContent = 'Source : ';
  if (leg.src) {
    const a = document.createElement('a');
    a.href = leg.src.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = leg.src.qui;
    qui.append(a);
  } else {
    qui.append('(sans source)');
  }
  byId('src-sheet').hidden = false;
  byId('src-close').focus();
}

function closeSrc() {
  byId('src-sheet').hidden = true;
  shown = null;
}

// ================================================================ LA PLAQUE
// Les commandes gravées (TEXTES.md §9). Une entrée par commande, pour la
// page comme pour le Pi ; chacune pose l'état et remet le curseur.
//
//     boutons rotatifs 0–100 %     plaque.meteo(55), plaque.icones(32), plaque.zoom(0)…
//     interrupteurs                plaque.couloir(true)
//     boutons poussoirs            plaque.maison()
//     Temps                        plaque.temps('hier' | 'maintenant' | 'demain')

/** Un interrupteur affiché : la case, et ON / OFF à côté. */
function showSwitch(id, on) {
  byId(id).checked = on;
  byId('o-' + id.slice(2)).textContent = on ? 'ON' : 'OFF';
}

/** Un bouton rotatif : on pose la valeur, et le curseur fait le reste. */
function turnKnob(id, p) {
  byId(id).value = bound(Math.round(p), 0, 100);
  SYNCS[id]();
}

// INTERFACE. Éteinte, il ne reste que la carte ; on la rallume par le
// bouton en coin ou la touche « i », l'interrupteur étant caché avec elle.
let bare = false;

function showInterface() {
  const on = byId('p-interface').checked;
  bare = !on;
  showSwitch('p-interface', on);
  document.body.classList.toggle('bare', bare);
  byId('iface-on').hidden = on;
  // Le centre de la carte suit le panneau : sans lui, il revient au milieu.
  remeasure();
  saveKnobs();
}

// FORMULE. L'écran de la formule, par-dessus tout ; un clic le ferme et
// éteint l'interrupteur. Le « ? » du registre ALGORITHME garde sa note.
function showFormule() {
  const on = byId('p-formule').checked;
  showSwitch('p-formule', on);
  byId('formule-ecran').hidden = !on;
  document.documentElement.classList.toggle('formule', on);
}

// POÈME. Par-dessus la carte ; le texte est dans index.html.
function showPoeme() {
  const on = byId('p-poeme').checked;
  showSwitch('p-poeme', on);
  byId('poeme').hidden = !on;
  saveKnobs();
}

/** Le piéton au centre, nord en haut ; le zoom ne bouge pas. */
function walkTo(lon, lat) {
  faceNorth(lon, lat);
  repaint();
}

// ARC-EN-CIEL dessine : un appui ouvre un trait sous le piéton, le suivant
// le ferme (src/ink.js). Un nouveau trait reprend la teinte du précédent.
const traitEnd = () => {
  const t = view.traits[view.traits.length - 1];
  return !t ? 0 : t.pts.length ? t.pts[t.pts.length - 1].d : t.d0;
};

function arcEnCiel() {
  view.drawing = !view.drawing;
  if (view.drawing) view.traits.push({ d0: traitEnd(), pts: [] });
  evenement('arc');
  repaint();
}

// LA LED du tableau (src/pi.js) : ce que la carte montre sous le piéton,
// rapporté au point le plus fort de la Terre. Papier = éteinte ;
// sur le point le plus fort = pleine (`peint`, carres.js).
export function ledLevel() {
  const top = peint(strongest());
  return top > 0 ? Math.min(1, peint(hereIdx) / top) : 0;
}

// TÉLÉPORTATION. Un lieu de croyance ou une photo, au hasard — jamais là où l'on est déjà.
function teleportation() {
  const [lon, lat] = centre();
  const here = nearestLegend(lon, lat, view.look.portee);
  const pool = [...LEGEND_POINTS, ...PHOTOS].filter(l => l !== here && angDist(l.lon, l.lat, [lon, lat]) > 0.3);
  const l = pool[Math.floor(Math.random() * pool.length)];
  // Pendant un dessin, le trait se coupe et reprend à l'arrivée.
  if (view.drawing) view.traits.push({ d0: traitEnd(), pts: [] });
  walkTo(l.lon, l.lat);
  evenement('tele');
}

// MAISON. Là où est le tableau, trouvé par son adresse IP (ipwho.is, gratuit,
// sans clé) ; sans réseau ou sans réponse, Paris. Le tableau seulement (« ?pi ») :
// la page publique ne confie pas l'adresse de ses visiteurs. Gardé jusqu'au
// prochain démarrage ; tant que rien n'est trouvé, chaque appui réessaie.
const MAISON = { lon: 2.3522, lat: 48.8566 };
let found = false, asking = false;

function locate() {
  if (found || asking || !new URLSearchParams(location.search).has('pi')) return;
  asking = true;
  fetch('https://ipwho.is/', { signal: AbortSignal.timeout(8000) })
    .then(r => r.json())
    .then(o => {
      if (o.success && Math.abs(o.latitude) <= 90 && Math.abs(o.longitude) <= 180) {
        MAISON.lon = o.longitude; MAISON.lat = o.latitude; found = true;
      }
    })
    .catch(() => {})
    .finally(() => { asking = false; });
}

// Le même appui efface traits et icônes, et coupe un dessin en cours.
function maison() {
  locate();
  view.traits = []; view.drawing = false;
  view.reperes = []; saveReperes();
  walkTo(MAISON.lon, MAISON.lat);
  evenement('maison');
}

// REPÈRE. Pose sous le piéton une icône de la collection, jamais la même que
// la dernière. Mémorisée à part ; MAISON, ou le piéton qui marche dessus, l'efface.
const REPERE_KEY = 'estimateur.reperes.1';

function repere() {
  const [lon, lat] = centre(), prev = view.reperes[view.reperes.length - 1];
  let k;
  do k = Math.floor(Math.random() * ICONS.length); while (prev && k === prev.k);
  view.reperes.push({ lon, lat, at: Date.now(), k, arme: false });
  evenement('poser');
  saveReperes();
  repaint();
}

function saveReperes() {
  if (!KEEP) return;
  try { localStorage.setItem(REPERE_KEY, JSON.stringify(view.reperes)); }
  catch (e) { /* sans mémoire, le repère vit jusqu'au rechargement */ }
}

function loadReperes() {
  if (!KEEP) return;
  try {
    const a = JSON.parse(localStorage.getItem(REPERE_KEY) || '[]');
    if (Array.isArray(a)) view.reperes = a.filter(r =>
      typeof r.lon === 'number' && typeof r.lat === 'number' && typeof r.at === 'number');
    for (const r of view.reperes) if (typeof r.k !== 'number') r.k = Math.floor(Math.random() * ICONS.length);
  } catch (e) { /* tant pis */ }
  for (const r of view.reperes) r.arme = false;   // le piéton est peut-être dessus au démarrage
}

/** À chaque image : le piéton passe sur une icône (à moins d'une demi-icône,
 *  À L'ÉCRAN, de son point de pose) et l'efface. Une icône ne s'arme qu'une
 *  fois que le piéton en est sorti : sinon celle qu'on pose partirait aussitôt. */
export function pietine() {
  const Rt = matT(view.R), half = iconPx() / 2, cx = view.W / 2 + view.ox, cy = view.H / 2;
  for (let i = view.reperes.length - 1; i >= 0; i--) {
    const r = view.reperes[i], f = flatten(Rt, geoVec(r.lon, r.lat));
    if (Math.abs(f[2]) > 179.1 || Math.hypot(sx(f[0]) - cx, sy(f[1]) - cy) >= half) { r.arme = true; continue; }
    if (!r.arme) continue;
    view.reperes.splice(i, 1);
    eraseIcon(r);
    evenement('effacer');
    saveReperes();
    repaint();
  }
}

// LES RÉGLAGES 1.2. Le Pi fait foi : on lit les siens, puis chaque geste
// lui est envoyé ; il les garde et les pousse au tableau (src/pi.js).
// Ailleurs (GitHub Pages, serve.py) /reglages n'existe pas : tiroir caché.
const R12_FMT = { trait: v => v + ' px', tour: v => v + ' px', couleur: v => v + ' s',
                  souffle: v => v + ' s', taille: v => v + ' px',
                  portee: v => '× ' + v, frappe: v => v + ' /s', anneaux: v => '+ ' + v + ' /s',
                  rayon: v => v + ' px', duree: v => v + ' s',
                  eclats: v => v, eclatV: v => v + ' px/s', eclatVie: v => v + ' s' };

/** Pose des valeurs reçues du Pi ; ignore ce qui n'est pas un réglage connu. */
export function applyR12(o) {
  for (const k in r12) {
    if (typeof o[k] !== 'number' || !isFinite(o[k])) continue;
    r12[k] = o[k];
    const input = byId('r12-' + k);
    input.value = o[k];
    input.style.setProperty('--p', (o[k] - input.min) / (input.max - input.min) * 100 + '%');
    byId('o12-' + k).textContent = R12_FMT[k](+input.value);
  }
  repaint();
}

function initR12() {
  applyR12(r12);
  if (!KEEP) return;   // /reglages n'existe que sur le service du Pi : pas de 404 sur la page publique
  fetch('/reglages').then(r => r.ok ? r.json() : Promise.reject()).then(o => {
    applyR12(o);
    byId('r12').hidden = false;
  }).catch(() => {});
  // Au plus dix envois par seconde pendant qu'on tire un curseur.
  let todo = null;
  const flush = () => {
    fetch('/reglages', { method: 'POST', body: JSON.stringify(todo) }).catch(() => {});
    todo = null;
  };
  for (const k in r12) byId('r12-' + k).addEventListener('input', e => {
    applyR12({ [k]: +e.target.value });
    if (!todo) { todo = {}; setTimeout(flush, 100); }
    todo[k] = +e.target.value;
  });
}

export const plaque = {
  interface:      on => { byId('p-interface').checked = !!on; showInterface(); },
  formule:        on => { byId('p-formule').checked = !!on; showFormule(); },
  poeme:          on => { byId('p-poeme').checked = !!on; showPoeme(); },

  meteo:          p => setBelief('m', p),
  legendes:       p => setBelief('l', p),
  chance:         p => setBelief('c', p),
  arcEnCiel,
  repere,
  teleportation,
  maison,

  temps:          pos => {
    if (!(pos in TEMPS)) return;
    byId('t-' + pos).checked = true;
    showTemps();
  },

  contrasteTerre: p => turnKnob('s-terres', p),
  contrasteMer:   p => turnKnob('s-mer', p),
  irisation:      p => turnKnob('s-franges', p),
  sensibilite:    p => turnKnob('s-sens', p),
  icones:         p => turnKnob('s-icon', p),
  zoom:           p => turnKnob('s-zoom', p),
  couloir:        on => { byId('s-porte').checked = !!on; showPorte(); },
  couleur:        on => { byId('s-couleur').checked = !!on; showCouleur(); }
};

// ================================================================ LA LECTURE

const HHMM = n => String(n).padStart(2, '0');

/** L'indice d'arc-en-ciel sous le piéton, 0 – 1 (« h-idx »). */
let hereIdx = 0;

/** À chaque image. `c` : le réticule ; `sun` : le soleil de l'instant simulé. */
export function refreshPanel(sun, c, now) {
  const [lon, lat] = c;
  recall(lon, lat);
  // Le chiffre de la carte, lu et non recalculé. Même sans panneau : la LED
  // du tableau le suit (src/pi.js).
  hereIdx = valueAt(lon, lat);
  const quand = showHeliodon(lon, lat, sun);
  if (bare) {
    const t = releve();
    byId('releve-seul').hidden = !t.includes('simulée');
    dire('releve-seul', 'relevé : ' + t);
    return;
  }
  showSources(lon, lat, quand);
  showEchelle();

  byId('f-pos').textContent =
    `${Math.abs(lat).toFixed(1)}° ${lat >= 0 ? 'N' : 'S'}  ` +
    `${Math.abs(lon).toFixed(1)}° ${lon >= 0 ? 'E' : 'O'}`;
  // Date en chiffres : largeur fixe, la boîte ne saute pas.
  byId('f-clock').textContent =
    `${HHMM(now.getUTCHours())}:${HHMM(now.getUTCMinutes())} UTC · ` +
    `${HHMM(now.getUTCDate())}/${HHMM(now.getUTCMonth() + 1)}`;

  byId('h-idx').textContent = Math.round(hereIdx * 100) + ' %';

  const near = nearestLegend(lon, lat, view.look.portee);
  showSaid(near);
  const kids = byId('chips').children;
  for (let i = 0; i < kids.length; i++)
    kids[i].setAttribute('aria-pressed', String(LEGEND_POINTS[i] === near));

  drawPresence();
  showBeat();
}

// ============================================================== LE DÉMARRAGE

export function initPanel(invalidate, resize, shaderProfile) {
  repaint = invalidate;
  remeasure = resize || invalidate;
  profile = shaderProfile || (() => null);

  // Les plis d'usine d'abord : loadKnobs n'écrase que ce qu'il connaît.
  for (const [, bodyId, openByDefault] of FOLDS) folded[bodyId] = !openByDefault;

  loadKnobs();
  // Sur le web, le panneau est ouvert au départ, sauf sur téléphone.
  const q = new URLSearchParams(location.search);
  if (!q.has('pi')) byId('p-interface').checked = q.has('interface') || innerWidth > 700;
  loadReperes();
  buildChips();
  initR12();
  locate();

  // L'ADMIN par /admin, qui renvoie ici avec « ?admin ». Caché, pas protégé.
  const admin = new URLSearchParams(location.search).has('admin');
  byId('box-admin').hidden = !admin;
  byId('box-carte').hidden = q.has('pi');
  byId('src-legendes').textContent = `${LEGEND_POINTS.length} lieux, ${LEGEND_POINTS.filter(l => l.src).length} avec leur source`;
  byId('src-photos').textContent = `${PHOTOS.length}, sous licence libre`;
  // ALGORITHME, LÉGENDES et RÉGLAGES : admin seulement. La plaque passe toujours par `plaque`.
  // Sur la page publique, la fausse plaque remplace RÉGLAGES (src/plaquette.js).
  byId('box-algo').hidden = !admin;
  byId('box-leg').hidden = !admin;
  byId('box-reg').hidden = !admin && !(q.has('pi') && q.has('interface'));

  for (const [id, key] of SHARES) {
    const input = byId(id);
    input.addEventListener('input', () => setBelief(key, +input.value));
  }
  showBelief();

  // L'ORDRE COMPTE. `view.rig` et `view.clock` sont posés plus bas avant
  // les curseurs : rig par affectation directe (showRig retaillerait une
  // seconde fois), clock parce que le curseur du temps en dépend.
  for (const id of ['rig-laptop', 'rig-mini'])
    byId(id).addEventListener('change', showRig);

  // LES COUPURES — voir `view.cut`. Cochée, le poste n'est plus dessiné.
  for (const key of Object.keys(view.cut)) {
    const input = byId('cut-' + key);
    input.checked = view.cut[key];
    input.addEventListener('change', () => { view.cut[key] = input.checked; repaint(); saveKnobs(); });
  }

  // LA RÉSOLUTION DU SHADER — voir `view.gls`. Retaille les calques.
  for (const pc of [80, 85, 90, 95, 100]) {
    const input = byId('gls-' + pc);
    input.checked = Math.round(view.gls * 100) === pc;
    input.addEventListener('change', () => { view.gls = pc / 100; remeasure(); saveKnobs(); });
  }
  // En mouvement : « idem » (1) ou une fraction plus basse — voir main.js.
  for (const pc of [30, 45, 60, 100]) {
    const input = byId('glm-' + pc);
    input.checked = Math.round(view.glsMove * 100) === pc;
    input.addEventListener('change', () => { view.glsMove = pc / 100; repaint(); saveKnobs(); });
  }

  for (const k of COASTS) {
    const input = byId('cote-' + k);
    input.checked = view.coasts === k;
    input.addEventListener('change', () => { view.coasts = k; repaint(); saveKnobs(); });
  }
  for (const n of PAL) {
    const input = byId('pal-' + n);
    input.checked = view.pal === n;
    input.addEventListener('change', () => { view.pal = n; repaint(); saveKnobs(); });
  }

  // LE SHADER EN DÉTAIL. Le texte d'attente d'abord, la mesure à l'image
  // suivante : sinon la page se fige sans rien dire.
  byId('gpu-prof').addEventListener('click', () => {
    const list = byId('gpu-parts');
    list.innerHTML = '<div class="gauge deep"><span>mesure en cours</span><em>…</em></div>';
    setTimeout(() => requestAnimationFrame(() => {
      const r = profile();
      if (!r) return;
      const ms = v => v.toFixed(v < 10 ? 2 : 1) + ' ms';
      const rows = [['une image', r.tout], ['socle', r.socle], ['relief', r.relief]];
      list.innerHTML = rows.map(([n, v]) =>
        `<div class="gauge deep"><span>${n}</span><em>${ms(v)}</em></div>`).join('');
      repaint();
    }), 30);
  });

  // LE PLEIN ÉCRAN, pour le Pi sans clavier. Le bouton du coin se cache
  // en plein écran, ou si le navigateur ne sait pas le faire.
  const toggleFull = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.();
  };
  byId('plein-ecran').addEventListener('click', toggleFull);
  const plein = byId('plein');
  plein.addEventListener('click', toggleFull);
  const showFull = () => {
    plein.hidden = !document.fullscreenEnabled || !!document.fullscreenElement;
  };
  document.addEventListener('fullscreenchange', showFull);
  showFull();
  view.rig = byId('rig-mini').checked ? 'mini' : 'laptop';

  for (const id of ['clk-dev', 'clk-meteo'])
    byId(id).addEventListener('change', showClock);
  view.clock = 'dev';

  for (const [id, knob] of Object.entries(KNOBS)) {
    const input = byId(id);
    const sync = () => {
      const t = +input.value / 100;
      input.style.setProperty('--p', input.value + '%');
      byId('o-' + id.slice(2)).textContent = knob.fmt(t);
      knob.apply(t);
      saveKnobs();
    };
    // Rangée pour `plaque` et pour rejouer un rail dont le sens change.
    SYNCS[id] = sync;
    input.addEventListener('input', sync);
    sync();
  }

  // LA PLAQUE. Cases et boutons passent par `plaque`, comme le Pi ; les
  // curseurs par leur `sync`, que `plaque` appelle aussi.
  byId('s-couleur').addEventListener('change', e => plaque.couleur(e.target.checked));
  byId('s-porte').addEventListener('change', e => plaque.couloir(e.target.checked));
  byId('p-interface').addEventListener('change', e => plaque.interface(e.target.checked));
  byId('p-formule').addEventListener('change', e => plaque.formule(e.target.checked));
  byId('hel-aide').addEventListener('click', () => byId('help-open').click());   // la feuille dit ce qu'il montre
  byId('formule-ecran').addEventListener('click', () => plaque.formule(false));
  byId('p-poeme').addEventListener('change', e => plaque.poeme(e.target.checked));
  // LE SON, admin : volume (100 % = gain 2, de 0 à 200 %), écart, muet. Le tableau garde son volume (0,6).
  const volume = () => {
    reglage.volume = byId('s-son').value / 50;
    byId('o-son').textContent = byId('s-son').value + ' %';
  };
  byId('s-son').addEventListener('input', volume);
  byId('s-son-ecart').addEventListener('input', e => {
    reglage.ecart = e.target.value / 100;
    byId('o-son-ecart').textContent = e.target.value + ' %';
  });
  byId('s-muet').addEventListener('change', e => {
    reglage.muet = e.target.checked;
    byId('o-muet').textContent = reglage.muet ? 'ON' : 'OFF';
  });
  if (!q.has('pi')) volume();
  byId('p-arc').addEventListener('click', plaque.arcEnCiel);
  byId('p-repere').addEventListener('click', plaque.repere);
  byId('p-teleport').addEventListener('click', plaque.teleportation);
  byId('p-maison').addEventListener('click', plaque.maison);
  for (const k of Object.keys(TEMPS))
    byId('t-' + k).addEventListener('change', () => plaque.temps(k));
  byId('iface-on').addEventListener('click', () => plaque.interface(true));
  addEventListener('keydown', e => {
    if (e.key !== 'i' && e.key !== 'I') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'BUTTON')) return;
    plaque.interface(bare);
  });

  showCouleur();
  showPorte();
  showTemps();
  showInterface();
  showPoeme();

  // LES APPELS DE NOTE, par délégation : un écouteur par registre.
  for (const zone of ['corps-adm', 'corps-croy'])
    byId(zone).addEventListener('click', e => {
      const b = e.target.closest('.ask');
      if (b) openNote(b.dataset.note);
    });

  // LE REGISTRE DES DONNÉES a sa propre minuterie (la boucle d'images peut
  // dormir), une fois par seconde, seulement dans l'admin et s'il est
  // ouvert à tous les niveaux.
  const dataSeen = () => admin && !bare && !folded['corps-data']
                       && !folded['corps-dat'] && !folded['corps-adm'];
  showData();
  setInterval(() => { if (dataSeen()) showData(); }, 1000);

  const note = byId('note-sheet');
  byId('note-close').addEventListener('click', closeNote);
  note.addEventListener('click', e => { if (e.target === note) closeNote(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && noted) closeNote(); });

  // La feuille de provenance : clic hors du cadre ou Échap. Ici et non dans
  // chrome.js : c'est le panneau qui sait quel lieu de croyance est au réticule.
  const sheet = byId('src-sheet');
  byId('src-close').addEventListener('click', closeSrc);
  sheet.addEventListener('click', e => { if (e.target === sheet) closeSrc(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && shown) closeSrc(); });

  for (const [btnId, bodyId] of FOLDS) {
    showFold(btnId, bodyId);
    byId(btnId).addEventListener('click', () => {
      folded[bodyId] = !folded[bodyId];
      showFold(btnId, bodyId);
      saveKnobs();
      // Hauteur du panneau changée : la carte remesure sa place pour les noms.
      measureRail();
      repaint();
    });
  }

  // Contour de focus au clavier seulement : Chrome le dessine aussi au clic.
  addEventListener('keydown', e => { if (e.key === 'Tab') root.classList.add('kbd'); });
  addEventListener('pointerdown', () => root.classList.remove('kbd'));
}
