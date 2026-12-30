// =========================================================================
//  LA CARTE PEINTE
//
//  Contexte WebGL, textures, tracé : toute la plomberie, pour que shader.js
//  reste lisible. Un seul triangle couvre l'écran ; la carte est un calcul
//  par pixel.
// =========================================================================

import { view, scale, detail, couloir } from './view.js';
import { VERTEX, FRAGMENT } from './shader.js';
import { initCotes, tracerCotes } from './cotes.js';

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

const UNIFORMS = ['uRes', 'uScale', 'uOx', 'uCy', 'uLon', 'uDecl', 'uSublon', 'uDetail',
                  'uPorte', 'uCouloir', 'uBornes', 'uSea', 'uLand', 'uOff', 'uField'];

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
  placeholder(1);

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
  initCotes(gl, onReady);
  // D'abord un petit relief (0,2 Mo) pour que la carte soit là tout de suite, puis le vrai.
  load('data/field-petit.png', 1, true, 'relief').then(() => load('data/field.png', 1, true, 'relief'));

  return true;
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
  draw(canvas, sun, view.cut.relief ? 1 : 0);
  if (timed) { gl.endQuery(timerExt.TIME_ELAPSED_EXT); timerBusy = true; }
}

function draw(canvas, sun, off) {
  gl.uniform2f(U.uRes, canvas.width, canvas.height);
  // Pixels du calque par pixel de page : dpr, réduit par `gls` s'il y a lieu.
  gl.uniform1f(U.uScale, scale() * canvas.width / view.W);
  gl.uniform1f(U.uOx, view.ox * canvas.width / view.W);
  gl.uniform1f(U.uCy, view.cy);
  gl.uniform1f(U.uLon, view.lon);
  gl.uniform1f(U.uDecl, sun.decl);
  gl.uniform1f(U.uSublon, sun.sublon);
  gl.uniform1f(U.uDetail, detail());
  gl.uniform1f(U.uPorte, view.look.porte);
  gl.uniform2f(U.uCouloir, view.look.pas, view.look.trait);
  gl.uniform2f(U.uBornes, ...couloir());
  gl.uniform1f(U.uSea, view.look.sea);
  gl.uniform1f(U.uLand, view.look.land);

  gl.uniform1i(U.uOff, off);

  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(1, 1, 1, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  tracerCotes(canvas);
}

// ==================================================== LE SHADER EN DÉTAIL
//  Prix d'une partie = tracé entier moins tracé sans elle. readPixels force
//  la fin du travail. Fige la page 1 à 3 s : à la demande seulement. Vaut
//  pour la vue du moment.

const VARIANTS = [['tout', 0], ['socle', 1]];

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
  return { tout: t.tout, socle: t.socle, relief: Math.max(0, t.tout - t.socle) };
}
