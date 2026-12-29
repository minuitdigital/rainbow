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
//    haut         photo verticale : l'étiquette en haut, l'arc étant en bas
// =========================================================================

import { geoVec } from './projection.js';

const LISTE = [
];

export const PHOTOS = LISTE.map(p => ({ ...p, v: geoVec(p.lon, p.lat) }));
