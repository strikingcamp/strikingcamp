-- =============================================================================
-- STRIKING CAMP — KID BOXING (PARENT & KID BOXING) — SAISON 2026/2027
-- Migration 1/2 : Schéma familial, échéanciers, documents privés, sécurité & RLS
-- Fichier : supabase/migrations/20261226_kid_boxing_family_schema.sql
-- =============================================================================
-- GARANTIES DE NON-RÉGRESSION :
--   - ZÉRO modification sur profiles, plans, subscriptions, class_sessions,
--     bookings, membership_requests, trial_bookings, member_session_credits,
--     events, event_registrations* ou admin_audit_logs.
--   - Tables 100 % isolées (préfixe kid_boxing_* + stripe_webhook_events).
--   - Fonctionnement actuel SANS Stripe (colonnes Stripe et stripe_webhook_events
--     conservées uniquement pour réactivation future sans refonte du schéma).
--   - Bucket Supabase Storage privé `kid-boxing-documents` (public = FALSE).
--   - RLS fail-closed activée sur les 6 tables (zéro accès anon / membre).
--   - Historique strictement immuable sans conflit avec les clés étrangères.
--
-- RÉVERSIBILITÉ (ordre inverse si rollback nécessaire avant ouverture commerciale) :
--   DROP TABLE IF EXISTS public.kid_boxing_status_history;
--   DROP TABLE IF EXISTS public.kid_boxing_documents;
--   DROP TABLE IF EXISTS public.kid_boxing_installments;
--   DROP TABLE IF EXISTS public.kid_boxing_participants;
--   DROP TABLE IF EXISTS public.kid_boxing_registrations;
--   DROP TABLE IF EXISTS public.stripe_webhook_events;
-- =============================================================================

BEGIN;

-- =============================================================================
-- 1. TABLE PRINCIPALE : public.kid_boxing_registrations (1 ligne = 1 famille)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.kid_boxing_registrations (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  reference TEXT NOT NULL UNIQUE,
  season TEXT NOT NULL DEFAULT '2026/2027',
  formula_code TEXT NOT NULL CHECK (formula_code IN ('parent_child', 'child_only', 'family_pack')),
  slot_code TEXT NOT NULL CHECK (slot_code IN ('mercredi_16h00', 'samedi_15h00')),
  user_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,

  -- Coordonnées du responsable légal
  guardian_first_name TEXT NOT NULL CHECK (LENGTH(TRIM(guardian_first_name)) >= 2),
  guardian_last_name TEXT NOT NULL CHECK (LENGTH(TRIM(guardian_last_name)) >= 2),
  guardian_email TEXT NOT NULL CHECK (LENGTH(TRIM(guardian_email)) >= 5),
  guardian_phone TEXT NOT NULL CHECK (LENGTH(TRIM(guardian_phone)) >= 8),
  guardian_address TEXT NULL,
  emergency_contact_name TEXT NULL,
  emergency_contact_phone TEXT NULL,
  consent_rgpd BOOLEAN NOT NULL DEFAULT FALSE,
  consent_rules BOOLEAN NOT NULL DEFAULT FALSE,

  -- Composition & montants figés côté serveur (centimes entiers)
  parents_count INTEGER NOT NULL CHECK (parents_count >= 0 AND parents_count <= 4),
  children_count INTEGER NOT NULL CHECK (children_count >= 1 AND children_count <= 8),
  base_amount_cents INTEGER NOT NULL CHECK (base_amount_cents > 0),
  extra_parents_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (extra_parents_amount_cents >= 0),
  extra_children_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (extra_children_amount_cents >= 0),
  total_amount_cents INTEGER NOT NULL CHECK (total_amount_cents > 0),
  paid_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (paid_amount_cents >= 0),

  -- Mode de paiement & échéancier
  -- Note : stripe_card conservé uniquement pour réactivation future ; bloqué à la création via RPC.
  payment_method TEXT NOT NULL DEFAULT 'manual_pending'
    CHECK (payment_method IN ('manual_pending', 'on_site_cash', 'bank_transfer', 'check', 'stripe_card')),
  installments_count INTEGER NOT NULL CHECK (installments_count IN (1, 2, 3)),

  -- Identifiants Stripe uniquement (conservés pour réactivation ultérieure — aucune donnée carte)
  stripe_customer_id TEXT NULL,
  stripe_schedule_id TEXT NULL,

  -- Statuts STRICTEMENT SÉPARÉS :
  --   registration_status = cycle de validation administrative du dossier
  --   payment_status      = état financier des échéances (indépendant de l'approbation)
  registration_status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (
      registration_status IN (
        'pending_review',
        'documents_pending',
        'approved',
        'rejected',
        'cancelled',
        'pending_payment',
        'confirmed'
      )
    ),
  payment_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (payment_status IN ('pending', 'partially_paid', 'paid', 'failed', 'overdue', 'cancelled')),

  -- Jeton haché pour accès sécurisé au dossier sans compte
  access_token_hash TEXT NOT NULL UNIQUE CHECK (LENGTH(TRIM(access_token_hash)) >= 32),
  access_token_expires_at TIMESTAMPTZ NOT NULL,

  admin_notes TEXT NULL,
  cancelled_at TIMESTAMPTZ NULL,
  cancellation_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Cohérence stricte des formules & du Pack Famille (2 parents + 3 enfants exactement)
  CONSTRAINT chk_kb_formula_composition CHECK (
    (formula_code = 'parent_child' AND parents_count >= 1 AND children_count >= 1)
    OR (formula_code = 'child_only' AND parents_count = 0 AND children_count >= 1)
    OR (
      formula_code = 'family_pack'
      AND parents_count = 2
      AND children_count = 3
      AND base_amount_cents = 99900
      AND extra_parents_amount_cents = 0
      AND extra_children_amount_cents = 0
      AND total_amount_cents = 99900
    )
  ),
  CONSTRAINT chk_kb_total_sum CHECK (
    total_amount_cents = base_amount_cents + extra_parents_amount_cents + extra_children_amount_cents
  ),
  CONSTRAINT chk_kb_paid_le_total CHECK (
    paid_amount_cents <= total_amount_cents
  ),
  CONSTRAINT chk_kb_consents_required CHECK (
    consent_rgpd = TRUE AND consent_rules = TRUE
  )
);

CREATE INDEX IF NOT EXISTS idx_kb_reg_season_status
  ON public.kid_boxing_registrations (season, registration_status, payment_status);
CREATE INDEX IF NOT EXISTS idx_kb_reg_slot_code
  ON public.kid_boxing_registrations (season, slot_code);
CREATE INDEX IF NOT EXISTS idx_kb_reg_created_at
  ON public.kid_boxing_registrations (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_kb_reg_stripe_customer
  ON public.kid_boxing_registrations (stripe_customer_id)
  WHERE stripe_customer_id IS NOT NULL;

-- Protection anti-doublon : 1 seule inscription active par responsable / saison / créneau
CREATE UNIQUE INDEX IF NOT EXISTS uq_kb_reg_active_family_slot
  ON public.kid_boxing_registrations (season, LOWER(TRIM(guardian_email)), slot_code)
  WHERE registration_status NOT IN ('cancelled', 'rejected');

-- =============================================================================
-- 2. TABLE DES PARTICIPANTS : public.kid_boxing_participants (parents & enfants)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.kid_boxing_participants (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  registration_id UUID NOT NULL REFERENCES public.kid_boxing_registrations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('parent', 'child')),
  first_name TEXT NOT NULL CHECK (LENGTH(TRIM(first_name)) >= 2),
  last_name TEXT NOT NULL CHECK (LENGTH(TRIM(last_name)) >= 2),
  birth_date DATE NOT NULL CHECK (birth_date >= DATE '1920-01-01'),
  medical_notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_kb_participants_reg_id
  ON public.kid_boxing_participants (registration_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_kb_participant_in_family
  ON public.kid_boxing_participants (
    registration_id,
    role,
    LOWER(TRIM(first_name)),
    LOWER(TRIM(last_name)),
    birth_date
  );

-- Trigger de validation métier des participants (date non future + limites d'âge)
--   - Enfant (role = 'child')  : 4 à 17 ans révolus (couvre Kid Boxing 5-13 ans + fratries mineures)
--   - Parent (role = 'parent') : 18 à 100 ans révolus
CREATE OR REPLACE FUNCTION public.validate_kid_boxing_participant()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_today DATE := (NOW() AT TIME ZONE 'Europe/Paris')::DATE;
  v_age_years INTEGER;
BEGIN
  IF NEW.first_name IS NULL OR LENGTH(TRIM(NEW.first_name)) < 2 THEN
    RAISE EXCEPTION 'INVALID_PARTICIPANT_NAME: Le prénom du participant doit contenir au moins 2 caractères.';
  END IF;

  IF NEW.last_name IS NULL OR LENGTH(TRIM(NEW.last_name)) < 2 THEN
    RAISE EXCEPTION 'INVALID_PARTICIPANT_NAME: Le nom du participant doit contenir au moins 2 caractères.';
  END IF;

  IF NEW.birth_date IS NULL OR NEW.birth_date < DATE '1920-01-01' OR NEW.birth_date > v_today THEN
    RAISE EXCEPTION 'INVALID_PARTICIPANT_BIRTHDATE: La date de naissance du participant est invalide ou future.';
  END IF;

  v_age_years := EXTRACT(YEAR FROM AGE(v_today, NEW.birth_date))::INTEGER;

  IF NEW.role = 'child' THEN
    IF v_age_years < 4 OR v_age_years > 17 THEN
      RAISE EXCEPTION 'INVALID_CHILD_AGE: Un enfant inscrit en Kid Boxing doit avoir entre 4 et 17 ans révolus (âge calculé : % ans).', v_age_years;
    END IF;
  ELSIF NEW.role = 'parent' THEN
    IF v_age_years < 18 OR v_age_years > 100 THEN
      RAISE EXCEPTION 'INVALID_PARENT_AGE: Un parent pratiquant doit être majeur (18 à 100 ans, âge calculé : % ans).', v_age_years;
    END IF;
  END IF;

  NEW.first_name := TRIM(NEW.first_name);
  NEW.last_name := TRIM(NEW.last_name);
  NEW.medical_notes := NULLIF(TRIM(COALESCE(NEW.medical_notes, '')), '');

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_kid_boxing_participant() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_kb_participants_validate ON public.kid_boxing_participants;
CREATE TRIGGER trg_kb_participants_validate
  BEFORE INSERT OR UPDATE ON public.kid_boxing_participants
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_kid_boxing_participant();

-- =============================================================================
-- 3. TABLE DES ÉCHÉANCES : public.kid_boxing_installments (1, 2 ou 3 fois)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.kid_boxing_installments (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  registration_id UUID NOT NULL REFERENCES public.kid_boxing_registrations(id) ON DELETE CASCADE,
  installment_number INTEGER NOT NULL CHECK (installment_number BETWEEN 1 AND 3),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  due_date DATE NOT NULL,
  paid_at TIMESTAMPTZ NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'failed', 'overdue', 'cancelled')),
  payment_method TEXT NULL
    CHECK (payment_method IS NULL OR payment_method IN ('stripe_card', 'on_site_cash', 'bank_transfer', 'check')),
  payment_reference TEXT NULL,
  payment_note TEXT NULL,
  stripe_checkout_session_id TEXT NULL,
  stripe_payment_intent_id TEXT NULL,
  stripe_invoice_id TEXT NULL,
  failure_reason TEXT NULL,
  recorded_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  recorded_by_email TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_kb_installment_number UNIQUE (registration_id, installment_number),
  CONSTRAINT chk_kb_installment_paid_at CHECK (
    (status = 'paid' AND paid_at IS NOT NULL)
    OR (status <> 'paid')
  ),
  CONSTRAINT chk_kb_installment_paid_method CHECK (
    (status = 'paid' AND payment_method IS NOT NULL)
    OR (status <> 'paid')
  )
);

CREATE INDEX IF NOT EXISTS idx_kb_installments_reg_id
  ON public.kid_boxing_installments (registration_id, installment_number);
CREATE INDEX IF NOT EXISTS idx_kb_installments_status_due
  ON public.kid_boxing_installments (status, due_date);
CREATE UNIQUE INDEX IF NOT EXISTS uq_kb_installments_stripe_session
  ON public.kid_boxing_installments (stripe_checkout_session_id)
  WHERE stripe_checkout_session_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_kb_installments_stripe_pi
  ON public.kid_boxing_installments (stripe_payment_intent_id)
  WHERE stripe_payment_intent_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_kb_installments_stripe_invoice
  ON public.kid_boxing_installments (stripe_invoice_id)
  WHERE stripe_invoice_id IS NOT NULL;

-- Trigger de garde d'intégrité des échéances :
--   - Interdit la modification de registration_id, installment_number ou amount_cents après création.
--   - Interdit toute modification incohérente d'une échéance déjà payée (statut, montant, date, méthode).
--   - Interdit la réouverture ou le passage en échec d'une échéance annulée (`cancelled` est terminal).
CREATE OR REPLACE FUNCTION public.guard_kid_boxing_installment_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.registration_id IS DISTINCT FROM OLD.registration_id
     OR NEW.installment_number IS DISTINCT FROM OLD.installment_number
     OR NEW.amount_cents IS DISTINCT FROM OLD.amount_cents THEN
    RAISE EXCEPTION 'INSTALLMENT_IMMUTABLE_FIELDS: Le dossier, le numéro et le montant d''une échéance ne peuvent pas être modifiés.';
  END IF;

  IF OLD.status = 'paid' THEN
    IF NEW.status IS DISTINCT FROM 'paid'
       OR NEW.paid_at IS DISTINCT FROM OLD.paid_at
       OR NEW.payment_method IS DISTINCT FROM OLD.payment_method THEN
      RAISE EXCEPTION 'INSTALLMENT_ALREADY_PAID: Une échéance déjà payée ne peut pas changer de statut, de date ou de moyen de paiement.';
    END IF;
  END IF;

  IF OLD.status = 'cancelled' AND NEW.status IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION 'INSTALLMENT_CANCELLED_IMMUTABLE: Une échéance annulée ne peut plus changer de statut (transition cancelled -> % interdite).', NEW.status;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_kid_boxing_installment_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_kb_installments_guard ON public.kid_boxing_installments;
CREATE TRIGGER trg_kb_installments_guard
  BEFORE UPDATE ON public.kid_boxing_installments
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_kid_boxing_installment_mutation();

-- =============================================================================
-- 4. TABLE DES DOCUMENTS PRIVÉS : public.kid_boxing_documents
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.kid_boxing_documents (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  registration_id UUID NOT NULL REFERENCES public.kid_boxing_registrations(id) ON DELETE CASCADE,
  participant_id UUID NULL REFERENCES public.kid_boxing_participants(id) ON DELETE SET NULL,
  document_type TEXT NOT NULL
    CHECK (document_type IN ('medical_certificate', 'health_questionnaire', 'parental_authorization', 'insurance', 'identity', 'other')),
  storage_path TEXT NOT NULL UNIQUE,
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL
    CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 10485760),
  validation_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (validation_status IN ('pending', 'approved', 'rejected')),
  rejection_reason TEXT NULL,
  reviewed_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_kb_documents_reg_id
  ON public.kid_boxing_documents (registration_id, uploaded_at DESC);

-- =============================================================================
-- 5. JOURNAL IMMUABLE D'HISTORIQUE : public.kid_boxing_status_history
--    - ZÉRO conflit avec les triggers d'immuabilité :
--        * registration_id : ON DELETE RESTRICT (interdit la suppression physique
--          d'un dossier possédant un historique ; impose l'annulation logique).
--        * installment_id  : ON DELETE RESTRICT (interdit la suppression physique
--          d'une échéance référencée dans l'historique).
--        * actor_id        : snapshot UUID sans FK ON DELETE SET NULL afin que la
--          suppression d'un compte auth.users ne déclenche jamais d'UPDATE bloqué.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.kid_boxing_status_history (
  id UUID PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  registration_id UUID NOT NULL REFERENCES public.kid_boxing_registrations(id) ON DELETE RESTRICT,
  installment_id UUID NULL REFERENCES public.kid_boxing_installments(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL,
  previous_status TEXT NULL,
  new_status TEXT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('system', 'stripe_webhook', 'admin', 'guardian')),
  actor_id UUID NULL,
  note TEXT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_kb_history_reg_id
  ON public.kid_boxing_status_history (registration_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_kid_boxing_history_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'L''historique Kid Boxing est strictement immuable (UPDATE/DELETE/TRUNCATE interdits).';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_kid_boxing_history_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_kb_history_immutable ON public.kid_boxing_status_history;
CREATE TRIGGER trg_kb_history_immutable
  BEFORE UPDATE OR DELETE ON public.kid_boxing_status_history
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_kid_boxing_history_mutation();

DROP TRIGGER IF EXISTS trg_kb_history_no_truncate ON public.kid_boxing_status_history;
CREATE TRIGGER trg_kb_history_no_truncate
  BEFORE TRUNCATE ON public.kid_boxing_status_history
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.prevent_kid_boxing_history_mutation();

-- =============================================================================
-- 6. IDEMPOTENCE DES WEBHOOKS STRIPE : public.stripe_webhook_events
--    (Table autonome conservée pour une réactivation ultérieure de Stripe)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.stripe_webhook_events (
  stripe_event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  domain TEXT NOT NULL DEFAULT 'kid_boxing',
  status TEXT NOT NULL DEFAULT 'processed' CHECK (status IN ('processing', 'processed', 'ignored', 'failed')),
  error_message TEXT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stripe_webhook_events_processed_at
  ON public.stripe_webhook_events (processed_at DESC);

-- =============================================================================
-- 7. TRIGGER UPDATED_AT
-- =============================================================================
CREATE OR REPLACE FUNCTION public.set_kid_boxing_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_kid_boxing_updated_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_kb_reg_updated_at ON public.kid_boxing_registrations;
CREATE TRIGGER trg_kb_reg_updated_at
  BEFORE UPDATE ON public.kid_boxing_registrations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_kid_boxing_updated_at();

DROP TRIGGER IF EXISTS trg_kb_installments_updated_at ON public.kid_boxing_installments;
CREATE TRIGGER trg_kb_installments_updated_at
  BEFORE UPDATE ON public.kid_boxing_installments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_kid_boxing_updated_at();

-- =============================================================================
-- 8. ROW LEVEL SECURITY (FAIL-CLOSED : ZÉRO ACCÈS ANON, ADMIN READ + SERVICE_ROLE)
-- =============================================================================
ALTER TABLE public.kid_boxing_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kid_boxing_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kid_boxing_installments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kid_boxing_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kid_boxing_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stripe_webhook_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.kid_boxing_registrations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.kid_boxing_participants FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.kid_boxing_installments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.kid_boxing_documents FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.kid_boxing_status_history FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.stripe_webhook_events FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.kid_boxing_registrations TO service_role;
GRANT ALL ON TABLE public.kid_boxing_participants TO service_role;
GRANT ALL ON TABLE public.kid_boxing_installments TO service_role;
GRANT ALL ON TABLE public.kid_boxing_documents TO service_role;
GRANT ALL ON TABLE public.kid_boxing_status_history TO service_role;
GRANT ALL ON TABLE public.stripe_webhook_events TO service_role;

-- Lecture admin sécurisée (toutes les écritures passent par service_role / RPC)
GRANT SELECT ON TABLE public.kid_boxing_registrations TO authenticated;
GRANT SELECT ON TABLE public.kid_boxing_participants TO authenticated;
GRANT SELECT ON TABLE public.kid_boxing_installments TO authenticated;
GRANT SELECT ON TABLE public.kid_boxing_documents TO authenticated;
GRANT SELECT ON TABLE public.kid_boxing_status_history TO authenticated;

DROP POLICY IF EXISTS "Admin read kid_boxing_registrations" ON public.kid_boxing_registrations;
CREATE POLICY "Admin read kid_boxing_registrations"
  ON public.kid_boxing_registrations FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admin read kid_boxing_participants" ON public.kid_boxing_participants;
CREATE POLICY "Admin read kid_boxing_participants"
  ON public.kid_boxing_participants FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admin read kid_boxing_installments" ON public.kid_boxing_installments;
CREATE POLICY "Admin read kid_boxing_installments"
  ON public.kid_boxing_installments FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admin read kid_boxing_documents" ON public.kid_boxing_documents;
CREATE POLICY "Admin read kid_boxing_documents"
  ON public.kid_boxing_documents FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admin read kid_boxing_status_history" ON public.kid_boxing_status_history;
CREATE POLICY "Admin read kid_boxing_status_history"
  ON public.kid_boxing_status_history FOR SELECT TO authenticated
  USING (public.is_admin());

-- =============================================================================
-- 9. BUCKET SUPABASE STORAGE PRIVÉ : kid-boxing-documents
--    (Zéro accès public — lecture admin par URL signée temporaire uniquement)
-- =============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'kid-boxing-documents',
  'kid-boxing-documents',
  FALSE,
  10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = FALSE,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

-- Politique Storage : lecture réservée aux admins authentifiés (uploads gérés via service_role serveur)
DROP POLICY IF EXISTS "Admin read kid-boxing-documents" ON storage.objects;
CREATE POLICY "Admin read kid-boxing-documents"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'kid-boxing-documents' AND public.is_admin());

COMMIT;
