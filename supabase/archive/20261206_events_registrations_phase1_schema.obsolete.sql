-- =============================================================================
-- STRIKING CAMP — SYSTÈME D'ÉVÉNEMENTS & RÉSERVATIONS (PHASE 1 : SCHÉMA & SÉCURITÉ)
-- Fichier : supabase/migrations/20261206_events_registrations_phase1_schema.sql
-- Statut  : PRÊT POUR RELECTURE (NE PAS EXÉCUTER SANS VALIDATION EXPLICITE)
-- =============================================================================
-- PÉRIMÈTRE STRICT PHASE 1 :
--   1. Pré-contrôles de sécurité (tables existantes, is_admin(), extension pgcrypto).
--   2. Extension additive et non-destructive de public.events
--      (inscriptions FERMÉES par défaut : registration_enabled = FALSE,
--       capacity_mode = 'unconfigured', tarifs NULL tant que non configurés).
--   3. Création des 4 tables dédiées isolées :
--      - public.event_registration_groups  (responsable / dossier d'inscription)
--      - public.event_registrations        (1 ligne = 1 participant = 1 place)
--      - public.event_payment_history      (journal financier immuable)
--      - public.event_cash_refunds         (source de vérité immuable des remboursements)
--   4. Contraintes CHECK, clés étrangères composites ON DELETE RESTRICT,
--      index anti-doublon (compatibles familles/enfants) et triggers d'intégrité.
--   5. Politiques RLS et privilèges minimaux (zéro accès direct anon/membre).
--   6. Fonctions socle sécurisées de Phase 1 :
--      - hash_event_access_token
--      - generate_event_booking_code
--      - resolve_verified_event_admin_actor (traçabilité admin & service_role)
--      - resolve_event_member_tariff        (droits réels du plan du participant)
--      - compute_event_participant_tariff   (calcul serveur strict du tarif, zéro confiance client)
--      - enforce_event_registration_member_tariff (trigger de verrouillage tarif membre)
--      - get_public_events_availability     (compteurs agrégés sans PII)
--
-- GARANTIES DE NON-RÉGRESSION :
--   - Aucune modification sur bookings, class_sessions, private_slots,
--     trial_bookings, subscriptions, plans, member_session_credits ni Stripe.
--   - Aucune modification des données existantes de public.events.
--   - Les RPC transactionnelles d'écriture (create/cancel/admin_*) seront créées
--     en Phase 2 avec REVOKE EXECUTE FROM anon sur create/access/cancel.
-- =============================================================================

BEGIN;

-- =============================================================================
-- 0. CONTRÔLES PRÉ-OPÉRATOIRES & VÉRIFICATION STRICTE DE PGCRYPTO
-- =============================================================================
-- Ne déplace ni ne réinstalle pgcrypto. Vérifie son schéma réel d'installation
-- ainsi que la présence et l'accessibilité de digest(bytea, text) et
-- gen_random_bytes(integer) dans search_path = pg_catalog, public, extensions.
DO $$
DECLARE
  v_pgcrypto_schema TEXT;
  v_digest_schema TEXT;
  v_rand_schema TEXT;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'events'
  ) THEN
    RAISE EXCEPTION 'Table public.events introuvable. Abandon de la migration Phase 1.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'plans'
  ) THEN
    RAISE EXCEPTION 'Table public.plans introuvable. Abandon de la migration Phase 1.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'subscriptions'
  ) THEN
    RAISE EXCEPTION 'Table public.subscriptions introuvable. Abandon de la migration Phase 1.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'is_admin'
  ) THEN
    RAISE EXCEPTION 'Fonction public.is_admin() introuvable. Abandon de la migration Phase 1.';
  END IF;

  -- 1. Vérifier l'installation et le schéma réel de pgcrypto (pg_extension.extnamespace)
  SELECT n.nspname
  INTO v_pgcrypto_schema
  FROM pg_extension e
  JOIN pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'pgcrypto';

  IF v_pgcrypto_schema IS NULL THEN
    RAISE EXCEPTION 'Extension pgcrypto introuvable. Veuillez activer pgcrypto avant d''exécuter la Phase 1.';
  END IF;

  -- 2. Vérifier l'emplacement réel de digest(bytea, text)
  SELECT n.nspname
  INTO v_digest_schema
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.proname = 'digest'
    AND pg_get_function_identity_arguments(p.oid) = 'bytea, text'
  ORDER BY CASE WHEN n.nspname = v_pgcrypto_schema THEN 1 ELSE 2 END
  LIMIT 1;

  IF v_digest_schema IS NULL THEN
    RAISE EXCEPTION 'Fonction pgcrypto digest(bytea, text) introuvable (schéma pgcrypto détecté : %). Abandon de la migration.', v_pgcrypto_schema;
  END IF;

  -- 3. Vérifier l'emplacement réel de gen_random_bytes(integer)
  SELECT n.nspname
  INTO v_rand_schema
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.proname = 'gen_random_bytes'
    AND pg_get_function_identity_arguments(p.oid) = 'integer'
  ORDER BY CASE WHEN n.nspname = v_pgcrypto_schema THEN 1 ELSE 2 END
  LIMIT 1;

  IF v_rand_schema IS NULL THEN
    RAISE EXCEPTION 'Fonction pgcrypto gen_random_bytes(integer) introuvable (schéma pgcrypto détecté : %). Abandon de la migration.', v_pgcrypto_schema;
  END IF;

  -- 4. Vérifier que les schémas détectés sont bien couverts par le search_path durci
  --    (pg_catalog, public, extensions) des fonctions SECURITY DEFINER
  IF v_digest_schema NOT IN ('public', 'extensions')
     OR v_rand_schema NOT IN ('public', 'extensions') THEN
    RAISE EXCEPTION 'pgcrypto est installé dans un schéma inattendu (pgcrypto: %, digest: %, gen_random_bytes: %). Adapter search_path avant exécution.',
      v_pgcrypto_schema, v_digest_schema, v_rand_schema;
  END IF;
END $$;

-- =============================================================================
-- 1. EXTENSION ADDITIVE ET NON-DESTRUCTIVE DE public.events
-- =============================================================================
-- Les événements existants conservent toutes leurs données et restent fermés aux
-- inscriptions (registration_enabled = FALSE, capacity_mode = 'unconfigured',
-- tarifs = NULL) jusqu'à configuration complète par l'administrateur.

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS registration_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS capacity_mode TEXT NOT NULL DEFAULT 'unconfigured',
  ADD COLUMN IF NOT EXISTS max_capacity INTEGER NULL,
  ADD COLUMN IF NOT EXISTS member_price_cents INTEGER NULL,
  ADD COLUMN IF NOT EXISTS external_price_cents INTEGER NULL,
  ADD COLUMN IF NOT EXISTS allow_external_registration BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS member_eligible_tiers TEXT[] NOT NULL DEFAULT ARRAY['premium_club', 'adult_monthly']::TEXT[],
  ADD COLUMN IF NOT EXISTS member_eligible_plan_codes TEXT[] NULL,
  ADD COLUMN IF NOT EXISTS registration_deadline TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS cancellation_deadline_hours INTEGER NOT NULL DEFAULT 24,
  ADD COLUMN IF NOT EXISTS max_participants_per_booking INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT NULL;

ALTER TABLE public.events
  DROP CONSTRAINT IF EXISTS chk_events_capacity_mode,
  DROP CONSTRAINT IF EXISTS chk_events_prices_non_negative,
  DROP CONSTRAINT IF EXISTS chk_events_deadlines_and_limits,
  DROP CONSTRAINT IF EXISTS chk_events_registration_ready;

ALTER TABLE public.events
  ADD CONSTRAINT chk_events_capacity_mode CHECK (
    (capacity_mode = 'limited' AND max_capacity IS NOT NULL AND max_capacity > 0)
    OR (capacity_mode IN ('unconfigured', 'unlimited') AND max_capacity IS NULL)
  ),
  ADD CONSTRAINT chk_events_prices_non_negative CHECK (
    (member_price_cents IS NULL OR member_price_cents >= 0)
    AND (external_price_cents IS NULL OR external_price_cents >= 0)
  ),
  ADD CONSTRAINT chk_events_deadlines_and_limits CHECK (
    cancellation_deadline_hours >= 0
    AND max_participants_per_booking BETWEEN 1 AND 20
  ),
  ADD CONSTRAINT chk_events_registration_ready CHECK (
    registration_enabled = FALSE
    OR (
      status = 'published'::public.event_status
      AND starts_at IS NOT NULL
      AND capacity_mode IN ('limited', 'unlimited')
      AND member_price_cents IS NOT NULL
      AND (allow_external_registration = FALSE OR external_price_cents IS NOT NULL)
    )
  );

CREATE INDEX IF NOT EXISTS idx_events_registration_open
  ON public.events (status, registration_enabled, starts_at);

-- =============================================================================
-- 2. TABLE public.event_registration_groups (RESPONSABLE / DOSSIER)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.event_registration_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_reference TEXT NOT NULL UNIQUE,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  booked_by_user_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  booker_first_name TEXT NOT NULL,
  booker_last_name TEXT NOT NULL,
  booker_email TEXT NOT NULL,
  booker_phone TEXT NOT NULL,
  group_access_token_hash TEXT NOT NULL UNIQUE,
  token_expires_at TIMESTAMPTZ NOT NULL,
  source TEXT NOT NULL DEFAULT 'public_web',
  execution_channel TEXT NOT NULL DEFAULT 'authenticated_rpc',
  request_metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  consent_contact BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_event_reg_groups_id_event UNIQUE (id, event_id),
  CONSTRAINT chk_event_reg_groups_booker_non_empty CHECK (
    LENGTH(TRIM(booker_first_name)) > 0
    AND LENGTH(TRIM(booker_last_name)) > 0
    AND LENGTH(TRIM(booker_email)) > 0
    AND LENGTH(TRIM(booker_phone)) > 0
  ),
  CONSTRAINT chk_event_reg_groups_source CHECK (
    source IN ('public_web', 'member_portal', 'admin_manual')
  ),
  CONSTRAINT chk_event_reg_groups_channel CHECK (
    execution_channel IN ('authenticated_rpc', 'service_role_server')
  )
);

CREATE INDEX IF NOT EXISTS idx_event_reg_groups_event_created
  ON public.event_registration_groups (event_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_event_reg_groups_booked_by
  ON public.event_registration_groups (booked_by_user_id, created_at DESC)
  WHERE booked_by_user_id IS NOT NULL;

-- =============================================================================
-- 3. TABLE public.event_registrations (1 LIGNE = 1 PARTICIPANT = 1 PLACE)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.event_registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_reference TEXT NOT NULL UNIQUE,
  registration_group_id UUID NOT NULL,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  booked_by_user_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  participant_user_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,

  -- Qualification & tarification figée à la réservation
  participant_type TEXT NOT NULL,
  applied_tariff_tier TEXT NOT NULL,
  applied_plan_code TEXT NULL,

  -- Identité & coordonnées (distinctes de celles du responsable, email/tél participant facultatifs)
  participant_first_name TEXT NOT NULL,
  participant_last_name TEXT NOT NULL,
  participant_email TEXT NULL,
  participant_phone TEXT NULL,
  uses_booker_contact BOOLEAN NOT NULL DEFAULT FALSE,
  effective_contact_email TEXT NOT NULL,
  effective_contact_phone TEXT NOT NULL,
  participant_birth_date DATE NULL,

  -- Statut de réservation (indépendant du paiement)
  booking_status TEXT NOT NULL DEFAULT 'confirmed',

  -- Paiement espèces V1 (paiement intégral uniquement, découplé de booking_status)
  payment_status TEXT NOT NULL DEFAULT 'pending',
  payment_method TEXT NULL,
  amount_cents INTEGER NOT NULL,
  paid_amount_cents INTEGER NOT NULL DEFAULT 0,
  paid_at TIMESTAMPTZ NULL,
  paid_recorded_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,

  -- Suivi des remboursements espèces V1 (synchronisé depuis public.event_cash_refunds)
  refund_status TEXT NOT NULL DEFAULT 'none',
  refunded_amount_cents INTEGER NOT NULL DEFAULT 0,
  refunded_at TIMESTAMPTZ NULL,
  refund_recorded_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,

  -- Émargement, sécurité jeton externe, traçabilité & notes
  attendance_status TEXT NOT NULL DEFAULT 'pending',
  access_token_hash TEXT NOT NULL UNIQUE,
  token_expires_at TIMESTAMPTZ NOT NULL,
  execution_channel TEXT NOT NULL DEFAULT 'authenticated_rpc',
  participant_notes TEXT NULL,
  admin_notes TEXT NULL,

  -- Traçabilité d'annulation
  cancelled_at TIMESTAMPTZ NULL,
  cancellation_reason TEXT NULL,
  cancelled_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  cancelled_by_role TEXT NULL,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Intégrité référentielle stricte (impossible d'associer un dossier d'un autre événement)
  CONSTRAINT fk_event_reg_group_event
    FOREIGN KEY (registration_group_id, event_id)
    REFERENCES public.event_registration_groups(id, event_id)
    ON DELETE RESTRICT,
  CONSTRAINT uq_event_reg_id_event UNIQUE (id, event_id),

  -- Validation des domaines de valeurs
  CONSTRAINT chk_event_reg_enums CHECK (
    participant_type IN ('member', 'external')
    AND applied_tariff_tier IN ('member', 'external', 'free')
    AND booking_status IN ('confirmed', 'cancelled')
    AND payment_status IN ('pending', 'paid', 'not_applicable')
    AND (payment_method IS NULL OR payment_method = 'cash')
    AND refund_status IN ('none', 'to_refund', 'refunded')
    AND attendance_status IN ('pending', 'present', 'absent')
    AND execution_channel IN ('authenticated_rpc', 'service_role_server')
    AND (
      cancelled_by_role IS NULL
      OR cancelled_by_role IN ('member_self', 'member_booker', 'external_token_via_api', 'admin', 'event_cancelled')
    )
  ),

  -- Identité et joignabilité minimales
  CONSTRAINT chk_event_reg_identity_non_empty CHECK (
    LENGTH(TRIM(participant_first_name)) > 0
    AND LENGTH(TRIM(participant_last_name)) > 0
    AND LENGTH(TRIM(effective_contact_email)) > 0
    AND LENGTH(TRIM(effective_contact_phone)) > 0
  ),

  -- Cohérence stricte entre participant_type, participant_user_id, applied_tariff_tier et applied_plan_code :
  -- Rend physiquement impossible d'attribuer le tarif 'member' sans compte membre éligible et plan vérifié.
  CONSTRAINT chk_event_reg_participant_tariff_coherence CHECK (
    (
      participant_type = 'external'
      AND applied_tariff_tier IN ('external', 'free')
      AND applied_plan_code IS NULL
    )
    OR (
      participant_type = 'member'
      AND participant_user_id IS NOT NULL
      AND (
        (applied_tariff_tier = 'member' AND applied_plan_code IS NOT NULL)
        OR (applied_tariff_tier = 'free' AND applied_plan_code IS NULL)
        OR (applied_tariff_tier = 'external' AND applied_plan_code IS NULL)
      )
    )
  ),

  -- Le tarif 'free' est réservé aux gratuités individuelles (toujours 0€ / not_applicable / sans plan)
  CONSTRAINT chk_event_reg_free_tariff_coherence CHECK (
    applied_tariff_tier <> 'free'
    OR (amount_cents = 0 AND payment_status = 'not_applicable' AND applied_plan_code IS NULL)
  ),

  -- V1 Paiement intégral en espèces uniquement :
  -- Interdit 'paid' si paid_amount_cents <> amount_cents.
  CONSTRAINT chk_event_reg_full_payment_v1 CHECK (
    (
      payment_status = 'not_applicable'
      AND amount_cents = 0
      AND paid_amount_cents = 0
      AND payment_method IS NULL
      AND paid_at IS NULL
      AND paid_recorded_by IS NULL
    )
    OR (
      payment_status = 'pending'
      AND amount_cents > 0
      AND paid_amount_cents = 0
      AND payment_method = 'cash'
      AND paid_at IS NULL
      AND paid_recorded_by IS NULL
    )
    OR (
      payment_status = 'paid'
      AND amount_cents > 0
      AND paid_amount_cents = amount_cents
      AND payment_method = 'cash'
      AND paid_at IS NOT NULL
      AND paid_recorded_by IS NOT NULL
    )
  ),

  -- V1 Remboursement intégral uniquement (sans jamais altérer payment_status = 'paid')
  CONSTRAINT chk_event_reg_full_refund_v1 CHECK (
    (
      refund_status = 'none'
      AND refunded_amount_cents = 0
      AND refunded_at IS NULL
      AND refund_recorded_by IS NULL
    )
    OR (
      refund_status = 'to_refund'
      AND payment_status = 'paid'
      AND booking_status = 'cancelled'
      AND refunded_amount_cents = 0
      AND refunded_at IS NULL
      AND refund_recorded_by IS NULL
    )
    OR (
      refund_status = 'refunded'
      AND payment_status = 'paid'
      AND booking_status = 'cancelled'
      AND paid_amount_cents > 0
      AND refunded_amount_cents = paid_amount_cents
      AND refunded_at IS NOT NULL
      AND refund_recorded_by IS NOT NULL
    )
  ),

  -- Cohérence annulation
  CONSTRAINT chk_event_reg_cancel_coherence CHECK (
    (booking_status = 'confirmed' AND cancelled_at IS NULL AND cancelled_by_role IS NULL)
    OR (booking_status = 'cancelled' AND cancelled_at IS NOT NULL AND cancelled_by_role IS NOT NULL)
  )
);

-- Index anti-doublon nominatif (compatible familles/enfants, téléphone & email partagés)
CREATE UNIQUE INDEX IF NOT EXISTS uq_event_reg_active_person
  ON public.event_registrations (
    event_id,
    LOWER(TRIM(effective_contact_email)),
    LOWER(regexp_replace(TRIM(participant_first_name), '\s+', ' ', 'g')),
    LOWER(regexp_replace(TRIM(participant_last_name), '\s+', ' ', 'g'))
  )
  WHERE booking_status = 'confirmed';

-- Index anti-doublon sur compte participant (un membre ne peut s'inscrire lui-même 2 fois)
CREATE UNIQUE INDEX IF NOT EXISTS uq_event_reg_active_participant_user
  ON public.event_registrations (event_id, participant_user_id)
  WHERE booking_status = 'confirmed' AND participant_user_id IS NOT NULL;

-- Index de performance
CREATE INDEX IF NOT EXISTS idx_event_reg_event_status
  ON public.event_registrations (event_id, booking_status);

CREATE INDEX IF NOT EXISTS idx_event_reg_group
  ON public.event_registrations (registration_group_id);

CREATE INDEX IF NOT EXISTS idx_event_reg_booked_by
  ON public.event_registrations (booked_by_user_id, created_at DESC)
  WHERE booked_by_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_event_reg_participant_user
  ON public.event_registrations (participant_user_id, created_at DESC)
  WHERE participant_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_event_reg_event_payment_refund
  ON public.event_registrations (event_id, payment_status, refund_status);

-- =============================================================================
-- 4. TABLE public.event_payment_history (HISTORIQUE FINANCIER IMMUABLE)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.event_payment_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id UUID NOT NULL,
  event_id UUID NOT NULL,
  action TEXT NOT NULL,
  previous_payment_status TEXT NOT NULL,
  new_payment_status TEXT NOT NULL,
  payment_method TEXT NULL,
  previous_amount_cents INTEGER NOT NULL DEFAULT 0,
  new_amount_cents INTEGER NOT NULL DEFAULT 0,
  recorded_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  execution_channel TEXT NOT NULL DEFAULT 'authenticated_rpc',
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT fk_event_pay_hist_reg_event
    FOREIGN KEY (registration_id, event_id)
    REFERENCES public.event_registrations(id, event_id)
    ON DELETE RESTRICT,

  CONSTRAINT chk_event_pay_hist_rules CHECK (
    action IN ('marked_paid', 'reverted_pending', 'cash_refund_recorded', 'tariff_adjusted')
    AND previous_payment_status IN ('pending', 'paid', 'not_applicable')
    AND new_payment_status IN ('pending', 'paid', 'not_applicable')
    AND (payment_method IS NULL OR payment_method = 'cash')
    AND (action = 'tariff_adjusted' OR payment_method = 'cash')
    AND previous_amount_cents >= 0
    AND new_amount_cents >= 0
    AND execution_channel IN ('authenticated_rpc', 'service_role_server')
    AND LENGTH(TRIM(reason)) >= 3
  )
);

CREATE INDEX IF NOT EXISTS idx_event_pay_hist_reg_created
  ON public.event_payment_history (registration_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_event_pay_hist_event_created
  ON public.event_payment_history (event_id, created_at DESC);

-- =============================================================================
-- 5. TABLE public.event_cash_refunds (SOURCE DE VÉRITÉ IMMUABLE REMBOURSEMENTS)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.event_cash_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id UUID NOT NULL,
  event_id UUID NOT NULL,
  refund_method TEXT NOT NULL DEFAULT 'cash',
  refund_amount_cents INTEGER NOT NULL,
  recorded_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  execution_channel TEXT NOT NULL DEFAULT 'authenticated_rpc',
  reason TEXT NOT NULL,
  refunded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Garantie physique anti-double remboursement (V1 : remboursement intégral unique)
  CONSTRAINT uq_event_cash_refunds_registration UNIQUE (registration_id),

  CONSTRAINT fk_event_cash_refunds_reg_event
    FOREIGN KEY (registration_id, event_id)
    REFERENCES public.event_registrations(id, event_id)
    ON DELETE RESTRICT,

  CONSTRAINT chk_event_cash_refunds_rules CHECK (
    refund_method = 'cash'
    AND refund_amount_cents > 0
    AND execution_channel IN ('authenticated_rpc', 'service_role_server')
    AND LENGTH(TRIM(reason)) >= 3
  )
);

CREATE INDEX IF NOT EXISTS idx_event_cash_refunds_event_date
  ON public.event_cash_refunds (event_id, refunded_at DESC);

-- =============================================================================
-- 6. TRIGGERS D'INTÉGRITÉ, D'IMMUABILITÉ ET DE SYNCHRONISATION
-- =============================================================================

-- A. Horodatage updated_at
CREATE OR REPLACE FUNCTION public.set_events_module_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_event_reg_groups_updated_at ON public.event_registration_groups;
CREATE TRIGGER trg_event_reg_groups_updated_at
  BEFORE UPDATE ON public.event_registration_groups
  FOR EACH ROW
  EXECUTE FUNCTION public.set_events_module_updated_at();

DROP TRIGGER IF EXISTS trg_event_registrations_updated_at ON public.event_registrations;
CREATE TRIGGER trg_event_registrations_updated_at
  BEFORE UPDATE ON public.event_registrations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_events_module_updated_at();

-- B. Immuabilité absolue des journaux financiers (paiements & remboursements)
CREATE OR REPLACE FUNCTION public.prevent_event_financial_history_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'Les écritures financières d''événements (%) sont strictement immuables (UPDATE/DELETE interdit).', TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_event_payment_history_mutation ON public.event_payment_history;
CREATE TRIGGER trg_prevent_event_payment_history_mutation
  BEFORE UPDATE OR DELETE ON public.event_payment_history
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_event_financial_history_mutation();

DROP TRIGGER IF EXISTS trg_prevent_event_cash_refund_mutation ON public.event_cash_refunds;
CREATE TRIGGER trg_prevent_event_cash_refund_mutation
  BEFORE UPDATE OR DELETE ON public.event_cash_refunds
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_event_financial_history_mutation();

-- C. Validation stricte avant insertion d'un remboursement espèces (V1 intégral)
CREATE OR REPLACE FUNCTION public.validate_event_cash_refund()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_reg RECORD;
BEGIN
  SELECT id, event_id, booking_status, payment_status, paid_amount_cents, refund_status
  INTO v_reg
  FROM public.event_registrations
  WHERE id = NEW.registration_id
  FOR UPDATE;

  IF v_reg IS NULL THEN
    RAISE EXCEPTION 'Réservation introuvable pour ce remboursement (%).', NEW.registration_id;
  END IF;

  IF v_reg.event_id <> NEW.event_id THEN
    RAISE EXCEPTION 'Incohérence d''événement entre la réservation et le remboursement.';
  END IF;

  IF v_reg.booking_status <> 'cancelled' THEN
    RAISE EXCEPTION 'Impossible de rembourser une réservation encore confirmée (%). La réservation doit d''abord être annulée.', NEW.registration_id;
  END IF;

  IF v_reg.payment_status <> 'paid' OR v_reg.paid_amount_cents <= 0 THEN
    RAISE EXCEPTION 'Impossible de rembourser une réservation qui n''a pas été encaissée en espèces.';
  END IF;

  IF v_reg.refund_status = 'refunded' THEN
    RAISE EXCEPTION 'Cette réservation a déjà fait l''objet d''un remboursement espèces.';
  END IF;

  IF NEW.refund_amount_cents <> v_reg.paid_amount_cents THEN
    RAISE EXCEPTION 'En V1, le remboursement espèces doit être strictement intégral (attendu: % cents, reçu: % cents).',
      v_reg.paid_amount_cents, NEW.refund_amount_cents;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_event_cash_refund ON public.event_cash_refunds;
CREATE TRIGGER trg_validate_event_cash_refund
  BEFORE INSERT ON public.event_cash_refunds
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_event_cash_refund();

-- D. Synchronisation automatique atomique event_cash_refunds -> event_registrations
--    (Ne modifie jamais payment_status, paid_amount_cents ni paid_at)
CREATE OR REPLACE FUNCTION public.sync_event_cash_refund_to_registration()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  UPDATE public.event_registrations
  SET refund_status = 'refunded',
      refunded_amount_cents = NEW.refund_amount_cents,
      refunded_at = NEW.refunded_at,
      refund_recorded_by = NEW.recorded_by,
      updated_at = NOW()
  WHERE id = NEW.registration_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_event_cash_refund ON public.event_cash_refunds;
CREATE TRIGGER trg_sync_event_cash_refund
  AFTER INSERT ON public.event_cash_refunds
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_event_cash_refund_to_registration();

-- =============================================================================
-- 7. PRIVILÈGES DE TABLES & POLITIQUES ROW LEVEL SECURITY (RLS)
-- =============================================================================
-- Sécurité stricte :
--   - anon          : AUCUN accès direct sur les 4 tables d'inscriptions/paiements.
--   - authenticated : SELECT uniquement, filtré par RLS sur public.is_admin() = true.
--                     Les membres non-admin lisent uniquement via la RPC Phase 2
--                     get_my_event_registrations() (masquant admin_notes et hash).
--                     AUCUNE écriture directe autorisée hors RPC SECURITY DEFINER.
--   - service_role  : accès serveur complet (clé strictement côté serveur Next.js).

-- A. Révocation totale préalable
REVOKE ALL ON TABLE public.event_registration_groups FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.event_registrations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.event_payment_history FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.event_cash_refunds FROM PUBLIC, anon, authenticated;

-- B. Privilèges minimaux
GRANT SELECT ON TABLE public.event_registration_groups TO authenticated;
GRANT SELECT ON TABLE public.event_registrations TO authenticated;
GRANT SELECT ON TABLE public.event_payment_history TO authenticated;
GRANT SELECT ON TABLE public.event_cash_refunds TO authenticated;

GRANT ALL ON TABLE public.event_registration_groups TO service_role;
GRANT ALL ON TABLE public.event_registrations TO service_role;
GRANT ALL ON TABLE public.event_payment_history TO service_role;
GRANT ALL ON TABLE public.event_cash_refunds TO service_role;

-- C. Activation RLS
ALTER TABLE public.event_registration_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_payment_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_cash_refunds ENABLE ROW LEVEL SECURITY;

-- D. Politiques RLS (lecture directe strictement limitée aux administrateurs)
DROP POLICY IF EXISTS "Admin read event_registration_groups" ON public.event_registration_groups;
CREATE POLICY "Admin read event_registration_groups"
  ON public.event_registration_groups
  FOR SELECT
  TO authenticated
  USING (public.is_admin() = true);

DROP POLICY IF EXISTS "Admin read event_registrations" ON public.event_registrations;
CREATE POLICY "Admin read event_registrations"
  ON public.event_registrations
  FOR SELECT
  TO authenticated
  USING (public.is_admin() = true);

DROP POLICY IF EXISTS "Admin read event_payment_history" ON public.event_payment_history;
CREATE POLICY "Admin read event_payment_history"
  ON public.event_payment_history
  FOR SELECT
  TO authenticated
  USING (public.is_admin() = true);

DROP POLICY IF EXISTS "Admin read event_cash_refunds" ON public.event_cash_refunds;
CREATE POLICY "Admin read event_cash_refunds"
  ON public.event_cash_refunds
  FOR SELECT
  TO authenticated
  USING (public.is_admin() = true);

-- =============================================================================
-- 8. FONCTIONS SOCLE SÉCURISÉES (PHASE 1)
-- =============================================================================

-- A. Hachage SHA-256 des jetons d'accès externes (aucun jeton en clair stocké)
--    Utilise explicitement digest(bytea, text) via convert_to(..., 'UTF8') pour éviter
--    toute ambiguïté de surcharge entre schémas pgcrypto (extensions ou public).
CREATE OR REPLACE FUNCTION public.hash_event_access_token(p_raw_token TEXT)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
BEGIN
  IF p_raw_token IS NULL OR LENGTH(TRIM(p_raw_token)) < 16 THEN
    RETURN NULL;
  END IF;
  RETURN encode(digest(convert_to(TRIM(p_raw_token), 'UTF8'), 'sha256'), 'hex');
END;
$$;

REVOKE ALL ON FUNCTION public.hash_event_access_token(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hash_event_access_token(TEXT) TO service_role;

-- B. Générateur de référence lisible unique (12 caractères hex = 48 bits d'entropie)
--    Exemple : EVT-202612-A8F3K29C4D1E / DOS-202612-9H2M4P1B7E0A
--    Inclut une vérification anti-collision sur les contraintes UNIQUE existantes.
--    (En Phase 2, les RPC d'insertion incluront également un rattrapage unique_violation
--     pour couvrir toute collision concurrente.)
CREATE OR REPLACE FUNCTION public.generate_event_booking_code(p_prefix TEXT)
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
  v_clean_prefix TEXT;
  v_ym TEXT;
  v_rand TEXT;
  v_candidate TEXT;
  v_attempt INTEGER := 0;
  v_exists BOOLEAN := FALSE;
BEGIN
  v_clean_prefix := UPPER(REGEXP_REPLACE(COALESCE(p_prefix, 'EVT'), '[^A-Z]', '', 'g'));
  IF LENGTH(v_clean_prefix) = 0 THEN
    v_clean_prefix := 'EVT';
  END IF;
  v_ym := TO_CHAR(NOW() AT TIME ZONE 'Europe/Paris', 'YYYYMM');

  LOOP
    v_attempt := v_attempt + 1;
    -- 6 octets cryptographiques -> 12 caractères hexadécimaux majuscules
    v_rand := UPPER(encode(gen_random_bytes(6), 'hex'));
    v_candidate := v_clean_prefix || '-' || v_ym || '-' || v_rand;

    IF v_clean_prefix = 'DOS' THEN
      SELECT EXISTS (
        SELECT 1 FROM public.event_registration_groups WHERE group_reference = v_candidate
      ) INTO v_exists;
    ELSE
      SELECT EXISTS (
        SELECT 1 FROM public.event_registrations WHERE booking_reference = v_candidate
      ) INTO v_exists;
    END IF;

    IF NOT v_exists THEN
      RETURN v_candidate;
    END IF;

    IF v_attempt >= 10 THEN
      RAISE EXCEPTION 'Impossible de générer une référence unique (%) après % tentatives.', v_clean_prefix, v_attempt;
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.generate_event_booking_code(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_event_booking_code(TEXT) TO service_role;

-- C. Résolution et vérification stricte de l'acteur administrateur
--    Garantit une traçabilité réelle (admin_id + execution_channel) même lors d'un
--    appel serveur via service_role : aucun appel admin anonyme n'est accepté.
CREATE OR REPLACE FUNCTION public.resolve_verified_event_admin_actor(
  p_actor_admin_id UUID DEFAULT NULL
)
RETURNS TABLE (
  admin_id UUID,
  execution_channel TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_auth_uid UUID;
  v_jwt_role TEXT;
  v_db_role TEXT;
BEGIN
  v_auth_uid := auth.uid();

  -- Cas 1 : Session utilisateur authentifiée (ignore tout p_actor_admin_id externe)
  IF v_auth_uid IS NOT NULL THEN
    IF public.is_admin() THEN
      RETURN QUERY SELECT v_auth_uid, 'authenticated_rpc'::TEXT;
      RETURN;
    END IF;
    RETURN;
  END IF;

  -- Cas 2 : Appel serveur via service_role — exige un p_actor_admin_id réel et ADMIN en BDD
  BEGIN
    v_jwt_role := COALESCE(auth.jwt()->>'role', '');
  EXCEPTION
    WHEN OTHERS THEN
      v_jwt_role := '';
  END;

  IF (v_jwt_role = 'service_role' OR current_user IN ('service_role', 'postgres'))
     AND p_actor_admin_id IS NOT NULL THEN
    SELECT UPPER(COALESCE(u.raw_app_meta_data->>'role', ''))
    INTO v_db_role
    FROM auth.users u
    WHERE u.id = p_actor_admin_id;

    IF v_db_role = 'ADMIN' THEN
      RETURN QUERY SELECT p_actor_admin_id, 'service_role_server'::TEXT;
      RETURN;
    END IF;
  END IF;

  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_verified_event_admin_actor(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_verified_event_admin_actor(UUID) TO service_role;

-- D. Vérification réelle des droits du plan d'un participant pour le tarif membre
--    - Toujours évaluée sur participant_user_id (jamais sur booked_by_user_id).
--    - Préserve les abonnements historiques : ne filtre PAS sur plans.is_active
--      (un plan retiré de la vente reste valide pour un adhérent déjà abonné dont
--      l'abonnement est actif, commencé et non expiré).
--    - Se fonde strictement sur le statut réel de l'abonnement (active, started_at <= NOW,
--      ends_at NULL ou >= NOW) et les droits physiques réels du plan (non digital,
--      non gratuit, non pack de crédits, commitment non nul, allows_small_group ou
--      allows_private, et tier/code éligible sur l'événement).
CREATE OR REPLACE FUNCTION public.resolve_event_member_tariff(
  p_participant_user_id UUID,
  p_event_id UUID
)
RETURNS TABLE (
  is_eligible BOOLEAN,
  applied_plan_code TEXT,
  applied_tier TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_event RECORD;
  v_plan RECORD;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  IF p_participant_user_id IS NULL OR p_event_id IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  SELECT id, member_eligible_tiers, member_eligible_plan_codes
  INTO v_event
  FROM public.events
  WHERE id = p_event_id;

  IF v_event IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  SELECT p.code, p.tier
  INTO v_plan
  FROM public.subscriptions s
  JOIN public.plans p ON p.id = s.plan_id
  WHERE s.user_id = p_participant_user_id
    AND s.status = 'active'
    AND s.started_at IS NOT NULL
    AND s.started_at <= v_now
    AND (s.ends_at IS NULL OR s.ends_at >= v_now)
    AND COALESCE(p.is_digital_plan, FALSE) = FALSE
    AND COALESCE(p.tier, '') NOT IN ('free', 'credit_pack', 'premium_digital')
    AND p.commitment IS NOT NULL
    AND (COALESCE(p.allows_small_group, FALSE) = TRUE OR COALESCE(p.allows_private, FALSE) = TRUE)
    AND (
      CASE
        WHEN v_event.member_eligible_plan_codes IS NOT NULL
             AND COALESCE(array_length(v_event.member_eligible_plan_codes, 1), 0) > 0
          THEN LOWER(COALESCE(p.code, '')) = ANY(
            SELECT LOWER(c) FROM unnest(v_event.member_eligible_plan_codes) AS c
          )
        ELSE COALESCE(p.tier, '') = ANY(COALESCE(v_event.member_eligible_tiers, ARRAY[]::TEXT[]))
      END
    )
  ORDER BY
    CASE WHEN p.tier = 'premium_club' THEN 1 ELSE 2 END ASC,
    s.started_at DESC
  LIMIT 1;

  IF v_plan IS NOT NULL AND v_plan.code IS NOT NULL THEN
    RETURN QUERY SELECT TRUE, v_plan.code::TEXT, v_plan.tier::TEXT;
    RETURN;
  END IF;

  RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_event_member_tariff(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_event_member_tariff(UUID, UUID) TO service_role;

-- D2. Calcul serveur obligatoire et déterministe du tarif d'un participant (contrat Phase 2)
--     Utilisé par les RPC d'inscription publique, membre et administrateur :
--     - Ne fait jamais confiance au client pour applied_tariff_tier ou applied_plan_code.
--     - Évalue toujours à partir de p_participant_user_id (jamais booked_by_user_id).
--     - Si p_require_member_tariff = TRUE et que le participant n'est pas éligible,
--       retourne is_member_eligible = FALSE afin que la RPC refuse la réservation.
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
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_event RECORD;
  v_elig RECORD;
  v_amount INTEGER;
BEGIN
  SELECT id, member_price_cents, external_price_cents
  INTO v_event
  FROM public.events
  WHERE id = p_event_id;

  IF v_event IS NULL THEN
    RAISE EXCEPTION 'Événement introuvable (%).', p_event_id;
  END IF;

  IF p_participant_user_id IS NOT NULL THEN
    SELECT r.is_eligible, r.applied_plan_code
    INTO v_elig
    FROM public.resolve_event_member_tariff(p_participant_user_id, p_event_id) r;
  END IF;

  IF COALESCE(v_elig.is_eligible, FALSE) = TRUE AND v_elig.applied_plan_code IS NOT NULL THEN
    IF v_event.member_price_cents IS NULL THEN
      RAISE EXCEPTION 'Tarif membre non configuré pour cet événement (%).', p_event_id;
    END IF;
    v_amount := v_event.member_price_cents;
    RETURN QUERY SELECT
      'member'::TEXT,
      'member'::TEXT,
      v_elig.applied_plan_code::TEXT,
      v_amount,
      CASE WHEN v_amount = 0 THEN 'not_applicable'::TEXT ELSE 'pending'::TEXT END,
      CASE WHEN v_amount = 0 THEN NULL::TEXT ELSE 'cash'::TEXT END,
      TRUE;
    RETURN;
  END IF;

  IF v_event.external_price_cents IS NULL THEN
    RAISE EXCEPTION 'Tarif externe non configuré pour cet événement (%).', p_event_id;
  END IF;

  v_amount := v_event.external_price_cents;
  RETURN QUERY SELECT
    'external'::TEXT,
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

-- D3. Verrou trigger PostgreSQL : sécurisation obligatoire du tarif membre en base
--     Garantit qu'aucune insertion ni aucun basculement vers applied_tariff_tier = 'member'
--     ne peut contourner resolve_event_member_tariff(participant_user_id, event_id),
--     falsifier applied_plan_code ou hériter des droits du responsable (booked_by_user_id).
--     Ne re-vérifie PAS les mises à jour ultérieures de paiement, présence, notes ou annulation
--     afin de préserver le tarif figé même si l'abonnement expire après la réservation.
CREATE OR REPLACE FUNCTION public.enforce_event_registration_member_tariff()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_elig RECORD;
  v_event_member_price INTEGER;
  v_should_validate BOOLEAN := FALSE;
BEGIN
  IF NEW.applied_tariff_tier = 'member' THEN
    IF TG_OP = 'INSERT' THEN
      v_should_validate := TRUE;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.applied_tariff_tier IS DISTINCT FROM OLD.applied_tariff_tier
         OR NEW.participant_user_id IS DISTINCT FROM OLD.participant_user_id
         OR NEW.applied_plan_code IS DISTINCT FROM OLD.applied_plan_code
         OR NEW.event_id IS DISTINCT FROM OLD.event_id THEN
        v_should_validate := TRUE;
      END IF;
    END IF;
  END IF;

  IF v_should_validate THEN
    IF NEW.participant_user_id IS NULL THEN
      RAISE EXCEPTION 'Tarif membre refusé : un participant sans compte membre ne peut pas bénéficier du tarif membre.';
    END IF;

    SELECT r.is_eligible, r.applied_plan_code
    INTO v_elig
    FROM public.resolve_event_member_tariff(NEW.participant_user_id, NEW.event_id) r;

    IF NOT COALESCE(v_elig.is_eligible, FALSE) OR v_elig.applied_plan_code IS NULL THEN
      RAISE EXCEPTION 'Tarif membre refusé : le participant (%) ne dispose d''aucun abonnement club actif éligible pour cet événement.',
        NEW.participant_user_id;
    END IF;

    SELECT e.member_price_cents
    INTO v_event_member_price
    FROM public.events e
    WHERE e.id = NEW.event_id;

    IF v_event_member_price IS NULL THEN
      RAISE EXCEPTION 'Tarif membre non configuré pour cet événement (%).', NEW.event_id;
    END IF;

    -- Impose strictement la qualification et le plan vérifiés côté serveur
    -- (ignore toute valeur applied_plan_code potentiellement fournie par un appelant)
    NEW.participant_type := 'member';
    NEW.applied_plan_code := v_elig.applied_plan_code;

    IF (TG_OP = 'INSERT' OR NEW.applied_tariff_tier IS DISTINCT FROM OLD.applied_tariff_tier)
       AND NEW.amount_cents <> v_event_member_price THEN
      RAISE EXCEPTION 'Incohérence de montant : le tarif membre officiel est de % cents (reçu : % cents).',
        v_event_member_price, NEW.amount_cents;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_event_reg_member_tariff ON public.event_registrations;
CREATE TRIGGER trg_enforce_event_reg_member_tariff
  BEFORE INSERT OR UPDATE ON public.event_registrations
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_event_registration_member_tariff();

-- E. Disponibilité publique agrégée des événements (ZÉRO coordonnée personnelle exposée)
--    Applique la fermeture logique en temps réel sur registration_deadline et starts_at.
CREATE OR REPLACE FUNCTION public.get_public_events_availability(
  p_event_ids UUID[] DEFAULT NULL
)
RETURNS TABLE (
  event_id UUID,
  capacity_mode TEXT,
  max_capacity INTEGER,
  confirmed_count INTEGER,
  remaining_spots INTEGER,
  is_full BOOLEAN,
  registration_open BOOLEAN,
  allow_external_registration BOOLEAN,
  registration_deadline TIMESTAMPTZ,
  member_price_cents INTEGER,
  external_price_cents INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
BEGIN
  RETURN QUERY
  WITH counts AS (
    SELECT r.event_id, COUNT(*)::INTEGER AS cnt
    FROM public.event_registrations r
    WHERE r.booking_status = 'confirmed'
      AND (p_event_ids IS NULL OR r.event_id = ANY(p_event_ids))
    GROUP BY r.event_id
  )
  SELECT
    e.id AS event_id,
    e.capacity_mode,
    e.max_capacity,
    COALESCE(c.cnt, 0)::INTEGER AS confirmed_count,
    CASE
      WHEN e.capacity_mode = 'limited' AND e.max_capacity IS NOT NULL
        THEN GREATEST(e.max_capacity - COALESCE(c.cnt, 0), 0)::INTEGER
      ELSE NULL::INTEGER
    END AS remaining_spots,
    CASE
      WHEN e.capacity_mode = 'limited' AND e.max_capacity IS NOT NULL
        THEN (COALESCE(c.cnt, 0) >= e.max_capacity)
      ELSE FALSE
    END AS is_full,
    (
      e.status = 'published'::public.event_status
      AND e.registration_enabled = TRUE
      AND e.starts_at IS NOT NULL
      AND e.starts_at > v_now
      AND (e.registration_deadline IS NULL OR v_now <= e.registration_deadline)
      AND e.capacity_mode IN ('limited', 'unlimited')
      AND e.member_price_cents IS NOT NULL
      AND (e.allow_external_registration = FALSE OR e.external_price_cents IS NOT NULL)
      AND (
        e.capacity_mode = 'unlimited'
        OR (e.max_capacity IS NOT NULL AND COALESCE(c.cnt, 0) < e.max_capacity)
      )
    ) AS registration_open,
    e.allow_external_registration,
    e.registration_deadline,
    e.member_price_cents,
    e.external_price_cents
  FROM public.events e
  LEFT JOIN counts c ON c.event_id = e.id
  WHERE e.status IN ('published'::public.event_status, 'completed'::public.event_status)
    AND (p_event_ids IS NULL OR e.id = ANY(p_event_ids));
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_events_availability(UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_events_availability(UUID[]) TO anon, authenticated, service_role;

-- Révocation des fonctions trigger (non appelables directement via RPC PostgREST)
REVOKE ALL ON FUNCTION public.set_events_module_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_event_financial_history_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_event_cash_refund() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_event_cash_refund_to_registration() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_event_registration_member_tariff() FROM PUBLIC, anon, authenticated;

COMMIT;
