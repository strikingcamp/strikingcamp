-- =============================================================================
-- STRIKING CAMP — PHASE 1.4 / MIGRATION #1 (SÉCURITÉ CRITIQUE)
-- Fichier : 20261231_01_security_rls_and_rpc_acl_hardening.sql
-- =============================================================================
-- Objectifs :
--   1. Supprimer la faille d'escalade de privilèges (Supabase Linter 0015 ERROR)
--      dans 4 politiques RLS qui autorisaient `user_metadata->>'role' = 'ADMIN'`
--      (modifiable par tout utilisateur via auth.updateUser) :
--        - public.plans         : "Admin update plans"
--        - public.profiles      : "Admin insert profiles"
--        - public.subscriptions : "Admin select all subscriptions"
--        - public.subscriptions : "Admin manage subscriptions"
--      Remplacement strict par `public.is_admin()` (qui lit exclusivement
--      `app_metadata` / `auth.users.raw_app_meta_data`).
--   2. Durcir les ACL d'exécution sur les fonctions SECURITY DEFINER exposées
--      à PUBLIC/anon :
--        - public.generate_recurring_schedule(DATE, INT) -> service_role, postgres uniquement
--        - public.admin_reject_membership_request(UUID, TEXT) -> authenticated, service_role uniquement
--
-- Précondition vérifiée en audit Phase 1.4 :
--   - 100 % des administrateurs en production possèdent raw_app_meta_data->>'role' = 'ADMIN'
--     (user_metadata_only_admin_count = 0).
--   - Aucune donnée métier, réservation, formule ou abonnement n'est modifié.
-- =============================================================================

BEGIN;

-- 1. public.plans — "Admin update plans"
DROP POLICY IF EXISTS "Admin update plans" ON public.plans;
CREATE POLICY "Admin update plans"
  ON public.plans
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 2. public.profiles — "Admin insert profiles"
DROP POLICY IF EXISTS "Admin insert profiles" ON public.profiles;
CREATE POLICY "Admin insert profiles"
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

-- 3. public.subscriptions — "Admin select all subscriptions"
DROP POLICY IF EXISTS "Admin select all subscriptions" ON public.subscriptions;
CREATE POLICY "Admin select all subscriptions"
  ON public.subscriptions
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- 4. public.subscriptions — "Admin manage subscriptions"
DROP POLICY IF EXISTS "Admin manage subscriptions" ON public.subscriptions;
CREATE POLICY "Admin manage subscriptions"
  ON public.subscriptions
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 5. Révocation des droits PUBLIC/anon sur les fonctions SECURITY DEFINER admin/internes
--    (conserve `authenticated` sur admin_reject_membership_request car appelée depuis
--    lib/supabase/membership-requests.ts avec contrôle interne `IF NOT public.is_admin()`)
REVOKE ALL ON FUNCTION public.admin_reject_membership_request(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reject_membership_request(UUID, TEXT) TO authenticated, service_role, postgres;

--    generate_recurring_schedule est appelée exclusivement côté serveur via service_role
--    (app/(admin)/admin/planning/actions.ts et maintain_schedule_horizon)
REVOKE ALL ON FUNCTION public.generate_recurring_schedule(DATE, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_recurring_schedule(DATE, INT) TO service_role, postgres;

NOTIFY pgrst, 'reload schema';

COMMIT;
