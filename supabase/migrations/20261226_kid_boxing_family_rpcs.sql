-- =============================================================================
-- STRIKING CAMP — KID BOXING (PARENT & KID BOXING) — SAISON 2026/2027
-- Migration 2/2 : Fonctions RPC transactionnelles & sécurisées (service_role)
-- Fichier : supabase/migrations/20261226_kid_boxing_family_rpcs.sql
-- =============================================================================
-- PRÉREQUIS : 20261226_kid_boxing_family_schema.sql appliquée.
-- SÉCURITÉ :
--   - Calcul des tarifs et arrondis 1x/2x/3x exclusivement côté PostgreSQL.
--   - SECURITY DEFINER utilisé uniquement sur les fonctions accédant aux tables
--     avec SET search_path sécurisé.
--   - REVOKE ALL FROM PUBLIC, anon, authenticated ; GRANT EXECUTE TO service_role.
--   - Stripe désactivé à la création d'inscription (`stripe_card` refusé).
--   - Paiements manuels admin vérifiés directement contre `auth.users` (rôle ADMIN
--     actif dans raw_app_meta_data, non supprimé, non banni).
--   - Verrouillage uniforme (registration puis installment FOR UPDATE) anti-deadlock
--     et protection stricte contre tout double encaissement concurrent.
-- =============================================================================

BEGIN;

-- =============================================================================
-- 1. CALCUL SERVEUR STRICT DES TARIFS ET ÉCHÉANCES (CENTIMES ENTIERS)
--    Fonction pure IMMUTABLE (ne nécessite pas SECURITY DEFINER).
-- =============================================================================
CREATE OR REPLACE FUNCTION public.compute_kid_boxing_pricing(
  p_formula_code TEXT,
  p_parents_count INTEGER,
  p_children_count INTEGER,
  p_installments_count INTEGER
)
RETURNS TABLE (
  base_amount_cents INTEGER,
  extra_parents_count INTEGER,
  extra_parents_amount_cents INTEGER,
  extra_children_count INTEGER,
  extra_children_amount_cents INTEGER,
  total_amount_cents INTEGER,
  installment_amounts_cents INTEGER[]
)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_base INTEGER := 0;
  v_extra_parents INTEGER := 0;
  v_extra_parents_cents INTEGER := 0;
  v_extra_children INTEGER := 0;
  v_extra_children_cents INTEGER := 0;
  v_total INTEGER := 0;
  v_quotient INTEGER := 0;
  v_remainder INTEGER := 0;
  v_amounts INTEGER[] := ARRAY[]::INTEGER[];
  v_i INTEGER;
BEGIN
  -- Contrôles explicites IS NULL sur tous les paramètres obligatoires
  IF p_formula_code IS NULL OR TRIM(p_formula_code) = '' THEN
    RAISE EXCEPTION 'INVALID_FORMULA: Le code formule est obligatoire.';
  END IF;

  IF p_parents_count IS NULL OR p_children_count IS NULL THEN
    RAISE EXCEPTION 'INVALID_COMPOSITION: Le nombre de parents et d''enfants est obligatoire.';
  END IF;

  IF p_installments_count IS NULL OR p_installments_count NOT IN (1, 2, 3) THEN
    RAISE EXCEPTION 'INVALID_INSTALLMENTS_COUNT: Le paiement doit être en 1, 2 ou 3 fois.';
  END IF;

  IF p_parents_count < 0 OR p_parents_count > 4 OR p_children_count < 1 OR p_children_count > 8 THEN
    RAISE EXCEPTION 'COMPOSITION_OUT_OF_RANGE: Composition familiale hors limites autorisées (0 à 4 parents, 1 à 8 enfants).';
  END IF;

  IF p_formula_code = 'parent_child' THEN
    IF p_parents_count < 1 OR p_children_count < 1 THEN
      RAISE EXCEPTION 'INVALID_COMPOSITION: La formule Parent + 1 enfant exige au moins 1 parent et 1 enfant.';
    END IF;
    v_base := 49900;
    v_extra_parents := GREATEST(p_parents_count - 1, 0);
    v_extra_children := GREATEST(p_children_count - 1, 0);
    v_extra_parents_cents := v_extra_parents * 15000;
    v_extra_children_cents := v_extra_children * 25000;

  ELSIF p_formula_code = 'child_only' THEN
    IF p_parents_count <> 0 OR p_children_count < 1 THEN
      RAISE EXCEPTION 'INVALID_COMPOSITION: La formule Enfant seul comporte 0 parent participant et au moins 1 enfant.';
    END IF;
    v_base := 35000;
    v_extra_parents := 0;
    v_extra_parents_cents := 0;
    v_extra_children := GREATEST(p_children_count - 1, 0);
    v_extra_children_cents := v_extra_children * 25000;

  ELSIF p_formula_code = 'family_pack' THEN
    IF p_parents_count <> 2 OR p_children_count <> 3 THEN
      RAISE EXCEPTION 'INVALID_FAMILY_PACK_COMPOSITION: Le Pack Famille (999 €) correspond exactement à 2 parents et 3 enfants.';
    END IF;
    v_base := 99900;
    v_extra_parents := 0;
    v_extra_parents_cents := 0;
    v_extra_children := 0;
    v_extra_children_cents := 0;

  ELSE
    RAISE EXCEPTION 'INVALID_FORMULA: Formule Kid Boxing inconnue (%).', p_formula_code;
  END IF;

  v_total := v_base + v_extra_parents_cents + v_extra_children_cents;
  v_quotient := v_total / p_installments_count;
  v_remainder := v_total % p_installments_count;

  FOR v_i IN 1..p_installments_count LOOP
    v_amounts := array_append(
      v_amounts,
      v_quotient + CASE WHEN v_i <= v_remainder THEN 1 ELSE 0 END
    );
  END LOOP;

  RETURN QUERY SELECT
    v_base,
    v_extra_parents,
    v_extra_parents_cents,
    v_extra_children,
    v_extra_children_cents,
    v_total,
    v_amounts;
END;
$$;

REVOKE ALL ON FUNCTION public.compute_kid_boxing_pricing(TEXT, INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compute_kid_boxing_pricing(TEXT, INTEGER, INTEGER, INTEGER) TO service_role;

-- =============================================================================
-- 2. GÉNÉRATEUR DE RÉFÉRENCE DOSSIER (KB26-XXXXXX)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.generate_kid_boxing_reference()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_candidate TEXT;
  v_attempt INTEGER := 0;
BEGIN
  LOOP
    v_attempt := v_attempt + 1;
    v_candidate := 'KB26-' || UPPER(SUBSTRING(REPLACE(pg_catalog.gen_random_uuid()::TEXT, '-', ''), 1, 6));
    IF NOT EXISTS (
      SELECT 1 FROM public.kid_boxing_registrations WHERE reference = v_candidate
    ) THEN
      RETURN v_candidate;
    END IF;
    IF v_attempt > 20 THEN
      RAISE EXCEPTION 'Impossible de générer une référence Kid Boxing unique.';
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.generate_kid_boxing_reference() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_kid_boxing_reference() TO service_role;

-- =============================================================================
-- 3. CRÉATION ATOMIQUE D'UNE INSCRIPTION FAMILIALE KID BOXING (SANS STRIPE)
--    - Statut dossier initial  : `pending_review` (en attente de validation admin)
--    - Statut paiement initial : `pending` (1, 2 ou 3 échéances créées en attente)
--    - Refuse `stripe_card` tant que Stripe est désactivé pour KID BOXING.
--    - Valide rigoureusement tous les paramètres, participants et âges.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.create_kid_boxing_registration(
  p_formula_code TEXT,
  p_slot_code TEXT,
  p_installments_count INTEGER,
  p_payment_method TEXT,
  p_guardian JSONB,
  p_participants JSONB,
  p_access_token_hash TEXT,
  p_user_id UUID DEFAULT NULL,
  p_season TEXT DEFAULT '2026/2027'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_reg_id UUID;
  v_ref TEXT;
  v_season TEXT;
  v_guardian_first TEXT;
  v_guardian_last TEXT;
  v_guardian_email TEXT;
  v_guardian_phone TEXT;
  v_guardian_address TEXT;
  v_emergency_name TEXT;
  v_emergency_phone TEXT;
  v_consent_rgpd BOOLEAN;
  v_consent_rules BOOLEAN;
  v_parents_count INTEGER := 0;
  v_children_count INTEGER := 0;
  v_pricing RECORD;
  v_part JSONB;
  v_part_role TEXT;
  v_part_first TEXT;
  v_part_last TEXT;
  v_part_birth_raw TEXT;
  v_part_birth DATE;
  v_part_age_years INTEGER;
  v_part_medical TEXT;
  v_today DATE := (NOW() AT TIME ZONE 'Europe/Paris')::DATE;
  v_due DATE;
  v_idx INTEGER;
  v_installments_json JSONB := '[]'::jsonb;
  v_inst_id UUID;
  v_inst_payment_method TEXT;
BEGIN
  -- 1. Contrôles explicites IS NULL sur tous les paramètres obligatoires
  IF p_formula_code IS NULL OR TRIM(p_formula_code) = '' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_FORMULA', 'message', 'La formule Kid Boxing est obligatoire.');
  END IF;

  IF p_slot_code IS NULL OR p_slot_code NOT IN ('mercredi_16h00', 'samedi_15h00') THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_SLOT', 'message', 'Créneau Kid Boxing invalide.');
  END IF;

  IF p_installments_count IS NULL OR p_installments_count NOT IN (1, 2, 3) THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_INSTALLMENTS_COUNT', 'message', 'Le paiement doit être choisi en 1, 2 ou 3 fois.');
  END IF;

  -- 2. Désactivation stricte de Stripe à la création d'une inscription KID BOXING
  IF p_payment_method IS NULL OR TRIM(p_payment_method) = '' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_PAYMENT_METHOD', 'message', 'Mode de paiement obligatoire.');
  END IF;

  IF p_payment_method = 'stripe_card' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'STRIPE_DISABLED',
      'message', 'Le paiement en ligne Stripe est actuellement désactivé pour KID BOXING. Les dossiers sont validés par l''administration puis réglés au club (espèces, virement ou chèque).'
    );
  END IF;

  IF p_payment_method NOT IN ('manual_pending', 'on_site_cash', 'bank_transfer', 'check') THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_PAYMENT_METHOD', 'message', 'Mode de paiement invalide.');
  END IF;

  IF p_access_token_hash IS NULL OR LENGTH(TRIM(p_access_token_hash)) < 32 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_TOKEN', 'message', 'Jeton de sécurité manquant.');
  END IF;

  IF p_guardian IS NULL OR jsonb_typeof(p_guardian) <> 'object' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_GUARDIAN', 'message', 'Les coordonnées du responsable légal sont obligatoires.');
  END IF;

  IF p_participants IS NULL OR jsonb_typeof(p_participants) <> 'array' OR jsonb_array_length(p_participants) = 0 THEN
    RETURN jsonb_build_object('success', false, 'code', 'NO_PARTICIPANTS', 'message', 'Au moins un participant est requis.');
  END IF;

  v_season := COALESCE(NULLIF(TRIM(COALESCE(p_season, '')), ''), '2026/2027');

  -- 3. Validation du responsable légal
  v_guardian_first := TRIM(COALESCE(p_guardian->>'first_name', ''));
  v_guardian_last := TRIM(COALESCE(p_guardian->>'last_name', ''));
  v_guardian_email := LOWER(TRIM(COALESCE(p_guardian->>'email', '')));
  v_guardian_phone := TRIM(COALESCE(p_guardian->>'phone', ''));
  v_guardian_address := NULLIF(TRIM(COALESCE(p_guardian->>'address', '')), '');
  v_emergency_name := NULLIF(TRIM(COALESCE(p_guardian->>'emergency_contact_name', '')), '');
  v_emergency_phone := NULLIF(TRIM(COALESCE(p_guardian->>'emergency_contact_phone', '')), '');
  v_consent_rgpd := COALESCE((p_guardian->>'consent_rgpd')::BOOLEAN, FALSE);
  v_consent_rules := COALESCE((p_guardian->>'consent_rules')::BOOLEAN, FALSE);

  IF LENGTH(v_guardian_first) < 2 OR LENGTH(v_guardian_last) < 2 OR v_guardian_email = '' OR v_guardian_phone = '' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_GUARDIAN', 'message', 'Les coordonnées du responsable légal sont incomplètes.');
  END IF;

  IF v_guardian_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_GUARDIAN_EMAIL', 'message', 'L''adresse e-mail du responsable légal est invalide.');
  END IF;

  IF LENGTH(REGEXP_REPLACE(v_guardian_phone, '[^0-9+]', '', 'g')) < 8 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_GUARDIAN_PHONE', 'message', 'Le numéro de téléphone du responsable légal est invalide.');
  END IF;

  IF NOT v_consent_rgpd OR NOT v_consent_rules THEN
    RETURN jsonb_build_object('success', false, 'code', 'CONSENT_REQUIRED', 'message', 'Les consentements obligatoires doivent être acceptés.');
  END IF;

  -- 4. Validation préalable complète de chaque participant (rôle, identité, date de naissance, âge)
  FOR v_part IN SELECT * FROM jsonb_array_elements(p_participants) LOOP
    IF jsonb_typeof(v_part) <> 'object' THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_PARTICIPANT', 'message', 'Format de participant invalide.');
    END IF;

    v_part_role := LOWER(TRIM(COALESCE(v_part->>'role', '')));
    v_part_first := TRIM(COALESCE(v_part->>'first_name', ''));
    v_part_last := TRIM(COALESCE(v_part->>'last_name', ''));
    v_part_birth_raw := TRIM(COALESCE(v_part->>'birth_date', ''));

    IF v_part_role = 'parent' THEN
      v_parents_count := v_parents_count + 1;
    ELSIF v_part_role = 'child' THEN
      v_children_count := v_children_count + 1;
    ELSE
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_PARTICIPANT_ROLE', 'message', 'Rôle participant invalide (parent ou child attendu).');
    END IF;

    IF LENGTH(v_part_first) < 2 OR LENGTH(v_part_last) < 2 THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_PARTICIPANT_NAME', 'message', 'Chaque participant doit avoir un prénom et un nom valides (min. 2 caractères).');
    END IF;

    IF v_part_birth_raw !~ '^\d{4}-\d{2}-\d{2}$' THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_PARTICIPANT_BIRTHDATE', 'message', pg_catalog.format('Date de naissance invalide pour %s %s (format AAAA-MM-JJ requis).', v_part_first, v_part_last));
    END IF;

    BEGIN
      v_part_birth := v_part_birth_raw::DATE;
    EXCEPTION WHEN OTHERS THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_PARTICIPANT_BIRTHDATE', 'message', pg_catalog.format('Date de naissance invalide pour %s %s.', v_part_first, v_part_last));
    END;

    IF v_part_birth < DATE '1920-01-01' OR v_part_birth > v_today THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_PARTICIPANT_BIRTHDATE', 'message', pg_catalog.format('La date de naissance de %s %s ne peut pas être future ou antérieure à 1920.', v_part_first, v_part_last));
    END IF;

    v_part_age_years := EXTRACT(YEAR FROM AGE(v_today, v_part_birth))::INTEGER;
    IF v_part_role = 'child' AND (v_part_age_years < 4 OR v_part_age_years > 17) THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_CHILD_AGE', 'message', pg_catalog.format('L''enfant %s %s doit avoir entre 4 et 17 ans révolus (âge calculé : %s ans).', v_part_first, v_part_last, v_part_age_years));
    END IF;

    IF v_part_role = 'parent' AND (v_part_age_years < 18 OR v_part_age_years > 100) THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_PARENT_AGE', 'message', pg_catalog.format('Le parent %s %s doit être majeur (18 à 100 ans, âge calculé : %s ans).', v_part_first, v_part_last, v_part_age_years));
    END IF;
  END LOOP;

  -- 5. Calcul serveur strict des tarifs et échéances (cohérence formule / participants)
  BEGIN
    SELECT * INTO v_pricing
    FROM public.compute_kid_boxing_pricing(
      p_formula_code,
      v_parents_count,
      v_children_count,
      p_installments_count
    );
  EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('success', false, 'code', 'PRICING_ERROR', 'message', SQLERRM);
  END;

  -- 6. Contrôle anti-doublon actif sur la saison et le créneau
  IF EXISTS (
    SELECT 1
    FROM public.kid_boxing_registrations r
    WHERE r.season = v_season
      AND LOWER(TRIM(r.guardian_email)) = v_guardian_email
      AND r.slot_code = p_slot_code
      AND r.registration_status NOT IN ('cancelled', 'rejected')
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'DUPLICATE_REGISTRATION',
      'message', 'Une inscription Kid Boxing active existe déjà pour cette adresse e-mail sur ce créneau et cette saison.'
    );
  END IF;

  v_ref := public.generate_kid_boxing_reference();
  v_inst_payment_method := CASE WHEN p_payment_method = 'manual_pending' THEN NULL ELSE p_payment_method END;

  INSERT INTO public.kid_boxing_registrations (
    reference, season, formula_code, slot_code, user_id,
    guardian_first_name, guardian_last_name, guardian_email, guardian_phone,
    guardian_address, emergency_contact_name, emergency_contact_phone,
    consent_rgpd, consent_rules,
    parents_count, children_count,
    base_amount_cents, extra_parents_amount_cents, extra_children_amount_cents, total_amount_cents,
    paid_amount_cents, payment_method, installments_count,
    registration_status, payment_status,
    access_token_hash, access_token_expires_at
  ) VALUES (
    v_ref, v_season, p_formula_code, p_slot_code, p_user_id,
    v_guardian_first, v_guardian_last, v_guardian_email, v_guardian_phone,
    v_guardian_address, v_emergency_name, v_emergency_phone,
    TRUE, TRUE,
    v_parents_count, v_children_count,
    v_pricing.base_amount_cents, v_pricing.extra_parents_amount_cents, v_pricing.extra_children_amount_cents, v_pricing.total_amount_cents,
    0, p_payment_method, p_installments_count,
    'pending_review', 'pending',
    TRIM(p_access_token_hash), NOW() + INTERVAL '365 days'
  )
  RETURNING id INTO v_reg_id;

  -- 7. Insertion des participants (l'index unique uq_kb_participant_in_family bloque tout doublon)
  FOR v_part IN SELECT * FROM jsonb_array_elements(p_participants) LOOP
    v_part_role := LOWER(TRIM(COALESCE(v_part->>'role', '')));
    v_part_first := TRIM(COALESCE(v_part->>'first_name', ''));
    v_part_last := TRIM(COALESCE(v_part->>'last_name', ''));
    v_part_birth := TRIM(COALESCE(v_part->>'birth_date', ''))::DATE;
    v_part_medical := NULLIF(TRIM(COALESCE(v_part->>'medical_notes', '')), '');

    INSERT INTO public.kid_boxing_participants (
      registration_id, role, first_name, last_name, birth_date, medical_notes
    ) VALUES (
      v_reg_id, v_part_role, v_part_first, v_part_last, v_part_birth, v_part_medical
    );
  END LOOP;

  -- 8. Génération des 1, 2 ou 3 échéances (somme exactement égale à total_amount_cents)
  FOR v_idx IN 1..p_installments_count LOOP
    v_due := (v_today + ((v_idx - 1) || ' month')::INTERVAL)::DATE;

    INSERT INTO public.kid_boxing_installments (
      registration_id, installment_number, amount_cents, due_date, status, payment_method
    ) VALUES (
      v_reg_id, v_idx, v_pricing.installment_amounts_cents[v_idx], v_due, 'pending', v_inst_payment_method
    )
    RETURNING id INTO v_inst_id;

    v_installments_json := v_installments_json || jsonb_build_object(
      'id', v_inst_id,
      'installment_number', v_idx,
      'amount_cents', v_pricing.installment_amounts_cents[v_idx],
      'due_date', v_due,
      'status', 'pending'
    );
  END LOOP;

  -- 9. Trace initiale immuable
  INSERT INTO public.kid_boxing_status_history (
    registration_id, event_type, previous_status, new_status, actor_type, actor_id, note, metadata
  ) VALUES (
    v_reg_id,
    'registration_created',
    NULL,
    'pending_review',
    'guardian',
    p_user_id,
    'Demande d''inscription familiale Kid Boxing soumise (en attente de validation administrative).',
    jsonb_build_object(
      'formula_code', p_formula_code,
      'slot_code', p_slot_code,
      'parents_count', v_parents_count,
      'children_count', v_children_count,
      'total_amount_cents', v_pricing.total_amount_cents,
      'installments_count', p_installments_count
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'code', 'CREATED',
    'data', jsonb_build_object(
      'id', v_reg_id,
      'reference', v_ref,
      'season', v_season,
      'formula_code', p_formula_code,
      'slot_code', p_slot_code,
      'parents_count', v_parents_count,
      'children_count', v_children_count,
      'base_amount_cents', v_pricing.base_amount_cents,
      'extra_parents_amount_cents', v_pricing.extra_parents_amount_cents,
      'extra_children_amount_cents', v_pricing.extra_children_amount_cents,
      'total_amount_cents', v_pricing.total_amount_cents,
      'installments_count', p_installments_count,
      'registration_status', 'pending_review',
      'payment_status', 'pending',
      'installments', v_installments_json
    )
  );
EXCEPTION
  WHEN unique_violation THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'DUPLICATE_REGISTRATION',
      'message', 'Un doublon de dossier ou de participant a été détecté.'
    );
  WHEN OTHERS THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'CREATE_FAILED',
      'message', SQLERRM
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_kid_boxing_registration(TEXT, TEXT, INTEGER, TEXT, JSONB, JSONB, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_kid_boxing_registration(TEXT, TEXT, INTEGER, TEXT, JSONB, JSONB, TEXT, UUID, TEXT) TO service_role;

-- =============================================================================
-- 4. RECALCUL ATOMIQUE DU STATUT FINANCIER D'UN DOSSIER (HELPER INTERNE)
--    - Historise automatiquement chaque passage `pending` -> `overdue`.
--    - Séparation stricte : ne modifie JAMAIS `registration_status`.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.recompute_kid_boxing_payment_summary(
  p_registration_id UUID
)
RETURNS TABLE (
  paid_amount_cents INTEGER,
  payment_status TEXT,
  registration_status TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_reg RECORD;
  v_overdue_row RECORD;
  v_today DATE := (NOW() AT TIME ZONE 'Europe/Paris')::DATE;
  v_paid_cents INTEGER := 0;
  v_paid_count INTEGER := 0;
  v_failed_count INTEGER := 0;
  v_overdue_count INTEGER := 0;
  v_total_inst INTEGER := 0;
  v_next_pay_status TEXT;
  v_next_reg_status TEXT;
BEGIN
  IF p_registration_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_REGISTRATION_ID: L''identifiant du dossier est obligatoire.';
  END IF;

  SELECT * INTO v_reg
  FROM public.kid_boxing_registrations
  WHERE id = p_registration_id
  FOR UPDATE;

  IF v_reg IS NULL THEN
    RAISE EXCEPTION 'Inscription Kid Boxing introuvable (%).', p_registration_id;
  END IF;

  -- Basculer automatiquement en 'overdue' les échéances échues non payées (uniquement sur dossier actif)
  -- ET historiser chaque transition dans kid_boxing_status_history
  IF v_reg.registration_status NOT IN ('cancelled', 'rejected') THEN
    FOR v_overdue_row IN
      UPDATE public.kid_boxing_installments
      SET status = 'overdue'
      WHERE registration_id = p_registration_id
        AND status = 'pending'
        AND due_date < v_today
      RETURNING id, installment_number, due_date, amount_cents
    LOOP
      INSERT INTO public.kid_boxing_status_history (
        registration_id, installment_id, event_type, previous_status, new_status,
        actor_type, actor_id, note, metadata
      ) VALUES (
        p_registration_id,
        v_overdue_row.id,
        'installment_overdue',
        'pending',
        'overdue',
        'system',
        NULL,
        pg_catalog.format('Échéance #%s automatiquement passée en retard (date prévue : %s).', v_overdue_row.installment_number, v_overdue_row.due_date),
        jsonb_build_object(
          'installment_number', v_overdue_row.installment_number,
          'due_date', v_overdue_row.due_date,
          'amount_cents', v_overdue_row.amount_cents
        )
      );
    END LOOP;
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN status = 'paid' THEN amount_cents ELSE 0 END), 0)::INTEGER,
    COUNT(*) FILTER (WHERE status = 'paid')::INTEGER,
    COUNT(*) FILTER (WHERE status = 'failed')::INTEGER,
    COUNT(*) FILTER (WHERE status = 'overdue')::INTEGER,
    COUNT(*)::INTEGER
  INTO v_paid_cents, v_paid_count, v_failed_count, v_overdue_count, v_total_inst
  FROM public.kid_boxing_installments
  WHERE registration_id = p_registration_id;

  -- SÉPARATION STRICTE DES STATUTS :
  -- recompute_kid_boxing_payment_summary ne modifie JAMAIS registration_status.
  v_next_reg_status := v_reg.registration_status;

  IF v_reg.registration_status IN ('cancelled', 'rejected') AND v_paid_cents = 0 THEN
    v_next_pay_status := 'cancelled';
  ELSIF v_paid_cents >= v_reg.total_amount_cents AND v_total_inst > 0 AND v_paid_count = v_total_inst THEN
    v_next_pay_status := 'paid';
  ELSIF v_failed_count > 0 THEN
    v_next_pay_status := 'failed';
  ELSIF v_overdue_count > 0 THEN
    v_next_pay_status := 'overdue';
  ELSIF v_paid_count > 0 THEN
    v_next_pay_status := 'partially_paid';
  ELSE
    v_next_pay_status := 'pending';
  END IF;

  UPDATE public.kid_boxing_registrations
  SET paid_amount_cents = v_paid_cents,
      payment_status = v_next_pay_status
  WHERE id = p_registration_id;

  RETURN QUERY SELECT v_paid_cents, v_next_pay_status, v_next_reg_status;
END;
$$;

REVOKE ALL ON FUNCTION public.recompute_kid_boxing_payment_summary(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recompute_kid_boxing_payment_summary(UUID) TO service_role;

-- =============================================================================
-- 5. ENREGISTREMENT IDEMPOTENT D'UN PAIEMENT D'ÉCHÉANCE (ADMIN OU WEBHOOK STRIPE)
--    - Pour `admin` : vérifie directement dans `auth.users` que p_actor_admin_id
--      correspond à un compte ADMIN actif (raw_app_meta_data->>'role' = 'ADMIN',
--      non supprimé, non banni) et résout son e-mail officiel depuis auth.users.
--    - Verrouillage uniforme : registration FOR UPDATE puis installment FOR UPDATE
--      (anti-deadlock + sérialisation stricte contre double encaissement concurrent).
-- =============================================================================
CREATE OR REPLACE FUNCTION public.record_kid_boxing_installment_payment(
  p_registration_id UUID,
  p_installment_number INTEGER,
  p_actor_type TEXT,
  p_payment_method TEXT DEFAULT 'on_site_cash',
  p_stripe_checkout_session_id TEXT DEFAULT NULL,
  p_stripe_payment_intent_id TEXT DEFAULT NULL,
  p_stripe_invoice_id TEXT DEFAULT NULL,
  p_stripe_customer_id TEXT DEFAULT NULL,
  p_stripe_schedule_id TEXT DEFAULT NULL,
  p_actor_admin_id UUID DEFAULT NULL,
  p_note TEXT DEFAULT NULL,
  p_paid_at TIMESTAMPTZ DEFAULT NULL,
  p_payment_reference TEXT DEFAULT NULL,
  p_actor_admin_email TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_reg RECORD;
  v_inst RECORD;
  v_summary RECORD;
  v_verified_admin_email TEXT := NULL;
  v_effective_paid_at TIMESTAMPTZ := COALESCE(p_paid_at, NOW());
  v_clean_ref TEXT := NULLIF(TRIM(COALESCE(p_payment_reference, '')), '');
  v_clean_note TEXT := NULLIF(TRIM(COALESCE(p_note, '')), '');
BEGIN
  -- 1. Contrôles explicites IS NULL
  IF p_registration_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_REGISTRATION_ID', 'message', 'L''identifiant du dossier est obligatoire.');
  END IF;

  IF p_installment_number IS NULL OR p_installment_number NOT IN (1, 2, 3) THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_INSTALLMENT_NUMBER', 'message', 'Le numéro d''échéance doit être 1, 2 ou 3.');
  END IF;

  IF p_actor_type IS NULL OR p_actor_type NOT IN ('stripe_webhook', 'admin') THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_ACTOR', 'message', 'Acteur de paiement non autorisé.');
  END IF;

  IF p_payment_method IS NULL OR p_payment_method NOT IN ('stripe_card', 'on_site_cash', 'bank_transfer', 'check') THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_PAYMENT_METHOD', 'message', 'Moyen de paiement non autorisé.');
  END IF;

  -- 2. Contrôles stricts par acteur
  IF p_actor_type = 'admin' THEN
    IF p_payment_method = 'stripe_card' THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_MANUAL_METHOD', 'message', 'Un encaissement manuel administrateur accepte uniquement espèces, virement ou chèque.');
    END IF;

    IF p_actor_admin_id IS NULL THEN
      RETURN jsonb_build_object('success', false, 'code', 'ADMIN_REQUIRED', 'message', 'Identifiant administrateur vérifié obligatoire.');
    END IF;

    -- Vérification serveur authoritative contre auth.users (jamais de confiance à un email transmis)
    SELECT u.email
    INTO v_verified_admin_email
    FROM auth.users u
    WHERE u.id = p_actor_admin_id
      AND UPPER(COALESCE(u.raw_app_meta_data->>'role', '')) = 'ADMIN'
      AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until <= NOW());

    IF v_verified_admin_email IS NULL THEN
      RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN_ADMIN', 'message', 'Compte administrateur introuvable, inactif ou non autorisé.');
    END IF;
  ELSIF p_actor_type = 'stripe_webhook' THEN
    IF p_payment_method <> 'stripe_card' THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_WEBHOOK_METHOD', 'message', 'Un webhook Stripe doit enregistrer le moyen stripe_card.');
    END IF;
    IF p_stripe_checkout_session_id IS NULL AND p_stripe_payment_intent_id IS NULL AND p_stripe_invoice_id IS NULL THEN
      RETURN jsonb_build_object('success', false, 'code', 'STRIPE_PROOF_REQUIRED', 'message', 'Référence Stripe obligatoire pour un paiement webhook.');
    END IF;
  END IF;

  -- 3. Ordre de verrouillage uniforme anti-deadlock : dossier puis échéance
  SELECT * INTO v_reg
  FROM public.kid_boxing_registrations
  WHERE id = p_registration_id
  FOR UPDATE;

  IF v_reg IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'REGISTRATION_NOT_FOUND', 'message', 'Dossier Kid Boxing introuvable.');
  END IF;

  SELECT * INTO v_inst
  FROM public.kid_boxing_installments
  WHERE registration_id = p_registration_id
    AND installment_number = p_installment_number
  FOR UPDATE;

  IF v_inst IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'INSTALLMENT_NOT_FOUND', 'message', 'Échéance introuvable.');
  END IF;

  -- 4. Idempotence stricte (protège aussi contre deux requêtes simultanées)
  IF v_inst.status = 'paid' THEN
    SELECT * INTO v_summary FROM public.recompute_kid_boxing_payment_summary(p_registration_id);
    RETURN jsonb_build_object(
      'success', true,
      'already_paid', true,
      'code', 'ALREADY_PAID',
      'data', jsonb_build_object(
        'installment_id', v_inst.id,
        'paid_amount_cents', v_summary.paid_amount_cents,
        'payment_status', v_summary.payment_status,
        'registration_status', v_summary.registration_status
      )
    );
  END IF;

  IF v_reg.registration_status IN ('cancelled', 'rejected') THEN
    RETURN jsonb_build_object('success', false, 'code', 'REGISTRATION_CLOSED', 'message', 'Impossible d''encaisser une échéance sur un dossier annulé ou refusé.');
  END IF;

  IF v_inst.status = 'cancelled' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INSTALLMENT_CANCELLED', 'message', 'Impossible d''encaisser une échéance annulée.');
  END IF;

  UPDATE public.kid_boxing_installments
  SET status = 'paid',
      paid_at = v_effective_paid_at,
      payment_method = p_payment_method,
      payment_reference = COALESCE(v_clean_ref, payment_reference),
      payment_note = COALESCE(v_clean_note, payment_note),
      stripe_checkout_session_id = COALESCE(p_stripe_checkout_session_id, stripe_checkout_session_id),
      stripe_payment_intent_id = COALESCE(p_stripe_payment_intent_id, stripe_payment_intent_id),
      stripe_invoice_id = COALESCE(p_stripe_invoice_id, stripe_invoice_id),
      failure_reason = NULL,
      recorded_by = COALESCE(p_actor_admin_id, recorded_by),
      recorded_by_email = COALESCE(v_verified_admin_email, recorded_by_email)
  WHERE id = v_inst.id;

  IF p_stripe_customer_id IS NOT NULL OR p_stripe_schedule_id IS NOT NULL THEN
    UPDATE public.kid_boxing_registrations
    SET stripe_customer_id = COALESCE(p_stripe_customer_id, stripe_customer_id),
        stripe_schedule_id = COALESCE(p_stripe_schedule_id, stripe_schedule_id)
    WHERE id = p_registration_id;
  END IF;

  SELECT * INTO v_summary FROM public.recompute_kid_boxing_payment_summary(p_registration_id);

  INSERT INTO public.kid_boxing_status_history (
    registration_id, installment_id, event_type, previous_status, new_status,
    actor_type, actor_id, note, metadata
  ) VALUES (
    p_registration_id,
    v_inst.id,
    'installment_paid',
    v_inst.status,
    'paid',
    p_actor_type,
    p_actor_admin_id,
    COALESCE(v_clean_note, pg_catalog.format('Paiement de l''échéance #%s enregistré.', p_installment_number)),
    jsonb_build_object(
      'installment_number', p_installment_number,
      'amount_cents', v_inst.amount_cents,
      'paid_at', v_effective_paid_at,
      'payment_method', p_payment_method,
      'payment_reference', v_clean_ref,
      'recorded_by_email', v_verified_admin_email,
      'stripe_payment_intent_id', p_stripe_payment_intent_id,
      'stripe_invoice_id', p_stripe_invoice_id
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'already_paid', false,
    'code', 'PAYMENT_RECORDED',
    'data', jsonb_build_object(
      'installment_id', v_inst.id,
      'paid_amount_cents', v_summary.paid_amount_cents,
      'payment_status', v_summary.payment_status,
      'registration_status', v_summary.registration_status
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_kid_boxing_installment_payment(UUID, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT, TIMESTAMPTZ, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_kid_boxing_installment_payment(UUID, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT, TIMESTAMPTZ, TEXT, TEXT) TO service_role;

-- =============================================================================
-- 6. MARQUAGE D'ÉCHEC DE PAIEMENT D'ÉCHÉANCE (CONSERVÉ POUR RÉACTIVATION STRIPE)
--    - Empêche strictement `cancelled` -> `failed` et `paid` -> `failed`.
--    - Verrouillage uniforme : registration FOR UPDATE puis installment FOR UPDATE.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.mark_kid_boxing_installment_failed(
  p_registration_id UUID,
  p_installment_number INTEGER,
  p_failure_reason TEXT DEFAULT NULL,
  p_stripe_invoice_id TEXT DEFAULT NULL,
  p_stripe_payment_intent_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_reg RECORD;
  v_inst RECORD;
  v_summary RECORD;
BEGIN
  IF p_registration_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_REGISTRATION_ID', 'message', 'L''identifiant du dossier est obligatoire.');
  END IF;

  IF p_installment_number IS NULL OR p_installment_number NOT IN (1, 2, 3) THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_INSTALLMENT_NUMBER', 'message', 'Le numéro d''échéance doit être 1, 2 ou 3.');
  END IF;

  SELECT * INTO v_reg
  FROM public.kid_boxing_registrations
  WHERE id = p_registration_id
  FOR UPDATE;

  IF v_reg IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'REGISTRATION_NOT_FOUND', 'message', 'Dossier Kid Boxing introuvable.');
  END IF;

  SELECT * INTO v_inst
  FROM public.kid_boxing_installments
  WHERE registration_id = p_registration_id
    AND installment_number = p_installment_number
  FOR UPDATE;

  IF v_inst IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'INSTALLMENT_NOT_FOUND', 'message', 'Échéance introuvable.');
  END IF;

  IF v_inst.status = 'paid' THEN
    RETURN jsonb_build_object('success', false, 'code', 'ALREADY_PAID', 'message', 'Impossible de marquer en échec une échéance déjà payée.');
  END IF;

  IF v_inst.status = 'cancelled' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INSTALLMENT_CANCELLED', 'message', 'Impossible de passer une échéance annulée au statut échec.');
  END IF;

  IF v_inst.status = 'failed' THEN
    SELECT * INTO v_summary FROM public.recompute_kid_boxing_payment_summary(p_registration_id);
    RETURN jsonb_build_object(
      'success', true,
      'already_failed', true,
      'code', 'ALREADY_FAILED',
      'data', jsonb_build_object(
        'installment_id', v_inst.id,
        'payment_status', v_summary.payment_status,
        'registration_status', v_summary.registration_status
      )
    );
  END IF;

  UPDATE public.kid_boxing_installments
  SET status = 'failed',
      failure_reason = COALESCE(NULLIF(TRIM(p_failure_reason), ''), 'Paiement refusé par l''établissement bancaire'),
      stripe_invoice_id = COALESCE(p_stripe_invoice_id, stripe_invoice_id),
      stripe_payment_intent_id = COALESCE(p_stripe_payment_intent_id, stripe_payment_intent_id)
  WHERE id = v_inst.id;

  SELECT * INTO v_summary FROM public.recompute_kid_boxing_payment_summary(p_registration_id);

  INSERT INTO public.kid_boxing_status_history (
    registration_id, installment_id, event_type, previous_status, new_status,
    actor_type, actor_id, note, metadata
  ) VALUES (
    p_registration_id,
    v_inst.id,
    'installment_failed',
    v_inst.status,
    'failed',
    'stripe_webhook',
    NULL,
    COALESCE(NULLIF(TRIM(p_failure_reason), ''), pg_catalog.format('Échec de paiement sur l''échéance #%s.', p_installment_number)),
    jsonb_build_object(
      'installment_number', p_installment_number,
      'stripe_invoice_id', p_stripe_invoice_id,
      'stripe_payment_intent_id', p_stripe_payment_intent_id
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'already_failed', false,
    'code', 'FAILURE_RECORDED',
    'data', jsonb_build_object(
      'installment_id', v_inst.id,
      'payment_status', v_summary.payment_status,
      'registration_status', v_summary.registration_status
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.mark_kid_boxing_installment_failed(UUID, INTEGER, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_kid_boxing_installment_failed(UUID, INTEGER, TEXT, TEXT, TEXT) TO service_role;

COMMIT;
NOTIFY pgrst, 'reload schema';
