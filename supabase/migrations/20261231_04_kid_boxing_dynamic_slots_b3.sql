-- =============================================================================
-- STRIKING CAMP — PHASE 1.4 / MIGRATION #4 (KID BOXING 100 % DYNAMIQUE — B3)
-- Fichier : 20261231_04_kid_boxing_dynamic_slots_b3.sql
-- =============================================================================
-- Objectifs :
--   1. Aligner KID BOXING sur l'architecture 100 % dynamique de `recurring_schedule_templates`
--      afin que l'administrateur puisse ouvrir/modifier/déplacer librement n'importe
--      quel jour et horaire sans jamais modifier de migration SQL.
--   2. Préserver intégralement :
--        - La colonne `slot_code` et la compatibilité totale avec les identifiants
--          historiques (`mercredi_16h00`, `samedi_15h00`).
--        - Les index existants (`idx_kb_reg_slot_code`, `uq_kb_reg_active_family_slot`).
--        - Le parcours sans justificatifs documentaires (`kid_boxing_documents` supprimée).
--        - Les règles tarifaires, échéanciers 1x/2x/3x, âges dynamiques (`kid_boxing_settings`),
--          et désactivation Stripe.
--   3. Ajouter les colonnes non destructives `template_id` et `slot_label_snapshot`
--      sur `public.kid_boxing_registrations` pour rattacher chaque dossier au template
--      réel et figer le libellé d'horaire au moment de l'inscription.
--   4. Assouplir la contrainte `kid_boxing_registrations_slot_code_check` (format sûr)
--      ET renforcer la RPC `create_kid_boxing_registration` pour valider en base que le
--      template sélectionné :
--        - Existe réellement dans `public.recurring_schedule_templates`.
--        - Est actif (`is_active = TRUE`).
--        - Correspond au type autorisé (`type = 'small_group'`).
--        - Correspond à Kid Boxing (`category = 'kid_boxing'` ou `discipline ILIKE '%kid%'`).
--        - Est disponible pour la période/saison demandée (service `small_group` actif,
--          format saison valide `AAAA/AAAA`, et capacité restante suffisante sous verrou).
-- =============================================================================

BEGIN;

-- 1. Colonnes de traçabilité dynamique (100 % non destructives)
ALTER TABLE public.kid_boxing_registrations
  ADD COLUMN IF NOT EXISTS template_id UUID NULL
    REFERENCES public.recurring_schedule_templates(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS slot_label_snapshot TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_kb_reg_template_id
  ON public.kid_boxing_registrations (template_id)
  WHERE template_id IS NOT NULL;

-- Index couvrant FK user_id (recommandation Supabase Performance Advisor 0001)
CREATE INDEX IF NOT EXISTS idx_kb_reg_user_id
  ON public.kid_boxing_registrations (user_id)
  WHERE user_id IS NOT NULL;

-- 2. Assouplissement sûr de la contrainte CHECK sur `slot_code` :
--    Continue d'accepter `mercredi_16h00` et `samedi_15h00` + tout code dynamique normalisé
--    (ex: `jeudi_17h00`, `template:<uuid>`).
ALTER TABLE public.kid_boxing_registrations
  DROP CONSTRAINT IF EXISTS kid_boxing_registrations_slot_code_check;

ALTER TABLE public.kid_boxing_registrations
  ADD CONSTRAINT kid_boxing_registrations_slot_code_check
  CHECK (slot_code ~ '^[a-z0-9_:-]{3,64}$');

-- 3. Mise à jour rétrocompatible de create_kid_boxing_registration :
--    Paramètre optionnel `p_template_id UUID DEFAULT NULL` ajouté en fin de signature
--    (tous les appels existants à 9 paramètres restent 100 % compatibles).
--    Supprime l'ancienne surcharge 9 paramètres pour éviter toute ambiguïté PostgREST.
DROP FUNCTION IF EXISTS public.create_kid_boxing_registration(
  TEXT, TEXT, INTEGER, TEXT, JSONB, JSONB, TEXT, UUID, TEXT
);

CREATE OR REPLACE FUNCTION public.create_kid_boxing_registration(
  p_formula_code TEXT,
  p_slot_code TEXT,
  p_installments_count INTEGER,
  p_payment_method TEXT,
  p_guardian JSONB,
  p_participants JSONB,
  p_access_token_hash TEXT,
  p_user_id UUID DEFAULT NULL::UUID,
  p_season TEXT DEFAULT '2026/2027'::TEXT,
  p_template_id UUID DEFAULT NULL::UUID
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
  v_clean_slot_code TEXT;
  v_resolved_template_id UUID := p_template_id;
  v_tmpl RECORD;
  v_tmpl_found BOOLEAN := FALSE;
  v_day_names TEXT[] := ARRAY['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  v_parsed_day_idx INT := NULL;
  v_parsed_start_time TIME := NULL;
  v_slot_snapshot TEXT;
  v_enrolled_participants INT := 0;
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
  -- 1. Vérification disponibilité globale du service planning collectif
  IF NOT public.is_service_active('small_group') THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'SERVICE_UNAVAILABLE',
      'message', 'Les inscriptions aux créneaux collectifs sont temporairement indisponibles.'
    );
  END IF;

  IF p_formula_code IS NULL OR TRIM(p_formula_code) = '' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_FORMULA', 'message', 'La formule Kid Boxing est obligatoire.');
  END IF;

  v_clean_slot_code := LOWER(TRIM(COALESCE(p_slot_code, '')));
  IF v_clean_slot_code = '' OR v_clean_slot_code !~ '^[a-z0-9_:-]{3,64}$' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_SLOT', 'message', 'Créneau Kid Boxing invalide.');
  END IF;

  v_season := COALESCE(NULLIF(TRIM(COALESCE(p_season, '')), ''), '2026/2027');
  IF v_season !~ '^\d{4}/\d{4}$' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_SEASON', 'message', 'La période/saison demandée est invalide.');
  END IF;

  -- 2. Résolution & validation stricte du template Kid Boxing réel dans `recurring_schedule_templates`
  --    (verrouillage FOR UPDATE sur le template pour sérialiser le contrôle de capacité)
  IF v_resolved_template_id IS NULL AND v_clean_slot_code ~ '^template:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_resolved_template_id := SUBSTRING(v_clean_slot_code FROM 10)::UUID;
  END IF;

  IF v_resolved_template_id IS NOT NULL THEN
    SELECT id, day_of_week, start_time, end_time, type, discipline, level, category, max_capacity, is_active
    INTO v_tmpl
    FROM public.recurring_schedule_templates
    WHERE id = v_resolved_template_id
    FOR UPDATE;
    v_tmpl_found := FOUND;
  ELSIF v_clean_slot_code = 'mercredi_16h00' THEN
    SELECT id, day_of_week, start_time, end_time, type, discipline, level, category, max_capacity, is_active
    INTO v_tmpl
    FROM public.recurring_schedule_templates
    WHERE day_of_week = 2
      AND type = 'small_group'
      AND (category = 'kid_boxing' OR LOWER(discipline) LIKE '%kid%')
      AND is_active = TRUE
    ORDER BY start_time ASC
    LIMIT 1
    FOR UPDATE;
    v_tmpl_found := FOUND;
  ELSIF v_clean_slot_code = 'samedi_15h00' THEN
    SELECT id, day_of_week, start_time, end_time, type, discipline, level, category, max_capacity, is_active
    INTO v_tmpl
    FROM public.recurring_schedule_templates
    WHERE day_of_week = 5
      AND type = 'small_group'
      AND (category = 'kid_boxing' OR LOWER(discipline) LIKE '%kid%')
      AND is_active = TRUE
    ORDER BY start_time ASC
    LIMIT 1
    FOR UPDATE;
    v_tmpl_found := FOUND;
  ELSIF v_clean_slot_code ~ '^(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)_\d{2}h\d{2}$' THEN
    v_parsed_day_idx := CASE SPLIT_PART(v_clean_slot_code, '_', 1)
      WHEN 'lundi' THEN 0
      WHEN 'mardi' THEN 1
      WHEN 'mercredi' THEN 2
      WHEN 'jeudi' THEN 3
      WHEN 'vendredi' THEN 4
      WHEN 'samedi' THEN 5
      WHEN 'dimanche' THEN 6
      ELSE NULL
    END;
    BEGIN
      v_parsed_start_time := REPLACE(SPLIT_PART(v_clean_slot_code, '_', 2), 'h', ':')::TIME;
    EXCEPTION WHEN OTHERS THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'INVALID_SLOT',
        'message', 'Horaire du créneau Kid Boxing invalide.'
      );
    END;

    SELECT id, day_of_week, start_time, end_time, type, discipline, level, category, max_capacity, is_active
    INTO v_tmpl
    FROM public.recurring_schedule_templates
    WHERE day_of_week = v_parsed_day_idx
      AND start_time = v_parsed_start_time
      AND type = 'small_group'
      AND (category = 'kid_boxing' OR LOWER(discipline) LIKE '%kid%')
      AND is_active = TRUE
    LIMIT 1
    FOR UPDATE;
    v_tmpl_found := FOUND;
  END IF;

  -- 2a. Le template existe-t-il réellement ? (jamais d'accès à v_tmpl.* si non assigné)
  IF NOT v_tmpl_found THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'SLOT_NOT_FOUND',
      'message', 'Le créneau Kid Boxing sélectionné est introuvable ou n''est plus ouvert dans le planning du club.'
    );
  END IF;

  -- 2b. Le template est-il actif ?
  IF v_tmpl.is_active IS NOT TRUE THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'SLOT_INACTIVE',
      'message', 'Le créneau Kid Boxing sélectionné n''est plus actif dans le planning du club.'
    );
  END IF;

  -- 2c. Le template correspond-il au type de cours autorisé ?
  IF v_tmpl.type::TEXT <> 'small_group' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_SLOT_TYPE',
      'message', 'Le créneau sélectionné ne correspond pas à un format de cours collectif Kid Boxing.'
    );
  END IF;

  -- 2d. Le template correspond-il bien à la discipline Kid Boxing ?
  IF COALESCE(v_tmpl.category, '') <> 'kid_boxing' AND LOWER(COALESCE(v_tmpl.discipline, '')) NOT LIKE '%kid%' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_SLOT_CATEGORY',
      'message', 'Le créneau sélectionné n''appartient pas au programme Kid Boxing.'
    );
  END IF;

  -- 2e. Construction du libellé figé au moment de l'inscription (ex: "Samedi · 15h00 – 16h00")
  v_slot_snapshot := pg_catalog.format(
    '%s · %s – %s',
    v_day_names[LEAST(GREATEST(v_tmpl.day_of_week + 1, 1), 7)],
    REPLACE(TO_CHAR(v_tmpl.start_time, 'HH24:MI'), ':', 'h'),
    REPLACE(TO_CHAR(v_tmpl.end_time, 'HH24:MI'), ':', 'h')
  );

  -- 3. Validations paiement, jeton & responsable légal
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

  -- 4. Validation participants + âges dynamiques (get_kid_boxing_age_settings)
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

  -- 5. Contrôle de capacité du créneau Kid Boxing pour la saison demandée (sous verrou template)
  IF v_tmpl.max_capacity IS NOT NULL AND v_tmpl.max_capacity > 0 THEN
    SELECT COALESCE(SUM(r.parents_count + r.children_count), 0)::INT
    INTO v_enrolled_participants
    FROM public.kid_boxing_registrations r
    WHERE r.season = v_season
      AND r.registration_status NOT IN ('cancelled', 'rejected')
      AND (r.template_id = v_tmpl.id OR (r.template_id IS NULL AND r.slot_code = v_clean_slot_code));

    IF (v_enrolled_participants + v_parents_count + v_children_count) > v_tmpl.max_capacity THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'SLOT_CAPACITY_REACHED',
        'message', 'Ce créneau Kid Boxing a atteint sa capacité maximale pour la saison en cours.'
      );
    END IF;
  END IF;

  -- 6. Calcul tarifaire serveur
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

  -- 7. Contrôle anti-doublon dossier actif (saison + email + créneau)
  IF EXISTS (
    SELECT 1
    FROM public.kid_boxing_registrations r
    WHERE r.season = v_season
      AND LOWER(TRIM(r.guardian_email)) = v_guardian_email
      AND (r.slot_code = v_clean_slot_code OR (r.template_id IS NOT NULL AND r.template_id = v_tmpl.id))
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
    reference, season, formula_code, slot_code, template_id, slot_label_snapshot, user_id,
    guardian_first_name, guardian_last_name, guardian_email, guardian_phone,
    guardian_address, emergency_contact_name, emergency_contact_phone,
    consent_rgpd, consent_rules,
    parents_count, children_count,
    base_amount_cents, extra_parents_amount_cents, extra_children_amount_cents, total_amount_cents,
    paid_amount_cents, payment_method, installments_count,
    registration_status, payment_status,
    access_token_hash, access_token_expires_at
  ) VALUES (
    v_ref, v_season, p_formula_code, v_clean_slot_code, v_tmpl.id, v_slot_snapshot, p_user_id,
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
      'slot_code', v_clean_slot_code,
      'template_id', v_tmpl.id,
      'slot_label_snapshot', v_slot_snapshot,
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
      'slot_code', v_clean_slot_code,
      'template_id', v_tmpl.id,
      'slot_label_snapshot', v_slot_snapshot,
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
      'message', 'Impossible d''enregistrer la demande d''inscription. Vérifiez les informations saisies ou contactez le club.'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_kid_boxing_registration(
  TEXT, TEXT, INTEGER, TEXT, JSONB, JSONB, TEXT, UUID, TEXT, UUID
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_kid_boxing_registration(
  TEXT, TEXT, INTEGER, TEXT, JSONB, JSONB, TEXT, UUID, TEXT, UUID
) TO service_role, postgres;

NOTIFY pgrst, 'reload schema';

COMMIT;
