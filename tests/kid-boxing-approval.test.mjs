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

const REG_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_ID = "22222222-2222-4222-8222-222222222222";
const USER_ID = "33333333-3333-4333-8333-333333333333";

/**
 * Crée un environnement de test en mémoire pour exécuter directement
 * `adminUpdateKidBoxingRegistrationStatusAction` et `getAdminKidBoxingOverviewAction`
 * avec un client Supabase simulé fidèle au contrat PostgreSQL `approve_kid_boxing_registration()`.
 */
function createApprovalTestHarness({
  sessionUser = { id: ADMIN_ID, email: "admin@strikingcamp.fr", app_metadata: { role: "ADMIN" } },
  initialRegistration,
  initialInstallments = [],
  initialHistory = [],
  simulateMissingRpc = false,
  adminAccountActiveInAuth = true,
  todayOverride = null,
}) {
  const state = {
    registration: {
      id: REG_ID,
      reference: "KB-2026-0001",
      season: "2026/2027",
      formula_code: "parent_child",
      slot_code: "mercredi_16h00",
      user_id: USER_ID,
      guardian_first_name: "Karim",
      guardian_last_name: "Benali",
      guardian_email: "karim@example.fr",
      guardian_phone: "0612345678",
      parents_count: 1,
      children_count: 1,
      total_amount_cents: 49900,
      paid_amount_cents: 0,
      payment_method: "manual_pending",
      installments_count: 3,
      registration_status: "pending_review",
      payment_status: "pending",
      approved_at: null,
      admin_notes: null,
      created_at: "2026-09-01T10:00:00.000Z",
      ...initialRegistration,
    },
    installments: initialInstallments.map((inst) => ({ ...inst })),
    history: initialHistory.map((h) => ({ ...h })),
    auditLogs: [],
    rpcCalls: [],
    emailsSent: [],
    revalidatedPaths: [],
  };

  function recomputeSummary() {
    const todayIso = todayOverride || pricingMod.getTodayParisIso();
    const isApproved =
      state.registration.registration_status === "approved" ||
      state.registration.registration_status === "confirmed";

    if (isApproved) {
      for (const inst of state.installments) {
        if (inst.status === "pending" && inst.due_date < todayIso) {
          inst.status = "overdue";
          state.history.push({
            id: `hist-overdue-${state.history.length + 1}`,
            registration_id: state.registration.id,
            installment_id: inst.id,
            event_type: "installment_overdue",
            previous_status: "pending",
            new_status: "overdue",
            actor_type: "system",
            actor_id: null,
            note: `Échéance #${inst.installment_number} en retard`,
            metadata: { installment_number: inst.installment_number, due_date: inst.due_date },
          });
        }
      }
    }

    const paidCents = state.installments
      .filter((i) => i.status === "paid")
      .reduce((acc, i) => acc + i.amount_cents, 0);
    const paidCount = state.installments.filter((i) => i.status === "paid").length;
    const failedCount = state.installments.filter((i) => i.status === "failed").length;
    const overdueCount = state.installments.filter((i) => i.status === "overdue").length;
    const totalInst = state.installments.length;

    let nextPayStatus = "pending";
    if (
      (state.registration.registration_status === "cancelled" ||
        state.registration.registration_status === "rejected") &&
      paidCents === 0
    ) {
      nextPayStatus = "cancelled";
    } else if (paidCents >= state.registration.total_amount_cents && totalInst > 0 && paidCount === totalInst) {
      nextPayStatus = "paid";
    } else if (failedCount > 0) {
      nextPayStatus = "failed";
    } else if (isApproved && overdueCount > 0) {
      nextPayStatus = "overdue";
    } else if (paidCount > 0) {
      nextPayStatus = "partially_paid";
    }

    state.registration.paid_amount_cents = paidCents;
    state.registration.payment_status = nextPayStatus;
    return {
      paid_amount_cents: paidCents,
      payment_status: nextPayStatus,
      registration_status: state.registration.registration_status,
    };
  }

  function runSimulatedApproveRpc(args) {
    state.rpcCalls.push({ fn: "approve_kid_boxing_registration", args: { ...args } });

    if (simulateMissingRpc) {
      return {
        data: null,
        error: { code: "PGRST202", message: "Could not find the function public.approve_kid_boxing_registration" },
      };
    }

    if ("p_approved_at" in args) {
      return {
        data: null,
        error: { code: "PGRST202", message: "Unexpected parameter p_approved_at" },
      };
    }

    if (!args.p_registration_id) {
      return { data: { success: false, code: "INVALID_REGISTRATION_ID", message: "ID requis." }, error: null };
    }
    if (!args.p_actor_admin_id || !adminAccountActiveInAuth) {
      return { data: { success: false, code: "FORBIDDEN_ADMIN", message: "Compte admin non autorisé." }, error: null };
    }
    if (args.p_registration_id !== state.registration.id) {
      return { data: { success: false, code: "REGISTRATION_NOT_FOUND", message: "Introuvable." }, error: null };
    }

    const currentStatus = state.registration.registration_status;
    if (currentStatus === "approved") {
      return {
        data: {
          success: true,
          code: "ALREADY_APPROVED",
          already_approved: true,
          message: "Ce dossier est déjà approuvé.",
          data: {
            id: state.registration.id,
            approved_at: state.registration.approved_at,
            registration_status: "approved",
            payment_status: state.registration.payment_status,
            paid_amount_cents: state.registration.paid_amount_cents,
          },
        },
        error: null,
      };
    }
    if (currentStatus === "confirmed") {
      return {
        data: {
          success: false,
          code: "INVALID_STATUS_TRANSITION",
          message: "Transition interdite : un dossier déjà confirmé ne peut pas repasser au statut approuvé.",
        },
        error: null,
      };
    }
    if (currentStatus === "rejected" || currentStatus === "cancelled") {
      return {
        data: {
          success: false,
          code: "REGISTRATION_CLOSED",
          message: "Transition interdite : impossible d'approuver un dossier refusé ou annulé.",
        },
        error: null,
      };
    }
    if (currentStatus !== "pending_review") {
      return {
        data: {
          success: false,
          code: "INVALID_STATUS_TRANSITION",
          message: `Transition interdite (statut actuel : ${currentStatus}).`,
        },
        error: null,
      };
    }

    const nowIso = todayOverride ? `${todayOverride}T12:00:00.000Z` : new Date().toISOString();
    const approvalDate = todayOverride || pricingMod.getTodayParisIso();

    state.registration.registration_status = "approved";
    state.registration.approved_at = nowIso;
    if (args.p_admin_notes !== null && args.p_admin_notes !== undefined) {
      state.registration.admin_notes = String(args.p_admin_notes).trim() || null;
    }

    for (const inst of state.installments) {
      if (inst.status === "pending" || inst.status === "overdue") {
        inst.due_date = pricingMod.addCalendarMonthsIso(approvalDate, inst.installment_number - 1);
        inst.status = "pending";
      }
    }

    const summary = recomputeSummary();
    state.history.push({
      id: `hist-${state.history.length + 1}`,
      registration_id: state.registration.id,
      event_type: "registration_approved",
      previous_status: "pending_review",
      new_status: "approved",
      actor_type: "admin",
      actor_id: args.p_actor_admin_id,
      note: args.p_note,
      metadata: { approval_date: approvalDate, approved_at: nowIso },
    });

    return {
      data: {
        success: true,
        code: "APPROVED",
        already_approved: false,
        data: {
          id: state.registration.id,
          approved_at: nowIso,
          approval_date: approvalDate,
          registration_status: "approved",
          payment_status: summary.payment_status,
          paid_amount_cents: summary.paid_amount_cents,
        },
      },
      error: null,
    };
  }

  function makeQueryBuilder(table) {
    const filters = [];
    let pendingUpdate = null;
    let pendingInsert = null;

    const matchRow = (row) =>
      filters.every(([op, col, val]) => {
        if (op === "eq") return row[col] === val;
        if (op === "neq") return row[col] !== val;
        if (op === "in") return Array.isArray(val) && val.includes(row[col]);
        return true;
      });

    const execute = async () => {
      if (pendingInsert !== null) {
        if (table === "kid_boxing_status_history") {
          state.history.push({ ...pendingInsert });
        } else if (table === "admin_audit_logs") {
          state.auditLogs.push({ ...pendingInsert });
        }
        return { data: pendingInsert, error: null };
      }

      if (pendingUpdate !== null) {
        if (table === "kid_boxing_registrations" && matchRow(state.registration)) {
          Object.assign(state.registration, pendingUpdate);
        } else if (table === "kid_boxing_installments") {
          for (const inst of state.installments) {
            if (matchRow(inst)) {
              if (inst.status === "paid") {
                return { data: null, error: { message: "INSTALLMENT_ALREADY_PAID" } };
              }
              Object.assign(inst, pendingUpdate);
            }
          }
        }
        return { data: null, error: null };
      }

      if (table === "kid_boxing_registrations") {
        const rows = matchRow(state.registration) ? [{ ...state.registration }] : [];
        return { data: rows, error: null };
      }
      if (table === "kid_boxing_participants") {
        return { data: [], error: null };
      }
      if (table === "kid_boxing_installments") {
        return { data: state.installments.filter(matchRow).map((r) => ({ ...r })), error: null };
      }
      if (table === "kid_boxing_status_history") {
        return { data: state.history.filter(matchRow).map((r) => ({ ...r })), error: null };
      }
      return { data: [], error: null };
    };

    const builder = {
      select() {
        return builder;
      },
      update(payload) {
        pendingUpdate = payload;
        return builder;
      },
      insert(payload) {
        pendingInsert = payload;
        return builder;
      },
      order() {
        return builder;
      },
      eq(col, val) {
        filters.push(["eq", col, val]);
        return builder;
      },
      neq(col, val) {
        filters.push(["neq", col, val]);
        return builder;
      },
      in(col, vals) {
        filters.push(["in", col, vals]);
        return builder;
      },
      async maybeSingle() {
        const res = await execute();
        return { data: Array.isArray(res.data) ? (res.data[0] ?? null) : res.data, error: res.error };
      },
      then(resolve, reject) {
        return execute().then(resolve, reject);
      },
    };
    return builder;
  }

  const fakeAdminClient = {
    from: (table) => makeQueryBuilder(table),
    rpc: async (fnName, args) => {
      if (fnName === "approve_kid_boxing_registration") {
        return runSimulatedApproveRpc(args);
      }
      return { data: null, error: { message: `RPC inattendue: ${fnName}` } };
    },
  };

  const fakeSessionClient = {
    auth: {
      getUser: async () => ({ data: { user: sessionUser } }),
    },
  };

  const actionsMod = loadTsModule("app/(admin)/admin/kid-boxing/actions.ts", {
    "next/cache": {
      revalidatePath: (p) => state.revalidatedPaths.push(p),
    },
    "@/lib/supabase/server": {
      createAdminClient: () => fakeAdminClient,
      createClient: async () => fakeSessionClient,
    },
    "@/lib/kid-boxing/pricing": pricingMod,
    "@/lib/kid-boxing/settings": {
      getKidBoxingAgeSettingsServer: async () => ({
        minChildAge: 5,
        maxChildAge: 13,
        ageRestrictionEnabled: true,
        updatedAt: null,
        updatedBy: null,
        source: "fallback",
      }),
    },
    "@/lib/kid-boxing/email": {
      sendKidBoxingPaymentConfirmedEmail: async () => ({ sent: true }),
      sendKidBoxingStatusUpdateEmail: async (payload) => {
        state.emailsSent.push(payload);
        return { sent: true };
      },
    },
    "@/lib/kid-boxing/validation": validationMod,
    "@/lib/kid-boxing/types": typesMod,
  });

  return { state, actionsMod, recomputeSummary };
}

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✔ ${name}`);
  } catch (err) {
    console.error(`  ✘ ${name}`);
    throw err;
  }
}

console.log("\n[Tests KID BOXING] Approbation, transitions, idempotence & protection paiements\n");

// =============================================================================
// 10 SCÉNARIOS OBLIGATOIRES
// =============================================================================

await test("1. Approbation normale d'un dossier pending_review (calage J0/+1m/+2m & statut paiement pending)", async () => {
  const { state, actionsMod } = createApprovalTestHarness({
    todayOverride: "2026-10-15",
    initialRegistration: { registration_status: "pending_review", payment_status: "pending" },
    initialInstallments: [
      { id: "i1", registration_id: REG_ID, installment_number: 1, amount_cents: 16634, due_date: "2026-09-01", status: "pending" },
      { id: "i2", registration_id: REG_ID, installment_number: 2, amount_cents: 16633, due_date: "2026-10-01", status: "pending" },
      { id: "i3", registration_id: REG_ID, installment_number: 3, amount_cents: 16633, due_date: "2026-11-01", status: "pending" },
    ],
  });

  const res = await actionsMod.adminUpdateKidBoxingRegistrationStatusAction({
    registrationId: REG_ID,
    nextStatus: "approved",
    note: "Dossier validé par l'équipe.",
    notifyGuardian: true,
  });

  assert.equal(res.success, true);
  assert.equal(state.registration.registration_status, "approved");
  assert.equal(state.registration.payment_status, "pending", "Approuvé ne signifie pas payé");
  assert.ok(state.registration.approved_at, "approved_at doit être fixé");
  assert.deepEqual(
    state.installments.map((i) => i.due_date),
    ["2026-10-15", "2026-11-15", "2026-12-15"]
  );
  assert.equal("p_approved_at" in state.rpcCalls[0].args, false, "Aucun p_approved_at transmis par l'appelant");
  assert.equal(state.history.filter((h) => h.event_type === "registration_approved").length, 1);
  assert.equal(state.emailsSent.length, 1);
});

await test("2. Deuxième approbation d'un dossier déjà approved -> succès idempotent sans mutation", async () => {
  const { state, actionsMod } = createApprovalTestHarness({
    todayOverride: "2026-10-20",
    initialRegistration: {
      registration_status: "approved",
      payment_status: "pending",
      approved_at: "2026-10-15T12:00:00.000Z",
      admin_notes: "Note initiale",
    },
    initialInstallments: [
      { id: "i1", registration_id: REG_ID, installment_number: 1, amount_cents: 49900, due_date: "2026-10-15", status: "pending" },
    ],
    initialHistory: [
      { id: "h1", registration_id: REG_ID, event_type: "registration_approved", previous_status: "pending_review", new_status: "approved" },
    ],
  });

  const res = await actionsMod.adminUpdateKidBoxingRegistrationStatusAction({
    registrationId: REG_ID,
    nextStatus: "approved",
    note: "Deuxième clic accidentel",
    adminNotes: "Ne doit pas écraser",
    notifyGuardian: true,
  });

  assert.equal(res.success, true);
  assert.equal(res.emailSent, false, "Aucun e-mail en double lors d'une ré-approbation");
  assert.equal(state.registration.approved_at, "2026-10-15T12:00:00.000Z");
  assert.equal(state.registration.admin_notes, "Note initiale");
  assert.equal(state.auditLogs.length, 0, "Aucun doublon dans admin_audit_logs");
});

await test("3. Refus d'approbation d'un dossier confirmed (RPC et fallback)", async () => {
  for (const simulateMissingRpc of [false, true]) {
    const { state, actionsMod } = createApprovalTestHarness({
      simulateMissingRpc,
      initialRegistration: { registration_status: "confirmed", payment_status: "paid", paid_amount_cents: 49900 },
    });

    const res = await actionsMod.adminUpdateKidBoxingRegistrationStatusAction({
      registrationId: REG_ID,
      nextStatus: "approved",
      note: "Tentative retour approved",
    });

    assert.equal(res.success, false);
    assert.match(res.error || "", /confirmé|interdite/i);
    assert.equal(state.registration.registration_status, "confirmed");
    assert.equal(state.history.length, 0);
  }
});

await test("4. Refus d'approbation d'un dossier rejected (RPC et fallback)", async () => {
  for (const simulateMissingRpc of [false, true]) {
    const { state, actionsMod } = createApprovalTestHarness({
      simulateMissingRpc,
      initialRegistration: { registration_status: "rejected", payment_status: "cancelled" },
    });

    const res = await actionsMod.adminUpdateKidBoxingRegistrationStatusAction({
      registrationId: REG_ID,
      nextStatus: "approved",
      note: "Tentative approbation dossier refusé",
    });

    assert.equal(res.success, false);
    assert.match(res.error || "", /refusé|annulé|interdite/i);
    assert.equal(state.registration.registration_status, "rejected");
    assert.equal(state.history.length, 0);
  }
});

await test("5. Refus d'approbation d'un dossier cancelled (RPC et fallback)", async () => {
  for (const simulateMissingRpc of [false, true]) {
    const { state, actionsMod } = createApprovalTestHarness({
      simulateMissingRpc,
      initialRegistration: { registration_status: "cancelled", payment_status: "cancelled" },
    });

    const res = await actionsMod.adminUpdateKidBoxingRegistrationStatusAction({
      registrationId: REG_ID,
      nextStatus: "approved",
      note: "Tentative approbation dossier annulé",
    });

    assert.equal(res.success, false);
    assert.match(res.error || "", /refusé|annulé|interdite/i);
    assert.equal(state.registration.registration_status, "cancelled");
    assert.equal(state.history.length, 0);
  }
});

await test("6. Absence de doublon dans l'historique après deux appels successifs d'approbation", async () => {
  const { state, actionsMod } = createApprovalTestHarness({
    todayOverride: "2026-10-15",
    initialRegistration: { registration_status: "pending_review" },
    initialInstallments: [
      { id: "i1", registration_id: REG_ID, installment_number: 1, amount_cents: 49900, due_date: "2026-09-01", status: "pending" },
    ],
  });

  const first = await actionsMod.adminUpdateKidBoxingRegistrationStatusAction({
    registrationId: REG_ID,
    nextStatus: "approved",
    note: "Première approbation",
  });
  const second = await actionsMod.adminUpdateKidBoxingRegistrationStatusAction({
    registrationId: REG_ID,
    nextStatus: "approved",
    note: "Seconde approbation",
  });

  assert.equal(first.success, true);
  assert.equal(second.success, true);
  assert.equal(
    state.history.filter((h) => h.event_type === "registration_approved").length,
    1,
    "Exactement 1 entrée registration_approved attendue"
  );
});

await test("7. Conservation stricte des échéances déjà payées lors de l'approbation", async () => {
  const { state, actionsMod } = createApprovalTestHarness({
    todayOverride: "2026-10-15",
    initialRegistration: {
      registration_status: "pending_review",
      payment_status: "partially_paid",
      paid_amount_cents: 16634,
    },
    initialInstallments: [
      {
        id: "i1",
        registration_id: REG_ID,
        installment_number: 1,
        amount_cents: 16634,
        due_date: "2026-09-10",
        status: "paid",
        paid_at: "2026-09-10T09:30:00.000Z",
        payment_method: "on_site_cash",
      },
      { id: "i2", registration_id: REG_ID, installment_number: 2, amount_cents: 16633, due_date: "2026-10-10", status: "pending" },
      { id: "i3", registration_id: REG_ID, installment_number: 3, amount_cents: 16633, due_date: "2026-11-10", status: "pending" },
    ],
  });

  const res = await actionsMod.adminUpdateKidBoxingRegistrationStatusAction({
    registrationId: REG_ID,
    nextStatus: "approved",
    note: "Approbation avec 1ère échéance déjà réglée",
  });

  assert.equal(res.success, true);
  // Échéance #1 payée strictement intouchée
  assert.equal(state.installments[0].status, "paid");
  assert.equal(state.installments[0].due_date, "2026-09-10");
  assert.equal(state.installments[0].amount_cents, 16634);
  assert.equal(state.installments[0].paid_at, "2026-09-10T09:30:00.000Z");
  assert.equal(state.installments[0].payment_method, "on_site_cash");
  // Échéances non payées recalées sur +1m / +2m à partir d'approbation
  assert.equal(state.installments[1].due_date, "2026-11-15");
  assert.equal(state.installments[2].due_date, "2026-12-15");
  assert.equal(state.registration.paid_amount_cents, 16634);
  assert.equal(state.registration.payment_status, "partially_paid");
});

await test("8. Absence de modification de l'échéancier lors d'un second appel d'approbation (y compris à une date ultérieure)", async () => {
  const { state, actionsMod } = createApprovalTestHarness({
    todayOverride: "2026-12-01",
    initialRegistration: {
      registration_status: "approved",
      approved_at: "2026-10-15T12:00:00.000Z",
      payment_status: "overdue",
    },
    initialInstallments: [
      { id: "i1", registration_id: REG_ID, installment_number: 1, amount_cents: 16634, due_date: "2026-10-15", status: "overdue" },
      { id: "i2", registration_id: REG_ID, installment_number: 2, amount_cents: 16633, due_date: "2026-11-15", status: "overdue" },
      { id: "i3", registration_id: REG_ID, installment_number: 3, amount_cents: 16633, due_date: "2026-12-15", status: "pending" },
    ],
  });

  const beforeSnapshot = JSON.stringify(state.installments);
  const res = await actionsMod.adminUpdateKidBoxingRegistrationStatusAction({
    registrationId: REG_ID,
    nextStatus: "approved",
    note: "Ré-approbation tardive",
  });

  assert.equal(res.success, true);
  assert.equal(JSON.stringify(state.installments), beforeSnapshot, "L'échéancier ne doit subir aucune modification");
});

await test("9. Absence de retard avant approbation, puis calcul normal du retard après approbation", async () => {
  const { state, actionsMod, recomputeSummary } = createApprovalTestHarness({
    todayOverride: "2026-10-20",
    initialRegistration: { registration_status: "pending_review", payment_status: "pending" },
    initialInstallments: [
      { id: "i1", registration_id: REG_ID, installment_number: 1, amount_cents: 24950, due_date: "2026-09-01", status: "pending" },
      { id: "i2", registration_id: REG_ID, installment_number: 2, amount_cents: 24950, due_date: "2026-10-01", status: "pending" },
    ],
  });

  // Avant approbation : même avec des dates provisoires dépassées, AUCUN retard
  const preOverview = await actionsMod.getAdminKidBoxingOverviewAction();
  assert.equal(preOverview.success, true);
  assert.equal(preOverview.registrations[0].payment_status, "pending");
  assert.equal(preOverview.registrations[0].installments[0].status, "pending");
  const preSummary = recomputeSummary();
  assert.equal(preSummary.payment_status, "pending");
  assert.equal(state.installments[0].status, "pending");

  // Approbation le 20/10 -> échéances calées au 20/10 et 20/11 (toujours pending à J0)
  const approveRes = await actionsMod.adminUpdateKidBoxingRegistrationStatusAction({
    registrationId: REG_ID,
    nextStatus: "approved",
    note: "Validation dossier",
  });
  assert.equal(approveRes.success, true);
  assert.equal(state.registration.payment_status, "pending");
  assert.equal(state.installments[0].due_date, "2026-10-20");

  // Si l'échéance #1 est dépassée après approbation -> passage en overdue normal
  state.installments[0].due_date = "2026-10-10";
  const postSummary = recomputeSummary();
  assert.equal(postSummary.payment_status, "overdue");
  assert.equal(state.installments[0].status, "overdue");
});

await test("10. Refus d'un appel sans autorisation administrateur (non connecté, rôle membre, ou admin révoqué en base)", async () => {
  // 10a. Utilisateur non connecté
  const anonHarness = createApprovalTestHarness({ sessionUser: null });
  const anonRes = await anonHarness.actionsMod.adminUpdateKidBoxingRegistrationStatusAction({
    registrationId: REG_ID,
    nextStatus: "approved",
    note: "Tentative anonyme",
  });
  assert.equal(anonRes.success, false);
  assert.match(anonRes.error || "", /UNAUTHORIZED|Authentification/i);
  assert.equal(anonHarness.state.rpcCalls.length, 0);

  // 10b. Membre authentifié non ADMIN
  const memberHarness = createApprovalTestHarness({
    sessionUser: { id: USER_ID, email: "membre@example.fr", app_metadata: { role: "MEMBER" } },
  });
  const memberRes = await memberHarness.actionsMod.adminUpdateKidBoxingRegistrationStatusAction({
    registrationId: REG_ID,
    nextStatus: "approved",
    note: "Tentative membre",
  });
  assert.equal(memberRes.success, false);
  assert.match(memberRes.error || "", /FORBIDDEN|Droits administrateur/i);
  assert.equal(memberHarness.state.rpcCalls.length, 0);

  // 10c. Session ADMIN côté app mais compte banni / supprimé côté auth.users PostgreSQL
  const revokedHarness = createApprovalTestHarness({ adminAccountActiveInAuth: false });
  const revokedRes = await revokedHarness.actionsMod.adminUpdateKidBoxingRegistrationStatusAction({
    registrationId: REG_ID,
    nextStatus: "approved",
    note: "Tentative compte révoqué",
  });
  assert.equal(revokedRes.success, false);
  assert.equal(revokedHarness.state.registration.registration_status, "pending_review");
});

// =============================================================================
// VÉRIFICATION STRUCTURELLE DU SQL DANS 20261227
// =============================================================================

await test("Contrat SQL 20261227 : signature 4 paramètres sans p_approved_at, FOR UPDATE, transitions, idempotence & permissions", async () => {
  const sql = fs.readFileSync(
    path.join(ROOT, "supabase/migrations/20261227_kid_boxing_approval_schedule_and_age.sql"),
    "utf8"
  );

  // Suppression de l'ancienne signature à 5 arguments (p_approved_at)
  assert.match(
    sql,
    /DROP FUNCTION IF EXISTS public\.approve_kid_boxing_registration\(UUID, UUID, TEXT, TEXT, TIMESTAMPTZ\);/
  );

  // Extraction du corps exact de approve_kid_boxing_registration
  const fnMatch = sql.match(
    /CREATE OR REPLACE FUNCTION public\.approve_kid_boxing_registration\(([\s\S]*?)\)\s*RETURNS JSONB[\s\S]*?AS \$\$([\s\S]*?)\$\$;/
  );
  assert.ok(fnMatch, "La fonction approve_kid_boxing_registration doit être définie");
  const signatureBlock = fnMatch[1];
  const body = fnMatch[2];

  assert.doesNotMatch(signatureBlock, /\bp_approved_at\b/, "La signature ne doit plus contenir p_approved_at");
  assert.doesNotMatch(body, /\bp_approved_at\b/, "Le corps SQL ne doit plus utiliser p_approved_at");

  assert.match(signatureBlock, /p_registration_id UUID/);
  assert.match(signatureBlock, /p_actor_admin_id UUID/);
  assert.match(signatureBlock, /p_note TEXT DEFAULT NULL/);
  assert.match(signatureBlock, /p_admin_notes TEXT DEFAULT NULL/);

  // Sécurité PostgreSQL
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.approve_kid_boxing_registration[\s\S]*?SECURITY DEFINER\s+SET search_path = pg_catalog, public, auth, pg_temp/
  );
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.approve_kid_boxing_registration\(UUID, UUID, TEXT, TEXT\) FROM PUBLIC, anon, authenticated;/
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.approve_kid_boxing_registration\(UUID, UUID, TEXT, TEXT\) TO service_role;/
  );

  // Vérification admin dans auth.users + verrouillage FOR UPDATE
  assert.match(body, /FROM auth\.users u/);
  assert.match(body, /raw_app_meta_data->>'role'/);
  assert.match(body, /u\.deleted_at IS NULL/);
  assert.match(body, /u\.banned_until IS NULL OR u\.banned_until <= NOW\(\)/);
  assert.match(body, /FROM public\.kid_boxing_registrations\s+WHERE id = p_registration_id\s+FOR UPDATE/);

  // Machine à états stricte + idempotence avant toute écriture
  const alreadyIdx = body.indexOf("IF v_reg.registration_status = 'approved' THEN");
  const updateRegIdx = body.indexOf("UPDATE public.kid_boxing_registrations");
  const insertHistIdx = body.indexOf("INSERT INTO public.kid_boxing_status_history");
  assert.ok(alreadyIdx > 0 && alreadyIdx < updateRegIdx, "Le retour idempotent approved doit précéder tout UPDATE");
  assert.ok(updateRegIdx < insertHistIdx, "L'historique doit suivre la mise à jour");
  assert.match(body, /'ALREADY_APPROVED'/);
  assert.match(body, /IF v_reg\.registration_status = 'confirmed' THEN/);
  assert.match(body, /IF v_reg\.registration_status IN \('rejected', 'cancelled'\) THEN/);
  assert.match(body, /IF v_reg\.registration_status <> 'pending_review' THEN/);

  // Date générée strictement par NOW() (aucun COALESCE avec une ancienne valeur incohérente) + protection échéances payées
  const bodyNoComments = body.replace(/--.*$/gm, "");
  assert.match(bodyNoComments, /v_approved_at := NOW\(\);/);
  assert.doesNotMatch(
    bodyNoComments,
    /COALESCE\(v_reg\.approved_at,\s*NOW\(\)\)/,
    "Ne doit pas conserver une ancienne valeur incohérente de approved_at sur un dossier pending_review"
  );
  assert.match(bodyNoComments, /v_approval_date := \(v_approved_at AT TIME ZONE 'Europe\/Paris'\)::DATE;/);
  assert.match(bodyNoComments, /WHERE registration_id = p_registration_id\s+AND status IN \('pending', 'overdue'\);/);
  assert.doesNotMatch(bodyNoComments, /SET[^;]*amount_cents/, "Ne doit jamais modifier amount_cents");
  assert.doesNotMatch(bodyNoComments, /INSERT\s+INTO\s+public\.kid_boxing_installments/i, "Ne doit jamais dupliquer d'échéances");
  assert.match(bodyNoComments, /public\.recompute_kid_boxing_payment_summary\(p_registration_id\)/);

  // Vérification UI : bouton Accepter l'inscription visible uniquement pour pending_review
  const detailModal = fs.readFileSync(
    path.join(ROOT, "components/admin/kid-boxing/KidBoxingDetailModal.tsx"),
    "utf8"
  );
  assert.match(
    detailModal,
    /const canApproveRegistration = registration\.registration_status === "pending_review";/
  );
  assert.doesNotMatch(
    detailModal,
    /registration\.registration_status !== "approved"\s*&&[\s\S]*?Accepter/
  );
  assert.match(detailModal, /\{canApproveRegistration && \([\s\S]*?Accepter l&apos;inscription/);
  assert.match(
    detailModal,
    /\{\(canApproveRegistration \|\|\s*registration\.registration_status === "approved"\) && \(\s*<option value="approved">/
  );
});

await test("11. Un dossier pending_review avec une ancienne valeur incohérente de approved_at reçoit NOW() et recale ses échéances non payées", async () => {
  const { state, actionsMod } = createApprovalTestHarness({
    todayOverride: "2026-11-05",
    initialRegistration: {
      registration_status: "pending_review",
      approved_at: "2020-01-01T00:00:00.000Z", // ancienne valeur incohérente
    },
    initialInstallments: [
      { id: "i1", registration_id: REG_ID, installment_number: 1, amount_cents: 16634, due_date: "2026-09-01", status: "pending" },
      { id: "i2", registration_id: REG_ID, installment_number: 2, amount_cents: 16633, due_date: "2026-10-01", status: "pending" },
      { id: "i3", registration_id: REG_ID, installment_number: 3, amount_cents: 16633, due_date: "2026-11-01", status: "pending" },
    ],
  });

  const res = await actionsMod.adminUpdateKidBoxingRegistrationStatusAction({
    registrationId: REG_ID,
    nextStatus: "approved",
    note: "Validation réelle du dossier",
  });

  assert.equal(res.success, true);
  assert.equal(state.registration.approved_at, "2026-11-05T12:00:00.000Z");
  assert.deepEqual(
    state.installments.map((i) => i.due_date),
    ["2026-11-05", "2026-12-05", "2027-01-05"]
  );
});

await test("12. Anti-régression PL/pgSQL : séparation INSERT/UPDATE dans validate_kid_boxing_participant (aucun OLD en INSERT)", async () => {
  const sql = fs.readFileSync(
    path.join(ROOT, "supabase/migrations/20261227_kid_boxing_approval_schedule_and_age.sql"),
    "utf8"
  );

  const triggerMatch = sql.match(
    /CREATE OR REPLACE FUNCTION public\.validate_kid_boxing_participant\(\)[\s\S]*?AS \$\$([\s\S]*?)\$\$;/
  );
  assert.ok(triggerMatch, "validate_kid_boxing_participant() doit être définie");
  const triggerBody = triggerMatch[1].replace(/--.*$/gm, "");

  // Extraire le bloc INSERT vs UPDATE
  const insertIdx = triggerBody.indexOf("IF TG_OP = 'INSERT' THEN");
  const updateIdx = triggerBody.indexOf("ELSIF TG_OP = 'UPDATE' THEN");
  assert.ok(insertIdx > 0 && updateIdx > insertIdx, "INSERT et UPDATE doivent être strictement séparés");

  const insertBlock = triggerBody.slice(insertIdx, updateIdx);
  const updateBlock = triggerBody.slice(updateIdx);

  assert.doesNotMatch(insertBlock, /\bOLD\./, "Le bloc INSERT ne doit JAMAIS référencer OLD");
  assert.match(insertBlock, /IF NEW\.role = 'child' THEN[\s\S]*?get_kid_boxing_age_settings\(\)/);
  assert.match(insertBlock, /ELSIF NEW\.role = 'parent' THEN[\s\S]*?v_age_years < 18 OR v_age_years > 100/);
  assert.match(updateBlock, /\bOLD\.birth_date\b/);
  assert.match(updateBlock, /\bOLD\.role\b/);
  assert.doesNotMatch(
    updateBlock,
    /get_kid_boxing_age_settings/,
    "Le bloc UPDATE ne doit pas réappliquer les bornes d'âge enfant (non-rétroactivité)"
  );

  // Validation applicative cohérente : INSERT parent majeur accepté, parent mineur refusé
  const yearNow = new Date().getUTCFullYear();
  const okParent = validationMod.validateKidBoxingRegistrationInput({
    formulaCode: "parent_child",
    slotCode: "mercredi_16h00",
    installmentsCount: 1,
    guardian: {
      firstName: "Karim",
      lastName: "Benali",
      email: "karim@example.fr",
      phone: "0612345678",
      consentRgpd: true,
      consentRules: true,
    },
    participants: [
      { role: "parent", firstName: "Karim", lastName: "Benali", birthDate: `${yearNow - 35}-03-10` },
      { role: "child", firstName: "Lina", lastName: "Benali", birthDate: `${yearNow - 9}-05-12` },
    ],
  });
  assert.equal(okParent.ok, true, "Un parent majeur (35 ans) doit être accepté");

  const minorParent = validationMod.validateKidBoxingRegistrationInput({
    formulaCode: "parent_child",
    slotCode: "mercredi_16h00",
    installmentsCount: 1,
    guardian: {
      firstName: "Karim",
      lastName: "Benali",
      email: "karim@example.fr",
      phone: "0612345678",
      consentRgpd: true,
      consentRules: true,
    },
    participants: [
      { role: "parent", firstName: "Sam", lastName: "Benali", birthDate: `${yearNow - 17}-03-10` },
      { role: "child", firstName: "Lina", lastName: "Benali", birthDate: `${yearNow - 9}-05-12` },
    ],
  });
  assert.equal(minorParent.ok, false, "Un parent mineur (17 ans) doit être refusé");
  assert.equal(minorParent.code, "INVALID_PARENT_AGE");
});

await test("13. Anti-régression PL/pgSQL : IF NOT FOUND sur v_row et v_reg + fallback 5/13/TRUE & dossier inexistant", async () => {
  const sql = fs.readFileSync(
    path.join(ROOT, "supabase/migrations/20261227_kid_boxing_approval_schedule_and_age.sql"),
    "utf8"
  );

  // 13a. get_kid_boxing_age_settings : IF NOT FOUND immédiat avant toute lecture de v_row.*
  const settingsFnMatch = sql.match(
    /CREATE OR REPLACE FUNCTION public\.get_kid_boxing_age_settings\(\)[\s\S]*?AS \$\$([\s\S]*?)\$\$;/
  );
  assert.ok(settingsFnMatch, "get_kid_boxing_age_settings() doit être définie");
  const settingsBody = settingsFnMatch[1].replace(/--.*$/gm, "");
  assert.doesNotMatch(settingsBody, /v_row IS NULL/, "Ne doit pas combiner v_row IS NULL avec v_row.*");
  const notFoundIdx = settingsBody.indexOf("IF NOT FOUND THEN");
  const firstFieldIdx = settingsBody.indexOf("v_row.min_child_age");
  assert.ok(
    notFoundIdx > 0 && firstFieldIdx > notFoundIdx,
    "IF NOT FOUND doit précéder toute lecture de champ v_row.*"
  );
  assert.match(
    settingsBody,
    /IF NOT FOUND THEN\s+RETURN QUERY SELECT 5::INTEGER, 13::INTEGER, TRUE::BOOLEAN;\s+RETURN;\s+END IF;/
  );

  // Vérification fallback TypeScript (ligne absente + paramètres incohérents -> 5/13/TRUE)
  const settingsMod = loadTsModule("lib/kid-boxing/settings.ts", {
    "./types": typesMod,
    "@/lib/supabase/server": {
      createAdminClient: () => {
        throw new Error("Non appelé");
      },
    },
  });
  const missingRow = settingsMod.sanitizeKidBoxingAgeSettings(null);
  assert.deepEqual(
    { min: missingRow.minChildAge, max: missingRow.maxChildAge, enabled: missingRow.ageRestrictionEnabled },
    { min: 5, max: 13, enabled: true }
  );
  const badRow = settingsMod.sanitizeKidBoxingAgeSettings({
    min_child_age: 16,
    max_child_age: 4,
    age_restriction_enabled: true,
  });
  assert.deepEqual(
    { min: badRow.minChildAge, max: badRow.maxChildAge, enabled: badRow.ageRestrictionEnabled },
    { min: 5, max: 13, enabled: true }
  );

  // 13b. recompute_kid_boxing_payment_summary & approve_kid_boxing_registration : IF NOT FOUND
  const recomputeMatch = sql.match(
    /CREATE OR REPLACE FUNCTION public\.recompute_kid_boxing_payment_summary\([\s\S]*?AS \$\$([\s\S]*?)\$\$;/
  );
  assert.ok(recomputeMatch);
  const recomputeBody = recomputeMatch[1].replace(/--.*$/gm, "");
  assert.doesNotMatch(recomputeBody, /IF v_reg IS NULL THEN/);
  assert.match(recomputeBody, /FOR UPDATE;\s+IF NOT FOUND THEN\s+RAISE EXCEPTION 'Inscription Kid Boxing introuvable/);

  const approveMatch = sql.match(
    /CREATE OR REPLACE FUNCTION public\.approve_kid_boxing_registration\([\s\S]*?AS \$\$([\s\S]*?)\$\$;/
  );
  assert.ok(approveMatch);
  const approveBody = approveMatch[1].replace(/--.*$/gm, "");
  assert.doesNotMatch(approveBody, /IF v_reg IS NULL THEN/);
  assert.match(approveBody, /FOR UPDATE;\s+IF NOT FOUND THEN\s+RETURN jsonb_build_object\(\s*'success', false,\s*'code', 'REGISTRATION_NOT_FOUND'/);

  // 13c. Appel Server Action avec un dossier inexistant -> erreur contrôlée
  const { actionsMod } = createApprovalTestHarness({});
  const missingRes = await actionsMod.adminUpdateKidBoxingRegistrationStatusAction({
    registrationId: "99999999-9999-4999-8999-999999999999",
    nextStatus: "approved",
    note: "Test dossier inexistant",
  });
  assert.equal(missingRes.success, false);
  assert.match(missingRes.error || "", /introuvable/i);
});

console.log(`\n✅ ${passed} tests d'approbation Kid Boxing réussis.\n`);
