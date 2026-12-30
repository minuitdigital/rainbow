// =========================================================================
//  LA BOÎTE — une légende ou une photo, toujours au même endroit (§20)
//
//  En bas à gauche ; en bas sur téléphone. Elle se forme par carrés de
//  8 px, la photo part de gros pixels gris et s'affine, le texte se frappe ;
//  elle s'efface par le même chemin. Le signe le plus proche du piéton
//  gagne. Une photo ne se montre qu'à l'arrêt ; une légende reste tant
//  qu'on est à sa portée. Formée, la boîte ne coûte plus rien.
//  Dessin et durées : la planche photo-reference.
// =========================================================================

import { view, sx, sy, r12, centreVec } from './view.js';
import { flatten, matT } from './projection.js';
import { PHOTOS } from './photos.js';
import { nearest, measureRail, ease, hsh } from './ink.js';
import { evenement } from './son.js';

const OUVRE = 40, PART = 12;             // px : l'anneau est à portée ; le piéton est reparti
const LOIN = 100, LOIN_TEL = 80;         // px gardés libres autour du piéton
const ATTENTE = 400;                     // ms à l'arrêt, ou près d'un lieu
const ATTENTE_TEL = 700;                 // une photo, sur téléphone : on ne l'ouvre pas entre deux glissés
const VIGNETTE = 140;                    // px : le côté du carré, la photo petite
const BOITE = 0.7, PH0 = 0.35, PH1 = 1.8, ETIQ = 1.6;   // s : la boîte, la photo, l'étiquette posée dessus
const EFFACE = 2.5, CARRE = 8;
const PIXELS = [32, 16, 8, 4, 2];
const HAUT_MIN = 240;                    // px sous COMMANDES ; en dessous, l'autre côté du piéton

const b01 = x => Math.max(0, Math.min(1, x));

let repaint = () => {};
export function initBoite(invalidate) {
  repaint = invalidate;
  // Téléphone : la photo est petite ; on la touche, elle s'ouvre en grand ; on la retouche, elle
  // se range. La boîte ne prend pas le doigt : un glissé commencé dessus bouge toujours la carte.
  const carte = document.getElementById('ink');
  let p = null;
  carte.addEventListener('pointerdown', e => { p = e.isPrimary ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; });
  carte.addEventListener('pointerup', e => {
    const tape = p && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 8 && performance.now() - p.t < 400;
    p = null;
    if (!tape || !boite?.q.img || !boite.tel) return;
    const r = boite.e.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    grand = !grand;
    repaint();
  });
}

/** Le lieu ou la photo dont la boîte est ouverte : son signe grossit. */
let boite = null;
let grand = false;                       // téléphone : la photo touchée, en grand
export const ouvert = () => boite && boite.q;

// ------------------------------------------------------------- la place

/** { tel, x, b, w, h } : la place libre, et à quelle distance des bords gauche et bas. */
function libre() {
  const { W, H } = view, cx = W / 2 + view.oxBut;
  const r = document.querySelector('#plaquette')?.getBoundingClientRect();
  if (W <= 700) {
    if (grand) return { tel: true, grand, x: 8, b: 8, w: W - 16, h: H * 0.8 };   // par-dessus COMMANDES
    const [g, d] = view.bord;                                 // COMMANDES ouverte : à côté
    return { tel: true, x: g + 8, b: 8, w: d - g - 16, h: H / 2 - 8 - LOIN_TEL };
  }
  const b = document.documentElement.classList.contains('pi') ? 16 : 40;   // la page publique : au-dessus du bouton plein écran
  const cote = (x0, x1) => {
    let h = H - 16 - b, bas = b;
    if (r && r.width && r.right > x0 && r.left < x1) {
      if (r.right - x0 < 40) x0 = r.right + 8;                // le bouton vertical : on se décale
      else if (x1 - r.left < 40) x1 = r.left - 8;
      else if (H - b - r.bottom - 8 < HAUT_MIN && x1 - r.right > 250) x0 = r.right + 8;   // en colonne : à côté
      else if (H - b - r.bottom >= r.top - 16) h = H - b - r.bottom - 8;
      else { h = r.top - 24; bas = H - r.top + 8; }
    }
    return { x: x0, b: bas, w: x1 - x0, h };
  };
  const g = cote(16, cx - LOIN), d = cote(cx + LOIN, view.bord[1] - 16);
  return g.h >= HAUT_MIN || g.h >= d.h ? g : d;
}

// ------------------------------------------------------------- la boîte

class Boite {
  constructor(q, L) {
    this.q = q; this.cle = cle(L); this.tel = !!L.tel;
    const mini = this.mini = !!q.img && L.tel && !L.grand; this.u = this.n = this.vu = 0;
    this.lettres = []; this.fin = [];
    const e = this.e = document.createElement('div');
    e.className = 'bt' + (L.tel ? ' tel' : '') + (mini ? ' mini' : '') + (L.grand ? ' grand' : '');
    e.style.left = L.x + 'px'; e.style.bottom = L.b + 'px';
    e.append(this.c = document.createElement('canvas'));
    const D = this.D = Math.min(2, view.dpr);

    const vert = q.img && q.img.height > q.img.width;
    this.pose = vert && !L.tel;                                // le texte posé sur la photo
    if (q.img) {
      if (vert || mini) e.classList.add(L.tel ? 'd' : 'v');
      if (this.pose && q.haut) e.classList.add('haut');
      e.append(this.d = document.createElement('div'));
    } else e.style.width = Math.min(L.tel ? 374 : 320, L.w) + 'px';

    const t = document.createElement('div');
    t.className = 'tx';
    e.append(t);
    const source = q.img ? `Photo : ${q.auteur} · ${q.licence}` : 'Source : ' + (q.src ? q.src.qui : '(sans source)');
    const lieu = q.lieu + (q.date ? ' · ' + q.date : '');
    const add = (cls, s, frappe) => {
      const o = document.createElement('div');
      o.className = cls;
      // Chaque lettre est là d'avance, cachée : la hauteur ne bouge pas pendant la frappe.
      for (const m of frappe ? s.split(/( )/) : [s]) {
        if (m === ' ') { o.append(' '); continue; }
        const w = document.createElement(frappe ? 'span' : 'i');
        if (frappe) for (const k of m) { const i = document.createElement('i'); i.textContent = k; w.append(i); this.lettres.push(i); }
        else { w.textContent = m; this.fin.push(w); }
        o.append(w);
      }
      t.append(o);
    };
    if (q.nom) { add('nom', q.nom, true); if (!mini) add('dit', q.dit, true); }
    if (q.img) add('lieu', lieu, !q.nom);
    add('src', source);
    e.setAttribute('role', 'note');
    e.setAttribute('aria-label', [q.nom, q.dit, q.img && lieu, source].filter(Boolean).join('. '));
    document.body.append(e);

    if (q.img) {
      const cote = Math.round(Math.min(VIGNETTE, L.w * 0.56)), large = Math.min(L.w, cote + 116);
      const mw = mini ? cote : vert && L.tel ? L.w - 140 : L.w;
      let mh = mini ? cote : vert ? L.h : L.h - (q.nom ? 116 : 58);
      for (let i = 0; i < 2; i++) {                            // un crédit sur deux lignes : la photo cède la place
        this.taille(q.img, mw, mh, mini ? large : vert && L.tel ? L.w : 0);
        if (this.pose && (q.droite || t.offsetHeight > q.haut * this.ph)) {   // pas la place sur la photo : le texte passe à droite
          this.pose = false;
          e.classList.replace('v', 'd'); e.classList.remove('haut');
          this.taille(q.img, L.w - 140, L.h, L.w);
          e.style.width = Math.min(L.w, this.pw + 190) + 'px';
        }
        const trop = e.offsetHeight - L.h;
        if (trop <= 0 || vert || mini) break;
        mh -= trop;
      }
      this.etapes(q.img);
    }
    this.r = [t.offsetLeft, t.offsetTop, t.offsetWidth, t.offsetHeight];
    this.t0 = this.pose ? ETIQ : BOITE;
    this.max = q.img ? PH1 : BOITE;
    this.w = e.offsetWidth; this.h = e.offsetHeight;
    this.c.width = Math.round(this.w * D); this.c.height = Math.round(this.h * D);
    this.c.style.width = this.w + 'px'; this.c.style.height = this.h + 'px';
  }

  /** La photo entière, la plus grande possible dans mw × mh. */
  taille(im, mw, mh, large) {
    const s = Math.min(mw / im.width, Math.max(40, mh) / im.height);
    this.pw = this.mini ? mw : Math.round(im.width * s); this.ph = this.mini ? mw : Math.round(im.height * s);
    this.d.style.width = this.pw + 'px'; this.d.style.height = this.ph + 'px';
    this.e.style.width = (large || this.pw) + 'px';
  }

  /** La même image en pixels de 32, 16, 8, 4, 2, puis nette. */
  etapes(im) {
    const fait = (w, h, src) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, 0, 0, w, h);
      return c;
    };
    // Petite : un carré pris dans la photo, là où est l'arc (`cadre`, photos.js).
    if (this.mini) {
      const m = Math.min(im.width, im.height), f = this.q.cadre ?? 0.5, c = document.createElement('canvas');
      c.width = c.height = m;
      c.getContext('2d').drawImage(im, (im.width - m) * f, (im.height - m) * f, m, m, 0, 0, m, m);
      im = c;
    }
    let k = fait(Math.round(this.pw * this.D), Math.round(this.ph * this.D), im);
    this.im = [k];
    for (const z of [...PIXELS].reverse()) this.im.unshift(k = fait(Math.ceil(this.pw / z), Math.ceil(this.ph / z), k));
  }

  /** Avance de dt s ; false quand elle est entière et tout écrite. */
  monte(dt) {
    if (this.u < this.max) { this.u = Math.min(this.max, this.u + dt); this.peint(); }
    if (this.u >= this.t0 && this.n < this.lettres.length) this.n += dt * r12.frappe;
    this.ecrit();
    return this.u < this.max || this.n < this.lettres.length;
  }

  /** Le chemin inverse, le texte d'abord ; false quand elle a disparu. */
  baisse(dt) {
    this.u -= dt * EFFACE * (this.tel ? 2 : 1);
    this.n = this.u < this.t0 ? 0 : this.n - dt * r12.frappe * 8;
    if (this.u <= 0) return false;
    this.peint(); this.ecrit();
    return true;
  }

  ecrit() {
    const m = Math.max(0, Math.min(this.lettres.length, Math.floor(this.n)));
    for (; this.vu < m; this.vu++) this.lettres[this.vu].classList.add('on');
    for (; this.vu > m; this.vu--) this.lettres[this.vu - 1].classList.remove('on');
    for (const i of this.fin) i.classList.toggle('on', m >= this.lettres.length);
  }

  /** Des carrés blancs de 8 px, dans le désordre, chacun en fondu. */
  carres(x0, y0, w, h, A, a, b) {
    const g = this.c.getContext('2d');
    for (let y = 0, j = 0; y < h; y += CARRE, j++) for (let x = 0, i = 0; x < w; x += CARRE, i++) {
      const k = ease((A - hsh(i + a, j + b)) / 0.35);
      if (k <= 0) continue;
      g.fillStyle = `rgba(255,255,255,${0.94 * k})`;
      g.fillRect(x0 + x, y0 + y, Math.min(CARRE, w - x), Math.min(CARRE, h - y));
    }
  }

  peint() {
    const g = this.c.getContext('2d'), { w, h, u, D } = this;
    g.setTransform(D, 0, 0, D, 0, 0);
    g.clearRect(0, 0, w, h);
    this.carres(0, 0, w, h, u / BOITE * 1.35, 0, 3);
    if (this.im) {
      const X = this.d.offsetLeft, Y = this.d.offsetTop, W = this.pw, H = this.ph;
      const v = b01((u - PH0) / (PH1 - PH0)), k = Math.min(5, Math.floor(v * 6)), r = ease((v * 6 - k - 0.4) / 0.6);
      g.imageSmoothingEnabled = false;
      for (let y = 0, j = 0; y < H; y += 32, j++) for (let x = 0, i = 0; x < W; x += 32, i++) {
        const a = ease((v * 3.2 - hsh(i + 9, j + 5)) / 0.4);
        if (a <= 0) continue;
        const cw = Math.min(32, W - x), ch = Math.min(32, H - y);
        const put = (m, al) => {
          const z = m < 5 ? PIXELS[m] : 1 / D;
          g.globalAlpha = al;
          g.drawImage(this.im[m], x / z, y / z, cw / z, ch / z, X + x, Y + y, cw, ch);
        };
        put(k, a);
        if (k < 5 && r > 0) put(k + 1, a * r);
      }
      g.globalAlpha = 1;
      this.c.style.filter = v < 1 ? `saturate(${ease(v * 1.15 - 0.1)})` : 'none';
    }
    if (this.pose) this.carres(...this.r, (u - 1.1) / 0.5 * 1.35, 3, 1);
    g.strokeStyle = `rgba(221,225,231,${b01((u - BOITE * 0.7) / 0.4)})`;
    g.lineWidth = 1;
    g.strokeRect(0.5, 0.5, w - 1, h - 1);
  }
}

// ------------------------------------------------------------- qui parle

let pose = null, poseAt = 0;             // où le piéton s'est arrêté, et depuis quand
let but = null, butAt = 0;

const cle = L => Object.values(L).map(v => Math.round(+v)).join();

/** L'image d'une photo : demandée quand on s'en approche, une fois. */
function charge(q) {
  if (q.img !== undefined) return !!q.img;
  q.img = null;
  const im = new Image();
  im.src = 'photos/' + q.fichier;
  im.decode().then(() => { q.img = im; repaint(); }, () => { /* absente : l'anneau reste, sans boîte */ });
  return false;
}

/** À chaque image. true tant que la boucle doit tourner pour elle. */
export function pasBoite(dt) {
  const now = performance.now(), Rt = matT(view.R), cx = view.W / 2 + view.ox, cy = view.H / 2;
  const px = v => { const f = flatten(Rt, v); return Math.abs(f[2]) > 179.1 ? Infinity : Math.hypot(sx(f[0]) - cx, sy(f[1]) - cy); };

  if (!pose || px(pose) > PART) { pose = centreVec(); poseAt = now; }

  let photo = null, dp = OUVRE;
  for (const p of PHOTOS) { const d = px(p.v); if (d <= dp) { dp = d; photo = p; } }
  const [leg] = nearest();
  let q = leg, attend = false;
  if (photo && !(leg && px(leg.v) <= dp)) {
    const la = charge(photo);
    if (now - poseAt < (view.W <= 700 ? ATTENTE_TEL : ATTENTE)) attend = true; else if (la) q = photo;
  }
  if (q !== but) { but = q; butAt = now; }

  if (boite) {
    const L = libre();
    // La place a changé (panneau, fenêtre, COMMANDES) : la même, reposée.
    if (cle(L) !== boite.cle && !document.querySelector('#plaquette.prise')) {
      const b = new Boite(boite.q, L);
      b.u = boite.u; b.n = boite.n;
      boite.e.remove(); boite = b; b.peint(); b.ecrit();
      measureRail(); repaint();
    }
    if (boite.q === but) return boite.monte(dt) || attend;
    if (!boite.baisse(dt)) { boite.e.remove(); boite = null; grand = false; measureRail(); repaint(); }
    return true;
  }
  if (!but) return attend;
  if (but === leg && now - butAt < ATTENTE) return true;
  boite = new Boite(but, libre());
  if (but === photo) evenement('photo');
  measureRail(); repaint();
  return true;
}
