// =========================================================================
//  COMMANDES — la page sans « ?pi » (POUR-ORCA §18, DECISIONS §20)
//
//  Les commandes du tableau, posées sur la carte. Chacune appelle son
//  entrée de `plaque`, comme le Pi : aucune logique ici. L'état se lit dans
//  les curseurs et cases de RÉGLAGES (cachés hors de /admin), seuls à le tenir.
//  Ni ZOOM, ni joystick, ni ALLUMAGE. Les flèches restent au piéton (chrome.js).
//  Sur téléphone (≤ 700 px), deux moitiés, une à la fois.
//  La boîte se déplace, s'aimante à un bord et se replie en bouton vertical ;
//  rien n'est mémorisé. Dessin : la planche plaque-web-A.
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
  ['SENSIBILITÉ', 'k', 'sensibilite', 's-sens'],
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

// Téléphone : les deux moitiés, chacune dans son ordre, deux par ligne.
const MOITIES = [
  ['meteo', 'arcEnCiel', 'legendes', 'teleportation', 'chance', 'repere', 'temps', 'maison'],
  ['contrasteTerre', 'couloir', 'contrasteMer', 'couleur', 'irisation', 'interface', 'sensibilite', 'formule', 'icones', 'poeme']
];

// HORAIRE : trois positions, à 0, 50 et 100 % de la course.
const POS = ['hier', 'maintenant', 'demain'];
const horaire = () => 50 * Math.max(0, POS.findIndex(k => byId('t-' + k).checked));
const posOf = p => POS[p < 100 / 3 ? 0 : p > 200 / 3 ? 2 : 1];

const KNOB = '<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="16.5" fill="#bcff00" stroke="#14161a" stroke-width="1.3"/><line class="rot" x1="18" y1="3" x2="18" y2="14" stroke="#14161a" stroke-width="2.6"/></svg>';
const PUSH = '<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="16.5" fill="#bbb"/><circle cx="18" cy="18" r="11" fill="none" stroke="#a3a3a3"/></svg>';
const SW = '<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="14" fill="#fff" stroke="#14161a" stroke-width="1.5"/><circle cx="18" cy="18" r="6.5" fill="none" stroke="#14161a" stroke-width="2.6"/><line class="lev" x1="18" y1="18" x2="7" y2="18" stroke="#14161a" stroke-width="6" stroke-linecap="round"/></svg>';

export function initPlaquette() {
  if (new URLSearchParams(location.search).has('pi')) return;

  const root = document.createElement('aside');
  root.id = 'plaquette';
  root.className = 'cmds';
  root.setAttribute('aria-label', 'Commandes');
  root.dataset.half = '1';
  root.innerHTML = '<div class="tete"><span class="t">COMMANDES</span><span class="points"></span><span class="r">' +
    '<button type="button" class="half" aria-label="L’autre moitié des commandes">1/2 ›</button>' +
    '<button type="button" class="pli" aria-label="Replier les commandes">–</button></span></div>' +
    '<div class="cases"></div>' +
    '<button type="button" class="onglet" aria-label="Ouvrir les commandes"><span class="t">COMMANDES</span><span>+</span></button>' +
    '<div class="touche" aria-live="polite"></div>';
  const cells = root.querySelector('.cases');

  // La valeur touchée, contre la boîte, le temps qu'on la touche — comme celle
  // du tableau (pi.js), sans chiffre sur le bouton.
  const tag = root.lastChild;
  let tagTimer = 0;
  const show = text => {
    tag.textContent = text;
    tag.classList.add('on');
    clearTimeout(tagTimer);
    tagTimer = setTimeout(() => tag.classList.remove('on'), 1500);
  };
  const shows = [];   // une fonction par commande, qui la redessine d'après l'état

  for (const [lab, kind, k, id] of CMDS) {
    const box = document.createElement('div');
    box.className = 'case';
    const m = MOITIES[0].includes(k) ? 0 : 1;
    box.dataset.half = m + 1;
    box.style.setProperty('--o', MOITIES[m].indexOf(k));
    const nom = lab.charAt(0) + lab.slice(1).toLowerCase();
    const sg = t => `<span class="sg" aria-hidden="true">${kind === 'p' ? '' : t}</span>`;
    if (k === 'arcEnCiel' || k === 'couloir') box.classList.add('debut');
    box.innerHTML = `<span class="lab">${lab}</span>${sg('–')}` +
      `<button type="button" class="ctl ${kind}" aria-label="${nom}">${kind === 'k' ? KNOB : kind === 'p' ? PUSH : SW}</button>${sg('+')}`;
    const ctl = box.querySelector('.ctl');
    cells.append(box);

    if (kind === 'p') {
      ctl.addEventListener('click', () => { plaque[k](); show(lab); });
      continue;
    }
    if (kind === 's') {
      const input = byId(id);
      shows.push(() => {
        ctl.classList.toggle('on', input.checked);
        ctl.setAttribute('aria-pressed', String(input.checked));
      });
      ctl.addEventListener('click', () => {
        plaque[k](!input.checked);
        render();
        show(lab + (input.checked ? ' ON' : ' OFF'));
      });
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
      show(lab + ' ' + (id ? Math.round(get()) + ' %' : posOf(shown ?? horaire())));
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

  const half = root.querySelector('.half');
  half.addEventListener('click', () => {
    const deux = root.dataset.half === '1';
    root.dataset.half = deux ? '2' : '1';
    half.textContent = deux ? '‹ 2/2' : '1/2 ›';
    pose();                                  // la seconde moitié a une ligne de plus
    annonce();
  });

  document.body.append(root);
  document.documentElement.classList.add('commandes');
  const { pose, annonce } = place(root);
  // L'état peut changer ailleurs (RÉGLAGES de l'admin, touche « i », clic sur
  // la formule) : on redessine après tout geste. Dix-huit dessins, rien.
  for (const ev of ['click', 'input', 'change', 'keydown'])
    document.addEventListener(ev, () => requestAnimationFrame(render));
  render();
}

// ============================================================ LA PLACE
// Ouverte en { x, y } ; repliée contre un bord, à la hauteur `oy`. null : la
// place d'origine, que le CSS tient.

const BORD = 24;                 // px : lâchée plus près, elle se colle
const APPUI = 400;               // ms : l'appui long, au doigt
const MARGE = 8;                 // px : l'écart au bord, sur téléphone

function place(root) {
  const tel = () => innerWidth <= 700;
  const onglet = root.querySelector('.onglet'), tete = root.querySelector('.tete');
  let xy = null, oy = null, cote = 'g';
  const tenir = (v, taille, fin) => Math.max(0, Math.min(Math.max(0, fin - taille), v));

  // Le bord qui s'allume pendant l'approche.
  const vert = document.createElement('div');
  vert.className = 'bord-vert'; vert.hidden = true;
  document.body.append(vert);

  function pose() {
    const plie = root.classList.contains('folded'), st = root.style;
    // Une colonne si l'écran a la hauteur ; sinon deux.
    const c = Math.floor((innerHeight - 86) / CMDS.length);
    root.classList.toggle('col', !tel() && c >= 23);
    st.setProperty('--case', Math.min(28, c) + 'px');
    root.classList.toggle('d', plie && cote === 'd');
    st.left = st.right = st.top = st.bottom = '';
    if (plie) {
      st.left = cote === 'g' ? '0' : 'auto'; st.right = cote === 'd' ? '0' : 'auto'; st.bottom = 'auto';
      st.top = tenir(oy ?? (tel() ? (innerHeight - 132) / 2 : (xy ? xy.y : 16) + 204), 132, innerHeight) + 'px';
    } else if (xy) {
      st.right = st.bottom = 'auto';
      st.left = (xy.colle === 'd' ? innerWidth - root.offsetWidth : tenir(xy.x, root.offsetWidth, innerWidth)) + 'px';
      st.top = tenir(xy.y, root.offsetHeight, innerHeight) + 'px';
    }
    // L'écran de la formule se range à côté d'elle, ou au-dessus sur téléphone.
    const r = root.getBoundingClientRect(), h = document.documentElement.style, mil = r.left + r.width / 2 < innerWidth / 2;
    h.setProperty('--cmd-g', !tel() && mil ? r.right + 'px' : '0px');
    h.setProperty('--cmd-d', !tel() && !mil ? innerWidth - r.left + 'px' : '0px');
    h.setProperty('--cmd-b', tel() && !plie ? innerHeight - r.top + 'px' : '0px');
    root.classList.toggle('bas', innerHeight - r.bottom < 40);
    root.classList.toggle('adroite', !mil);
  }
  /** La carte range ses étiquettes et sa boîte autour. */
  const annonce = () => dispatchEvent(new Event('resize'));

  function plier(oui) {
    if (oui) {
      const r = root.getBoundingClientRect();
      if (!tel()) cote = r.left + r.width / 2 < innerWidth / 2 ? 'g' : 'd';
    } else if (tel()) xy = null;             // sur téléphone, elle s'ouvre toujours en bas
    root.classList.toggle('folded', oui);
    pose(); annonce();
  }
  root.querySelector('.pli').addEventListener('click', () => { plier(true); onglet.focus({ preventScroll: true }); });

  // --- la prendre : le bandeau à la souris ; un appui long au doigt, sur le
  // bandeau ou un espace vide. Jamais depuis un bouton.
  let prise = null, attente = 0;
  const lache = () => {
    clearTimeout(attente);
    if (prise?.leve) {
      root.classList.remove('prise'); vert.hidden = true;
      if (prise.colle) { cote = prise.colle; xy.colle = prise.colle; if (prise.colle === 'g') xy.x = 0; }
      oy = null;
      pose(); annonce();
    }
    prise = null;
  };
  const leve = () => { prise.leve = true; root.classList.add('prise'); };
  root.addEventListener('pointerdown', e => {
    if (prise || e.button || e.target.closest('button')) return;
    const souris = e.pointerType === 'mouse';
    if (souris && !tete.contains(e.target)) return;
    const r = root.getBoundingClientRect();
    prise = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: r.left - e.clientX, dy: r.top - e.clientY, leve: false, colle: null };
    root.setPointerCapture(e.pointerId);
    if (souris) leve(); else attente = setTimeout(leve, APPUI);
  });
  root.addEventListener('pointermove', e => {
    if (!prise || e.pointerId !== prise.id) return;
    if (!prise.leve) { if (Math.hypot(e.clientX - prise.x, e.clientY - prise.y) > 10) lache(); return; }
    // Aucun mouvement : un simple clic sur le bandeau ne la déplace pas.
    if (!prise.va && Math.hypot(e.clientX - prise.x, e.clientY - prise.y) < 3) return;
    prise.va = true;
    const x = e.clientX + prise.dx, w = root.offsetWidth, seuil = tel() ? -MARGE : BORD;   // au téléphone elle touche presque les deux bords : il faut la pousser
    prise.colle = x < seuil ? 'g' : x + w > innerWidth - seuil ? 'd' : null;
    xy = { x, y: e.clientY + prise.dy };
    vert.hidden = !prise.colle; vert.classList.toggle('d', prise.colle === 'd');
    pose();
  });
  for (const ev of ['pointerup', 'pointercancel']) root.addEventListener(ev, e => { if (prise?.id === e.pointerId) lache(); });
  // iPhone : ni menu, ni loupe, ni sélection pendant l'appui long.
  root.addEventListener('contextmenu', e => e.preventDefault());
  root.addEventListener('touchstart', e => { if (!e.target.closest('button')) e.preventDefault(); }, { passive: false });

  // --- le bouton vertical : un appui ouvre, un glissé le déplace le long du bord
  let tire = null;
  onglet.addEventListener('pointerdown', e => {
    onglet.setPointerCapture(e.pointerId);
    tire = { y: e.clientY, dy: root.getBoundingClientRect().top - e.clientY, va: false };
  });
  onglet.addEventListener('pointermove', e => {
    if (!tire || (!tire.va && Math.abs(e.clientY - tire.y) < 5)) return;
    tire.va = true; oy = e.clientY + tire.dy; pose();
  });
  onglet.addEventListener('pointercancel', () => { tire = null; });
  onglet.addEventListener('click', () => {   // après pointerup, et au clavier
    const glisse = tire?.va;
    tire = null;
    if (glisse) { oy = root.getBoundingClientRect().top; annonce(); } else plier(false);
  });

  if (tel()) root.classList.add('folded');   // à chaque visite : ouverte sur ordinateur, repliée sur téléphone
  pose();
  addEventListener('resize', pose);
  return { pose, annonce };
}
