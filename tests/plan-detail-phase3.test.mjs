/**
 * Tests Unitaires & Contrats — Phase 3 : Pages de détail tarifaires (/tarifs/[slug])
 *
 * Exécution : node tests/plan-detail-phase3.test.mjs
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
const editorialMod = loadTsModule("data/plan-details.ts", {
  "@/lib/plans-public": plansPublicMod,
});

const SAMPLE_PLANS = [
  {
    id: "p1",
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
    description: "Description Essentiel",
    features: [],
  },
  {
    id: "p2",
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
    badge_text: "Recommandée",
    description: "Description All Access",
    features: ["Illimité", "Défis & Nutrition"],
  },
  {
    id: "p3",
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
    description: "Accès 30 jours",
    features: [],
  },
  {
    id: "p4",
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
    description: "Ancienne ligne Kid",
    features: [],
  },
  {
    id: "p5",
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
    description: "Privé mensuel",
    features: [],
  },
  {
    id: "p6",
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
    description: "Privé annuel",
    features: [],
  },
  {
    id: "p7",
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
    description: "1 séance",
    features: ["1 séance Small Group"],
  },
  {
    id: "p8",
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
    description: "3 séances",
    features: ["3 séances Small Group"],
  },
  {
    id: "p9",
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
    description: "Pack 10",
    features: ["10 séances Small Group"],
  },
].map((r) => plansPublicMod.normalizePublicPlanRow(r));

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log("🚀 Lancement des tests Phase 3 — Pages de détail /tarifs/[slug]...\n");

test("1. Résolution exacte de tous les slugs actifs via findPublicPlanBySlug", () => {
  assert.equal(plansPublicMod.findPublicPlanBySlug("essentiel", SAMPLE_PLANS)?.code, "adult_essential");
  assert.equal(plansPublicMod.findPublicPlanBySlug("all-access", SAMPLE_PLANS)?.code, "adult_all_access");
  assert.equal(plansPublicMod.findPublicPlanBySlug("adulte-sans-engagement", SAMPLE_PLANS)?.code, "discovery_monthly");
  assert.equal(plansPublicMod.findPublicPlanBySlug("cours-individuels-mensuel", SAMPLE_PLANS)?.code, "priv_monthly_12");
  assert.equal(plansPublicMod.findPublicPlanBySlug("cours-individuels-annuel", SAMPLE_PLANS)?.code, "priv_annual_12");
  assert.equal(plansPublicMod.findPublicPlanBySlug("decouverte-1-seance", SAMPLE_PLANS)?.code, "decouverte_1");
});

test("2. Les formules inactives (is_active=false), legacy kid_boxing_season et slugs inconnus retournent null (-> 404)", () => {
  assert.equal(plansPublicMod.findPublicPlanBySlug("decouverte-3-seances", SAMPLE_PLANS), null);
  assert.equal(plansPublicMod.findPublicPlanBySlug("pack-10-seances", SAMPLE_PLANS), null);
  assert.equal(plansPublicMod.findPublicPlanBySlug("kid-boxing-season", SAMPLE_PLANS), null);
  assert.equal(plansPublicMod.findPublicPlanBySlug("slug-inexistant", SAMPLE_PLANS), null);
});

test("3. getActiveCatalogPlanSlugs retourne uniquement les slugs actifs dans l'ordre display_order", () => {
  const slugs = plansPublicMod.getActiveCatalogPlanSlugs(SAMPLE_PLANS);
  assert.deepEqual(slugs, [
    "essentiel",
    "all-access",
    "adulte-sans-engagement",
    "cours-individuels-mensuel",
    "cours-individuels-annuel",
    "decouverte-1-seance",
  ]);
});

test("4. getOtherCatalogPlans exclut la formule courante et ne propose que des formules actives", () => {
  const essential = plansPublicMod.findPublicPlanBySlug("essentiel", SAMPLE_PLANS);
  const others = plansPublicMod.getOtherCatalogPlans(essential, SAMPLE_PLANS);
  assert.equal(others.some((p) => p.code === "adult_essential"), false);
  assert.equal(others.some((p) => p.is_active === false), false);
  assert.equal(others.length, 5);
});

test("5. Parcours d'inscription : URLs /membre/adhesion?plan=... pour classiques et null (modale pack) pour packs", () => {
  const essential = plansPublicMod.findPublicPlanBySlug("essentiel", SAMPLE_PLANS);
  assert.equal(plansPublicMod.getPlanMembershipHref(essential), "/membre/adhesion?plan=adult_essential");

  const privAnnual = plansPublicMod.findPublicPlanBySlug("cours-individuels-annuel", SAMPLE_PLANS);
  assert.equal(plansPublicMod.getPlanMembershipHref(privAnnual), "/membre/adhesion?plan=priv_annual_12");

  const dec1 = plansPublicMod.findPublicPlanBySlug("decouverte-1-seance", SAMPLE_PLANS);
  assert.equal(plansPublicMod.getPlanMembershipHref(dec1), null);
});

test("6. Contenu éditorial séparé (data/plan-details.ts) : zéro prix de formule codé en dur", () => {
  const allEligible = SAMPLE_PLANS.filter((p) => p.code !== "kid_boxing_season");
  for (const plan of allEligible) {
    const ed = editorialMod.getPlanEditorialContent(plan);
    assert.ok(ed.subtitle.length > 10, `Sous-titre manquant pour ${plan.code}`);
    assert.ok(ed.accessibleDisciplines.length >= 3, `Disciplines manquantes pour ${plan.code}`);
    assert.ok(ed.conditions.length >= 3, `Conditions manquantes pour ${plan.code}`);
    assert.ok(ed.faq.length >= 2, `FAQ manquante pour ${plan.code}`);

    const serialized = JSON.stringify(ed);
    for (const forbidden of ["299 €", "399 €", "499 €", "799 €", "899 €", "890 €", "349 €", "180 €", "150 €", "20 €", "49 €"]) {
      assert.equal(
        serialized.includes(forbidden),
        false,
        `Prix codé en dur "${forbidden}" interdit dans data/plan-details.ts pour ${plan.code}`
      );
    }
  }
});

test("7. Contrat UI & SEO : /tarifs -> 'Découvrir la formule', /tarifs/[slug] -> 'Choisir cette formule', SEO + sitemap", () => {
  const pricingSrc = fs.readFileSync(path.join(ROOT, "components/sections/PricingSection.tsx"), "utf8");
  const detailViewSrc = fs.readFileSync(path.join(ROOT, "components/sections/PlanDetailView.tsx"), "utf8");
  const detailPageSrc = fs.readFileSync(path.join(ROOT, "app/tarifs/[slug]/page.tsx"), "utf8");
  const sitemapSrc = fs.readFileSync(path.join(ROOT, "app/sitemap.ts"), "utf8");

  assert.ok(pricingSrc.includes("Découvrir la formule"));
  assert.ok(pricingSrc.includes("/tarifs/${slug}"));
  assert.equal(pricingSrc.includes("Choisir cette formule"), false, "/tarifs doit ouvrir les pages de détail");

  assert.ok(detailViewSrc.includes("Choisir cette formule"));
  assert.ok(detailViewSrc.includes("Découvrir les"));
  assert.ok(detailViewSrc.includes("submitPackRequest"));

  assert.ok(detailPageSrc.includes("generateMetadata"));
  assert.ok(detailPageSrc.includes("canonical"));
  assert.ok(detailPageSrc.includes('"@type": "Offer"'));
  assert.ok(detailPageSrc.includes('"@type": "BreadcrumbList"'));
  assert.ok(detailPageSrc.includes('"@type": "FAQPage"'));
  assert.ok(detailPageSrc.includes("notFound()"));
  assert.ok(detailPageSrc.includes('redirect("/kid-boxing")'));

  assert.ok(sitemapSrc.includes("getActiveCatalogPlanSlugs"));
  assert.ok(sitemapSrc.includes("/tarifs/${slug}"));
});

console.log(`\n🎉 TOUS LES TESTS PHASE 3 ONT RÉUSSI (${passed}/7) !\n`);
