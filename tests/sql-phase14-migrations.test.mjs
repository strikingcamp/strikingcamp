import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function readMigration(filename) {
  return fs.readFileSync(path.join(ROOT, "supabase/migrations", filename), "utf8");
}

test("0. Réconciliation 20261106 : snapshot non vide fidèle à la production (capacité 6)", () => {
  const sql = readMigration("20261106_cours_individuels_petit_groupe_rpc.sql");
  assert.ok(sql.length > 500, "Le fichier 20261106 ne doit plus être vide");
  assert.ok(sql.includes("CREATE OR REPLACE FUNCTION public.create_private_booking"));
  assert.ok(sql.includes("COALESCE(v_session.max_capacity, 6)"));
  assert.equal(sql.includes("max_capacity <> 1"), false);
});

test("1. Migration #1 (Sécurité RLS & ACL) : supprime user_metadata et révoque PUBLIC/anon", () => {
  const sql = readMigration("20261231_01_security_rls_and_rpc_acl_hardening.sql");
  assert.ok(sql.includes("BEGIN;"));
  assert.ok(sql.includes("COMMIT;"));

  // Remplacement des 4 politiques vulnérables par public.is_admin()
  for (const policyName of [
    '"Admin update plans"',
    '"Admin insert profiles"',
    '"Admin select all subscriptions"',
    '"Admin manage subscriptions"',
  ]) {
    assert.ok(sql.includes(policyName), `Politique manquante : ${policyName}`);
  }
  assert.ok(sql.includes("USING (public.is_admin())"));
  assert.ok(sql.includes("WITH CHECK (public.is_admin())"));
  // Aucune règle SQL active ne doit encore utiliser auth.jwt() -> 'user_metadata'
  const nonCommentLines = sql
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");
  assert.equal(nonCommentLines.includes("user_metadata"), false);

  // ACLs durcis
  assert.ok(
    sql.includes(
      "REVOKE ALL ON FUNCTION public.admin_reject_membership_request(UUID, TEXT) FROM PUBLIC, anon;"
    )
  );
  assert.ok(
    sql.includes(
      "GRANT EXECUTE ON FUNCTION public.admin_reject_membership_request(UUID, TEXT) TO authenticated, service_role, postgres;"
    )
  );
  assert.ok(
    sql.includes(
      "REVOKE ALL ON FUNCTION public.generate_recurring_schedule(DATE, INT) FROM PUBLIC, anon, authenticated;"
    )
  );
  assert.ok(
    sql.includes(
      "GRANT EXECUTE ON FUNCTION public.generate_recurring_schedule(DATE, INT) TO service_role, postgres;"
    )
  );
});

test("2. Migration #2 (Moteur dynamique B2) : séparation stricte small_group/private, 0 horaire figé, 0 suppression historique", () => {
  const sql = readMigration("20261231_02_dynamic_schedule_engine_b2.sql");
  const codeOnly = sql
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");

  assert.ok(codeOnly.includes("BEGIN;"));
  assert.ok(codeOnly.includes("COMMIT;"));
  // Séparation stricte des types dans les CTE
  assert.ok(codeOnly.includes("AND t.type = 'small_group'"));
  assert.ok(codeOnly.includes("AND t.type = 'private'"));
  // Propagation des colonnes category & target_age_group
  assert.ok(codeOnly.includes("category, target_age_group"));
  // Zéro horaire statique 08:00..16:00 ni capacité 1 codée en dur
  assert.equal(codeOnly.includes("TIME '08:00:00'"), false);
  assert.equal(codeOnly.includes("TIME '14:00:00'"), false);
  assert.equal(codeOnly.includes("max_capacity = 1"), false);
  // Ne réactive pas de force `is_active = TRUE` dans DO UPDATE
  const doUpdateBlocks = codeOnly.match(/DO UPDATE SET[\s\S]*?RETURNING 1/g) || [];
  assert.equal(doUpdateBlocks.length, 2);
  for (const blk of doUpdateBlocks) {
    assert.equal(blk.includes("is_active = TRUE"), false);
    assert.ok(blk.includes("GREATEST("), "DO UPDATE doit protéger max_capacity contre les surbookings");
  }
  // Ne touche PAS aux séances historiques collective
  assert.equal(/DELETE\s+FROM/i.test(codeOnly), false);
  assert.equal(/UPDATE\s+public\.class_sessions[\s\S]*?collective/i.test(codeOnly), false);
  // Horizon calculé par template actif (small_group & private uniquement)
  assert.ok(codeOnly.includes("AND t.type IN ('small_group', 'private')"));
  // Sécurité search_path + ACL
  assert.ok(codeOnly.includes("SET search_path = pg_catalog, public, auth, pg_temp"));
  assert.ok(
    codeOnly.includes(
      "REVOKE ALL ON FUNCTION public.maintain_schedule_horizon(INT) FROM PUBLIC, anon, authenticated;"
    )
  );
});

test("3. Migration #3 (Cours Individuels B4) : quota harmonisé, message dynamique & admin_generate_daily_private_slots dynamique", () => {
  const sql = readMigration("20261231_03_private_booking_and_daily_slots_b4.sql");
  const codeOnly = sql
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");

  assert.ok(codeOnly.includes("BEGIN;"));
  assert.ok(codeOnly.includes("COMMIT;"));
  assert.ok(codeOnly.includes("p.private_sessions_per_period"));
  assert.ok(codeOnly.includes("v_sub.private_sessions_quota"));
  assert.ok(codeOnly.includes("COALESCE(v_session.max_capacity, 6)"));
  // Zéro message (12/12) codé en dur et zéro max_capacity <> 1
  assert.equal(codeOnly.includes("(12/12)"), false);
  assert.equal(codeOnly.includes("max_capacity <> 1"), false);
  assert.ok(codeOnly.includes("(%s/%s)"));
  // admin_generate_daily_private_slots 100 % dynamique depuis recurring_schedule_templates
  assert.ok(codeOnly.includes("FROM public.recurring_schedule_templates"));
  assert.equal(codeOnly.includes("TIME '08:00:00'"), false);
  assert.equal(codeOnly.includes("TIME '16:00:00'"), false);
  assert.ok(codeOnly.includes("IF NOT public.is_admin() THEN"));
});

test("4. Migration #4 (Kid Boxing B3) : template_id, validation complète du template, rétrocompatibilité & zéro document", () => {
  const sql = readMigration("20261231_04_kid_boxing_dynamic_slots_b3.sql");
  const codeOnly = sql
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");

  assert.ok(codeOnly.includes("BEGIN;"));
  assert.ok(codeOnly.includes("COMMIT;"));
  // Colonnes non destructives + index
  assert.ok(codeOnly.includes("ADD COLUMN IF NOT EXISTS template_id UUID NULL"));
  assert.ok(codeOnly.includes("ADD COLUMN IF NOT EXISTS slot_label_snapshot TEXT NULL"));
  assert.ok(codeOnly.includes("idx_kb_reg_template_id"));
  assert.ok(codeOnly.includes("idx_kb_reg_user_id"));
  // Contrainte CHECK assouplie (et non plus restreinte aux 2 codes)
  assert.ok(codeOnly.includes("CHECK (slot_code ~ '^[a-z0-9_:-]{3,64}$')"));
  // Validation réelle du template dans create_kid_boxing_registration
  assert.ok(codeOnly.includes("v_tmpl_found BOOLEAN := FALSE;"));
  assert.ok(codeOnly.includes("IF NOT v_tmpl_found THEN"));
  assert.ok(codeOnly.includes("SLOT_NOT_FOUND"));
  assert.ok(codeOnly.includes("SLOT_INACTIVE"));
  assert.ok(codeOnly.includes("INVALID_SLOT_TYPE"));
  assert.ok(codeOnly.includes("INVALID_SLOT_CATEGORY"));
  assert.ok(codeOnly.includes("SLOT_CAPACITY_REACHED"));
  assert.ok(codeOnly.includes("is_service_active('small_group')"));
  // Rétrocompatibilité codes historiques + âge dynamique + Stripe désactivé
  assert.ok(codeOnly.includes("'mercredi_16h00'"));
  assert.ok(codeOnly.includes("'samedi_15h00'"));
  assert.ok(codeOnly.includes("get_kid_boxing_age_settings()"));
  assert.ok(codeOnly.includes("STRIPE_DISABLED"));
  // Zéro réintroduction documentaire
  assert.equal(/kid_boxing_documents|documents_pending/i.test(codeOnly), false);
  // ACL strictement service_role + postgres
  assert.ok(codeOnly.includes("FROM PUBLIC, anon, authenticated;"));
  assert.ok(codeOnly.includes("TO service_role, postgres;"));
});

test("5. Compléments TypeScript Phase 1.5 : persistance category/target_age_group & transmission p_template_id Kid Boxing", () => {
  const adminPlanningSrc = fs.readFileSync(
    path.join(ROOT, "app/(admin)/admin/planning/actions.ts"),
    "utf8"
  );
  assert.ok(adminPlanningSrc.includes("category: computedCategory"));
  assert.ok(adminPlanningSrc.includes("target_age_group: computedAgeGroup"));
  assert.ok(adminPlanningSrc.includes("category: resolvedCategory"));
  assert.ok(adminPlanningSrc.includes("target_age_group: resolvedAgeGroup"));

  const kbActionSrc = fs.readFileSync(path.join(ROOT, "app/kid-boxing/actions.ts"), "utf8");
  assert.ok(kbActionSrc.includes("p_template_id: matchedActiveSlot.id"));
  assert.ok(kbActionSrc.includes("PGRST202"));

  const kbFlowSrc = fs.readFileSync(
    path.join(ROOT, "components/kid-boxing/KidBoxingRegistrationFlow.tsx"),
    "utf8"
  );
  assert.ok(kbFlowSrc.includes("templateId: selectedSlot.id"));
  assert.ok(kbFlowSrc.includes("selectedSlot.dynamicSlotCode"));

  const dynSchedSrc = fs.readFileSync(
    path.join(ROOT, "lib/supabase/dynamic-schedule.ts"),
    "utf8"
  );
  assert.ok(dynSchedSrc.includes("buildDynamicKidBoxingSlotCode"));
  assert.ok(dynSchedSrc.includes("snapshotLabel?: string | null"));
});
