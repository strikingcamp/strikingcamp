import test from "node:test";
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
      esModuleInterop: true,
    },
    fileName: fullPath,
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
  stripe: class FakeStripe {},
});
const plansPublicMod = loadTsModule("lib/plans-public.ts", {
  "@/lib/stripe": stripeMod,
});
const kbTypesMod = loadTsModule("lib/kid-boxing/types.ts");
const kbPricingMod = loadTsModule("lib/kid-boxing/pricing.ts", {
  "./types": kbTypesMod,
});
const adminMod = loadTsModule("lib/supabase/admin.ts", {
  "@supabase/supabase-js": {},
  "@/data/events": { clubEvents: [] },
  "@/lib/auth-helpers": {},
});

function createFakePlansSupabase(rows) {
  const db = rows.map((r) => ({ ...r }));
  let lastUpdate = null;

  return {
    getLastUpdate: () => lastUpdate,
    getRows: () => db,
    from(table) {
      assert.equal(table, "plans");
      return {
        select() {
          return {
            eq(col, val) {
              const found = db.find((r) => r[col] === val) || null;
              return {
                maybeSingle: async () => ({ data: found, error: null }),
              };
            },
          };
        },
        update(payload) {
          return {
            eq(col, val) {
              lastUpdate = { col, val, payload };
              const idx = db.findIndex((r) => r[col] === val);
              if (idx >= 0) {
                db[idx] = { ...db[idx], ...payload };
              }
              return Promise.resolve({ error: null });
            },
          };
        },
      };
    },
  };
}

const PROD_SNAPSHOT_PLANS = [
  {
    id: "plan-essential",
    name: "Essentiel",
    code: "adult_essential",
    type: "small_group",
    tier: "premium_club",
    commitment: "annual",
    price_cents: 29900,
    private_sessions_per_period: null,
    is_active: true,
    is_digital_plan: false,
    display_order: 1,
    description: "Accès complet aux cours physiques du club Striking Camp",
    features: [],
    badge_text: null,
  },
  {
    id: "plan-all-access",
    name: "All Access",
    code: "adult_all_access",
    type: "small_group",
    tier: "premium_club",
    commitment: "annual",
    price_cents: 79900,
    private_sessions_per_period: null,
    is_active: true,
    is_digital_plan: false,
    display_order: 2,
    description: "Accès complet aux cours physiques du club Striking Camp",
    features: [],
    badge_text: null,
  },
  {
    id: "plan-monthly",
    name: "Adulte — Sans engagement",
    code: "discovery_monthly",
    type: "small_group",
    tier: "adult_monthly",
    commitment: "monthly",
    price_cents: 9000,
    private_sessions_per_period: null,
    is_active: true,
    is_digital_plan: false,
    display_order: 3,
    description: "Description administrée pour la formule mensuelle.",
    features: [],
    badge_text: "Sans engagement",
  },
  {
    id: "plan-kid-legacy",
    name: "Kid Boxing",
    code: "kid_boxing_season",
    type: "small_group",
    tier: "premium_club",
    commitment: "annual",
    price_cents: 25000,
    private_sessions_per_period: null,
    is_active: true,
    is_digital_plan: false,
    display_order: 4,
    description: "Accès complet aux cours physiques du club Striking Camp",
    features: [],
    badge_text: null,
  },
  {
    id: "plan-priv-monthly",
    name: "Cours Individuels - Mensuel",
    code: "priv_monthly_12",
    type: "private",
    tier: "premium_club",
    commitment: "monthly",
    price_cents: 18000,
    private_sessions_per_period: 8,
    is_active: true,
    is_digital_plan: false,
    display_order: 5,
    description: "Accès complet aux cours physiques du club Striking Camp",
    features: [],
    badge_text: null,
  },
  {
    id: "plan-priv-annual",
    name: "Cours Individuels - Annuel",
    code: "priv_annual_12",
    type: "private",
    tier: "premium_club",
    commitment: "annual",
    price_cents: 12000,
    private_sessions_per_period: 8,
    is_active: true,
    is_digital_plan: false,
    display_order: 6,
    description: "Accès complet aux cours physiques du club Striking Camp",
    features: [],
    badge_text: null,
  },
  {
    id: "plan-decouverte-1",
    name: "Découverte — 1 séance",
    code: "decouverte_1",
    type: "small_group",
    tier: "credit_pack",
    commitment: null,
    price_cents: 1000,
    private_sessions_per_period: null,
    is_active: true,
    is_digital_plan: false,
    display_order: 7,
    description: "Séance découverte sans engagement.",
    features: ["1 séance sans engagement"],
    badge_text: "Achat unique",
  },
];

test("1. Modification dans /admin/formules répercutée sur /tarifs, /tarifs/[slug] et /membre/adhesion", async () => {
  const fakeDb = createFakePlansSupabase(PROD_SNAPSHOT_PLANS);

  const updateRes = await adminMod.updatePlanAdmin(fakeDb, "plan-essential", {
    name: "Essentiel Saison",
    price_cents: 31900,
    description: "Nouvelle description personnalisée depuis l'administration.",
    badge_text: "Choix club",
  });
  assert.equal(updateRes.success, true);

  const normalized = fakeDb
    .getRows()
    .map((r) => plansPublicMod.normalizePublicPlanRow(r));
  const catalog = plansPublicMod.classifyPublicPlans(normalized);
  const essentialOnTarifs = catalog.adultPlans.find(
    (p) => p.code === "adult_essential"
  );
  const essentialOnDetail = plansPublicMod.findPublicPlanBySlug(
    "essentiel",
    normalized
  );

  assert.ok(essentialOnTarifs);
  assert.ok(essentialOnDetail);
  assert.equal(essentialOnTarifs.price_cents, 31900);
  assert.equal(essentialOnDetail.price_cents, 31900);
  assert.equal(essentialOnTarifs.name, "Essentiel Saison");
  assert.equal(
    plansPublicMod.getPlanDisplayDescription(essentialOnTarifs),
    "Nouvelle description personnalisée depuis l'administration."
  );
  assert.equal(
    plansPublicMod.getPlanDisplayDescription(essentialOnDetail),
    "Nouvelle description personnalisée depuis l'administration."
  );
  assert.equal(plansPublicMod.getPlanDisplayBadge(essentialOnTarifs), "Choix club");

  // Vérifie que la Server Action /admin/formules revalide toutes les routes publiques et détail
  const formulesActionsSrc = fs.readFileSync(
    path.join(ROOT, "app/(admin)/admin/formules/actions.ts"),
    "utf8"
  );
  for (const expectedPath of [
    '"/"',
    '"/tarifs"',
    '"/tarifs/[slug]"',
    '"/cours-decouverte"',
    '"/membre/adhesion"',
    '"/admin/formules"',
    '"/admin/abonnements"',
    '"/admin/defis"',
  ]) {
    assert.ok(
      formulesActionsSrc.includes(expectedPath),
      `Revalidation manquante pour ${expectedPath}`
    );
  }
});

test("2. Descriptions prioritaires public.plans + fallback officiel lorsque texte générique hérité ou vide", () => {
  const normalized = PROD_SNAPSHOT_PLANS.map((r) =>
    plansPublicMod.normalizePublicPlanRow(r)
  );

  // Texte générique hérité -> bascule sur le fallback officiel harmonisé
  const essential = normalized.find((p) => p.code === "adult_essential");
  assert.equal(
    plansPublicMod.getPlanDisplayDescription(essential),
    "La formule idéale pour s’entraîner régulièrement dans sa discipline de prédilection avec un encadrement technique rigoureux."
  );

  // Description personnalisée en base -> toujours prioritaire
  const monthly = normalized.find((p) => p.code === "discovery_monthly");
  assert.equal(
    plansPublicMod.getPlanDisplayDescription(monthly),
    "Description administrée pour la formule mensuelle."
  );

  // PricingSection donne la priorité à plan.description avant OFFICIAL_CARD_DESCRIPTIONS
  const pricingSrc = fs.readFileSync(
    path.join(ROOT, "components/sections/PricingSection.tsx"),
    "utf8"
  );
  assert.ok(pricingSrc.includes("getCardDescriptionWithFallback"));
  assert.ok(pricingSrc.includes("LEGACY_GENERIC_PLAN_DESCRIPTION"));
  assert.ok(pricingSrc.includes("{plan.name || \"COURS INDIVIDUELS\"}"));
  assert.ok(pricingSrc.includes("plan.badge_text && plan.badge_text.trim() !== \"\""));
});

test("3. Harmonisation stricte des périodicités (priv_annual_12 = / mois, annuels adultes = / saison, packs = / paiement unique)", () => {
  const normalized = PROD_SNAPSHOT_PLANS.map((r) =>
    plansPublicMod.normalizePublicPlanRow(r)
  );

  assert.equal(
    plansPublicMod.getPlanPeriodSuffix(
      normalized.find((p) => p.code === "adult_essential")
    ),
    "/ saison"
  );
  assert.equal(
    plansPublicMod.getPlanPeriodSuffix(
      normalized.find((p) => p.code === "adult_all_access")
    ),
    "/ saison"
  );
  assert.equal(
    plansPublicMod.getPlanPeriodSuffix(
      normalized.find((p) => p.code === "discovery_monthly")
    ),
    "/ mois"
  );
  assert.equal(
    plansPublicMod.getPlanPeriodSuffix(
      normalized.find((p) => p.code === "priv_monthly_12")
    ),
    "/ mois"
  );
  assert.equal(
    plansPublicMod.getPlanPeriodSuffix(
      normalized.find((p) => p.code === "priv_annual_12")
    ),
    "/ mois"
  );
  assert.equal(
    plansPublicMod.getPlanPeriodSuffix(
      normalized.find((p) => p.code === "decouverte_1")
    ),
    "/ paiement unique"
  );
});

test("4. Protection stricte de la ligne historique kid_boxing_season (serveur + UI /admin/formules)", async () => {
  const fakeDb = createFakePlansSupabase(PROD_SNAPSHOT_PLANS);

  const editRes = await adminMod.updatePlanAdmin(fakeDb, "plan-kid-legacy", {
    price_cents: 35000,
    name: "Kid Boxing modifié",
  });
  assert.equal(editRes.success, false);
  assert.match(editRes.error, /kid_boxing_season/i);
  assert.equal(fakeDb.getLastUpdate(), null, "Aucune écriture DB ne doit avoir eu lieu");

  const toggleRes = await adminMod.togglePlanStatusAdmin(
    fakeDb,
    "plan-kid-legacy",
    false
  );
  assert.equal(toggleRes.success, false);
  assert.match(toggleRes.error, /kid_boxing_season/i);
  assert.equal(fakeDb.getLastUpdate(), null, "Aucune bascule de statut ne doit avoir eu lieu");

  // UI /admin/formules : avertissement + rappel 350 € / 499 € + verrouillage
  const adminFormulesSrc = fs.readFileSync(
    path.join(ROOT, "components/admin/AdminFormulesView.tsx"),
    "utf8"
  );
  assert.ok(adminFormulesSrc.includes("Ligne historique protégée"));
  assert.ok(adminFormulesSrc.includes("350 € / saison (Enfant seul)"));
  assert.ok(adminFormulesSrc.includes("499 € / saison (Parent + Enfants)"));
  assert.ok(adminFormulesSrc.includes("Tarifs officiels gérés par le module Kid Boxing"));
  assert.ok(adminFormulesSrc.includes("isProtectedLegacyKidBoxing"));

  // Module Kid Boxing public intact : 350 € et 499 €
  assert.equal(kbPricingMod.KID_BOXING_PRICES_CENTS.CHILD_ONLY_BASE, 35000);
  assert.equal(kbPricingMod.KID_BOXING_PRICES_CENTS.PARENT_CHILD_BASE, 49900);
  assert.equal(kbTypesMod.KID_BOXING_STRIPE_ENABLED, false);
});

test("5. Centralisation /admin/defis : uniquement entitlements modifiables, périodicité priv_annual_12 corrigée", () => {
  const adminPlansTabSrc = fs.readFileSync(
    path.join(ROOT, "components/admin/defis/AdminPlansTab.tsx"),
    "utf8"
  );
  const defisActionsSrc = fs.readFileSync(
    path.join(ROOT, "app/(admin)/admin/defis/actions.ts"),
    "utf8"
  );

  // Aucune édition de prix, engagement ou tier dans AdminPlansTab
  assert.equal(adminPlansTabSrc.includes("Prix en Euros"), false);
  assert.equal(adminPlansTabSrc.includes("setPriceEuros"), false);
  assert.equal(adminPlansTabSrc.includes("setCommitment"), false);
  assert.equal(adminPlansTabSrc.includes("setTier"), false);
  assert.equal(adminPlansTabSrc.includes("stripe_price_id"), false);

  // Utilise getPlanPeriodSuffix (donc priv_annual_12 => 120 € / mois et jamais /an)
  assert.ok(adminPlansTabSrc.includes("getPlanPeriodSuffix"));
  assert.equal(
    adminPlansTabSrc.includes('p.commitment === "annual" ? "/an"'),
    false
  );
  // Dans la modale Droits numériques, kid_boxing_season rappelle 350 € / 499 € au lieu du tarif historique
  assert.ok(adminPlansTabSrc.includes("isLegacyKidBoxingPlan(editingPlan)"));
  assert.ok(adminPlansTabSrc.includes("Enfant seul : 350 € / saison"));
  assert.ok(adminPlansTabSrc.includes("Parent + Enfants : 499 € / saison"));

  // /membre/adhesion utilise getPlanPeriodSuffix et affiche SANS ENGAGEMENT pour Cours Individuels - Mensuel
  const onboardingSrc = fs.readFileSync(
    path.join(ROOT, "components/membre/MembershipOnboardingView.tsx"),
    "utf8"
  );
  assert.ok(onboardingSrc.includes("getPlanPeriodSuffix(normalizedPlan)"));
  assert.ok(onboardingSrc.includes("getPlanPeriodSuffix(normalizedSelectedPlan)"));
  assert.equal(onboardingSrc.includes('let periodLabel = "/ AN"'), false);
  assert.equal(onboardingSrc.includes("ENGAGEMENT MENSUEL"), false);

  // Conserve la gestion des droits numériques (entitlements) et renvoie vers /admin/formules
  assert.ok(adminPlansTabSrc.includes("Configurer les droits numériques"));
  assert.ok(adminPlansTabSrc.includes("/admin/formules"));
  assert.ok(adminPlansTabSrc.includes("entitlements.nutrition"));
  assert.ok(adminPlansTabSrc.includes("entitlements.kb_shred_digital"));

  // Côté serveur : updateAdminPlanAction ne modifie jamais price_cents, commitment ni tier
  const updateBlockStart = defisActionsSrc.indexOf("export async function updateAdminPlanAction");
  const updateBlockEnd = defisActionsSrc.indexOf("export async function getAdminNutritionSettingsAction");
  const updateBlock = defisActionsSrc.slice(updateBlockStart, updateBlockEnd);
  assert.equal(updateBlock.includes("updateData.price_cents"), false);
  assert.equal(updateBlock.includes("updateData.commitment"), false);
  assert.equal(updateBlock.includes("updateData.tier"), false);
  assert.equal(updateBlock.includes("updateData.is_active"), false);
  assert.ok(updateBlock.includes("sanitizedEntitlements"));
  assert.ok(updateBlock.includes('revalidatePath("/tarifs/[slug]", "page")'));
});

test("6. Constantes lib/stripe.ts alignées sur public.plans (Stripe toujours désactivé)", () => {
  assert.equal(stripeMod.SESSION_PACKS.decouverte_1.priceCents, 1000);
  assert.equal(stripeMod.SESSION_PACKS.decouverte_1.priceEuros, 10);
  assert.equal(stripeMod.SESSION_PACKS.decouverte_1.totalCredits, 1);

  assert.equal(stripeMod.SESSION_PACKS.discovery_monthly.priceCents, 9000);
  assert.equal(stripeMod.SESSION_PACKS.discovery_monthly.priceEuros, 90);
  assert.equal(stripeMod.SESSION_PACKS.discovery_monthly.isUnlimited, true);

  assert.equal(stripeMod.SESSION_PACKS.decouverte_3.priceCents, 4900);
  assert.equal(stripeMod.SESSION_PACKS.pack_10_small_group.priceCents, 18000);

  // Fusion pack de crédits : public.plans.price_cents reste prioritaire
  const normalized = PROD_SNAPSHOT_PLANS.map((r) =>
    plansPublicMod.normalizePublicPlanRow(r)
  );
  const resolvedDec1 = plansPublicMod.mergePackWithPublicPlan(
    "decouverte_1",
    normalized
  );
  assert.ok(resolvedDec1);
  assert.equal(resolvedDec1.priceCents, 1000);
  assert.equal(resolvedDec1.totalCredits, 1);

  // Circuit Stripe toujours désactivé en 403
  const checkoutSrc = fs.readFileSync(
    path.join(ROOT, "app/api/stripe/checkout/route.ts"),
    "utf8"
  );
  assert.ok(checkoutSrc.includes("DIRECT_PURCHASE_DISABLED"));
  assert.ok(checkoutSrc.includes("403"));
});
