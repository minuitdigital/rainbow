// =========================================================================
//  LES PHOTOS D'ARCS — la liste validée par l'auteur (PHOTOS.md)
//
//  Une photo de plus : une entrée ici, puis `node build/photos.mjs`, qui
//  télécharge et réduit l'image, puis `node build/check_photos.mjs`. Aucune
//  autre partie du code ne change. Les crédits sont exacts et obligatoires.
//
//    nom dit      le nom de l'arc et sa phrase ; absents : un arc classique
//    lieu date    écrits tels quels ; pas de date connue : pas de date
//    auteur licence lien   d'où elle vient, la page et non l'image
//    lon lat      où l'anneau se pose
//    fichier      dans photos/
//    haut         photo verticale : l'étiquette en haut, et la part de la hauteur
//                 libre au-dessus de l'arc ; absent : l'étiquette est en bas
//    cadre        téléphone, le carré : 0 le début du grand côté, 1 la fin ; absent : le milieu
//    droite       photo verticale sans place libre : le texte à sa droite
// =========================================================================

import { geoVec } from './projection.js';

const LISTE = [
  { nom: 'Arc double',
    dit: "Le second arc a ses couleurs à l'envers.",
    lieu: 'Akamas, Chypre', date: '9 février 2019', lon: 32.338, lat: 35.063,
    auteur: 'Michal Klajban', licence: 'CC BY-SA 4.0', fichier: 'double.jpg',
    lien: 'https://commons.wikimedia.org/wiki/File:A_double_rainbow_in_Akamas_Peninsula,_Cyprus.jpg' },

  { nom: 'Arc surnuméraire',
    dit: "Sous le violet, l'arc recommence, plus pâle.",
    lieu: 'Kuusamo, Finlande', date: '23 mai 2010', lon: 29.18, lat: 65.97,
    auteur: 'Mika-Pekka Markkanen', licence: 'CC BY-SA 4.0', fichier: 'surnumeraire.jpg',
    lien: 'https://commons.wikimedia.org/wiki/File:Supernumerary_Rainbows.jpg' },

  { nom: 'Arc rouge',
    dit: "Le soleil est si bas qu'il ne reste presque que le rouge.",
    lieu: 'Sandusky, Ohio, États-Unis', date: '29 août 2022', lon: -82.683, lat: 41.485,
    auteur: 'Heather Rhoades (Hannamyluv)', licence: 'CC BY-SA 4.0', fichier: 'rouge.jpg',
    lien: 'https://commons.wikimedia.org/wiki/File:Double_Red_Rainbow.jpg' },

  { nom: 'Arc blanc',
    dit: 'Le brouillard a des gouttes trop petites pour séparer les couleurs.',
    lieu: 'détroit de Hinlopen, Svalbard', date: '30 juillet 2015', lon: 22.048, lat: 79.083,
    auteur: 'Andreas Weith', licence: 'CC BY-SA 4.0', fichier: 'blanc.jpg', cadre: 0.75,
    lien: 'https://commons.wikimedia.org/wiki/File:Fog_bow_and_Brocken_spectre_with_glory_at_Hinlopen_strait,_Svalbard.jpg' },

  { nom: 'Arc lunaire',
    dit: "C'est la lune qui l'éclaire. Il est si pâle qu'on le voit blanc.",
    lieu: 'mont Tsubakuro, Nagano, Japon', lon: 137.71, lat: 36.41,
    auteur: 'Kouji Ohnishi/IAU OAE', licence: 'CC BY 4.0', fichier: 'lunaire.jpg',
    lien: 'https://www.astro4edu.org/resources/media/fl18Jg68qV87/' },

  { nom: 'Arc par réflexion',
    dit: "Le soleil brille deux fois, dans le ciel et dans l'eau. Chacun fait son arc.",
    lieu: 'fleuve Mackenzie, Territoires du Nord-Ouest, Canada', date: '7 août 2012', lon: -125.6, lat: 64.9,
    auteur: 'Anthony DeLorenzo', licence: 'CC BY 2.0', fichier: 'reflexion.jpg',
    lien: 'https://commons.wikimedia.org/wiki/File:Triple_Rainbow_(7788896284).jpg' },

  { nom: 'Arc entier',
    dit: "Un arc-en-ciel est un cercle. D'habitude, le sol en cache le bas.",
    lieu: 'Illinois, États-Unis', date: '29 juillet 2012', lon: -89.057, lat: 41.88,
    auteur: 'Steve Kaufman', licence: 'CC BY-SA 3.0', fichier: 'entier.jpg', cadre: 0.15, haut: 0.24,
    lien: 'https://commons.wikimedia.org/wiki/File:Circular_rainbow.jpg' },

  { lieu: 'Belfort, France', date: '3 août 2014', lon: 6.847, lat: 47.652,
    auteur: 'Thomas Bresson', licence: 'CC BY 3.0', fichier: 'belfort.jpg', droite: true,
    lien: 'https://commons.wikimedia.org/wiki/File:2014-08-03_20-51-01_arc-en-ciel-belfort.jpg' },

  { lieu: 'Capvern, Hautes-Pyrénées, France', date: '11 mai 2023', lon: 0.318, lat: 43.102,
    auteur: 'René Hourdry', licence: 'CC BY-SA 4.0', fichier: 'capvern.jpg',
    lien: 'https://commons.wikimedia.org/wiki/File:Arc-en-Ciel_-_Pyrénées10.jpg' },

  { lieu: 'Kilimandjaro, Tanzanie', date: '29 décembre 2016', lon: 37.329, lat: -3.095,
    auteur: 'KpokeJlJla', licence: 'CC BY-SA 4.0', fichier: 'kilimandjaro.jpg', cadre: 1,
    lien: 'https://commons.wikimedia.org/wiki/File:Rainbow_and_Barranco_wall,_Barranco_camp,_Kilimanjaro_region,_Tanzania.jpg' },

  { lieu: 'Lac Rara, Népal', date: '7 septembre 2017', lon: 82.09, lat: 29.53,
    auteur: 'Chandra Chakradhar', licence: 'CC BY-SA 4.0', fichier: 'rara.jpg',
    lien: 'https://commons.wikimedia.org/wiki/File:Rainbow_on_Rara_Lake.jpg' },

  { lieu: 'Bondi, Sydney, Australie', date: '31 mai 2017', lon: 151.276, lat: -33.891,
    auteur: 'Mindtravelfitness', licence: 'CC BY-SA 4.0', fichier: 'bondi.jpg',
    lien: 'https://commons.wikimedia.org/wiki/File:Rainbow_in_Bondi_Beach.jpg' },

  { lieu: 'Port-Vila, Vanuatu', date: '11 mai 2010', lon: 168.316, lat: -17.738,
    auteur: 'eGuide Travel', licence: 'CC BY 2.0', fichier: 'port-vila.jpg',
    lien: 'https://commons.wikimedia.org/wiki/File:Vanuatu_(5780707771).jpg' },

  { lieu: 'Bariloche, Argentine', date: '16 février 2017', lon: -71.522, lat: -41.072,
    auteur: 'Thomas Woodtli', licence: 'CC BY-SA 2.0', fichier: 'bariloche.jpg', cadre: 1,
    lien: 'https://commons.wikimedia.org/wiki/File:Rainbow_in_Bariloche.jpg' },

  { lieu: 'Iquitos, Pérou', date: '27 février 2025', lon: -73.25, lat: -3.75,
    auteur: 'Xlanu', licence: 'CC BY-SA 4.0', fichier: 'iquitos.jpg', cadre: 1,
    lien: 'https://commons.wikimedia.org/wiki/File:Estacion_de_lluvias,_Iquitos.jpg' },

  { lieu: 'San José, Californie, États-Unis', date: '11 mai 2020', lon: -121.845, lat: 37.256,
    auteur: 'Elf', licence: 'CC BY-SA 4.0', fichier: 'san-jose.jpg',
    lien: 'https://commons.wikimedia.org/wiki/File:Twinned_rainbow_before_sunset_San_Jose,_May_2020.jpg' },
];

export const PHOTOS = LISTE.map(p => ({ ...p, v: geoVec(p.lon, p.lat) }));
