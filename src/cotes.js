// =========================================================================
//  LES CÔTES — un vrai trait, tracé par la carte graphique
//
//  Natural Earth 1:10 m, trois finesses (build/make_cotes.py). Les points sont
//  envoyés UNE FOIS à la carte graphique. Le nord restant en haut, tourner la
//  Terre ne demande qu'une soustraction par point : le processeur n'y touche plus.
//  Chaque segment est un rectangle ; le bord doux est calculé, net à tout zoom.
//  Même calque que le relief : en basse définition quand la carte bouge (Pi).
// =========================================================================

import { DEG, fy, theta, largeur, YMAX, XMAX } from './projection.js';
import { view, scale, coastWidth } from './view.js';

const VS = `#version 300 es
in vec2 aCoin;
in vec3 aA, aB;                         // longitude (radians), hauteur sur le plan, largeur du parallele
uniform vec2 uRes, uMil;                // le calque en pixels ; decalage du milieu et hauteur du pieton
uniform float uScale, uLon, uL;         // echelle, meridien du milieu, demi-epaisseur
out vec2 vP;
flat out float vLong;
const float PI = 3.14159265359;
void main(){
  float la = mod(aA.x - uLon + PI, 2.0 * PI) - PI, lb = la + aB.x - aA.x;
  vec2 a = vec2(la * aA.z * uScale + uMil.x, (aA.y - uMil.y) * uScale);
  vec2 b = vec2(lb * abs(aB.z) * uScale + uMil.x, (aB.y - uMil.y) * uScale);
  vec2 d = b - a; float n = length(d);
  // Fin d'un trait (largeur negative), ou segment a cheval sur le bord du monde : rien.
  if(aA.z < 0.0 || abs(lb) > PI || abs(d.x) > uRes.x || n == 0.0){ gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
  vec2 t = d / n; float m = uL + 1.0;
  vP = vec2(mix(-m, n + m, aCoin.x), aCoin.y * m);
  vLong = n;
  gl_Position = vec4((a + t * vP.x + vec2(-t.y, t.x) * vP.y) / uRes * 2.0, 0.0, 1.0);
}`;
const FS = `#version 300 es
precision highp float;
in vec2 vP;
flat in float vLong;
uniform float uL, uForce;
out vec4 c;
void main(){
  float d = length(vec2(vP.x - clamp(vP.x, 0.0, vLong), vP.y));
  float k = clamp(uL + 0.5 - d, 0.0, min(1.0, 2.0 * uL)) * uForce;
  c = vec4(vec3(1.0 - k * 0.92), 1.0);
}`;

let gl = null, prog = null, vao = null;
const U = {};
/** Par finesse, puis côtes et lacs : { buf, blocs: [début, nombre, lon0, lon1, y0, y1] }. */
const finesses = [];
const BLOC = 200;

export async function initCotes(ctx, onReady) {
  gl = ctx;
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  try {
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    ['aCoin', 'aA', 'aB'].forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    for (const n of ['uRes', 'uMil', 'uScale', 'uLon', 'uL', 'uForce']) U[n] = gl.getUniformLocation(p, n);

    const res = await fetch('data/cotes.bin');
    if (!res.ok) throw new Error(res.status);
    const o = new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    let q = 0;
    const lit = () => { let x = 0, d = 0; for (;;) { const c = o[q++]; x |= (c & 127) << d; if (c < 128) return x; d += 7; } };
    const signe = () => { const x = lit(); return x & 1 ? -(x + 1) / 2 : x / 2; };

    const avant = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    for (const a of [1, 2]) { gl.enableVertexAttribArray(a); gl.vertexAttribDivisor(a, 1); }

    for (let f = 0; f < 3; f++) finesses.push([0, 1].map(() => {
      const pts = [], blocs = [];
      let x = 0, y = 0;
      for (let t = lit(); t > 0; t--) {
        const n = lit();
        let b = null;
        for (let i = 0; i < n; i++) {
          x += signe(); y += signe();
          const lat = y / 1000, th = theta(lat), lon = x / 1000 * DEG, h = fy(th), at = pts.length / 3;
          if (!b || at - b[0] >= BLOC) {        // un bloc tient aussi le premier point du suivant
            if (b) { b[2] = Math.min(b[2], lon); b[3] = Math.max(b[3], lon); b[4] = Math.min(b[4], h); b[5] = Math.max(b[5], h); }
            blocs.push(b = [at, 0, lon, lon, h, h]);
          }
          b[1]++; b[2] = Math.min(b[2], lon); b[3] = Math.max(b[3], lon); b[4] = Math.min(b[4], h); b[5] = Math.max(b[5], h);
          pts.push(lon, h, i === n - 1 ? -largeur(th) : largeur(th));
        }
      }
      pts.push(0, 0, -1);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.STATIC_DRAW);
      return { buf, blocs };
    }));
    gl.bindVertexArray(avant);
    prog = p;
    onReady();
  } catch (e) { console.warn('côtes : %s', e.message); }
}

/** Par-dessus le relief, dans le même calque. Rend la main avec l'état de map.js. */
export function tracerCotes(canvas) {
  if (!prog || view.coasts !== 'gpu') return;
  const k = canvas.width / view.W, s = scale(), z = view.zoom;
  const f = z < 2.2 ? 0 : z < 9 ? 1 : 2;
  const p0 = gl.getParameter(gl.CURRENT_PROGRAM), v0 = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
  gl.useProgram(prog); gl.bindVertexArray(vao);
  gl.uniform2f(U.uRes, canvas.width, canvas.height);
  gl.uniform2f(U.uMil, view.ox * k, view.cy);
  gl.uniform1f(U.uScale, s * k); gl.uniform1f(U.uLon, view.lon * DEG);
  // Le plus sombre gagne : deux segments qui se touchent ne font pas de point noir.
  gl.enable(gl.BLEND); gl.blendEquation(gl.MIN);

  const dy = view.H / 2 / s, tout = view.W / 2 / s > XMAX * 0.6;
  const vu = b => {
    if (b[4] > view.cy + dy || b[5] < view.cy - dy) return false;
    if (tout) return true;
    const demi = (view.W / 2 + Math.abs(view.ox)) / s;
    // La largeur du parallèle le plus étroit du bloc donne la plus grande ouverture.
    const large = demi / Math.max(0.25, Math.min(largeur0(b[4]), largeur0(b[5]))) + (b[3] - b[2]) / 2;
    let d = (b[2] + b[3]) / 2 - view.lon * DEG;
    d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
    return Math.abs(d) < large;
  };
  finesses[f].forEach(({ buf, blocs }, lac) => {
    gl.uniform1f(U.uL, coastWidth() * k * (lac ? 0.4 : 0.5));
    gl.uniform1f(U.uForce, lac ? 0.36 : 0.58);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    let deb = -1, fin = -1;
    const pose = () => {
      if (deb < 0) return;
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 12, deb * 12);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 12, deb * 12 + 12);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, fin - deb);
    };
    for (const b of blocs) if (vu(b)) {
      if (b[0] !== fin) { pose(); deb = b[0]; }
      fin = b[0] + b[1];
    }
    pose();
  });
  gl.disable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD);
  gl.useProgram(p0); gl.bindVertexArray(v0);
}

/** Une approximation de la largeur d'un parallèle d'après sa hauteur sur le plan : assez pour trier. */
const largeur0 = h => 0.86 - 0.45 * (h / YMAX) ** 2;
