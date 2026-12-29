// =========================================================================
//  LE SHADER — deux chaînes de GLSL. Pour chaque pixel : Equal Earth
//  inversée, rotation de la sphère, puis lecture des textures. Tout est
//  recalculé, donc net à toute échelle.
//  Les carrés arrivent TOUT CALCULÉS de src/carres.js : aucune règle ici, il
//  ne reste que leur couleur (build/check_mirror.mjs).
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
uniform mat3  uRot;
uniform float uDecl, uSublon, uDetail;
uniform float uSeuil;                  // sous ce chiffre, du papier
uniform float uFranges;                // IRISATION : phase de la palette, en tours
uniform float uSat, uTache, uGrey;     // l'allure : teinte, force ; uGrey = tache cachee
uniform float uPorte;                  // 1 = tracer le couloir du soleil
uniform vec2  uCouloir;                // x = ecart des points, y = epaisseur
uniform vec2  uBornes;                 // le couloir : hauteurs basse et haute du soleil
uniform float uSea, uLand;             // profondeur d'encre des aplats
// Coupures de l'admin, bit a bit : 1 relief, 2 tache.
uniform int   uOff;
// PIXEL — la tache en gros pixels (option P, a l'essai contre A). uPass :
//   0  tout en direct ;
//   1  la tache seule, un fragment par bloc de uPixN pixels, dans uPix ;
//   2  le fond net, la tache relue dans uPix sans lissage.
// Tout ce qui porte le mot PIXEL se retire d'un bloc quand on aura choisi.
uniform int   uPass;
uniform float uPixN;
uniform sampler2D uPix;
uniform float uPal;                    // PALETTE : teintes par tour, 0 = continue
uniform float uCoast;                  // COTES : epaisseur en pixels du calque, 0 = rien
uniform sampler2D uField;
uniform sampler2D uCar;                // 360 x 180 carres de 1 degre, ligne 0 au sud :
                                       // r = chiffre, 0 a 100 ; g = taille du carre affiche
uniform float uCerne;                  // le trait noir des 90 et plus, en pixels du calque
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

// MIROIR de caseAt (src/carres.js) : la case sous le point, sans filtre.
// x = le chiffre, de 0 a 1 ; y = la taille du carre, en degres.
vec2 carre(float lon, float lat){
  ivec2 cell = ivec2(clamp(int(floor(lon + 180.0)), 0, 359),
                     clamp(int(floor(lat + 90.0)), 0, 179));
  vec2 c = floor(texelFetch(uCar, cell, 0).rg * 255.0 + 0.5);
  return vec2(c.x / 100.0, c.y);
}

float fyf (float t){ float a=t*t, b=a*a*a; return t*(A1 + A2*a + b*(A3 + A4*a)); }
float fypf(float t){ float a=t*t, b=a*a*a; return A1 + 3.0*A2*a + b*(7.0*A3 + 9.0*A4*a); }

void main(){
  // PIXEL : en passe 1, le fragment i vaut le centre du bloc ;
  // uRes, uScale et uOx restent ceux de l'ecran.
  vec2 fc = uPass == 1 ? gl_FragCoord.xy * uPixN : gl_FragCoord.xy;
  float x = (fc.x - uRes.x * 0.5 - uOx) / uScale;
  float y = (fc.y - uRes.y * 0.5) / uScale + uCy;

  // --- inverse de la projection (Newton sur theta)
  float th = asin(clamp(y / YMAX, -1.0, 1.0) * M);
  // Deux pas suffisent : un millionieme de degre d'ecart.
  for(int i = 0; i < 2; i++) th -= (fyf(th) - y) / fypf(th);

  float sn  = sin(th) / M;
  float lam = M * x * fypf(th) / cos(th);

  // couverture du contour : lam et sn vivent avant la rotation, donc continus
  float cov = clamp((PI - abs(lam)) / max(fwidth(lam), 1e-6) + 0.5, 0.0, 1.0)
            * clamp((YMAX - abs(y)) * uScale + 0.5, 0.0, 1.0);

  // --- le meridien du milieu
  float phiR = asin(clamp(sn, -1.0, 1.0));
  float cp = cos(phiR);
  vec3 g = uRot * vec3(cp * cos(lam), cp * sin(lam), sin(phiR));

  float lat = degrees(asin(clamp(g.z, -1.0, 1.0)));
  float lon = degrees(atan(g.y, g.x));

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
  if((uOff & 1) == 0) f = textureGrad(uField, uv, gx, gy).r;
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

  vec3 ground = mix(sea, land, isLand);

  // ==================================================== LES CARRES
  float field = 0.0;
  vec3  hue   = vec3(1.0);

  // La hauteur du soleil, pour le couloir seulement.
  float d = radians(uDecl), pl = radians(lat), Hh = radians(lon - uSublon);
  float h = degrees(asin(clamp(sin(pl) * sin(d) + cos(pl) * cos(d) * cos(Hh), -1.0, 1.0)));

  if(uPass == 2){
    // PIXEL : la tache deja calculee, un bloc par texel ; texelFetch ne
    // filtre pas, d'ou des carres francs.
    vec4 px = texelFetch(uPix, ivec2(gl_FragCoord.xy / uPixN), 0);
    hue = px.rgb;
    field = px.a;
  } else if((uOff & 2) == 0 && uGrey < 0.5){     // tache coupee, ou COULEUR sur -
    float t = carre(lon, lat).x;

    // Une valeur, une couleur : ni bruit ni grain. Le plus faible carre part
    // de 0,30 de force, sinon il serait blanc. MIROIR de peint (src/panel.js).
    if(t > 0.0 && t >= uSeuil){
      float over = clamp((t - uSeuil) / max(1.0 - uSeuil, 1e-3), 0.0, 1.0);
      field = clamp(mix(0.30, 1.0, over) * uTache, 0.0, 1.0);

      // Irisation : palette cosinus parcourue aux trois quarts, aucune teinte
      // ne revient. uFranges la fait tourner (phase, 0 a 1 tour).
      float k = over * 0.75 + uFranges;
      // PALETTE : phase arrondie a uPal crans par tour, en bandes franches.
      if(uPal > 0.5) k = floor(k * uPal + 0.5) / uPal;
      vec3 c = 0.5 + 0.5 * cos(6.28318 * k + vec3(0.0, 2.0944, 4.1888));
      c = mix(vec3(dot(c, vec3(0.3333))), c, uSat);      // saturation
      // plancher releve : sur papier blanc, une teinte trop basse vire a la boue
      hue = clamp(0.10 + 0.90 * c, 0.0, 1.0);
    }
  }

  // PIXEL : la passe 1 s'arrete ici ; fond et couloir en passe 2.
  if(uPass == 1){ fragColor = vec4(hue, field); return; }

  // Multiplication : sur le papier, les taches teintent au lieu d'eclairer.
  vec3 col = ground * mix(vec3(1.0), hue, field);

  // ====================================================== LE CERNE
  // Un carre a 90 ou plus est cerne de noir, a toutes les tailles. Distance au
  // bord en pixels = ecart en degres divise par le gradient a l'ecran ; le trait
  // reste dedans et laisse au moins la moitie du carre a la couleur.
  if((uOff & 2) == 0 && uGrey < 0.5){
    vec2 c = carre(lon, lat);
    if(c.x > 0.895 && c.x >= uSeuil){
      vec2 a = mod(vec2(lon + 180.0, lat + 90.0), c.y);
      vec2 pp = max(vec2(length(du) * 360.0, length(dv) * 180.0), 1e-6);
      vec2 e = min(a, c.y - a) / pp;
      float w = min(uCerne, 0.25 * c.y / max(pp.x, pp.y));
      float line = clamp(w + 0.5 - min(e.x, e.y), 0.0, 1.0) * min(w, 1.0);
      col = mix(col, vec3(0.051, 0.063, 0.082), line);
    }
  }

  // ====================================================== LES COTES
  // L'iso-ligne 0,5 du relief : distance en pixels = ecart a 0,5 divise
  // par le gradient a l'ecran. Les lacs n'y sont pas.
  if(uCoast > 0.0 && (uOff & 1) == 0){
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
