import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("1. Contrats de sécurité applicative & Cron : app_metadata ADMIN uniquement et CRON_SECRET fail-closed", () => {
  const authAdminSrc = readSrc("lib/supabase/auth-admin.ts");
  assert.ok(authAdminSrc.includes("user.app_metadata?.role"));
  assert.equal(authAdminSrc.includes("user.user_metadata"), false);

  const proxySrc = readSrc("proxy.ts");
  assert.ok(proxySrc.includes("user?.app_metadata?.role"));
  assert.equal(proxySrc.includes("user_metadata"), false);

  const cronMaintainSrc = readSrc("app/api/cron/maintain-schedule/route.ts");
  assert.ok(cronMaintainSrc.includes("process.env.CRON_SECRET"));
  assert.ok(cronMaintainSrc.includes('request.headers.get("authorization")'));
  assert.ok(cronMaintainSrc.includes("Bearer ${cronSecret}"));
  assert.ok(cronMaintainSrc.includes('supabase.rpc("maintain_schedule_horizon"'));
  assert.ok(cronMaintainSrc.includes("status: 401"));
});

test("2. Contrat moteur de planning dynamique & 7 jours : source de vérité recurring_schedule_templates", () => {
  const dynSchedSrc = readSrc("lib/supabase/dynamic-schedule.ts");
  assert.ok(
    dynSchedSrc.includes(
      '"id, day_of_week, start_time, end_time, type, discipline, level, max_capacity, is_active, category, target_age_group"'
    )
  );
  assert.ok(dynSchedSrc.includes("Dimanche: []"));

  const planningDataSrc = readSrc("data/planning.ts");
  assert.ok(planningDataSrc.includes('"Samedi", "Dimanche"'));

  const adminPlanningSrc = readSrc("app/(admin)/admin/planning/actions.ts");
  assert.ok(adminPlanningSrc.includes('"generate_recurring_schedule"'));
  assert.ok(adminPlanningSrc.includes("category: computedCategory"));
  assert.ok(adminPlanningSrc.includes("target_age_group: computedAgeGroup"));
  assert.ok(adminPlanningSrc.includes("category: resolvedCategory"));
  assert.ok(adminPlanningSrc.includes("target_age_group: resolvedAgeGroup"));
});

test("3. Contrat Cours Individuels (B4) : RPC dynamiques sans quotas/horaires figés", () => {
  const privateSessionsSrc = readSrc("lib/supabase/private-sessions.ts");
  assert.ok(privateSessionsSrc.includes('rpc("get_member_private_quota_status")'));
  assert.ok(privateSessionsSrc.includes('rpc("create_private_booking"'));
  assert.ok(privateSessionsSrc.includes('rpc("cancel_private_booking"'));
  assert.ok(privateSessionsSrc.includes('rpc("admin_generate_daily_private_slots"'));

  const adminPlanningSrc = readSrc("app/(admin)/admin/planning/actions.ts");
  assert.ok(adminPlanningSrc.includes('s.type === "private" ? 6 : 12'));
});

test("4. Contrat Kid Boxing dynamique (B3) : template_id, validation active & zéro système documentaire", () => {
  const kbActionSrc = readSrc("app/kid-boxing/actions.ts");
  assert.ok(kbActionSrc.includes("fetchActiveScheduleTemplates"));
  assert.ok(kbActionSrc.includes("extractKidBoxingDynamicSlots"));
  assert.ok(kbActionSrc.includes("getKidBoxingAgeSettingsServer()"));
  assert.ok(kbActionSrc.includes('p_payment_method: "manual_pending"'));
  assert.ok(kbActionSrc.includes("p_template_id: matchedActiveSlot.id"));
  assert.ok(kbActionSrc.includes("PGRST202"));
  assert.equal(/kid_boxing_documents|documents_pending/i.test(kbActionSrc), false);

  const kbFlowSrc = readSrc("components/kid-boxing/KidBoxingRegistrationFlow.tsx");
  assert.ok(kbFlowSrc.includes("templateId: selectedSlot.id"));
  assert.ok(kbFlowSrc.includes("selectedSlot.dynamicSlotCode"));
  assert.equal(/kid_boxing_documents|documents_pending/i.test(kbFlowSrc), false);

  const dynSchedSrc = readSrc("lib/supabase/dynamic-schedule.ts");
  assert.ok(dynSchedSrc.includes("buildDynamicKidBoxingSlotCode"));
  assert.ok(dynSchedSrc.includes("snapshotLabel?: string | null"));
});

test("5. Hygiène du dépôt : les 7 migrations SQL déjà appliquées en production sont retirées de supabase/migrations/", () => {
  const removedMigrations = [
    "20261226_kid_boxing_family_schema.sql",
    "20261226_kid_boxing_family_rpcs.sql",
    "20261227_kid_boxing_approval_schedule_and_age.sql",
    "20261231_01_security_rls_and_rpc_acl_hardening.sql",
    "20261231_02_dynamic_schedule_engine_b2.sql",
    "20261231_03_private_booking_and_daily_slots_b4.sql",
    "20261231_04_kid_boxing_dynamic_slots_b3.sql",
  ];
  for (const filename of removedMigrations) {
    assert.equal(
      fs.existsSync(path.join(ROOT, "supabase/migrations", filename)),
      false,
      `La migration déjà appliquée ${filename} ne doit plus être présente dans supabase/migrations/`
    );
  }
});
