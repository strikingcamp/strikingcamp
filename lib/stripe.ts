import Stripe from "stripe";

/**
 * Client Stripe côté serveur pour le Striking Camp.
 * STRICTEMENT utilisé côté serveur (Server Actions, Route Handlers).
 * Ne JAMAIS importer ni exposer côté client.
 */
let _stripeInstance: Stripe | null = null;

/**
 * Indique si la clé secrète Stripe est réellement configurée côté serveur.
 * Ne jamais simuler un paiement lorsque cette fonction retourne `false`.
 */
export function isStripeConfigured(): boolean {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  return Boolean(key && key.startsWith("sk_") && key !== "sk_test_placeholder");
}

export function getStripe(): Stripe {
  if (!_stripeInstance) {
    const key = process.env.STRIPE_SECRET_KEY?.trim();
    if (!key || !key.startsWith("sk_") || key === "sk_test_placeholder") {
      throw new Error(
        "STRIPE_NOT_CONFIGURED: La variable serveur STRIPE_SECRET_KEY est absente ou invalide."
      );
    }
    _stripeInstance = new Stripe(key, {
      apiVersion: "2025-02-24.acacia" as Stripe.LatestApiVersion,
      appInfo: {
        name: "Striking Camp",
        version: "1.0.0",
      },
    });
  }
  return _stripeInstance;
}

export const stripe = new Proxy({} as Stripe, {
  get(_target, prop) {
    const client = getStripe();
    const value = (client as unknown as Record<PropertyKey, unknown>)[prop];
    if (typeof value === "function") {
      return value.bind(client);
    }
    return value;
  },
});

/**
 * Définition technique des offres de Packs de Séances et Formules découverte.
 * Les crédits et durées de validité restent la référence technique côté backend ;
 * les tarifs commerciaux officiels proviennent toujours en priorité de `public.plans`
 * (via `mergePackWithPublicPlan`). Les valeurs `priceCents` ci-dessous sont alignées
 * sur `public.plans` uniquement comme référence de secours (Stripe reste désactivé).
 */
export interface SessionPackDefinition {
  id: "decouverte_1" | "decouverte_3" | "pack_10_small_group" | "discovery_monthly";
  planCode: string;
  name: string;
  priceCents: number; // en centimes aligné sur public.plans (ex: 1000 = 10 €)
  priceEuros: number;
  totalCredits: number; // 0 pour accès illimité
  isUnlimited?: boolean;
  validityDays?: number; // 30 jours
  validityMonths?: number; // 3 mois
  description: string;
  badgeText: string;
}

export const SESSION_PACKS: Record<string, SessionPackDefinition> = {
  decouverte_1: {
    id: "decouverte_1",
    planCode: "decouverte_1",
    name: "Découverte — 1 séance",
    priceCents: 1000,
    priceEuros: 10,
    totalCredits: 1,
    validityDays: 30,
    description: "1 séance Cours Adultes sans engagement, valable 30 jours.",
    badgeText: "Achat unique",
  },
  discovery_monthly: {
    id: "discovery_monthly",
    planCode: "discovery_monthly",
    name: "Adulte — Sans engagement",
    priceCents: 9000,
    priceEuros: 90,
    totalCredits: 0,
    isUnlimited: true,
    validityDays: 30,
    description: "Accès illimité aux cours adultes pendant 30 jours, sans engagement et renouvelable chaque mois.",
    badgeText: "Sans engagement",
  },
  decouverte_3: {
    id: "decouverte_3",
    planCode: "decouverte_3",
    name: "Découverte — 3 séances",
    priceCents: 4900,
    priceEuros: 49,
    totalCredits: 3,
    validityDays: 30,
    description: "Pack découverte 3 séances Cours Adultes, valable 30 jours.",
    badgeText: "Achat unique",
  },
  pack_10_small_group: {
    id: "pack_10_small_group",
    planCode: "pack_10_small_group",
    name: "Pack 10 séances — Cours Adultes",
    priceCents: 18000,
    priceEuros: 180,
    totalCredits: 10,
    validityMonths: 3,
    description: "Pack 10 séances Cours Adultes avec suivi personnalisé, valable 3 mois.",
    badgeText: "Achat unique",
  },
};

/**
 * Calcule déterministement la date d'expiration d'un pack à compter d'une date de départ.
 */
export function computePackExpirationDate(
  packOrId: string | SessionPackDefinition,
  startDate: Date = new Date()
): Date {
  const pack = typeof packOrId === "string" ? SESSION_PACKS[packOrId] : packOrId;
  const expiresAt = new Date(startDate.getTime());

  if (pack?.validityMonths) {
    expiresAt.setMonth(expiresAt.getMonth() + pack.validityMonths);
  } else if (pack?.validityDays) {
    expiresAt.setDate(expiresAt.getDate() + pack.validityDays);
  } else {
    // Par défaut 30 jours
    expiresAt.setDate(expiresAt.getDate() + 30);
  }

  return expiresAt;
}
