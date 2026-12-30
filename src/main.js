// =========================================================================
//  L'ASSEMBLAGE
//
//  Le seul module qui connaisse tous les autres et touche au document :
//  il branche, il mesure, il tient la boucle d'images.
// =========================================================================

import { view, measure, centre, coast, anchorTo, simDate,
         advanceClock, stride, zdepart,
         beatFrame, rig, heureNow, wxOn, noteLoad } from './view.js';
import { initWeather, hasWeather, keepFresh, relire } from './weather.js';
import { solar } from './sky.js';
import { compose, sunOf, teinte } from './carres.js';
import { initFormes, peindre } from './formes.js';
import { scan } from './zones.js';
import { initMap, paint, profileShader } from './map.js';
import { initInk, rescale, trace, recordTrait, iconsLive, iconsPopping, halosLive, signesLive, etiqLive, measureRail } from './ink.js';
import { initPanel, refreshPanel, weatherArrived, plaque, posZoom, ledLevel, pietine } from './panel.js';
import { initPi } from './pi.js';
import { initSon } from './son.js';
import { initBoite, pasBoite, ouvert } from './boite.js';
import { bind } from './chrome.js';
import { initPlaquette } from './plaquette.js';

const glCv = document.getElementById('gl');
const inkCv = document.getElementById('ink');

// --------------------------------------------------------------- la mesure

function resize() {
  // Le piéton au milieu de la carte libre : entre COMMANDES ouverte, collée à un
  // bord, et le panneau. Il y glisse ; le zoom ne change pas. Sur téléphone, le panneau ne compte pas.
  const W = glCv.clientWidth, cadre = s => document.querySelector(s)?.getBoundingClientRect();
  let g = 0, d = W;
  {
    const rail = W <= 700 || document.body.classList.contains('bare') ? null : cadre('.rail');
    if (rail?.width) d = rail.left;
    const cmds = cadre('#plaquette:not(.folded)');
    if (cmds && cmds.left < 40) g = cmds.right;
    else if (cmds && cmds.right > W - 40) d = Math.min(d, cmds.left);
    if (d - g < (W > 700 ? 200 : 150)) { g = 0; d = W; }         // plus de place libre : le milieu de l'écran
  }
  view.bord = [g, d];
  view.oxBut = Math.round((g + d - W) / 2);
  if (!view.W) view.ox = view.oxBut;
  measure(W, glCv.clientHeight);
  glSize(view.gls);
  inkCv.width = Math.round(view.W * view.dpr);
  inkCv.height = Math.round(view.H * view.dpr);
  rescale();
  invalidate();
}

/** Taille le calque du shader à la fraction k ; ne fait rien si elle y est. */
function glSize(k) {
  const w = Math.round(view.W * view.dpr * k), h = Math.round(view.H * view.dpr * k);
  if (glCv.width !== w || glCv.height !== h) { glCv.width = w; glCv.height = h; }
}

// En mouvement, le shader peut descendre à `glsMove` ; à l'arrêt, une image
// à `gls`. L'œil ne lit pas le détail d'une carte qui bouge.
const SETTLE_MS = 140;
const REPOS_MS = 300;             // et les étiquettes attendent un peu plus
let lastVue = '', movedAt = -1e9, wasMoving = false;

function trackMotion(now) {
  const vue = [view.lon, view.cy, view.zoom].join();
  if (vue !== lastVue) movedAt = now;
  lastVue = vue;
  return now - movedAt < SETTLE_MS;
}

// -------------------------------------------------------- la boucle d'images
// On ne redessine que si quelque chose a changé. Une carte figée ne
// consomme rien : c'est ce qui la rend supportable sur un mur.

const PANEL_MOVE_MS = 125;
let dirty = true, rafId = 0, last = performance.now(), lastScan = -1e9, lastPanel = -1e9, lastInk = -1e9;
let fading = false, signeId = 0;
const ICON_MS = 48, SIGNE_MS = 100;

function invalidate() {
  dirty = true;
  if (!rafId) rafId = requestAnimationFrame(frame);
}

/** Une image de plus tard, la carte au repos : les étiquettes. */
let laterId = 0;
function later(ms) {
  clearTimeout(laterId);
  laterId = setTimeout(invalidate, ms);
}

/** Approche exponentielle : rend true tant qu'il reste du chemin. */
function ease(key, target, rate, dt, epsilon) {
  if (Math.abs(target - view[key]) > epsilon) {
    view[key] += (target - view[key]) * (1 - Math.exp(-dt * rate));
    return true;
  }
  if (view[key] !== target) { view[key] = target; return true; }
  return false;
}

function frame(now) {
  rafId = 0;
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  let animating = false;

  // L'horloge simulée s'accumule ici, et nulle part ailleurs.
  advanceClock(dt);

  // Le zoom glisse vers sa cible en gardant le point visé sous le curseur.
  const zooming = ease('zoom', view.zoomTarget, 16, dt, 1e-4);
  if (zooming) {
    if (view.anchor) anchorTo(view.anchor.lon, view.anchor.lat, view.anchor.px, view.anchor.py);
    if (view.zoom === view.zoomTarget) view.anchor = null;
    animating = true;
  }

  if (coast(dt)) animating = true;
  if (ease('ox', view.oxBut, 9, dt, 0.4)) animating = true;

  // La foulée se mesure APRÈS tous les déplacements : elle les lit, elle
  // ne les décide pas.
  const walking = stride(dt);
  if (view.drawing) recordTrait(...centre());          // ARC-EN-CIEL : le trait suit le piéton
  if (view.reperes.length) pietine();                  // REPÈRE : marcher dessus efface

  // En dev, le temps accéléré exige chaque image. En météo, une seconde vaut
  // une seconde : le battement de dix secondes (plus bas) suffit.
  if (view.clock === 'dev' && view.speed > 0) animating = true;

  // La boucle continue SETTLE_MS après le mouvement, et l'image nette est
  // demandée explicitement à l'image où il cesse.
  const moving = trackMotion(now);
  if (moving && view.glsMove < view.gls) animating = true;
  if (wasMoving && !moving) dirty = true;
  wasMoving = moving;

  // Le piéton seul (il finit son pas après un glissé) ne redessine que
  // l'encre : refaire le shader pour ses jambes saccadait sur le Pi.
  // Une étiquette qui glisse, les signes et les icônes de REPÈRE ne
  // redessinent, eux aussi, que l'encre.
  const vif = walking || etiqLive() || iconsPopping(), pose = iconsLive() || halosLive();
  const legsOnly = !dirty && !animating;
  if (vif || pose) animating = true;
  if (pasBoite(dt)) animating = true;                  // la boîte des légendes et des photos

  // Icônes et anneaux seuls : vingt images par seconde ; les signes qui respirent :
  // dix. À 60, l'encre entière coûtait 2,5 cœurs du Pi.
  if (legsOnly) {
    if (vif || now - lastInk >= (pose ? ICON_MS : SIGNE_MS - 20)) { trace(centre(), ouvert()); lastInk = now; }
  }
  else if (dirty || animating) {
    dirty = false;
    glSize(moving ? Math.min(view.gls, view.glsMove) : view.gls);
    const when = simDate();
    const sun = solar(when);

    compose();

    // Les zones sont ré-examinées quelques fois par seconde (`rig().scanMs`) ;
    // le tracé suit chaque image, les points étant rangés en géographique.
    // Jamais en mouvement : les étiquettes suivent la carte, et ne changent qu'à l'arrêt.
    const pose = now - movedAt - REPOS_MS;               // depuis quand la carte est posée
    if (pose >= 0 && now - lastScan > rig().scanMs) {
      lastScan = now;
      measureRail();
      fading = scan(sun);
    }
    if (pose < 0) later(20 - pose);
    else if (fading) later(rig().scanMs);

    // Chronomètres JavaScript seulement : le shader travaille encore quand
    // `paint` rend la main (le temps GPU est relevé dans map.js).
    const c = centre();
    const t0 = performance.now();
    paint(glCv, sunOf(heureNow()));
    peindre(teinte);
    const t1 = performance.now();
    trace(c, ouvert());
    const t2 = performance.now();
    // En glissé, le panneau (320 points d'historique) suit huit fois par
    // seconde, pas à chaque image ; l'image d'arrêt le remet à jour.
    if (!moving || now - lastPanel > PANEL_MOVE_MS) { refreshPanel(sun, c, when); lastPanel = now; }
    const t3 = performance.now();

    beatFrame(now, t3 - t0, t1 - t0, t2 - t1, t3 - t2);

    // Dans la boucle et non sur une minuterie : une page qui sort de veille
    // n'accumule pas de réveils. Agit une fois par heure.
    keepFresh();
  }

  if (animating) rafId = requestAnimationFrame(frame);
  // Les signes seuls : la boucle dort entre deux images, au lieu de tourner à vide.
  else if (signesLive()) {
    clearTimeout(signeId);
    signeId = setTimeout(() => { if (!rafId) rafId = requestAnimationFrame(frame); }, SIGNE_MS);
  }
}

/** Le battement lent du mode météo. Entre deux, la boucle est à l'arrêt. */
setInterval(() => { if (wxOn()) invalidate(); }, 10000);

// ------------------------------------------------------------ le démarrage
// En dernier : les déclarations ci-dessus sont en zone morte temporelle
// tant que le module n'a pas fini de s'évaluer.

// La veille d'index.html attend ce drapeau : « les modules sont arrivés ».
window.__rainbow = true;

const fallback = document.getElementById('fallback');

// 1.2.1 : le voile (noir et demi-arc, l'image de Plymouth) se lève quand la
// carte est peinte. Au pire au bout de 15 s.
const voile = document.getElementById('demarrage');
function lever() {
  if (voile.hidden || voile.classList.contains('leve')) return;
  voile.classList.add('leve');
  setTimeout(() => { voile.hidden = true; }, 2100);
}
setTimeout(lever, 15000);

if (!initMap(glCv, invalidate, noteLoad)) {
  fallback.innerHTML = 'Cette carte est calculée par le processeur graphique.'
                     + '<br>WebGL 2 n\'est pas disponible dans ce navigateur.';
  fallback.hidden = false;
  lever();
} else {
  initFormes(document.getElementById('tache'));
  initInk(inkCv);
  // Le panneau avant la main : les réglages mémorisés doivent être posés
  // avant la première image. `resize` sert au changement de machine (dpr).
  initPanel(invalidate, resize, () => profileShader(glCv, sunOf(heureNow())));
  bind(inkCv, invalidate);
  initPlaquette();   // la fausse plaque, sans « ?pi » seulement
  // « ?interface » : les réglages de la plaque s'ouvrent d'emblée.
  const pli = document.getElementById('pli-reg');
  if (location.search.includes('interface') && pli.getAttribute('aria-expanded') === 'false') pli.click();

  // La plaque, appelable par le Pi : window.plaque.maison(), .meteo(40)…
  window.plaque = plaque;
  initPi(invalidate);
  initSon(ledLevel);
  initBoite(invalidate);
  window.addEventListener('online', relire);      // le réseau revient : on redemande
  window.addEventListener('resize', resize);
  resize();
  plaque.zoom(posZoom(zdepart()));     // toute la Terre d'abord
  view.zoom = view.zoomTarget;

  // Rien n'attend la météo (piège n°2) : quand elle arrive, le panneau passe
  // en météo, on redessine.
  initWeather(() => {
    if (hasWeather()) weatherArrived();
    invalidate();
    requestAnimationFrame(() => requestAnimationFrame(lever));   // après l'image peinte
  });
}
