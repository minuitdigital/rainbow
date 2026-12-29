// =========================================================================
//  LA CARTE PEINTE
//
//  Contexte WebGL, textures, tracé : toute la plomberie, pour que shader.js
//  reste lisible. Un seul triangle couvre l'écran ; la carte est un calcul
//  par pixel.
// =========================================================================

import { view, scale, detail, couloir, coastWidth } from './view.js';
import { VERTEX, FRAGMENT } from './shader.js';
import { shown, tailleOf } from './carres.js';

let gl = null;
const U = {};

// ====================================================== LE CHRONOMÈTRE GPU
//  `performance.now()` autour de `drawArrays` ne mesure RIEN : seule une
//  requête du pilote, relue plus tard, est honnête. Extension absente →
//  `null`. UNE SEULE REQUÊTE EN VOL, sinon on fausse la mesure.
let timerExt = null, timerQuery = null, timerBusy = false, gpuLast = null;

/** Le dernier temps de shader mesuré, en millisecondes. Null si inconnu. */
export const gpuMs = () => gpuLast;

function timerStart() {
  if (!timerExt || timerBusy) return false;
  if (!timerQuery) timerQuery = gl.createQuery();
  gl.beginQuery(timerExt.TIME_ELAPSED_EXT, timerQuery);
  return true;
}

/**
 * NE BLOQUE JAMAIS : tant que `QUERY_RESULT_AVAILABLE` dit non, on garde
 * l'ancienne valeur (forcer la lecture viderait le tuyau à chaque image).
 * `GPU_DISJOINT_EXT` : mesure interrompue, chiffre jeté.
 */
function timerRead() {
  if (!timerBusy || !timerQuery) return;
  if (!gl.getQueryParameter(timerQuery, gl.QUERY_RESULT_AVAILABLE)) return;
  if (!gl.getParameter(timerExt.GPU_DISJOINT_EXT)) {
    const ms = gl.getQueryParameter(timerQuery, gl.QUERY_RESULT) / 1e6;
    gpuLast = gpuLast == null ? ms : gpuLast + (ms - gpuLast) * 0.12;
  }
  timerBusy = false;
}

const UNIFORMS = ['uRes', 'uScale', 'uOx', 'uCy', 'uRot', 'uDecl', 'uSublon',
                  'uDetail', 'uSeuil', 'uFranges',
                  'uSat', 'uTache', 'uGrey', 'uPorte', 'uCouloir', 'uBornes', 'uSea', 'uLand',
                  'uOff', 'uField', 'uCar',
                  'uPass', 'uPixN', 'uPix', 'uPal', 'uCoast', 'uCerne'];

/**
 * Textures BLANCHES 1×1 d'attente, liées dès le départ : sans elles, écran
 * noir jusqu'au décodage. Ne jamais conditionner le tracé au chargement.
 */
function placeholder(unit) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE,
                new Uint8Array([255, 255, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

function upload(unit, img, mip) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

  // Certaines cartes plafonnent sous 8192 : on réduit plutôt qu'échouer.
  let src = img;
  const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  if (img.width > max) {
    const c = document.createElement('canvas');
    c.width = max;
    c.height = Math.round(img.height * max / img.width);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    src = c;
  }

  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, src);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  if (mip) {
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  } else {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }
}

function compile(type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src.replace(/^\s+/, ''));
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS))
    throw new Error(gl.getShaderInfoLog(sh));
  return sh;
}

/**
 * Rend false si WebGL 2 manque — la page affiche alors son repli.
 * onReady est appelé chaque fois qu'une texture finit d'arriver.
 */
export function initMap(canvas, onReady, note = () => {}) {
  gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
  if (!gl) return false;

  // Facultative : tout marche sans.
  timerExt = gl.getExtension('EXT_disjoint_timer_query_webgl2');

  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);

  gl.bindVertexArray(gl.createVertexArray());
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  for (const n of UNIFORMS) U[n] = gl.getUniformLocation(prog, n);
  gl.uniform1i(U.uField, 1);
  gl.uniform1i(U.uCar, 3);
  gl.uniform1i(U.uPix, 4);              // PIXEL

  // Les unités 0 et 2 sont libres.
  placeholder(1);
  initSquares();

  // fetch pour suivre la progression, puis RETOUR À UNE BALISE IMAGE par
  // un blob : createImageBitmap change l'orientation sur certains pilotes
  // (UNPACK_FLIP_Y), d'où une carte à l'envers.
  const load = async (src, unit, mip, nom) => {
    let url = null;
    try {
      const res = await fetch(src);
      if (!res.ok) throw new Error(src + ' : ' + res.status);

      // Sans content-length, total = 0 : on dit seulement ce qui est arrivé.
      const total = +res.headers.get('content-length') || 0;
      const chunks = [];
      let got = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        got += value.length;
        note(nom, { got, total });
      }

      url = URL.createObjectURL(new Blob(chunks));
      await new Promise((ok, ko) => {
        const img = new Image();
        img.onload = () => {
          try { upload(unit, img, mip); } catch (e) { /* on garde le blanc */ }
          ok();
        };
        img.onerror = ko;
        img.src = url;
      });
      note(nom, null);
    } catch (e) {
      // Le blanc 1×1 tient la place (piège n°2), mais la carte n'est plus
      // la même : la ligne rouge le dit.
      console.warn('%s n a pas pu etre charge (%s)', src, e.message);
      note(nom, { err: 'introuvable' });
    } finally {
      if (url) URL.revokeObjectURL(url);
      onReady();
    }
  };
  load('data/field.png', 1, true, 'relief');

  return true;
}

// ======================================================== LES CARRÉS
//  Une petite texture lue sans filtre : un texel, un carré de 1°.

function initSquares() {
  gl.activeTexture(gl.TEXTURE0 + 3);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8, 360, 180);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  uploadSquares();
}

const texels = new Uint8Array(2 * shown.length);      // le chiffre, la taille

/** À chaque fois que `compose` (carres.js) a changé quelque chose. */
export function uploadSquares() {
  for (let i = 0; i < shown.length; i++) {
    texels[2 * i] = shown[i];
    texels[2 * i + 1] = tailleOf(i);
  }
  gl.activeTexture(gl.TEXTURE0 + 3);
  // Pas de retournement : la grille est rangée sud en premier.
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 360, 180, gl.RG, gl.UNSIGNED_BYTE, texels);
}

/** `sun` : celui de l'heure de la carte (`sunOf`, carres.js). */
export function paint(canvas, sun) {
  // Relever AVANT de poser la suivante.
  timerRead();

  // Shader coupé (admin) : page blanche, et pas de chronomètre.
  if (view.cut.shader) {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return;
  }
  const timed = timerStart();
  draw(canvas, sun, cutMask());
  if (timed) { gl.endQuery(timerExt.TIME_ELAPSED_EXT); timerBusy = true; }
}

/** Les coupures de l'admin, en bits pour `uOff` — voir shader.js. */
function cutMask() {
  const sc = view.cut;
  return (sc.relief ? 1 : 0) | (sc.tache ? 2 : 0);
}

// ================================================== PIXEL — LA TACHE EN PETIT
//  Option P, à l'essai contre A (`view.pix`) : la tache calculée un fragment
//  par BLOC dans une petite texture, relue sans lissage. Tout ce qui porte
//  le mot PIXEL se retire d'un bloc quand on aura choisi.

let pixTex = null, pixFbo = null, pixW = 0, pixH = 0;

function pixTarget(w, h) {
  if (!pixTex) {
    pixTex = gl.createTexture();
    pixFbo = gl.createFramebuffer();
  }
  gl.activeTexture(gl.TEXTURE0 + 4);
  gl.bindTexture(gl.TEXTURE_2D, pixTex);
  if (w === pixW && h === pixH) return;
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, pixFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pixTex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  pixW = w; pixH = h;
}

/**
 * Passe 1. Bloc en pixels de PAGE, pour garder sa taille quand `glsMove`
 * baisse la résolution.
 */
function drawPixels(canvas, off) {
  const n = view.pix * canvas.width / view.W;
  const w = Math.ceil(canvas.width / n), h = Math.ceil(canvas.height / n);
  pixTarget(w, h);
  // DÉLIER la texture PIXEL pendant la passe : WebGL refuse d'écrire dans
  // une texture qu'un sampler pourrait lire.
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, pixFbo);
  gl.viewport(0, 0, w, h);
  gl.uniform1i(U.uPass, 1);
  gl.uniform1f(U.uPixN, n);
  gl.uniform1i(U.uOff, off | 1);        // pas de relief dans la tache
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, pixTex);
  gl.uniform1i(U.uPass, 2);
}

function draw(canvas, sun, off) {
  gl.uniform2f(U.uRes, canvas.width, canvas.height);
  // Pixels du calque par pixel de page : dpr, réduit par `gls` s'il y a lieu.
  gl.uniform1f(U.uScale, scale() * canvas.width / view.W);
  gl.uniform1f(U.uOx, view.ox * canvas.width / view.W);
  gl.uniform1f(U.uCy, view.cy);
  gl.uniformMatrix3fv(U.uRot, false, view.R);
  gl.uniform1f(U.uDecl, sun.decl);
  gl.uniform1f(U.uSublon, sun.sublon);
  gl.uniform1f(U.uDetail, detail());
  gl.uniform1f(U.uSeuil, view.look.seuil);
  gl.uniform1f(U.uFranges, view.look.franges);
  gl.uniform1f(U.uSat, view.look.sat);
  gl.uniform1f(U.uTache, view.look.tache);
  gl.uniform1f(U.uGrey, view.look.grey);
  gl.uniform1f(U.uPorte, view.look.porte);
  gl.uniform2f(U.uCouloir, view.look.pas, view.look.trait);
  gl.uniform2f(U.uBornes, ...couloir());
  gl.uniform1f(U.uSea, view.look.sea);
  gl.uniform1f(U.uLand, view.look.land);

  gl.uniform1f(U.uPal, view.pal);
  // COTES dans le shader : la même épaisseur que l'encre, en pixels du calque.
  gl.uniform1f(U.uCoast, view.coasts === 'shader' ? coastWidth() * canvas.width / view.W : 0);

  gl.uniform1f(U.uCerne, 1.5 * canvas.width / view.W);

  if (view.pix > 1) drawPixels(canvas, off);          // PIXEL
  else gl.uniform1i(U.uPass, 0);
  gl.uniform1i(U.uOff, off);

  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(1, 1, 1, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

// ==================================================== LE SHADER EN DÉTAIL
//  Prix d'une partie = tracé entier moins tracé sans elle. readPixels force
//  la fin du travail. Fige la page 1 à 3 s : à la demande seulement. Vaut
//  pour la vue du moment.

const VARIANTS = [['tout', 0], ['socle', 1 | 2], ['relief', 1], ['tache', 2]];

export function profileShader(canvas, sun) {
  const px = new Uint8Array(4);
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const t = {};
  for (const [name, off] of VARIANTS) {
    draw(canvas, sun, off); sync();          // à blanc
    let n = 0;
    const t0 = performance.now();
    do { draw(canvas, sun, off); n++; sync(); }
    while (n < 3 || (n < 40 && performance.now() - t0 < 250));
    t[name] = (performance.now() - t0) / n;
  }
  const d = k => Math.max(0, t.tout - t[k]);
  return { tout: t.tout, socle: t.socle, relief: d('relief'), tache: d('tache') };
}
