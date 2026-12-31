import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);

const moduleCache = new Map();

function loadTsModule(relPath) {
  const fullPath = path.join(ROOT, relPath);
  if (moduleCache.has(fullPath)) return moduleCache.get(fullPath);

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
  moduleCache.set(fullPath, mod.exports);

  const customRequire = (specifier) => {
    if (specifier.startsWith("@/")) {
      const targetRel = specifier.slice(2);
      const candidates = [`${targetRel}.ts`, `${targetRel}.tsx`, `${targetRel}/index.ts`];
      for (const c of candidates) {
        if (fs.existsSync(path.join(ROOT, c))) {
          return loadTsModule(c);
        }
      }
    }
    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      const baseDir = path.dirname(fullPath);
      const resolved = path.resolve(baseDir, specifier);
      const candidates = [`${resolved}.ts`, `${resolved}.tsx`, `${resolved}/index.ts`];
      for (const c of candidates) {
        if (fs.existsSync(c)) {
          return loadTsModule(path.relative(ROOT, c));
        }
      }
    }
    return require(specifier);
  };

  const fn = new Function(
    "exports",
    "require",
    "module",
    "__filename",
    "__dirname",
    transpiled.outputText
  );
  fn(mod.exports, customRequire, mod, fullPath, path.dirname(fullPath));
  moduleCache.set(fullPath, mod.exports);
  return mod.exports;
}

const dynamicScheduleMod = loadTsModule("lib/supabase/dynamic-schedule.ts");
const trialBookingsMod = loadTsModule("lib/supabase/trial-bookings.ts");
const smallGroupMod = loadTsModule("lib/supabase/small-group.ts");
const kbPricingMod = loadTsModule("lib/kid-boxing/pricing.ts");

function readFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

// ---------------------------------------------------------------------------
// B1 — COURS D'ESSAI 100 % DYNAMIQUES
// ---------------------------------------------------------------------------
test("B1. Normalisation & regroupement dynamique des cours d'essai (horaires libres admin)", () => {
  assert.equal(trialBookingsMod.normalizeTrialDisciplineName("Lady Striking"), "Lady Striking");
  assert.equal(trialBookingsMod.normalizeTrialDisciplineName("Boxe Thaï"), "Boxe Thaï");
  assert.equal(trialBookingsMod.normalizeTrialDisciplineName("Muay Thai"), "Boxe Thaï");
  assert.equal(trialBookingsMod.normalizeTrialDisciplineName("Kick Boxing"), "Kick Boxing");
  assert.equal(trialBookingsMod.normalizeTrialDisciplineName("Boxe anglaise"), "Boxe Anglaise");
  // Disciplines exclues des essais adultes publics
  assert.equal(trialBookingsMod.normalizeTrialDisciplineName("Kid Boxing"), null);
  assert.equal(trialBookingsMod.normalizeTrialDisciplineName("Striking Elite"), null);
  assert.equal(trialBookingsMod.normalizeTrialDisciplineName("Boxing Bag"), null);

  // Simule les vrais horaires actuels de production (Lady Striking Mar/Mer/Ven 17:00,
  // Boxe Thaï Lun/Mer 12:15 & Jeu 17:30) + une séance complète (placesAvailable: 0) exclue
  const sessions = [
    {
      id: "s1",
      discipline: "Lady Striking",
      type: "small_group",
      starts_at: "2026-07-07T15:00:00.000Z",
      ends_at: "2026-07-07T16:00:00.000Z",
      dateStr: "2026-07-07",
      dateFormatted: "Mardi 7 juillet",
      dayName: "Mardi",
      timeFormatted: "17:00 → 18:00",
      placesAvailable: 10,
      maxCapacity: 25,
      isAvailable: true,
      level: "100% féminin",
    },
    {
      id: "s2",
      discipline: "Lady Striking",
      type: "small_group",
      starts_at: "2026-07-08T15:00:00.000Z",
      ends_at: "2026-07-08T16:00:00.000Z",
      dateStr: "2026-07-08",
      dateFormatted: "Mercredi 8 juillet",
      dayName: "Mercredi",
      timeFormatted: "17:00 → 18:00",
      placesAvailable: 8,
      maxCapacity: 25,
      isAvailable: true,
      level: "100% féminin",
    },
    {
      id: "s2-full",
      discipline: "Lady Striking",
      type: "small_group",
      starts_at: "2026-07-10T15:00:00.000Z",
      ends_at: "2026-07-10T16:00:00.000Z",
      dateStr: "2026-07-10",
      dateFormatted: "Vendredi 10 juillet",
      dayName: "Vendredi",
      timeFormatted: "17:00 → 18:00",
      placesAvailable: 0,
      maxCapacity: 25,
      isAvailable: false,
      level: "100% féminin",
    },
    {
      id: "s3",
      discipline: "Boxe Thaï",
      type: "small_group",
      starts_at: "2026-07-06T10:15:00.000Z",
      ends_at: "2026-07-06T11:15:00.000Z",
      dateStr: "2026-07-06",
      dateFormatted: "Lundi 6 juillet",
      dayName: "Lundi",
      timeFormatted: "12:15 → 13:15",
      placesAvailable: 12,
      maxCapacity: 25,
      isAvailable: true,
      level: "Tous niveaux",
    },
    {
      id: "s4",
      discipline: "Boxe Thaï",
      type: "small_group",
      starts_at: "2026-07-09T15:30:00.000Z",
      ends_at: "2026-07-09T16:30:00.000Z",
      dateStr: "2026-07-09",
      dateFormatted: "Jeudi 9 juillet",
      dayName: "Jeudi",
      timeFormatted: "17:30 → 18:30",
      placesAvailable: 5,
      maxCapacity: 25,
      isAvailable: true,
      level: "Tous niveaux",
    },
  ];

  const grouped = trialBookingsMod.groupTrialSessionsByDiscipline(sessions);
  assert.equal(grouped["Lady Striking"].sessions.length, 2);
  assert.equal(grouped["Lady Striking"].scheduleSummary, "Mardi 17:00 · Mercredi 17:00");
  assert.equal(grouped["Boxe Thaï"].sessions.length, 2);
  assert.equal(grouped["Boxe Thaï"].scheduleSummary, "Lundi 12:15 · Jeudi 17:30");
  assert.equal(grouped["Kick Boxing"].sessions.length, 0);
  assert.equal(grouped["Kick Boxing"].scheduleSummary, null);
  assert.equal(grouped["Boxe Anglaise"].sessions.length, 0);
});

test("B1. Aucun filtre horaire codé en dur dans trial-bookings.ts et TrialBookingModal.tsx", () => {
  const trialLib = readFile("lib/supabase/trial-bookings.ts");
  const trialModal = readFile("components/modals/TrialBookingModal.tsx");

  for (const forbidden of [
    "isTuesdayKick",
    "isFridayThai",
    "isSaturdayBoxing",
    "isSaturdayLadyStriking",
    'timeStr === "18:00"',
    'timeStr === "12:30"',
    "Mardi · 18:00",
    "Vendredi · 18:00",
    "Samedi · 09:00",
    "Samedi · 12:30",
  ]) {
    assert.equal(trialLib.includes(forbidden), false, `trial-bookings.ts contient ${forbidden}`);
    assert.equal(trialModal.includes(forbidden), false, `TrialBookingModal.tsx contient ${forbidden}`);
  }
});

// ---------------------------------------------------------------------------
// B2 — SYNCHRONISATION PLANNING & BUG TIMEZONE LUNDI PARIS
// ---------------------------------------------------------------------------
test("B2. Calcul fuseau Europe/Paris du lundi de la semaine (anti-bug minuit UTC)", () => {
  // Lundi 6 juillet 2026 à 00:30 heure de Paris = Dimanche 5 juillet 2026 à 22:30 UTC
  const parisMondayMidnightPlus30 = new Date("2026-07-05T22:30:00.000Z");
  assert.equal(
    smallGroupMod.getCurrentParisMondayDateStr(parisMondayMidnightPlus30),
    "2026-07-06"
  );
  // Début de semaine UTC ISO en CEST (UTC+2) -> 2026-07-05T22:00:00.000Z
  assert.equal(
    smallGroupMod.getCurrentParisWeekStartIso(parisMondayMidnightPlus30),
    "2026-07-05T22:00:00.000Z"
  );

  // Dimanche 12 juillet 2026 à 18:00 Paris -> toujours le lundi 6 juillet 2026
  const parisSunday = new Date("2026-07-12T16:00:00.000Z");
  assert.equal(smallGroupMod.getCurrentParisMondayDateStr(parisSunday), "2026-07-06");

  // Hiver (CET UTC+1) : Mercredi 7 janvier 2026 -> Lundi 5 janvier 2026 00:00 CET = 2026-01-04T23:00:00.000Z
  const parisWinterWed = new Date("2026-01-07T10:00:00.000Z");
  assert.equal(smallGroupMod.getCurrentParisMondayDateStr(parisWinterWed), "2026-01-05");
  assert.equal(
    smallGroupMod.getCurrentParisWeekStartIso(parisWinterWed),
    "2026-01-04T23:00:00.000Z"
  );
});

test("B2. Admin planning actions : gestion d'erreurs sync, signature RPC & revalidation Kid Boxing", () => {
  const adminPlanningActions = readFile("app/(admin)/admin/planning/actions.ts");
  assert.ok(adminPlanningActions.includes("getCurrentParisMondayDateStr"));
  assert.ok(adminPlanningActions.includes("invokeGenerateRecurringScheduleRpc"));
  assert.ok(adminPlanningActions.includes('revalidatePath("/kid-boxing")'));
  assert.ok(adminPlanningActions.includes('revalidatePath("/disciplines/kid-boxing")'));
  assert.ok(adminPlanningActions.includes('revalidatePath("/admin/kid-boxing")'));
  assert.ok(adminPlanningActions.includes("if (insertErr)"));
  assert.ok(adminPlanningActions.includes("if (updateErr)"));
  // Fallback capacité privée aligné sur 6 (et non plus 1)
  assert.equal(adminPlanningActions.includes('s.type === "private" ? 1 : 12'), false);
  assert.ok(adminPlanningActions.includes('s.type === "private" ? 6 : 12'));
});

// ---------------------------------------------------------------------------
// B3 — KID BOXING CONNECTÉ AU PLANNING DYNAMIQUE ADMIN
// ---------------------------------------------------------------------------
test("B3. Extraction dynamique des créneaux Kid Boxing, état vide & repli dossiers historiques", () => {
  const liveTemplates = [
    {
      id: "kb-sat",
      day_of_week: 5,
      start_time: "15:00:00",
      end_time: "16:00:00",
      type: "small_group",
      discipline: "Kid Boxing",
      level: "Tous niveaux",
      max_capacity: 30,
      is_active: true,
    },
    {
      id: "kb-wed-off",
      day_of_week: 2,
      start_time: "11:00:00",
      end_time: "12:30:00",
      type: "small_group",
      discipline: "Kid Boxing",
      level: "5-8 ans",
      max_capacity: 20,
      is_active: false,
    },
    {
      id: "adult-kb",
      day_of_week: 1,
      start_time: "18:00:00",
      end_time: "19:00:00",
      type: "small_group",
      discipline: "Kick Boxing",
      level: "Tous niveaux",
      max_capacity: 25,
      is_active: true,
    },
    {
      id: "kb-thu",
      day_of_week: 3,
      start_time: "17:00:00",
      end_time: "18:00:00",
      type: "small_group",
      discipline: "Kid Boxing",
      level: "9-13 ans",
      max_capacity: 20,
      is_active: true,
    },
  ];

  const slots = dynamicScheduleMod.extractKidBoxingDynamicSlots(liveTemplates);
  assert.equal(slots.length, 2);
  // Trié chronologiquement (Jeudi=3 avant Samedi=5)
  assert.equal(slots[0].dayLabel, "Jeudi");
  assert.equal(slots[0].timeLabel, "17h00 – 18h00");
  assert.equal(slots[0].legacySlotCode, null);

  assert.equal(slots[1].dayLabel, "Samedi");
  assert.equal(slots[1].timeLabel, "15h00 – 16h00");
  assert.equal(slots[1].fullLabel, "Samedi · 15h00 – 16h00");
  assert.equal(slots[1].legacySlotCode, "samedi_15h00");

  // Résolution de libellé : priorité dynamique pour Samedi, repli sûr historique pour Mercredi inactif
  assert.equal(
    dynamicScheduleMod.resolveKidBoxingSlotLabel("samedi_15h00", slots),
    "Samedi · 15h00 – 16h00"
  );
  assert.equal(
    dynamicScheduleMod.resolveKidBoxingSlotLabel("mercredi_16h00", slots),
    "Mercredi · 11h00 – 12h30"
  );

  // État vide : 0 créneau actif => jamais de faux créneau inventé
  assert.deepEqual(dynamicScheduleMod.extractKidBoxingDynamicSlots([]), []);
  assert.equal(dynamicScheduleMod.formatKidBoxingSlotsSummary([]), null);
});

test("B3. Zéro horaire Kid Boxing / Lady Striking codé en dur dans FAQ et vues admin/publiques", () => {
  const faqSrc = readFile("data/faq.ts");
  const adminKbSrc = readFile("components/admin/kid-boxing/AdminKidBoxingView.tsx");
  const kbFlowSrc = readFile("components/kid-boxing/KidBoxingRegistrationFlow.tsx");
  const kbActionSrc = readFile("app/kid-boxing/actions.ts");

  assert.equal(faqSrc.includes("le mardi de 17:00 à 18:00"), false);
  assert.equal(faqSrc.includes("jeudi de 17:30 à 18:30"), false);
  assert.equal(faqSrc.includes("samedi de 12:30 à 13:30"), false);
  assert.equal(faqSrc.includes("Mercredi 11h00–12h30"), false);

  assert.equal(adminKbSrc.includes("Mercredi 16h :"), false);
  assert.equal(adminKbSrc.includes("Samedi 15h :"), false);
  assert.ok(adminKbSrc.includes("resolveKidBoxingSlotLabel"));

  assert.ok(kbFlowSrc.includes("selectableSlots"));
  assert.ok(kbFlowSrc.includes("Aucun créneau Kid Boxing"));
  assert.ok(kbActionSrc.includes("SLOT_INACTIVE"));
});

// ---------------------------------------------------------------------------
// B4 — CAPACITÉS DYNAMIQUES ADMIN PARAMÈTRES (4–6 PRATIQUANTS)
// ---------------------------------------------------------------------------
test("B4. Calcul dynamique des capacités depuis recurring_schedule_templates", () => {
  const templates = [
    { id: "1", day_of_week: 0, start_time: "10:00", end_time: "10:50", type: "private", discipline: "Cours Privé", level: null, max_capacity: 6, is_active: true },
    { id: "2", day_of_week: 1, start_time: "11:00", end_time: "11:50", type: "private", discipline: "Cours Privé", level: null, max_capacity: 6, is_active: true },
    { id: "3", day_of_week: 1, start_time: "18:00", end_time: "19:00", type: "small_group", discipline: "Kick Boxing", level: null, max_capacity: 12, is_active: true },
    { id: "4", day_of_week: 3, start_time: "19:30", end_time: "21:00", type: "small_group", discipline: "Striking Elite", level: null, max_capacity: 50, is_active: true },
    { id: "5", day_of_week: 5, start_time: "09:00", end_time: "10:00", type: "private", discipline: "Cours Privé", level: null, max_capacity: 1, is_active: false },
  ];

  const privCap = dynamicScheduleMod.computeDynamicCapacitySummary(templates, "private");
  assert.equal(privCap.min, 6);
  assert.equal(privCap.max, 6);
  assert.equal(privCap.displayLabel, "6 max");
  assert.equal(privCap.templateCount, 2);

  const sgCap = dynamicScheduleMod.computeDynamicCapacitySummary(templates, "small_group");
  assert.equal(sgCap.min, 12);
  assert.equal(sgCap.max, 50);
  assert.equal(sgCap.displayLabel, "12 à 50 max");

  const emptyCap = dynamicScheduleMod.computeDynamicCapacitySummary([], "private");
  assert.equal(emptyCap.max, null);
  assert.equal(emptyCap.displayLabel, "Non configuré");

  const paramActionsSrc = readFile("app/(admin)/admin/parametres/actions.ts");
  assert.equal(paramActionsSrc.includes("private: 1,"), false);
  assert.ok(paramActionsSrc.includes("computeDynamicCapacitySummary"));
});

// ---------------------------------------------------------------------------
// I1, I2, I3 — FILTRE POSTGREST, CLEANUP HARDCODING & /planning SANS FALLBACK FICTIF
// ---------------------------------------------------------------------------
test("I1, I2, I3. Filtre temporel membre, suppression des fallbacks fictifs & /planning strict", () => {
  const sgSrc = readFile("lib/supabase/small-group.ts");
  assert.ok(sgSrc.includes('.eq("is_active", true)'));
  assert.ok(sgSrc.includes('.gte("starts_at", weekStartIso)'));

  const memberPlanningSrc = readFile("components/membre/MemberPlanningView.tsx");
  assert.equal(memberPlanningSrc.includes("25 Août"), false);
  assert.equal(memberPlanningSrc.includes("25 Septembre"), false);
  assert.equal(memberPlanningSrc.includes("31 Août 2026"), false);
  assert.ok(memberPlanningSrc.includes("Préparation physique (Boxing Shred)"));
  assert.ok(memberPlanningSrc.includes("privateQuota?.cycleStart"));

  const adminFormulesSrc = readFile("components/admin/AdminFormulesView.tsx");
  assert.equal(adminFormulesSrc.includes("5–8 ans : Mercredi 11:00–12:00"), false);
  assert.equal(adminFormulesSrc.includes("Jeudi 17:30 – 18:30"), false);

  const adminResSrc = readFile("components/admin/AdminReservationsView.tsx");
  assert.equal(adminResSrc.includes("OFFICIAL_PRIVATE_HOURS"), false);

  const adminPrivSrc = readFile("components/admin/AdminPrivateCoachingView.tsx");
  assert.equal(adminPrivSrc.includes("INITIAL_PRIVATE_SLOTS"), false);

  const adminPlanViewSrc = readFile("components/admin/AdminPlanningView.tsx");
  assert.equal(adminPlanViewSrc.includes('useState<string>("Boxing Bag")'), false);
  assert.equal(adminPlanViewSrc.includes('setSgFormDiscipline("Boxing Bag")'), false);

  const planningPageSrc = readFile("app/planning/page.tsx");
  const planningSectionSrc = readFile("components/sections/PlanningSection.tsx");
  assert.equal(planningPageSrc.includes("publicScheduleData"), false);
  assert.equal(planningSectionSrc.includes("defaultScheduleData"), false);
  assert.ok(planningPageSrc.includes("scheduleState"));
  assert.ok(planningSectionSrc.includes('scheduleState === "error"'));

  // Test fonctionnel buildPublicScheduleFromTemplates
  const built = dynamicScheduleMod.buildPublicScheduleFromTemplates([
    {
      id: "t1",
      day_of_week: 1,
      start_time: "17:00:00",
      end_time: "18:00:00",
      type: "small_group",
      discipline: "Lady Striking",
      level: "100% féminin",
      max_capacity: 25,
      is_active: true,
    },
    {
      id: "t2",
      day_of_week: 0,
      start_time: "10:00:00",
      end_time: "10:50:00",
      type: "private",
      discipline: "Cours Privé",
      level: "Tous niveaux",
      max_capacity: 6,
      is_active: true,
    },
  ]);
  assert.equal(built["Lady Striking"].Mardi.length, 1);
  assert.equal(built["Lady Striking"].Mardi[0].time, "17:00 → 18:00");
  // Les cours privés ne doivent pas apparaître dans la grille publique Cours Adulte
  assert.equal(built["Cours Adulte"].Lundi.length, 0);
});

// ---------------------------------------------------------------------------
// PHASE 1.7 — COLONNES category/target_age_group & SUPPORT 7 JOURS (DIMANCHE)
// ---------------------------------------------------------------------------
test("Phase 1.7. Sélection Supabase category/target_age_group, priorité source de vérité & support 7 jours", () => {
  const dynSrc = readFile("lib/supabase/dynamic-schedule.ts");
  assert.ok(
    dynSrc.includes(
      '"id, day_of_week, start_time, end_time, type, discipline, level, max_capacity, is_active, category, target_age_group"'
    ),
    "fetchActiveScheduleTemplates doit sélectionner category et target_age_group"
  );

  const planningDataSrc = readFile("data/planning.ts");
  assert.ok(
    planningDataSrc.includes('"Samedi", "Dimanche"'),
    "DAYS_ORDER doit couvrir les 7 jours (Lundi à Dimanche)"
  );

  // 1. Source de vérité sur category & target_age_group (indépendant du nom de discipline) + Dimanche
  const built = dynamicScheduleMod.buildPublicScheduleFromTemplates([
    {
      id: "kb-sunday",
      day_of_week: 6,
      start_time: "10:00:00",
      end_time: "11:00:00",
      type: "small_group",
      discipline: "Boxe Junior",
      level: "Tous niveaux",
      max_capacity: 18,
      is_active: true,
      category: "kid_boxing",
      target_age_group: "5_8",
    },
    {
      id: "lady-custom",
      day_of_week: 6,
      start_time: "11:30:00",
      end_time: "12:30:00",
      type: "small_group",
      discipline: "Boxing Femmes",
      level: "Tous niveaux",
      max_capacity: 20,
      is_active: true,
      category: "lady_striking",
      target_age_group: "all",
    },
    // Compatibilité templates historiques sans colonnes category/target_age_group
    {
      id: "legacy-lady",
      day_of_week: 2,
      start_time: "19:00:00",
      end_time: "20:00:00",
      type: "small_group",
      discipline: "Lady Striking",
      level: "100% féminin",
      max_capacity: 25,
      is_active: true,
    },
  ]);

  assert.equal(built["Kid Boxing"].Dimanche.length, 1);
  assert.equal(built["Kid Boxing"].Dimanche[0].name, "Boxe Junior");
  assert.equal(built["Kid Boxing"].Dimanche[0].ageGroup, "5_8");
  assert.equal(built["Lady Striking"].Dimanche.length, 1);
  assert.equal(built["Lady Striking"].Dimanche[0].name, "Boxing Femmes");
  assert.equal(built["Lady Striking"].Mercredi.length, 1);

  // 2. Extraction Kid Boxing sur Dimanche + discipline personnalisée via category='kid_boxing'
  const kbSlots = dynamicScheduleMod.extractKidBoxingDynamicSlots([
    {
      id: "kb-sunday",
      day_of_week: 6,
      start_time: "10:00:00",
      end_time: "11:00:00",
      type: "small_group",
      discipline: "Boxe Junior",
      level: "5–8 ans",
      max_capacity: 18,
      is_active: true,
      category: "kid_boxing",
      target_age_group: "5_8",
    },
  ]);
  assert.equal(kbSlots.length, 1);
  assert.equal(kbSlots[0].dayLabel, "Dimanche");
  assert.equal(kbSlots[0].fullLabel, "Dimanche · 10h00 – 11h00");
  assert.equal(kbSlots[0].legacySlotCode, null);
  assert.equal(kbSlots[0].dynamicSlotCode, "dimanche_10h00");

  // 3. Vérification activation individuelle Kid Boxing & propagation vers interfaces publiques
  const adminActionsSrc = readFile("app/(admin)/admin/planning/actions.ts");
  assert.ok(adminActionsSrc.includes("export async function toggleRecurringTemplateStatusServerAction"));
  assert.ok(adminActionsSrc.includes('revalidatePath("/planning")'));
  assert.ok(adminActionsSrc.includes('revalidatePath("/kid-boxing")'));
  assert.ok(adminActionsSrc.includes('revalidatePath("/disciplines/kid-boxing")'));
  assert.ok(adminActionsSrc.includes('revalidatePath("/admin/kid-boxing")'));

  const adminViewSrc = readFile("components/admin/AdminPlanningView.tsx");
  assert.ok(adminViewSrc.includes("toggleRecurringTemplateStatusServerAction"));
  assert.ok(adminViewSrc.includes("Dimanche: []"));
});

// ---------------------------------------------------------------------------
// PRÉSERVATION HISTORIQUE STRICTE
// ---------------------------------------------------------------------------
test("Préservation intacte des identifiants techniques historiques", () => {
  assert.equal(kbPricingMod.KID_BOXING_SLOTS.mercredi_16h00.code, "mercredi_16h00");
  assert.equal(kbPricingMod.KID_BOXING_SLOTS.samedi_15h00.code, "samedi_15h00");
  assert.equal(kbPricingMod.KID_BOXING_FORMULAS.family_pack.code, "family_pack");
  assert.equal(kbPricingMod.KID_BOXING_PRICES_CENTS.FAMILY_PACK, 99900);
  assert.equal(kbPricingMod.KID_BOXING_PRICES_CENTS.EXTRA_CHILD, 25000);
  assert.equal(kbPricingMod.KID_BOXING_PRICES_CENTS.EXTRA_PARENT, 15000);
});
