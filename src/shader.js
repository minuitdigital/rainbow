// =========================================================================
//  LE SHADER — deux chaînes de GLSL. Pour chaque pixel : Equal Earth
//  inversée, puis lecture du relief. Tout est recalculé, donc net à toute
//  échelle. La tache n'est pas ici : elle a son calque (src/formes.js).
// =========================================================================

export const VERTEX = `#version 300 es
in vec2 aPos;
void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }`;

export const FRAGMENT = `#version 300 es
precision highp float;

uniform vec2  uRes;
uniform float uScale;
uniform float uOx;                     // decalage du centre, en pixels du calque
uniform float uCy;                     // hauteur du pieton sur le plan
uniform float uLon;                    // meridien du milieu, en degres
uniform float uDecl, uSublon, uDetail;
uniform float uPorte;                  // 1 = tracer le couloir du soleil
uniform vec2  uCouloir;                // x = ecart des points, y = epaisseur
uniform vec2  uBornes;                 // le couloir : hauteurs basse et haute du soleil
uniform float uSea, uLand;             // profondeur d'encre des aplats
uniform int   uOff;                    // coupure de l'admin : 1 = sans relief
uniform float uCoast;                  // COTES : epaisseur en pixels du calque, 0 = rien
uniform sampler2D uField;
out vec4 fragColor;

const float A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796;
const float M   = 0.86602540378;
const float PI  = 3.14159265359;
const float YMAX = 1.31736275916;
const float NSEA = 7.0, NLAND = 8.0;

// Aplats : le papier, et l'encre du palier le plus profond.
// Pas d'accent grave dans ce fichier : le GLSL vit dans un gabarit de chaine.
const vec3 SEA_LIGHT  = vec3(0.948, 0.954, 0.964);
const vec3 SEA_DEEP   = vec3(0.792, 0.806, 0.830);
const vec3 LAND_LIGHT = vec3(0.995, 0.996, 1.000);
const vec3 LAND_DEEP  = vec3(0.655, 0.667, 0.688);

float fyf (float t){ float a=t*t, b=a*a*a; return t*(A1 + A2*a + b*(A3 + A4*a)); }
float fypf(float t){ float a=t*t, b=a*a*a; return A1 + 3.0*A2*a + b*(7.0*A3 + 9.0*A4*a); }

void main(){
  float x = (gl_FragCoord.x - uRes.x * 0.5 - uOx) / uScale;
  float y = (gl_FragCoord.y - uRes.y * 0.5) / uScale + uCy;

  // --- inverse de la projection (Newton sur theta)
  float th = asin(clamp(y / YMAX, -1.0, 1.0) * M);
  // Deux pas suffisent : un millionieme de degre d'ecart.
  for(int i = 0; i < 2; i++) th -= (fyf(th) - y) / fypf(th);

  float sn  = sin(th) / M;
  float lam = M * x * fypf(th) / cos(th);

  // couverture du contour : lam vit avant le meridien du milieu, donc continu
  float cov = clamp((PI - abs(lam)) / max(fwidth(lam), 1e-6) + 0.5, 0.0, 1.0)
            * clamp((YMAX - abs(y)) * uScale + 0.5, 0.0, 1.0);

  float lat = degrees(asin(clamp(sn, -1.0, 1.0)));
  float lon = mod(degrees(lam) + uLon + 180.0, 360.0) - 180.0;

  // --- couture du meridien : u y saute de 1 a 0. Gradient pris sur deux
  // versions decalees d'un demi-tour, on garde le plus petit, sinon le
  // mipmap s'effondre le long de la couture.
  float v  = (lat + 90.0) / 180.0;
  float u1 = lon / 360.0 + 0.5;
  float u2 = fract(u1 + 0.5);
  vec2 d1 = vec2(dFdx(u1), dFdy(u1));
  vec2 d2 = vec2(dFdx(u2), dFdy(u2));
  vec2 du = dot(d1, d1) < dot(d2, d2) ? d1 : d2;
  vec2 dv = vec2(dFdx(v), dFdy(v));
  vec2 uv = vec2(u1, v);
  vec2 gx = vec2(du.x, dv.x), gy = vec2(du.y, dv.y);

  // --- APLATS : paliers découpés dans le champ (0 = fosses, .5 = côte, 1 = sommets)
  float f = 0.62;
  if(uOff == 0) f = textureGrad(uField, uv, gx, gy).r;
  float bS = clamp((0.5 - f) * 2.0, 0.0, 1.0) * NSEA;
  float bL = clamp((f - 0.5) * 2.0, 0.0, 1.0) * NLAND;
  float wS = max(fwidth(bS), 1e-4), wL = max(fwidth(bL), 1e-4);
  float qS = (floor(bS) + smoothstep(1.0 - wS, 1.0, fract(bS))) / NSEA;
  float qL = (floor(bL) + smoothstep(1.0 - wL, 1.0, fract(bL))) / NLAND;
  float wC = max(fwidth(f), 1e-5);
  float isLand = smoothstep(0.5 - wC, 0.5 + wC, f);

  // Profondeur d'encre : le papier reste fixe, seul le palier profond
  // bouge. Eclaircir toute la gamme rapprocherait les paliers, et la
  // marche entre eux est toute la lecture du relief.
  vec3 seaInk  = max(SEA_LIGHT  + (SEA_DEEP  - SEA_LIGHT)  * uSea,  vec3(0.0));
  vec3 landInk = max(LAND_LIGHT + (LAND_DEEP - LAND_LIGHT) * uLand, vec3(0.0));
  vec3 sea  = mix(SEA_LIGHT,  seaInk,  qS);
  vec3 land = mix(LAND_LIGHT, landInk, qL);

  vec3 col = mix(sea, land, isLand);

  // ====================================================== LES COTES
  // L'iso-ligne 0,5 du relief : distance en pixels = ecart a 0,5 divise
  // par le gradient a l'ecran. Les lacs n'y sont pas.
  if(uCoast > 0.0 && uOff == 0){
    float gf = max(length(vec2(dFdx(f), dFdy(f))), 1e-6);
    float cl = clamp(0.5 * uCoast + 0.5 - abs(f - 0.5) / gf, 0.0, 1.0)
             * min(uCoast, 1.0);
    col = mix(col, vec3(0.078, 0.086, 0.102), cl * 0.92);
  }

  // ====================================================== LE COULOIR
  // Deux pointilles, aux bords du couloir (uBornes) : sans eux, on ne sait pas si
  // l'absence de couleur vient de la pluie ou du soleil. Le trait suit
  // l'iso-hauteur h ; son epaisseur passe par le gradient de h a l'ecran.
  if(uPorte > 0.5){
    float d = radians(uDecl), pl = radians(lat), Hh = radians(lon - uSublon);
    float h = degrees(asin(clamp(sin(pl) * sin(d) + cos(pl) * cos(d) * cos(Hh), -1.0, 1.0)));
    vec2 gh = vec2(dFdx(h), dFdy(h));
    float gn = length(gh);
    float lw = max(gn, 1e-4);

    // Pres des poles et sur la couture, le gradient explose : on efface
    // le trait plutot que de mentir sur sa position.
    float sane = 1.0 - smoothstep(2.0, 6.0, lw);

    float tw = lw * 0.8 * uCouloir.y;
    float line = max(1.0 - smoothstep(0.0, tw, abs(h - uBornes.x)),
                     1.0 - smoothstep(0.0, tw, abs(h - uBornes.y)));

    // Phase prise LE LONG DE LA COURBE (tangente = gradient tourne d'un
    // quart de tour) et non de l'ecran : une trame d'ecran fait du moire
    // la ou la courbe court dans sa direction.
    vec2 tang = gn > 1e-9 ? vec2(-gh.y, gh.x) / gn : vec2(1.0, 0.0);

    // Tiret plus long de pres, ou les courbes sont droites.
    float step_px = mix(12.0, 26.0, clamp(uDetail, 0.0, 1.0)) * uCouloir.x;

    // Une sinusoide et non un creneau : pas de bord franc, pas de moire.
    float s = dot(gl_FragCoord.xy, tang) / step_px;
    float dash = smoothstep(0.18, 0.62, 0.5 + 0.5 * sin(6.28318 * s));

    col = mix(col, vec3(0.42, 0.45, 0.50), line * dash * sane * 0.85);
  }

  fragColor = vec4(mix(vec3(1.0), col, cov), 1.0);
}`;
