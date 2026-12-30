// =========================================================================
//  LA SPHÈRE ET SA MISE À PLAT
//
//  Mathématiques pures, sans état ni dépendance. Projection Equal Earth
//  (Šavrič, Patterson & Jenny, 2018), aller et retour. À gauche et à droite,
//  le globe tourne sur son axe ; en haut et en bas, la carte glisse.
// =========================================================================

export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;

// Les quatre coefficients du polynôme d'Equal Earth, et √3/2.
const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796;
export const M = Math.sqrt(3) / 2;

/** y de la projection, en fonction de l'angle auxiliaire θ. */
export const fy = t => { const a = t*t, b = a*a*a; return t * (A1 + A2*a + b*(A3 + A4*a)); };

/** Sa dérivée : pour Newton et pour l'échelle. */
export const fyp = t => { const a = t*t, b = a*a*a; return A1 + 3*A2*a + b*(7*A3 + 9*A4*a); };

/** L'angle auxiliaire θ d'une latitude en degrés. */
export const theta = lat => Math.asin(M * Math.sin(lat * DEG));

/** Unités de projection par radian de longitude, à cet angle θ : tout un parallèle est à écart égal. */
export const largeur = t => Math.cos(t) / (M * fyp(t));

/** Demi-largeur et demi-hauteur du monde entier, en unités de projection. */
export const XMAX = Math.PI / (M * A1);
export const YMAX = fy(Math.asin(M));

export const clamp1 = v => v < -1 ? -1 : v > 1 ? 1 : v;

/** Ramène un écart d'angle dans ]−180, 180]. */
export const wrap180 = d => { d = (d + 180) % 360; return (d < 0 ? d + 360 : d) - 180; };

/**
 * Plan → (longitude, latitude) en radians, avant toute rotation. Pas de
 * forme close : Newton sur θ, comme le shader. null hors du monde.
 */
export function inverseEE(x, y) {
  if (Math.abs(y) > YMAX) return null;
  let th = Math.asin(clamp1(y / YMAX) * M);
  for (let i = 0; i < 7; i++) th -= (fy(th) - y) / fyp(th);
  const lam = x / largeur(th);
  if (lam < -Math.PI || lam > Math.PI) return null;
  return [lam, Math.asin(clamp1(Math.sin(th) / M))];
}

/** (longitude, latitude) en degrés vers un vecteur unitaire. */
export const geoVec = (lon, lat) => {
  const cp = Math.cos(lat * DEG);
  return [cp * Math.cos(lon * DEG), cp * Math.sin(lon * DEG), Math.sin(lat * DEG)];
};

/**
 * Vecteur géographique → repère de la vue (Rt) → plan. Rend [x, y, lon
 * relative en degrés] ; un saut de +180 à −180 dit de lever le crayon.
 */
export function flatten(Rt, v) {
  const q = matVec(Rt, v);
  const lam = Math.atan2(q[1], q[0]);
  const th = Math.asin(M * clamp1(q[2]));
  return [lam * largeur(th), fy(th), lam * RAD];
}

/** Distance angulaire en degrés entre (lon, lat) et un centre [lon, lat]. */
export function angDist(lon, lat, c) {
  const a = lat * DEG, b = c[1] * DEG, dl = (lon - c[0]) * DEG;
  return Math.acos(clamp1(
    Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos(dl))) * RAD;
}

// ------------------------------------------------------------- algèbre 3×3
// Colonnes majeures, comme uniformMatrix3fv : pas de transposition.

export const matVec = (A, v) => [
  A[0]*v[0] + A[3]*v[1] + A[6]*v[2],
  A[1]*v[0] + A[4]*v[1] + A[7]*v[2],
  A[2]*v[0] + A[5]*v[1] + A[8]*v[2]
];

export const matT = A => {
  const O = new Float32Array(9);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) O[c*3 + r] = A[r*3 + c];
  return O;
};
