-- =============================================================================
-- STRIKING CAMP — CORRECTIF SQL : public.compute_event_participant_tariff
-- Fichier : supabase/migrations/20261208_fix_compute_event_participant_tariff_v_elig.sql
-- Statut  : MIGRATION CORRECTIVE VERSIONNÉE (À VALIDER / ALIGNER SUR SUPABASE)
-- =============================================================================
-- OBJET :
--   Corrige l'erreur PostgreSQL :
--     record "v_elig" is not assigned yet
--   dans public.compute_event_participant_tariff(UUID, UUID) lorsque
--   p_participant_user_id IS NULL (visiteur non connecté ou accompagnant) ou
--   lorsque resolve_event_member_tariff() ne renvoie aucune ligne.
--
-- CORRECTION :
--   Remplacement de la variable `v_elig RECORD;` par deux scalaires initialisés :
--     - v_is_eligible BOOLEAN := FALSE;
--     - v_applied_plan_code TEXT := NULL;
--
-- GARANTIES :
--   - Signature, règles tarifaires, vérifications auth.users, search_path et
--     privilèges (service_role uniquement) strictement identiques à Phase 1 REVIEWED.
--   - ZÉRO modification des tables, données, tarifs ou réservations classiques.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.compute_event_participant_tariff(
  p_event_id UUID,
  p_participant_user_id UUID DEFAULT NULL
)
RETURNS TABLE (
  participant_type TEXT,
  applied_tariff_tier TEXT,
  applied_plan_code TEXT,
  amount_cents INTEGER,
  payment_status TEXT,
  payment_method TEXT,
  is_member_eligible BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_settings RECORD;
  v_is_eligible BOOLEAN := FALSE;
  v_applied_plan_code TEXT := NULL;
  v_amount INTEGER;
  v_user_exists BOOLEAN := FALSE;
BEGIN
  SELECT s.event_id, s.member_price_cents, s.external_price_cents, s.allow_external_registration
  INTO v_settings
  FROM public.event_registration_settings s
  WHERE s.event_id = p_event_id;

  IF v_settings IS NULL THEN
    RAISE EXCEPTION 'Configuration tarifaire introuvable pour cet événement (%).', p_event_id;
  END IF;

  IF p_participant_user_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM auth.users u
      WHERE u.id = p_participant_user_id
        AND u.deleted_at IS NULL
    ) INTO v_user_exists;

    IF NOT v_user_exists THEN
      RAISE EXCEPTION 'PARTICIPANT_ACCOUNT_NOT_FOUND: compte utilisateur participant introuvable ou supprimé (%).', p_participant_user_id;
    END IF;

    SELECT r.is_eligible, r.applied_plan_code
    INTO v_is_eligible, v_applied_plan_code
    FROM public.resolve_event_member_tariff(p_participant_user_id, p_event_id) r;
  END IF;

  IF COALESCE(v_is_eligible, FALSE) = TRUE AND v_applied_plan_code IS NOT NULL THEN
    IF v_settings.member_price_cents IS NULL THEN
      RAISE EXCEPTION 'Tarif membre non configuré pour cet événement (%).', p_event_id;
    END IF;
    v_amount := v_settings.member_price_cents;
    RETURN QUERY SELECT
      'member'::TEXT,
      'member'::TEXT,
      v_applied_plan_code::TEXT,
      v_amount,
      CASE WHEN v_amount = 0 THEN 'not_applicable'::TEXT ELSE 'pending'::TEXT END,
      CASE WHEN v_amount = 0 THEN NULL::TEXT ELSE 'cash'::TEXT END,
      TRUE;
    RETURN;
  END IF;

  IF NOT v_settings.allow_external_registration THEN
    RAISE EXCEPTION 'EXTERNAL_REGISTRATION_DISABLED: cet événement est réservé aux membres disposant d''un abonnement éligible (%).', p_event_id;
  END IF;

  IF v_settings.external_price_cents IS NULL THEN
    RAISE EXCEPTION 'Tarif externe non configuré pour cet événement (%).', p_event_id;
  END IF;

  v_amount := v_settings.external_price_cents;
  RETURN QUERY SELECT
    CASE WHEN p_participant_user_id IS NOT NULL THEN 'member'::TEXT ELSE 'external'::TEXT END,
    'external'::TEXT,
    NULL::TEXT,
    v_amount,
    CASE WHEN v_amount = 0 THEN 'not_applicable'::TEXT ELSE 'pending'::TEXT END,
    CASE WHEN v_amount = 0 THEN NULL::TEXT ELSE 'cash'::TEXT END,
    FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.compute_event_participant_tariff(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compute_event_participant_tariff(UUID, UUID) TO service_role;

COMMIT;
