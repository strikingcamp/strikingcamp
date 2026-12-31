/**
 * Tests Unitaires & Contrats — Phase 2 : Unification des tarifs et données publiques
 *
 * Exécute directement les modules TypeScript réels :
 *   - lib/plans-public.ts
 *   - data/disciplines.ts
 *   - data/faq.ts
 *   - lib/kid-boxing/pricing.ts
 *   - lib/trial-pricing.ts
 *
 * Exécution : node tests/public-pricing-phase2.test.mjs
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const ROOT = process.cwd();

function loadTsModule(relPath, extraRequires = {}) {
  const fullPath = path.join(ROOT, relPath);
  const source = fs.readFileSync(fullPath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  const mod = { exports: {} };
  const customRequire = (id) => {
    if (id in extraRequires) return extraRequires[id];
    throw new Error(`Module inattendu requis par ${relPath}: ${id}`);
  };
  const fn = new Function("exports", "require", "module", transpiled);
  fn(mod.exports, customRequire, mod);
  return mod.exports;
}

const stripeMod = loadTsModule("lib/stripe.ts", {
  stripe: class MockStripe {},
});
const plansPublicMod = loadTsModule("lib/plans-public.ts", {
  "@/lib/stripe": stripeMod,
});
const disciplinesMod = loadTsModule("data/disciplines.ts");
const faqMod = loadTsModule("data/faq.ts");
const kbPricingMod = loadTsModule("lib/kid-boxing/pricing.ts");
const trialPricingMod = loadTsModule("lib/trial-pricing.ts");

// Jeu représentatif de la production réelle public.plans
const PROD_LIKE_ROWS = [
  {
    id: "p-essential",
    code: "adult_essential",
    name: "Essentiel",
    type: "small_group",
    tier: "premium_club",
    commitment: "annual",
    price_cents: 29900,
    private_sessions_per_period: null,
    is_active: true,
    is_digital_plan: false,
    display_order: 1,
    badge_text: null,
    description: "Formule Essentiel administrée.",
    features: [],
  },
  {
    id: "p-all-access",
    code: "adult_all_access",
    name: "All Access",
    type: "small_group",
    tier: "premium_club",
    commitment: "annual",
    price_cents: 79900,
    private_sessions_per_period: null,
    is_active: true,
    is_digital_plan: false,
    display_order: 2,
    badge_text: "Best-seller",
    description: "Accès illimité administré.",
    features: ["Accès illimité", "Défis & Nutrition inclus"],
  },
  {
    id: "p-monthly",
    code: "discovery_monthly",
    name: "Adulte — Sans engagement",
    type: "small_group",
    tier: "adult_monthly",
    commitment: "monthly",
    price_cents: 9900,
    private_sessions_per_period: null,
    is_active: true,
    is_digital_plan: false,
    display_order: 3,
    badge_text: "Sans engagement",
    description: "Accès 30 jours renouvelable.",
    features: [],
  },
  {
    id: "p-kid-legacy",
    code: "kid_boxing_season",
    name: "Kid Boxing",
    type: "small_group",
    tier: "premium_club",
    commitment: "annual",
    price_cents: 25000,
    private_sessions_per_period: null,
    is_active: true,
    is_digital_plan: false,
    display_order: 4,
    badge_text: null,
    description: "Ancienne ligne Kid Boxing.",
    features: [],
  },
  {
    id: "p-priv-monthly",
    code: "priv_monthly_12",
    name: "Cours Individuels - Mensuel",
    type: "private",
    tier: "premium_club",
    commitment: "monthly",
    price_cents: 18000,
    private_sessions_per_period: 8,
    is_active: true,
    is_digital_plan: false,
    display_order: 5,
    badge_text: null,
    description: "Coaching mensuel.",
    features: [],
  },
  {
    id: "p-priv-annual",
    code: "priv_annual_12",
    name: "Cours Individuels - Annuel",
    type: "private",
    tier: "premium_club",
    commitment: "annual",
    price_cents: 15000,
    private_sessions_per_period: 8,
    is_active: true,
    is_digital_plan: false,
    display_order: 6,
    badge_text: null,
    description: "Coaching annuel.",
    features: [],
  },
  {
    id: "p-col-inactive",
    code: "col_annual",
    name: "Collectif - Annuel",
    type: "collective",
    tier: "free",
    commitment: "annual",
    price_cents: 3500,
    private_sessions_per_period: null,
    is_active: false,
    is_digital_plan: false,
    display_order: 6,
    badge_text: null,
    description: null,
    features: [],
  },
  {
    id: "p-dec-1",
    code: "decouverte_1",
    name: "Découverte — 1 séance",
    type: "small_group",
    tier: "credit_pack",
    commitment: null,
    price_cents: 1000,
    private_sessions_per_period: null,
    is_active: true,
    is_digital_plan: false,
    display_order: 7,
    badge_text: "Achat unique",
    description: "Séance unique Small Group sans engagement.",
    features: ["1 séance Small Group sans engagement", "Valable 30 jours"],
  },
  {
    id: "p-dec-3",
    code: "decouverte_3",
    name: "Découverte — 3 séances",
    type: "small_group",
    tier: "credit_pack",
    commitment: null,
    price_cents: 4900,
    private_sessions_per_period: null,
    is_active: false,
    is_digital_plan: false,
    display_order: 8,
    badge_text: "Achat unique",
    description: "Pack découverte 3 séances.",
    features: ["3 séances"],
  },
  {
    id: "p-pack-10",
    code: "pack_10_small_group",
    name: "Pack 10 séances — Cours Adultes",
    type: "small_group",
    tier: "credit_pack",
    commitment: null,
    price_cents: 18000,
    private_sessions_per_period: null,
    is_active: false,
    is_digital_plan: false,
    display_order: 9,
    badge_text: "Achat unique",
    description: "Pack 10 séances.",
    features: ["10 séances Small Group"],
  },
];

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log("🚀 Lancement des tests Phase 2 — Unification tarifs & données publiques...\n");

test("1. Les formules désactivées (is_active=false) ne sont plus proposées publiquement", () => {
  const normalized = PROD_LIKE_ROWS.map((r) => plansPublicMod.normalizePublicPlanRow(r));
  const catalog = plansPublicMod.classifyPublicPlans(normalized);

  // decouverte_3 et pack_10_small_group sont inactifs -> absents
  assert.equal(catalog.pack10, null);
  assert.equal(catalog.discoveryPacks.length, 1);
  assert.equal(catalog.discoveryPacks[0].planCode, "decouverte_1");
  assert.equal(catalog.discoveryPacks[0].priceCents, 1000);
  assert.equal(catalog.discoveryPacks[0].priceEuros, 10);

  // Désactiver adult_essential -> disparaît immédiatement
  const withoutEssential = normalized.map((p) =>
    p.code === "adult_essential" ? { ...p, is_active: false } : p
  );
  const catalog2 = plansPublicMod.classifyPublicPlans(withoutEssential);
  assert.equal(
    catalog2.adultPlans.some((p) => p.code === "adult_essential"),
    false
  );
});

test("2. L'ancienne ligne kid_boxing_season (250 €) est exclue du parcours public d'adhésion", () => {
  const normalized = PROD_LIKE_ROWS.map((r) => plansPublicMod.normalizePublicPlanRow(r));
  const catalog = plansPublicMod.classifyPublicPlans(normalized);

  assert.equal(
    catalog.adultPlans.some((p) => p.code === "kid_boxing_season"),
    false,
    "kid_boxing_season ne doit pas apparaître dans adultPlans"
  );
  assert.deepEqual(
    catalog.adultPlans.map((p) => p.code),
    ["adult_essential", "adult_all_access", "discovery_monthly"]
  );
});

test("3. Respect strict de l'ordre d'affichage display_order", () => {
  const reordered = PROD_LIKE_ROWS.map((r) => {
    if (r.code === "discovery_monthly") return { ...r, display_order: 0 };
    if (r.code === "adult_all_access") return { ...r, display_order: 1 };
    if (r.code === "adult_essential") return { ...r, display_order: 2 };
    return r;
  }).map((r) => plansPublicMod.normalizePublicPlanRow(r));

  const catalog = plansPublicMod.classifyPublicPlans(reordered);
  assert.deepEqual(
    catalog.adultPlans.map((p) => p.code),
    ["discovery_monthly", "adult_all_access", "adult_essential"]
  );
});

test("4. Fusion SESSION_PACKS + public.plans : données commerciales DB + règles techniques préservées", () => {
  const withActivePacks = PROD_LIKE_ROWS.map((r) =>
    r.code === "pack_10_small_group"
      ? {
          ...r,
          is_active: true,
          name: "Pack 10 Liberté",
          price_cents: 19500,
          badge_text: "Nouveau prix",
          description: "Carnet flexible 10 crédits.",
          features: ["10 crédits Small Group", "Parking privé"],
        }
      : r
  ).map((r) => plansPublicMod.normalizePublicPlanRow(r));

  const catalog = plansPublicMod.classifyPublicPlans(withActivePacks);
  assert.ok(catalog.pack10);
  // Données commerciales issues de public.plans :
  assert.equal(catalog.pack10.name, "Pack 10 Liberté");
  assert.equal(catalog.pack10.priceCents, 19500);
  assert.equal(catalog.pack10.priceEuros, 195);
  assert.equal(catalog.pack10.pricePerSessionEuros, 19.5);
  assert.equal(catalog.pack10.badgeText, "Nouveau prix");
  assert.deepEqual(catalog.pack10.features, ["10 crédits Small Group", "Parking privé"]);
  // Règles techniques strictement conservées depuis SESSION_PACKS :
  assert.equal(catalog.pack10.id, "pack_10_small_group");
  assert.equal(catalog.pack10.planCode, "pack_10_small_group");
  assert.equal(catalog.pack10.totalCredits, 10);
  assert.equal(catalog.pack10.validityMonths, 3);
});

test("5. Préparation des slugs déterministes pour les futures pages /tarifs/[slug]", () => {
  assert.equal(plansPublicMod.getPlanSlug({ code: "adult_essential" }), "essentiel");
  assert.equal(plansPublicMod.getPlanSlug({ code: "adult_all_access" }), "all-access");
  assert.equal(plansPublicMod.getPlanSlug({ code: "discovery_monthly" }), "adulte-sans-engagement");
  assert.equal(plansPublicMod.getPlanSlug({ code: "priv_annual_12" }), "cours-individuels-annuel");
  assert.equal(plansPublicMod.getPlanSlug({ code: "priv_monthly_12" }), "cours-individuels-mensuel");
  assert.equal(plansPublicMod.getPlanSlug({ code: "pack_10_small_group" }), "pack-10-seances");
  assert.equal(plansPublicMod.getPlanSlug({ code: "decouverte_1" }), "decouverte-1-seance");
  assert.equal(plansPublicMod.getPlanSlug({ code: "decouverte_3" }), "decouverte-3-seances");
});

test("6. Avantages administrés prioritaires et nombre réel de séances privées (8 ou 12)", () => {
  const normalized = PROD_LIKE_ROWS.map((r) => plansPublicMod.normalizePublicPlanRow(r));
  const allAccess = normalized.find((p) => p.code === "adult_all_access");
  assert.deepEqual(plansPublicMod.getPlanDisplayFeatures(allAccess), [
    "Accès illimité",
    "Défis & Nutrition inclus",
  ]);
  assert.equal(plansPublicMod.getPlanDisplayBadge(allAccess), "Best-seller");

  const priv8 = normalized.find((p) => p.code === "priv_monthly_12");
  const priv8Features = plansPublicMod.getPlanDisplayFeatures(priv8);
  assert.ok(
    priv8Features.some((f) => f.includes("8 séances Cours Individuels")),
    "Un plan privé à 8 séances doit afficher 8 séances et non 12"
  );

  const priv12 = { ...priv8, private_sessions_per_period: 12 };
  const priv12Features = plansPublicMod.getPlanDisplayFeatures(priv12);
  assert.ok(
    priv12Features.some((f) => f.includes("12 séances Cours Individuels")),
    "Un plan privé à 12 séances doit afficher 12 séances"
  );
});

test("7. Catalogue public repositionné (3 disciplines principales adultes + 2 programmes spécifiques, sans Striking MMA ni Boxing Bag/KB Shred)", () => {
  const mainList = disciplinesMod.mainDisciplinesList;
  assert.equal(mainList.length, 3);
  assert.deepEqual(
    mainList.map((d) => d.slug),
    ["kick-boxing", "boxe-thai", "boxe-anglaise"]
  );

  const programsList = disciplinesMod.specificProgramsList;
  assert.equal(programsList.length, 2);
  assert.deepEqual(
    programsList.map((d) => d.slug),
    ["kid-boxing", "lady-striking"]
  );

  assert.equal(disciplinesMod.getDisciplineBySlug("striking"), undefined);
  const boxeAnglaise = disciplinesMod.getDisciplineBySlug("boxe-anglaise");
  assert.ok(boxeAnglaise, "boxe-anglaise doit être réintégrée parmi les disciplines principales");
  assert.equal(boxeAnglaise.kind, "main_discipline");

  // Lady Striking : aucune référence obsolète à 499 € ou 399 €
  const lady = disciplinesMod.getDisciplineBySlug("lady-striking");
  const ladyBlob = JSON.stringify(lady);
  assert.equal(ladyBlob.includes("499"), false, "Lady Striking ne doit plus afficher 499 €");
  assert.equal(ladyBlob.includes("399"), false, "Lady Striking ne doit plus afficher 399 €");

  // Kid Boxing : page discipline recentrée sur l'expérience parent-enfant (aucun tarif dans la fiche discipline)
  const kid = disciplinesMod.getDisciplineBySlug("kid-boxing");
  const kidBlob = JSON.stringify(kid);
  assert.equal(kidBlob.includes("349"), false, "Kid Boxing ne doit plus afficher 349 €");
  assert.equal(kidBlob.includes("350"), false, "La fiche discipline Kid Boxing ne doit plus afficher 350 €");
  assert.equal(kidBlob.includes("499"), false, "La fiche discipline Kid Boxing ne doit plus afficher 499 €");
  assert.equal(kidBlob.includes("999"), false, "La fiche discipline Kid Boxing ne doit plus afficher 999 €");
  assert.equal(kidBlob.includes("€"), false, "La fiche discipline Kid Boxing ne doit plus contenir de prix");

  // FAQ : plus de Boxing Bag / KB Shred comme discipline publique ni d'anciens prix 349 € / 890 €
  const faqBlob = JSON.stringify(faqMod.allFaqItems);
  assert.equal(faqBlob.includes("349 €"), false);
  assert.equal(faqBlob.includes("890 €"), false);
  assert.equal(faqBlob.includes("Boxing Bag"), false);
  assert.equal(faqBlob.includes("KB Shred"), false);
});

test("8. Conservation intacte des règles tarifaires Kid Boxing (lib/kid-boxing/pricing.ts) et Cours d'essai (lib/trial-pricing.ts)", () => {
  assert.equal(kbPricingMod.KID_BOXING_PRICES_CENTS.CHILD_ONLY_BASE, 35000);
  assert.equal(kbPricingMod.KID_BOXING_PRICES_CENTS.PARENT_CHILD_BASE, 49900);
  assert.equal(kbPricingMod.KID_BOXING_PRICES_CENTS.EXTRA_CHILD, 25000);
  assert.equal(kbPricingMod.KID_BOXING_PRICES_CENTS.EXTRA_PARENT, 15000);
  assert.equal(kbPricingMod.KID_BOXING_PRICES_CENTS.FAMILY_PACK, 99900);

  assert.equal(trialPricingMod.TRIAL_PRICING.small_group.price, 10);
  assert.equal(trialPricingMod.TRIAL_PRICING.private.price, 25);
});

test("9. Contrôle anti-hardcoding des composants publics (PricingSection, DiscoveryPageView, MembershipOnboardingView, MemberCreditsCard)", () => {
  const pricingSrc = fs.readFileSync(
    path.join(ROOT, "components/sections/PricingSection.tsx"),
    "utf8"
  );
  const discoverySrc = fs.readFileSync(
    path.join(ROOT, "components/sections/DiscoveryPageView.tsx"),
    "utf8"
  );
  const onboardingSrc = fs.readFileSync(
    path.join(ROOT, "components/membre/MembershipOnboardingView.tsx"),
    "utf8"
  );
  const creditsSrc = fs.readFileSync(
    path.join(ROOT, "components/membre/MemberCreditsCard.tsx"),
    "utf8"
  );

  // PricingSection ne doit plus contenir de prix de packs ni de fallback hardcodé 399 / 899 / 349 / 180
  assert.equal(pricingSrc.includes("adult_essential: 399"), false);
  assert.equal(pricingSrc.includes("180 €"), false);
  assert.equal(pricingSrc.includes("12 séances individuelles"), false);
  assert.ok(pricingSrc.includes('href="/kid-boxing"'));
  assert.ok(pricingSrc.includes("KID_BOXING_FORMULAS"));

  // DiscoveryPageView ne doit plus contenir 20 € / 49 € / 89 € en dur
  assert.equal(discoverySrc.includes("20 €"), false);
  assert.equal(discoverySrc.includes("49 €"), false);
  assert.equal(discoverySrc.includes("89 €/mois"), false);

  // MembershipOnboardingView & MemberCreditsCard ne doivent plus afficher 180 € en dur ni 12 séances en dur
  assert.equal(onboardingSrc.includes("180 €"), false);
  assert.equal(onboardingSrc.includes("12 séances individuelles par mois"), false);
  assert.ok(onboardingSrc.includes('href="/kid-boxing"'));
  assert.equal(creditsSrc.includes("180 €"), false);
});

console.log(`\n🎉 TOUS LES TESTS PHASE 2 ONT RÉUSSI (${passed}/9) !\n`);
