-- =============================================================================
-- STRIKING CAMP — SYSTÈME D'ÉVÉNEMENTS & RÉSERVATIONS (PHASE 2 : MOTEUR RPC)
-- Fichier : supabase/migrations/20261207_events_registrations_phase2_rpcs.sql
-- Statut  : PRÊT POUR AUDIT & VALIDATION (NE PAS EXÉCUTER SANS AUTORISATION)
-- =============================================================================
-- PRÉREQUIS PHASE 1 INSTALLÉE :
--   - Tables : event_registration_settings, event_registration_groups,
--              event_registrations, event_payment_history, event_cash_refunds
--   - Enum   : public.event_status ('draft', 'published', 'completed', 'cancelled')
--   - Socle  : is_events_service_active(), is_active_verified_event_admin_id(),
--              resolve_verified_event_admin_actor(), resolve_event_member_tariff(),
--              compute_event_participant_tariff(), generate_event_booking_code(),
--              hash_event_access_token(), get_public_events_availability()
--
-- PÉRIMÈTRE STRICT PHASE 2 (18 FONCTIONS = 1 RPC RATE-LIMIT + 2 TRIGGERS DURCIS + 15 RPC MÉTIER) :
--   1. Pré-contrôles de présence de la Phase 1, de public.event_status et de auth.users.
--   2. Table & RPC de rate-limiting persistant en BDD (Vercel-safe, sans Map mémoire) :
--      - public.event_api_rate_limits (RLS strict, service_role uniquement)
--      - public.check_event_api_rate_limit() (RPC 1)
--   3. Durcissement des 2 triggers d'annulation Phase 1 (priorité absolue et
--      irréversibilité de l'annulation d'événement) :
--      - public.validate_event_registration_settings()
--      - public.sync_event_status_to_registration_settings()
--   4. 15 RPC métier transactionnelles sécurisées (RPC 2 à RPC 16 ;
--      REVOKE ALL FROM PUBLIC, anon, authenticated ; GRANT EXECUTE TO service_role) :
--      [Public / Membre via API Routes]
--      - create_event_registrations              (individuelle 1 pers. OU groupe N pers.)
--      - get_event_registration_access           (consultation par jeton dossier/billet)
--      - cancel_event_registration               (annulation individuelle membre/jeton)
--      - cancel_event_registration_group         (annulation groupe entier)
--      - get_my_event_registrations              (consultation espace membre)
--      [Administration via API Routes]
--      - admin_upsert_event_registration_settings (configuration & anti-baisse capacité)
--      - admin_get_event_registrations_overview   (participants, KPIs, finances, historique)
--      - admin_create_event_registrations         (ajout manuel + encaissement immédiat optionnel)
--      - admin_link_event_registration_member     (rattachement membre SANS recalcul tarifaire)
--      - admin_update_event_registration          (émargement, notes, coordonnées)
--      - admin_record_event_cash_payment          (espèces intégral + correction avant annulation)
--      - admin_cancel_event_registration          (annulation individuelle admin)
--      - admin_cancel_event_registration_group    (annulation groupe admin)
--      - admin_record_event_cash_refund           (remboursement espèces intégral + historique)
--      - admin_cancel_event                       (annulation globale prioritaire d'un événement)
--
-- GARANTIES DE NON-RÉGRESSION :
--   - ZÉRO modification sur bookings, class_sessions, private_slots, trial_bookings,
--     subscriptions, plans, member_session_credits, public.is_service_active(TEXT),
--     Stripe ou tout autre module de réservation des cours.
--   - Ordre de verrouillage uniforme anti-deadlock sur toutes les RPC touchant la
--     capacité ou l'état de l'événement :
--       1) public.events (FOR UPDATE)
--       2) public.event_registration_settings (FOR UPDATE)
--       3) public.event_registrations (ORDER BY id ASC FOR UPDATE)
--     (Les 4 RPC mono-ligne sur une inscription existante ne verrouillent que la
--      ligne cible dans event_registrations, sans jamais modifier event_id.)
-- =============================================================================

BEGIN;

-- =============================================================================
-- 0. CONTRÔLES PRÉ-OPÉRATOIRES PHASE 1 & DÉPENDANCES
-- =============================================================================
DO $$
DECLARE
  v_pgcrypto_schema TEXT;
  v_missing_tables INTEGER := 0;
  v_missing_funcs INTEGER := 0;
BEGIN
  -- 0.1 Vérifier la présence des 5 tables Phase 1
  SELECT 5 - COUNT(*)
  INTO v_missing_tables
  FROM information_schema.tables
  WHERE table_schema = 'public'
    AND table_name IN (
      'event_registration_settings',
      'event_registration_groups',
      'event_registrations',
      'event_payment_history',
      'event_cash_refunds'
    );

  IF v_missing_tables > 0 THEN
    RAISE EXCEPTION 'Phase 1 incomplète : % table(s) d''événements manquante(s). Abandon Phase 2.', v_missing_tables;
  END IF;

  -- 0.1b Vérifier les colonnes attendues sur public.events utilisées par les RPC Phase 2
  IF (
    SELECT COUNT(*)
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'events'
      AND column_name IN ('id', 'title', 'slug', 'status', 'starts_at', 'location', 'date_display', 'time_display', 'updated_at')
  ) < 9 THEN
    RAISE EXCEPTION 'Colonnes attendues manquantes sur public.events pour la Phase 2. Abandon.';
  END IF;

  -- 0.1c Vérifier la présence des colonnes de contrôle sur auth.users (deleted_at, banned_until)
  IF (
    SELECT COUNT(*)
    FROM information_schema.columns
    WHERE table_schema = 'auth'
      AND table_name = 'users'
      AND column_name IN ('id', 'deleted_at', 'banned_until')
  ) < 3 THEN
    RAISE EXCEPTION 'Colonnes attendues manquantes sur auth.users (id, deleted_at, banned_until). Abandon Phase 2.';
  END IF;

  -- 0.2 Vérifier que public.event_status contient les 4 valeurs attendues (draft, published, completed, cancelled)
  IF (
    SELECT COUNT(DISTINCT e.enumlabel)
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    JOIN pg_enum e ON e.enumtypid = t.oid
    WHERE n.nspname = 'public'
      AND t.typname = 'event_status'
      AND e.enumlabel IN ('draft', 'published', 'completed', 'cancelled')
  ) < 4 THEN
    RAISE EXCEPTION 'Type enum public.event_status incomplet (valeurs attendues : draft, published, completed, cancelled). Abandon Phase 2.';
  END IF;

  -- 0.3 Vérifier la présence des fonctions socle Phase 1
  SELECT 8 - COUNT(*)
  INTO v_missing_funcs
  FROM (
    VALUES
      (to_regprocedure('public.is_events_service_active()')),
      (to_regprocedure('public.is_active_verified_event_admin_id(uuid)')),
      (to_regprocedure('public.resolve_verified_event_admin_actor(uuid)')),
      (to_regprocedure('public.resolve_event_member_tariff(uuid, uuid)')),
      (to_regprocedure('public.compute_event_participant_tariff(uuid, uuid)')),
      (to_regprocedure('public.generate_event_booking_code(text)')),
      (to_regprocedure('public.hash_event_access_token(text)')),
      (to_regprocedure('public.get_public_events_availability(uuid[])'))
  ) AS req(oid)
  WHERE req.oid IS NOT NULL;

  IF v_missing_funcs > 0 THEN
    RAISE EXCEPTION 'Phase 1 incomplète : % fonction(s) socle manquante(s). Abandon Phase 2.', v_missing_funcs;
  END IF;

  -- 0.4 Vérifier pgcrypto dans public ou extensions
  SELECT n.nspname
  INTO v_pgcrypto_schema
  FROM pg_extension e
  JOIN pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'pgcrypto';

  IF v_pgcrypto_schema IS NULL OR v_pgcrypto_schema NOT IN ('public', 'extensions') THEN
    RAISE EXCEPTION 'Extension pgcrypto absente ou hors schéma pris en charge (%). Abandon Phase 2.', v_pgcrypto_schema;
  END IF;
END $$;

-- =============================================================================
-- 1. RATE-LIMITING PERSISTANT EN BASE DE DONNÉES (VERCEL-SAFE)
-- =============================================================================
-- Stocke uniquement des empreintes SHA-256 (zéro IP ou email en clair).
CREATE TABLE IF NOT EXISTS public.event_api_rate_limits (
  key_hash TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attempt_count INTEGER NOT NULL DEFAULT 1,
  blocked_until TIMESTAMPTZ NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_event_rate_limit_values CHECK (
    LENGTH(TRIM(key_hash)) >= 32
    AND LENGTH(TRIM(scope)) > 0
    AND attempt_count >= 0
  )
);

CREATE INDEX IF NOT EXISTS idx_event_rate_limits_updated_at
  ON public.event_api_rate_limits (updated_at);

REVOKE ALL ON TABLE public.event_api_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.event_api_rate_limits TO service_role;
ALTER TABLE public.event_api_rate_limits ENABLE ROW LEVEL SECURITY;

-- RPC 1 : Contrôle atomique persistant du rate-limit (service_role uniquement)
CREATE OR REPLACE FUNCTION public.check_event_api_rate_limit(
  p_scope TEXT,
  p_key_hash TEXT,
  p_max_attempts INTEGER DEFAULT 10,
  p_window_seconds INTEGER DEFAULT 600,
  p_block_seconds INTEGER DEFAULT 900
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_clean_scope TEXT := pg_catalog.btrim(COALESCE(p_scope, ''));
  v_clean_key TEXT := pg_catalog.btrim(COALESCE(p_key_hash, ''));
  v_window INTERVAL;
  v_block INTERVAL;
  v_row RECORD;
  v_retry_after INTEGER := 0;
BEGIN
  IF pg_catalog.length(v_clean_scope) = 0 OR pg_catalog.length(v_clean_key) < 32 THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'remaining', 0,
      'retry_after_seconds', 60,
      'error', 'INVALID_RATE_LIMIT_KEY'
    );
  END IF;

  IF p_max_attempts IS NULL OR p_max_attempts < 1 THEN
    p_max_attempts := 1;
  END IF;
  IF p_window_seconds IS NULL OR p_window_seconds < 10 THEN
    p_window_seconds := 60;
  END IF;
  IF p_block_seconds IS NULL OR p_block_seconds < p_window_seconds THEN
    p_block_seconds := p_window_seconds;
  END IF;

  v_window := pg_catalog.make_interval(secs => p_window_seconds);
  v_block := pg_catalog.make_interval(secs => p_block_seconds);

  -- Purge opportuniste bornée et sans blocage concurrent (IMP-1 : SKIP LOCKED)
  DELETE FROM public.event_api_rate_limits
  WHERE key_hash IN (
    SELECT key_hash
    FROM public.event_api_rate_limits
    WHERE updated_at < v_now - INTERVAL '24 hours'
      AND (blocked_until IS NULL OR blocked_until < v_now)
    LIMIT 50
    FOR UPDATE SKIP LOCKED
  );

  -- Insertion ou verrouillage atomique de la clé
  INSERT INTO public.event_api_rate_limits (
    key_hash, scope, window_started_at, attempt_count, blocked_until, updated_at
  )
  VALUES (
    v_clean_key, v_clean_scope, v_now, 0, NULL, v_now
  )
  ON CONFLICT (key_hash) DO NOTHING;

  SELECT *
  INTO v_row
  FROM public.event_api_rate_limits
  WHERE key_hash = v_clean_key
  FOR UPDATE;

  -- 1. Blocage actif en cours
  IF v_row.blocked_until IS NOT NULL AND v_row.blocked_until > v_now THEN
    v_retry_after := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_row.blocked_until - v_now)))::INTEGER);
    UPDATE public.event_api_rate_limits
    SET updated_at = v_now
    WHERE key_hash = v_clean_key;

    RETURN jsonb_build_object(
      'allowed', false,
      'remaining', 0,
      'retry_after_seconds', v_retry_after
    );
  END IF;

  -- 2. Fenêtre expirée (ou blocage expiré) : réinitialisation à 1 tentative
  IF v_row.window_started_at + v_window <= v_now
     OR (v_row.blocked_until IS NOT NULL AND v_row.blocked_until <= v_now) THEN
    UPDATE public.event_api_rate_limits
    SET scope = v_clean_scope,
        window_started_at = v_now,
        attempt_count = 1,
        blocked_until = NULL,
        updated_at = v_now
    WHERE key_hash = v_clean_key;

    RETURN jsonb_build_object(
      'allowed', true,
      'remaining', GREATEST(p_max_attempts - 1, 0),
      'retry_after_seconds', 0
    );
  END IF;

  -- 3. Incrément dans la fenêtre active
  IF v_row.attempt_count + 1 > p_max_attempts THEN
    UPDATE public.event_api_rate_limits
    SET attempt_count = v_row.attempt_count + 1,
        blocked_until = v_now + v_block,
        updated_at = v_now
    WHERE key_hash = v_clean_key;

    RETURN jsonb_build_object(
      'allowed', false,
      'remaining', 0,
      'retry_after_seconds', p_block_seconds
    );
  END IF;

  UPDATE public.event_api_rate_limits
  SET attempt_count = v_row.attempt_count + 1,
      updated_at = v_now
  WHERE key_hash = v_clean_key;

  RETURN jsonb_build_object(
    'allowed', true,
    'remaining', GREATEST(p_max_attempts - (v_row.attempt_count + 1), 0),
    'retry_after_seconds', 0
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_event_api_rate_limit(TEXT, TEXT, INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_event_api_rate_limit(TEXT, TEXT, INTEGER, INTEGER, INTEGER) TO service_role;

-- =============================================================================
-- 2. DURCISSEMENT DES TRIGGERS D'ANNULATION PHASE 1 (PRIORITÉ ABSOLUE)
-- =============================================================================
-- Garantit qu'une fois un événement annulé (public.events.status = 'cancelled' OU
-- public.event_registration_settings.cancelled_at IS NOT NULL) :
--   - les inscriptions ne peuvent JAMAIS être réactivées ;
--   - le statut 'cancelled' ne peut JAMAIS être annulé ou republié ;
--   - cancelled_at ne peut JAMAIS être remis à NULL ou modifié.

CREATE OR REPLACE FUNCTION public.validate_event_registration_settings()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_event RECORD;
BEGIN
  SELECT e.id, e.status, e.starts_at
  INTO v_event
  FROM public.events e
  WHERE e.id = NEW.event_id;

  IF v_event IS NULL THEN
    RAISE EXCEPTION 'Événement introuvable (%) pour event_registration_settings.', NEW.event_id;
  END IF;

  -- Irréversibilité stricte d'une annulation déjà enregistrée
  IF TG_OP = 'UPDATE' AND OLD.cancelled_at IS NOT NULL THEN
    IF NEW.cancelled_at IS NULL OR NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at THEN
      RAISE EXCEPTION 'EVENT_CANCELLED_IMMUTABLE: un événement annulé ne peut pas être réactivé ni voir sa date d''annulation modifiée.';
    END IF;
    IF NEW.registration_enabled = TRUE THEN
      RAISE EXCEPTION 'EVENT_CANCELLED_IMMUTABLE: impossible de réactiver les inscriptions sur un événement annulé.';
    END IF;
    NEW.registration_enabled := FALSE;
  END IF;

  -- Priorité absolue du statut 'cancelled' de public.events
  IF v_event.status = 'cancelled'::public.event_status THEN
    IF NEW.registration_enabled = TRUE THEN
      RAISE EXCEPTION 'EVENT_CANCELLED_IMMUTABLE: impossible d''activer les inscriptions sur un événement annulé.';
    END IF;
    NEW.registration_enabled := FALSE;
    NEW.cancelled_at := COALESCE(NEW.cancelled_at, NOW());
  END IF;

  -- Fermeture automatique si l'événement n'est pas publié ou est marqué annulé
  IF v_event.status <> 'published'::public.event_status OR NEW.cancelled_at IS NOT NULL THEN
    NEW.registration_enabled := FALSE;
  END IF;

  -- L'ouverture publique exige une date de début renseignée
  IF NEW.registration_enabled = TRUE AND v_event.starts_at IS NULL THEN
    RAISE EXCEPTION 'Impossible d''activer les inscriptions publiques sans starts_at défini sur l''événement (%).', NEW.event_id;
  END IF;

  -- Cohérence chronologique de la date limite d'inscription
  IF NEW.registration_deadline IS NOT NULL
     AND v_event.starts_at IS NOT NULL
     AND NEW.registration_deadline > v_event.starts_at THEN
    RAISE EXCEPTION 'La date limite d''inscription (%) ne peut pas être postérieure au début de l''événement (%).',
      NEW.registration_deadline, v_event.starts_at;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_event_status_to_registration_settings()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_settings RECORD;
BEGIN
  -- 1. Un événement au statut 'cancelled' ne peut JAMAIS sortir de ce statut
  IF TG_OP = 'UPDATE'
     AND OLD.status = 'cancelled'::public.event_status
     AND NEW.status <> 'cancelled'::public.event_status THEN
    RAISE EXCEPTION 'EVENT_CANCELLED_IMMUTABLE: un événement annulé ne peut jamais être republié ou réactivé.';
  END IF;

  SELECT s.event_id, s.registration_enabled, s.registration_deadline, s.cancelled_at
  INTO v_settings
  FROM public.event_registration_settings s
  WHERE s.event_id = NEW.id;

  -- 2. [BLOC-1] Empêcher toute sortie de 'cancelled' si event_registration_settings porte déjà un cancelled_at
  IF v_settings IS NOT NULL
     AND v_settings.cancelled_at IS NOT NULL
     AND NEW.status <> 'cancelled'::public.event_status THEN
    RAISE EXCEPTION 'EVENT_CANCELLED_IMMUTABLE: cet événement comporte une annulation enregistrée et ne peut pas passer au statut %.', NEW.status;
  END IF;

  -- 3. [BLOC-1] Passage à 'cancelled' : refuse tout UPDATE CMS direct si des réservations confirmées
  --    existent encore (admin_cancel_event() pose d'abord cancelled_at avant de basculer events.status)
  IF NEW.status = 'cancelled'::public.event_status THEN
    IF (v_settings IS NULL OR v_settings.cancelled_at IS NULL)
       AND EXISTS (
         SELECT 1
         FROM public.event_registrations r
         WHERE r.event_id = NEW.id
           AND r.booking_status = 'confirmed'
       ) THEN
      RAISE EXCEPTION 'USE_ADMIN_CANCEL_EVENT: utilisez la procédure admin_cancel_event() pour annuler un événement comportant des réservations confirmées.';
    END IF;

    IF v_settings IS NOT NULL AND (v_settings.registration_enabled = TRUE OR v_settings.cancelled_at IS NULL) THEN
      UPDATE public.event_registration_settings
      SET registration_enabled = FALSE,
          cancelled_at = COALESCE(cancelled_at, NOW()),
          updated_at = NOW()
      WHERE event_id = NEW.id;
    END IF;
    RETURN NEW;
  END IF;

  -- 4. Dépublication / archivage / perte de starts_at : fermeture automatique (jamais réactivation)
  IF NEW.status <> 'published'::public.event_status OR NEW.starts_at IS NULL THEN
    IF v_settings IS NOT NULL AND v_settings.registration_enabled = TRUE THEN
      UPDATE public.event_registration_settings
      SET registration_enabled = FALSE,
          updated_at = NOW()
      WHERE event_id = NEW.id
        AND registration_enabled = TRUE;
    END IF;
  END IF;

  -- 5. Cohérence starts_at >= registration_deadline
  IF NEW.starts_at IS NOT NULL
     AND v_settings IS NOT NULL
     AND v_settings.registration_deadline IS NOT NULL
     AND v_settings.registration_deadline > NEW.starts_at THEN
    RAISE EXCEPTION 'Impossible de fixer starts_at (%) avant la date limite d''inscription configurée (%). Adaptez d''abord registration_deadline.',
      NEW.starts_at, v_settings.registration_deadline;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_event_registration_settings() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_event_status_to_registration_settings() FROM PUBLIC, anon, authenticated;

-- =============================================================================
-- 3. RPC PUBLIQUES / MEMBRES (EXÉCUTABLES UNIQUEMENT VIA API ROUTES / service_role)
-- =============================================================================

-- RPC 2 : Création atomique d'une réservation individuelle (1 participant) ou de groupe (N participants)
--   - Verrouille events -> event_registration_settings (FOR UPDATE).
--   - Vérifie la capacité du lot entier (confirmed + N <= max_capacity) avant toute insertion.
--   - Applique le tarif membre EXCLUSIVEMENT au participant dont is_self = true avec
--     p_booked_by_user_id vérifié côté serveur ; les autres participants du groupe sont
--     tarifés en externe tant que leur identité n'est pas vérifiée.
--   - Tout-ou-rien atomique (savepoint englobant dossier + N participants).
--   - Retourne les jetons bruts UNE SEULE FOIS (seuls les hash SHA-256 sont stockés).
CREATE OR REPLACE FUNCTION public.create_event_registrations(
  p_event_id UUID,
  p_source TEXT,
  p_booked_by_user_id UUID DEFAULT NULL,
  p_booker JSONB DEFAULT '{}'::JSONB,
  p_participants JSONB DEFAULT '[]'::JSONB,
  p_request_metadata JSONB DEFAULT '{}'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, extensions, public, auth, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_event RECORD;
  v_settings RECORD;
  v_confirmed_count INTEGER := 0;
  v_participants_count INTEGER := 0;
  v_self_count INTEGER := 0;

  v_booker_first TEXT;
  v_booker_last TEXT;
  v_booker_email TEXT;
  v_booker_phone TEXT;
  v_consent_contact BOOLEAN;
  v_clean_source TEXT;
  v_token_expires_at TIMESTAMPTZ;

  v_group_id UUID;
  v_group_ref TEXT;
  v_group_raw_token TEXT;
  v_group_token_hash TEXT;

  v_item JSONB;
  v_idx INTEGER := 0;
  v_is_self BOOLEAN;
  v_part_user_id UUID;
  v_part_first TEXT;
  v_part_last TEXT;
  v_part_email TEXT;
  v_part_phone TEXT;
  v_uses_booker_contact BOOLEAN;
  v_eff_email TEXT;
  v_eff_phone TEXT;
  v_birth_date DATE;
  v_part_notes TEXT;
  v_tariff RECORD;

  v_reg_id UUID;
  v_reg_ref TEXT;
  v_part_raw_token TEXT;
  v_part_token_hash TEXT;
  v_attempt INTEGER;

  v_created_registrations JSONB := '[]'::JSONB;
  v_total_amount_cents INTEGER := 0;
  v_constraint TEXT;
  v_err_msg TEXT;
BEGIN
  -- 1. Validation des paramètres d'entrée
  IF p_event_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_EVENT_ID', 'message', 'Identifiant d''événement manquant.');
  END IF;

  v_clean_source := pg_catalog.btrim(COALESCE(p_source, 'public_web'));
  IF v_clean_source NOT IN ('public_web', 'member_portal') THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_SOURCE', 'message', 'Source d''inscription invalide.');
  END IF;

  IF v_clean_source = 'member_portal' AND p_booked_by_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'message', 'Une session membre authentifiée est requise.');
  END IF;

  IF p_booked_by_user_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM auth.users u
      WHERE u.id = p_booked_by_user_id
        AND u.deleted_at IS NULL
        AND (u.banned_until IS NULL OR u.banned_until <= v_now)
    ) THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_BOOKER_ACCOUNT', 'message', 'Compte membre introuvable, suspendu ou inactif.');
    END IF;
  END IF;

  IF p_booker IS NULL OR jsonb_typeof(p_booker) <> 'object' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_BOOKER', 'message', 'Les coordonnées du responsable sont invalides.');
  END IF;

  IF p_request_metadata IS NOT NULL AND jsonb_typeof(p_request_metadata) <> 'object' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_METADATA', 'message', 'Les métadonnées de requête sont invalides.');
  END IF;

  IF p_participants IS NULL OR jsonb_typeof(p_participants) <> 'array' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_PARTICIPANTS', 'message', 'La liste des participants est invalide.');
  END IF;

  v_participants_count := jsonb_array_length(p_participants);
  IF v_participants_count < 1 OR v_participants_count > 20 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_PARTICIPANTS_COUNT', 'message', 'Le nombre de participants doit être compris entre 1 et 20.');
  END IF;

  v_booker_first := pg_catalog.btrim(COALESCE(p_booker->>'first_name', ''));
  v_booker_last := pg_catalog.btrim(COALESCE(p_booker->>'last_name', ''));
  v_booker_email := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_booker->>'email', '')));
  v_booker_phone := pg_catalog.btrim(COALESCE(p_booker->>'phone', ''));
  BEGIN
    v_consent_contact := COALESCE((p_booker->>'consent_contact')::BOOLEAN, FALSE);
  EXCEPTION
    WHEN invalid_text_representation THEN
      RETURN jsonb_build_object('success', false, 'code', 'CONSENT_REQUIRED', 'message', 'Valeur de consentement invalide.');
  END;

  IF pg_catalog.length(v_booker_first) = 0 OR pg_catalog.length(v_booker_last) = 0 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_BOOKER_NAME', 'message', 'Le prénom et le nom du responsable sont obligatoires.');
  END IF;

  IF pg_catalog.length(v_booker_email) = 0 OR POSITION('@' IN v_booker_email) <= 1 OR v_booker_email ~ '\s' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_BOOKER_EMAIL', 'message', 'L''adresse e-mail du responsable est invalide.');
  END IF;

  IF pg_catalog.length(v_booker_phone) < 6 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_BOOKER_PHONE', 'message', 'Le numéro de téléphone du responsable est invalide.');
  END IF;

  IF NOT v_consent_contact THEN
    RETURN jsonb_build_object('success', false, 'code', 'CONSENT_REQUIRED', 'message', 'Veuillez accepter d''être contacté concernant cette inscription.');
  END IF;

  -- 2. Contrôle fail-closed du module Événements
  IF NOT public.is_events_service_active() THEN
    RETURN jsonb_build_object('success', false, 'code', 'EVENTS_SERVICE_DISABLED', 'message', 'Le module événements est temporairement désactivé.');
  END IF;

  -- 3. Verrouillage hiérarchique anti-deadlock : 1) public.events -> 2) event_registration_settings
  SELECT e.id, e.title, e.slug, e.status, e.starts_at
  INTO v_event
  FROM public.events e
  WHERE e.id = p_event_id
  FOR UPDATE;

  IF v_event IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'EVENT_NOT_FOUND', 'message', 'Événement introuvable.');
  END IF;

  IF v_event.status = 'cancelled'::public.event_status THEN
    RETURN jsonb_build_object('success', false, 'code', 'EVENT_CANCELLED', 'message', 'Cet événement a été annulé.');
  END IF;

  IF v_event.status <> 'published'::public.event_status THEN
    RETURN jsonb_build_object('success', false, 'code', 'EVENT_NOT_PUBLISHED', 'message', 'Cet événement n''est pas ouvert aux inscriptions.');
  END IF;

  SELECT s.*
  INTO v_settings
  FROM public.event_registration_settings s
  WHERE s.event_id = p_event_id
  FOR UPDATE;

  IF v_settings IS NULL OR v_settings.capacity_mode NOT IN ('limited', 'unlimited') THEN
    RETURN jsonb_build_object('success', false, 'code', 'EVENT_NOT_CONFIGURED', 'message', 'Les inscriptions ne sont pas encore configurées pour cet événement.');
  END IF;

  IF v_settings.cancelled_at IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'EVENT_CANCELLED', 'message', 'Cet événement a été annulé.');
  END IF;

  IF NOT v_settings.registration_enabled THEN
    RETURN jsonb_build_object('success', false, 'code', 'REGISTRATION_CLOSED', 'message', 'Les inscriptions sont actuellement fermées pour cet événement.');
  END IF;

  IF v_event.starts_at IS NULL OR v_event.starts_at <= v_now THEN
    RETURN jsonb_build_object('success', false, 'code', 'EVENT_STARTED_OR_PAST', 'message', 'Les inscriptions sont closes car l''événement a déjà commencé ou est passé.');
  END IF;

  IF v_settings.registration_deadline IS NOT NULL AND v_now > v_settings.registration_deadline THEN
    RETURN jsonb_build_object('success', false, 'code', 'REGISTRATION_DEADLINE_PASSED', 'message', 'La date limite d''inscription est dépassée.');
  END IF;

  IF v_participants_count > v_settings.max_participants_per_booking THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'MAX_PARTICIPANTS_PER_BOOKING_EXCEEDED',
      'message', pg_catalog.format('Maximum %s participant(s) autorisé(s) par dossier.', v_settings.max_participants_per_booking)
    );
  END IF;

  -- 4. Contrôle atomique de la capacité pour le LOT ENTIER (sans exposer le nombre exact)
  IF v_settings.capacity_mode = 'limited' THEN
    SELECT COUNT(*)::INTEGER
    INTO v_confirmed_count
    FROM public.event_registrations r
    WHERE r.event_id = p_event_id
      AND r.booking_status = 'confirmed';

    IF v_confirmed_count >= v_settings.max_capacity THEN
      RETURN jsonb_build_object('success', false, 'code', 'EVENT_FULL', 'message', 'Cet événement est complet.');
    END IF;

    IF v_confirmed_count + v_participants_count > v_settings.max_capacity THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'INSUFFICIENT_CAPACITY',
        'message', 'Il ne reste pas suffisamment de places disponibles pour ce nombre de participants.'
      );
    END IF;
  END IF;

  v_token_expires_at := GREATEST(v_now + INTERVAL '30 days', v_event.starts_at + INTERVAL '30 days');

  -- 5. Bloc transactionnel atomique (savepoint tout-ou-rien : dossier + N participants)
  BEGIN
    -- 5.1 Création du dossier avec rattrapage de collision de référence/hash
    v_attempt := 0;
    LOOP
      v_attempt := v_attempt + 1;
      v_group_ref := public.generate_event_booking_code('DOS');
      v_group_raw_token := pg_catalog.encode(gen_random_bytes(32), 'hex');
      v_group_token_hash := public.hash_event_access_token(v_group_raw_token);

      BEGIN
        INSERT INTO public.event_registration_groups (
          group_reference,
          event_id,
          booked_by_user_id,
          booker_first_name,
          booker_last_name,
          booker_email,
          booker_phone,
          group_access_token_hash,
          token_expires_at,
          source,
          execution_channel,
          request_metadata,
          consent_contact
        )
        VALUES (
          v_group_ref,
          p_event_id,
          p_booked_by_user_id,
          v_booker_first,
          v_booker_last,
          v_booker_email,
          v_booker_phone,
          v_group_token_hash,
          v_token_expires_at,
          v_clean_source,
          'service_role_server',
          COALESCE(p_request_metadata, '{}'::JSONB),
          TRUE
        )
        RETURNING id INTO v_group_id;
        EXIT;
      EXCEPTION
        WHEN unique_violation THEN
          GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
          IF v_attempt < 5 AND v_constraint IN (
            'event_registration_groups_group_reference_key',
            'event_registration_groups_group_access_token_hash_key'
          ) THEN
            CONTINUE;
          END IF;
          RAISE;
      END;
    END LOOP;

    -- 5.2 Création des N inscriptions individuelles
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_participants)
    LOOP
      v_idx := v_idx + 1;

      IF v_item IS NULL OR jsonb_typeof(v_item) <> 'object' THEN
        RAISE EXCEPTION 'INVALID_PARTICIPANT_OBJECT: format invalide pour le participant #%.', v_idx;
      END IF;

      BEGIN
        v_is_self := COALESCE((v_item->>'is_self')::BOOLEAN, FALSE);
      EXCEPTION
        WHEN invalid_text_representation THEN
          RAISE EXCEPTION 'INVALID_PARTICIPANT_FLAG: indicateur is_self invalide pour le participant #%.', v_idx;
      END;
      IF v_is_self THEN
        IF p_booked_by_user_id IS NULL THEN
          RAISE EXCEPTION 'SELF_REQUIRES_AUTH: seul un membre connecté peut se déclarer comme participant principal.';
        END IF;
        v_self_count := v_self_count + 1;
        IF v_self_count > 1 THEN
          RAISE EXCEPTION 'MULTIPLE_SELF_PARTICIPANTS: un seul participant du dossier peut correspondre au membre connecté.';
        END IF;
        v_part_user_id := p_booked_by_user_id;
      ELSE
        -- Règle stricte : aucun participant_user_id fourni par le client n'est accepté sur le flux public
        v_part_user_id := NULL;
      END IF;

      v_part_first := pg_catalog.btrim(COALESCE(v_item->>'first_name', ''));
      v_part_last := pg_catalog.btrim(COALESCE(v_item->>'last_name', ''));
      v_part_email := NULLIF(pg_catalog.lower(pg_catalog.btrim(COALESCE(v_item->>'email', ''))), '');
      v_part_phone := NULLIF(pg_catalog.btrim(COALESCE(v_item->>'phone', '')), '');
      v_part_notes := NULLIF(pg_catalog.btrim(COALESCE(v_item->>'notes', '')), '');

      IF pg_catalog.length(v_part_first) = 0 OR pg_catalog.length(v_part_last) = 0 THEN
        RAISE EXCEPTION 'INVALID_PARTICIPANT_NAME: le prénom et le nom sont requis pour le participant #%.', v_idx;
      END IF;

      IF NULLIF(pg_catalog.btrim(COALESCE(v_item->>'birth_date', '')), '') IS NOT NULL THEN
        v_birth_date := (pg_catalog.btrim(v_item->>'birth_date'))::DATE;
      ELSE
        v_birth_date := NULL;
      END IF;

      -- Résolution cohérente des coordonnées effectives (compatible familles & C6)
      IF v_part_email IS NULL OR v_part_email = v_booker_email THEN
        v_uses_booker_contact := TRUE;
        v_eff_email := v_booker_email;
        IF v_part_phone IS NULL THEN
          v_eff_phone := v_booker_phone;
        ELSE
          v_eff_phone := v_part_phone;
        END IF;
      ELSE
        IF POSITION('@' IN v_part_email) <= 1 OR v_part_email ~ '\s' THEN
          RAISE EXCEPTION 'INVALID_PARTICIPANT_EMAIL: e-mail invalide pour le participant #%.', v_idx;
        END IF;
        v_uses_booker_contact := FALSE;
        v_eff_email := v_part_email;
        v_eff_phone := COALESCE(v_part_phone, v_booker_phone);
      END IF;

      -- Calcul serveur déterministe du tarif (Phase 1)
      SELECT t.*
      INTO v_tariff
      FROM public.compute_event_participant_tariff(p_event_id, v_part_user_id) t;

      -- Insertion avec rattrapage sur collision de référence / hash
      v_attempt := 0;
      LOOP
        v_attempt := v_attempt + 1;
        v_reg_ref := public.generate_event_booking_code('EVT');
        v_part_raw_token := pg_catalog.encode(gen_random_bytes(32), 'hex');
        v_part_token_hash := public.hash_event_access_token(v_part_raw_token);

        BEGIN
          INSERT INTO public.event_registrations (
            booking_reference,
            registration_group_id,
            event_id,
            booked_by_user_id,
            participant_user_id,
            participant_type,
            applied_tariff_tier,
            applied_plan_code,
            participant_first_name,
            participant_last_name,
            participant_email,
            participant_phone,
            uses_booker_contact,
            effective_contact_email,
            effective_contact_phone,
            participant_birth_date,
            booking_status,
            payment_status,
            payment_method,
            amount_cents,
            paid_amount_cents,
            refund_status,
            refunded_amount_cents,
            attendance_status,
            access_token_hash,
            token_expires_at,
            execution_channel,
            participant_notes
          )
          VALUES (
            v_reg_ref,
            v_group_id,
            p_event_id,
            p_booked_by_user_id,
            v_part_user_id,
            v_tariff.participant_type,
            v_tariff.applied_tariff_tier,
            v_tariff.applied_plan_code,
            v_part_first,
            v_part_last,
            v_part_email,
            v_part_phone,
            v_uses_booker_contact,
            v_eff_email,
            v_eff_phone,
            v_birth_date,
            'confirmed',
            v_tariff.payment_status,
            v_tariff.payment_method,
            v_tariff.amount_cents,
            0,
            'none',
            0,
            'pending',
            v_part_token_hash,
            v_token_expires_at,
            'service_role_server',
            v_part_notes
          )
          RETURNING id INTO v_reg_id;
          EXIT;
        EXCEPTION
          WHEN unique_violation THEN
            GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
            IF v_attempt < 5 AND v_constraint IN (
              'event_registrations_booking_reference_key',
              'event_registrations_access_token_hash_key'
            ) THEN
              CONTINUE;
            END IF;
            RAISE;
        END;
      END LOOP;

      v_total_amount_cents := v_total_amount_cents + v_tariff.amount_cents;
      v_created_registrations := v_created_registrations || jsonb_build_array(
        jsonb_build_object(
          'id', v_reg_id,
          'booking_reference', v_reg_ref,
          'participant_first_name', v_part_first,
          'participant_last_name', v_part_last,
          'participant_type', v_tariff.participant_type,
          'applied_tariff_tier', v_tariff.applied_tariff_tier,
          'applied_plan_code', v_tariff.applied_plan_code,
          'amount_cents', v_tariff.amount_cents,
          'payment_status', v_tariff.payment_status,
          'payment_method', v_tariff.payment_method,
          'booking_status', 'confirmed',
          'is_member_eligible', v_tariff.is_member_eligible,
          'access_token', v_part_raw_token
        )
      );
    END LOOP;

  EXCEPTION
    WHEN unique_violation THEN
      GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
      IF v_constraint IN ('uq_event_reg_active_person', 'uq_event_reg_active_participant_user') THEN
        RETURN jsonb_build_object(
          'success', false,
          'code', 'DUPLICATE_PARTICIPANT',
          'message', 'Un participant de ce dossier est déjà inscrit à cet événement.'
        );
      END IF;
      RETURN jsonb_build_object(
        'success', false,
        'code', 'UNIQUE_CONFLICT',
        'message', 'Conflit d''unicité lors de l''enregistrement. Veuillez réessayer.'
      );
    WHEN invalid_datetime_format OR datetime_field_overflow THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'INVALID_BIRTH_DATE',
        'message', 'Format de date de naissance invalide (attendu : AAAA-MM-JJ).'
      );
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_err_msg = MESSAGE_TEXT;
      IF v_err_msg LIKE 'EXTERNAL_REGISTRATION_DISABLED:%' THEN
        RETURN jsonb_build_object('success', false, 'code', 'EXTERNAL_REGISTRATION_DISABLED', 'message', 'Cet événement est réservé aux membres disposant d''un abonnement club éligible.');
      ELSIF v_err_msg LIKE 'EVENT_FULL:%' THEN
        RETURN jsonb_build_object('success', false, 'code', 'EVENT_FULL', 'message', 'Cet événement est complet.');
      ELSIF v_err_msg LIKE 'SELF_REQUIRES_AUTH:%' THEN
        RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'message', 'Une session membre connectée est requise.');
      ELSIF v_err_msg LIKE 'MULTIPLE_SELF_PARTICIPANTS:%' THEN
        RETURN jsonb_build_object('success', false, 'code', 'MULTIPLE_SELF_PARTICIPANTS', 'message', 'Un seul participant peut correspondre au compte membre connecté.');
      ELSIF v_err_msg LIKE 'INVALID_PARTICIPANT_%' THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_PARTICIPANT_DATA', 'message', v_err_msg);
      END IF;
      RETURN jsonb_build_object('success', false, 'code', 'REGISTRATION_FAILED', 'message', v_err_msg);
  END;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'CREATED',
    'message', CASE
      WHEN v_participants_count = 1 THEN 'Inscription confirmée avec succès.'
      ELSE pg_catalog.format('Réservation de groupe confirmée (%s participants).', v_participants_count)
    END,
    'data', jsonb_build_object(
      'event_id', v_event.id,
      'event_title', v_event.title,
      'event_slug', v_event.slug,
      'event_starts_at', v_event.starts_at,
      'group_id', v_group_id,
      'group_reference', v_group_ref,
      'group_access_token', v_group_raw_token,
      'token_expires_at', v_token_expires_at,
      'participants_count', v_participants_count,
      'total_amount_cents', v_total_amount_cents,
      'payment_method', CASE WHEN v_total_amount_cents > 0 THEN 'cash' ELSE NULL END,
      'registrations', v_created_registrations
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_event_registrations(UUID, TEXT, UUID, JSONB, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_event_registrations(UUID, TEXT, UUID, JSONB, JSONB, JSONB) TO service_role;

-- RPC 3 : Consultation sécurisée d'un dossier ou d'une inscription par jeton brut
--   - Zéro admin_notes, zéro hash exposé.
--   - Vérifie l'expiration du jeton.
CREATE OR REPLACE FUNCTION public.get_event_registration_access(
  p_raw_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_hash TEXT;
  v_group RECORD;
  v_reg RECORD;
  v_event RECORD;
  v_settings public.event_registration_settings%ROWTYPE;
  v_has_settings BOOLEAN := FALSE;
  v_can_cancel BOOLEAN := FALSE;
  v_has_confirmed_in_group BOOLEAN := FALSE;
  v_cancel_until TIMESTAMPTZ := NULL;
  v_participants JSONB := '[]'::JSONB;
BEGIN
  v_hash := public.hash_event_access_token(p_raw_token);
  IF v_hash IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_TOKEN', 'message', 'Jeton d''accès invalide.');
  END IF;

  -- Cas A : Jeton de dossier (group_access_token)
  SELECT g.*
  INTO v_group
  FROM public.event_registration_groups g
  WHERE g.group_access_token_hash = v_hash;

  IF v_group IS NOT NULL THEN
    IF v_group.token_expires_at <= v_now THEN
      RETURN jsonb_build_object('success', false, 'code', 'TOKEN_EXPIRED', 'message', 'Ce lien d''accès a expiré.');
    END IF;

    SELECT e.id, e.title, e.slug, e.status, e.starts_at, e.location, e.date_display, e.time_display
    INTO v_event
    FROM public.events e
    WHERE e.id = v_group.event_id;

    SELECT s.*
    INTO v_settings
    FROM public.event_registration_settings s
    WHERE s.event_id = v_group.event_id;
    v_has_settings := FOUND;

    IF v_event.starts_at IS NOT NULL THEN
      v_cancel_until := v_event.starts_at - pg_catalog.make_interval(hours => COALESCE(v_settings.cancellation_deadline_hours, 24));
      v_can_cancel := (
        v_now <= v_cancel_until
        AND v_event.status = 'published'::public.event_status
        AND (NOT v_has_settings OR v_settings.cancelled_at IS NULL)
      );
    END IF;

    SELECT EXISTS (
      SELECT 1
      FROM public.event_registrations r
      WHERE r.registration_group_id = v_group.id
        AND r.booking_status = 'confirmed'
    ) INTO v_has_confirmed_in_group;

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'booking_reference', r.booking_reference,
          'participant_first_name', r.participant_first_name,
          'participant_last_name', r.participant_last_name,
          'participant_type', r.participant_type,
          'applied_tariff_tier', r.applied_tariff_tier,
          'applied_plan_code', r.applied_plan_code,
          'booking_status', r.booking_status,
          'payment_status', r.payment_status,
          'payment_method', r.payment_method,
          'amount_cents', r.amount_cents,
          'paid_amount_cents', r.paid_amount_cents,
          'paid_at', r.paid_at,
          'refund_status', r.refund_status,
          'refunded_amount_cents', r.refunded_amount_cents,
          'refunded_at', r.refunded_at,
          'attendance_status', r.attendance_status,
          'cancelled_at', r.cancelled_at,
          'cancellation_reason', r.cancellation_reason,
          'can_cancel', (v_can_cancel AND r.booking_status = 'confirmed')
        )
        ORDER BY r.created_at ASC, r.id ASC
      ),
      '[]'::JSONB
    )
    INTO v_participants
    FROM public.event_registrations r
    WHERE r.registration_group_id = v_group.id;

    RETURN jsonb_build_object(
      'success', true,
      'code', 'OK',
      'data', jsonb_build_object(
        'access_scope', 'group',
        'group', jsonb_build_object(
          'id', v_group.id,
          'group_reference', v_group.group_reference,
          'booker_first_name', v_group.booker_first_name,
          'booker_last_name', v_group.booker_last_name,
          'booker_email', v_group.booker_email,
          'created_at', v_group.created_at,
          'can_cancel_group', (v_can_cancel AND v_has_confirmed_in_group)
        ),
        'event', jsonb_build_object(
          'id', v_event.id,
          'title', v_event.title,
          'slug', v_event.slug,
          'status', v_event.status,
          'starts_at', v_event.starts_at,
          'location', v_event.location,
          'date_display', v_event.date_display,
          'time_display', v_event.time_display,
          'cancelled_at', v_settings.cancelled_at,
          'cancellation_reason', v_settings.cancellation_reason,
          'cancellation_deadline_at', v_cancel_until
        ),
        'registrations', v_participants
      )
    );
  END IF;

  -- Cas B : Jeton individuel de participant (access_token)
  SELECT r.*
  INTO v_reg
  FROM public.event_registrations r
  WHERE r.access_token_hash = v_hash;

  IF v_reg IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'TOKEN_NOT_FOUND', 'message', 'Réservation introuvable pour ce lien d''accès.');
  END IF;

  IF v_reg.token_expires_at <= v_now THEN
    RETURN jsonb_build_object('success', false, 'code', 'TOKEN_EXPIRED', 'message', 'Ce lien d''accès a expiré.');
  END IF;

  SELECT e.id, e.title, e.slug, e.status, e.starts_at, e.location, e.date_display, e.time_display
  INTO v_event
  FROM public.events e
  WHERE e.id = v_reg.event_id;

  SELECT s.*
  INTO v_settings
  FROM public.event_registration_settings s
  WHERE s.event_id = v_reg.event_id;
  v_has_settings := FOUND;

  IF v_event.starts_at IS NOT NULL THEN
    v_cancel_until := v_event.starts_at - pg_catalog.make_interval(hours => COALESCE(v_settings.cancellation_deadline_hours, 24));
    v_can_cancel := (
      v_now <= v_cancel_until
      AND v_event.status = 'published'::public.event_status
      AND (NOT v_has_settings OR v_settings.cancelled_at IS NULL)
      AND v_reg.booking_status = 'confirmed'
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'OK',
    'data', jsonb_build_object(
      'access_scope', 'participant',
      'event', jsonb_build_object(
        'id', v_event.id,
        'title', v_event.title,
        'slug', v_event.slug,
        'status', v_event.status,
        'starts_at', v_event.starts_at,
        'location', v_event.location,
        'date_display', v_event.date_display,
        'time_display', v_event.time_display,
        'cancelled_at', v_settings.cancelled_at,
        'cancellation_reason', v_settings.cancellation_reason,
        'cancellation_deadline_at', v_cancel_until
      ),
      'registrations', jsonb_build_array(
        jsonb_build_object(
          'id', v_reg.id,
          'booking_reference', v_reg.booking_reference,
          'participant_first_name', v_reg.participant_first_name,
          'participant_last_name', v_reg.participant_last_name,
          'participant_type', v_reg.participant_type,
          'applied_tariff_tier', v_reg.applied_tariff_tier,
          'applied_plan_code', v_reg.applied_plan_code,
          'booking_status', v_reg.booking_status,
          'payment_status', v_reg.payment_status,
          'payment_method', v_reg.payment_method,
          'amount_cents', v_reg.amount_cents,
          'paid_amount_cents', v_reg.paid_amount_cents,
          'paid_at', v_reg.paid_at,
          'refund_status', v_reg.refund_status,
          'refunded_amount_cents', v_reg.refunded_amount_cents,
          'refunded_at', v_reg.refunded_at,
          'attendance_status', v_reg.attendance_status,
          'cancelled_at', v_reg.cancelled_at,
          'cancellation_reason', v_reg.cancellation_reason,
          'can_cancel', v_can_cancel
        )
      )
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_event_registration_access(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_event_registration_access(TEXT) TO service_role;

-- RPC 4 : Annulation individuelle (membre connecté ou jeton participant/dossier)
CREATE OR REPLACE FUNCTION public.cancel_event_registration(
  p_registration_id UUID,
  p_raw_token TEXT DEFAULT NULL,
  p_actor_user_id UUID DEFAULT NULL,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_event_id UUID;
  v_event RECORD;
  v_settings public.event_registration_settings%ROWTYPE;
  v_has_settings BOOLEAN := FALSE;
  v_reg RECORD;
  v_group RECORD;
  v_hash TEXT;
  v_cancelled_by UUID := NULL;
  v_cancelled_by_role TEXT := NULL;
  v_cancel_until TIMESTAMPTZ;
  v_next_refund_status TEXT;
  v_clean_reason TEXT := COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''), 'Annulation demandée par le participant');
BEGIN
  IF p_registration_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_ID', 'message', 'Identifiant d''inscription manquant.');
  END IF;

  SELECT r.event_id INTO v_event_id
  FROM public.event_registrations r
  WHERE r.id = p_registration_id;

  IF v_event_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'Inscription introuvable.');
  END IF;

  -- Verrouillage strict : 1) events -> 2) event_registration_settings -> 3) event_registrations
  SELECT e.id, e.title, e.status, e.starts_at
  INTO v_event
  FROM public.events e
  WHERE e.id = v_event_id
  FOR UPDATE;

  SELECT s.*
  INTO v_settings
  FROM public.event_registration_settings s
  WHERE s.event_id = v_event_id
  FOR UPDATE;
  v_has_settings := FOUND;

  SELECT r.*
  INTO v_reg
  FROM public.event_registrations r
  WHERE r.id = p_registration_id
  FOR UPDATE;

  SELECT g.*
  INTO v_group
  FROM public.event_registration_groups g
  WHERE g.id = v_reg.registration_group_id;

  -- Vérification de l'autorisation (session membre OU jeton non expiré)
  IF p_actor_user_id IS NOT NULL THEN
    IF v_reg.participant_user_id = p_actor_user_id THEN
      v_cancelled_by := p_actor_user_id;
      v_cancelled_by_role := 'member_self';
    ELSIF v_reg.booked_by_user_id = p_actor_user_id THEN
      v_cancelled_by := p_actor_user_id;
      v_cancelled_by_role := 'member_booker';
    END IF;
  END IF;

  IF v_cancelled_by_role IS NULL AND p_raw_token IS NOT NULL THEN
    v_hash := public.hash_event_access_token(p_raw_token);
    IF v_hash IS NOT NULL THEN
      IF (v_reg.access_token_hash = v_hash AND v_reg.token_expires_at > v_now)
         OR (v_group.group_access_token_hash = v_hash AND v_group.token_expires_at > v_now) THEN
        v_cancelled_by := NULL;
        v_cancelled_by_role := 'external_token_via_api';
      END IF;
    END IF;
  END IF;

  IF v_cancelled_by_role IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'message', 'Vous n''êtes pas autorisé à annuler cette inscription ou le lien a expiré.');
  END IF;

  IF v_reg.booking_status = 'cancelled' THEN
    RETURN jsonb_build_object(
      'success', true,
      'code', 'ALREADY_CANCELLED',
      'already_cancelled', true,
      'message', 'Cette inscription est déjà annulée.',
      'data', jsonb_build_object(
        'registration_id', v_reg.id,
        'booking_reference', v_reg.booking_reference,
        'refund_status', v_reg.refund_status
      )
    );
  END IF;

  -- [BLOC-2] Contrôle complet d'éligibilité à l'annulation (aligné à 100 % avec can_cancel)
  IF v_event.status <> 'published'::public.event_status
     OR (v_has_settings AND v_settings.cancelled_at IS NOT NULL) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'EVENT_NOT_CANCELLABLE',
      'message', 'L''annulation en ligne n''est plus disponible pour cet événement. Veuillez contacter le club.'
    );
  END IF;

  IF v_event.starts_at IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'CANCELLATION_NOT_AVAILABLE',
      'message', 'La date de l''événement n''est pas définie. Veuillez contacter le club.'
    );
  END IF;

  v_cancel_until := v_event.starts_at - pg_catalog.make_interval(hours => COALESCE(v_settings.cancellation_deadline_hours, 24));
  IF v_now > v_cancel_until THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'CANCELLATION_DEADLINE_PASSED',
      'message', pg_catalog.format('Le délai d''annulation (%s h avant le début) est dépassé. Veuillez contacter le club.', COALESCE(v_settings.cancellation_deadline_hours, 24))
    );
  END IF;

  v_next_refund_status := CASE WHEN v_reg.payment_status = 'paid' THEN 'to_refund' ELSE 'none' END;

  UPDATE public.event_registrations
  SET booking_status = 'cancelled',
      cancelled_at = GREATEST(v_now, v_reg.created_at),
      cancellation_reason = v_clean_reason,
      cancelled_by = v_cancelled_by,
      cancelled_by_role = v_cancelled_by_role,
      refund_status = v_next_refund_status
  WHERE id = v_reg.id;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'CANCELLED',
    'already_cancelled', false,
    'message', CASE
      WHEN v_next_refund_status = 'to_refund'
        THEN 'Inscription annulée et place libérée. Votre remboursement en espèces sera traité par le club.'
      ELSE 'Inscription annulée et place libérée avec succès.'
    END,
    'data', jsonb_build_object(
      'event_id', v_event.id,
      'event_title', v_event.title,
      'registration_id', v_reg.id,
      'booking_reference', v_reg.booking_reference,
      'payment_status', v_reg.payment_status,
      'paid_amount_cents', v_reg.paid_amount_cents,
      'refund_status', v_next_refund_status
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_event_registration(UUID, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_event_registration(UUID, TEXT, UUID, TEXT) TO service_role;

-- RPC 5 : Annulation atomique de toute une réservation de groupe
CREATE OR REPLACE FUNCTION public.cancel_event_registration_group(
  p_registration_group_id UUID,
  p_raw_token TEXT DEFAULT NULL,
  p_actor_user_id UUID DEFAULT NULL,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_event_id UUID;
  v_event RECORD;
  v_settings public.event_registration_settings%ROWTYPE;
  v_has_settings BOOLEAN := FALSE;
  v_group RECORD;
  v_reg RECORD;
  v_hash TEXT;
  v_cancelled_by UUID := NULL;
  v_cancelled_by_role TEXT := NULL;
  v_cancel_until TIMESTAMPTZ;
  v_cancelled_count INTEGER := 0;
  v_already_cancelled_count INTEGER := 0;
  v_to_refund_count INTEGER := 0;
  v_cancelled_ids UUID[] := ARRAY[]::UUID[];
  v_next_refund_status TEXT;
  v_clean_reason TEXT := COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''), 'Annulation complète du dossier par le responsable');
BEGIN
  IF p_registration_group_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_ID', 'message', 'Identifiant de dossier manquant.');
  END IF;

  SELECT g.event_id INTO v_event_id
  FROM public.event_registration_groups g
  WHERE g.id = p_registration_group_id;

  IF v_event_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'Dossier de réservation introuvable.');
  END IF;

  -- Verrouillage strict : 1) events -> 2) event_registration_settings -> 3) event_registrations ORDER BY id
  SELECT e.id, e.title, e.status, e.starts_at
  INTO v_event
  FROM public.events e
  WHERE e.id = v_event_id
  FOR UPDATE;

  SELECT s.*
  INTO v_settings
  FROM public.event_registration_settings s
  WHERE s.event_id = v_event_id
  FOR UPDATE;
  v_has_settings := FOUND;

  SELECT g.*
  INTO v_group
  FROM public.event_registration_groups g
  WHERE g.id = p_registration_group_id;

  -- Seul le responsable connecté OU le group_access_token peut annuler tout le dossier
  IF p_actor_user_id IS NOT NULL AND v_group.booked_by_user_id = p_actor_user_id THEN
    v_cancelled_by := p_actor_user_id;
    v_cancelled_by_role := 'member_booker';
  ELSIF p_raw_token IS NOT NULL THEN
    v_hash := public.hash_event_access_token(p_raw_token);
    IF v_hash IS NOT NULL AND v_group.group_access_token_hash = v_hash AND v_group.token_expires_at > v_now THEN
      v_cancelled_by := NULL;
      v_cancelled_by_role := 'external_token_via_api';
    END IF;
  END IF;

  IF v_cancelled_by_role IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'message', 'Seul le responsable du dossier ou le lien dossier valide permet d''annuler le groupe entier.');
  END IF;

  -- [BLOC-2] Contrôle complet d'éligibilité à l'annulation (aligné à 100 % avec can_cancel_group)
  IF v_event.status <> 'published'::public.event_status
     OR (v_has_settings AND v_settings.cancelled_at IS NOT NULL) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'EVENT_NOT_CANCELLABLE',
      'message', 'L''annulation en ligne n''est plus disponible pour cet événement. Veuillez contacter le club.'
    );
  END IF;

  IF v_event.starts_at IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'CANCELLATION_NOT_AVAILABLE',
      'message', 'La date de l''événement n''est pas définie. Veuillez contacter le club.'
    );
  END IF;

  v_cancel_until := v_event.starts_at - pg_catalog.make_interval(hours => COALESCE(v_settings.cancellation_deadline_hours, 24));
  IF v_now > v_cancel_until THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'CANCELLATION_DEADLINE_PASSED',
      'message', pg_catalog.format('Le délai d''annulation (%s h avant le début) est dépassé. Veuillez contacter le club.', COALESCE(v_settings.cancellation_deadline_hours, 24))
    );
  END IF;

  FOR v_reg IN
    SELECT r.*
    FROM public.event_registrations r
    WHERE r.registration_group_id = p_registration_group_id
    ORDER BY r.id ASC
    FOR UPDATE
  LOOP
    IF v_reg.booking_status = 'cancelled' THEN
      v_already_cancelled_count := v_already_cancelled_count + 1;
      CONTINUE;
    END IF;

    v_next_refund_status := CASE WHEN v_reg.payment_status = 'paid' THEN 'to_refund' ELSE 'none' END;

    UPDATE public.event_registrations
    SET booking_status = 'cancelled',
        cancelled_at = GREATEST(v_now, v_reg.created_at),
        cancellation_reason = v_clean_reason,
        cancelled_by = v_cancelled_by,
        cancelled_by_role = v_cancelled_by_role,
        refund_status = v_next_refund_status
    WHERE id = v_reg.id;

    v_cancelled_count := v_cancelled_count + 1;
    v_cancelled_ids := pg_catalog.array_append(v_cancelled_ids, v_reg.id);
    IF v_next_refund_status = 'to_refund' THEN
      v_to_refund_count := v_to_refund_count + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'code', CASE WHEN v_cancelled_count = 0 THEN 'ALREADY_CANCELLED' ELSE 'GROUP_CANCELLED' END,
    'message', CASE
      WHEN v_cancelled_count = 0 THEN 'Toutes les inscriptions de ce dossier étaient déjà annulées.'
      ELSE pg_catalog.format('%s inscription(s) annulée(s) et place(s) libérée(s).', v_cancelled_count)
    END,
    'data', jsonb_build_object(
      'event_id', v_event.id,
      'event_title', v_event.title,
      'group_id', v_group.id,
      'group_reference', v_group.group_reference,
      'cancelled_count', v_cancelled_count,
      'already_cancelled_count', v_already_cancelled_count,
      'to_refund_count', v_to_refund_count,
      'cancelled_registration_ids', v_cancelled_ids
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_event_registration_group(UUID, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_event_registration_group(UUID, TEXT, UUID, TEXT) TO service_role;

-- RPC 6 : Consultation des inscriptions d'un membre connecté (zéro admin_notes / hash)
CREATE OR REPLACE FUNCTION public.get_my_event_registrations(
  p_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_items JSONB := '[]'::JSONB;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED', 'message', 'Authentification requise.');
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'booking_reference', r.booking_reference,
        'registration_group_id', r.registration_group_id,
        'group_reference', g.group_reference,
        'event_id', e.id,
        'event_title', e.title,
        'event_slug', e.slug,
        'event_status', e.status,
        'event_starts_at', e.starts_at,
        'event_location', e.location,
        'event_date_display', e.date_display,
        'event_time_display', e.time_display,
        'is_self', (r.participant_user_id = p_user_id),
        'is_booker', (r.booked_by_user_id = p_user_id),
        'participant_first_name', r.participant_first_name,
        'participant_last_name', r.participant_last_name,
        'participant_type', r.participant_type,
        'applied_tariff_tier', r.applied_tariff_tier,
        'applied_plan_code', r.applied_plan_code,
        'booking_status', r.booking_status,
        'payment_status', r.payment_status,
        'payment_method', r.payment_method,
        'amount_cents', r.amount_cents,
        'paid_amount_cents', r.paid_amount_cents,
        'paid_at', r.paid_at,
        'refund_status', r.refund_status,
        'refunded_amount_cents', r.refunded_amount_cents,
        'refunded_at', r.refunded_at,
        'attendance_status', r.attendance_status,
        'cancelled_at', r.cancelled_at,
        'cancellation_reason', r.cancellation_reason,
        'created_at', r.created_at,
        'can_cancel', (
          r.booking_status = 'confirmed'
          AND e.status = 'published'::public.event_status
          AND COALESCE(s.cancelled_at IS NULL, TRUE)
          AND e.starts_at IS NOT NULL
          AND v_now <= (e.starts_at - pg_catalog.make_interval(hours => COALESCE(s.cancellation_deadline_hours, 24)))
        )
      )
      ORDER BY COALESCE(e.starts_at, r.created_at) DESC, r.created_at DESC
    ),
    '[]'::JSONB
  )
  INTO v_items
  FROM public.event_registrations r
  JOIN public.event_registration_groups g ON g.id = r.registration_group_id
  JOIN public.events e ON e.id = r.event_id
  LEFT JOIN public.event_registration_settings s ON s.event_id = e.id
  WHERE r.participant_user_id = p_user_id
     OR r.booked_by_user_id = p_user_id;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'OK',
    'data', jsonb_build_object('registrations', v_items)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_event_registrations(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_event_registrations(UUID) TO service_role;

-- =============================================================================
-- 4. RPC ADMINISTRATEUR (TRAÇABILITÉ LIVE auth.users & service_role UNIQUEMENT)
-- =============================================================================

-- RPC 7 : Modification contrôlée des paramètres d'inscription d'un événement
--   - Refuse toute diminution de max_capacity sous le nombre de réservations confirmées.
--   - Refuse toute réouverture sur un événement annulé.
CREATE OR REPLACE FUNCTION public.admin_upsert_event_registration_settings(
  p_actor_admin_id UUID,
  p_event_id UUID,
  p_settings JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_admin RECORD;
  v_event RECORD;
  v_existing public.event_registration_settings%ROWTYPE;
  v_has_existing BOOLEAN := FALSE;
  v_confirmed_count INTEGER := 0;
  v_reg_enabled BOOLEAN;
  v_capacity_mode TEXT;
  v_max_capacity INTEGER;
  v_low_spots INTEGER;
  v_member_price INTEGER;
  v_external_price INTEGER;
  v_allow_external BOOLEAN;
  v_eligible_tiers TEXT[];
  v_eligible_plan_codes TEXT[];
  v_deadline TIMESTAMPTZ;
  v_cancel_hours INTEGER;
  v_max_per_booking INTEGER;
  v_saved RECORD;
  v_err_msg TEXT;
BEGIN
  SELECT a.admin_id, a.execution_channel
  INTO v_admin
  FROM public.resolve_verified_event_admin_actor(p_actor_admin_id) a;

  IF v_admin IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED_ADMIN', 'message', 'Privilèges administrateur actifs requis.');
  END IF;

  IF p_event_id IS NULL OR p_settings IS NULL OR jsonb_typeof(p_settings) <> 'object' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_PAYLOAD', 'message', 'Paramètres d''événement manquants ou invalides (objet JSON attendu).');
  END IF;

  -- Verrouillage strict : 1) events -> 2) event_registration_settings
  SELECT e.id, e.status, e.starts_at
  INTO v_event
  FROM public.events e
  WHERE e.id = p_event_id
  FOR UPDATE;

  IF v_event IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'EVENT_NOT_FOUND', 'message', 'Événement introuvable.');
  END IF;

  SELECT s.*
  INTO v_existing
  FROM public.event_registration_settings s
  WHERE s.event_id = p_event_id
  FOR UPDATE;
  v_has_existing := FOUND;

  IF v_event.status = 'cancelled'::public.event_status OR (v_has_existing AND v_existing.cancelled_at IS NOT NULL) THEN
    RETURN jsonb_build_object('success', false, 'code', 'EVENT_CANCELLED_IMMUTABLE', 'message', 'Impossible de modifier les paramètres d''inscription d''un événement annulé.');
  END IF;

  BEGIN
    v_reg_enabled := COALESCE((p_settings->>'registration_enabled')::BOOLEAN, COALESCE(v_existing.registration_enabled, FALSE));
    v_capacity_mode := COALESCE(NULLIF(pg_catalog.btrim(p_settings->>'capacity_mode'), ''), COALESCE(v_existing.capacity_mode, 'unconfigured'));

    IF p_settings ? 'max_capacity' THEN
      v_max_capacity := NULLIF(pg_catalog.btrim(COALESCE(p_settings->>'max_capacity', '')), '')::INTEGER;
    ELSE
      v_max_capacity := v_existing.max_capacity;
    END IF;

    v_low_spots := COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_settings->>'low_spots_threshold', '')), '')::INTEGER, COALESCE(v_existing.low_spots_threshold, 5));

    IF p_settings ? 'member_price_cents' THEN
      v_member_price := NULLIF(pg_catalog.btrim(COALESCE(p_settings->>'member_price_cents', '')), '')::INTEGER;
    ELSE
      v_member_price := v_existing.member_price_cents;
    END IF;

    IF p_settings ? 'external_price_cents' THEN
      v_external_price := NULLIF(pg_catalog.btrim(COALESCE(p_settings->>'external_price_cents', '')), '')::INTEGER;
    ELSE
      v_external_price := v_existing.external_price_cents;
    END IF;

    v_allow_external := COALESCE((p_settings->>'allow_external_registration')::BOOLEAN, COALESCE(v_existing.allow_external_registration, TRUE));

    IF p_settings ? 'member_eligible_tiers' AND jsonb_typeof(p_settings->'member_eligible_tiers') = 'array' THEN
      SELECT COALESCE(array_agg(value), ARRAY[]::TEXT[])
      INTO v_eligible_tiers
      FROM jsonb_array_elements_text(p_settings->'member_eligible_tiers') AS value;
    ELSE
      v_eligible_tiers := COALESCE(v_existing.member_eligible_tiers, ARRAY['premium_club', 'adult_monthly']::TEXT[]);
    END IF;

    IF p_settings ? 'member_eligible_plan_codes' THEN
      IF jsonb_typeof(p_settings->'member_eligible_plan_codes') = 'array' THEN
        SELECT NULLIF(array_agg(value), ARRAY[]::TEXT[])
        INTO v_eligible_plan_codes
        FROM jsonb_array_elements_text(p_settings->'member_eligible_plan_codes') AS value;
      ELSE
        v_eligible_plan_codes := NULL;
      END IF;
    ELSE
      v_eligible_plan_codes := v_existing.member_eligible_plan_codes;
    END IF;

    IF p_settings ? 'registration_deadline' THEN
      v_deadline := NULLIF(pg_catalog.btrim(COALESCE(p_settings->>'registration_deadline', '')), '')::TIMESTAMPTZ;
    ELSE
      v_deadline := v_existing.registration_deadline;
    END IF;

    v_cancel_hours := COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_settings->>'cancellation_deadline_hours', '')), '')::INTEGER, COALESCE(v_existing.cancellation_deadline_hours, 24));
    v_max_per_booking := COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_settings->>'max_participants_per_booking', '')), '')::INTEGER, COALESCE(v_existing.max_participants_per_booking, 10));
  EXCEPTION
    WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_SETTINGS_FORMAT', 'message', 'Un ou plusieurs champs de configuration ont un format invalide.');
  END;

  -- Contrôle critique Section 6 : interdire toute réduction de capacité sous le nombre de confirmés
  SELECT COUNT(*)::INTEGER
  INTO v_confirmed_count
  FROM public.event_registrations r
  WHERE r.event_id = p_event_id
    AND r.booking_status = 'confirmed';

  IF v_capacity_mode = 'limited' AND (v_max_capacity IS NULL OR v_max_capacity < v_confirmed_count) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'CAPACITY_BELOW_CONFIRMED',
      'message', pg_catalog.format('Impossible de fixer la capacité (%s) en dessous du nombre d''inscriptions déjà confirmées (%s).', COALESCE(v_max_capacity::TEXT, 'NULL'), v_confirmed_count)
    );
  END IF;

  IF v_capacity_mode = 'unconfigured' AND v_confirmed_count > 0 THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'CANNOT_UNCONFIGURE_WITH_REGISTRATIONS',
      'message', 'Impossible de repasser le mode de capacité à unconfigured tant que des inscriptions confirmées existent.'
    );
  END IF;

  BEGIN
    INSERT INTO public.event_registration_settings (
      event_id,
      registration_enabled,
      capacity_mode,
      max_capacity,
      low_spots_threshold,
      member_price_cents,
      external_price_cents,
      allow_external_registration,
      member_eligible_tiers,
      member_eligible_plan_codes,
      registration_deadline,
      cancellation_deadline_hours,
      max_participants_per_booking
    )
    VALUES (
      p_event_id,
      v_reg_enabled,
      v_capacity_mode,
      v_max_capacity,
      v_low_spots,
      v_member_price,
      v_external_price,
      v_allow_external,
      v_eligible_tiers,
      v_eligible_plan_codes,
      v_deadline,
      v_cancel_hours,
      v_max_per_booking
    )
    ON CONFLICT (event_id) DO UPDATE SET
      registration_enabled = EXCLUDED.registration_enabled,
      capacity_mode = EXCLUDED.capacity_mode,
      max_capacity = EXCLUDED.max_capacity,
      low_spots_threshold = EXCLUDED.low_spots_threshold,
      member_price_cents = EXCLUDED.member_price_cents,
      external_price_cents = EXCLUDED.external_price_cents,
      allow_external_registration = EXCLUDED.allow_external_registration,
      member_eligible_tiers = EXCLUDED.member_eligible_tiers,
      member_eligible_plan_codes = EXCLUDED.member_eligible_plan_codes,
      registration_deadline = EXCLUDED.registration_deadline,
      cancellation_deadline_hours = EXCLUDED.cancellation_deadline_hours,
      max_participants_per_booking = EXCLUDED.max_participants_per_booking,
      updated_at = NOW()
    RETURNING * INTO v_saved;
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_err_msg = MESSAGE_TEXT;
      RETURN jsonb_build_object('success', false, 'code', 'SETTINGS_INVALID', 'message', v_err_msg);
  END;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'SETTINGS_SAVED',
    'message', 'Paramètres d''inscription enregistrés.',
    'data', jsonb_build_object(
      'settings', to_jsonb(v_saved),
      'confirmed_count', v_confirmed_count
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_upsert_event_registration_settings(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_upsert_event_registration_settings(UUID, UUID, JSONB) TO service_role;

-- RPC 8 : Consultation administrative complète (participants, dossiers, finances, historique)
CREATE OR REPLACE FUNCTION public.admin_get_event_registrations_overview(
  p_actor_admin_id UUID,
  p_event_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_admin RECORD;
  v_event RECORD;
  v_settings public.event_registration_settings%ROWTYPE;
  v_has_settings BOOLEAN := FALSE;
  v_summary JSONB;
  v_groups JSONB;
  v_registrations JSONB;
  v_payment_history JSONB;
  v_cash_refunds JSONB;
BEGIN
  SELECT a.admin_id, a.execution_channel
  INTO v_admin
  FROM public.resolve_verified_event_admin_actor(p_actor_admin_id) a;

  IF v_admin IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED_ADMIN', 'message', 'Privilèges administrateur actifs requis.');
  END IF;

  SELECT e.id, e.title, e.slug, e.status, e.starts_at, e.location, e.date_display, e.time_display
  INTO v_event
  FROM public.events e
  WHERE e.id = p_event_id;

  IF v_event IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'EVENT_NOT_FOUND', 'message', 'Événement introuvable.');
  END IF;

  SELECT s.*
  INTO v_settings
  FROM public.event_registration_settings s
  WHERE s.event_id = p_event_id;
  v_has_settings := FOUND;

  SELECT jsonb_build_object(
    'total_registrations', COUNT(*)::INTEGER,
    'confirmed_count', COUNT(*) FILTER (WHERE r.booking_status = 'confirmed')::INTEGER,
    'cancelled_count', COUNT(*) FILTER (WHERE r.booking_status = 'cancelled')::INTEGER,
    'present_count', COUNT(*) FILTER (WHERE r.booking_status = 'confirmed' AND r.attendance_status = 'present')::INTEGER,
    'absent_count', COUNT(*) FILTER (WHERE r.booking_status = 'confirmed' AND r.attendance_status = 'absent')::INTEGER,
    'member_confirmed_count', COUNT(*) FILTER (WHERE r.booking_status = 'confirmed' AND r.applied_tariff_tier = 'member')::INTEGER,
    'external_confirmed_count', COUNT(*) FILTER (WHERE r.booking_status = 'confirmed' AND r.applied_tariff_tier = 'external')::INTEGER,
    'free_confirmed_count', COUNT(*) FILTER (WHERE r.booking_status = 'confirmed' AND r.applied_tariff_tier = 'free')::INTEGER,
    'remaining_spots', CASE
      WHEN v_settings.capacity_mode = 'limited' AND v_settings.max_capacity IS NOT NULL
        THEN GREATEST(v_settings.max_capacity - COUNT(*) FILTER (WHERE r.booking_status = 'confirmed')::INTEGER, 0)
      ELSE NULL
    END,
    'expected_confirmed_cents', COALESCE(SUM(r.amount_cents) FILTER (WHERE r.booking_status = 'confirmed'), 0)::INTEGER,
    'collected_cents', COALESCE(SUM(r.paid_amount_cents) FILTER (WHERE r.payment_status = 'paid'), 0)::INTEGER,
    'pending_confirmed_cents', COALESCE(SUM(r.amount_cents) FILTER (WHERE r.booking_status = 'confirmed' AND r.payment_status = 'pending'), 0)::INTEGER,
    'to_refund_count', COUNT(*) FILTER (WHERE r.refund_status = 'to_refund')::INTEGER,
    'to_refund_cents', COALESCE(SUM(r.paid_amount_cents) FILTER (WHERE r.refund_status = 'to_refund'), 0)::INTEGER,
    'refunded_count', COUNT(*) FILTER (WHERE r.refund_status = 'refunded')::INTEGER,
    'refunded_cents', COALESCE(SUM(r.refunded_amount_cents) FILTER (WHERE r.refund_status = 'refunded'), 0)::INTEGER
  )
  INTO v_summary
  FROM public.event_registrations r
  WHERE r.event_id = p_event_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', g.id,
        'group_reference', g.group_reference,
        'booked_by_user_id', g.booked_by_user_id,
        'booker_first_name', g.booker_first_name,
        'booker_last_name', g.booker_last_name,
        'booker_email', g.booker_email,
        'booker_phone', g.booker_phone,
        'source', g.source,
        'execution_channel', g.execution_channel,
        'consent_contact', g.consent_contact,
        'created_at', g.created_at
      )
      ORDER BY g.created_at DESC
    ),
    '[]'::JSONB
  )
  INTO v_groups
  FROM public.event_registration_groups g
  WHERE g.event_id = p_event_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'booking_reference', r.booking_reference,
        'registration_group_id', r.registration_group_id,
        'group_reference', g.group_reference,
        'source', g.source,
        'booked_by_user_id', r.booked_by_user_id,
        'participant_user_id', r.participant_user_id,
        'participant_type', r.participant_type,
        'applied_tariff_tier', r.applied_tariff_tier,
        'applied_plan_code', r.applied_plan_code,
        'participant_first_name', r.participant_first_name,
        'participant_last_name', r.participant_last_name,
        'participant_email', r.participant_email,
        'participant_phone', r.participant_phone,
        'uses_booker_contact', r.uses_booker_contact,
        'effective_contact_email', r.effective_contact_email,
        'effective_contact_phone', r.effective_contact_phone,
        'participant_birth_date', r.participant_birth_date,
        'booking_status', r.booking_status,
        'payment_status', r.payment_status,
        'payment_method', r.payment_method,
        'amount_cents', r.amount_cents,
        'paid_amount_cents', r.paid_amount_cents,
        'paid_at', r.paid_at,
        'paid_recorded_by', r.paid_recorded_by,
        'refund_status', r.refund_status,
        'refunded_amount_cents', r.refunded_amount_cents,
        'refunded_at', r.refunded_at,
        'refund_recorded_by', r.refund_recorded_by,
        'attendance_status', r.attendance_status,
        'participant_notes', r.participant_notes,
        'admin_notes', r.admin_notes,
        'cancelled_at', r.cancelled_at,
        'cancellation_reason', r.cancellation_reason,
        'cancelled_by', r.cancelled_by,
        'cancelled_by_role', r.cancelled_by_role,
        'created_at', r.created_at,
        'updated_at', r.updated_at
      )
      ORDER BY r.created_at DESC, r.id DESC
    ),
    '[]'::JSONB
  )
  INTO v_registrations
  FROM public.event_registrations r
  JOIN public.event_registration_groups g ON g.id = r.registration_group_id
  WHERE r.event_id = p_event_id;

  SELECT COALESCE(
    jsonb_agg(to_jsonb(h) ORDER BY h.created_at DESC),
    '[]'::JSONB
  )
  INTO v_payment_history
  FROM public.event_payment_history h
  WHERE h.event_id = p_event_id;

  SELECT COALESCE(
    jsonb_agg(to_jsonb(c) ORDER BY c.refunded_at DESC),
    '[]'::JSONB
  )
  INTO v_cash_refunds
  FROM public.event_cash_refunds c
  WHERE c.event_id = p_event_id;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'OK',
    'data', jsonb_build_object(
      'event', to_jsonb(v_event),
      'settings', CASE WHEN NOT v_has_settings THEN NULL ELSE to_jsonb(v_settings) END,
      'summary', v_summary,
      'groups', v_groups,
      'registrations', v_registrations,
      'payment_history', v_payment_history,
      'cash_refunds', v_cash_refunds
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_event_registrations_overview(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_event_registrations_overview(UUID, UUID) TO service_role;

-- RPC 9 : Ajout manuel administratif d'un ou plusieurs participants (source = 'admin_manual')
--   - Autorisé même si registration_enabled = FALSE (sans ouvrir la réservation publique).
--   - Refusé si service désactivé, événement non publié, annulé ou capacité atteinte.
--   - Si p_mark_paid_immediately = TRUE : encaissement espèces intégral + écriture atomique
--     dans event_payment_history dans la même transaction.
CREATE OR REPLACE FUNCTION public.admin_create_event_registrations(
  p_actor_admin_id UUID,
  p_event_id UUID,
  p_booker JSONB,
  p_participants JSONB,
  p_mark_paid_immediately BOOLEAN DEFAULT FALSE,
  p_payment_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, extensions, public, auth, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_admin RECORD;
  v_event RECORD;
  v_settings RECORD;
  v_confirmed_count INTEGER := 0;
  v_participants_count INTEGER := 0;

  v_booker_first TEXT;
  v_booker_last TEXT;
  v_booker_email TEXT;
  v_booker_phone TEXT;
  v_booked_by_user_id UUID;
  v_token_expires_at TIMESTAMPTZ;
  v_clean_payment_reason TEXT;

  v_group_id UUID;
  v_group_ref TEXT;
  v_group_raw_token TEXT;
  v_group_token_hash TEXT;

  v_item JSONB;
  v_idx INTEGER := 0;
  v_part_user_id UUID;
  v_is_free BOOLEAN;
  v_part_first TEXT;
  v_part_last TEXT;
  v_part_email TEXT;
  v_part_phone TEXT;
  v_uses_booker_contact BOOLEAN;
  v_eff_email TEXT;
  v_eff_phone TEXT;
  v_birth_date DATE;
  v_part_notes TEXT;
  v_admin_notes TEXT;

  v_part_type TEXT;
  v_tariff_tier TEXT;
  v_plan_code TEXT;
  v_amount_cents INTEGER;
  v_pay_status TEXT;
  v_pay_method TEXT;
  v_paid_amount INTEGER;
  v_paid_at TIMESTAMPTZ;
  v_paid_by UUID;
  v_tariff RECORD;

  v_reg_id UUID;
  v_reg_ref TEXT;
  v_part_raw_token TEXT;
  v_part_token_hash TEXT;
  v_attempt INTEGER;

  v_created JSONB := '[]'::JSONB;
  v_constraint TEXT;
  v_err_msg TEXT;
BEGIN
  SELECT a.admin_id, a.execution_channel
  INTO v_admin
  FROM public.resolve_verified_event_admin_actor(p_actor_admin_id) a;

  IF v_admin IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED_ADMIN', 'message', 'Privilèges administrateur actifs requis.');
  END IF;

  IF p_event_id IS NULL OR p_booker IS NULL OR jsonb_typeof(p_booker) <> 'object'
     OR p_participants IS NULL OR jsonb_typeof(p_participants) <> 'array' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_PAYLOAD', 'message', 'Données d''inscription invalides.');
  END IF;

  v_participants_count := jsonb_array_length(p_participants);
  IF v_participants_count < 1 OR v_participants_count > 20 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_PARTICIPANTS_COUNT', 'message', 'Le nombre de participants doit être compris entre 1 et 20.');
  END IF;

  v_booker_first := pg_catalog.btrim(COALESCE(p_booker->>'first_name', ''));
  v_booker_last := pg_catalog.btrim(COALESCE(p_booker->>'last_name', ''));
  v_booker_email := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_booker->>'email', '')));
  v_booker_phone := pg_catalog.btrim(COALESCE(p_booker->>'phone', ''));
  BEGIN
    v_booked_by_user_id := NULLIF(pg_catalog.btrim(COALESCE(p_booker->>'user_id', '')), '')::UUID;
  EXCEPTION
    WHEN invalid_text_representation THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_FORMAT', 'message', 'Identifiant UUID de responsable invalide.');
  END;

  -- [IMP-4] Vérifier l'existence active du compte responsable s'il est fourni
  IF v_booked_by_user_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM auth.users u
      WHERE u.id = v_booked_by_user_id
        AND u.deleted_at IS NULL
    ) THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_BOOKER_ACCOUNT', 'message', 'Compte utilisateur responsable introuvable ou supprimé.');
    END IF;
  END IF;

  IF pg_catalog.length(v_booker_first) = 0 OR pg_catalog.length(v_booker_last) = 0
     OR pg_catalog.length(v_booker_email) = 0 OR POSITION('@' IN v_booker_email) <= 1 OR v_booker_email ~ '\s'
     OR pg_catalog.length(v_booker_phone) < 6 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_BOOKER', 'message', 'Coordonnées du responsable incomplètes ou invalides.');
  END IF;

  v_clean_payment_reason := COALESCE(
    NULLIF(pg_catalog.btrim(COALESCE(p_payment_reason, '')), ''),
    'Encaissement espèces immédiat lors de l''inscription manuelle administrateur'
  );
  IF pg_catalog.length(v_clean_payment_reason) < 3 THEN
    v_clean_payment_reason := 'Encaissement espèces immédiat administrateur';
  END IF;

  IF NOT public.is_events_service_active() THEN
    RETURN jsonb_build_object('success', false, 'code', 'EVENTS_SERVICE_DISABLED', 'message', 'Le module événements est désactivé.');
  END IF;

  -- Verrouillage strict : 1) events -> 2) event_registration_settings
  SELECT e.id, e.title, e.status, e.starts_at
  INTO v_event
  FROM public.events e
  WHERE e.id = p_event_id
  FOR UPDATE;

  IF v_event IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'EVENT_NOT_FOUND', 'message', 'Événement introuvable.');
  END IF;

  IF v_event.status = 'cancelled'::public.event_status THEN
    RETURN jsonb_build_object('success', false, 'code', 'EVENT_CANCELLED', 'message', 'Impossible d''ajouter un participant sur un événement annulé.');
  END IF;

  IF v_event.status <> 'published'::public.event_status THEN
    RETURN jsonb_build_object('success', false, 'code', 'EVENT_NOT_PUBLISHED', 'message', 'L''événement doit être au statut published pour recevoir des inscriptions.');
  END IF;

  SELECT s.*
  INTO v_settings
  FROM public.event_registration_settings s
  WHERE s.event_id = p_event_id
  FOR UPDATE;

  IF v_settings IS NULL OR v_settings.capacity_mode NOT IN ('limited', 'unlimited') THEN
    RETURN jsonb_build_object('success', false, 'code', 'EVENT_NOT_CONFIGURED', 'message', 'Configurez d''abord la capacité et les tarifs dans event_registration_settings.');
  END IF;

  IF v_settings.cancelled_at IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'EVENT_CANCELLED', 'message', 'Impossible d''ajouter un participant sur un événement annulé.');
  END IF;

  IF v_settings.capacity_mode = 'limited' THEN
    SELECT COUNT(*)::INTEGER
    INTO v_confirmed_count
    FROM public.event_registrations r
    WHERE r.event_id = p_event_id
      AND r.booking_status = 'confirmed';

    IF v_confirmed_count + v_participants_count > v_settings.max_capacity THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'INSUFFICIENT_CAPACITY',
        'message', pg_catalog.format('Capacité insuffisante : %s/%s places déjà confirmées.', v_confirmed_count, v_settings.max_capacity)
      );
    END IF;
  END IF;

  v_token_expires_at := GREATEST(v_now + INTERVAL '30 days', COALESCE(v_event.starts_at, v_now) + INTERVAL '30 days');

  -- Bloc atomique (savepoint tout-ou-rien : dossier + N participants + éventuels event_payment_history)
  BEGIN
    v_attempt := 0;
    LOOP
      v_attempt := v_attempt + 1;
      v_group_ref := public.generate_event_booking_code('DOS');
      v_group_raw_token := pg_catalog.encode(gen_random_bytes(32), 'hex');
      v_group_token_hash := public.hash_event_access_token(v_group_raw_token);

      BEGIN
        INSERT INTO public.event_registration_groups (
          group_reference, event_id, booked_by_user_id,
          booker_first_name, booker_last_name, booker_email, booker_phone,
          group_access_token_hash, token_expires_at,
          source, execution_channel, consent_contact
        )
        VALUES (
          v_group_ref, p_event_id, v_booked_by_user_id,
          v_booker_first, v_booker_last, v_booker_email, v_booker_phone,
          v_group_token_hash, v_token_expires_at,
          'admin_manual', v_admin.execution_channel, TRUE
        )
        RETURNING id INTO v_group_id;
        EXIT;
      EXCEPTION
        WHEN unique_violation THEN
          GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
          IF v_attempt < 5 AND v_constraint IN (
            'event_registration_groups_group_reference_key',
            'event_registration_groups_group_access_token_hash_key'
          ) THEN
            CONTINUE;
          END IF;
          RAISE;
      END;
    END LOOP;

    FOR v_item IN SELECT value FROM jsonb_array_elements(p_participants)
    LOOP
      v_idx := v_idx + 1;
      IF v_item IS NULL OR jsonb_typeof(v_item) <> 'object' THEN
        RAISE EXCEPTION 'INVALID_PARTICIPANT_OBJECT: format invalide pour le participant #%.', v_idx;
      END IF;
      v_part_user_id := NULLIF(pg_catalog.btrim(COALESCE(v_item->>'participant_user_id', '')), '')::UUID;
      v_is_free := COALESCE((v_item->>'is_free')::BOOLEAN, FALSE);
      v_part_first := pg_catalog.btrim(COALESCE(v_item->>'first_name', ''));
      v_part_last := pg_catalog.btrim(COALESCE(v_item->>'last_name', ''));
      v_part_email := NULLIF(pg_catalog.lower(pg_catalog.btrim(COALESCE(v_item->>'email', ''))), '');
      v_part_phone := NULLIF(pg_catalog.btrim(COALESCE(v_item->>'phone', '')), '');
      v_part_notes := NULLIF(pg_catalog.btrim(COALESCE(v_item->>'notes', '')), '');
      v_admin_notes := NULLIF(pg_catalog.btrim(COALESCE(v_item->>'admin_notes', '')), '');

      IF pg_catalog.length(v_part_first) = 0 OR pg_catalog.length(v_part_last) = 0 THEN
        RAISE EXCEPTION 'INVALID_PARTICIPANT_NAME: prénom et nom requis pour le participant #%.', v_idx;
      END IF;

      IF NULLIF(pg_catalog.btrim(COALESCE(v_item->>'birth_date', '')), '') IS NOT NULL THEN
        v_birth_date := (pg_catalog.btrim(v_item->>'birth_date'))::DATE;
      ELSE
        v_birth_date := NULL;
      END IF;

      IF v_part_email IS NULL OR v_part_email = v_booker_email THEN
        v_uses_booker_contact := TRUE;
        v_eff_email := v_booker_email;
        v_eff_phone := COALESCE(v_part_phone, v_booker_phone);
      ELSE
        IF POSITION('@' IN v_part_email) <= 1 OR v_part_email ~ '\s' THEN
          RAISE EXCEPTION 'INVALID_PARTICIPANT_EMAIL: e-mail invalide pour le participant #%.', v_idx;
        END IF;
        v_uses_booker_contact := FALSE;
        v_eff_email := v_part_email;
        v_eff_phone := COALESCE(v_part_phone, v_booker_phone);
      END IF;

      IF v_is_free THEN
        v_part_type := CASE WHEN v_part_user_id IS NOT NULL THEN 'member' ELSE 'external' END;
        v_tariff_tier := 'free';
        v_plan_code := NULL;
        v_amount_cents := 0;
        v_pay_status := 'not_applicable';
        v_pay_method := NULL;
        v_paid_amount := 0;
        v_paid_at := NULL;
        v_paid_by := NULL;
      ELSE
        SELECT t.*
        INTO v_tariff
        FROM public.compute_event_participant_tariff(p_event_id, v_part_user_id) t;

        v_part_type := v_tariff.participant_type;
        v_tariff_tier := v_tariff.applied_tariff_tier;
        v_plan_code := v_tariff.applied_plan_code;
        v_amount_cents := v_tariff.amount_cents;

        IF p_mark_paid_immediately AND v_amount_cents > 0 THEN
          v_pay_status := 'paid';
          v_pay_method := 'cash';
          v_paid_amount := v_amount_cents;
          v_paid_at := v_now;
          v_paid_by := v_admin.admin_id;
        ELSE
          v_pay_status := v_tariff.payment_status;
          v_pay_method := v_tariff.payment_method;
          v_paid_amount := 0;
          v_paid_at := NULL;
          v_paid_by := NULL;
        END IF;
      END IF;

      v_attempt := 0;
      LOOP
        v_attempt := v_attempt + 1;
        v_reg_ref := public.generate_event_booking_code('EVT');
        v_part_raw_token := pg_catalog.encode(gen_random_bytes(32), 'hex');
        v_part_token_hash := public.hash_event_access_token(v_part_raw_token);

        BEGIN
          INSERT INTO public.event_registrations (
            booking_reference, registration_group_id, event_id,
            booked_by_user_id, participant_user_id,
            participant_type, applied_tariff_tier, applied_plan_code,
            participant_first_name, participant_last_name,
            participant_email, participant_phone,
            uses_booker_contact, effective_contact_email, effective_contact_phone,
            participant_birth_date, booking_status,
            payment_status, payment_method, amount_cents,
            paid_amount_cents, paid_at, paid_recorded_by,
            refund_status, refunded_amount_cents, attendance_status,
            access_token_hash, token_expires_at, execution_channel,
            participant_notes, admin_notes
          )
          VALUES (
            v_reg_ref, v_group_id, p_event_id,
            v_booked_by_user_id, v_part_user_id,
            v_part_type, v_tariff_tier, v_plan_code,
            v_part_first, v_part_last,
            v_part_email, v_part_phone,
            v_uses_booker_contact, v_eff_email, v_eff_phone,
            v_birth_date, 'confirmed',
            v_pay_status, v_pay_method, v_amount_cents,
            v_paid_amount, v_paid_at, v_paid_by,
            'none', 0, 'pending',
            v_part_token_hash, v_token_expires_at, v_admin.execution_channel,
            v_part_notes, v_admin_notes
          )
          RETURNING id INTO v_reg_id;
          EXIT;
        EXCEPTION
          WHEN unique_violation THEN
            GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
            IF v_attempt < 5 AND v_constraint IN (
              'event_registrations_booking_reference_key',
              'event_registrations_access_token_hash_key'
            ) THEN
              CONTINUE;
            END IF;
            RAISE;
        END;
      END LOOP;

      -- Encaissement immédiat => entrée obligatoire dans event_payment_history (même transaction)
      IF v_pay_status = 'paid' THEN
        INSERT INTO public.event_payment_history (
          registration_id, event_id, action,
          previous_payment_status, new_payment_status, payment_method,
          previous_amount_cents, new_amount_cents,
          recorded_by, execution_channel, reason
        )
        VALUES (
          v_reg_id, p_event_id, 'marked_paid',
          'pending', 'paid', 'cash',
          0, v_amount_cents,
          v_admin.admin_id, v_admin.execution_channel, v_clean_payment_reason
        );
      END IF;

      v_created := v_created || jsonb_build_array(
        jsonb_build_object(
          'id', v_reg_id,
          'booking_reference', v_reg_ref,
          'participant_first_name', v_part_first,
          'participant_last_name', v_part_last,
          'participant_type', v_part_type,
          'applied_tariff_tier', v_tariff_tier,
          'applied_plan_code', v_plan_code,
          'amount_cents', v_amount_cents,
          'payment_status', v_pay_status,
          'paid_amount_cents', v_paid_amount
        )
      );
    END LOOP;

  EXCEPTION
    WHEN unique_violation THEN
      GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
      IF v_constraint IN ('uq_event_reg_active_person', 'uq_event_reg_active_participant_user') THEN
        RETURN jsonb_build_object('success', false, 'code', 'DUPLICATE_PARTICIPANT', 'message', 'Un participant est déjà inscrit sur cet événement.');
      END IF;
      RETURN jsonb_build_object('success', false, 'code', 'UNIQUE_CONFLICT', 'message', 'Conflit d''unicité lors de la création.');
    WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_FORMAT', 'message', 'Format UUID, booléen ou date de naissance invalide.');
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_err_msg = MESSAGE_TEXT;
      IF v_err_msg LIKE 'EXTERNAL_REGISTRATION_DISABLED:%' THEN
        RETURN jsonb_build_object('success', false, 'code', 'EXTERNAL_REGISTRATION_DISABLED', 'message', 'Les inscriptions externes sont désactivées pour cet événement.');
      ELSIF v_err_msg LIKE 'PARTICIPANT_ACCOUNT_NOT_FOUND:%' THEN
        RETURN jsonb_build_object('success', false, 'code', 'PARTICIPANT_ACCOUNT_NOT_FOUND', 'message', 'Un compte membre participant est introuvable ou supprimé.');
      ELSIF v_err_msg LIKE 'EVENT_FULL:%' THEN
        RETURN jsonb_build_object('success', false, 'code', 'EVENT_FULL', 'message', 'La capacité maximale de cet événement est atteinte.');
      ELSIF v_err_msg LIKE 'INVALID_PARTICIPANT_%' THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_PARTICIPANT_DATA', 'message', v_err_msg);
      END IF;
      RETURN jsonb_build_object('success', false, 'code', 'ADMIN_CREATE_FAILED', 'message', v_err_msg);
  END;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'CREATED',
    'message', pg_catalog.format('%s participant(s) ajouté(s) manuellement.', v_participants_count),
    'data', jsonb_build_object(
      'group_id', v_group_id,
      'group_reference', v_group_ref,
      'registrations', v_created
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_create_event_registrations(UUID, UUID, JSONB, JSONB, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_event_registrations(UUID, UUID, JSONB, JSONB, BOOLEAN, TEXT) TO service_role;

-- RPC 10 : Rattachement administratif d'un participant à un compte membre existant
--   - Ne recalcule et ne modifie JAMAIS le tarif initial (amount_cents, applied_tariff_tier, applied_plan_code).
--   - Vérifie les droits réels du compte rattaché à titre informatif uniquement.
CREATE OR REPLACE FUNCTION public.admin_link_event_registration_member(
  p_actor_admin_id UUID,
  p_registration_id UUID,
  p_participant_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_admin RECORD;
  v_reg RECORD;
  v_elig RECORD;
  v_err_msg TEXT;
BEGIN
  SELECT a.admin_id, a.execution_channel
  INTO v_admin
  FROM public.resolve_verified_event_admin_actor(p_actor_admin_id) a;

  IF v_admin IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED_ADMIN', 'message', 'Privilèges administrateur actifs requis.');
  END IF;

  IF p_registration_id IS NULL OR p_participant_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_PAYLOAD', 'message', 'Identifiant d''inscription et compte membre requis.');
  END IF;

  SELECT r.*
  INTO v_reg
  FROM public.event_registrations r
  WHERE r.id = p_registration_id
  FOR UPDATE;

  IF v_reg IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'Inscription introuvable.');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM auth.users u
    WHERE u.id = p_participant_user_id
      AND u.deleted_at IS NULL
  ) THEN
    RETURN jsonb_build_object('success', false, 'code', 'MEMBER_NOT_FOUND', 'message', 'Compte membre introuvable ou supprimé.');
  END IF;

  IF v_reg.participant_user_id IS NOT DISTINCT FROM p_participant_user_id THEN
    SELECT e.is_eligible, e.applied_plan_code, e.applied_tier
    INTO v_elig
    FROM public.resolve_event_member_tariff(p_participant_user_id, v_reg.event_id) e;

    RETURN jsonb_build_object(
      'success', true,
      'code', 'ALREADY_LINKED',
      'message', 'Ce participant est déjà rattaché à ce compte membre.',
      'data', jsonb_build_object(
        'registration_id', v_reg.id,
        'participant_user_id', p_participant_user_id,
        'tariff_unchanged', true,
        'applied_tariff_tier', v_reg.applied_tariff_tier,
        'amount_cents', v_reg.amount_cents,
        'member_eligibility', jsonb_build_object(
          'is_eligible', COALESCE(v_elig.is_eligible, FALSE),
          'eligible_plan_code', v_elig.applied_plan_code,
          'eligible_tier', v_elig.applied_tier
        )
      )
    );
  END IF;

  IF v_reg.booking_status = 'confirmed' AND EXISTS (
    SELECT 1 FROM public.event_registrations other
    WHERE other.event_id = v_reg.event_id
      AND other.participant_user_id = p_participant_user_id
      AND other.booking_status = 'confirmed'
      AND other.id <> v_reg.id
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'MEMBER_ALREADY_REGISTERED',
      'message', 'Ce compte membre possède déjà une inscription confirmée sur cet événement.'
    );
  END IF;

  -- [IMP-5] Contrôle explicite de réassignation interdite avant UPDATE
  IF v_reg.participant_user_id IS NOT NULL
     AND v_reg.participant_user_id <> p_participant_user_id
     AND (
       v_reg.applied_tariff_tier = 'member'
       OR v_reg.payment_status = 'paid'
       OR v_reg.booking_status = 'cancelled'
       OR v_reg.refund_status <> 'none'
     ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'REASSIGNMENT_FORBIDDEN',
      'message', 'Impossible de réassigner une inscription déjà rattachée lorsqu''elle est au tarif membre, payée, annulée ou remboursée.'
    );
  END IF;

  -- Mise à jour purement identitaire (B2) : aucun champ financier modifié
  BEGIN
    UPDATE public.event_registrations
    SET participant_user_id = p_participant_user_id,
        participant_type = 'member'
    WHERE id = v_reg.id;
  EXCEPTION
    WHEN unique_violation THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'MEMBER_ALREADY_REGISTERED',
        'message', 'Ce compte membre possède déjà une inscription confirmée sur cet événement.'
      );
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_err_msg = MESSAGE_TEXT;
      RETURN jsonb_build_object('success', false, 'code', 'LINK_FAILED', 'message', v_err_msg);
  END;

  SELECT e.is_eligible, e.applied_plan_code, e.applied_tier
  INTO v_elig
  FROM public.resolve_event_member_tariff(p_participant_user_id, v_reg.event_id) e;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'MEMBER_LINKED',
    'message', 'Compte membre rattaché avec succès. Le tarif initial enregistré à la réservation a été conservé.',
    'data', jsonb_build_object(
      'registration_id', v_reg.id,
      'participant_user_id', p_participant_user_id,
      'participant_type', 'member',
      'tariff_unchanged', true,
      'applied_tariff_tier', v_reg.applied_tariff_tier,
      'applied_plan_code', v_reg.applied_plan_code,
      'amount_cents', v_reg.amount_cents,
      'member_eligibility', jsonb_build_object(
        'is_eligible', COALESCE(v_elig.is_eligible, FALSE),
        'eligible_plan_code', v_elig.applied_plan_code,
        'eligible_tier', v_elig.applied_tier
      )
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_link_event_registration_member(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_link_event_registration_member(UUID, UUID, UUID) TO service_role;

-- RPC 11 : Modification opérationnelle administrative (émargement, notes, coordonnées)
--   - Ne touche JAMAIS aux champs financiers, ni aux statuts paiement/remboursement/annulation.
CREATE OR REPLACE FUNCTION public.admin_update_event_registration(
  p_actor_admin_id UUID,
  p_registration_id UUID,
  p_updates JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_admin RECORD;
  v_reg RECORD;
  v_group RECORD;
  v_attendance TEXT;
  v_admin_notes TEXT;
  v_part_notes TEXT;
  v_part_email TEXT;
  v_part_phone TEXT;
  v_uses_booker BOOLEAN;
  v_eff_email TEXT;
  v_eff_phone TEXT;
  v_birth_date DATE;
  v_err_msg TEXT;
BEGIN
  SELECT a.admin_id, a.execution_channel
  INTO v_admin
  FROM public.resolve_verified_event_admin_actor(p_actor_admin_id) a;

  IF v_admin IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED_ADMIN', 'message', 'Privilèges administrateur actifs requis.');
  END IF;

  IF p_registration_id IS NULL OR p_updates IS NULL OR jsonb_typeof(p_updates) <> 'object' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_PAYLOAD', 'message', 'Données de mise à jour manquantes ou invalides (objet JSON attendu).');
  END IF;

  SELECT r.*
  INTO v_reg
  FROM public.event_registrations r
  WHERE r.id = p_registration_id
  FOR UPDATE;

  IF v_reg IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'Inscription introuvable.');
  END IF;

  SELECT g.* INTO v_group
  FROM public.event_registration_groups g
  WHERE g.id = v_reg.registration_group_id;

  v_attendance := COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_updates->>'attendance_status', '')), ''), v_reg.attendance_status);
  IF v_attendance NOT IN ('pending', 'present', 'absent') THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_ATTENDANCE', 'message', 'Statut de présence invalide.');
  END IF;

  v_admin_notes := CASE WHEN p_updates ? 'admin_notes' THEN NULLIF(pg_catalog.btrim(COALESCE(p_updates->>'admin_notes', '')), '') ELSE v_reg.admin_notes END;
  v_part_notes := CASE WHEN p_updates ? 'participant_notes' THEN NULLIF(pg_catalog.btrim(COALESCE(p_updates->>'participant_notes', '')), '') ELSE v_reg.participant_notes END;
  v_part_email := CASE WHEN p_updates ? 'participant_email' THEN NULLIF(pg_catalog.lower(pg_catalog.btrim(COALESCE(p_updates->>'participant_email', ''))), '') ELSE v_reg.participant_email END;
  v_part_phone := CASE WHEN p_updates ? 'participant_phone' THEN NULLIF(pg_catalog.btrim(COALESCE(p_updates->>'participant_phone', '')), '') ELSE v_reg.participant_phone END;

  IF p_updates ? 'participant_birth_date' THEN
    BEGIN
      v_birth_date := NULLIF(pg_catalog.btrim(COALESCE(p_updates->>'participant_birth_date', '')), '')::DATE;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_BIRTH_DATE', 'message', 'Date de naissance invalide.');
    END;
  ELSE
    v_birth_date := v_reg.participant_birth_date;
  END IF;

  IF v_part_email IS NULL OR v_part_email = pg_catalog.lower(pg_catalog.btrim(v_group.booker_email)) THEN
    v_uses_booker := TRUE;
    v_eff_email := pg_catalog.lower(pg_catalog.btrim(v_group.booker_email));
    v_eff_phone := COALESCE(v_part_phone, v_group.booker_phone);
  ELSE
    IF POSITION('@' IN v_part_email) <= 1 OR v_part_email ~ '\s' THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_EMAIL', 'message', 'Adresse e-mail participant invalide.');
    END IF;
    v_uses_booker := FALSE;
    v_eff_email := v_part_email;
    v_eff_phone := COALESCE(v_part_phone, v_group.booker_phone);
  END IF;

  BEGIN
    UPDATE public.event_registrations
    SET attendance_status = v_attendance,
        admin_notes = v_admin_notes,
        participant_notes = v_part_notes,
        participant_email = v_part_email,
        participant_phone = v_part_phone,
        uses_booker_contact = v_uses_booker,
        effective_contact_email = v_eff_email,
        effective_contact_phone = v_eff_phone,
        participant_birth_date = v_birth_date
    WHERE id = v_reg.id;
  EXCEPTION
    WHEN unique_violation THEN
      RETURN jsonb_build_object('success', false, 'code', 'DUPLICATE_PARTICIPANT', 'message', 'Ces coordonnées correspondent déjà à une autre inscription confirmée sur cet événement.');
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_err_msg = MESSAGE_TEXT;
      RETURN jsonb_build_object('success', false, 'code', 'UPDATE_FAILED', 'message', v_err_msg);
  END;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'UPDATED',
    'message', 'Inscription mise à jour.',
    'data', jsonb_build_object('registration_id', v_reg.id, 'attendance_status', v_attendance)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_event_registration(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_event_registration(UUID, UUID, JSONB) TO service_role;

-- RPC 12 : Enregistrement d'un paiement en espèces intégral ou correction contrôlée paid -> pending
--   - Écrit systématiquement une ligne immuable dans event_payment_history.
--   - Interdit paid -> pending si cancelled, refund_status <> none ou remboursement existant.
CREATE OR REPLACE FUNCTION public.admin_record_event_cash_payment(
  p_actor_admin_id UUID,
  p_registration_id UUID,
  p_target_status TEXT,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_admin RECORD;
  v_reg RECORD;
  v_clean_target TEXT := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_target_status, '')));
  v_clean_reason TEXT := pg_catalog.btrim(COALESCE(p_reason, ''));
  v_has_refund BOOLEAN := FALSE;
  v_err_msg TEXT;
BEGIN
  SELECT a.admin_id, a.execution_channel
  INTO v_admin
  FROM public.resolve_verified_event_admin_actor(p_actor_admin_id) a;

  IF v_admin IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED_ADMIN', 'message', 'Privilèges administrateur actifs requis.');
  END IF;

  IF p_registration_id IS NULL OR v_clean_target NOT IN ('paid', 'pending') THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_PAYLOAD', 'message', 'Statut de paiement cible invalide (attendu : paid ou pending).');
  END IF;

  IF pg_catalog.length(v_clean_reason) < 3 THEN
    RETURN jsonb_build_object('success', false, 'code', 'REASON_REQUIRED', 'message', 'Un motif d''au moins 3 caractères est obligatoire pour toute écriture financière.');
  END IF;

  SELECT r.*
  INTO v_reg
  FROM public.event_registrations r
  WHERE r.id = p_registration_id
  FOR UPDATE;

  IF v_reg IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'Inscription introuvable.');
  END IF;

  IF v_reg.amount_cents = 0 OR v_reg.payment_status = 'not_applicable' THEN
    RETURN jsonb_build_object('success', false, 'code', 'PAYMENT_NOT_APPLICABLE', 'message', 'Cette inscription est gratuite et ne requiert aucun encaissement.');
  END IF;

  IF v_clean_target = 'paid' THEN
    IF v_reg.booking_status = 'cancelled' THEN
      RETURN jsonb_build_object('success', false, 'code', 'CANNOT_PAY_CANCELLED', 'message', 'Impossible d''encaisser une réservation annulée.');
    END IF;

    IF v_reg.payment_status = 'paid' THEN
      RETURN jsonb_build_object(
        'success', true,
        'code', 'ALREADY_PAID',
        'already_paid', true,
        'message', 'Le paiement en espèces de cette réservation est déjà enregistré.',
        'data', jsonb_build_object('registration_id', v_reg.id, 'paid_amount_cents', v_reg.paid_amount_cents, 'paid_at', v_reg.paid_at)
      );
    END IF;

    BEGIN
      UPDATE public.event_registrations
      SET payment_status = 'paid',
          payment_method = 'cash',
          paid_amount_cents = v_reg.amount_cents,
          paid_at = v_now,
          paid_recorded_by = v_admin.admin_id
      WHERE id = v_reg.id;

      INSERT INTO public.event_payment_history (
        registration_id, event_id, action,
        previous_payment_status, new_payment_status, payment_method,
        previous_amount_cents, new_amount_cents,
        recorded_by, execution_channel, reason
      )
      VALUES (
        v_reg.id, v_reg.event_id, 'marked_paid',
        'pending', 'paid', 'cash',
        0, v_reg.amount_cents,
        v_admin.admin_id, v_admin.execution_channel, v_clean_reason
      );
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_err_msg = MESSAGE_TEXT;
        RETURN jsonb_build_object('success', false, 'code', 'PAYMENT_RECORD_FAILED', 'message', v_err_msg);
    END;

    RETURN jsonb_build_object(
      'success', true,
      'code', 'PAYMENT_RECORDED',
      'message', 'Paiement en espèces intégral enregistré avec succès.',
      'data', jsonb_build_object(
        'registration_id', v_reg.id,
        'payment_status', 'paid',
        'paid_amount_cents', v_reg.amount_cents,
        'paid_at', v_now
      )
    );
  END IF;

  -- v_clean_target = 'pending' (correction d'encaissement avant annulation/remboursement uniquement)
  IF v_reg.payment_status = 'pending' THEN
    RETURN jsonb_build_object('success', true, 'code', 'ALREADY_PENDING', 'message', 'Cette réservation est déjà en attente de paiement.');
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.event_cash_refunds c WHERE c.registration_id = v_reg.id
  ) INTO v_has_refund;

  IF v_reg.booking_status = 'cancelled' OR v_reg.refund_status <> 'none' OR v_has_refund THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'CANNOT_REVERT_PAYMENT',
      'message', 'Impossible de repasser le paiement à pending sur une réservation annulée, à rembourser ou déjà remboursée.'
    );
  END IF;

  BEGIN
    UPDATE public.event_registrations
    SET payment_status = 'pending',
        payment_method = 'cash',
        paid_amount_cents = 0,
        paid_at = NULL,
        paid_recorded_by = NULL
    WHERE id = v_reg.id;

    INSERT INTO public.event_payment_history (
      registration_id, event_id, action,
      previous_payment_status, new_payment_status, payment_method,
      previous_amount_cents, new_amount_cents,
      recorded_by, execution_channel, reason
    )
    VALUES (
      v_reg.id, v_reg.event_id, 'reverted_pending',
      'paid', 'pending', 'cash',
      v_reg.paid_amount_cents, 0,
      v_admin.admin_id, v_admin.execution_channel, v_clean_reason
    );
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_err_msg = MESSAGE_TEXT;
      RETURN jsonb_build_object('success', false, 'code', 'PAYMENT_REVERT_FAILED', 'message', v_err_msg);
  END;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'PAYMENT_REVERTED',
    'message', 'Paiement repassé en attente et tracé dans l''historique financier.',
    'data', jsonb_build_object('registration_id', v_reg.id, 'payment_status', 'pending')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_record_event_cash_payment(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_record_event_cash_payment(UUID, UUID, TEXT, TEXT) TO service_role;

-- RPC 13 : Annulation administrative individuelle (sans restriction de délai)
CREATE OR REPLACE FUNCTION public.admin_cancel_event_registration(
  p_actor_admin_id UUID,
  p_registration_id UUID,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_admin RECORD;
  v_event_id UUID;
  v_reg RECORD;
  v_next_refund_status TEXT;
  v_clean_reason TEXT := pg_catalog.btrim(COALESCE(p_reason, ''));
BEGIN
  SELECT a.admin_id, a.execution_channel
  INTO v_admin
  FROM public.resolve_verified_event_admin_actor(p_actor_admin_id) a;

  IF v_admin IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED_ADMIN', 'message', 'Privilèges administrateur actifs requis.');
  END IF;

  IF p_registration_id IS NULL OR pg_catalog.length(v_clean_reason) < 3 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_PAYLOAD', 'message', 'Identifiant d''inscription et motif (>= 3 car.) requis.');
  END IF;

  SELECT r.event_id INTO v_event_id
  FROM public.event_registrations r
  WHERE r.id = p_registration_id;

  IF v_event_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'Inscription introuvable.');
  END IF;

  -- Verrouillage strict : 1) events -> 2) event_registration_settings -> 3) event_registrations
  PERFORM 1 FROM public.events e WHERE e.id = v_event_id FOR UPDATE;
  PERFORM 1 FROM public.event_registration_settings s WHERE s.event_id = v_event_id FOR UPDATE;

  SELECT r.*
  INTO v_reg
  FROM public.event_registrations r
  WHERE r.id = p_registration_id
  FOR UPDATE;

  IF v_reg.booking_status = 'cancelled' THEN
    RETURN jsonb_build_object(
      'success', true,
      'code', 'ALREADY_CANCELLED',
      'already_cancelled', true,
      'message', 'Cette inscription était déjà annulée.',
      'data', jsonb_build_object('registration_id', v_reg.id, 'refund_status', v_reg.refund_status)
    );
  END IF;

  v_next_refund_status := CASE WHEN v_reg.payment_status = 'paid' THEN 'to_refund' ELSE 'none' END;

  UPDATE public.event_registrations
  SET booking_status = 'cancelled',
      cancelled_at = GREATEST(v_now, v_reg.created_at),
      cancellation_reason = v_clean_reason,
      cancelled_by = v_admin.admin_id,
      cancelled_by_role = 'admin',
      refund_status = v_next_refund_status
  WHERE id = v_reg.id;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'CANCELLED',
    'already_cancelled', false,
    'message', CASE
      WHEN v_next_refund_status = 'to_refund'
        THEN 'Inscription annulée et place libérée. Un remboursement en espèces est à enregistrer.'
      ELSE 'Inscription annulée et place libérée.'
    END,
    'data', jsonb_build_object(
      'event_id', v_reg.event_id,
      'registration_id', v_reg.id,
      'booking_reference', v_reg.booking_reference,
      'payment_status', v_reg.payment_status,
      'paid_amount_cents', v_reg.paid_amount_cents,
      'refund_status', v_next_refund_status
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_cancel_event_registration(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_cancel_event_registration(UUID, UUID, TEXT) TO service_role;

-- RPC 14 : Annulation administrative d'un groupe entier
CREATE OR REPLACE FUNCTION public.admin_cancel_event_registration_group(
  p_actor_admin_id UUID,
  p_registration_group_id UUID,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_admin RECORD;
  v_event_id UUID;
  v_group RECORD;
  v_reg RECORD;
  v_cancelled_count INTEGER := 0;
  v_already_cancelled_count INTEGER := 0;
  v_to_refund_count INTEGER := 0;
  v_next_refund_status TEXT;
  v_clean_reason TEXT := pg_catalog.btrim(COALESCE(p_reason, ''));
BEGIN
  SELECT a.admin_id, a.execution_channel
  INTO v_admin
  FROM public.resolve_verified_event_admin_actor(p_actor_admin_id) a;

  IF v_admin IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED_ADMIN', 'message', 'Privilèges administrateur actifs requis.');
  END IF;

  IF p_registration_group_id IS NULL OR pg_catalog.length(v_clean_reason) < 3 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_PAYLOAD', 'message', 'Identifiant de dossier et motif (>= 3 car.) requis.');
  END IF;

  SELECT g.event_id INTO v_event_id
  FROM public.event_registration_groups g
  WHERE g.id = p_registration_group_id;

  IF v_event_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'Dossier introuvable.');
  END IF;

  -- Verrouillage strict : 1) events -> 2) event_registration_settings -> 3) event_registrations ORDER BY id
  PERFORM 1 FROM public.events e WHERE e.id = v_event_id FOR UPDATE;
  PERFORM 1 FROM public.event_registration_settings s WHERE s.event_id = v_event_id FOR UPDATE;

  SELECT g.* INTO v_group
  FROM public.event_registration_groups g
  WHERE g.id = p_registration_group_id;

  FOR v_reg IN
    SELECT r.*
    FROM public.event_registrations r
    WHERE r.registration_group_id = p_registration_group_id
    ORDER BY r.id ASC
    FOR UPDATE
  LOOP
    IF v_reg.booking_status = 'cancelled' THEN
      v_already_cancelled_count := v_already_cancelled_count + 1;
      CONTINUE;
    END IF;

    v_next_refund_status := CASE WHEN v_reg.payment_status = 'paid' THEN 'to_refund' ELSE 'none' END;

    UPDATE public.event_registrations
    SET booking_status = 'cancelled',
        cancelled_at = GREATEST(v_now, v_reg.created_at),
        cancellation_reason = v_clean_reason,
        cancelled_by = v_admin.admin_id,
        cancelled_by_role = 'admin',
        refund_status = v_next_refund_status
    WHERE id = v_reg.id;

    v_cancelled_count := v_cancelled_count + 1;
    IF v_next_refund_status = 'to_refund' THEN
      v_to_refund_count := v_to_refund_count + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'code', CASE WHEN v_cancelled_count = 0 THEN 'ALREADY_CANCELLED' ELSE 'GROUP_CANCELLED' END,
    'message', CASE
      WHEN v_cancelled_count = 0 THEN 'Toutes les inscriptions de ce dossier étaient déjà annulées.'
      ELSE pg_catalog.format('%s inscription(s) du dossier annulée(s) et place(s) libérée(s).', v_cancelled_count)
    END,
    'data', jsonb_build_object(
      'event_id', v_event_id,
      'group_id', v_group.id,
      'group_reference', v_group.group_reference,
      'cancelled_count', v_cancelled_count,
      'already_cancelled_count', v_already_cancelled_count,
      'to_refund_count', v_to_refund_count
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_cancel_event_registration_group(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_cancel_event_registration_group(UUID, UUID, TEXT) TO service_role;

-- RPC 15 : Enregistrement d'un remboursement en espèces intégral V1
--   - Insère dans event_cash_refunds (source de vérité immuable -> sync auto refund_status = 'refunded').
--   - Insère simultanément 'cash_refund_recorded' dans event_payment_history.
--   - Ne modifie JAMAIS payment_status = 'paid' ni paid_amount_cents.
CREATE OR REPLACE FUNCTION public.admin_record_event_cash_refund(
  p_actor_admin_id UUID,
  p_registration_id UUID,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_admin RECORD;
  v_reg RECORD;
  v_refund_id UUID;
  v_refunded_at TIMESTAMPTZ;
  v_clean_reason TEXT := pg_catalog.btrim(COALESCE(p_reason, ''));
  v_err_msg TEXT;
BEGIN
  SELECT a.admin_id, a.execution_channel
  INTO v_admin
  FROM public.resolve_verified_event_admin_actor(p_actor_admin_id) a;

  IF v_admin IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED_ADMIN', 'message', 'Privilèges administrateur actifs requis.');
  END IF;

  IF p_registration_id IS NULL OR pg_catalog.length(v_clean_reason) < 3 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_PAYLOAD', 'message', 'Identifiant d''inscription et motif (>= 3 car.) requis.');
  END IF;

  SELECT r.*
  INTO v_reg
  FROM public.event_registrations r
  WHERE r.id = p_registration_id
  FOR UPDATE;

  IF v_reg IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'Inscription introuvable.');
  END IF;

  IF v_reg.booking_status <> 'cancelled' THEN
    RETURN jsonb_build_object('success', false, 'code', 'REFUND_REQUIRES_CANCELLED', 'message', 'Impossible de rembourser une réservation encore confirmée : annulez-la d''abord.');
  END IF;

  IF v_reg.payment_status <> 'paid' OR v_reg.paid_amount_cents <= 0 THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_PAID', 'message', 'Aucun encaissement espèces à rembourser sur cette réservation.');
  END IF;

  IF v_reg.refund_status = 'refunded' THEN
    RETURN jsonb_build_object('success', false, 'code', 'ALREADY_REFUNDED', 'message', 'Cette réservation a déjà été intégralement remboursée.');
  END IF;

  IF v_reg.refund_status <> 'to_refund' THEN
    RETURN jsonb_build_object('success', false, 'code', 'REFUND_STATUS_NOT_ELIGIBLE', 'message', 'Le remboursement exige le statut préalable to_refund.');
  END IF;

  v_refunded_at := GREATEST(v_now, COALESCE(v_reg.paid_at, v_now), COALESCE(v_reg.cancelled_at, v_now));

  BEGIN
    INSERT INTO public.event_cash_refunds (
      registration_id, event_id, refund_method, refund_amount_cents,
      recorded_by, execution_channel, reason, refunded_at
    )
    VALUES (
      v_reg.id, v_reg.event_id, 'cash', v_reg.paid_amount_cents,
      v_admin.admin_id, v_admin.execution_channel, v_clean_reason, v_refunded_at
    )
    RETURNING id INTO v_refund_id;

    INSERT INTO public.event_payment_history (
      registration_id, event_id, action,
      previous_payment_status, new_payment_status, payment_method,
      previous_amount_cents, new_amount_cents,
      recorded_by, execution_channel, reason
    )
    VALUES (
      v_reg.id, v_reg.event_id, 'cash_refund_recorded',
      'paid', 'paid', 'cash',
      v_reg.paid_amount_cents, v_reg.paid_amount_cents,
      v_admin.admin_id, v_admin.execution_channel, v_clean_reason
    );
  EXCEPTION
    WHEN unique_violation THEN
      RETURN jsonb_build_object('success', false, 'code', 'ALREADY_REFUNDED', 'message', 'Un remboursement existe déjà pour cette réservation.');
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_err_msg = MESSAGE_TEXT;
      RETURN jsonb_build_object('success', false, 'code', 'REFUND_FAILED', 'message', v_err_msg);
  END;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'REFUND_RECORDED',
    'message', 'Remboursement intégral en espèces enregistré et historisé.',
    'data', jsonb_build_object(
      'refund_id', v_refund_id,
      'registration_id', v_reg.id,
      'refund_amount_cents', v_reg.paid_amount_cents,
      'refund_status', 'refunded',
      'refunded_at', v_refunded_at
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_record_event_cash_refund(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_record_event_cash_refund(UUID, UUID, TEXT) TO service_role;

-- RPC 16 : Annulation globale administrative d'un événement
--   - Utilise public.events.status = 'cancelled'::public.event_status.
--   - Désactive immédiatement les inscriptions et enregistre cancelled_at / cancellation_reason.
--   - Annule toutes les réservations confirmées (cancelled_by_role = 'event_cancelled'),
--     libère les places et bascule les réservations payées à refund_status = 'to_refund'.
--   - Conserve intégralement tous les paiements initiaux et historiques financiers.
CREATE OR REPLACE FUNCTION public.admin_cancel_event(
  p_actor_admin_id UUID,
  p_event_id UUID,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_admin RECORD;
  v_event RECORD;
  v_settings public.event_registration_settings%ROWTYPE;
  v_has_settings BOOLEAN := FALSE;
  v_reg RECORD;
  v_clean_reason TEXT := pg_catalog.btrim(COALESCE(p_reason, ''));
  v_cancelled_count INTEGER := 0;
  v_to_refund_count INTEGER := 0;
  v_to_refund_cents INTEGER := 0;
  v_next_refund_status TEXT;
  v_affected_contacts JSONB := '[]'::JSONB;
BEGIN
  SELECT a.admin_id, a.execution_channel
  INTO v_admin
  FROM public.resolve_verified_event_admin_actor(p_actor_admin_id) a;

  IF v_admin IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHORIZED_ADMIN', 'message', 'Privilèges administrateur actifs requis.');
  END IF;

  IF p_event_id IS NULL OR pg_catalog.length(v_clean_reason) < 3 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_PAYLOAD', 'message', 'Identifiant d''événement et motif d''annulation (>= 3 car.) requis.');
  END IF;

  -- Verrouillage strict : 1) events -> 2) event_registration_settings -> 3) event_registrations ORDER BY id
  SELECT e.id, e.title, e.slug, e.status, e.starts_at
  INTO v_event
  FROM public.events e
  WHERE e.id = p_event_id
  FOR UPDATE;

  IF v_event IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'EVENT_NOT_FOUND', 'message', 'Événement introuvable.');
  END IF;

  SELECT s.*
  INTO v_settings
  FROM public.event_registration_settings s
  WHERE s.event_id = p_event_id
  FOR UPDATE;
  v_has_settings := FOUND;

  IF v_event.status = 'cancelled'::public.event_status OR (v_has_settings AND v_settings.cancelled_at IS NOT NULL) THEN
    RETURN jsonb_build_object('success', false, 'code', 'EVENT_ALREADY_CANCELLED', 'message', 'Cet événement est déjà annulé.');
  END IF;

  -- 1. Enregistrer l'annulation dans event_registration_settings (prioritaire)
  IF NOT v_has_settings THEN
    INSERT INTO public.event_registration_settings (
      event_id, registration_enabled, capacity_mode, cancelled_at, cancellation_reason
    )
    VALUES (
      p_event_id, FALSE, 'unconfigured', v_now, v_clean_reason
    );
  ELSE
    UPDATE public.event_registration_settings
    SET registration_enabled = FALSE,
        cancelled_at = v_now,
        cancellation_reason = v_clean_reason,
        updated_at = v_now
    WHERE event_id = p_event_id;
  END IF;

  -- 2. Basculer public.events au statut existant 'cancelled'
  UPDATE public.events
  SET status = 'cancelled'::public.event_status,
      updated_at = v_now
  WHERE id = p_event_id;

  -- 3. Annuler de manière contrôlée toutes les réservations confirmées
  FOR v_reg IN
    SELECT r.*
    FROM public.event_registrations r
    WHERE r.event_id = p_event_id
      AND r.booking_status = 'confirmed'
    ORDER BY r.id ASC
    FOR UPDATE
  LOOP
    v_next_refund_status := CASE WHEN v_reg.payment_status = 'paid' THEN 'to_refund' ELSE 'none' END;

    UPDATE public.event_registrations
    SET booking_status = 'cancelled',
        cancelled_at = GREATEST(v_now, v_reg.created_at),
        cancellation_reason = v_clean_reason,
        cancelled_by = v_admin.admin_id,
        cancelled_by_role = 'event_cancelled',
        refund_status = v_next_refund_status
    WHERE id = v_reg.id;

    v_cancelled_count := v_cancelled_count + 1;
    IF v_next_refund_status = 'to_refund' THEN
      v_to_refund_count := v_to_refund_count + 1;
      v_to_refund_cents := v_to_refund_cents + v_reg.paid_amount_cents;
    END IF;

    v_affected_contacts := v_affected_contacts || jsonb_build_array(
      jsonb_build_object(
        'registration_id', v_reg.id,
        'booking_reference', v_reg.booking_reference,
        'participant_first_name', v_reg.participant_first_name,
        'participant_last_name', v_reg.participant_last_name,
        'effective_contact_email', v_reg.effective_contact_email,
        'payment_status', v_reg.payment_status,
        'paid_amount_cents', v_reg.paid_amount_cents,
        'refund_status', v_next_refund_status
      )
    );
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'EVENT_CANCELLED',
    'message', pg_catalog.format('Événement annulé. %s réservation(s) annulée(s), dont %s à rembourser en espèces.', v_cancelled_count, v_to_refund_count),
    'data', jsonb_build_object(
      'event_id', v_event.id,
      'event_title', v_event.title,
      'event_slug', v_event.slug,
      'cancelled_at', v_now,
      'cancellation_reason', v_clean_reason,
      'cancelled_registrations_count', v_cancelled_count,
      'to_refund_count', v_to_refund_count,
      'to_refund_cents', v_to_refund_cents,
      'affected_participants', v_affected_contacts
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_cancel_event(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_cancel_event(UUID, UUID, TEXT) TO service_role;

COMMIT;
