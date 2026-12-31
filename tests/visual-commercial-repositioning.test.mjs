import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);

function loadTsModule(relPath) {
  const fullPath = path.join(ROOT, relPath);
  const src = fs.readFileSync(fullPath, "utf8");
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: fullPath,
  });

  const mod = { exports: {} };
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", transpiled.outputText);
  fn(mod.exports, require, mod, fullPath, path.dirname(fullPath));
  return mod.exports;
}

const disciplinesMod = loadTsModule("data/disciplines.ts");
const formatsMod = loadTsModule("data/formats.ts");
const kbPricingMod = loadTsModule("lib/kid-boxing/pricing.ts");

const navbarSrc = fs.readFileSync(path.join(ROOT, "components/layout/Navbar.tsx"), "utf8");
const cardsSrc = fs.readFileSync(path.join(ROOT, "components/sections/CardsSection.tsx"), "utf8");
const pricingSrc = fs.readFileSync(path.join(ROOT, "components/sections/PricingSection.tsx"), "utf8");
const heroSrc = fs.readFileSync(path.join(ROOT, "components/sections/HeroSection.tsx"), "utf8");
const kbFlowSrc = fs.readFileSync(path.join(ROOT, "components/kid-boxing/KidBoxingRegistrationFlow.tsx"), "utf8");
const planDetailSrc = fs.readFileSync(path.join(ROOT, "components/sections/PlanDetailView.tsx"), "utf8");

test("1. Abandon Ma famille & retrait de KID BOXING du menu principal (sans casser les pages Kid Boxing)", () => {
  assert.equal(fs.existsSync(path.join(ROOT, "app/(membre)/membre/famille")), false);
  assert.equal(navbarSrc.includes('"/kid-boxing"'), false, "Kid Boxing doit être retiré du menu principal");
  assert.equal(navbarSrc.includes("Kid Boxing"), false, "Kid Boxing doit être retiré du menu principal");
  assert.equal(fs.existsSync(path.join(ROOT, "app/kid-boxing/page.tsx")), true);
  assert.equal(fs.existsSync(path.join(ROOT, "components/sections/KidBoxingDetailView.tsx")), true);
});

test("2. Carte KID BOXING sur l'accueil : texte court sans prix ni dates, bouton En savoir plus", () => {
  const kid = disciplinesMod.getDisciplineBySlug("kid-boxing");
  assert.equal(
    kid.shortDescription,
    "Un programme de Kick Boxing dédié aux enfants et aux parents pour développer la motricité, la coordination, la confiance en soi et le plaisir de pratiquer ensemble."
  );
  assert.equal(/€|2026|2027|saison/i.test(kid.shortDescription), false);
  assert.ok(cardsSrc.includes("EN SAVOIR PLUS"));
  assert.equal(cardsSrc.includes("Inscription familiale"), false);
});

test("3. Réintégration de la Boxe Anglaise + Cours collectifs adultes", () => {
  assert.deepEqual(
    disciplinesMod.mainDisciplinesList.map((d) => d.slug),
    ["kick-boxing", "boxe-thai", "boxe-anglaise"]
  );
  const boxe = disciplinesMod.getDisciplineBySlug("boxe-anglaise");
  assert.equal(boxe.kind, "main_discipline");
  assert.ok(heroSrc.includes("BOXE ANGLAISE"));

  // Conservée dans les cours adultes ET dans le coaching individuel
  const collective = formatsMod.getFormatBySlug("small-group");
  assert.equal(collective.title, "COURS ADULTES");
  assert.ok(collective.prestations.some((p) => /Boxe Anglaise/i.test(p.title)));

  const priv = formatsMod.getFormatBySlug("coaching-prive");
  assert.ok(priv.prestations.some((p) => /Boxe anglaise/i.test(p.title)));

  // Rubrique Cours adultes présente sur /tarifs sans "groupe réduit" ni "Cours collectifs adultes"
  assert.ok(pricingSrc.includes("COURS ADULTES"));
  assert.equal(/Cours\s+collectifs\s+adultes/i.test(pricingSrc), false);
  assert.equal(/groupe\s+r[eé]duit|petits?\s+groupes?|semi[- ]?collectifs?/i.test(pricingSrc), false);
});

test("4. Simplification des formules KID BOXING (2 formules publiques, conservation historique Pack Famille)", () => {
  // Sur PricingSection (/tarifs)
  assert.ok(pricingSrc.includes("Enfant seul"));
  assert.ok(pricingSrc.includes("Parent + Enfants"));
  assert.equal(pricingSrc.includes("family_pack"), false, "Pack Famille ne doit plus être affiché dans PricingSection");
  assert.equal(/Pack\s+Famille/i.test(pricingSrc), false);
  assert.equal(/999/.test(pricingSrc), false);
  assert.equal(/1,\s*2\s*ou\s*3/i.test(pricingSrc), false);
  assert.equal(/suppl[eé]mentaire/i.test(pricingSrc), false);
  assert.equal(/fr[eè]res|s[oœ]urs/i.test(pricingSrc), false);

  // Sur PlanDetailView (cartes Autres formules)
  assert.equal(/Pack\s+Famille/i.test(planDetailSrc), false);
  assert.equal(/1,\s*2\s*ou\s*3×/i.test(planDetailSrc), false);

  // Sur KidBoxingRegistrationFlow (sélection 2 formules visibles, échelonnement conservé dans le parcours)
  assert.ok(kbFlowSrc.includes("Enfant seul"));
  assert.ok(kbFlowSrc.includes("Parent + Enfants"));
  assert.equal(kbFlowSrc.includes('["parent_child", "child_only", "family_pack"]'), false);
  assert.ok(kbFlowSrc.includes("installmentsCount"), "Le paiement échelonné dans le parcours d'inscription reste intact");

  // Conservation stricte du Pack Famille dans lib/kid-boxing/pricing.ts (dossiers historiques & admin)
  assert.equal(kbPricingMod.KID_BOXING_FORMULAS.family_pack.basePriceCents, 99900);
  assert.equal(kbPricingMod.KID_BOXING_PRICES_CENTS.CHILD_ONLY_BASE, 35000);
  assert.equal(kbPricingMod.KID_BOXING_PRICES_CENTS.PARENT_CHILD_BASE, 49900);
});

test("5. Cartes tarifaires premium (/tarifs) : badges + 7 descriptions officielles exactes, zéro liste d'avantages", () => {
  assert.equal(pricingSrc.includes("getPlanDisplayDescription"), true, "Le fallback description doit rester présent");
  assert.equal(pricingSrc.includes("getPlanDisplayBadge"), true, "Les badges distinctifs doivent être affichés sur les cartes");
  assert.equal(pricingSrc.includes("Formule recommandée"), true, "La formule recommandée doit être mise en évidence");
  assert.equal(pricingSrc.includes("getPlanDisplayFeatures"), false, "Les listes d'avantages ne doivent pas apparaître sur les cartes");
  assert.equal(pricingSrc.includes("CheckCircle2"), false, "Aucune liste à puces CheckCircle2 sur les cartes tarifaires");

  const expectedDescriptions = [
    "La formule idéale pour s’entraîner régulièrement dans sa discipline de prédilection avec un encadrement technique rigoureux.",
    "L’accès complet et illimité à l’ensemble des disciplines adultes pour progresser sur tous les aspects du combat.",
    "La liberté totale pour s’entraîner en accès illimité renouvelable chaque mois sans engagement de durée.",
    "Une initiation au Kick Boxing pour développer la coordination, la confiance en soi et le goût de l'effort.",
    "Une activité sportive à partager pour renforcer les liens familiaux, créer des moments de complicité et grandir ensemble.",
    "Un accompagnement personnalisé pour travailler votre technique, progresser à votre rythme et atteindre vos objectifs.",
    "Un suivi individuel sur la durée pour construire une progression solide et développer pleinement votre potentiel.",
  ];
  for (const desc of expectedDescriptions) {
    assert.ok(pricingSrc.includes(desc), `Description officielle manquante ou altérée : ${desc}`);
  }

  // Périodicités adultes, frais de dossier et cartes Cours Individuels harmonisées
  assert.ok(pricingSrc.includes("À LA SAISON"));
  assert.ok(pricingSrc.includes("AU MOIS"));
  assert.ok(pricingSrc.includes("60 € DE FRAIS DE DOSSIER"));
  assert.ok(pricingSrc.includes("Aucun frais de dossier"));
  assert.ok(pricingSrc.includes("COURS INDIVIDUELS"));
  assert.ok(pricingSrc.includes("SANS ENGAGEMENT"));
  assert.ok(pricingSrc.includes("ENGAGEMENT ANNUEL"));
  assert.ok(pricingSrc.includes("Engagement 12 mois"));
  assert.ok(pricingSrc.includes("Sans engagement"));
});

test("6. Harmonisation des frais de dossier (60 € annuel uniquement, 0 € mensuel) & section NOS FORMATS épurée", () => {
  const planDetailsSrc = fs.readFileSync(path.join(ROOT, "data/plan-details.ts"), "utf8");
  const onboardingSrc = fs.readFileSync(
    path.join(ROOT, "components/membre/MembershipOnboardingView.tsx"),
    "utf8"
  );
  const formatsSectionSrc = fs.readFileSync(
    path.join(ROOT, "components/sections/FormatsSection.tsx"),
    "utf8"
  );
  const formatsDataSrc = fs.readFileSync(path.join(ROOT, "data/formats.ts"), "utf8");

  // Zéro ancien tarif 90 € dans les écrans publics, FAQ et administration
  const faqSrc = fs.readFileSync(path.join(ROOT, "data/faq.ts"), "utf8");
  const adminFormulesSrc = fs.readFileSync(
    path.join(ROOT, "components/admin/AdminFormulesView.tsx"),
    "utf8"
  );
  assert.equal(/90\s*€/.test(pricingSrc), false, "/tarifs ne doit contenir aucun 90 €");
  assert.equal(/90\s*€/.test(planDetailsSrc), false, "data/plan-details.ts ne doit contenir aucun 90 €");
  assert.equal(/90\s*€/.test(onboardingSrc), false, "MembershipOnboardingView ne doit contenir aucun 90 €");
  assert.equal(/(?<!\d)90\s*€/.test(faqSrc), false, "data/faq.ts ne doit plus contenir 90 €");
  assert.equal(/(?<!\d)90\s*€/.test(adminFormulesSrc), false, "AdminFormulesView.tsx ne doit plus contenir 90 €");
  assert.ok(faqSrc.includes("60 € de frais de dossier"));
  assert.ok(adminFormulesSrc.includes("frais de dossier 60 €"));

  // 60 € annuels & 0 € mensuels présents sur les 3 écrans
  assert.ok(planDetailsSrc.includes("Frais de dossier : 60 €"));
  assert.ok(planDetailsSrc.includes("Aucun frais de dossier"));
  assert.ok(onboardingSrc.includes("60 € de frais de dossier"));
  assert.ok(onboardingSrc.includes("Aucun frais de dossier"));

  // Section NOS FORMATS : Cours adultes, Coaching individuel, zéro 1-on-1, zéro liste à puces
  assert.equal(formatsSectionSrc.includes("<ul"), false, "FormatsSection ne doit plus contenir de liste <ul>");
  assert.equal(formatsSectionSrc.includes("<li"), false, "FormatsSection ne doit plus contenir de <li>");
  assert.equal(formatsSectionSrc.includes("CheckCircle2"), false);
  assert.equal(/1-on-1/i.test(formatsSectionSrc), false);
  assert.equal(/1-on-1/i.test(formatsDataSrc), false);
  assert.ok(formatsSectionSrc.includes("DÉCOUVRIR CE FORMAT"));
  assert.ok(formatsSectionSrc.includes("Tarifs"));
});

test("7. Phase 1 Corrections bloquantes : horaires Kid Boxing, Cours Individuels (4-6), TrialBookingModal, disciplines & liens", () => {
  const faqSrc = fs.readFileSync(path.join(ROOT, "data/faq.ts"), "utf8");
  const planDetailsSrc = fs.readFileSync(path.join(ROOT, "data/plan-details.ts"), "utf8");
  const discoverySrc = fs.readFileSync(path.join(ROOT, "components/sections/DiscoveryPageView.tsx"), "utf8");
  const onboardingSrc = fs.readFileSync(path.join(ROOT, "components/membre/MembershipOnboardingView.tsx"), "utf8");
  const methodSrc = fs.readFileSync(path.join(ROOT, "components/sections/MethodSection.tsx"), "utf8");
  const quickActionSrc = fs.readFileSync(path.join(ROOT, "components/membre/modals/QuickActionModal.tsx"), "utf8");
  const trialModalSrc = fs.readFileSync(path.join(ROOT, "components/modals/TrialBookingModal.tsx"), "utf8");
  const trialApiSrc = fs.readFileSync(path.join(ROOT, "app/api/trial-bookings/route.ts"), "utf8");
  const trialLibSrc = fs.readFileSync(path.join(ROOT, "lib/supabase/trial-bookings.ts"), "utf8");
  const emailSrc = fs.readFileSync(path.join(ROOT, "lib/email.ts"), "utf8");
  const kidPageSrc = fs.readFileSync(path.join(ROOT, "app/kid-boxing/page.tsx"), "utf8");
  const planningDataSrc = fs.readFileSync(path.join(ROOT, "data/planning.ts"), "utf8");
  const memberPlanningSrc = fs.readFileSync(path.join(ROOT, "components/membre/MemberPlanningView.tsx"), "utf8");

  // 1. Kid Boxing : identifiants techniques historiques préservés + horaires dynamiques sans hardcoding
  assert.equal(kbPricingMod.KID_BOXING_SLOTS.mercredi_16h00.code, "mercredi_16h00");
  assert.equal(kbPricingMod.KID_BOXING_SLOTS.mercredi_16h00.timeLabel, "11h00 – 12h30");
  assert.equal(kbPricingMod.KID_BOXING_SLOTS.mercredi_16h00.fullLabel, "Mercredi · 11h00 – 12h30");
  assert.equal(kbPricingMod.KID_BOXING_SLOTS.samedi_15h00.code, "samedi_15h00");
  assert.equal(kbPricingMod.KID_BOXING_SLOTS.samedi_15h00.timeLabel, "15h00 – 16h30");
  assert.ok(kidPageSrc.includes("extractKidBoxingDynamicSlots"));
  assert.equal(/16h–17h30|16h00–17h30|Mercredi 11h00–12h30/.test(kidPageSrc), false);
  assert.ok(faqSrc.includes("/kid-boxing"));
  assert.equal(/16h00–17h30|Mercredi 11h00–12h30/.test(faqSrc), false);
  assert.ok(planningDataSrc.includes('startTime: "11:00", endTime: "12:30", discipline: "Kid Boxing"'));
  assert.ok(planningDataSrc.includes('startTime: "15:00", endTime: "16:30", discipline: "Kid Boxing"'));

  // 2. Cours Individuels : 4 à 6 pratiquants avec accompagnement individualisé, zéro 1-on-1
  assert.ok(memberPlanningSrc.includes("4 à 6 pratiquants"));
  assert.ok(planDetailSrc.includes("4 à 6 pratiquants"));
  assert.equal(/1-on-1/i.test(planDetailSrc), false);
  assert.equal(/1-on-1/i.test(planDetailsSrc), false);
  assert.equal(/1-on-1/i.test(faqSrc), false);
  assert.ok(pricingSrc.includes("4 à 6 pratiquants"));

  // 3. TrialBookingModal + API + Email : Striking Camp (zéro Marseille Fight Club) + Lady Striking dynamique
  assert.equal(/Marseille Fight Club/i.test(trialModalSrc), false);
  assert.equal(/Marseille Fight Club/i.test(trialApiSrc), false);
  assert.equal(/Marseille Fight Club/i.test(emailSrc), false);
  assert.ok(trialModalSrc.includes('VENUE_NAME = "Striking Camp"'));
  assert.ok(trialModalSrc.includes('name: "Lady Striking"'));
  assert.ok(trialLibSrc.includes("groupTrialSessionsByDiscipline"));
  assert.equal(trialLibSrc.includes("isSaturdayLadyStriking"), false);
  assert.equal(
    trialModalSrc.includes("Mardi 18:00 Kick Boxing, Vendredi 18:00 Boxe Thaï"),
    false
  );

  // 4. Zéro Striking MMA sur la vitrine commerciale (/tarifs/[slug], FAQ, /cours-decouverte) + Essentiel 4 disciplines
  assert.equal(/Striking MMA/i.test(planDetailsSrc), false);
  assert.equal(/Striking MMA/i.test(faqSrc), false);
  assert.equal(/Striking MMA/i.test(discoverySrc), false);
  assert.equal(/parmi 5 disciplines/i.test(planDetailsSrc), false);
  assert.ok(planDetailsSrc.includes("1 discipline au choix parmi 4 disciplines"));

  // 5. Frais de dossier sur les cartes Cours Individuels dans PricingSection
  const privateSection = pricingSrc.slice(pricingSrc.indexOf('id="cours-prives"'));
  assert.ok(privateSection.includes("60 € DE FRAIS DE DOSSIER"));
  assert.ok(privateSection.includes("Aucun frais de dossier"));

  // 6. Espace adhésion : disciplines Essentiel filtrées & Pack Famille masqué publiquement (conservé dans pricing.ts)
  assert.equal(onboardingSrc.includes('"Boxing Bag"'), false);
  assert.equal(onboardingSrc.includes('"KB Shred"'), false);
  assert.equal(onboardingSrc.includes('"Striking"'), false);
  assert.equal(onboardingSrc.includes("family_pack"), false);
  assert.equal(kbPricingMod.KID_BOXING_PRICES_CENTS.FAMILY_PACK, 99900);
  assert.equal(kbPricingMod.KID_BOXING_PRICES_CENTS.EXTRA_CHILD, 25000);
  assert.equal(kbPricingMod.KID_BOXING_PRICES_CENTS.EXTRA_PARENT, 15000);

  // 7. MethodSection : lien /contact#essai remplacé par /cours-decouverte
  assert.equal(methodSrc.includes("/contact#essai"), false);
  assert.ok(methodSrc.includes('href="/cours-decouverte"'));

  // 8. QuickActionModal : disciplines Cours Adultes officielles (zéro Boxing Bag / KB Shred / Striking discipline)
  assert.equal(/Boxing Bag|KB Shred|Striking MMA|\bStriking\b(?!\s+Camp)/i.test(quickActionSrc), false);
  assert.ok(quickActionSrc.includes("Kick Boxing, Boxe Thaï, Boxe Anglaise"));
});
