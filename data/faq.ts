export interface FaqItemDetailed {
  category: "debuter" | "disciplines" | "lady" | "formules" | "pratique";
  question: string;
  answer: string;
}

export const faqCategories = [
  { id: "all", label: "Toutes les questions" },
  { id: "debuter", label: "Débuter & Inscription" },
  { id: "disciplines", label: "Disciplines & Entraînement" },
  { id: "lady", label: "Lady Striking (100% Femmes)" },
  { id: "formules", label: "Formules & Organisation" },
  { id: "pratique", label: "Informations pratiques" },
] as const;

export const allFaqItems: FaqItemDetailed[] = [
  // 1. Débuter & Inscription
  {
    category: "debuter",
    question: "Peut-on débuter la boxe sans aucune expérience préalable ?",
    answer:
      "Oui, parfaitement. Le Striking Camp accueille aussi bien les personnes qui n'ont jamais pratiqué de sport de combat que les pratiquants plus expérimentés. L'apprentissage des bases (posture, garde, déplacements et frappes) se fait de manière progressive et encadrée.",
  },
  {
    category: "debuter",
    question: "Faut-il déjà avoir une bonne condition physique pour s'inscrire ?",
    answer:
      "Non, la condition physique se construit et progresse au fil des séances. Les entraînements sont pensés pour permettre à chacun d'évoluer à son rythme, selon son niveau de départ et ses objectifs personnels.",
  },
  {
    category: "debuter",
    question: "Quel équipement doit-on apporter pour les premiers entraînements ?",
    answer:
      "Pour vos premières séances, prévoyez une tenue de sport confortable (short ou legging, t-shirt), des chaussures propres réservées à la salle, une serviette et une bouteille d'eau. Pour le matériel spécifique (gants, bandages, protège-tibias), le coach pourra vous conseiller pour vous équiper progressivement.",
  },
  {
    category: "debuter",
    question: "Comment s'inscrire ou réserver son premier cours ?",
    answer:
      "Vous pouvez nous contacter via la page Contact ou créer votre compte directement sur notre site pour découvrir nos formules et rejoindre les entraînements.",
  },

  // 2. Disciplines & Entraînement
  {
    category: "disciplines",
    question: "Quels sports de combat sont enseignés au Striking Camp ?",
    answer:
      "Le club propose trois disciplines adultes principales — Kick Boxing, Boxe Thaï (Muay Thaï) et Boxe Anglaise — complétées par deux programmes spécifiques : Lady Striking (programme 100 % féminin) et Kid Boxing (Parent & Kid Boxing), ainsi que les Cours Individuels en petit effectif de 4 à 6 pratiquants.",
  },
  {
    category: "disciplines",
    question: "Y a-t-il un risque de blessure ou de coups violents ?",
    answer:
      "L'encadrement et la maîtrise technique sont au cœur de notre méthode. Les séances reposent essentiellement sur le travail aux paos, sacs de frappe, pattes d'ours et drills à deux. Lorsque des mises de gants sont proposées, elles sont encadrées, réalisées à la touche avec contrôle de la puissance et adaptées au niveau des participants.",
  },
  {
    category: "disciplines",
    question: "Quelle est la différence entre la Boxe Anglaise, le Kick Boxing et la Boxe Thaï ?",
    answer:
      "La Boxe Anglaise se concentre sur les frappes avec les poings, les esquives et le jeu de jambes. Le Kick Boxing combine les poings et les coups de pied. La Boxe Thaï (Muay Thaï) intègre en plus les frappes de coudes, de genoux et le travail au corps-à-corps (clinch).",
  },

  // 3. Lady Striking (100% Femmes)
  {
    category: "lady",
    question: "Qu'est-ce que le programme Lady Striking ?",
    answer:
      "Le Lady Striking est un créneau exclusivement réservé aux femmes, conçu pour s'entraîner aux sports de combat dans une ambiance motivante, conviviale et accessible à toutes.",
  },
  {
    category: "lady",
    question: "Les débutantes peuvent-elles participer au Lady Striking ?",
    answer:
      "Oui, ce cours est ouvert à tous les niveaux, y compris aux personnes qui découvrent la discipline. Il permet d'acquérir les gestes techniques, de se dépenser et de travailler sa condition physique de manière progressive.",
  },
  {
    category: "lady",
    question: "Y a-t-il des combats ou des sparrings durs en Lady Striking ?",
    answer:
      "Non, le cours est axé sur l'apprentissage technique, le travail aux paos, la frappe au sac et le renforcement musculaire. Les exercices sont pensés pour progresser techniquement et physiquement dans un cadre maîtrisé et sécurisant.",
  },
  {
    category: "lady",
    question: "Quels sont les créneaux dédiés au Lady Striking dans le planning ?",
    answer:
      "Le programme Lady Striking est proposé plusieurs fois par semaine sur des créneaux 100 % féminins. Les jours et horaires en vigueur sont mis à jour en temps réel sur la page Planning.",
  },

  // 4. Formules & Organisation
  {
    category: "formules",
    question: "Quelles sont les formules d'entraînement proposées ?",
    answer:
      "Striking Camp propose plusieurs formules d'adhésion : les Cours Adultes (Sans engagement mensuel, Essentiel avec 1 discipline au choix dont Lady Striking, et All Access illimité), le programme Kid Boxing — Parent & Kid Boxing (Enfant seul 350 €, Parent + Enfants 499 €) et les Cours Individuels (séances en petit effectif de 4 à 6 pratiquants avec accompagnement technique individualisé par le coach Mahfoud). Tous les tarifs officiels à jour sont consultables sur la page Tarifs.",
  },
  {
    category: "formules",
    question: "Quel est le tarif et le fonctionnement de l'offre Lady Striking ?",
    answer:
      "La discipline Lady Striking (100 % féminine) est accessible directement dans la formule Essentiel (1 discipline au choix, 3 séances par semaine sur les créneaux dédiés ; 60 € de frais de dossier pour l'engagement annuel, distincts du prix de l'abonnement). Le tarif en vigueur de la formule Essentiel est consultable sur la page Tarifs.",
  },
  {
    category: "formules",
    question: "Comment fonctionnent les cours de Kid Boxing (Parent & Kid Boxing) ?",
    answer:
      "Le programme Parent & Kid Boxing est organisé hors vacances scolaires sur les créneaux affichés en temps réel sur la page Planning et sur la page d'inscription familiale /kid-boxing : Enfant seul (350 € / saison) ou Parent + Enfants (499 € / saison), payables en 1, 2 ou 3 fois sans frais.",
  },
  {
    category: "formules",
    question: "Qu'est-ce que le format Cours Adultes ?",
    answer:
      "Le format Cours Adultes rassemble nos entraînements techniques et physiques de Kick Boxing, Boxe Thaï et Boxe Anglaise encadrés par le coach Mahfoud. Trois formules sont disponibles : Sans Engagement (mensuel, aucun frais de dossier), Essentiel (engagement annuel, 1 discipline au choix dont Lady Striking) et All Access (engagement annuel, accès illimité).",
  },
  {
    category: "formules",
    question: "Comment fonctionnent les Cours Individuels ?",
    answer:
      "Les Cours Individuels sont des séances en petit effectif de 4 à 6 pratiquants, avec un accompagnement technique individualisé par le coach Mahfoud pour progresser à son rythme. Deux formules sont proposées : Sans engagement mensuel (aucun frais de dossier) ou Engagement annuel (60 € de frais de dossier, distincts du prix de l'abonnement).",
  },
  {
    category: "formules",
    question: "Les formules sont-elles avec ou sans engagement ?",
    answer:
      "Les Cours Adultes sont disponibles au choix en formule mensuelle sans engagement (aucun frais de dossier) ou avec engagement annuel (Essentiel et All Access, 60 € de frais de dossier). Le Kid Boxing fonctionne à la saison, et les Cours Individuels sont proposés en formule mensuelle sans engagement ou avec engagement annuel. Le détail complet de chaque offre est consultable sur la page Tarifs.",
  },

  // 5. Informations pratiques
  {
    category: "pratique",
    question: "Où se situe la salle de Striking Camp à Marseille ?",
    answer:
      "Le club Striking Camp est situé au 268 avenue de la Capelette, 13010 Marseille, dans le 10e arrondissement.",
  },
  {
    category: "pratique",
    question: "Quels sont les horaires généraux des entraînements ?",
    answer:
      "Des séances sont organisées du lundi au samedi sur plusieurs créneaux (matin, midi, fin de journée et samedi). L'ensemble des jours et horaires à jour est consultable en temps réel sur la page Planning.",
  },
  {
    category: "pratique",
    question: "Comment contacter le club pour une question ou un renseignement ?",
    answer:
      "Vous pouvez nous joindre par téléphone au 06.14.95.88.49, par email à strikingcamp13@gmail.com ou via le formulaire disponible sur notre page Contact.",
  },
];
