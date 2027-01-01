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

const {
  validateKidBoxingRegistrationInput,
  buildKidBoxingSingleParentParticipants,
  validateKidBoxingParentStep,
  validateKidBoxingChildrenStep,
  validateKidBoxingSingleParentForm,
} = validationMod;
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

test("Sécurité applicative & contrats RPC Kid Boxing : service_role serveur, app_metadata ADMIN, paiement manuel, jeton hashé & séparation des statuts", () => {
  const publicAction = fs.readFileSync(
    path.join(ROOT, "app/kid-boxing/actions.ts"),
    "utf8"
  );
  const adminActions = fs.readFileSync(
    path.join(ROOT, "app/(admin)/admin/kid-boxing/actions.ts"),
    "utf8"
  );
  const authLib = fs.readFileSync(
    path.join(ROOT, "lib/kid-boxing/auth.ts"),
    "utf8"
  );
  const typesLib = fs.readFileSync(
    path.join(ROOT, "lib/kid-boxing/types.ts"),
    "utf8"
  );

  // 1. Création publique : client service_role serveur uniquement, rate-limit, jeton hashé + cookie HttpOnly, sans Stripe
  assert.match(publicAction, /createAdminClient\(\)/);
  assert.match(publicAction, /check_event_api_rate_limit/);
  assert.match(publicAction, /generateKidBoxingAccessToken\(\)/);
  assert.match(publicAction, /p_access_token_hash:\s*tokenHash/);
  assert.match(publicAction, /p_payment_method:\s*"manual_pending"/);
  assert.match(publicAction, /create_kid_boxing_registration/);
  assert.match(publicAction, /p_template_id:\s*matchedActiveSlot\.id/);
  assert.match(authLib, /httpOnly:\s*true/);
  assert.match(authLib, /createHash\("sha256"\)/);

  // 2. Administration : vérification ADMIN exclusivement sur app_metadata (jamais user_metadata)
  assert.match(adminActions, /user\.app_metadata\?\.role/);
  assert.doesNotMatch(adminActions, /user_metadata/);
  assert.match(adminActions, /createAdminClient\(\)/);
  assert.match(adminActions, /"approve_kid_boxing_registration"/);
  assert.match(adminActions, /"record_kid_boxing_installment_payment"/);
  assert.match(adminActions, /"admin_update_kid_boxing_settings"/);

  // 3. Séparation stricte registration_status vs payment_status & absence de documents_pending
  assert.match(typesLib, /"pending_review"/);
  assert.match(typesLib, /"approved"/);
  assert.match(typesLib, /"partially_paid"/);
  assert.equal(typesLib.includes("documents_pending"), false);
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
  const makeBirth = (age) => `${yearNow - age}-01-01`;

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
  const makeBirth = (age) => `${yearNow - age}-01-01`;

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

test("Contrat applicatif âges dynamiques, absence documentaire & Alerte membre RETARD DE PAIEMENT", () => {
  // Vérifie que la Server Action publique relit toujours les bornes côté serveur
  const publicAction = fs.readFileSync(
    path.join(ROOT, "app/kid-boxing/actions.ts"),
    "utf8"
  );
  assert.match(publicAction, /getKidBoxingAgeSettingsServer\(\)/);

  const adminActions = fs.readFileSync(
    path.join(ROOT, "app/(admin)/admin/kid-boxing/actions.ts"),
    "utf8"
  );
  assert.match(adminActions, /admin_update_kid_boxing_settings/);
  assert.match(adminActions, /approve_kid_boxing_registration/);
  assert.equal(adminActions.includes("kid_boxing_documents"), false);
  assert.equal(adminActions.includes("documents_pending"), false);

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

test("Règle définitive 1 parent responsable + 1 à N enfants (Enfant seul & Parent + Enfants)", () => {
  const yearNow = new Date().getUTCFullYear();
  const childBirthA = `${yearNow - 8}-03-10`;
  const childBirthB = `${yearNow - 10}-07-22`;
  const childBirthC = `${yearNow - 6}-11-05`;
  const parentBirth = `${yearNow - 36}-04-12`;

  // 1. Enfant seul : 1 parent responsable (sans date de naissance) + 1 enfant => 350 €, parents_count=0
  const soloOneParts = buildKidBoxingSingleParentParticipants(
    "child_only",
    { firstName: "Karim", lastName: "Benali" },
    [{ firstName: "Lina", lastName: "Benali", birthDate: childBirthA }]
  );
  assert.equal(soloOneParts.length, 1);
  assert.equal(soloOneParts[0].role, "child");
  const soloOneRes = validateKidBoxingRegistrationInput({
    formulaCode: "child_only",
    slotCode: "mercredi_16h00",
    installmentsCount: 1,
    guardian: validGuardian,
    participants: soloOneParts,
  });
  assert.equal(soloOneRes.ok, true);
  assert.equal(soloOneRes.validated.pricing.parentsCount, 0);
  assert.equal(soloOneRes.validated.pricing.childrenCount, 1);
  assert.equal(soloOneRes.validated.pricing.totalAmountCents, 35000);

  // 2. Enfant seul : 1 parent responsable + 3 enfants en 3x => 350 + 2*250 = 850 €
  const soloThreeParts = buildKidBoxingSingleParentParticipants(
    "child_only",
    { firstName: "Karim", lastName: "Benali" },
    [
      { firstName: "Lina", lastName: "Benali", birthDate: childBirthA },
      { firstName: "Adam", lastName: "Benali", birthDate: childBirthB },
      { firstName: "Sami", lastName: "Benali", birthDate: childBirthC },
    ]
  );
  assert.equal(soloThreeParts.length, 3);
  const soloThreeRes = validateKidBoxingRegistrationInput({
    formulaCode: "child_only",
    slotCode: "samedi_15h00",
    installmentsCount: 3,
    guardian: validGuardian,
    participants: soloThreeParts,
  });
  assert.equal(soloThreeRes.ok, true);
  assert.equal(soloThreeRes.validated.pricing.parentsCount, 0);
  assert.equal(soloThreeRes.validated.pricing.childrenCount, 3);
  assert.equal(soloThreeRes.validated.pricing.totalAmountCents, 85000);
  assert.equal(
    soloThreeRes.validated.pricing.installments.reduce((sum, i) => sum + i.amountCents, 0),
    85000
  );

  // 3. Parent + Enfants : 1 parent responsable pratiquant + 1 enfant => 499 €, parents_count=1
  const pcOneParts = buildKidBoxingSingleParentParticipants(
    "parent_child",
    { firstName: "Karim", lastName: "Benali", birthDate: parentBirth },
    [{ firstName: "Lina", lastName: "Benali", birthDate: childBirthA }]
  );
  assert.equal(pcOneParts.length, 2);
  assert.equal(pcOneParts[0].role, "parent");
  assert.equal(pcOneParts[1].role, "child");
  const pcOneRes = validateKidBoxingRegistrationInput({
    formulaCode: "parent_child",
    slotCode: "mercredi_16h00",
    installmentsCount: 2,
    guardian: validGuardian,
    participants: pcOneParts,
  });
  assert.equal(pcOneRes.ok, true);
  assert.equal(pcOneRes.validated.pricing.parentsCount, 1);
  assert.equal(pcOneRes.validated.pricing.childrenCount, 1);
  assert.equal(pcOneRes.validated.pricing.totalAmountCents, 49900);
  assert.deepEqual(
    pcOneRes.validated.pricing.installments.map((i) => i.amountCents),
    [24950, 24950]
  );

  // 4. Parent + Enfants : 1 parent responsable + 2 enfants en 3x => 749 €
  const pcTwoParts = buildKidBoxingSingleParentParticipants(
    "parent_child",
    { firstName: "Karim", lastName: "Benali", birthDate: parentBirth },
    [
      { firstName: "Lina", lastName: "Benali", birthDate: childBirthA },
      { firstName: "Adam", lastName: "Benali", birthDate: childBirthB },
    ]
  );
  const pcTwoRes = validateKidBoxingRegistrationInput({
    formulaCode: "parent_child",
    slotCode: "samedi_15h00",
    installmentsCount: 3,
    guardian: validGuardian,
    participants: pcTwoParts,
  });
  assert.equal(pcTwoRes.ok, true);
  assert.equal(pcTwoRes.validated.pricing.parentsCount, 1);
  assert.equal(pcTwoRes.validated.pricing.childrenCount, 2);
  assert.equal(pcTwoRes.validated.pricing.totalAmountCents, 74900);

  // 5. Rejet strict côté serveur de plusieurs parents sur `parent_child`
  const twoParentsRejected = validateKidBoxingRegistrationInput({
    formulaCode: "parent_child",
    slotCode: "mercredi_16h00",
    installmentsCount: 1,
    guardian: validGuardian,
    participants: [
      { role: "parent", firstName: "Karim", lastName: "Benali", birthDate: parentBirth },
      { role: "parent", firstName: "Nadia", lastName: "Benali", birthDate: parentBirth },
      { role: "child", firstName: "Lina", lastName: "Benali", birthDate: childBirthA },
    ],
  });
  assert.equal(twoParentsRejected.ok, false);
  assert.equal(twoParentsRejected.code, "TOO_MANY_PARENTS");
});

test("Validation par champ et par carte (validateKidBoxingSingleParentForm)", () => {
  const yearNow = new Date().getUTCFullYear();
  const validChildBirth = `${yearNow - 9}-05-15`;
  const validParentBirth = `${yearNow - 35}-02-10`;

  // Enfant seul valide sans date de naissance parent
  const okSolo = validateKidBoxingSingleParentForm({
    formulaCode: "child_only",
    parent: {
      firstName: "Karim",
      lastName: "Benali",
      phone: "06 12 34 56 78",
      email: "karim@example.fr",
      birthDate: "",
    },
    children: [{ id: "child-1", firstName: "Lina", lastName: "Benali", birthDate: validChildBirth }],
    hasSelectedSlot: true,
    consentRgpd: true,
    consentRules: true,
  });
  assert.equal(okSolo.ok, true);

  // Parent + Enfants sans date de naissance parent => erreur ciblée sur parent.birthDate
  const missingParentBirth = validateKidBoxingSingleParentForm({
    formulaCode: "parent_child",
    parent: {
      firstName: "Karim",
      lastName: "Benali",
      phone: "06 12 34 56 78",
      email: "karim@example.fr",
      birthDate: "",
    },
    children: [{ id: "child-1", firstName: "Lina", lastName: "Benali", birthDate: validChildBirth }],
    hasSelectedSlot: true,
    consentRgpd: true,
    consentRules: true,
  });
  assert.equal(missingParentBirth.ok, false);
  assert.ok(missingParentBirth.errors.parent.birthDate);

  // Coordonnées parent invalides + 2e enfant en doublon + consentements non cochés
  const invalidForm = validateKidBoxingSingleParentForm({
    formulaCode: "parent_child",
    parent: {
      firstName: "K",
      lastName: "",
      phone: "123",
      email: "email-invalide",
      birthDate: validParentBirth,
    },
    children: [
      { id: "child-1", firstName: "Lina", lastName: "Benali", birthDate: validChildBirth },
      { id: "child-2", firstName: "lina", lastName: "BENALI", birthDate: validChildBirth },
    ],
    hasSelectedSlot: false,
    consentRgpd: false,
    consentRules: true,
  });
  assert.equal(invalidForm.ok, false);
  assert.ok(invalidForm.errors.parent.firstName);
  assert.ok(invalidForm.errors.parent.lastName);
  assert.ok(invalidForm.errors.parent.phone);
  assert.ok(invalidForm.errors.parent.email);
  assert.ok(invalidForm.errors.children["child-2"]?.firstName);
  assert.ok(invalidForm.errors.slot);
  assert.ok(invalidForm.errors.consents);
});

test("Contrat UI simplifié & préservation stricte du schéma Supabase (aucune migration)", () => {
  const kbFlowSrc = fs.readFileSync(
    path.join(ROOT, "components/kid-boxing/KidBoxingRegistrationFlow.tsx"),
    "utf8"
  );
  const kbActionSrc = fs.readFileSync(
    path.join(ROOT, "app/kid-boxing/actions.ts"),
    "utf8"
  );
  const kbTypesSrc = fs.readFileSync(
    path.join(ROOT, "lib/kid-boxing/types.ts"),
    "utf8"
  );

  // Bloc unique Parent responsable + cartes Enfants
  assert.ok(kbFlowSrc.includes("Parent responsable"));
  assert.ok(kbFlowSrc.includes("Ajouter un enfant"));
  assert.ok(kbFlowSrc.includes("Retirer"));
  assert.ok(kbFlowSrc.includes("Enfant seul"));
  assert.ok(kbFlowSrc.includes("Parent + Enfants"));

  // Suppression totale de la section redondante Parents pratiquants, du bouton de recopie et des suppléments UI
  assert.equal(kbFlowSrc.includes("Parents pratiquants"), false);
  assert.equal(kbFlowSrc.includes("Utiliser le responsable légal comme Parent #1"), false);
  assert.equal(kbFlowSrc.includes("copyGuardianToFirstParent"), false);
  assert.equal(kbFlowSrc.includes("Ajouter un parent"), false);
  assert.equal(kbFlowSrc.includes("(+150 €)"), false);
  assert.equal(kbFlowSrc.includes("(+250 €)"), false);
  assert.equal(kbFlowSrc.includes("Adresse postale"), false);
  assert.equal(kbFlowSrc.includes("Contact d&apos;urgence"), false);

  // Zéro colonne parents_contacts ni nouveau paramètre RPC
  assert.equal(kbActionSrc.includes("parents_contacts"), false);
  assert.equal(kbActionSrc.includes("p_parents_contacts"), false);
  assert.equal(kbTypesSrc.includes("parents_contacts"), false);
});

test("Parcours guidé en 4 étapes : validation par étape, zéro total anticipé, zéro choix de créneau, planning dynamique & compatibilité admin", () => {
  const yearNow = new Date().getUTCFullYear();
  const childBirth = `${yearNow - 8}-05-10`;
  const parentBirth = `${yearNow - 34}-04-12`;

  // 1. Validation Étape 2 (Parent responsable)
  assert.equal(
    validateKidBoxingParentStep("child_only", {
      firstName: "Karim",
      lastName: "Benali",
      phone: "06 12 34 56 78",
      email: "karim@example.fr",
      birthDate: "",
    }).ok,
    true,
    "Enfant seul ne doit pas exiger la date de naissance du parent à l'étape 2"
  );
  const step2MissingBirth = validateKidBoxingParentStep("parent_child", {
    firstName: "Karim",
    lastName: "Benali",
    phone: "06 12 34 56 78",
    email: "karim@example.fr",
    birthDate: "",
  });
  assert.equal(step2MissingBirth.ok, false);
  assert.ok(step2MissingBirth.errors.birthDate);

  assert.equal(
    validateKidBoxingParentStep("parent_child", {
      firstName: "Karim",
      lastName: "Benali",
      phone: "06 12 34 56 78",
      email: "karim@example.fr",
      birthDate: parentBirth,
    }).ok,
    true
  );

  // 2. Validation Étape 3 (Enfants : min 1, max 8, bornes dynamiques, doublons)
  assert.equal(validateKidBoxingChildrenStep([]).ok, false);
  const nineChildren = Array.from({ length: 9 }, (_, i) => ({
    id: `c-${i + 1}`,
    firstName: `Enfant${i + 1}`,
    lastName: "Benali",
    birthDate: `${yearNow - 7}-01-${String(i + 10).padStart(2, "0")}`,
  }));
  assert.equal(validateKidBoxingChildrenStep(nineChildren).ok, false);
  const step3Valid = validateKidBoxingChildrenStep(
    [
      { id: "c-1", firstName: "Lina", lastName: "Benali", birthDate: childBirth },
      { id: "c-2", firstName: "Adam", lastName: "Benali", birthDate: `${yearNow - 10}-06-15` },
    ],
    { minChildAge: 5, maxChildAge: 13, ageRestrictionEnabled: true }
  );
  assert.equal(step3Valid.ok, true);

  // 3. Contrats du parcours 4 étapes dans KidBoxingRegistrationFlow.tsx
  const kbFlowSrc = fs.readFileSync(
    path.join(ROOT, "components/kid-boxing/KidBoxingRegistrationFlow.tsx"),
    "utf8"
  );
  assert.ok(kbFlowSrc.includes("Étape {currentStep} sur 4"));
  assert.ok(kbFlowSrc.includes("currentStep === 1"));
  assert.ok(kbFlowSrc.includes("currentStep === 2"));
  assert.ok(kbFlowSrc.includes("currentStep === 3"));
  assert.ok(kbFlowSrc.includes("currentStep === 4"));
  assert.ok(kbFlowSrc.includes("Précédent"));
  assert.ok(kbFlowSrc.includes("Continuer"));
  assert.ok(kbFlowSrc.includes("Confirmer mon inscription"));
  assert.ok(kbFlowSrc.includes("Deux entraînements par semaine :"));
  assert.ok(kbFlowSrc.includes("Planning hebdomadaire"));

  // Aucune étape manuelle de sélection de créneau ni colonne récapitulatif financier anticipé
  assert.equal(kbFlowSrc.includes("Choix du créneau"), false);
  assert.equal(kbFlowSrc.includes("setSelectedTemplateId"), false);
  assert.equal(kbFlowSrc.includes("<aside"), false);

  // Vérifie que le calcul financier affiché (`pricingSummary`) n'est rendu qu'à l'étape 4
  const step4Index = kbFlowSrc.indexOf("{currentStep === 4 && (");
  const firstPricingRenderIndex = kbFlowSrc.indexOf("{pricingSummary && (");
  assert.ok(step4Index > 0, "Bloc étape 4 introuvable");
  assert.ok(
    firstPricingRenderIndex > step4Index,
    "Le récapitulatif financier ne doit être affiché qu'à l'étape 4"
  );

  // 4. Vérification affichage administration intact (AdminKidBoxingView + KidBoxingDetailModal)
  const adminViewSrc = fs.readFileSync(
    path.join(ROOT, "components/admin/kid-boxing/AdminKidBoxingView.tsx"),
    "utf8"
  );
  const adminModalSrc = fs.readFileSync(
    path.join(ROOT, "components/admin/kid-boxing/KidBoxingDetailModal.tsx"),
    "utf8"
  );
  assert.ok(adminViewSrc.includes("resolveKidBoxingSlotLabel"));
  assert.ok(adminModalSrc.includes("registration.guardian_first_name"));
  assert.ok(adminModalSrc.includes("registration.participants.map"));
  assert.ok(adminModalSrc.includes("registration.installments.map"));
});

console.log(`\n✅ ${passed} tests validation & sécurité réussis.\n`);
