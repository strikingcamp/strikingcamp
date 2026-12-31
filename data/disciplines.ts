export type DisciplineKind =
  | "main_discipline"
  | "specific_program"
  | "private_prestation";

export interface DisciplineSection {
  title: string;
  badge?: string;
  description: string;
  points?: string[];
}

export interface DisciplineDetail {
  slug: string;
  kind: DisciplineKind;
  title: string;
  h1: string;
  subtitle: string;
  category: string;
  audienceTag?: string;
  image: string;
  alt: string;
  shortDescription: string;
  intro: string[];
  sections: DisciplineSection[];
  highlights: string[];
  metaTitle: string;
  metaDescription: string;
  preselectedDiscipline: string;
}

export const disciplinesData: Record<string, DisciplineDetail> = {
  "kick-boxing": {
    slug: "kick-boxing",
    kind: "main_discipline",
    title: "KICK BOXING",
    h1: "Kick Boxing",
    subtitle:
      "Trois influences. Une méthode. Un enseignement structuré pour adultes, enfants et femmes.",
    category: "Discipline Principale",
    audienceTag: "Adultes · Enfants (Kid Boxing) · Femmes (Lady Striking)",
    image: "/kickboxing.jpg",
    alt: "Entraînement de Kick Boxing à Marseille - Striking Camp",
    shortDescription:
      "Notre méthode de Kick Boxing s'appuie sur trois influences techniques : le Dutch Style, le Soviet Style et le style japonais. Disponible en cours collectifs (adultes, enfants, femmes) et en coaching individuel.",
    intro: [
      "Au Striking Camp, le Kick Boxing est l'une de nos trois disciplines principales aux côtés de la Boxe Thaï et de la Boxe Anglaise. Notre méthode s'appuie sur trois influences techniques complémentaires : le Dutch Style, le Soviet Style et le style japonais.",
      "Accessible à tous les publics — adultes mixtes en cours collectifs, enfants et parents via notre programme Kid Boxing et femmes via notre programme Lady Striking — notre enseignement privilégie les fondamentaux, la maîtrise technique, la fluidité des enchaînements et la progression de chacun.",
    ],
    sections: [
      {
        title: "DUTCH STYLE",
        badge: "Pression & Combinaisons",
        description:
          "Une approche axée sur les combinaisons poings-jambes, le travail offensif, la pression et les transitions entre défense et attaque :",
        points: [
          "Combinaisons poings-jambes dynamiques",
          "Enchaînements au sac de frappe et aux paos",
          "Gestion de la pression offensive continue",
          "Transitions directes entre défense et contre-attaque",
        ],
      },
      {
        title: "SOVIET STYLE",
        badge: "Déplacements & Précision",
        description:
          "Une approche mettant l'accent sur les fondamentaux, l'équilibre, les déplacements, la précision et la construction des attaques :",
        points: [
          "Garde hermétique, alignement et équilibre",
          "Déplacements vifs et gestion millimétrée de la distance",
          "Précision des frappes directes",
          "Construction méthodique des attaques et contre-attaques",
        ],
      },
      {
        title: "STYLE JAPONAIS",
        badge: "Timing & Explosivité",
        description:
          "Une approche axée sur le timing, la coordination entre les poings et les jambes, l'explosivité et la variété des actions techniques :",
        points: [
          "Coordination fluide entre poings et jambes",
          "Sens du timing et déclenchement rapide des attaques",
          "Explosivité du geste et précision d'impact",
          "Transitions vives entre attaque et défense",
        ],
      },
    ],
    highlights: [
      "Dutch Style (combinaisons)",
      "Soviet Style (déplacements)",
      "Style japonais (timing)",
      "Adultes, Enfants & Femmes",
    ],
    metaTitle: "Cours de Kick Boxing à Marseille 13010",
    metaDescription:
      "Découvrez les cours collectifs et individuels de Kick Boxing au Striking Camp Marseille (13010) pour adultes, enfants (Kid Boxing) et femmes (Lady Striking) : Dutch Style, Soviet Style et style japonais.",
    preselectedDiscipline: "Kick Boxing",
  },

  "boxe-thai": {
    slug: "boxe-thai",
    kind: "main_discipline",
    title: "BOXE THAÏ",
    h1: "Boxe Thaï",
    subtitle:
      "L'art des 8 membres : poings, pieds, genoux, coudes et maîtrise du corps-à-corps, en cours collectifs et coaching individuel.",
    category: "Discipline Principale",
    audienceTag: "Adultes · Cours collectifs & Coaching individuel",
    image: "/muaythai.jpg",
    alt: "Cours de Boxe Thaï et Muay Thaï à Marseille 10e - Striking Camp",
    shortDescription:
      "Discipline complète utilisant les poings, pieds, genoux, coudes et le clinch (corps-à-corps). Enseignée en cours collectifs adultes pour tous les niveaux et en coaching individuel.",
    intro: [
      "La Boxe Thaïlandaise (Muay Thaï) est l'une des trois disciplines principales du Striking Camp aux côtés du Kick Boxing et de la Boxe Anglaise. Art martial complet et authentique, elle développe un arsenal riche associant percussions aux 8 membres et contrôle au corps-à-corps (clinch).",
      "Au Striking Camp à Marseille (13010), nous enseignons une Boxe Thaï technique, progressive et respectueuse de l'intégrité de chacun, ouverte aux adultes en cours collectifs et en coaching individuel, du débutant au confirmé.",
    ],
    sections: [
      {
        title: "FONDAMENTAUX",
        badge: "Arsenal Complet",
        description:
          "L'apprentissage des frappes spécifiques du Muay Thaï et de l'équilibre traditionnel :",
        points: [
          "Posture thaï, répartition du poids et stabilité sur la jambe arrière",
          "Garde haute adaptée aux frappes de coudes et aux saisies",
          "Déplacements rythmés et gestion des distances courtes, moyennes et longues",
          "Frappes de poings précises et coups de tibia puissants (roundhouse kicks)",
          "Techniques de coups de genoux (directs, sautés, latéraux)",
          "Techniques de coudes (circulaires, descendants, piquants)",
          "Bases du clinch : saisies à la nuque, contrôle du haut du corps et déséquilibres",
        ],
      },
      {
        title: "DRILLS",
        badge: "Paos & Répétitions",
        description: "L'art de la répétition technique aux paos traditionnels :",
        points: [
          "Travail aux paos thaï pour perfectionner l'impact du tibia et des genoux",
          "Drills combinés poings-coudes et liaisons percussions-saisies",
          "Répétitions techniques avec partenaire pour intégrer les parades et blocages",
          "Ateliers au sac lourd pour renforcer la résistance et la puissance de frappe",
          "Enchaînements avec changements de niveaux et travail de pressing",
        ],
      },
      {
        title: "SPARRING GUIDÉ",
        badge: "Clinch & Maîtrise",
        description:
          "Une mise en pratique progressive de l'ensemble des armes du Muay Thaï :",
        points: [
          "Opposition contrôlée avec protections adéquates",
          "Attention particulière portée à la gestion du timing et de la distance",
          "Mises en situation spécifiques de corps-à-corps (clinch et sorties de saisie)",
          "Encadrement vigilant du coach pour assurer la sécurité de tous les partenaires",
        ],
      },
    ],
    highlights: [
      "Art des 8 membres",
      "Genoux & Coudes",
      "Clinch & Saisies",
      "Paos thaïlandais authentiques",
    ],
    metaTitle: "Cours de Boxe Thaï (Muay Thaï) à Marseille 13010",
    metaDescription:
      "Cours collectifs et individuels de Boxe Thaï à Marseille au Striking Camp (13010) : poings, pieds, coudes, genoux, clinch et paos thaïlandais encadrés par le coach Mahfoud.",
    preselectedDiscipline: "Boxe Thaï",
  },

  "kid-boxing": {
    slug: "kid-boxing",
    kind: "specific_program",
    title: "KID BOXING",
    h1: "Kid Boxing",
    subtitle: "Parent & Kid Boxing",
    category: "Programme Parent & Enfant",
    audienceTag: "Parent & Kid Boxing",
    image: "/kickboxing.jpg",
    alt: "KID BOXING — Parent & Kid Boxing à Marseille - Striking Camp",
    shortDescription:
      "Un programme de Kick Boxing dédié aux enfants et aux parents pour développer la motricité, la coordination, la confiance en soi et le plaisir de pratiquer ensemble.",
    intro: [
      "KID BOXING — Parent & Kid Boxing est une activité sportive et éducative qui permet aux parents et à leurs enfants de partager des moments privilégiés à travers la pratique du Kick Boxing, des jeux et des exercices en binôme.",
      "L'objectif principal est de renforcer les liens familiaux, développer la complicité et créer un espace où l'enfant peut évoluer aux côtés de son parent dans un environnement bienveillant et sécurisant.",
    ],
    sections: [
      {
        title: "DÉCOUVERTE DU KICK BOXING",
        badge: "Apprentissage Progressif",
        description:
          "Découvrir ensemble les bases du Kick Boxing à travers des exercices adaptés et progressifs.",
      },
      {
        title: "MOTRICITÉ ET COORDINATION",
        badge: "Équilibre & Éveil",
        description:
          "Développer l'équilibre, la coordination et les capacités motrices à travers des activités ludiques.",
      },
      {
        title: "CONFIANCE ET GESTION DE L'ESPACE",
        badge: "Maîtrise & Respect",
        description:
          "Apprendre à évoluer dans un environnement collectif, à maîtriser ses mouvements et à respecter son partenaire.",
      },
      {
        title: "COOPÉRATION ET ENTRAIDE",
        badge: "En Binôme",
        description:
          "Réaliser des exercices à deux, s'encourager et apprendre à avancer ensemble.",
      },
      {
        title: "JEUX ÉDUCATIFS ET DÉFIS EN BINÔME",
        badge: "Complicité & Plaisir",
        description:
          "Intégrer les apprentissages sportifs dans des jeux qui favorisent la complicité, le plaisir et la progression commune.",
      },
    ],
    highlights: [
      "Programme Parent & Enfant",
      "Mercredi 11h00 – 12h30 & Samedi 15h00 – 16h30",
      "Hors vacances scolaires",
      "268 avenue de la Capelette, 13010 Marseille",
    ],
    metaTitle: "KID BOXING — Parent & Kid Boxing à Marseille 13010",
    metaDescription:
      "KID BOXING — Parent & Kid Boxing à Marseille (13010) au Striking Camp : une activité sportive et éducative parent-enfant autour du Kick Boxing, des jeux et des exercices en binôme pour renforcer la complicité et la confiance.",
    preselectedDiscipline: "Kick Boxing",
  },

  "lady-striking": {
    slug: "lady-striking",
    kind: "specific_program",
    title: "LADY STRIKING",
    h1: "Lady Striking",
    subtitle:
      "Programme spécifique 100 % féminin associé au Kick Boxing : technique, cardio combat et confiance en soi.",
    category: "Programme 100 % Femmes · Kick Boxing",
    audienceTag: "Réservé aux femmes · Tous niveaux",
    image: "/fille.jpg",
    alt: "Programme Lady Striking 100% Femmes à Marseille - Striking Camp",
    shortDescription:
      "Programme spécifique 100 % féminin associé au Kick Boxing, accessible à toutes pour apprendre les gestes justes, se défouler au sac, renforcer sa condition physique et gagner en assurance.",
    intro: [
      "Le programme Lady Striking est un programme spécifique 100 % féminin rattaché à notre offre Kick Boxing, conçu pour découvrir et maîtriser les sports de percussion dans un environnement motivant, stimulant et bienveillant.",
      "Nos séances collectives dédiées aux femmes combinent apprentissage technique pieds-poings, travail au sac de frappe, renforcement musculaire et dépassement de soi, sans aucun prérequis sportif nécessaire.",
    ],
    sections: [
      {
        title: "FONDAMENTAUX",
        badge: "Apprentissage Sans Prérequis",
        description:
          "L'apprentissage progressif des gestes justes pour pratiquer en toute sécurité :",
        points: [
          "Posture stable, équilibre et acquisition des bons réflexes de garde",
          "Apprentissage des trajectoires de frappe : directs, crochets, coups de pied de base",
          "Travail du footwork, des déplacements et du transfert d'énergie",
          "Gestion de la distance et repérage dans l'espace",
          "Développement de la coordination générale et du gainage postural",
        ],
      },
      {
        title: "DRILLS",
        badge: "Défoulement & Cardio",
        description:
          "Des sessions dynamiques pour dépenser un maximum d'énergie et progresser techniquement :",
        points: [
          "Enchaînements rythmés au sac de frappe pour relâcher le stress et brûler des calories",
          "Travail de précision et de timing aux paos et pattes d'ours avec le coach et entre partenaires",
          "Répétitions techniques guidées pour affiner la vitesse et la fluidité",
          "Intervalles de cardio combat pour sculpter l'endurance et le tonus musculaire",
          "Ambiance d'entraide, de bienveillance et de motivation collective",
        ],
      },
      {
        title: "SPARRING GUIDÉ",
        badge: "Optionnel & Progressif",
        description:
          "Une mise en pratique encadrée pour celles qui souhaitent tester leurs réflexes :",
        points: [
          "Mise en opposition progressive, à la touche légère et strictement contrôlée",
          "Exercice non obligatoire, réservé aux pratiquantes qui le désirent selon le format de séance",
          "Cadre sécurisant sous la supervision constante du coach",
          "Développement de la confiance en soi, de la réactivité et du sang-froid",
        ],
      },
    ],
    highlights: [
      "Programme 100 % réservé aux femmes",
      "Accessible dans la formule Essentiel",
      "Technique Kick Boxing & Cardio",
      "Défoulement & Confiance en soi",
    ],
    metaTitle: "Programme Lady Striking 100% Femmes à Marseille (13010)",
    metaDescription:
      "Programme Lady Striking 100% femmes à Marseille au Striking Camp (associé au Kick Boxing, accessible dans la formule Essentiel) : technique, cardio, sac de frappe et confiance en soi.",
    preselectedDiscipline: "Lady Striking",
  },

  "boxe-anglaise": {
    slug: "boxe-anglaise",
    kind: "main_discipline",
    title: "BOXE ANGLAISE",
    h1: "Boxe Anglaise",
    subtitle:
      "Le noble art au Striking Camp : précision des poings, science des esquives, déplacements et maîtrise du timing. Accessible aux adultes en cours collectifs et en coaching individuel.",
    category: "Discipline Principale",
    audienceTag: "Adultes · Cours collectifs & Coaching individuel",
    image: "/boxe.webp",
    alt: "Cours de Boxe Anglaise à Marseille 13010 - Striking Camp",
    shortDescription:
      "Maîtrisez le noble art : technique de poings, garde, déplacements, esquives et travail aux pattes d'ours. Accessible aux adultes en cours collectifs et en coaching individuel.",
    intro: [
      "Au Striking Camp à Marseille (13010), la Boxe Anglaise fait partie de nos trois disciplines principales aux côtés du Kick Boxing et de la Boxe Thaï.",
      "Accessible aux adultes de tous niveaux en cours collectifs ainsi qu'en coaching individuel 1-on-1 avec le coach Mahfoud Mohamed, elle permet un travail précis sur les techniques de poings, les appuis, les esquives et le timing aux pattes d'ours.",
    ],
    sections: [
      {
        title: "FONDAMENTAUX DU NOBLE ART",
        badge: "Bases & Posture",
        description:
          "Un enseignement rigoureux pour maîtriser chaque détail de la gestuelle de la Boxe Anglaise :",
        points: [
          "Posture, garde hermétique et protection active du menton",
          "Footwork, pivots, changements d'angles et transferts de poids",
          "Maîtrise du jab (bras avant) pour contrôler la distance et cadrer",
          "Système défensif complet : esquives rotatives, axiales, blocages et parades",
        ],
      },
      {
        title: "LEÇONS AUX PATTES D'OURS & PRÉCISION",
        badge: "Timing & Vitesse",
        description:
          "Des ateliers ciblés pour automatiser les combinaisons et aiguiser le coup d'œil :",
        points: [
          "Enchaînements de poings (directs, crochets, uppercuts) corrigés en temps réel",
          "Travail intensif aux pattes d'ours en collectif et en coaching individuel",
          "Développement de la vitesse d'exécution, de l'explosivité et des contre-attaques",
          "Travail spécifique au sac lourd pour calibrer la puissance et le souffle",
        ],
      },
      {
        title: "COURS COLLECTIFS ADULTES & COACHING INDIVIDUEL",
        badge: "Tous Niveaux",
        description:
          "Une discipline accessible selon le format qui correspond à vos objectifs :",
        points: [
          "Cours collectifs adultes encadrés : progression technique structurée et dynamique du groupe",
          "Coaching individuel 1-on-1 sur rendez-vous avec le coach Mahfoud pour un suivi sur-mesure",
          "Compatible débutant complet comme pratiquant confirmé ou compétiteur",
          "Idéale seule ou en complément du Kick Boxing et de la Boxe Thaï",
        ],
      },
    ],
    highlights: [
      "Cours collectifs adultes",
      "Coaching individuel 1-on-1",
      "Footwork, esquives & précision",
      "Tous niveaux encadrés",
    ],
    metaTitle: "Cours de Boxe Anglaise à Marseille 13010",
    metaDescription:
      "Cours collectifs adultes et coaching individuel de Boxe Anglaise au Striking Camp Marseille (13010) : travail des poings, déplacements, esquives et pattes d'ours avec le coach Mahfoud.",
    preselectedDiscipline: "Boxe Anglaise",
  },
};

/** Les 3 disciplines principales de Striking Camp (accessibles aux adultes) */
export const mainDisciplinesList: DisciplineDetail[] = [
  disciplinesData["kick-boxing"],
  disciplinesData["boxe-thai"],
  disciplinesData["boxe-anglaise"],
];

/** Les 2 programmes spécifiques associés à l'offre Kick Boxing */
export const specificProgramsList: DisciplineDetail[] = [
  disciplinesData["kid-boxing"],
  disciplinesData["lady-striking"],
];

/**
 * Alias de compatibilité exposant les 2 disciplines principales.
 * Les programmes spécifiques sont exposés séparément dans `specificProgramsList`.
 */
export const publicDisciplineList: DisciplineDetail[] = mainDisciplinesList;

export function getDisciplineBySlug(slug: string): DisciplineDetail | undefined {
  return disciplinesData[slug];
}

export function getAllDisciplineSlugs(): string[] {
  return Object.keys(disciplinesData);
}
