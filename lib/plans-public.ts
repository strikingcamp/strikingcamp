import { SESSION_PACKS, type SessionPackDefinition } from "@/lib/stripe";

/**
 * Représentation normalisée d'une formule publique issue de `public.plans`.
 * Source unique de référence pour `/tarifs`, `/cours-decouverte`, `/membre/adhesion`
 * et les composants commerciaux publics.
 */
export interface PublicPlan {
  id: string;
  name: string;
  code: string | null;
  type: string;
  tier: string | null;
  commitment: "monthly" | "annual" | "once" | string | null;
  price_cents: number;
  private_sessions_per_period: number | null;
  allows_private?: boolean | null;
  allows_small_group?: boolean | null;
  allows_collective?: boolean | null;
  is_active: boolean;
  is_digital_plan: boolean;
  display_order: number;
  description: string | null;
  features: string[];
  badge_text: string | null;
}

/**
 * Pack de séances résolu :
 * - Identifiants techniques, crédits et validités issus de `SESSION_PACKS` (règles SQL inchangées)
 * - Nom, prix, description, avantages, badge et ordre d'affichage issus de `public.plans`
 */
export interface ResolvedSessionPack extends SessionPackDefinition {
  planId: string;
  slug: string;
  isActive: boolean;
  displayOrder: number;
  features: string[];
  pricePerSessionEuros: number | null;
}

const CREDIT_PACK_CODES = new Set([
  "pack_10_small_group",
  "decouverte_1",
  "decouverte_3",
]);

/**
 * Mapping déterministe code -> slug préparé pour les futures pages `/tarifs/[slug]` (Phase 3).
 */
export const PLAN_CODE_TO_SLUG: Record<string, string> = {
  adult_essential: "essentiel",
  adult_all_access: "all-access",
  discovery_monthly: "adulte-sans-engagement",
  adult_monthly: "adulte-sans-engagement",
  priv_annual_12: "cours-individuels-annuel",
  priv_annual_8: "cours-individuels-annuel",
  priv_monthly_12: "cours-individuels-mensuel",
  priv_monthly_8: "cours-individuels-mensuel",
  pack_10_small_group: "pack-10-seances",
  decouverte_1: "decouverte-1-seance",
  decouverte_3: "decouverte-3-seances",
};

export function slugifyPlanText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function getPlanSlug(plan: { code?: string | null; name?: string | null; id?: string }): string {
  const code = (plan.code || "").trim().toLowerCase();
  if (code && PLAN_CODE_TO_SLUG[code]) {
    return PLAN_CODE_TO_SLUG[code];
  }
  if (code) {
    return slugifyPlanText(code.replace(/_/g, "-"));
  }
  if (plan.name) {
    return slugifyPlanText(plan.name);
  }
  return plan.id || "formule";
}

export function isPublicCreditPack(plan: {
  code?: string | null;
  tier?: string | null;
  commitment?: string | null;
}): boolean {
  const code = (plan.code || "").trim().toLowerCase();
  const tier = (plan.tier || "").trim().toLowerCase();
  const commitment = (plan.commitment || "").trim().toLowerCase();
  return tier === "credit_pack" || commitment === "once" || CREDIT_PACK_CODES.has(code);
}

/**
 * Identifie l'ancienne formule `kid_boxing_season` (250 €) qui reste intacte dans `public.plans`
 * mais n'est plus proposée dans les parcours publics au profit de `/kid-boxing` (`lib/kid-boxing/pricing.ts`).
 */
export function isLegacyKidBoxingPlan(plan: {
  code?: string | null;
  name?: string | null;
}): boolean {
  const code = (plan.code || "").trim().toLowerCase();
  return code === "kid_boxing_season" || code === "kid_boxing";
}

export function normalizePublicFeatures(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function normalizePublicPlanRow(row: Record<string, unknown>): PublicPlan {
  const code = typeof row.code === "string" && row.code.trim() !== "" ? row.code.trim() : null;
  const tier = typeof row.tier === "string" && row.tier.trim() !== "" ? row.tier.trim() : null;
  const rawCommitment =
    typeof row.commitment === "string" && row.commitment.trim() !== ""
      ? row.commitment.trim().toLowerCase()
      : null;

  const isPack = isPublicCreditPack({ code, tier, commitment: rawCommitment });

  return {
    id: String(row.id || ""),
    name: typeof row.name === "string" && row.name.trim() !== "" ? row.name.trim() : "Formule",
    code,
    type: String(row.type || "small_group").trim().toLowerCase(),
    tier,
    commitment: isPack ? rawCommitment : rawCommitment || "monthly",
    price_cents: typeof row.price_cents === "number" && Number.isFinite(row.price_cents) ? Math.round(row.price_cents) : 0,
    private_sessions_per_period:
      typeof row.private_sessions_per_period === "number" && Number.isFinite(row.private_sessions_per_period)
        ? row.private_sessions_per_period
        : null,
    allows_private: typeof row.allows_private === "boolean" ? row.allows_private : null,
    allows_small_group: typeof row.allows_small_group === "boolean" ? row.allows_small_group : null,
    allows_collective: typeof row.allows_collective === "boolean" ? row.allows_collective : null,
    is_active: row.is_active !== false,
    is_digital_plan: row.is_digital_plan === true,
    display_order:
      typeof row.display_order === "number" && Number.isFinite(row.display_order)
        ? row.display_order
        : 0,
    description:
      typeof row.description === "string" && row.description.trim() !== ""
        ? row.description.trim()
        : null,
    features: normalizePublicFeatures(row.features),
    badge_text:
      typeof row.badge_text === "string" && row.badge_text.trim() !== ""
        ? row.badge_text.trim()
        : null,
  };
}

export function sortPublicPlans<T extends { display_order?: number | null; name: string }>(plans: T[]): T[] {
  return [...plans].sort((a, b) => {
    const orderDiff = (a.display_order ?? 0) - (b.display_order ?? 0);
    if (orderDiff !== 0) return orderDiff;
    return a.name.localeCompare(b.name, "fr");
  });
}

export function formatPlanPriceEuros(priceCents: number): string {
  const safe = Number.isFinite(priceCents) ? Math.round(priceCents) : 0;
  const euros = safe / 100;
  const hasCents = safe % 100 !== 0;
  return euros.toLocaleString("fr-FR", {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  });
}

export function getPlanPeriodSuffix(plan: Pick<PublicPlan, "type" | "commitment" | "code" | "tier">): string {
  if (isPublicCreditPack(plan)) return "/ paiement unique";
  if (plan.type === "private" || plan.commitment === "monthly" || plan.code === "discovery_monthly") {
    return "/ mois";
  }
  return "/ saison";
}

export function getPlanCommitmentLabel(plan: Pick<PublicPlan, "type" | "commitment" | "code" | "tier">): string {
  if (isPublicCreditPack(plan)) return "Achat unique";
  if (plan.code === "discovery_monthly" || plan.tier === "adult_monthly") {
    return "Mensuel · Sans engagement";
  }
  if (plan.commitment === "annual") return "Annuel";
  if (plan.commitment === "monthly") return "Mensuel · Sans engagement";
  return "Standard";
}

/**
 * Retourne le badge commercial administré en priorité, avec un repli sobre si non renseigné en base.
 */
export function getPlanDisplayBadge(plan: PublicPlan): string {
  if (plan.badge_text && plan.badge_text.trim() !== "") {
    return plan.badge_text.trim();
  }
  const code = (plan.code || "").toLowerCase();
  if (code === "adult_essential") return "1 discipline au choix";
  if (code === "adult_all_access") return "Accès total illimité";
  if (code === "discovery_monthly" || plan.tier === "adult_monthly") return "Sans engagement";
  if (plan.type === "private" && plan.commitment === "annual") return "Engagement annuel";
  if (plan.type === "private" && plan.commitment === "monthly") return "Sans engagement";
  if (isPublicCreditPack(plan)) return "Achat unique";
  return plan.commitment === "annual" ? "Annuel" : "Mensuel";
}

export const LEGACY_GENERIC_PLAN_DESCRIPTION =
  "Accès complet aux cours physiques du club Striking Camp";

export const OFFICIAL_FALLBACK_PLAN_DESCRIPTIONS: Record<string, string> = {
  adult_essential:
    "La formule idéale pour s’entraîner régulièrement dans sa discipline de prédilection avec un encadrement technique rigoureux.",
  adult_all_access:
    "L’accès complet et illimité à l’ensemble des disciplines adultes pour progresser sur tous les aspects du combat.",
  discovery_monthly:
    "La liberté totale pour s’entraîner en accès illimité renouvelable chaque mois sans engagement de durée.",
  priv_monthly_12:
    "Un accompagnement personnalisé pour travailler votre technique, progresser à votre rythme et atteindre vos objectifs.",
  priv_monthly_8:
    "Un accompagnement personnalisé pour travailler votre technique, progresser à votre rythme et atteindre vos objectifs.",
  priv_annual_12:
    "Un suivi individuel sur la durée pour construire une progression solide et développer pleinement votre potentiel.",
  priv_annual_8:
    "Un suivi individuel sur la durée pour construire une progression solide et développer pleinement votre potentiel.",
};

/**
 * Retourne la description administrée dans `public.plans` en priorité.
 * Si la colonne est vide ou contient encore l'ancien texte générique non personnalisé,
 * bascule proprement sur les descriptions commerciales officielles en fallback.
 */
export function getPlanDisplayDescription(plan: PublicPlan): string {
  const rawDesc = plan.description?.trim() || "";
  if (rawDesc !== "" && rawDesc !== LEGACY_GENERIC_PLAN_DESCRIPTION) {
    return rawDesc;
  }
  const code = (plan.code || "").toLowerCase();
  if (code && OFFICIAL_FALLBACK_PLAN_DESCRIPTIONS[code]) {
    return OFFICIAL_FALLBACK_PLAN_DESCRIPTIONS[code];
  }
  if (plan.type === "private") {
    return plan.commitment === "annual"
      ? OFFICIAL_FALLBACK_PLAN_DESCRIPTIONS.priv_annual_12
      : OFFICIAL_FALLBACK_PLAN_DESCRIPTIONS.priv_monthly_12;
  }
  if (plan.commitment === "monthly" || plan.tier === "adult_monthly") {
    return OFFICIAL_FALLBACK_PLAN_DESCRIPTIONS.discovery_monthly;
  }
  return "Formule d'entraînement encadrée au Striking Camp Marseille.";
}

/**
 * Retourne les avantages administrés (`public.plans.features`) dès qu'ils sont renseignés.
 * Repli dynamique (notamment sur `private_sessions_per_period`) uniquement tant que `features` est vide en base.
 */
export function getPlanDisplayFeatures(plan: PublicPlan): string[] {
  if (plan.features && plan.features.length > 0) {
    return plan.features;
  }

  const code = (plan.code || "").toLowerCase();
  if (code === "adult_essential") {
    return [
      "1 discipline au choix (dont Lady Striking)",
      "Jusqu'à 3 séances par semaine en groupe réduit",
      "Tous niveaux (débutant à confirmé)",
      "Espace membre & réservation sur le planning",
      "Parking privé inclus",
    ];
  }
  if (code === "adult_all_access") {
    return [
      "Accès illimité à tous les cours adultes",
      "Toutes les disciplines adultes incluses",
      "Accès aux Défis, Espace Nutrition & programmes physiques",
      "Espace membre & réservation sur le planning",
      "Parking privé inclus",
    ];
  }
  if (code === "discovery_monthly" || plan.tier === "adult_monthly") {
    return [
      "Accès illimité aux cours adultes pendant 30 jours",
      "Toutes les disciplines adultes incluses",
      "Sans engagement de durée, renouvelable chaque mois",
      "Espace membre & réservation libre sur le planning",
      "Parking privé inclus",
    ];
  }
  if (plan.type === "private") {
    const sessions = plan.private_sessions_per_period ?? 8;
    if (plan.commitment === "annual") {
      return [
        `${sessions} séances Cours Individuels par mois (petit effectif de 4 à 6 pratiquants avec suivi individualisé)`,
        "Accès illimité All Access aux cours adultes",
        "Accès complet à l'Espace Défis & Nutrition",
        "Programmation personnalisée & parking privé inclus",
      ];
    }
    return [
      `${sessions} séances Cours Individuels par mois (petit effectif de 4 à 6 pratiquants avec suivi individualisé)`,
      "Accès illimité aux cours adultes",
      "Accompagnement technique individualisé avec le coach",
      "Parking privé sécurisé inclus",
    ];
  }
  if (code === "pack_10_small_group") {
    return [
      "10 crédits en groupe réduit",
      "Valable 3 mois (90 jours)",
      "Accès à toutes les disciplines adultes",
      "Réservation libre sur le planning & parking privé",
    ];
  }
  if (code === "decouverte_1") {
    return [
      "1 séance en groupe réduit",
      "Sans engagement",
      "Validité 30 jours",
    ];
  }
  if (code === "decouverte_3") {
    return [
      "3 séances en groupe réduit",
      "Sans engagement",
      "Validité 30 jours",
    ];
  }
  return ["Encadrement en groupe réduit", "Parking privé inclus"];
}

/**
 * Fusionne une définition technique de `SESSION_PACKS` avec sa ligne administrée dans `public.plans`.
 * Retourne `null` si le plan est absent ou désactivé (`is_active === false`).
 */
export function mergePackWithPublicPlan(
  packCode: "decouverte_1" | "decouverte_3" | "pack_10_small_group",
  plans: PublicPlan[]
): ResolvedSessionPack | null {
  const techDef = SESSION_PACKS[packCode];
  if (!techDef) return null;

  const dbPlan = plans.find(
    (p) => (p.code || "").toLowerCase() === packCode && p.is_active === true
  );
  if (!dbPlan) return null;

  const priceCents = dbPlan.price_cents;
  const priceEuros = Math.round(priceCents) / 100;
  const pricePerSessionEuros =
    techDef.totalCredits > 0 ? Math.round((priceCents / techDef.totalCredits)) / 100 : null;

  return {
    ...techDef,
    // Données commerciales administrées depuis public.plans :
    planId: dbPlan.id,
    slug: getPlanSlug(dbPlan),
    name: dbPlan.name,
    priceCents,
    priceEuros,
    description: getPlanDisplayDescription(dbPlan),
    badgeText: getPlanDisplayBadge(dbPlan),
    features: getPlanDisplayFeatures(dbPlan),
    displayOrder: dbPlan.display_order,
    isActive: true,
    pricePerSessionEuros,
  };
}

export interface ClassifiedPublicCatalog {
  adultPlans: PublicPlan[];
  privatePlans: PublicPlan[];
  pack10: ResolvedSessionPack | null;
  discoveryPacks: ResolvedSessionPack[];
  monthlyDiscoveryPlan: PublicPlan | null;
  essentialPlan: PublicPlan | null;
}

/**
 * Classe proprement les formules actives issues de `public.plans` par section commerciale.
 * - Exclut strictement toute formule `is_active === false`.
 * - Exclut l'ancienne formule `kid_boxing_season` (gérée via `/kid-boxing` et `lib/kid-boxing/pricing.ts`).
 * - Préserve l'ordre administré `display_order`.
 */
export function classifyPublicPlans(plans: PublicPlan[]): ClassifiedPublicCatalog {
  const activePlans = sortPublicPlans(plans.filter((p) => p.is_active === true));

  const adultPlans = activePlans.filter((p) => {
    if (isPublicCreditPack(p)) return false;
    if (isLegacyKidBoxingPlan(p)) return false;
    if (p.type === "private" || p.type === "collective") return false;
    if (p.is_digital_plan && p.tier === "premium_digital") return false;
    if (p.tier === "free") return false;
    return true;
  });

  const privatePlans = activePlans.filter(
    (p) => p.type === "private" && !isPublicCreditPack(p)
  );

  const pack10 = mergePackWithPublicPlan("pack_10_small_group", activePlans);

  const discoveryPacks = (["decouverte_1", "decouverte_3"] as const)
    .map((code) => mergePackWithPublicPlan(code, activePlans))
    .filter((pack): pack is ResolvedSessionPack => pack !== null)
    .sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name, "fr"));

  const monthlyDiscoveryPlan =
    activePlans.find(
      (p) =>
        (p.code || "").toLowerCase() === "discovery_monthly" ||
        (p.code || "").toLowerCase() === "adult_monthly" ||
        p.tier === "adult_monthly"
    ) || null;

  const essentialPlan =
    activePlans.find((p) => (p.code || "").toLowerCase() === "adult_essential") || null;

  return {
    adultPlans,
    privatePlans,
    pack10,
    discoveryPacks,
    monthlyDiscoveryPlan,
    essentialPlan,
  };
}

/**
 * Retourne la liste ordonnée des formules publiques éligibles au catalogue `/tarifs/[slug]`.
 * Exclut strictement les formules inactives (`is_active = false`), les offres `free`/`collective`,
 * les offres 100 % digitales non physiques et l'ancienne ligne `kid_boxing_season`.
 */
export function getEligibleCatalogPlans(plans: PublicPlan[]): PublicPlan[] {
  const activePlans = sortPublicPlans(plans.filter((p) => p.is_active === true));
  return activePlans.filter((p) => {
    if (isLegacyKidBoxingPlan(p)) return false;
    if (p.type === "collective" || p.tier === "free") return false;
    if (p.is_digital_plan && p.tier === "premium_digital") return false;
    return true;
  });
}

/**
 * Résout une formule active du catalogue public à partir de son slug `/tarifs/[slug]`.
 * Retourne `null` si le slug est inconnu ou si la formule est désactivée (`is_active = false`).
 */
export function findPublicPlanBySlug(
  slug: string,
  plans: PublicPlan[]
): PublicPlan | null {
  const cleanSlug = slug.trim().toLowerCase();
  if (!cleanSlug) return null;

  const eligible = getEligibleCatalogPlans(plans);
  return eligible.find((plan) => getPlanSlug(plan) === cleanSlug) || null;
}

/**
 * Retourne les slugs dédupliqués de toutes les formules actives du catalogue public.
 */
export function getActiveCatalogPlanSlugs(plans: PublicPlan[]): string[] {
  const seen = new Set<string>();
  const slugs: string[] = [];
  for (const plan of getEligibleCatalogPlans(plans)) {
    const slug = getPlanSlug(plan);
    if (!seen.has(slug)) {
      seen.add(slug);
      slugs.push(slug);
    }
  }
  return slugs;
}

/**
 * Retourne les autres formules actives du catalogue pour le maillage interne en bas de page détail.
 */
export function getOtherCatalogPlans(
  currentPlan: PublicPlan,
  plans: PublicPlan[]
): PublicPlan[] {
  const currentSlug = getPlanSlug(currentPlan);
  return getEligibleCatalogPlans(plans).filter(
    (p) => p.id !== currentPlan.id && getPlanSlug(p) !== currentSlug
  );
}

/**
 * Retourne l'URL du parcours d'adhésion existant pour une formule classique,
 * ou `null` pour les packs de crédits traités via le flux de demande de pack.
 */
export function getPlanMembershipHref(plan: PublicPlan): string | null {
  if (isPublicCreditPack(plan)) return null;
  if (isLegacyKidBoxingPlan(plan)) return "/kid-boxing";
  return plan.code
    ? `/membre/adhesion?plan=${encodeURIComponent(plan.code)}`
    : "/membre/adhesion";
}

