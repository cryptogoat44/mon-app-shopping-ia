// PIÈCES JAMAIS NOTÉES DANS LES STATISTIQUES — liste que le fondateur peut modifier lui-même.
//
// À quoi elle sert : une pièce peut dire quelque chose de très intime sur une
// personne (une grossesse, une religion, un handicap, une opération). Quand le
// titre de la boutique, son adresse ou sa marque contient un de ces mots, les
// statistiques sur les pièces (lib/usageStats/) n'écrivent RIEN : pas même
// « une recherche ce jour-là ». Avis de l'avocat du 30 décembre 2026, point 16 :
// « Doute = rien ». Mieux vaut un mot de trop : la pièce manque aux tendances,
// c'est tout.
//
// La lingerie, les maillots et les collants sont déjà reconnus par le filtre de
// l'essayage (lib/tryon/intimateWear.ts) : ne pas les recopier ici.
//
// Comment ajouter un mot : entre guillemets droits, suivi d'une virgule.
// - Les accents, les majuscules, les tirets et le pluriel ne comptent pas :
//   « Nouveau-né » reconnaît « NOUVEAU NÉS ».
// - Plusieurs mots : ils doivent se suivre (« fauteuil roulant »).
// - Évitez un mot qui a un autre sens courant en mode (« voile » de coton,
//   sac « cross » body) : ajoutez plutôt deux mots (« voile islamique »).
// Une marque : son nom. Elle est aussi reconnue dans l'adresse de la boutique.
// Une ligne qui commence par // est une note : elle ne compte pas.
// Les tests (tests/piecesJamaisNotees.test.ts) vérifient l'écriture.

export interface ThemeJamaisNote {
  mots: readonly string[];
  marques: readonly string[];
}

export const PIECES_JAMAIS_NOTEES: Readonly<Record<string, ThemeJamaisNote>> = {
  "Grossesse, naissance, allaitement": {
    mots: [
      // Français
      "maternité", "grossesse", "enceinte", "prénatal", "postnatal", "post-partum", "postpartum", "accouchement", "naissance", "nouveau-né", "nourrisson", "layette", "bébé",
      "future maman", "future mère", "maman", "jeune mère", "allaitement", "allaiter", "allaitant", "allaitante", "tire-lait", "portage", "fausse couche", "PMA", "FIV",
      // Anglais
      "maternity", "pregnancy", "pregnant", "mama", "mum to be", "mom to be", "mother to be", "expecting", "nursing", "breastfeeding", "breast feeding", "breast pump", "lactation",
      "bump", "newborn", "new born", "infant", "baby", "babywearing", "IVF", "miscarriage",
      // Autres langues des boutiques
      "premaman", "maternità", "gravidanza", "allattamento", "embarazo", "embarazada", "lactancia", "premamá", "umstandsmode", "umstands", "schwanger", "schwangerschaft", "stillmode", "stillkleid", "zwangerschap",
    ],
    marques: [
      "Envie de Fraise", "Séraphine", "Isabella Oliver", "Boob Design", "Mamalicious", "Mama Licious", "Cache Cœur", "Noppies", "Attesa", "Ripe Maternity", "Hatch Collection", "Motherhood",
      "PinkBlush", "Kindred Bravely", "Bravado Designs", "Medela", "Elvie", "Vertbaudet", "JoJo Maman Bébé", "Tajinebanane", "Milker", "Love Radius", "Ergobaby", "Natalys",
    ],
  },
  "Vêtement ou signe religieux": {
    mots: [
      // Islam
      "hijab", "khimar", "jilbab", "djilbab", "abaya", "niqab", "burqa", "burka", "burkini", "tchador", "chador", "sitar", "qamis", "kamis", "djellaba", "jellaba", "gandoura", "thobe", "kufi",
      "voile islamique", "foulard islamique", "voile musulman", "sous-voile", "bonnet tube", "islam", "islamique", "islamic", "musulman", "musulmane", "muslim", "ramadan", "eid", "omra", "hajj", "tapis de prière", "allah",
      "main de Fatma", "main de Fatima", "hand of Fatima", "hamsa", "khamsa", "mode pudique", "pudique", "modest", "modestwear", "modesty", "kopftuch",
      // Judaïsme
      "kippa", "kippah", "yarmulke", "tallit", "talit", "tsitsit", "tzitzit", "tefilin", "tefillin", "mezouza", "mezuzah", "étoile de David", "star of David", "magen David", "tichel", "bar mitzvah", "bat mitzvah", "juif", "juive", "jewish", "casher", "kosher",
      // Christianisme
      "communion", "baptême", "baptism", "christening", "soutane", "cassock", "clergé", "clergy", "clergyman", "prêtre", "priest", "aube de messe", "chasuble liturgique", "liturgique", "liturgical", "crucifix", "croix", "chapelet", "rosaire", "rosary",
      "cross necklace", "cross pendant", "cross earring", "cross bracelet", "cross chain", "cross charm", "médaille religieuse", "médaille miraculeuse", "vierge Marie", "virgin Mary", "Jésus", "catholique", "catholic", "scapulaire",
      // Autres, et mots généraux
      "religieux", "religieuse", "religious", "religion", "prière", "prayer", "turban", "kirpan", "sikh", "bouddha", "bouddhiste", "buddha", "buddhist", "hindou", "hindu", "ganesh",
    ],
    marques: ["Modanisa", "Haute Hijab", "Aab", "Inayah", "Shukr", "Sefamerve", "Al Moultazimoun", "Louella", "Verona Collection", "Veiled Collection", "Niswa Fashion", "East Essence", "Al-Haramayn", "ModLi"],
  },
  "Handicap, santé, après une opération": {
    mots: [
      // Français
      "handicap", "handicapé", "handicapée", "PMR", "mobilité réduite", "fauteuil roulant", "vêtement adapté", "adapté", "adaptée", "adaptatif", "adaptative", "déambulateur", "béquille", "canne de marche", "orthèse", "orthopédie", "orthopédique",
      "prothèse", "amputé", "attelle", "minerve", "lombaire", "genouillère", "chevillère", "contention", "compression", "varices", "lymphœdème", "stomie", "colostomie",
      "incontinence", "protection urinaire", "mastectomie", "chimio", "chimiothérapie", "cancer", "alopécie", "perruque", "post-opératoire", "postopératoire", "post-op", "postop", "opération", "chirurgie", "chirurgical", "liposuccion", "cicatrice",
      "hôpital", "hospitalier", "médical", "médicale", "médicaux", "thérapeutique", "diabétique", "diabète", "malentendant", "appareil auditif", "malvoyant", "autisme", "Alzheimer", "Parkinson", "sclérose", "eczéma", "psoriasis", "binder",
      // Anglais
      "adaptive", "disability", "disabled", "wheelchair", "crutch", "walking stick", "orthosis", "orthotic", "orthopedic", "orthopaedic", "prosthesis", "prosthetic", "amputee", "splint",
      "knee brace", "back brace", "ankle brace", "wrist brace", "neck brace", "lumbar", "varicose", "lymphedema", "ostomy", "stoma", "colostomy", "incontinent", "mastectomy", "chemo", "chemotherapy", "alopecia", "wig",
      "postoperative", "post operative", "post surgery", "post surgical", "surgery", "surgical", "liposuction", "faja", "hospital", "medical", "therapeutic", "diabetic", "hearing aid", "autism", "sensory", "dementia", "easy dressing",
    ],
    marques: [
      "IZ Adaptive", "Silverts", "Buck & Buck", "Constant & Zoé", "Constant et Zoé", "Selfia", "Friendly Shoes", "Billy Footwear", "So Yes", "Facil'en fil", "Amoena", "Anita", "AnaOno", "Medi", "Sigvaris", "Thuasne", "Jobst", "Juzo", "Bauerfeind",
      "Radiante", "Gibaud", "Donjoy", "Solidea", "Lipoelastic", "Marena", "Leonisa", "Confitex", "TENA", "Dr. Comfort",
    ],
  },
  "Lingerie (en plus du filtre de l'essayage)": {
    mots: ["soutien", "sexe", "adult toy", "BDSM", "latex", "menstruel", "menstruelle", "period underwear", "règles", "tampon"],
    marques: [
      "Etam", "Oysho", "Undiz", "Aubade", "Chantelle", "Simone Pérèle", "Lise Charmel", "Princesse tam tam", "Ysé", "Le Slip Français", "Darjeeling", "Calzedonia", "Intimissimi", "Tezenis", "Triumph", "Sloggi", "Dim", "Wolford",
      "Spanx", "Skims", "Bluebella", "La Perla", "Agent Provocateur", "Victoria's Secret", "Savage X Fenty", "Hunkemöller", "Wacoal", "Fantasie", "Freya", "Panache", "Cosabella", "Hanky Panky", "ThirdLove", "Cuup", "Livy", "Maison Lejaby", "Passionata",
      "Sans Complexe", "Playtex", "Wonderbra", "Honey Birdette", "Fleur du Mal", "Modibodi", "Thinx", "Fempo", "Réjeanne", "Sisters Republic",
    ],
  },
};
