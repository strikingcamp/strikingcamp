import type {
  KidBoxingFormulaCode,
  KidBoxingFormulaDefinition,
  KidBoxingInstallmentPreview,
  KidBoxingInstallmentsCount,
  KidBoxingLegacySlotCode,
  KidBoxingPricingBreakdown,
  KidBoxingSlotDefinition,
} from "./types";

// ─────────────────────────────────────────────────────────────────────────────
// TARIFS OFFICIELS KID BOXING — PARENT & KID BOXING — SAISON 2026/2027
// Tous les montants sont stockés en centimes entiers (zéro flottant).
// ─────────────────────────────────────────────────────────────────────────────

export const KID_BOXING_PRICES_CENTS = {
  PARENT_CHILD_BASE: 49900, // 499,00 € (1 parent + 1 enfant)
  CHILD_ONLY_BASE: 35000, // 350,00 € (1 enfant seul)
  EXTRA_CHILD: 25000, // +250,00 € par enfant supplémentaire
  EXTRA_PARENT: 15000, // +150,00 € par parent supplémentaire
  FAMILY_PACK: 99900, // 999,00 € (exactement 2 parents + 3 enfants)
} as const;

export const KID_BOXING_SLOTS: Record<KidBoxingLegacySlotCode, KidBoxingSlotDefinition> = {
  mercredi_16h00: {
    code: "mercredi_16h00",
    dayLabel: "Mercredi",
    timeLabel: "11h00 – 12h30",
    fullLabel: "Mercredi · 11h00 – 12h30",
    note: "Hors vacances scolaires — Saison 2026/2027",
  },
  samedi_15h00: {
    code: "samedi_15h00",
    dayLabel: "Samedi",
    timeLabel: "15h00 – 16h30",
    fullLabel: "Samedi · 15h00 – 16h30",
    note: "Hors vacances scolaires — Saison 2026/2027",
  },
};

export function getLegacyKidBoxingSlot(code: string): KidBoxingSlotDefinition | undefined {
  return (KID_BOXING_SLOTS as Record<string, KidBoxingSlotDefinition>)[code];
}

export const KID_BOXING_FORMULAS: Record<KidBoxingFormulaCode, KidBoxingFormulaDefinition> = {
  parent_child: {
    code: "parent_child",
    name: "Parent + 1 enfant",
    shortLabel: "Parent & Enfant",
    description:
      "Entraînez-vous ensemble ! Inclut 1 parent et 1 enfant, avec possibilité d'ajouter des enfants (+250 €) ou un 2e parent (+150 €).",
    basePriceCents: KID_BOXING_PRICES_CENTS.PARENT_CHILD_BASE,
    includedParents: 1,
    includedChildren: 1,
    allowExtraParents: true,
    allowExtraChildren: true,
    badge: "Le plus populaire",
  },
  child_only: {
    code: "child_only",
    name: "Enfant seul",
    shortLabel: "Enfant seul",
    description:
      "Inscription pour 1 enfant sans parent pratiquant. Possibilité d'ajouter des frères ou sœurs (+250 € / enfant supplémentaire).",
    basePriceCents: KID_BOXING_PRICES_CENTS.CHILD_ONLY_BASE,
    includedParents: 0,
    includedChildren: 1,
    allowExtraParents: false,
    allowExtraChildren: true,
  },
  family_pack: {
    code: "family_pack",
    name: "Pack Famille",
    shortLabel: "Pack Famille (2P + 3E)",
    description:
      "Tarif préférentiel famille nombreuse correspondant exactement à 2 parents + 3 enfants (150 € d'économie vs tarif unitaire).",
    basePriceCents: KID_BOXING_PRICES_CENTS.FAMILY_PACK,
    includedParents: 2,
    includedChildren: 3,
    allowExtraParents: false,
    allowExtraChildren: false,
    fixedComposition: { parents: 2, children: 3 },
    badge: "Économie 150 €",
  },
};

/**
 * Formate un montant en centimes vers un affichage français propre ("499 €" ou "166,34 €").
 */
export function formatKidBoxingEuros(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.round(cents) : 0;
  const euros = safe / 100;
  const hasCents = safe % 100 !== 0;
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(euros);
}

/**
 * Ajoute N mois calendaires à une date ISO `YYYY-MM-DD` sans dérive de fuseau horaire.
 */
export function addCalendarMonthsIso(baseDateIso: string, monthsToAdd: number): string {
  const match = baseDateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw new Error(`Date de référence invalide : ${baseDateIso}`);
  }
  const year = Number.parseInt(match[1], 10);
  const monthIdx = Number.parseInt(match[2], 10) - 1;
  const day = Number.parseInt(match[3], 10);

  const targetMonthTotal = monthIdx + monthsToAdd;
  const targetYear = year + Math.floor(targetMonthTotal / 12);
  const targetMonth = ((targetMonthTotal % 12) + 12) % 12;
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTargetMonth);

  const y = String(targetYear).padStart(4, "0");
  const m = String(targetMonth + 1).padStart(2, "0");
  const d = String(clampedDay).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Retourne la date du jour en Europe/Paris au format `YYYY-MM-DD`.
 */
export function getTodayParisIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * Répartit un montant entier en centimes en 1, 2 ou 3 échéances exactes.
 * Le reste éventuel (1 ou 2 centimes) est ajouté sur les premières échéances
 * afin que la somme corresponde TOUJOURS exactement au montant total.
 *
 * Exemples :
 * - 49 900 c en 3x -> [16634, 16633, 16633] (166,34 € + 166,33 € + 166,33 € = 499,00 €)
 * - 99 900 c en 3x -> [33300, 33300, 33300] (333,00 € × 3 = 999,00 €)
 */
export function splitInstallmentAmountsCents(
  totalAmountCents: number,
  installmentsCount: KidBoxingInstallmentsCount
): number[] {
  if (!Number.isInteger(totalAmountCents) || totalAmountCents <= 0) {
    throw new Error("Le montant total en centimes doit être un entier strictement positif.");
  }
  if (installmentsCount !== 1 && installmentsCount !== 2 && installmentsCount !== 3) {
    throw new Error("Le nombre d'échéances doit être 1, 2 ou 3.");
  }

  const base = Math.floor(totalAmountCents / installmentsCount);
  const remainder = totalAmountCents % installmentsCount;

  const amounts: number[] = [];
  for (let i = 1; i <= installmentsCount; i++) {
    amounts.push(base + (i <= remainder ? 1 : 0));
  }
  return amounts;
}

/**
 * Calcule le tarif exact et l'échéancier Kid Boxing 2026/2027.
 * Strictement aligné avec la fonction SQL `public.compute_kid_boxing_pricing`.
 */
export function computeKidBoxingPricing(params: {
  formulaCode: KidBoxingFormulaCode;
  parentsCount: number;
  childrenCount: number;
  installmentsCount: KidBoxingInstallmentsCount;
  referenceDateIso?: string;
}):
  | { ok: true; breakdown: KidBoxingPricingBreakdown }
  | { ok: false; code: string; error: string } {
  const { formulaCode, parentsCount, childrenCount, installmentsCount } = params;

  if (!Number.isInteger(parentsCount) || !Number.isInteger(childrenCount)) {
    return {
      ok: false,
      code: "INVALID_COMPOSITION",
      error: "Le nombre de parents et d'enfants doit être un entier.",
    };
  }

  if (installmentsCount !== 1 && installmentsCount !== 2 && installmentsCount !== 3) {
    return {
      ok: false,
      code: "INVALID_INSTALLMENTS_COUNT",
      error: "Le paiement doit être choisi en 1, 2 ou 3 fois.",
    };
  }

  if (parentsCount < 0 || parentsCount > 4 || childrenCount < 1 || childrenCount > 8) {
    return {
      ok: false,
      code: "COMPOSITION_OUT_OF_RANGE",
      error: "Composition familiale hors limites autorisées (1 à 8 enfants, 0 à 4 parents).",
    };
  }

  let baseAmountCents = 0;
  let extraParentsCount = 0;
  let extraParentsAmountCents = 0;
  let extraChildrenCount = 0;
  let extraChildrenAmountCents = 0;

  if (formulaCode === "parent_child") {
    if (parentsCount < 1 || childrenCount < 1) {
      return {
        ok: false,
        code: "INVALID_COMPOSITION",
        error: "La formule Parent + 1 enfant nécessite au moins 1 parent et 1 enfant.",
      };
    }
    baseAmountCents = KID_BOXING_PRICES_CENTS.PARENT_CHILD_BASE;
    extraParentsCount = Math.max(0, parentsCount - 1);
    extraChildrenCount = Math.max(0, childrenCount - 1);
    extraParentsAmountCents = extraParentsCount * KID_BOXING_PRICES_CENTS.EXTRA_PARENT;
    extraChildrenAmountCents = extraChildrenCount * KID_BOXING_PRICES_CENTS.EXTRA_CHILD;
  } else if (formulaCode === "child_only") {
    if (parentsCount !== 0 || childrenCount < 1) {
      return {
        ok: false,
        code: "INVALID_COMPOSITION",
        error:
          "La formule Enfant seul comporte uniquement des enfants (0 parent pratiquant). Sélectionnez « Parent + 1 enfant » si un parent participe.",
      };
    }
    baseAmountCents = KID_BOXING_PRICES_CENTS.CHILD_ONLY_BASE;
    extraChildrenCount = Math.max(0, childrenCount - 1);
    extraChildrenAmountCents = extraChildrenCount * KID_BOXING_PRICES_CENTS.EXTRA_CHILD;
  } else if (formulaCode === "family_pack") {
    if (parentsCount !== 2 || childrenCount !== 3) {
      return {
        ok: false,
        code: "INVALID_FAMILY_PACK_COMPOSITION",
        error:
          "Le Pack Famille (999 €) correspond exactement à 2 parents et 3 enfants. Ajustez la composition ou choisissez une autre formule.",
      };
    }
    baseAmountCents = KID_BOXING_PRICES_CENTS.FAMILY_PACK;
  } else {
    return {
      ok: false,
      code: "INVALID_FORMULA",
      error: "Formule Kid Boxing inconnue.",
    };
  }

  const totalAmountCents =
    baseAmountCents + extraParentsAmountCents + extraChildrenAmountCents;

  const refDate = params.referenceDateIso || getTodayParisIso();
  const amounts = splitInstallmentAmountsCents(totalAmountCents, installmentsCount);
  const installments: KidBoxingInstallmentPreview[] = amounts.map((amountCents, index) => ({
    installmentNumber: index + 1,
    amountCents,
    dueDate: addCalendarMonthsIso(refDate, index),
  }));

  return {
    ok: true,
    breakdown: {
      formulaCode,
      parentsCount,
      childrenCount,
      baseAmountCents,
      extraParentsCount,
      extraParentsAmountCents,
      extraChildrenCount,
      extraChildrenAmountCents,
      totalAmountCents,
      installmentsCount,
      installments,
    },
  };
}
