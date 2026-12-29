// =========================================================================
//  LES LIEUX DE CROYANCE
//
//  La liste validée par l'auteur, une légende à la fois (LEGENDES.md), mot
//  pour mot. Une faute vue se signale, elle ne se corrige pas ici.
//
//  Le bouton LÉGENDES donne leur chiffre, le même pour tous (sky.js).
//
//  Chaque entrée :
//    nom      ce qui s'affiche quand on s'approche
//    dit      la croyance : qui croit, quoi, et où
//    lon lat  le centre — approximatif, une croyance n'a pas de coordonnée
//    src      D'OÙ ÇA VIENT — voir ci-dessous
//
// -------------------------------------------------------------------------
//  LA SOURCE EST UN CHAMP OBLIGATOIRE, et `null` est une réponse.
//
//  Citer une croyance sans dire d'où elle vient, sur un mur, sous un nom
//  propre, c'est de l'appropriation avec une jolie police. La pièce affiche
//  donc la provenance de chaque phrase, et quand il n'y en a pas, elle
//  l'écrit : « (sans source) ». Un point dont on ne sait pas d'où il
//  vient reste sur la carte — mais il le dit.
//
//    src: { qui: '…', url: '…' }   une référence qu'on peut ouvrir
//    src: null                      rien de vérifié à ce jour
//
//  `qui` nomme l'institution ou l'ouvrage, pas la page : c'est ce qui se
//  lit dans la boîte, et c'est ce qui engage.
//
//  ATTENTION : une source atteste le NOM et l'existence de la tradition.
//  Elle n'atteste pas forcément la phrase telle qu'elle est écrite ici —
//  voir LEGENDES.md, qui tient le détail de ce qui a été vérifié et de ce
//  qui ne l'a pas été.
// =========================================================================

export const LEGENDS = [

  // -------------------------------------------------------------- Europe
  { nom: 'Connemara', lon: -9.6, lat: 53.5,
    dit: "Au pied de l'arc, le chaudron d'or du leprechaun.",
    src: null },

  { nom: 'Bifröst', lon: 9.0, lat: 61.5,
    dit: "Les dieux ont bâti ce pont entre la terre et le ciel. Le rouge de l'arc est du feu : sans lui, les géants monteraient chez eux.",
    src: { qui: 'Snorri Sturluson, Edda, XIIIᵉ siècle',
           url: 'https://mythopedia.com/library/prose-edda-brodeur-1916/gylfaginning/' } },

  { nom: 'Delphes', lon: 22.5, lat: 38.5,
    dit: "Iris, messagère des dieux, descend par l'arc.",
    src: { qui: 'Encyclopædia Britannica',
           url: 'https://www.britannica.com/topic/Iris-Greek-mythology' } },

  { nom: 'Kalevala', lon: 26.0, lat: 62.5,
    dit: "La fille du pays du Nord est assise sur l'arc et tisse une étoffe d'or et d'argent. Le vieux Väinämöinen l'entend tisser et lève les yeux.",
    src: { qui: 'Le Kalevala, chant VIII',
           url: 'https://en.wikisource.org/wiki/The_Kalevala/Rune_VIII' } },

  { nom: 'Plaine slave', lon: 26.0, lat: 51.0,
    dit: "L'arc boit l'eau des rivières et la rend en pluie.",
    src: null },

  { nom: 'Lannion', lon: -3.46, lat: 48.73,
    dit: 'Les paysans disent à quel étang le serpent vient boire.',
    src: { qui: 'Paul Sébillot, Le Folk-lore de France, t. I, 1904',
           url: 'https://archive.org/details/lefolkloredefran01sbuoft' } },

  { nom: 'Haute-Loire', lon: 3.88, lat: 45.05,
    dit: 'Qui passe dessous change de sexe.',
    src: { qui: 'Paul Sébillot, Le Folk-lore de France, t. I, 1904',
           url: 'https://archive.org/details/lefolkloredefran01sbuoft' } },

  { nom: 'Vosges', lon: 6.9, lat: 48.1,
    dit: "Un panier glissé sous son pilier remonte plein d'or.",
    src: { qui: 'Paul Sébillot, Le Folk-lore de France, t. I, 1904',
           url: 'https://archive.org/details/lefolkloredefran01sbuoft' } },

  // ---------------------------------------------------------------- Asie
  { nom: 'Ararat', lon: 44.3, lat: 39.7,
    dit: "Après le déluge, Dieu pose son arc dans les nuages : il ne noiera plus la terre. L'arche de Noé s'était arrêtée sur ces montagnes.",
    src: { qui: 'Genèse 8, 4 et 9, 13',
           url: 'https://bible.com/bible/131/GEN.9.12-13' } },

  { nom: 'Indradhanush', lon: 78.0, lat: 25.0,
    dit: "L'arc-en-ciel est l'arc du dieu Indra. S'il paraît sans pluie, la pluie vient. S'il paraît sous la pluie, elle va cesser.",
    src: { qui: 'Varāhamihira, Brihat Samhita, VIᵉ siècle',
           url: 'https://www.wisdomlib.org/hinduism/book/brihat-samhita/d/doc229180.html' } },

  { nom: 'Nüwa', lon: 112.0, lat: 34.0,
    dit: "Le ciel s'était rompu : la déesse Nüwa le répare avec des pierres de cinq couleurs. Elle les a fondues ensemble pour boucher le trou.",
    src: { qui: 'USC Digital Folklore Archives',
           url: 'https://folklore.usc.edu/nuwa-repairs-heaven/' } },

  { nom: 'Ame-no-ukihashi', lon: 137.0, lat: 36.0,
    dit: "Deux dieux se tiennent sur le pont flottant du ciel, que certains croient être l'arc-en-ciel. De là, Izanagi et Izanami remuent la mer avec une lance, et la première île se forme.",
    src: { qui: 'Nihongi, 720, traduit par W. G. Aston',
           url: 'https://en.wikisource.org/wiki/Nihongi/Book_I' } },

  { nom: 'Pays karen', lon: 97.6, lat: 16.9,
    dit: "L'arc a dévoré quelqu'un, il descend boire. Les parents disent aux enfants de ne plus jouer.",
    src: { qui: 'F. Mason, 1865, cité par E. B. Tylor, Primitive Culture, 1871',
           url: 'https://www.gutenberg.org/files/70458/70458-h/70458-h.htm' } },

  // ------------------------------------------------------------- Afrique
  { nom: 'Aido-Hwedo', lon: 2.3, lat: 7.0,
    dit: "Le serpent arc-en-ciel s'enroule autour du monde et le tient en place. Quand il tourne, les astres bougent. On le voit dans l'arc, et dans les reflets de l'eau.",
    src: { qui: 'Oxford Reference',
           url: 'https://www.oxfordreference.com/display/10.1093/oi/authority.20110803095357396' } },

  { nom: 'Oshumare', lon: 4.5, lat: 7.6,
    dit: 'Le serpent qui relie le ciel à la terre.',
    src: null },

  { nom: 'Drakensberg', lon: 29.5, lat: -29.0,
    dit: "Chez les Zoulous, on dit qu'un serpent vit avec l'arc. Quand l'arc touche la terre, il boit dans une mare. On a peur de s'y laver : il attrape celui qui entre.",
    src: { qui: 'E. B. Tylor, Primitive Culture, 1871',
           url: 'https://www.gutenberg.org/files/70458/70458-h/70458-h.htm' } },

  // ------------------------------------------------------------- Océanie
  { nom: "Terre d'Arnhem", lon: 133.5, lat: -12.5,
    dit: 'Ngalyod, le Serpent Arc-en-ciel, creuse sous la terre et la transforme.',
    src: { qui: 'Australian National Maritime Museum',
           url: 'https://collections.sea.museum/objects/11704/ngalyod-rainbow-serpent-from-kururrkkurduk' } },

  { nom: 'Aotearoa', lon: 175.5, lat: -39.0,
    dit: "Uenuku, Kahukura, Haere : l'arc a plusieurs noms, et c'est un dieu courbé.",
    src: { qui: 'Te Ara, encyclopédie de Nouvelle-Zélande',
           url: 'https://teara.govt.nz/en/tawhirimatea-the-weather/page-6' } },

  { nom: 'Mānoa', lon: -157.8, lat: 21.3,
    dit: 'Le vent et la pluie de la vallée se sont mariés : les arcs-en-ciel sont leur héritage. Leur fille, Kahalaopuna, était la plus belle femme de son temps.',
    src: { qui: 'David Kalākaua, The Legends and Myths of Hawaii, 1888',
           url: 'https://manoaheritagecenter.org/?p=1919' } },

  // ----------------------------------------------------------- Amériques
  { nom: 'Dinétah', lon: -110.0, lat: 36.0,
    dit: "L'arc-en-ciel porte les Êtres saints.",
    src: null },

  { nom: 'Cusco', lon: -72.0, lat: -13.5,
    dit: "Devant l'arc, les Incas fermaient la bouche et mettaient la main devant : il gâtait les dents. Au temple du Soleil, une salle couverte d'or lui était consacrée.",
    src: { qui: 'Inca Garcilaso de la Vega, Commentaires royaux, 1609',
           url: 'https://www.biblioteca-antologica.org/es/wp-content/uploads/2018/06/GARCILASO-EL-INCA-Comentarios-reales-I-Parte.pdf' } },

  { nom: 'Pays yanesha', lon: -75.4, lat: -10.6,
    dit: "Les Yanesha appellent l'arc-en-ciel « notre sœur ». Ses esprits marchent quand il fait soleil et pluie à la fois. Ils rendent la peau malade.",
    src: { qui: 'C. Valadeau et G. Bourdy, IRD Éditions, 2015',
           url: 'https://www.editions.ird.fr/open_access_download/498/146' } },

  { nom: 'Wallmapu', lon: -71.5, lat: -38.5,
    dit: "Relmu, l'arc-en-ciel, est l'esprit de l'eau qui se montre un instant. Il se lève d'une rivière de la terre et va se poser sur une rivière du ciel.",
    src: { qui: 'M. Ulloa et P. Medina, Diccionario de saberes sobre la naturaleza del pueblo Mapuche',
           url: 'https://cdnc.heyzine.com/flip-book/pdf/c53115a91fce80e9c30142fa68a762f2b05891da-1.pdf' } },
];
