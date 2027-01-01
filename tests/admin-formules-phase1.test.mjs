/**
 * Tests Unitaires & Contrats — Phase 1 : Administration des formules (/admin/formules)
 *
 * Exécute directement le code TypeScript réel de :
 *   - lib/supabase/admin.ts (getAdminPlansData, updatePlanAdmin, togglePlanStatusAdmin, isCreditPackPlan)
 *   - app/(admin)/admin/formules/actions.ts (updatePlanServerAction, togglePlanStatusServerAction)
 *
 * Exécution : node tests/admin-formules-phase1.test.mjs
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

// Charge le vrai module lib/supabase/admin.ts
const adminMod = loadTsModule("lib/supabase/admin.ts", {
  "@supabase/supabase-js": {},
  "@/data/events": { clubEvents: [] },
  "@/lib/auth-helpers": { getAuthRedirectUrl: () => "https://strikingcamp.fr" },
});

// État simulé pour tester les Server Actions avec contrôle de session & revalidation
let mockCurrentUser = null;
let mockAuthError = null;
let mockPlansStore = new Map();
let lastUpdatedPayload = null;
let revalidatedPaths = [];

function resetMockStore() {
  lastUpdatedPayload = null;
  revalidatedPaths = [];
  mockPlansStore = new Map([
    [
      "plan-adult-essential",
      {
        id: "plan-adult-essential",
        code: "adult_essential",
        name: "Essentiel",
        type: "small_group",
        tier: "premium_club",
        commitment: "annual",
        price_cents: 49900,
        private_sessions_per_period: null,
        allows_private: false,
        allows_small_group: true,
        allows_collective: true,
        is_active: true,
        is_digital_plan: false,
        display_order: 1,
        description: "Accès 3 séances par semaine.",
        features: ["3 séances / semaine", "Accès vestiaires"],
        badge_text: "Populaire",
      },
    ],
    [
      "plan-priv-monthly",
      {
        id: "plan-priv-monthly",
        code: "priv_monthly_12",
        name: "Cours Individuels Mensuel",
        type: "private",
        tier: "premium_club",
        commitment: "monthly",
        price_cents: 45000,
        private_sessions_per_period: 12,
        allows_private: true,
        allows_small_group: true,
        allows_collective: true,
        is_active: true,
        is_digital_plan: false,
        display_order: 5,
        description: "Coaching individuel personnalisé.",
        features: ["12 séances 1-on-1 / mois", "Accès cours adultes inclus"],
        badge_text: null,
      },
    ],
    [
      "plan-pack-10",
      {
        id: "plan-pack-10",
        code: "pack_10_small_group",
        name: "Pack 10 Séances",
        type: "small_group",
        tier: "credit_pack",
        commitment: null,
        price_cents: 18000,
        private_sessions_per_period: null,
        allows_private: false,
        allows_small_group: true,
        allows_collective: false,
        is_active: true,
        is_digital_plan: false,
        display_order: 10,
        description: "Carnet de 10 crédits Small Group.",
        features: ["10 séances Small Group", "Valable 6 mois"],
        badge_text: "Flexible",
      },
    ],
    [
      "plan-decouverte-1",
      {
        id: "plan-decouverte-1",
        code: "decouverte_1",
        name: "Pack Découverte 1 séance",
        type: "small_group",
        tier: "credit_pack",
        commitment: null,
        price_cents: 1000,
        private_sessions_per_period: null,
        allows_private: false,
        allows_small_group: true,
        allows_collective: false,
        is_active: true,
        is_digital_plan: false,
        display_order: 11,
        description: "1 séance découverte.",
        features: ["1 séance encadrée"],
        badge_text: null,
      },
    ],
    [
      "plan-decouverte-3",
      {
        id: "plan-decouverte-3",
        code: "decouverte_3",
        name: "Pack Découverte 3 séances",
        type: "small_group",
        tier: "credit_pack",
        commitment: null,
        price_cents: 4900,
        private_sessions_per_period: null,
        allows_private: false,
        allows_small_group: true,
        allows_collective: false,
        is_active: true,
        is_digital_plan: false,
        display_order: 12,
        description: "3 séances découverte.",
        features: ["3 séances encadrées"],
        badge_text: "Découverte",
      },
    ],
  ]);
}

function createMockSupabaseClient() {
  return {
    auth: {
      async getUser() {
        return {
          data: { user: mockCurrentUser },
          error: mockAuthError,
        };
      },
    },
    from(table) {
      assert.equal(table, "plans", `Table inattendue : ${table}`);
      return {
        select() {
          const state = { id: null };
          const chain = {
            order() {
              return chain;
            },
            eq(col, val) {
              if (col === "id") state.id = val;
              return chain;
            },
            async maybeSingle() {
              const row = state.id ? mockPlansStore.get(state.id) ?? null : null;
              return { data: row ? { ...row } : null, error: null };
            },
            then(resolve) {
              const rows = Array.from(mockPlansStore.values()).sort(
                (a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name)
              );
              resolve({ data: rows.map((r) => ({ ...r })), error: null });
            },
          };
          return chain;
        },
        update(patch) {
          return {
            async eq(col, id) {
              assert.equal(col, "id");
              const existing = mockPlansStore.get(id);
              if (!existing) {
                return { error: { message: "Row not found" } };
              }
              lastUpdatedPayload = { ...patch };
              mockPlansStore.set(id, { ...existing, ...patch });
              return { error: null };
            },
          };
        },
      };
    },
  };
}

// Charge le vrai module app/(admin)/admin/formules/actions.ts
const actionsMod = loadTsModule("app/(admin)/admin/formules/actions.ts", {
  "next/cache": {
    revalidatePath(p) {
      revalidatedPaths.push(p);
    },
  },
  "@/lib/supabase/server": {
    async createClient() {
      return createMockSupabaseClient();
    },
  },
  "@/lib/supabase/admin": adminMod,
});

const ADMIN_USER = {
  id: "admin-uuid-1",
  email: "admin@strikingcamp.fr",
  app_metadata: { role: "ADMIN" },
  user_metadata: {},
};

let passed = 0;
async function runTest(name, fn) {
  resetMockStore();
  mockCurrentUser = ADMIN_USER;
  mockAuthError = null;
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log("🚀 Lancement des tests Phase 1 — Administration /admin/formules...\n");

await runTest("1. Modification du nom d'une formule (et validation longueur minimale)", async () => {
  const res = await actionsMod.updatePlanServerAction("plan-adult-essential", {
    name: "  Essentiel Adultes 2026  ",
  });
  assert.equal(res.success, true);
  assert.equal(mockPlansStore.get("plan-adult-essential").name, "Essentiel Adultes 2026");

  const invalid = await actionsMod.updatePlanServerAction("plan-adult-essential", {
    name: "A",
  });
  assert.equal(invalid.success, false);
  assert.match(invalid.error, /2 caractères/i);
});

await runTest("2. Modification d'un prix (price_cents et rejet prix négatif/NaN)", async () => {
  const res = await actionsMod.updatePlanServerAction("plan-adult-essential", {
    price_cents: 54990,
  });
  assert.equal(res.success, true);
  assert.equal(mockPlansStore.get("plan-adult-essential").price_cents, 54990);

  const neg = await actionsMod.updatePlanServerAction("plan-adult-essential", {
    price_cents: -100,
  });
  assert.equal(neg.success, false);

  const nan = await actionsMod.updatePlanServerAction("plan-adult-essential", {
    price_cents: Number.NaN,
  });
  assert.equal(nan.success, false);
});

await runTest("3. Modification d'une description (texte normalisé et vidage -> null)", async () => {
  const res = await actionsMod.updatePlanServerAction("plan-adult-essential", {
    description: "  Nouvelle description commerciale claire.  ",
  });
  assert.equal(res.success, true);
  assert.equal(
    mockPlansStore.get("plan-adult-essential").description,
    "Nouvelle description commerciale claire."
  );

  const cleared = await actionsMod.updatePlanServerAction("plan-adult-essential", {
    description: "   ",
  });
  assert.equal(cleared.success, true);
  assert.equal(mockPlansStore.get("plan-adult-essential").description, null);
});

await runTest("4. Ajout, modification, réorganisation et suppression d'avantages (features JSONB)", async () => {
  // Ajout + modification + nettoyage espaces/vides
  const resAdd = await actionsMod.updatePlanServerAction("plan-adult-essential", {
    features: ["  Accès 3 cours / semaine  ", "Coaching technique", "   ", "Suivi progression"],
  });
  assert.equal(resAdd.success, true);
  assert.deepEqual(mockPlansStore.get("plan-adult-essential").features, [
    "Accès 3 cours / semaine",
    "Coaching technique",
    "Suivi progression",
  ]);

  // Réorganisation (inversion ordre) + suppression
  const resReorder = await actionsMod.updatePlanServerAction("plan-adult-essential", {
    features: ["Suivi progression", "Accès 3 cours / semaine"],
  });
  assert.equal(resReorder.success, true);
  assert.deepEqual(mockPlansStore.get("plan-adult-essential").features, [
    "Suivi progression",
    "Accès 3 cours / semaine",
  ]);

  // Lecture via getAdminPlansData renvoie bien string[]
  const loaded = await adminMod.getAdminPlansData(createMockSupabaseClient());
  const essential = loaded.find((p) => p.id === "plan-adult-essential");
  assert.deepEqual(essential.features, ["Suivi progression", "Accès 3 cours / semaine"]);

  // Rejet format invalide
  const invalid = await actionsMod.updatePlanServerAction("plan-adult-essential", {
    features: "pas-un-tableau",
  });
  assert.equal(invalid.success, false);
});

await runTest("5. Modification d'un badge commercial (badge_text)", async () => {
  const res = await actionsMod.updatePlanServerAction("plan-adult-essential", {
    badge_text: "  Meilleure offre  ",
  });
  assert.equal(res.success, true);
  assert.equal(mockPlansStore.get("plan-adult-essential").badge_text, "Meilleure offre");

  const cleared = await actionsMod.updatePlanServerAction("plan-adult-essential", {
    badge_text: "",
  });
  assert.equal(cleared.success, true);
  assert.equal(mockPlansStore.get("plan-adult-essential").badge_text, null);
});

await runTest("6. Modification de l'ordre d'affichage (display_order)", async () => {
  const res = await actionsMod.updatePlanServerAction("plan-adult-essential", {
    display_order: 3,
  });
  assert.equal(res.success, true);
  assert.equal(mockPlansStore.get("plan-adult-essential").display_order, 3);

  const neg = await actionsMod.updatePlanServerAction("plan-adult-essential", {
    display_order: -1,
  });
  assert.equal(neg.success, false);

  const floatOrder = await actionsMod.updatePlanServerAction("plan-adult-essential", {
    display_order: 2.5,
  });
  assert.equal(floatOrder.success, false);
});

await runTest("7. Activation et désactivation d'une formule + revalidation complète des routes", async () => {
  const deactivate = await actionsMod.togglePlanStatusServerAction("plan-adult-essential", false);
  assert.equal(deactivate.success, true);
  assert.equal(mockPlansStore.get("plan-adult-essential").is_active, false);
  assert.deepEqual(revalidatedPaths, [
    "/",
    "/tarifs",
    "/cours-decouverte",
    "/membre/adhesion",
    "/admin/formules",
    "/admin/abonnements",
    "/admin/defis",
    "/tarifs/[slug]",
  ]);

  revalidatedPaths = [];
  const activate = await actionsMod.togglePlanStatusServerAction("plan-adult-essential", true);
  assert.equal(activate.success, true);
  assert.equal(mockPlansStore.get("plan-adult-essential").is_active, true);
  assert.ok(revalidatedPaths.includes("/tarifs"));
  assert.ok(revalidatedPaths.includes("/cours-decouverte"));
  assert.ok(revalidatedPaths.includes("/membre/adhesion"));
});

await runTest("8. Sélection stricte de 8 et 12 séances privées (et rejet des autres valeurs)", async () => {
  const res8 = await actionsMod.updatePlanServerAction("plan-priv-monthly", {
    private_sessions_per_period: 8,
  });
  assert.equal(res8.success, true);
  assert.equal(mockPlansStore.get("plan-priv-monthly").private_sessions_per_period, 8);

  const res12 = await actionsMod.updatePlanServerAction("plan-priv-monthly", {
    private_sessions_per_period: 12,
  });
  assert.equal(res12.success, true);
  assert.equal(mockPlansStore.get("plan-priv-monthly").private_sessions_per_period, 12);

  const resInvalid = await actionsMod.updatePlanServerAction("plan-priv-monthly", {
    private_sessions_per_period: 10,
  });
  assert.equal(resInvalid.success, false);
  assert.match(resInvalid.error, /8 ou 12/);

  const resNullOnPrivate = await actionsMod.updatePlanServerAction("plan-priv-monthly", {
    private_sessions_per_period: null,
  });
  assert.equal(resNullOnPrivate.success, false);
});

await runTest(
  "9. Protection ENUM commitment_type (jamais 'once' écrit en base) + conservation code et tier pour pack_10_small_group, decouverte_1 et decouverte_3",
  async () => {
    const packIds = ["plan-pack-10", "plan-decouverte-1", "plan-decouverte-3"];

    // Vérification lecture : getAdminPlansData conserve exactement commitment === null (comme en prod)
    const loaded = await adminMod.getAdminPlansData(createMockSupabaseClient());
    for (const id of packIds) {
      const item = loaded.find((p) => p.id === id);
      assert.equal(item.commitment, null, `getAdminPlansData doit préserver commitment=null pour ${id}`);
      assert.equal(adminMod.isCreditPackPlan(item), true);
    }

    for (const id of packIds) {
      const before = { ...mockPlansStore.get(id) };

      // Modification autorisée sans toucher à commitment + tentative injection code/tier
      const okRes = await actionsMod.updatePlanServerAction(id, {
        name: `${before.name} MAJ`,
        price_cents: before.price_cents + 500,
        badge_text: "Offre Pack",
        // Injection malveillante simulée à l'exécution
        code: "hacked_code",
        tier: "premium_club",
        type: "private",
      });
      assert.equal(okRes.success, true, `Mise à jour légitime échouée pour ${id}: ${okRes.error}`);
      assert.equal(mockPlansStore.get(id).commitment, null, `commitment doit rester null en base pour ${id}`);
      assert.equal("commitment" in lastUpdatedPayload, false, `commitment ne doit JAMAIS être réécrit pour ${id}`);
      assert.equal(mockPlansStore.get(id).code, before.code);
      assert.equal(mockPlansStore.get(id).tier, "credit_pack");
      assert.equal(mockPlansStore.get(id).type, before.type);
      assert.equal("code" in lastUpdatedPayload, false);
      assert.equal("tier" in lastUpdatedPayload, false);
      assert.equal("type" in lastUpdatedPayload, false);

      // Même si un appelant passe commitment="once", ne jamais l'écrire dans l'UPDATE PostgreSQL
      const okOnceIgnored = await actionsMod.updatePlanServerAction(id, {
        name: `${before.name} MAJ 2`,
        commitment: "once",
      });
      assert.equal(okOnceIgnored.success, true);
      assert.equal("commitment" in lastUpdatedPayload, false, "Ne jamais envoyer 'once' dans commitment");
      assert.equal(mockPlansStore.get(id).commitment, null);

      // Tentative de passer un pack en 'monthly' ou 'annual' -> BLOQUÉE
      const badMonthly = await actionsMod.updatePlanServerAction(id, {
        commitment: "monthly",
      });
      assert.equal(badMonthly.success, false, `${id} ne doit jamais accepter 'monthly'`);
      assert.equal(mockPlansStore.get(id).commitment, null);

      const badAnnual = await actionsMod.updatePlanServerAction(id, {
        commitment: "annual",
      });
      assert.equal(badAnnual.success, false, `${id} ne doit jamais accepter 'annual'`);
      assert.equal(mockPlansStore.get(id).commitment, null);
    }
  }
);

await runTest("10. Refus d'accès aux utilisateurs non administrateurs (anonyme, MEMBER, user_metadata spoof)", async () => {
  // Cas A : Utilisateur non connecté
  mockCurrentUser = null;
  const anonUpdate = await actionsMod.updatePlanServerAction("plan-adult-essential", {
    name: "Piratage",
  });
  assert.equal(anonUpdate.success, false);
  assert.match(anonUpdate.error, /Session invalide/i);

  const anonToggle = await actionsMod.togglePlanStatusServerAction("plan-adult-essential", false);
  assert.equal(anonToggle.success, false);
  assert.equal(mockPlansStore.get("plan-adult-essential").is_active, true);

  // Cas B : Membre connecté avec rôle MEMBER
  mockCurrentUser = {
    id: "member-uuid-1",
    app_metadata: { role: "MEMBER" },
    user_metadata: {},
  };
  const memberUpdate = await actionsMod.updatePlanServerAction("plan-adult-essential", {
    price_cents: 100,
  });
  assert.equal(memberUpdate.success, false);
  assert.match(memberUpdate.error, /Accès refusé/i);
  assert.equal(mockPlansStore.get("plan-adult-essential").price_cents, 49900);

  const memberToggle = await actionsMod.togglePlanStatusServerAction("plan-adult-essential", false);
  assert.equal(memberToggle.success, false);
  assert.match(memberToggle.error, /Accès refusé/i);
  assert.equal(mockPlansStore.get("plan-adult-essential").is_active, true);

  // Cas C : Tentative d'usurpation via user_metadata.role = "ADMIN"
  mockCurrentUser = {
    id: "spoof-uuid-1",
    app_metadata: { role: "MEMBER" },
    user_metadata: { role: "ADMIN" },
  };
  const spoofUpdate = await actionsMod.updatePlanServerAction("plan-adult-essential", {
    name: "Spoof",
  });
  assert.equal(spoofUpdate.success, false);
  assert.match(spoofUpdate.error, /Accès refusé/i);
  assert.equal(mockPlansStore.get("plan-adult-essential").name, "Essentiel");

  const spoofToggle = await actionsMod.togglePlanStatusServerAction("plan-adult-essential", false);
  assert.equal(spoofToggle.success, false);
  assert.match(spoofToggle.error, /Accès refusé/i);
});

console.log(`\n🎉 TOUS LES TESTS PHASE 1 ONT RÉUSSI (${passed}/10) !\n`);
