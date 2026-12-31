import type { TrialSessionType } from "@/lib/trial-pricing";

export interface FormatSectionItem {
  title: string;
  badge?: string;
  description: string;
  points?: string[];
}

export interface FormatPrestationItem {
  title: string;
  badge: string;
  description: string;
  href?: string;
}

export interface FormatDetail {
  slug: string;
  title: string;
  h1: string;
  subtitle: string;
  category: string;
  image: string;
  alt: string;
  shortDescription: string;
  cardHighlights: string[];
  intro: string[];
  prestationsTitle?: string;
  prestationsSubtitle?: string;
  prestations?: FormatPrestationItem[];
  targetAudience: {
    title: string;
    description: string;
    items: string[];
  };
  sessionFlow: {
    title: string;
    steps: {
      number: string;
      title: string;
      description: string;
    }[];
  };
  sections: FormatSectionItem[];
  benefits: string[];
  metaTitle: string;
  metaDescription: string;
  preselectedType?: TrialSessionType;
}

export const formatsData: Record<string, FormatDetail> = {
  "small-group": {
    slug: "small-group",
    title: "COURS ADULTES",
    h1: "Cours adultes",
    subtitle:
      "Kick Boxing, Boxe Thaï et Boxe Anglaise en cours adultes au Striking Camp Marseille, complétés par nos programmes Kid Boxing et Lady Striking.",
    category: "Kick Boxing, Boxe Thaï & Boxe Anglaise",
    image: "/sacSalle.jpg",
    alt: "Cours adultes de Kick Boxing, Boxe Thaï et Boxe Anglaise au Striking Camp Marseille",
    shortDescription:
      "Des cours encadrés pour adultes de tous niveaux en Kick Boxing, Boxe Thaï et Boxe Anglaise, axés sur la technique, la progression et la dynamique du collectif.",
    cardHighlights: [
      "Kick Boxing, Boxe Thaï & Boxe Anglaise",
      "Cours collectifs adultes tous niveaux",
      "Programmes Kid Boxing & Lady Striking",
      "Encadrement par le coach Mahfoud",
    ],
    intro: [
      "Les cours collectifs adultes du Striking Camp s'articulent autour de nos trois disciplines principales : le Kick Boxing, la Boxe Thaï et la Boxe Anglaise.",
      "Chaque séance est conçue pour allier exigence technique, progression pédagogique et énergie du collectif, complétée par des programmes dédiés aux enfants et parents (Kid Boxing) et aux femmes (Lady Striking).",
    ],
    prestationsTitle: "Disciplines & programmes des cours collectifs",
    prestationsSubtitle:
      "Trois disciplines principales accessibles aux adultes, encadrées par le coach Mahfoud, ainsi que nos deux programmes spécifiques :",
    prestations: [
      {
        title: "Kick Boxing",
        badge: "Discipline principale",
        description:
          "Combinaisons pieds-poings inspirées des styles néerlandais, soviétique et japonais. Cours collectifs ouverts aux adultes de tous niveaux.",
        href: "/disciplines/kick-boxing",
      },
      {
        title: "Boxe Thaï",
        badge: "Discipline principale",
        description:
          "Art des 8 membres : poings, pieds, genoux, coudes et travail de clinch dans un cadre technique structuré et sécurisé.",
        href: "/disciplines/boxe-thai",
      },
      {
        title: "Boxe Anglaise",
        badge: "Discipline principale",
        description:
          "Le noble art : précision des poings, déplacements, esquives, garde et travail aux pattes d'ours en cours collectifs adultes.",
        href: "/disciplines/boxe-anglaise",
      },
      {
        title: "Kid Boxing",
        badge: "Programme Parent & Enfant",
        description:
          "Programme dédié aux enfants et aux parents pour développer la motricité, la coordination, la confiance en soi et le plaisir de pratiquer ensemble.",
        href: "/disciplines/kid-boxing",
      },
      {
        title: "Lady Striking",
        badge: "Programme Femmes",
        description:
          "Programme spécifique 100 % féminin associé au Kick Boxing : apprentissage technique, cardio au sac, renforcement et confiance en soi.",
        href: "/disciplines/lady-striking",
      },
    ],
    targetAudience: {
      title: "Pour quel public ?",
      description:
        "Nos cours collectifs accueillent chaque pratiquant dans un cadre clair, progressif et motivant :",
      items: [
        "Adultes débutants souhaitant apprendre des bases solides en Kick Boxing, Boxe Thaï ou Boxe Anglaise",
        "Pratiquants intermédiaires et confirmés cherchant rigueur technique et intensité",
        "Femmes désirant s'entraîner dans un cadre 100 % féminin avec le programme Lady Striking",
        "Enfants et parents souhaitant pratiquer ensemble grâce au programme Kid Boxing",
      ],
    },
    sessionFlow: {
      title: "Comment se déroule une séance ?",
      steps: [
        {
          number: "01",
          title: "Échauffement structuré en groupe",
          description:
            "Préparation cardiovasculaire, mobilité articulaire, gammes de déplacements et mise en route technique.",
        },
        {
          number: "02",
          title: "Ateliers techniques & Drills supervisés",
          description:
            "Travail par binômes, paos et pattes d'ours avec corrections techniques régulières par le coach.",
        },
        {
          number: "03",
          title: "Enchaînements & Travail au sac",
          description:
            "Combinaisons ciblées de Kick Boxing, Boxe Thaï ou Boxe Anglaise, gestion de la distance, du timing et de la précision d'impact.",
        },
        {
          number: "04",
          title: "Conditionnement & Retour au calme",
          description:
            "Finisher cardio-combat ou sparring volontaire encadré selon la séance, suivi d'un retour au calme.",
        },
      ],
    },
    sections: [
      {
        title: "ENCADREMENT TECHNIQUE & PROGRESSION",
        badge: "Méthode Striking Camp",
        description:
          "Une pédagogie structurée pour apprendre des gestes justes et progresser durablement :",
        points: [
          "Corrections régulières sur la posture, la garde, les appuis et les frappes",
          "Progression étape par étape du niveau Fondamentaux au niveau Élite",
          "Travail technique sécurisé adapté au niveau de chaque participant",
        ],
      },
      {
        title: "DRILLS PAR BINÔMES & TRAVAIL AUX CIBLES",
        badge: "Pratique Dynamique",
        description:
          "Des ateliers variés pour développer l'ensemble des qualités martiales :",
        points: [
          "Exercices à deux pour travailler le timing, le coup d'œil et les réflexes",
          "Passages réguliers aux paos thaï, pattes d'ours et sacs de frappe",
          "Mises en situation thématiques encadrées en toute sécurité",
        ],
      },
      {
        title: "ÉNERGIE DU COLLECTIF & RESPECT",
        badge: "Esprit de Club",
        description:
          "La dynamique du groupe pour se dépasser dans une ambiance bienveillante :",
        points: [
          "Entraide, respect mutuel et dépassement de soi à chaque séance",
          "Partenaires réguliers favorisant une progression commune",
          "Créneaux dédiés aux adultes, aux femmes et aux familles",
        ],
      },
    ],
    benefits: [
      "Kick Boxing, Boxe Thaï & Boxe Anglaise",
      "Cours collectifs adultes",
      "Encadrement par le coach Mahfoud",
      "Dynamique collective & sécurité",
    ],
    metaTitle: "Cours Collectifs Adultes — Kick Boxing, Boxe Thaï & Boxe Anglaise à Marseille 13010",
    metaDescription:
      "Cours collectifs adultes de Kick Boxing, Boxe Thaï et Boxe Anglaise au Striking Camp Marseille (13010), complétés par Kid Boxing et Lady Striking.",
    preselectedType: "small_group",
  },

  "coaching-prive": {
    slug: "coaching-prive",
    title: "COACHING INDIVIDUEL",
    h1: "Coaching individuel",
    subtitle:
      "Un accompagnement individuel personnalisé avec le coach Mahfoud autour de 4 prestations : Boxe anglaise, Kick Boxing, Boxe Thaï et Préparation physique (Boxing Shred).",
    category: "Accompagnement Sur-Mesure",
    image: "/coach-parcours.jpg",
    alt: "Séance de Coaching Individuel de Boxe à Marseille 13010 - Striking Camp",
    shortDescription:
      "Un accompagnement individuel personnalisé avec le coach Mahfoud en Boxe anglaise, Kick Boxing, Boxe Thaï ou préparation physique (Boxing Shred).",
    cardHighlights: [
      "Boxe anglaise",
      "Kick Boxing & Boxe Thaï",
      "Préparation physique : Boxing Shred",
      "Horaires flexibles sur rendez-vous",
    ],
    intro: [
      "Le coaching individuel au Striking Camp est le format le plus complet et le plus efficace pour progresser à votre propre rythme, sur rendez-vous.",
      "Aux côtés du coach Mahfoud Mohamed, vous bénéficiez d'une attention exclusive et d'un programme 100 % sur-mesure décliné autour de quatre prestations dédiées : Boxe anglaise, Kick Boxing, Boxe Thaï et Préparation physique (Boxing Shred).",
    ],
    prestationsTitle: "Nos 4 prestations individuelles",
    prestationsSubtitle:
      "Choisissez une spécialité ou combinez plusieurs axes selon vos objectifs techniques et physiques :",
    prestations: [
      {
        title: "Boxe anglaise",
        badge: "Prestation individuelle",
        description:
          "Travail exclusif des poings, déplacements, esquives, garde et leçons individuelles aux pattes d'ours avec le coach.",
        href: "/disciplines/boxe-anglaise",
      },
      {
        title: "Kick Boxing",
        badge: "Prestation individuelle",
        description:
          "Perfectionnement sur-mesure des combinaisons poings-jambes, du timing et de la gestion de distance (Dutch, Soviet & Japanese styles).",
        href: "/disciplines/kick-boxing",
      },
      {
        title: "Boxe Thaï",
        badge: "Prestation individuelle",
        description:
          "Travail complet aux 8 membres (poings, pieds, coudes, genoux), clinch et leçons intensives aux paos thaïlandais.",
        href: "/disciplines/boxe-thai",
      },
      {
        title: "Préparation physique — Boxing Shred",
        badge: "Conditionnement & Cardio",
        description:
          "Programme individuel haute intensité combinant frappe au sac, renforcement fonctionnel, explosivité, souffle et perte de masse grasse.",
      },
    ],
    targetAudience: {
      title: "Pour quel public ?",
      description:
        "Le coaching individuel s'adapte précisément à votre profil, vos contraintes d'horaires et vos objectifs :",
      items: [
        "Débutants souhaitant acquérir des bases techniques irréprochables en toute sérénité",
        "Pratiquants désirant pratiquer la Boxe anglaise en cours individuel ou perfectionner leur Kick Boxing / Boxe Thaï",
        "Sportifs recherchant une préparation physique ciblée (Boxing Shred) : cardio, explosivité et renforcement",
        "Combattants et compétiteurs préparant une échéance précise avec un suivi personnalisé",
      ],
    },
    sessionFlow: {
      title: "Comment se déroule une séance ?",
      steps: [
        {
          number: "01",
          title: "Échauffement & Préparation articulaire",
          description:
            "Mise en route personnalisée selon vos capacités, activation musculaire et mobilité spécifique aux sports de percussion.",
        },
        {
          number: "02",
          title: "Travail technique & Leçon aux cibles",
          description:
            "Répétition des gestes, footwork, corrections instantanées et leçons aux paos et pattes d'ours avec le coach.",
        },
        {
          number: "03",
          title: "Conditionnement & Boxing Shred",
          description:
            "Exercices d'impact au sac, circuits métaboliques et renforcement fonctionnel calibrés à vos objectifs.",
        },
        {
          number: "04",
          title: "Retour au calme & Bilan de progression",
          description:
            "Étirements ciblés, débriefing de la séance et ajustement de votre plan d'entraînement pour la suite.",
        },
      ],
    },
    sections: [
      {
        title: "ANALYSE DU NIVEAU ET DES OBJECTIFS",
        badge: "Diagnostic Initial",
        description:
          "Chaque accompagnement démarre par une écoute attentive de vos besoins et une évaluation initiale :",
        points: [
          "Identification de votre niveau, de vos antécédents sportifs et de vos objectifs",
          "Choix des prestations adaptées : Boxe anglaise, Kick Boxing, Boxe Thaï ou Boxing Shred",
          "Adaptation continue du contenu des séances selon votre évolution",
        ],
      },
      {
        title: "TRAVAIL TECHNIQUE ET CORRECTIONS INDIVIDUALISÉES",
        badge: "Précision & Posture",
        description:
          "Un regard d'expert focalisé sur chaque détail de votre gestuelle :",
        points: [
          "Correction millimétrée de la posture, de la garde et des appuis",
          "Perfectionnement des trajectoires de frappe en Boxe anglaise, Kick Boxing ou Boxe Thaï",
          "Déplacements fluides, transferts de poids et maîtrise de la distance",
          "Travail intensif aux pattes d’ours et aux paos en interaction directe avec le coach",
        ],
      },
      {
        title: "PRÉPARATION PHYSIQUE BOXING SHRED",
        badge: "Athlétisme & Cardio",
        description:
          "Un travail athlétique sur-mesure pour transformer votre condition physique :",
        points: [
          "Circuits Boxing Shred combinant frappe rythmée, cardio et renforcement fonctionnel",
          "Développement du souffle, de l'explosivité et de l'endurance musculaire",
          "Suivi régulier de vos progrès séance après séance dans un climat exigeant et motivant",
        ],
      },
    ],
    benefits: [
      "Boxe anglaise, Kick Boxing & Boxe Thaï",
      "Préparation physique Boxing Shred",
      "Horaires flexibles sur rendez-vous",
      "Corrections techniques instantanées",
    ],
    metaTitle: "Coaching Individuel Boxe Anglaise, Kick Boxing, Boxe Thaï & Boxing Shred à Marseille 13010",
    metaDescription:
      "Coaching individuel sur-mesure au Striking Camp Marseille (13010) avec le coach Mahfoud : Boxe anglaise, Kick Boxing, Boxe Thaï et préparation physique Boxing Shred.",
    preselectedType: "private",
  },
};

export const publicFormatList = [
  formatsData["small-group"],
  formatsData["coaching-prive"],
];

export function getFormatBySlug(slug: string): FormatDetail | undefined {
  return formatsData[slug];
}

export function getAllFormatSlugs(): string[] {
  return Object.keys(formatsData);
}
