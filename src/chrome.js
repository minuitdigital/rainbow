// =========================================================================
//  LA MAIN
//
//  Le geste seul : glissé, molette, touches, feuille d'explication, veille.
//  Rien ne s'affiche ici (voir panel.js). Rotation libre de la sphère :
//  le point saisi reste sous le doigt, le nord reste en haut.
// =========================================================================

import { view, scale, centre, geoAt, anchorTo, nudge, recentre, setZoomTarget } from './view.js';

const el = id => document.getElementById(id);

/** `invalidate`, fourni par main.js, dit « quelque chose a bougé ». */
export function bind(canvas, invalidate) {
  let idleTimer = 0;

  /** Au repos, le mobilier s'estompe et il ne reste que la carte. */
  const wake = () => {
    document.body.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => document.body.classList.add('idle'), 4200);
  };
  // Le panneau réveille aussi : il vit hors du canvas.
  for (const ev of ['pointerdown', 'pointermove', 'wheel', 'keydown'])
    window.addEventListener(ev, wake, { passive: true });

  let drag = null;
  let pinch = null;
  const pointers = new Map();

  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = {
        d: Math.hypot(a.x - b.x, a.y - b.y),
        z: view.zoom,
        geo: geoAt((a.x + b.x) / 2, (a.y + b.y) / 2)
      };
      drag = null;
    } else {
      // `trop` : ce que la butée d'un pôle a retenu, rendu au retour du doigt.
      drag = { x: e.clientX, y: e.clientY, t: performance.now(), trop: 0, lat: (geoAt(e.clientX, e.clientY) ?? centre())[1] };
      view.dragging = true;
      view.anchor = null;
      view.spin.x = view.spin.y = 0;
      canvas.classList.add('dragging');
    }
  });

  canvas.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      setZoomTarget(pinch.z * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.d));
      view.zoom = view.zoomTarget;
      if (pinch.geo) anchorTo(pinch.geo[0], pinch.geo[1], mx, my);
      invalidate();
      return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    const avant = view.cy;
    nudge(dx, dy + drag.trop, drag.lat);
    drag.trop += dy - (view.cy - avant) * scale();

    // La vitesse du dernier fragment de geste, pour l'élan.
    const now = performance.now(), dt = Math.max(8, now - drag.t) / 1000;
    view.spin.x = view.spin.x * 0.55 + dx / dt * 0.45;
    view.spin.y = view.spin.y * 0.55 + dy / dt * 0.45;
    drag.x = e.clientX; drag.y = e.clientY; drag.t = now;
    invalidate();
  });

  const release = e => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) {
      if (!drag || performance.now() - drag.t > 90) view.spin.x = view.spin.y = 0;   // le doigt s'était arrêté
      drag = null;
      view.dragging = false;
      canvas.classList.remove('dragging');
      invalidate();
    }
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  /** Le zoom vise le curseur : c'est le point pointé qui reste immobile. */
  const aimAt = (px, py) => {
    const g = geoAt(px, py);
    if (g) view.anchor = { lon: g[0], lat: g[1], px, py };
  };

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    aimAt(e.clientX, e.clientY);
    setZoomTarget(view.zoomTarget * Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.03 : 0.0022)));
    invalidate();
  }, { passive: false });

  canvas.addEventListener('dblclick', e => {
    e.preventDefault();
    aimAt(e.clientX, e.clientY);
    setZoomTarget(view.zoomTarget * (e.shiftKey ? 0.5 : 2));
    invalidate();
  });

  // ---- l'explication
  const sheet = el('help');
  const openHelp = () => { sheet.hidden = false; el('help-close').focus(); };
  const closeHelp = () => { sheet.hidden = true; el('help-open').focus(); };
  el('help-open').addEventListener('click', openHelp);
  el('help-close').addEventListener('click', closeHelp);
  sheet.addEventListener('click', e => { if (e.target === sheet) closeHelp(); });

  // N'IMPORTE QUELLE feuille ouverte (le panneau a la sienne) coupe le
  // clavier ; chacune se referme elle-même sur Échap.
  const anySheet = () => document.querySelector('.sheet:not([hidden])');

  // LES FLÈCHES. Un appui : un pas de 90 px ; maintenu, au-delà d'un quart
  // de seconde, le piéton avance en continu, à la vitesse du joystick.
  const ARROWS = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  const held = new Set();
  let walking = 0, walkAt = 0, walkLast = 0;
  const walk = now => {
    walking = 0;
    if (!held.size) return;
    if (now > walkAt) {
      const dt = Math.min(0.05, (now - Math.max(walkLast, walkAt)) / 1000);
      let x = 0, y = 0;
      for (const k of held) { x += ARROWS[k][0]; y += ARROWS[k][1]; }
      nudge(x * 700 * dt, y * 700 * dt);
      invalidate();
    }
    walkLast = now;
    walking = requestAnimationFrame(walk);
  };
  window.addEventListener('keyup', e => held.delete(e.key));
  window.addEventListener('blur', () => held.clear());

  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !sheet.hidden) { closeHelp(); return; }
    if (anySheet()) return;

    // Une touche tapée dans un curseur du panneau appartient au curseur.
    // La fausse plaque, elle, ne prend jamais les flèches : elles sont au piéton.
    const t = e.target;
    const arrow = e.key in ARROWS;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'BUTTON')
          && !(arrow && t.closest('#plaquette'))) return;

    if (arrow) {
      e.preventDefault();
      if (e.repeat) return;   // l'appui maintenu avance par `walk`, sans à-coups
      held.add(e.key);
      const [x, y] = ARROWS[e.key];
      nudge(x * 90, y * 90);
      walkAt = performance.now() + 250;
      if (!walking) walking = requestAnimationFrame(walk);
      invalidate();
      return;
    }

    let hit = true;
    switch (e.key) {
      case '+': case '=': view.anchor = null; setZoomTarget(view.zoomTarget * 1.3); break;
      case '-': case '_': view.anchor = null; setZoomTarget(view.zoomTarget / 1.3); break;
      case '0': recentre(); break;
      case '?': openHelp(); break;
      case 'f': case 'F':
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen?.();
        break;
      default: hit = false;
    }
    if (!hit) return;
    e.preventDefault();
    invalidate();
  });

  wake();
}
