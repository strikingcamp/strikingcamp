import { getPlanSlug, isPublicCreditPack, type PublicPlan } from "@/lib/plans-public";

export interface PlanDisciplineAccessItem {
  name: string;
  slug: string;
  note?: string;
}

export interface PlanFaqItem {
  question: string;
  answer: string;
}

export interface PlanEditorialContent {
  slug: string;
  subtitle: string;
  audience: string;
  accessibleDisciplinesTitle: string;
  accessibleDisciplinesNote: string;
  accessibleDisciplines: PlanDisciplineAccessItem[];
  conditions: string[];
  additionalFeesTitle: string;
  additionalFeesDescription: string;
  faq: PlanFaqItem[];
}

const ADULT_CORE_DISCIPLINES: PlanDisciplineAccessItem[] = [
  { name: "Kick Boxing", slug: "kick-boxing" },
  { name: "Boxe Thaï", slug: "boxe-thai" },
  { name: "Boxe Anglaise", slug: "boxe-anglaise" },
];

const ESSENTIAL_DISCIPLINES: PlanDisciplineAccessItem[] = [
  ...ADULT_CORE_DISCIPLINES,
  { name: "Lady Striking", slug: "lady-striking", note: "100 % féminin" },
];

/**
 * Contenus éditoriaux complémentaires séparés des données tarifaires.
 * IMPORTANT : Aucun prix ni montant de formule ne doit être codé en dur ici —
 * tous les prix proviennent exclusivement de `public.plans` via `lib/plans-public.ts`.
 */
const EDITORIAL_BY_SLUG: Record<string, PlanEditorialContent> = {
  essentiel: {
    slug: "essentiel",
    subtitle:
      "L'abonnement annuel idéal pour pratiquer régulièrement votre discipline de prédilection dans un cadre technique exigeant.",
    audience:
      "Conçu pour les débutants comme les pratiquants confirmés souhaitant se concentrer sur une discipline spécifique (dont Lady Striking pour les femmes) au rythme de 3 séances par semaine.",
    accessibleDisciplinesTitle: "1 discipline au choix parmi 4 disciplines",
    accessibleDisciplinesNote:
      "Vous sélectionnez votre discipline lors de votre demande d'adhésion (y compris les créneaux 100 % féminins Lady Striking).",
    accessibleDisciplines: ESSENTIAL_DISCIPLINES,
    conditions: [
      "Engagement annuel sur 12 mois à compter de l'activation par le club.",
      "Accès aux créneaux de la discipline choisie dans la limite de 3 séances par semaine.",
      "Réservation obligatoire depuis votre espace membre ; annulation gratuite jusqu'à 24h avant le cours.",
      "L'activation de l'abonnement s'effectue après validation de votre demande par l'équipe Striking Camp.",
    ],
    additionalFeesTitle: "Frais de dossier : 60 €",
    additionalFeesDescription:
      "Des frais de dossier de 60 € s'appliquent une seule fois lors de l'inscription annuelle (distincts du tarif de l'abonnement).",
    faq: [
      {
        question: "Puis-je choisir Lady Striking avec la formule Essentiel ?",
        answer:
          "Oui. Lors de votre demande d'adhésion en formule Essentiel, vous pouvez sélectionner Lady Striking comme discipline autorisée pour accéder aux 3 créneaux 100 % féminins chaque semaine.",
      },
      {
        question: "Comment réserver mes créneaux chaque semaine ?",
        answer:
          "Une fois votre demande validée par le club, vous réservez librement vos 3 séances hebdomadaires depuis le planning de votre espace membre.",
      },
      {
        question: "Faut-il déjà avoir un niveau en boxe pour s'inscrire ?",
        answer:
          "Non. Les séances en groupe réduit sont ouvertes à tous les niveaux, du débutant complet au pratiquant confirmé, avec un encadrement technique adapté.",
      },
    ],
  },

  "all-access": {
    slug: "all-access",
    subtitle:
      "L'expérience Striking Camp complète : accès illimité à toutes les disciplines adultes et à l'écosystème digital d'entraînement.",
    audience:
      "Pensé pour les pratiquants motivés qui souhaitent combiner plusieurs disciplines (Kick Boxing, Boxe Thaï, Boxe Anglaise) sans limite de séances hebdomadaires.",
    accessibleDisciplinesTitle: "Accès illimité aux disciplines adultes",
    accessibleDisciplinesNote:
      "Combinez librement l'ensemble des cours adultes au planning (les créneaux Lady Striking restent réservés à la formule Essentiel Lady Striking et le Kid Boxing dispose de son parcours dédié).",
    accessibleDisciplines: ADULT_CORE_DISCIPLINES,
    conditions: [
      "Engagement annuel sur 12 mois avec accès illimité aux créneaux Cours Adultes.",
      "Inclut l'accès complet aux Défis Striking Camp, à l'Espace Nutrition et aux programmes physiques.",
      "Réservation en ligne dans votre espace membre ; annulation autorisée jusqu'à 24h avant le début de la séance.",
      "Activation après validation administrative de votre dossier d'adhésion.",
    ],
    additionalFeesTitle: "Frais de dossier : 60 €",
    additionalFeesDescription:
      "Des frais de dossier de 60 € s'appliquent une seule fois lors de l'inscription annuelle (distincts du tarif de l'abonnement).",
    faq: [
      {
        question: "Y a-t-il une limite au nombre de séances par semaine ?",
        answer:
          "Non, la formule All Access offre un accès illimité à l'ensemble des créneaux Cours Adultes disponibles sur le planning.",
      },
      {
        question: "Que comprend l'espace membre All Access ?",
        answer:
          "En plus des réservations de cours au club, vous accédez aux Défis Striking Camp, à l'Espace Nutrition (recettes et suivi) ainsi qu'aux programmes physiques complémentaires.",
      },
      {
        question: "Puis-je combiner plusieurs disciplines dans la même semaine ?",
        answer:
          "Oui, vous pouvez alterner librement entre Kick Boxing, Boxe Thaï et Boxe Anglaise selon vos objectifs et vos disponibilités.",
      },
    ],
  },

  "adulte-sans-engagement": {
    slug: "adulte-sans-engagement",
    subtitle:
      "La liberté totale : accès illimité aux cours adultes pendant 30 jours, renouvelable chaque mois sans engagement de durée.",
    audience:
      "Idéal si vous avez un emploi du temps variable, souhaitez tester un entraînement intensif sur un mois ou préférez pratiquer sans engagement annuel.",
    accessibleDisciplinesTitle: "Accès illimité aux disciplines adultes",
    accessibleDisciplinesNote:
      "Profitez librement de tous les créneaux Cours Adultes sur 30 jours consécutifs (hors créneaux dédiés Lady Striking et Kid Boxing).",
    accessibleDisciplines: ADULT_CORE_DISCIPLINES,
    conditions: [
      "Formule mensuelle sans engagement, valable 30 jours à compter de la date de validation.",
      "Renouvelable librement mois après mois sans reconduction contraignante.",
      "Réservation autonome depuis l'espace membre ; annulation jusqu'à 24h avant la séance.",
      "Activation effectuée par le club après validation de votre demande.",
    ],
    additionalFeesTitle: "Aucun frais de dossier",
    additionalFeesDescription:
      "Cette formule mensuelle sans engagement ne comporte aucun frais de dossier.",
    faq: [
      {
        question: "Suis-je engagé sur plusieurs mois ?",
        answer:
          "Non. Votre accès est actif pendant 30 jours et vous restez totalement libre de le renouveler ou non le mois suivant.",
      },
      {
        question: "À quelles disciplines ai-je accès pendant ces 30 jours ?",
        answer:
          "Vous avez accès en illimité à l'ensemble des cours adultes : Kick Boxing, Boxe Thaï et Boxe Anglaise.",
      },
      {
        question: "Puis-je basculer ensuite sur une formule annuelle ?",
        answer:
          "Oui, vous pouvez à tout moment choisir une formule Essentiel ou All Access depuis votre espace membre.",
      },
    ],
  },

  "cours-individuels-annuel": {
    slug: "cours-individuels-annuel",
    subtitle:
      "Des séances en petit effectif de 4 à 6 pratiquants avec un accompagnement technique individualisé par le coach Mahfoud Mohamed toute l'année, combinées à l'accès illimité aux cours adultes.",
    audience:
      "Destiné aux sportifs, débutants exigeants ou compétiteurs recherchant une transformation technique et physique rapide avec un suivi individualisé continu.",
    accessibleDisciplinesTitle: "Cours Individuels (4 à 6 pratiquants) + Cours Adultes illimités",
    accessibleDisciplinesNote:
      "Travail technique individualisé en petit effectif de 4 à 6 pratiquants et accès illimité aux séances Cours Adultes du planning.",
    accessibleDisciplines: ADULT_CORE_DISCIPLINES,
    conditions: [
      "Engagement annuel de 12 mois avec quota mensuel de séances Cours Individuels (4 à 6 pratiquants par créneau).",
      "Inclut l'accès illimité All Access aux cours adultes ainsi que l'Espace Défis & Nutrition.",
      "Créneaux réservables directement dans votre espace membre ; annulation au plus tard 24h avant la séance.",
      "Activation du dossier après validation par le coach.",
    ],
    additionalFeesTitle: "Frais de dossier : 60 €",
    additionalFeesDescription:
      "Des frais de dossier de 60 € s'appliquent lors de l'inscription annuelle (distincts du tarif de l'abonnement).",
    faq: [
      {
        question: "Comment se déroulent les Cours Individuels ?",
        answer:
          "Ce sont des séances en petit effectif de 4 à 6 pratiquants (50 min) permettant un accompagnement technique individualisé avec le coach Mahfoud. Vous réservez vos créneaux directement depuis votre espace membre.",
      },
      {
        question: "Les cours adultes sont-ils inclus ?",
        answer:
          "Oui, la formule Cours Individuels Annuel inclut l'accès illimité aux cours adultes ainsi que l'accès complet à l'espace Défis & Nutrition.",
      },
      {
        question: "Les Cours Individuels conviennent-ils à un débutant ?",
        answer:
          "Tout à fait : l'effectif limité de 4 à 6 pratiquants permet d'acquérir des fondamentaux techniques précis et de progresser à son rythme en toute confiance.",
      },
    ],
  },

  "cours-individuels-mensuel": {
    slug: "cours-individuels-mensuel",
    subtitle:
      "Des séances en petit effectif de 4 à 6 pratiquants avec un accompagnement technique individualisé au mois le mois, sans engagement annuel.",
    audience:
      "Idéal pour préparer une échéance précise, démarrer avec des bases solides ou bénéficier d'un suivi individualisé flexible mois après mois.",
    accessibleDisciplinesTitle: "Cours Individuels (4 à 6 pratiquants) + Cours Adultes",
    accessibleDisciplinesNote:
      "Séances en petit effectif de 4 à 6 pratiquants adaptées à vos objectifs et accès aux cours adultes du planning.",
    accessibleDisciplines: ADULT_CORE_DISCIPLINES,
    conditions: [
      "Formule mensuelle sans engagement annuel, renouvelable librement chaque mois.",
      "Séances en petit effectif de 4 à 6 pratiquants sur réservation selon le quota mensuel de la formule.",
      "Annulation ou report d'un créneau autorisé jusqu'à 24h avant le cours.",
      "Activation après validation de votre demande par l'équipe Striking Camp.",
    ],
    additionalFeesTitle: "Aucun frais de dossier",
    additionalFeesDescription:
      "Cette formule mensuelle sans engagement ne comporte aucun frais de dossier.",
    faq: [
      {
        question: "Quelle est la différence avec la formule individuelle annuelle ?",
        answer:
          "La formule mensuelle vous offre la flexibilité d'un fonctionnement sans engagement de 12 mois, renouvelable selon vos besoins.",
      },
      {
        question: "Quelles disciplines sont travaillées lors des Cours Individuels ?",
        answer:
          "Les séances en petit effectif (4 à 6 pratiquants) couvrent la Boxe Anglaise, le Kick Boxing, la Boxe Thaï et la préparation physique (Boxing Shred), avec un suivi adapté à vos objectifs par le coach.",
      },
      {
        question: "Les cours adultes sont-ils également accessibles ?",
        answer:
          "Oui, votre formule inclut l'accès aux créneaux Cours Adultes pendant la période active.",
      },
    ],
  },

  "pack-10-seances": {
    slug: "pack-10-seances",
    subtitle:
      "Un carnet de 10 crédits sans abonnement pour vous entraîner librement à votre rythme en groupe réduit.",
    audience:
      "Parfait pour les emplois du temps irréguliers ou les pratiquants qui souhaitent consommer leurs séances à la carte sans abonnement mensuel ni annuel.",
    accessibleDisciplinesTitle: "Toutes les disciplines adultes",
    accessibleDisciplinesNote:
      "Utilisez vos 10 crédits librement sur l'ensemble des créneaux Cours Adultes disponibles.",
    accessibleDisciplines: ADULT_CORE_DISCIPLINES,
    conditions: [
      "Achat unique sans abonnement ni engagement de durée.",
      "Carnet de 10 crédits valable 3 mois à compter de la validation par le club.",
      "Répétable librement à l'épuisement de vos crédits.",
      "Annulation d'une réservation au moins 24h avant le cours pour recréditer automatiquement votre séance.",
    ],
    additionalFeesTitle: "Aucun frais de dossier",
    additionalFeesDescription:
      "Paiement unique correspondant strictement au tarif du pack affiché.",
    faq: [
      {
        question: "Combien de temps mes 10 séances sont-elles valables ?",
        answer:
          "Vos 10 crédits sont valables pendant 3 mois à compter de leur activation par le club.",
      },
      {
        question: "Que se passe-t-il si j'annule un cours réservé ?",
        answer:
          "Si vous annulez au moins 24h avant le début de la séance depuis votre espace membre, votre crédit est automatiquement restitué.",
      },
      {
        question: "Puis-je reprendre un nouveau pack une fois terminé ?",
        answer:
          "Oui, le Pack 10 séances est renouvelable librement autant de fois que vous le souhaitez.",
      },
    ],
  },

  "decouverte-1-seance": {
    slug: "decouverte-1-seance",
    subtitle:
      "Une première séance encadrée en groupe réduit pour découvrir l'ambiance, la méthode et les installations de Striking Camp.",
    audience:
      "Idéal pour faire vos premiers pas dans les sports de combat debout ou découvrir le club avant de choisir un abonnement.",
    accessibleDisciplinesTitle: "Accès à nos cours adultes",
    accessibleDisciplinesNote:
      "Testez la discipline adulte de votre choix parmi nos créneaux en groupe réduit.",
    accessibleDisciplines: ADULT_CORE_DISCIPLINES,
    conditions: [
      "Offre découverte strictement limitée à 1 fois par membre à vie.",
      "Achat unique sans engagement ; 1 crédit valable 30 jours à compter de la validation.",
      "Création d'un compte membre requise pour transmettre la demande et réserver votre créneau sur le planning.",
      "Activation effectuée par l'équipe Striking Camp après validation de la demande.",
    ],
    additionalFeesTitle: "Aucun frais de dossier",
    additionalFeesDescription:
      "Paiement unique sans abonnement ni engagement.",
    faq: [
      {
        question: "Puis-je profiter plusieurs fois de l'offre découverte ?",
        answer:
          "Non, les offres découverte sont réservées à la découverte du club et limitées à une seule utilisation par membre.",
      },
      {
        question: "Que dois-je apporter pour ma première séance ?",
        answer:
          "Une tenue de sport confortable, des chaussures propres dédiées à la salle, une serviette et une bouteille d'eau.",
      },
      {
        question: "Quand puis-je réserver mon créneau ?",
        answer:
          "Dès que votre demande est validée par le club, votre crédit apparaît dans votre espace membre et vous choisissez votre créneau sur le planning.",
      },
    ],
  },

  "decouverte-3-seances": {
    slug: "decouverte-3-seances",
    subtitle:
      "Trois séances en groupe réduit pour tester plusieurs disciplines et ressentir la progression de notre méthode.",
    audience:
      "Conçu pour celles et ceux qui souhaitent essayer différentes disciplines adultes avant de choisir leur abonnement.",
    accessibleDisciplinesTitle: "Accès à nos cours adultes",
    accessibleDisciplinesNote:
      "Répartissez vos 3 séances sur une ou plusieurs disciplines adultes selon vos envies.",
    accessibleDisciplines: ADULT_CORE_DISCIPLINES,
    conditions: [
      "Offre découverte strictement limitée à 1 fois par membre à vie.",
      "Achat unique sans engagement ; 3 crédits valables 30 jours à compter de la validation.",
      "Compte membre requis pour soumettre la demande et réserver vos séances sur le planning.",
      "Activation effectuée après validation par le club.",
    ],
    additionalFeesTitle: "Aucun frais de dossier",
    additionalFeesDescription:
      "Paiement unique sans engagement ultérieur.",
    faq: [
      {
        question: "Puis-je tester 3 disciplines différentes ?",
        answer:
          "Oui, vous pouvez répartir librement vos 3 crédits sur le Kick Boxing, la Boxe Thaï et la Boxe Anglaise.",
      },
      {
        question: "Quelle est la durée de validité des 3 séances ?",
        answer:
          "Les 3 séances sont valables 30 jours à compter de la validation de votre dossier par Striking Camp.",
      },
      {
        question: "Cette offre est-elle renouvelable ?",
        answer:
          "Non, elle est réservée à une première découverte (1 fois par membre). Vous pourrez ensuite passer sur une formule mensuelle ou annuelle.",
      },
    ],
  },
};

/**
 * Retourne le contenu éditorial associé à une formule (séparé des données tarifaires).
 * Fournit un repli propre et cohérent si une nouvelle formule venait à être ajoutée en base.
 */
export function getPlanEditorialContent(plan: PublicPlan): PlanEditorialContent {
  const slug = getPlanSlug(plan);
  if (EDITORIAL_BY_SLUG[slug]) {
    return EDITORIAL_BY_SLUG[slug];
  }

  const isPack = isPublicCreditPack(plan);
  const isPrivate = plan.type === "private";
  const isAnnual = plan.commitment === "annual";

  return {
    slug,
    subtitle: isPrivate
      ? "Des séances en petit effectif de 4 à 6 pratiquants avec un accompagnement technique individualisé par le coach Mahfoud Mohamed à Marseille (13010)."
      : isPack
      ? "Entraînez-vous à votre rythme en groupe réduit, sans abonnement ni engagement."
      : "Un programme d'entraînement encadré en groupe réduit pour progresser techniquement et physiquement.",
    audience:
      "Ouvert aux pratiquants débutants comme confirmés souhaitant s'entraîner dans un cadre structuré et exigeant.",
    accessibleDisciplinesTitle: "Disciplines accessibles",
    accessibleDisciplinesNote:
      "Accès aux disciplines prévues par cette formule selon le planning hebdomadaire du club.",
    accessibleDisciplines: ADULT_CORE_DISCIPLINES,
    conditions: [
      isPack
        ? "Achat unique sans abonnement ni reconduction automatique."
        : isAnnual
        ? "Engagement annuel de 12 mois à compter de l'activation."
        : "Formule mensuelle renouvelable librement sans engagement annuel.",
      "Réservation des séances depuis votre espace membre ; annulation gratuite jusqu'à 24h avant le cours.",
      "Activation effective après validation de votre demande par l'équipe Striking Camp.",
    ],
    additionalFeesTitle:
      isPack || !isAnnual
        ? "Aucun frais de dossier"
        : "Frais de dossier : 60 €",
    additionalFeesDescription:
      isPack || !isAnnual
        ? "Aucun frais supplémentaire au-delà du tarif affiché."
        : "Des frais de dossier de 60 € s'appliquent lors de l'inscription annuelle (distincts du tarif de l'abonnement).",
    faq: [
      {
        question: "Comment activer cette formule ?",
        answer:
          "Cliquez sur « Choisir cette formule » pour transmettre votre demande depuis votre espace membre. L'équipe Striking Camp valide ensuite votre dossier.",
      },
      {
        question: "Les débutants peuvent-ils s'inscrire ?",
        answer:
          "Oui, toutes nos séances sont encadrées en groupe réduit et adaptées à votre niveau de départ.",
      },
    ],
  };
}
