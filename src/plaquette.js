// =========================================================================
//  LA FAUSSE PLAQUE — la page sans « ?pi » (POUR-ORCA §11, DECISIONS §14)
//
//  Une plaquette d'inox posée sur la carte. Chaque commande appelle son
//  entrée de `plaque`, comme le Pi : aucune logique ici. L'état se lit dans
//  les curseurs et cases de RÉGLAGES (cachés hors de /admin), seuls à le tenir.
//  Ni ZOOM, ni joystick, ni ALLUMAGE. Les flèches restent au piéton (chrome.js).
// =========================================================================

import { plaque } from './panel.js';

const byId = id => document.getElementById(id);

// [label, genre, entrée de `plaque`, curseur ou case qui tient l'état]
const CMDS = [
  ['MÉTÉO', 'k', 'meteo', 'w-m'],
  ['LÉGENDES', 'k', 'legendes', 'w-l'],
  ['CHANCE', 'k', 'chance', 'w-c'],
  ['HORAIRE', 'k', 'temps', null],
  ['TERRE', 'k', 'contrasteTerre', 's-terres'],
  ['MER', 'k', 'contrasteMer', 's-mer'],
  ['IRISATION', 'k', 'irisation', 's-franges'],
  ['SENSIBILITÉ', 'k', 'sensibilite', 's-seuil'],
  ['ICÔNES', 'k', 'icones', 's-icon'],
  ['ARC-EN-CIEL', 'p', 'arcEnCiel'],
  ['TÉLÉPORTATION', 'p', 'teleportation'],
  ['REPÈRE', 'p', 'repere'],
  ['MAISON', 'p', 'maison'],
  ['COULOIR', 's', 'couloir', 's-porte'],
  ['COULEUR', 's', 'couleur', 's-couleur'],
  ['INTERFACE', 's', 'interface', 'p-interface'],
  ['FORMULE', 's', 'formule', 'p-formule'],
  ['POÈME', 's', 'poeme', 'p-poeme']
];

// HORAIRE : trois positions, à 0, 50 et 100 % de la course.
const POS = ['hier', 'maintenant', 'demain'];
const horaire = () => 50 * Math.max(0, POS.findIndex(k => byId('t-' + k).checked));
const posOf = p => POS[p < 100 / 3 ? 0 : p > 200 / 3 ? 2 : 1];

const KNOB = '<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="17"/><line class="rot" x1="18" y1="4" x2="18" y2="13"/></svg>';
const PUSH = '<svg viewBox="0 0 30 30"><circle class="ring" cx="15" cy="15" r="14"/><circle cx="15" cy="15" r="10"/></svg>';
const SW = '<svg viewBox="0 0 44 22"><rect class="ring" x=".75" y=".75" width="42.5" height="20.5" rx="10.25"/><circle class="lev" cx="11" cy="11" r="7"/></svg>';

/** `relayout` : le piéton se recentre quand la plaquette se replie. */
export function initPlaquette(relayout) {
  if (new URLSearchParams(location.search).has('pi')) return;

  const root = document.createElement('aside');
  root.id = 'plaquette';
  root.className = 'plaquette';
  root.setAttribute('aria-label', 'La plaque');
  root.innerHTML = '<button type="button" class="grip" aria-expanded="true" aria-label="Replier la plaque"><span></span></button><div class="cells"></div>';
  const cells = root.querySelector('.cells');
  const shows = [];   // une fonction par commande, qui la redessine d'après l'état

  for (const [lab, kind, k, id] of CMDS) {
    const box = document.createElement('div');
    box.className = 'cell';
    const nom = lab.charAt(0) + lab.slice(1).toLowerCase();
    box.innerHTML = `<span class="lab">${kind === 'p' ? lab : `<i>–</i>${lab}<i>+</i>`}</span>` +
      `<button type="button" class="ctl ${kind}" aria-label="${nom}">${kind === 'k' ? KNOB : kind === 'p' ? PUSH : SW}</button>`;
    const ctl = box.lastChild;
    cells.append(box);

    if (kind === 'p') {
      ctl.addEventListener('click', () => plaque[k]());
      continue;
    }
    if (kind === 's') {
      const input = byId(id);
      shows.push(() => {
        ctl.classList.toggle('on', input.checked);
        ctl.setAttribute('aria-pressed', String(input.checked));
      });
      ctl.addEventListener('click', () => { plaque[k](!input.checked); render(); });
      continue;
    }

    // Rotatif : 300° de course, de 7 h à 5 h. Pas de chiffre affiché.
    const get = id ? () => +byId(id).value : horaire;
    let shown = null;                       // la valeur dessinée pendant un glissé d'HORAIRE
    const rot = ctl.querySelector('.rot');
    shows.push(() => {
      rot.style.transform = `rotate(${-150 + 3 * (shown ?? get())}deg)`;
      ctl.setAttribute('aria-valuenow', String(Math.round(shown ?? get())));
    });
    ctl.setAttribute('role', 'slider');
    ctl.setAttribute('aria-valuemin', '0');
    ctl.setAttribute('aria-valuemax', '100');
    const set = p => {
      p = Math.max(0, Math.min(100, p));
      if (id) plaque[k](p);
      else { shown = p; if (posOf(p) !== posOf(horaire())) plaque.temps(posOf(p)); }
      render();
    };
    let drag = null;
    ctl.addEventListener('pointerdown', e => {
      ctl.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, p: get() };
      e.preventDefault();
    });
    ctl.addEventListener('pointermove', e => {
      if (drag) set(drag.p + ((e.clientX - drag.x) - (e.clientY - drag.y)) / 2.2);   // haut ou droite = +
    });
    const end = () => { drag = null; shown = null; render(); };   // HORAIRE se cale au lâcher
    ctl.addEventListener('pointerup', end);
    ctl.addEventListener('pointercancel', end);
    ctl.addEventListener('wheel', e => {
      e.preventDefault();
      const step = id ? 4 : 50;
      set(get() - Math.sign(e.deltaY) * step);
      shown = null; render();
    }, { passive: false });
  }

  const render = () => { for (const f of shows) f(); };

  const grip = root.firstChild;
  grip.addEventListener('click', () => {
    const open = root.classList.toggle('folded') === false;
    grip.setAttribute('aria-expanded', String(open));
    grip.setAttribute('aria-label', open ? 'Replier la plaque' : 'Déplier la plaque');
    relayout();
  });

  document.body.append(root);
  document.documentElement.classList.add('plaquette');
  // L'état peut changer ailleurs (RÉGLAGES de l'admin, touche « i », clic sur
  // la formule) : on redessine après tout geste. Dix-huit dessins, rien.
  for (const ev of ['click', 'input', 'change', 'keydown'])
    document.addEventListener(ev, () => requestAnimationFrame(render));
  render();
}
