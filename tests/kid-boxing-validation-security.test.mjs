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

const typesMod = loadTsModule("lib/kid-boxing/types.ts");
const pricingMod = loadTsModule("lib/kid-boxing/pricing.ts", {
  "./types": typesMod,
});
const validationMod = loadTsModule("lib/kid-boxing/validation.ts", {
  "./types": typesMod,
  "./pricing": pricingMod,
});
const settingsMod = loadTsModule("lib/kid-boxing/settings.ts", {
  "./types": typesMod,
  "@/lib/supabase/server": {
    createAdminClient: () => {
      throw new Error("Non appelé dans les tests unitaires");
    },
  },
});

const { validateKidBoxingRegistrationInput } = validationMod;
const { sanitizeKidBoxingAgeSettings } = settingsMod;

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✔ ${name}`);
  } catch (err) {
    console.error(`  ✘ ${name}`);
    throw err;
  }
}

console.log("\n[Tests KID BOXING] Validation familiale, suppression documents & sécurité\n");

const validGuardian = {
  firstName: "Karim",
  lastName: "Benali",
  email: "karim.benali@example.fr",
  phone: "06 12 34 56 78",
  consentRgpd: true,
  consentRules: true,
};

test("Inscription familiale valide Parent + 2 enfants en 3x", () => {
  const res = validateKidBoxingRegistrationInput({
    formulaCode: "parent_child",
    slotCode: "mercredi_16h00",
    installmentsCount: 3,
    guardian: validGuardian,
    participants: [
      { role: "parent", firstName: "Karim", lastName: "Benali", birthDate: "1988-04-12" },
      { role: "child", firstName: "Lina", lastName: "Benali", birthDate: "2016-06-20" },
      { role: "child", firstName: "Adam", lastName: "Benali", birthDate: "2018-09-10" },
    ],
  });
  assert.equal(res.ok, true);
  assert.equal(res.validated.pricing.totalAmountCents, 74900); // 499 + 250
  assert.deepEqual(
    res.validated.pricing.installments.map((i) => i.amountCents),
    [24967, 24967, 24966]
  );
});

test("Rejet si consentements RGPD / règlement non cochés", () => {
  const res = validateKidBoxingRegistrationInput({
    formulaCode: "child_only",
    slotCode: "samedi_15h00",
    installmentsCount: 1,
    guardian: { ...validGuardian, consentRgpd: false },
    participants: [
      { role: "child", firstName: "Lina", lastName: "Benali", birthDate: "2016-06-20" },
    ],
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, "CONSENT_REQUIRED");
});

test("Rejet des doublons de participants au sein d'un même dossier", () => {
  const res = validateKidBoxingRegistrationInput({
    formulaCode: "child_only",
    slotCode: "mercredi_16h00",
    installmentsCount: 1,
    guardian: validGuardian,
    participants: [
      { role: "child", firstName: "Lina", lastName: "Benali", birthDate: "2016-06-20" },
      { role: "child", firstName: "lina", lastName: "BENALI", birthDate: "2016-06-20" },
    ],
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, "DUPLICATE_PARTICIPANT");
});

test("Rejet d'une date de naissance invalide ou future", () => {
  const res = validateKidBoxingRegistrationInput({
    formulaCode: "child_only",
    slotCode: "mercredi_16h00",
    installmentsCount: 1,
    guardian: validGuardian,
    participants: [
      { role: "child", firstName: "Lina", lastName: "Benali", birthDate: "2099-01-01" },
    ],
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, "INVALID_PARTICIPANT_BIRTHDATE");
});

test("Suppression intégrale du système documentaire Kid Boxing", () => {
  assert.equal(
    fs.existsSync(path.join(ROOT, "app/api/kid-boxing/documents")),
    false,
    "La route d'upload documentaire Kid Boxing ne doit plus exister"
  );

  const filesToCheck = [
    "lib/kid-boxing/types.ts",
    "lib/kid-boxing/pricing.ts",
    "lib/kid-boxing/validation.ts",
    "components/kid-boxing/KidBoxingRegistrationFlow.tsx",
    "app/kid-boxing/confirmation/page.tsx",
    "app/(admin)/admin/kid-boxing/actions.ts",
    "components/admin/kid-boxing/AdminKidBoxingView.tsx",
    "components/admin/kid-boxing/KidBoxingDetailModal.tsx",
    "components/membre/MemberKidBoxingBanner.tsx",
  ];
  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.equal(
      content.includes("kid_boxing_documents"),
      false,
      `${rel} ne doit plus référencer kid_boxing_documents`
    );
    assert.equal(
      content.includes("documents_pending"),
      false,
      `${rel} ne doit plus référencer documents_pending`
    );
    assert.equal(
      content.includes("kid-boxing-documents"),
      false,
      `${rel} ne doit plus référencer le bucket kid-boxing-documents`
    );
  }
});

test("Sécurité Stripe : aucun sk_test_placeholder ni fallback JSON.parse non vérifié", () => {
  const stripeLib = fs.readFileSync(path.join(ROOT, "lib/stripe.ts"), "utf8");
  const webhookRoute = fs.readFileSync(
    path.join(ROOT, "app/api/webhooks/stripe/route.ts"),
    "utf8"
  );

  assert.equal(
    stripeLib.includes('|| "sk_test_placeholder"'),
    false,
    "lib/stripe.ts ne doit plus avoir de fallback sk_test_placeholder"
  );
  assert.equal(
    webhookRoute.includes("JSON.parse(bodyText)"),
    false,
    "Le webhook Stripe ne doit jamais accepter un JSON non vérifié"
  );
  assert.equal(
    webhookRoute.includes("webhooks.constructEvent"),
    true,
    "Le webhook Stripe doit vérifier la signature cryptographique"
  );
});

test("Sécurité SQL : RLS activé, REVOKE anon, bucket privé, statut initial pending_review & séparation des statuts", () => {
  const schemaSql = fs.readFileSync(
    path.join(ROOT, "supabase/migrations/20261226_kid_boxing_family_schema.sql"),
    "utf8"
  );
  const rpcsSql = fs.readFileSync(
    path.join(ROOT, "supabase/migrations/20261226_kid_boxing_family_rpcs.sql"),
    "utf8"
  );

  // 1. RLS & permissions
  assert.match(schemaSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(
    schemaSql,
    /REVOKE ALL ON TABLE public\.kid_boxing_registrations FROM PUBLIC, anon, authenticated/
  );
  assert.match(
    schemaSql,
    /VALUES\s*\(\s*'kid-boxing-documents',\s*'kid-boxing-documents',\s*FALSE/
  );
  assert.match(schemaSql, /CREATE TABLE IF NOT EXISTS public\.stripe_webhook_events/);
  assert.match(schemaSql, /chk_kb_formula_composition/);
  assert.match(schemaSql, /payment_reference TEXT NULL/);
  assert.match(schemaSql, /recorded_by_email TEXT NULL/);

  // 2. Absence de conflit FK / trigger d'immuabilité sur kid_boxing_status_history
  assert.match(
    schemaSql,
    /registration_id UUID NOT NULL REFERENCES public\.kid_boxing_registrations\(id\) ON DELETE RESTRICT/
  );
  assert.match(
    schemaSql,
    /installment_id UUID NULL REFERENCES public\.kid_boxing_installments\(id\) ON DELETE RESTRICT/
  );
  assert.doesNotMatch(
    schemaSql,
    /CREATE TABLE IF NOT EXISTS public\.kid_boxing_status_history[\s\S]*?ON DELETE (CASCADE|SET NULL)/
  );

  // 3. Garde d'intégrité des échéances (paid / cancelled) & validation âge participants
  assert.match(schemaSql, /guard_kid_boxing_installment_mutation/);
  assert.match(schemaSql, /INSTALLMENT_ALREADY_PAID/);
  assert.match(schemaSql, /INSTALLMENT_CANCELLED_IMMUTABLE/);
  assert.match(schemaSql, /validate_kid_boxing_participant/);
  assert.match(schemaSql, /INVALID_CHILD_AGE/);
  assert.match(schemaSql, /INVALID_PARENT_AGE/);

  // 4. Désactivation Stripe à la création, contrôles IS NULL & vérification ADMIN dans auth.users
  assert.match(rpcsSql, /'pending_review', 'pending'/);
  assert.match(rpcsSql, /IF p_payment_method = 'stripe_card' THEN/);
  assert.match(rpcsSql, /'STRIPE_DISABLED'/);
  assert.match(rpcsSql, /IF p_formula_code IS NULL/);
  assert.match(rpcsSql, /IF p_parents_count IS NULL OR p_children_count IS NULL/);
  assert.match(rpcsSql, /IF p_installments_count IS NULL/);
  assert.match(rpcsSql, /IF p_slot_code IS NULL/);
  assert.match(rpcsSql, /IF p_guardian IS NULL/);
  assert.match(rpcsSql, /IF p_participants IS NULL/);
  assert.match(rpcsSql, /FROM auth\.users u/);
  assert.match(rpcsSql, /raw_app_meta_data->>'role'/);
  assert.match(rpcsSql, /'FORBIDDEN_ADMIN'/);

  // 5. Historisation automatique pending -> overdue & interdiction cancelled -> failed
  assert.match(rpcsSql, /'installment_overdue'/);
  assert.match(rpcsSql, /IF v_inst\.status = 'cancelled' THEN[\s\S]*?'INSTALLMENT_CANCELLED'/);

  // 6. Ordre de verrouillage uniforme anti-deadlock / anti-double encaissement concurrent
  assert.match(
    rpcsSql,
    /FROM public\.kid_boxing_registrations\s+WHERE id = p_registration_id\s+FOR UPDATE[\s\S]*?FROM public\.kid_boxing_installments\s+WHERE registration_id = p_registration_id\s+AND installment_number = p_installment_number\s+FOR UPDATE/
  );
  assert.match(rpcsSql, /p_paid_at TIMESTAMPTZ DEFAULT NULL/);
  assert.match(rpcsSql, /p_payment_reference TEXT DEFAULT NULL/);
  assert.match(rpcsSql, /REVOKE ALL ON FUNCTION public\.record_kid_boxing_installment_payment/);
});

test("Désactivation Stripe Kid Boxing : flag désactivé, code Stripe préservé et checkout bloqué en 403", () => {
  assert.equal(typesMod.KID_BOXING_STRIPE_ENABLED, false);
  const checkoutRoute = fs.readFileSync(
    path.join(ROOT, "app/api/kid-boxing/checkout/route.ts"),
    "utf8"
  );
  assert.match(checkoutRoute, /KID_BOXING_STRIPE_DISABLED/);
  assert.equal(
    fs.existsSync(path.join(ROOT, "lib/kid-boxing/stripe.ts")),
    true,
    "Le code Stripe Kid Boxing doit être conservé pour réactivation ultérieure"
  );
});

test("Sécurité Admin & Client : vérification rôle ADMIN et aucune exposition service_role côté navigateur", () => {
  const adminActions = fs.readFileSync(
    path.join(ROOT, "app/(admin)/admin/kid-boxing/actions.ts"),
    "utf8"
  );
  assert.match(adminActions, /requireVerifiedAdmin/);
  assert.match(adminActions, /app_metadata\?\.role/);
  assert.match(adminActions, /adminUpdateKidBoxingSettingsAction/);

  const clientComponents = [
    "components/kid-boxing/KidBoxingRegistrationFlow.tsx",
    "components/admin/kid-boxing/AdminKidBoxingView.tsx",
    "components/admin/kid-boxing/KidBoxingDetailModal.tsx",
  ];
  for (const rel of clientComponents) {
    const content = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.equal(
      content.includes("SUPABASE_SERVICE_ROLE_KEY"),
      false,
      `${rel} ne doit jamais référencer SUPABASE_SERVICE_ROLE_KEY`
    );
    assert.equal(
      content.includes("createAdminClient"),
      false,
      `${rel} ne doit jamais importer createAdminClient`
    );
  }
});

test("Âge strict des participants : enfant 5 à 13 ans inclus, parent majeur (18-100 ans)", () => {
  const yearNow = new Date().getUTCFullYear();
  const makeBirth = (age) => `${yearNow - age}-01-15`;

  // Enfant 5 ans (valide) & 13 ans (valide)
  const ok5 = validateKidBoxingRegistrationInput({
    formulaCode: "child_only",
    slotCode: "mercredi_16h00",
    installmentsCount: 1,
    guardian: validGuardian,
    participants: [{ role: "child", firstName: "Lina", lastName: "Benali", birthDate: makeBirth(5) }],
  });
  assert.equal(ok5.ok, true);

  const ok13 = validateKidBoxingRegistrationInput({
    formulaCode: "child_only",
    slotCode: "mercredi_16h00",
    installmentsCount: 1,
    guardian: validGuardian,
    participants: [{ role: "child", firstName: "Yanis", lastName: "Benali", birthDate: makeBirth(13) }],
  });
  assert.equal(ok13.ok, true);

  // Enfant 4 ans (refusé) & 14 ans (refusé)
  const bad4 = validateKidBoxingRegistrationInput({
    formulaCode: "child_only",
    slotCode: "mercredi_16h00",
    installmentsCount: 1,
    guardian: validGuardian,
    participants: [{ role: "child", firstName: "Milo", lastName: "Benali", birthDate: makeBirth(4) }],
  });
  assert.equal(bad4.ok, false);
  assert.equal(bad4.code, "INVALID_CHILD_AGE");

  const bad14 = validateKidBoxingRegistrationInput({
    formulaCode: "child_only",
    slotCode: "mercredi_16h00",
    installmentsCount: 1,
    guardian: validGuardian,
    participants: [{ role: "child", firstName: "Noah", lastName: "Benali", birthDate: makeBirth(14) }],
  });
  assert.equal(bad14.ok, false);
  assert.equal(bad14.code, "INVALID_CHILD_AGE");

  // Parent mineur (16 ans -> refusé)
  const badParent = validateKidBoxingRegistrationInput({
    formulaCode: "parent_child",
    slotCode: "samedi_15h00",
    installmentsCount: 1,
    guardian: validGuardian,
    participants: [
      { role: "parent", firstName: "Sam", lastName: "Benali", birthDate: makeBirth(16) },
      { role: "child", firstName: "Lina", lastName: "Benali", birthDate: makeBirth(8) },
    ],
  });
  assert.equal(badParent.ok, false);
  assert.equal(badParent.code, "INVALID_PARENT_AGE");
});

test("Configuration dynamique des âges : bornes modifiées, désactivation et fallback incohérent", () => {
  const yearNow = new Date().getUTCFullYear();
  const makeBirth = (age) => `${yearNow - age}-01-15`;

  // 1. Limites modifiées par l'administrateur (6 à 15 ans)
  const customRange = { minChildAge: 6, maxChildAge: 15, ageRestrictionEnabled: true };
  assert.equal(
    validateKidBoxingRegistrationInput(
      {
        formulaCode: "child_only",
        slotCode: "mercredi_16h00",
        installmentsCount: 1,
        guardian: validGuardian,
        participants: [{ role: "child", firstName: "Noah", lastName: "Benali", birthDate: makeBirth(14) }],
      },
      customRange
    ).ok,
    true,
    "Un enfant de 14 ans doit être accepté avec une limite 6–15 ans"
  );
  const rejected5In6To15 = validateKidBoxingRegistrationInput(
    {
      formulaCode: "child_only",
      slotCode: "mercredi_16h00",
      installmentsCount: 1,
      guardian: validGuardian,
      participants: [{ role: "child", firstName: "Lina", lastName: "Benali", birthDate: makeBirth(5) }],
    },
    customRange
  );
  assert.equal(rejected5In6To15.ok, false);
  assert.equal(rejected5In6To15.code, "INVALID_CHILD_AGE");

  // 2. Désactivation du contrôle d'âge enfant -> 4 ans et 16 ans acceptés (date future toujours refusée)
  const disabledCfg = { minChildAge: 5, maxChildAge: 13, ageRestrictionEnabled: false };
  assert.equal(
    validateKidBoxingRegistrationInput(
      {
        formulaCode: "child_only",
        slotCode: "mercredi_16h00",
        installmentsCount: 1,
        guardian: validGuardian,
        participants: [{ role: "child", firstName: "Milo", lastName: "Benali", birthDate: makeBirth(4) }],
      },
      disabledCfg
    ).ok,
    true
  );
  assert.equal(
    validateKidBoxingRegistrationInput(
      {
        formulaCode: "child_only",
        slotCode: "mercredi_16h00",
        installmentsCount: 1,
        guardian: validGuardian,
        participants: [{ role: "child", firstName: "Adam", lastName: "Benali", birthDate: makeBirth(16) }],
      },
      disabledCfg
    ).ok,
    true
  );
  assert.equal(
    validateKidBoxingRegistrationInput(
      {
        formulaCode: "child_only",
        slotCode: "mercredi_16h00",
        installmentsCount: 1,
        guardian: validGuardian,
        participants: [{ role: "child", firstName: "Futur", lastName: "Benali", birthDate: "2099-01-01" }],
      },
      disabledCfg
    ).code,
    "INVALID_PARTICIPANT_BIRTHDATE"
  );

  // 3. Paramètres absents ou incohérents (min > max, hors bornes, null) -> fallback sûr (5, 13, true)
  const fallbackNull = sanitizeKidBoxingAgeSettings(null);
  assert.equal(fallbackNull.minChildAge, 5);
  assert.equal(fallbackNull.maxChildAge, 13);
  assert.equal(fallbackNull.ageRestrictionEnabled, true);
  assert.equal(fallbackNull.source, "fallback");

  const fallbackInverted = sanitizeKidBoxingAgeSettings({
    min_child_age: 14,
    max_child_age: 8,
    age_restriction_enabled: true,
  });
  assert.equal(fallbackInverted.minChildAge, 5);
  assert.equal(fallbackInverted.maxChildAge, 13);
  assert.equal(fallbackInverted.source, "fallback");

  const validDb = sanitizeKidBoxingAgeSettings({
    min_child_age: 6,
    max_child_age: 15,
    age_restriction_enabled: false,
  });
  assert.equal(validDb.minChildAge, 6);
  assert.equal(validDb.maxChildAge, 15);
  assert.equal(validDb.ageRestrictionEnabled, false);
  assert.equal(validDb.source, "database");
});

test("Migration corrective consolidée 20261227, non-rétroactivité & Alerte membre RETARD DE PAIEMENT", () => {
  const fixSql = fs.readFileSync(
    path.join(ROOT, "supabase/migrations/20261227_kid_boxing_approval_schedule_and_age.sql"),
    "utf8"
  );
  assert.match(fixSql, /ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ NULL/);
  assert.match(fixSql, /CREATE TABLE IF NOT EXISTS public\.kid_boxing_settings/);
  assert.match(fixSql, /CONSTRAINT chk_kb_settings_age_range CHECK \(min_child_age <= max_child_age\)/);
  assert.match(fixSql, /CREATE OR REPLACE FUNCTION public\.get_kid_boxing_age_settings\(\)/);
  assert.match(fixSql, /CREATE OR REPLACE FUNCTION public\.admin_update_kid_boxing_settings\(/);
  assert.match(
    fixSql.replace(/--.*$/gm, ""),
    /IF TG_OP = 'INSERT' THEN\s+IF NEW\.role = 'child' THEN/
  );
  assert.match(fixSql, /IF v_part_role = 'child' AND v_age_cfg\.age_restriction_enabled THEN/);
  assert.match(fixSql, /approve_kid_boxing_registration/);
  assert.match(fixSql, /v_is_approved := v_reg\.registration_status IN \('approved', 'confirmed'\)/);
  assert.match(fixSql, /DROP TABLE IF EXISTS public\.kid_boxing_documents;/);
  assert.match(fixSql, /DROP POLICY IF EXISTS "Admin read kid-boxing-documents" ON storage\.objects;/);
  assert.doesNotMatch(fixSql, /WHEN OTHERS THEN[\s\S]*?'message', SQLERRM/);

  // Vérifie que la Server Action publique relit toujours les bornes côté serveur
  const publicAction = fs.readFileSync(
    path.join(ROOT, "app/kid-boxing/actions.ts"),
    "utf8"
  );
  assert.match(publicAction, /getKidBoxingAgeSettingsServer\(\)/);

  const memberBanner = fs.readFileSync(
    path.join(ROOT, "components/membre/MemberKidBoxingBanner.tsx"),
    "utf8"
  );
  const memberHelper = fs.readFileSync(
    path.join(ROOT, "lib/kid-boxing/member.ts"),
    "utf8"
  );
  assert.match(memberBanner, /RETARD DE PAIEMENT/);
  assert.match(memberBanner, /Date limite dépassée/);
  assert.match(memberBanner, /Montant restant à régler/);
  assert.equal(
    memberHelper.includes("kid_boxing_documents"),
    false,
    "L'espace membre ne doit jamais requêter la table privée kid_boxing_documents"
  );
});

console.log(`\n✅ ${passed} tests validation & sécurité réussis.\n`);
