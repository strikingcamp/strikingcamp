-- =============================================================================
-- STRIKING CAMP — KID BOXING (PARENT & KID BOXING) — SAISON 2026/2027
-- Migration corrective & évolutive consolidée :
--   1. Table singleton `public.kid_boxing_settings` (min_child_age, max_child_age,
--      age_restriction_enabled, updated_at, updated_by) + RLS fail-closed + seed
--      initial (5 ans, 13 ans, contrôle activé).
--   2. RPC `get_kid_boxing_age_settings()` (avec fallback sûr 5/13/TRUE) et
--      `admin_update_kid_boxing_settings(...)` (vérification ADMIN dans auth.users).
--   3. Validation dynamique des âges enfants côté PostgreSQL :
--        - Appliquée à la création (`create_kid_boxing_registration`) et en `INSERT`
--          dans `validate_kid_boxing_participant()`.
--        - Non-rétroactive : les dossiers existants (approuvés ou en attente) ne
--          sont jamais invalidés lors d'une modification ultérieure des bornes.
--        - Si `age_restriction_enabled = FALSE`, aucune limite d'âge enfant n'est
--          appliquée (date valide et non future toujours exigée).
--   4. Colonne `approved_at` + RPC `approve_kid_boxing_registration()` :
--        - Machine à états stricte (`pending_review` -> `approved` uniquement ;
--          `approved` -> idempotent sans mutation ni doublon d'historique ;
--          `confirmed`, `rejected`, `cancelled` ou tout autre statut refusés).
--        - Date réelle d'approbation générée côté PostgreSQL via `NOW()` uniquement.
--        - Calage des échéances provisoires non payées sur J0, +1m, +2m lors de
--          la première approbation uniquement (`paid` strictement préservé).
--   5. Interdiction absolue de retard (`overdue`) sur les dossiers non approuvés :
--        - Seules les inscriptions approuvées (`approved` / `confirmed`) peuvent
--          générer un retard dans `recompute_kid_boxing_payment_summary()`.
--   6. Masquage des erreurs SQL internes (aucun SQLERRM brut exposé).
--   7. Suppression du système documentaire KID BOXING (`kid_boxing_documents`,
--      statut `documents_pending`, politique Storage & nettoyage bucket vide).
-- Fichier : supabase/migrations/20261227_kid_boxing_approval_schedule_and_age.sql
-- =============================================================================
-- PRÉREQUIS :
--   - 20261226_kid_boxing_family_schema.sql appliquée
--   - 20261226_kid_boxing_family_rpcs.sql appliquée
-- GARANTIES :
--   - Idempotent, zéro suppression de donnée, zéro impact hors KID BOXING.
--   - Stripe reste désactivé (`stripe_card` refusé à la création).
--   - Aucune modification des protections d'échéances payées/annulées.
-- =============================================================================

BEGIN;

-- =============================================================================
-- 1. COLONNE `approved_at` SUR public.kid_boxing_registrations
-- =============================================================================
ALTER TABLE public.kid_boxing_registrations
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ NULL;

-- =============================================================================
-- 2. TABLE SINGLETON : public.kid_boxing_settings
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.kid_boxing_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  min_child_age INTEGER NOT NULL DEFAULT 5 CHECK (min_child_age >= 1 AND min_child_age <= 17),
  max_child_age INTEGER NOT NULL DEFAULT 13 CHECK (max_child_age >= 1 AND max_child_age <= 17),
  age_restriction_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT chk_kb_settings_age_range CHECK (min_child_age <= max_child_age)
);

-- Valeurs initiales par défaut : 5 à 13 ans inclus, contrôle activé
INSERT INTO public.kid_boxing_settings (id, min_child_age, max_child_age, age_restriction_enabled)
VALUES (1, 5, 13, TRUE)
ON CONFLICT (id) DO NOTHING;

-- Réutilisation du trigger updated_at existant (créé en 20261226_schema)
DROP TRIGGER IF EXISTS trg_kb_settings_updated_at ON public.kid_boxing_settings;
CREATE TRIGGER trg_kb_settings_updated_at
  BEFORE UPDATE ON public.kid_boxing_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_kid_boxing_updated_at();

-- RLS fail-closed : zéro accès anon, lecture authenticated réservée aux admins,
-- toutes les écritures passent exclusivement par service_role / RPC sécurisée.
ALTER TABLE public.kid_boxing_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.kid_boxing_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.kid_boxing_settings TO service_role;
GRANT SELECT ON TABLE public.kid_boxing_settings TO authenticated;

DROP POLICY IF EXISTS "Admin read kid_boxing_settings" ON public.kid_boxing_settings;
CREATE POLICY "Admin read kid_boxing_settings"
  ON public.kid_boxing_settings FOR SELECT TO authenticated
  USING (public.is_admin());

-- =============================================================================
-- 3. HELPER DE LECTURE SÉCURISÉE DES PARAMÈTRES D'ÂGE (AVEC FALLBACK DÉFENSIF)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_kid_boxing_age_settings()
RETURNS TABLE (
  min_child_age INTEGER,
  max_child_age INTEGER,
  age_restriction_enabled BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_row RECORD;
BEGIN
  SELECT s.min_child_age, s.max_child_age, s.age_restriction_enabled
  INTO v_row
  FROM public.kid_boxing_settings s
  WHERE s.id = 1;

  -- FOUND doit être testé immédiatement après le SELECT INTO.
  IF NOT FOUND THEN
    RETURN QUERY SELECT 5::INTEGER, 13::INTEGER, TRUE::BOOLEAN;
    RETURN;
  END IF;

  -- Défense supplémentaire contre une configuration incohérente.
  IF v_row.min_child_age IS NULL
     OR v_row.max_child_age IS NULL
     OR v_row.age_restriction_enabled IS NULL
     OR v_row.min_child_age < 1
     OR v_row.min_child_age > 17
     OR v_row.max_child_age < 1
     OR v_row.max_child_age > 17
     OR v_row.min_child_age > v_row.max_child_age THEN
    RETURN QUERY SELECT 5::INTEGER, 13::INTEGER, TRUE::BOOLEAN;
    RETURN;
  END IF;

  RETURN QUERY
  SELECT v_row.min_child_age, v_row.max_child_age, v_row.age_restriction_enabled;
END;
$$;

REVOKE ALL ON FUNCTION public.get_kid_boxing_age_settings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_kid_boxing_age_settings() TO service_role;

-- =============================================================================
-- 4. RPC ADMIN DE MISE À JOUR DES PARAMÈTRES D'ÂGE KID BOXING
--    - Vérifie directement dans auth.users que l'acteur est un ADMIN actif.
--    - Refuse min > max, valeurs NULL ou hors limites 1..17.
--    - Ne modifie et ne supprime aucun dossier existant.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.admin_update_kid_boxing_settings(
  p_actor_admin_id UUID,
  p_min_child_age INTEGER,
  p_max_child_age INTEGER,
  p_age_restriction_enabled BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_verified_admin_email TEXT;
  v_updated RECORD;
BEGIN
  IF p_actor_admin_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'ADMIN_REQUIRED', 'message', 'Identifiant administrateur vérifié obligatoire.');
  END IF;

  IF p_min_child_age IS NULL OR p_max_child_age IS NULL OR p_age_restriction_enabled IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_SETTINGS', 'message', 'Tous les paramètres d''âge sont obligatoires.');
  END IF;

  IF p_min_child_age < 1 OR p_min_child_age > 17 OR p_max_child_age < 1 OR p_max_child_age > 17 THEN
    RETURN jsonb_build_object('success', false, 'code', 'AGE_OUT_OF_RANGE', 'message', 'Les âges enfant doivent être compris entre 1 et 17 ans.');
  END IF;

  IF p_min_child_age > p_max_child_age THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_AGE_RANGE', 'message', 'L''âge minimum ne peut pas être supérieur à l''âge maximum.');
  END IF;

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

  INSERT INTO public.kid_boxing_settings (
    id, min_child_age, max_child_age, age_restriction_enabled, updated_by
  ) VALUES (
    1, p_min_child_age, p_max_child_age, p_age_restriction_enabled, p_actor_admin_id
  )
  ON CONFLICT (id) DO UPDATE SET
    min_child_age = EXCLUDED.min_child_age,
    max_child_age = EXCLUDED.max_child_age,
    age_restriction_enabled = EXCLUDED.age_restriction_enabled,
    updated_by = EXCLUDED.updated_by
  RETURNING id, min_child_age, max_child_age, age_restriction_enabled, updated_at, updated_by
  INTO v_updated;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'SETTINGS_UPDATED',
    'data', jsonb_build_object(
      'id', v_updated.id,
      'min_child_age', v_updated.min_child_age,
      'max_child_age', v_updated.max_child_age,
      'age_restriction_enabled', v_updated.age_restriction_enabled,
      'updated_at', v_updated.updated_at,
      'updated_by', v_updated.updated_by
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_kid_boxing_settings(UUID, INTEGER, INTEGER, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_kid_boxing_settings(UUID, INTEGER, INTEGER, BOOLEAN) TO service_role;

-- =============================================================================
-- 5. TRIGGER PARTICIPANT : VALIDATION DYNAMIQUE NON-RÉTROACTIVE
--    - En INSERT : applique kid_boxing_settings pour role = 'child' si activé.
--    - En UPDATE : ne réapplique pas les nouvelles limites d'âge enfant afin de
--      ne jamais invalider rétroactivement un dossier existant ou approuvé.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.validate_kid_boxing_participant()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_today DATE := (NOW() AT TIME ZONE 'Europe/Paris')::DATE;
  v_age_years INTEGER;
  v_age_cfg RECORD;
BEGIN
  -- Validations de base conservées sur INSERT et UPDATE.
  IF NEW.first_name IS NULL OR LENGTH(TRIM(NEW.first_name)) < 2 THEN
    RAISE EXCEPTION 'INVALID_PARTICIPANT_NAME: Le prénom du participant doit contenir au moins 2 caractères.';
  END IF;

  IF NEW.last_name IS NULL OR LENGTH(TRIM(NEW.last_name)) < 2 THEN
    RAISE EXCEPTION 'INVALID_PARTICIPANT_NAME: Le nom du participant doit contenir au moins 2 caractères.';
  END IF;

  IF NEW.birth_date IS NULL
     OR NEW.birth_date < DATE '1920-01-01'
     OR NEW.birth_date > v_today THEN
    RAISE EXCEPTION 'INVALID_PARTICIPANT_BIRTHDATE: La date de naissance du participant est invalide ou future.';
  END IF;

  v_age_years := EXTRACT(YEAR FROM AGE(v_today, NEW.birth_date))::INTEGER;

  IF TG_OP = 'INSERT' THEN
    -- Contrôle dynamique des enfants uniquement à la création.
    IF NEW.role = 'child' THEN
      SELECT * INTO v_age_cfg
      FROM public.get_kid_boxing_age_settings();

      IF COALESCE(v_age_cfg.age_restriction_enabled, TRUE) THEN
        IF v_age_years < COALESCE(v_age_cfg.min_child_age, 5)
           OR v_age_years > COALESCE(v_age_cfg.max_child_age, 13) THEN
          RAISE EXCEPTION 'INVALID_CHILD_AGE: Un enfant inscrit en Kid Boxing doit avoir entre % et % ans inclus (âge calculé : % ans).',
            COALESCE(v_age_cfg.min_child_age, 5),
            COALESCE(v_age_cfg.max_child_age, 13),
            v_age_years;
        END IF;
      END IF;
    ELSIF NEW.role = 'parent' THEN
      -- Un parent pratiquant doit être majeur dès sa création.
      IF v_age_years < 18 OR v_age_years > 100 THEN
        RAISE EXCEPTION 'INVALID_PARENT_AGE: Un parent pratiquant doit être majeur (18 à 100 ans, âge calculé : % ans).', v_age_years;
      END IF;
    END IF;

  ELSIF TG_OP = 'UPDATE' THEN
    -- Ne jamais réappliquer les nouvelles limites d'âge aux enfants existants.
    -- La majorité est revalidée si le participant devient parent ou si sa
    -- date de naissance change alors qu'il est parent.
    IF NEW.role = 'parent'
       AND (NEW.birth_date IS DISTINCT FROM OLD.birth_date
            OR NEW.role IS DISTINCT FROM OLD.role) THEN
      IF v_age_years < 18 OR v_age_years > 100 THEN
        RAISE EXCEPTION 'INVALID_PARENT_AGE: Un parent pratiquant doit être majeur (18 à 100 ans, âge calculé : % ans).', v_age_years;
      END IF;
    END IF;
  END IF;

  NEW.first_name := TRIM(NEW.first_name);
  NEW.last_name := TRIM(NEW.last_name);
  NEW.medical_notes := NULLIF(TRIM(COALESCE(NEW.medical_notes, '')), '');

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_kid_boxing_participant() FROM PUBLIC, anon, authenticated;

-- =============================================================================
-- 6. MISE À JOUR DE `create_kid_boxing_registration` (MÊME SIGNATURE 9 PARAMS)
--    - Utilise `get_kid_boxing_age_settings()` pour les enfants.
--    - Si `age_restriction_enabled = FALSE`, aucune limite d'âge enfant appliquée.
--    - Masque les erreurs SQL internes (jamais de SQLERRM brut exposé).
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
  v_age_cfg RECORD;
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
  v_pricing_err TEXT;
BEGIN
  IF p_formula_code IS NULL OR TRIM(p_formula_code) = '' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_FORMULA', 'message', 'La formule Kid Boxing est obligatoire.');
  END IF;

  IF p_slot_code IS NULL OR p_slot_code NOT IN ('mercredi_16h00', 'samedi_15h00') THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_SLOT', 'message', 'Créneau Kid Boxing invalide.');
  END IF;

  IF p_installments_count IS NULL OR p_installments_count NOT IN (1, 2, 3) THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_INSTALLMENTS_COUNT', 'message', 'Le paiement doit être choisi en 1, 2 ou 3 fois.');
  END IF;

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

  -- Lecture centralisée des paramètres d'âge actifs (avec fallback défensif 5..13 / TRUE)
  SELECT * INTO v_age_cfg FROM public.get_kid_boxing_age_settings();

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

    IF v_part_role = 'child' AND v_age_cfg.age_restriction_enabled THEN
      IF v_part_age_years < v_age_cfg.min_child_age OR v_part_age_years > v_age_cfg.max_child_age THEN
        RETURN jsonb_build_object(
          'success', false,
          'code', 'INVALID_CHILD_AGE',
          'message', pg_catalog.format(
            'L''enfant %s %s doit avoir entre %s et %s ans inclus (âge calculé : %s ans).',
            v_part_first, v_part_last, v_age_cfg.min_child_age, v_age_cfg.max_child_age, v_part_age_years
          )
        );
      END IF;
    END IF;

    IF v_part_role = 'parent' AND (v_part_age_years < 18 OR v_part_age_years > 100) THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'INVALID_PARENT_AGE',
        'message', pg_catalog.format('Le parent %s %s doit être majeur (18 à 100 ans, âge calculé : %s ans).', v_part_first, v_part_last, v_part_age_years)
      );
    END IF;
  END LOOP;

  BEGIN
    SELECT * INTO v_pricing
    FROM public.compute_kid_boxing_pricing(
      p_formula_code,
      v_parents_count,
      v_children_count,
      p_installments_count
    );
  EXCEPTION WHEN OTHERS THEN
    v_pricing_err := CASE
      WHEN SQLERRM LIKE 'INVALID_FAMILY_PACK_COMPOSITION:%' THEN 'Le Pack Famille (999 €) correspond exactement à 2 parents et 3 enfants.'
      WHEN SQLERRM LIKE 'INVALID_COMPOSITION:%' THEN 'La composition familiale ne correspond pas à la formule choisie.'
      WHEN SQLERRM LIKE 'COMPOSITION_OUT_OF_RANGE:%' THEN 'Composition familiale hors limites autorisées.'
      WHEN SQLERRM LIKE 'INVALID_INSTALLMENTS_COUNT:%' THEN 'Le paiement doit être choisi en 1, 2 ou 3 fois.'
      ELSE 'Formule ou composition familiale invalide.'
    END;
    RETURN jsonb_build_object('success', false, 'code', 'PRICING_ERROR', 'message', v_pricing_err);
  END;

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

  -- Dates prévisionnelles initiales ; elles seront définitivement calées sur la date
  -- d'approbation administrative lors de l'appel à approve_kid_boxing_registration().
  -- Tant que registration_status = 'pending_review', AUCUN retard ne peut être généré.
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
      'installments_count', p_installments_count,
      'age_restriction_enabled', v_age_cfg.age_restriction_enabled,
      'min_child_age', v_age_cfg.min_child_age,
      'max_child_age', v_age_cfg.max_child_age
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
    -- Ne jamais exposer SQLERRM brut à l'appelant public
    RETURN jsonb_build_object(
      'success', false,
      'code', 'CREATE_FAILED',
      'message', 'Impossible d''enregistrer la demande d''inscription. Vérifiez les informations saisies ou contactez le club.'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_kid_boxing_registration(TEXT, TEXT, INTEGER, TEXT, JSONB, JSONB, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_kid_boxing_registration(TEXT, TEXT, INTEGER, TEXT, JSONB, JSONB, TEXT, UUID, TEXT) TO service_role;

-- =============================================================================
-- 7. RECALCUL FINANCIER : RETARD UNIQUEMENT SUR DOSSIERS APPROUVÉS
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
  v_is_approved BOOLEAN;
BEGIN
  IF p_registration_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_REGISTRATION_ID: L''identifiant du dossier est obligatoire.';
  END IF;

  SELECT * INTO v_reg
  FROM public.kid_boxing_registrations
  WHERE id = p_registration_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inscription Kid Boxing introuvable (%).', p_registration_id;
  END IF;

  v_is_approved := v_reg.registration_status IN ('approved', 'confirmed');

  -- RÈGLE MÉTIER STRICTE :
  -- Seules les inscriptions approuvées peuvent générer un retard de paiement.
  IF v_is_approved THEN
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
        pg_catalog.format('Échéance #%s automatiquement passée en retard (date limite : %s).', v_overdue_row.installment_number, v_overdue_row.due_date),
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

  -- Séparation stricte des statuts : ne jamais modifier registration_status ici
  v_next_reg_status := v_reg.registration_status;

  IF v_reg.registration_status IN ('cancelled', 'rejected') AND v_paid_cents = 0 THEN
    v_next_pay_status := 'cancelled';
  ELSIF v_paid_cents >= v_reg.total_amount_cents AND v_total_inst > 0 AND v_paid_count = v_total_inst THEN
    v_next_pay_status := 'paid';
  ELSIF v_failed_count > 0 THEN
    v_next_pay_status := 'failed';
  ELSIF v_is_approved AND v_overdue_count > 0 THEN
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
-- 8. RPC ATOMIQUE D'APPROBATION ADMINISTRATIVE
--    - Vérifie l'administrateur actif dans auth.users (role = 'ADMIN', non
--      supprimé, non banni).
--    - Verrouille le dossier avec SELECT ... FOR UPDATE.
--    - Transitions strictes :
--        * pending_review -> approved : autorisée.
--        * approved       -> approved : idempotente (succès sans modification,
--          sans recalcul d'échéancier, sans nouvelle entrée dans l'historique).
--        * confirmed / rejected / cancelled / tout autre statut : interdite.
--    - Date réelle d'approbation générée côté PostgreSQL avec NOW() uniquement
--      (aucun paramètre p_approved_at accepté).
--    - Calage des échéances provisoires non payées sur J0, +1 mois, +2 mois
--      lors de la première approbation uniquement ; les échéances déjà `paid`
--      et les montants encaissés ne sont JAMAIS modifiés.
-- =============================================================================
DROP FUNCTION IF EXISTS public.approve_kid_boxing_registration(UUID, UUID, TEXT, TEXT, TIMESTAMPTZ);

CREATE OR REPLACE FUNCTION public.approve_kid_boxing_registration(
  p_registration_id UUID,
  p_actor_admin_id UUID,
  p_note TEXT DEFAULT NULL,
  p_admin_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_reg RECORD;
  v_verified_admin_email TEXT;
  v_approved_at TIMESTAMPTZ;
  v_approval_date DATE;
  v_clean_note TEXT := COALESCE(
    NULLIF(TRIM(COALESCE(p_note, '')), ''),
    'Dossier familial approuvé par l''administration.'
  );
  v_summary RECORD;
BEGIN
  -- 1. Contrôles d'entrée obligatoires
  IF p_registration_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_REGISTRATION_ID',
      'message', 'Identifiant de dossier obligatoire.'
    );
  END IF;

  IF p_actor_admin_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'ADMIN_REQUIRED',
      'message', 'Identifiant administrateur vérifié obligatoire.'
    );
  END IF;

  -- 2. Vérification stricte de l'administrateur dans auth.users
  SELECT u.email
  INTO v_verified_admin_email
  FROM auth.users u
  WHERE u.id = p_actor_admin_id
    AND UPPER(COALESCE(u.raw_app_meta_data->>'role', '')) = 'ADMIN'
    AND u.deleted_at IS NULL
    AND (u.banned_until IS NULL OR u.banned_until <= NOW());

  IF v_verified_admin_email IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'FORBIDDEN_ADMIN',
      'message', 'Compte administrateur introuvable, inactif ou non autorisé.'
    );
  END IF;

  -- 3. Verrouillage exclusif du dossier (anti-concurrence / ordre uniforme)
  SELECT * INTO v_reg
  FROM public.kid_boxing_registrations
  WHERE id = p_registration_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'REGISTRATION_NOT_FOUND',
      'message', 'Dossier Kid Boxing introuvable.'
    );
  END IF;

  -- 4. Idempotence stricte : déjà approuvé -> succès immédiat, aucune mutation,
  --    aucun recalcul d'échéance, aucune nouvelle ligne dans l'historique
  IF v_reg.registration_status = 'approved' THEN
    RETURN jsonb_build_object(
      'success', true,
      'code', 'ALREADY_APPROVED',
      'already_approved', true,
      'message', 'Ce dossier est déjà approuvé.',
      'data', jsonb_build_object(
        'id', p_registration_id,
        'approved_at', v_reg.approved_at,
        'approval_date', CASE
          WHEN v_reg.approved_at IS NOT NULL
          THEN (v_reg.approved_at AT TIME ZONE 'Europe/Paris')::DATE
          ELSE NULL
        END,
        'registration_status', 'approved',
        'payment_status', v_reg.payment_status,
        'paid_amount_cents', v_reg.paid_amount_cents
      )
    );
  END IF;

  -- 5. Machine à états stricte : seule la transition pending_review -> approved est autorisée
  IF v_reg.registration_status = 'confirmed' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_STATUS_TRANSITION',
      'message', 'Transition interdite : un dossier déjà confirmé ne peut pas repasser au statut approuvé.'
    );
  END IF;

  IF v_reg.registration_status IN ('rejected', 'cancelled') THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'REGISTRATION_CLOSED',
      'message', 'Transition interdite : impossible d''approuver un dossier refusé ou annulé.'
    );
  END IF;

  IF v_reg.registration_status <> 'pending_review' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_STATUS_TRANSITION',
      'message', pg_catalog.format(
        'Transition interdite : seul un dossier en attente de validation peut être approuvé (statut actuel : %s).',
        v_reg.registration_status
      )
    );
  END IF;

  -- 6. Date réelle d'approbation générée exclusivement côté PostgreSQL via NOW().
  --    Seul un dossier au statut `pending_review` atteint cette étape :
  --    - L'appelant ne peut pas imposer la date.
  --    - Une éventuelle valeur antérieure incohérente sur `approved_at` est
  --      remplacée par NOW() afin de garantir la date réelle d'approbation.
  --    - Une seconde approbation sur un dossier déjà `approved` sort en étape 4
  --      sans jamais modifier la date initiale ni l'échéancier.
  v_approved_at := NOW();
  v_approval_date := (v_approved_at AT TIME ZONE 'Europe/Paris')::DATE;

  UPDATE public.kid_boxing_registrations
  SET registration_status = 'approved',
      approved_at = v_approved_at,
      admin_notes = CASE
        WHEN p_admin_notes IS NOT NULL THEN NULLIF(TRIM(p_admin_notes), '')
        ELSE admin_notes
      END
  WHERE id = p_registration_id;

  -- 7. Calage de l'échéancier lors de cette première approbation (`pending_review` -> `approved`) :
  --    J0, +1 mois, +2 mois calculés directement depuis `v_approval_date`.
  --    - Ne modifie JAMAIS les échéances déjà payées (`paid`), annulées ou en échec.
  --    - Ne modifie JAMAIS `amount_cents` ni aucun montant encaissé.
  --    - Ne duplique aucune échéance (UPDATE uniquement sur les lignes provisoires existantes).
  --    - Verrouillage des échéances dans l'ordre uniforme (registration -> installments).
  PERFORM 1
  FROM public.kid_boxing_installments
  WHERE registration_id = p_registration_id
  ORDER BY installment_number
  FOR UPDATE;

  UPDATE public.kid_boxing_installments
  SET due_date = (v_approval_date + ((installment_number - 1) || ' month')::INTERVAL)::DATE,
      status = 'pending'
  WHERE registration_id = p_registration_id
    AND status IN ('pending', 'overdue');

  -- 8. Recalcul financier cohérent (une inscription approuvée reste `pending` si non payée)
  SELECT * INTO v_summary
  FROM public.recompute_kid_boxing_payment_summary(p_registration_id);

  -- 9. Traçabilité immuable de l'approbation (une seule entrée par transition réelle)
  INSERT INTO public.kid_boxing_status_history (
    registration_id, event_type, previous_status, new_status,
    actor_type, actor_id, note, metadata
  ) VALUES (
    p_registration_id,
    'registration_approved',
    'pending_review',
    'approved',
    'admin',
    p_actor_admin_id,
    v_clean_note,
    jsonb_build_object(
      'approved_at', v_approved_at,
      'approval_date', v_approval_date,
      'admin_email', v_verified_admin_email
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'code', 'APPROVED',
    'already_approved', false,
    'data', jsonb_build_object(
      'id', p_registration_id,
      'approved_at', v_approved_at,
      'approval_date', v_approval_date,
      'registration_status', 'approved',
      'payment_status', v_summary.payment_status,
      'paid_amount_cents', v_summary.paid_amount_cents
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_kid_boxing_registration(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_kid_boxing_registration(UUID, UUID, TEXT, TEXT) TO service_role;

-- =============================================================================
-- 9. SUPPRESSION DU SYSTÈME DOCUMENTAIRE KID BOXING
--    - Retire le statut `documents_pending` (convertit tout éventuel dossier en
--      `pending_review` avant de recréer la contrainte CHECK).
--    - Supprime la table `public.kid_boxing_documents` (table vide sans autre
--      dépendance dans Striking Camp).
--    - Supprime la politique Storage et tente le nettoyage du bucket privé vide.
-- =============================================================================
UPDATE public.kid_boxing_registrations
SET registration_status = 'pending_review'
WHERE registration_status = 'documents_pending';

DO $$
DECLARE
  v_conname TEXT;
BEGIN
  FOR v_conname IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'kid_boxing_registrations'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%documents_pending%'
  LOOP
    EXECUTE pg_catalog.format('ALTER TABLE public.kid_boxing_registrations DROP CONSTRAINT %I', v_conname);
  END LOOP;
END $$;

ALTER TABLE public.kid_boxing_registrations
  DROP CONSTRAINT IF EXISTS chk_kb_registration_status;

ALTER TABLE public.kid_boxing_registrations
  ADD CONSTRAINT chk_kb_registration_status
  CHECK (
    registration_status IN (
      'pending_review',
      'approved',
      'rejected',
      'cancelled',
      'pending_payment',
      'confirmed'
    )
  );

DROP TABLE IF EXISTS public.kid_boxing_documents;

DROP POLICY IF EXISTS "Admin read kid-boxing-documents" ON storage.objects;

-- Nettoyage du bucket vide si Supabase autorise le DELETE SQL (sinon suppression manuelle dans Storage)
DO $$
BEGIN
  DELETE FROM storage.buckets
  WHERE id = 'kid-boxing-documents'
    AND NOT EXISTS (
      SELECT 1 FROM storage.objects WHERE bucket_id = 'kid-boxing-documents'
    );
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

COMMIT;
NOTIFY pgrst, 'reload schema';
