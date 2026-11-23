/**
 * Configuration centralisée des tarifs des Cours d'Essai Striking Camp.
 * 
 * TARIFS OFFICIELS :
 * - Cours d'essai Small Group / Cours Adulte : 10 €
 * - Cours d'essai Privé : 25 €
 * 
 * Règlement exclusivement sur place au club (aucun paiement en ligne).
 */

export type TrialSessionType = "small_group" | "private";

export interface TrialPricingItem {
  type: TrialSessionType;
  label: string;
  categoryLabel: string;
  price: number; // Prix en euros
  priceFormatted: string;
  badge: string;
  description: string;
}

export const TRIAL_PRICING: Record<TrialSessionType, TrialPricingItem> = {
  small_group: {
    type: "small_group",
    label: "Cours Adulte",
    categoryLabel: "Cours Adulte",
    price: 10,
    priceFormatted: "10 €",
    badge: "Tarif Essai 10 €",
    description: "Séance en petit groupe avec suivi technique personnalisé",
  },
  private: {
    type: "private",
    label: "Individuel",
    categoryLabel: "Cours Individuel",
    price: 25,
    priceFormatted: "25 €",
    badge: "Tarif Essai 25 €",
    description: "Séance individuelle sur-mesure avec le coach Mahfoud",
  },
};

/**
 * Retourne le prix numérique en euros d'un cours d'essai selon son type.
 */
export function getTrialPrice(type: string | null | undefined): number {
  if (type === "private") return TRIAL_PRICING.private.price;
  return TRIAL_PRICING.small_group.price;
}

/**
 * Retourne le prix formaté ("10 €", "25 €") d'un cours d'essai.
 */
export function getTrialPriceFormatted(type: string | null | undefined): string {
  if (type === "private") return TRIAL_PRICING.private.priceFormatted;
  return TRIAL_PRICING.small_group.priceFormatted;
}

/**
 * Retourne le libellé propre du type de cours ("Small Group", "Privé").
 */
export function getTrialTypeLabel(type: string | null | undefined): string {
  if (type === "private") return TRIAL_PRICING.private.label;
  return TRIAL_PRICING.small_group.label;
}

/**
 * Retourne le libellé de catégorie complet ("Small Group", "Cours Privé").
 */
export function getTrialCategoryLabel(type: string | null | undefined): string {
  if (type === "private") return TRIAL_PRICING.private.categoryLabel;
  return TRIAL_PRICING.small_group.categoryLabel;
}
