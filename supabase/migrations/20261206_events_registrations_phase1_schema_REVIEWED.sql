-- =============================================================================
-- STRIKING CAMP — SYSTÈME D'ÉVÉNEMENTS & RÉSERVATIONS (PHASE 1 : SCHÉMA & SÉCURITÉ)
-- Fichier : supabase/migrations/20261206_events_registrations_phase1_schema_REVIEWED.sql
-- Statut  : VERSION CORRIGÉE POST-AUDIT (À VALIDER SUR STAGING AVANT PRODUCTION)
-- =============================================================================
-- CORRECTIONS INTÉGRÉES SUITE À L'AUDIT INDÉPENDANT DU 6 DÉCEMBRE :
--   [B1] Confidentialité publique & PostgREST :
--        - Aucune colonne interne ajoutée à public.events : création de la table
--          1:1 isolée public.event_registration_settings (RLS admin uniquement),
--          préservant 100 % de SELECT * FROM public.events sans fuite de colonnes.
--        - Suppression de remaining_spots et max_capacity dans
--          get_public_events_availability() : exposition d'un état qualitatif
--          ('available' | 'last_spots' | 'full' | 'closed') uniquement.
--        - Masquage des tarifs et réglages d'inscription sur les événements terminés.
--   [B2] Séparation stricte identité vs finances (enforce_event_registration_member_tariff) :
--        - Rattachement d'un compte membre (participant_user_id) autorisé même après
--          paiement ou après changement du tarif officiel, sans recalcul du tarif figé.
--   [B3] Verrouillage RGPD réel :
--        - Détachement manuel de participant_user_id interdit tant que le compte
--          existe actif dans auth.users ; anonymisation autorisée uniquement lors
--          d'une suppression réelle (ON DELETE SET NULL / compte supprimé).
--   [B4] Contrôles d'inscription en base sur event_registration_groups ET event_registrations :
--        - Refus strict en base si le service 'events' est inactif (fail-closed) ou si
--          l'événement n'est pas 'published' ou est annulé.
--        - Fermeture publique (registration_enabled, starts_at, registration_deadline)
--          appliquée en base pour 'public_web' et 'member_portal', tout en préservant
--          l'ajout manuel administrateur ('admin_manual') sur événement publié actif.
--        - Contrôle atomique de capacité (FOR UPDATE sur event_registration_settings)
--          et de max_participants_per_booking.
--   [B5] Intégrité permanente des remboursements :
--        - Interdiction de rétrograder refund_status hors de 'refunded', de modifier
--          les métadonnées de remboursement/paiement validé, ou de passer paid -> pending
--          sur une réservation annulée / à rembourser / remboursée.
--   [C1] Correction UPPER() avant REGEXP_REPLACE() dans generate_event_booking_code()
--        et vérification d'unicité sur les deux tables (groups + registrations).
--   [C2] Vérification ciblée des privilèges CREATE sans REVOKE global non vérifié :
--        blocage si homonyme crypto ou privilège CREATE sur le schéma réel de pgcrypto,
--        avertissement non bloquant si pgcrypto est isolé dans extensions.
--   [C3] Helper dédié fail-closed public.is_events_service_active() (STABLE)
--        sans modifier public.is_service_active(TEXT) utilisé par les cours.
--   [C4] search_path durci avec pg_temp systématiquement en DERNIÈRE position sur
--        toutes les fonctions SECURITY DEFINER et qualification des appels sensibles.
--   [C5] Vérification directe dans auth.users (role ADMIN, deleted_at IS NULL,
--        non banni) pour resolve_verified_event_admin_actor() et les écritures
--        financières (aucune confiance à un claim JWT potentiellement obsolète).
--   [C6] Harmonisation participant_type / participant_user_id / effective_contact_email
--        et normalisation diacritique IMMUTABLE compatible inscriptions familiales.
--
-- GARANTIES DE NON-RÉGRESSION :
--   - ZÉRO modification sur bookings, class_sessions, private_slots, trial_bookings,
--     subscriptions, plans, member_session_credits, public.is_service_active(TEXT)
--     ni Stripe.
--   - ZÉRO modification des colonnes ou données existantes de public.events.
--   - Paiements en espèces uniquement (cash-only V1).
-- =============================================================================

BEGIN;

-- =============================================================================
-- 0. CONTRÔLES PRÉ-OPÉRATOIRES & VÉRIFICATION STRICTE DES DÉPENDANCES / PGCRYPTO
-- =============================================================================
-- Ne déplace ni ne réinstalle pgcrypto, et n'exécute aucun REVOKE global de schéma.
-- Vérifie les tables/colonnes/types/fonctions prérequis ainsi que l'intégrité
-- cryptographique de pgcrypto.
DO $$
DECLARE
  v_pgcrypto_schema TEXT;
  v_digest_schema TEXT;
  v_rand_schema TEXT;
  v_rogue_crypto_count INTEGER := 0;
  v_existing_avail_result TEXT;
BEGIN
  -- 0.1 Tables prérequises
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
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'service_settings'
  ) THEN
    RAISE EXCEPTION 'Table public.service_settings introuvable. Abandon de la migration Phase 1.';
  END IF;

  -- 0.2 Colonnes critiques attendues sur les tables existantes
  IF (
    SELECT COUNT(*)
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'events'
      AND column_name IN ('id', 'status', 'starts_at')
  ) < 3 THEN
    RAISE EXCEPTION 'Colonnes requises manquantes sur public.events (id, status, starts_at). Abandon.';
  END IF;

  IF (
    SELECT COUNT(*)
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'plans'
      AND column_name IN ('id', 'code', 'tier', 'is_digital_plan', 'commitment', 'allows_small_group', 'allows_private')
  ) < 7 THEN
    RAISE EXCEPTION 'Colonnes requises manquantes sur public.plans pour le calcul du tarif membre. Abandon.';
  END IF;

  IF (
    SELECT COUNT(*)
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'subscriptions'
      AND column_name IN ('user_id', 'plan_id', 'status', 'started_at', 'ends_at')
  ) < 5 THEN
    RAISE EXCEPTION 'Colonnes requises manquantes sur public.subscriptions pour le calcul du tarif membre. Abandon.';
  END IF;

  IF (
    SELECT COUNT(*)
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'service_settings'
      AND column_name IN ('service_key', 'is_active')
  ) < 2 THEN
    RAISE EXCEPTION 'Colonnes requises manquantes sur public.service_settings (service_key, is_active). Abandon.';
  END IF;

  -- 0.3 Type enum public.event_status & valeur 'published'
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    JOIN pg_enum e ON e.enumtypid = t.oid
    WHERE n.nspname = 'public'
      AND t.typname = 'event_status'
      AND e.enumlabel = 'published'
  ) THEN
    RAISE EXCEPTION 'Type enum public.event_status (avec valeur published) introuvable. Abandon.';
  END IF;

  -- 0.4 Fonction public.is_admin() requise pour les politiques RLS admin
  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'is_admin'
      AND pg_get_function_identity_arguments(p.oid) = ''
  ) THEN
    RAISE EXCEPTION 'Fonction public.is_admin() introuvable. Abandon de la migration Phase 1.';
  END IF;

  -- 0.5 Diagnostic non destructif de la ligne 'events' dans service_settings
  --     (en cas d'absence, is_events_service_active() reste strictement fail-closed = FALSE)
  IF NOT EXISTS (
    SELECT 1 FROM public.service_settings WHERE service_key = 'events'
  ) THEN
    RAISE WARNING 'Clé ''events'' absente de public.service_settings : les inscriptions resteront fermées (fail-closed) tant que cette entrée ne sera pas configurée à is_active = TRUE.';
  END IF;

  -- 0.6 Détection d'une éventuelle signature antérieure incompatible de get_public_events_availability(uuid[])
  SELECT pg_get_function_result(p.oid)
  INTO v_existing_avail_result
  FROM pg_proc p
  WHERE p.oid = to_regprocedure('public.get_public_events_availability(uuid[])');

  IF v_existing_avail_result IS NOT NULL
     AND v_existing_avail_result <> 'TABLE(event_id uuid, availability_status text, is_full boolean, registration_open boolean, allow_external_registration boolean, registration_deadline timestamp with time zone, member_price_cents integer, external_price_cents integer)' THEN
    RAISE EXCEPTION 'Une version antérieure de public.get_public_events_availability(uuid[]) avec un type de retour incompatible existe déjà (%). Supprimez-la explicitement sur cet environnement de test avant réexécution.', v_existing_avail_result;
  END IF;

  -- 0.7 Vérification de l'installation et du schéma réel de pgcrypto (pg_extension.extnamespace)
  SELECT n.nspname
  INTO v_pgcrypto_schema
  FROM pg_extension e
  JOIN pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'pgcrypto';

  IF v_pgcrypto_schema IS NULL THEN
    RAISE EXCEPTION 'Extension pgcrypto introuvable. Veuillez activer pgcrypto avant d''exécuter la Phase 1.';
  END IF;

  IF v_pgcrypto_schema NOT IN ('public', 'extensions') THEN
    RAISE EXCEPTION 'pgcrypto est installé dans un schéma non pris en charge (%). Adapter explicitement les fonctions crypto avant exécution.', v_pgcrypto_schema;
  END IF;

  -- Vérifie que digest(bytea, text) et gen_random_bytes(integer) appartiennent réellement à pgcrypto
  SELECT n.nspname
  INTO v_digest_schema
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  JOIN pg_depend d ON d.classid = 'pg_proc'::regclass
                  AND d.objid = p.oid
                  AND d.refclassid = 'pg_extension'::regclass
                  AND d.refobjid = (SELECT oid FROM pg_extension WHERE extname = 'pgcrypto')
                  AND d.deptype = 'e'
  WHERE p.proname = 'digest'
    AND pg_get_function_identity_arguments(p.oid) = 'bytea, text'
    AND n.nspname = v_pgcrypto_schema;

  SELECT n.nspname
  INTO v_rand_schema
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  JOIN pg_depend d ON d.classid = 'pg_proc'::regclass
                  AND d.objid = p.oid
                  AND d.refclassid = 'pg_extension'::regclass
                  AND d.refobjid = (SELECT oid FROM pg_extension WHERE extname = 'pgcrypto')
                  AND d.deptype = 'e'
  WHERE p.proname = 'gen_random_bytes'
    AND pg_get_function_identity_arguments(p.oid) = 'integer'
    AND n.nspname = v_pgcrypto_schema;

  IF v_digest_schema IS NULL OR v_rand_schema IS NULL THEN
    RAISE EXCEPTION 'Les fonctions digest(bytea, text) et gen_random_bytes(integer) ne sont pas trouvées comme membres de pgcrypto dans son schéma réel (%).', v_pgcrypto_schema;
  END IF;

  -- Vérifie l'absence de fonction homonyme (shadowing) dans public ou extensions
  SELECT COUNT(*)
  INTO v_rogue_crypto_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public', 'extensions')
    AND (
      (p.proname = 'digest' AND pg_get_function_identity_arguments(p.oid) = 'bytea, text')
      OR (p.proname = 'gen_random_bytes' AND pg_get_function_identity_arguments(p.oid) = 'integer')
    )
    AND NOT EXISTS (
      SELECT 1
      FROM pg_depend d
      WHERE d.classid = 'pg_proc'::regclass
        AND d.objid = p.oid
        AND d.refclassid = 'pg_extension'::regclass
        AND d.refobjid = (SELECT oid FROM pg_extension WHERE extname = 'pgcrypto')
        AND d.deptype = 'e'
    );

  IF v_rogue_crypto_count > 0 THEN
    RAISE EXCEPTION 'Fonction homonyme digest/gen_random_bytes non issue de pgcrypto détectée dans public ou extensions (% occurrence(s)). Abandon.', v_rogue_crypto_count;
  END IF;

  -- 0.8 [C2] Contrôle ciblé des privilèges CREATE sur le schéma de résolution crypto
  --     - Bloque impérativement si anon/authenticated ont CREATE sur le schéma réel de pgcrypto
  --       (ou sur extensions lorsque ce schéma existe, car extensions précède public).
  --     - N'exécute AUCUN REVOKE global automatique ; émet un WARNING explicite si public
  --       reste créable alors que pgcrypto est isolé dans extensions.
  IF to_regnamespace('extensions') IS NOT NULL THEN
    IF has_schema_privilege('anon', 'extensions', 'CREATE')
       OR has_schema_privilege('authenticated', 'extensions', 'CREATE') THEN
      RAISE EXCEPTION 'Configuration de sécurité incompatible : anon/authenticated disposent de CREATE sur extensions.';
    END IF;
  END IF;

  IF has_schema_privilege('anon', 'public', 'CREATE')
     OR has_schema_privilege('authenticated', 'public', 'CREATE') THEN
    IF v_pgcrypto_schema = 'public' THEN
      RAISE EXCEPTION 'Configuration de sécurité incompatible : pgcrypto est installé dans public alors que anon/authenticated disposent de CREATE sur public.';
    ELSE
      RAISE WARNING 'Avertissement sécurité [C2] : anon/authenticated disposent encore du privilège CREATE sur public (pgcrypto étant isolé dans %). Aucun REVOKE global n''est appliqué automatiquement par cette migration ; auditer et révoquer séparément si compatible avec votre projet.', v_pgcrypto_schema;
    END IF;
  END IF;
END $$;

-- =============================================================================
-- 1. FONCTIONS UTILITAIRES DE BASE (FAIL-CLOSED SERVICE & NORMALISATION)
-- =============================================================================

-- 1.A [C3] Contrôle fail-closed dédié au module Événements (STABLE)
--     Ne modifie PAS public.is_service_active(TEXT) utilisé par les réservations de cours.
--     Absence de ligne 'events' ou NULL => FALSE (inscriptions fermées).
CREATE OR REPLACE FUNCTION public.is_events_service_active()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_active BOOLEAN;
BEGIN
  SELECT s.is_active
  INTO v_active
  FROM public.service_settings s
  WHERE s.service_key = 'events';

  RETURN COALESCE(v_active, FALSE);
END;
$$;

REVOKE ALL ON FUNCTION public.is_events_service_active() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_events_service_active() TO service_role;

-- 1.B [C6] Normalisation IMMUTABLE des noms/prénoms pour l'index anti-doublon
--     Sans dépendance à l'extension unaccent : neutralise casse, diacritiques français,
--     ligatures (œ/æ), apostrophes, tirets et espaces multiples.
CREATE OR REPLACE FUNCTION public.normalize_event_identity_text(p_text TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = pg_catalog
AS $$
  SELECT pg_catalog.regexp_replace(
    pg_catalog.btrim(
      pg_catalog.translate(
        pg_catalog.replace(
          pg_catalog.replace(
            pg_catalog.lower(p_text),
            'œ',
            'oe'
          ),
          'æ',
          'ae'
        ),
        'àáâãäåçèéêëìíîïñòóôõöùúûüýÿ''’-',
        'aaaaaaceeeeiiiinooooouuuuyy   '
      )
    ),
    '\s+',
    ' ',
    'g'
  );
$$;

REVOKE ALL ON FUNCTION public.normalize_event_identity_text(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.normalize_event_identity_text(TEXT) TO service_role;

-- 1.C Horodatage générique updated_at pour le module Événements
CREATE OR REPLACE FUNCTION public.set_events_module_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

-- =============================================================================
-- 2. TABLE public.event_registration_settings (CONFIGURATION INTERNE 1:1)
-- =============================================================================
-- [B1] Isole les 14 paramètres internes d'inscription, capacité, tarification et
-- annulation hors de public.events :
--   - public.events conserve 100 % de ses colonnes et de ses droits SELECT existants
--     (aucune régression sur getPublicEvents / SELECT * FROM public.events).
--   - Les visiteurs anonymes et membres non-admin ne peuvent JAMAIS lire max_capacity,
--     low_spots_threshold, member_eligible_tiers, member_eligible_plan_codes,
--     cancelled_at ou cancellation_reason via PostgREST.
--   - Les événements existants sans ligne dans cette table restent fermés par défaut.

CREATE TABLE IF NOT EXISTS public.event_registration_settings (
  event_id UUID PRIMARY KEY REFERENCES public.events(id) ON DELETE RESTRICT,
  registration_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  capacity_mode TEXT NOT NULL DEFAULT 'unconfigured',
  max_capacity INTEGER NULL,
  low_spots_threshold INTEGER NOT NULL DEFAULT 5,
  member_price_cents INTEGER NULL,
  external_price_cents INTEGER NULL,
  allow_external_registration BOOLEAN NOT NULL DEFAULT TRUE,
  member_eligible_tiers TEXT[] NOT NULL DEFAULT ARRAY['premium_club', 'adult_monthly']::TEXT[],
  member_eligible_plan_codes TEXT[] NULL,
  registration_deadline TIMESTAMPTZ NULL,
  cancellation_deadline_hours INTEGER NOT NULL DEFAULT 24,
  max_participants_per_booking INTEGER NOT NULL DEFAULT 10,
  cancelled_at TIMESTAMPTZ NULL,
  cancellation_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_event_reg_settings_capacity_mode CHECK (
    (capacity_mode = 'limited' AND max_capacity IS NOT NULL AND max_capacity > 0)
    OR (capacity_mode IN ('unconfigured', 'unlimited') AND max_capacity IS NULL)
  ),
  CONSTRAINT chk_event_reg_settings_prices_non_negative CHECK (
    (member_price_cents IS NULL OR member_price_cents >= 0)
    AND (external_price_cents IS NULL OR external_price_cents >= 0)
  ),
  CONSTRAINT chk_event_reg_settings_deadlines_and_limits CHECK (
    cancellation_deadline_hours >= 0
    AND max_participants_per_booking BETWEEN 1 AND 20
    AND low_spots_threshold BETWEEN 1 AND 50
  ),
  CONSTRAINT chk_event_reg_settings_cancel_coherence CHECK (
    (cancelled_at IS NULL AND cancellation_reason IS NULL)
    OR (cancelled_at IS NOT NULL)
  ),
  CONSTRAINT chk_event_reg_settings_ready CHECK (
    registration_enabled = FALSE
    OR (
      cancelled_at IS NULL
      AND capacity_mode IN ('limited', 'unlimited')
      AND member_price_cents IS NOT NULL
      AND (allow_external_registration = FALSE OR external_price_cents IS NOT NULL)
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_event_reg_settings_open
  ON public.event_registration_settings (registration_enabled, capacity_mode)
  WHERE registration_enabled = TRUE AND cancelled_at IS NULL;

-- Validation croisée entre event_registration_settings et public.events (INSERT et UPDATE)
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

DROP TRIGGER IF EXISTS trg_01_validate_event_reg_settings ON public.event_registration_settings;
CREATE TRIGGER trg_01_validate_event_reg_settings
  BEFORE INSERT OR UPDATE ON public.event_registration_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_event_registration_settings();

DROP TRIGGER IF EXISTS trg_99_event_reg_settings_updated_at ON public.event_registration_settings;
CREATE TRIGGER trg_99_event_reg_settings_updated_at
  BEFORE UPDATE ON public.event_registration_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_events_module_updated_at();

-- Synchronisation bidirectionnelle depuis public.events (INSERT et UPDATE de status / starts_at)
--   - Gère aussi l'INSERT sur public.events (pas uniquement l'UPDATE).
--   - Ferme automatiquement registration_enabled si un événement est dépublié/archivé/annulé
--     ou perd son starts_at.
--   - Bloque le déplacement de starts_at avant une registration_deadline déjà définie.
CREATE OR REPLACE FUNCTION public.sync_event_status_to_registration_settings()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_deadline TIMESTAMPTZ;
BEGIN
  IF NEW.status <> 'published'::public.event_status OR NEW.starts_at IS NULL THEN
    UPDATE public.event_registration_settings
    SET registration_enabled = FALSE,
        updated_at = NOW()
    WHERE event_id = NEW.id
      AND registration_enabled = TRUE;
  END IF;

  IF NEW.starts_at IS NOT NULL THEN
    SELECT s.registration_deadline
    INTO v_deadline
    FROM public.event_registration_settings s
    WHERE s.event_id = NEW.id;

    IF v_deadline IS NOT NULL AND v_deadline > NEW.starts_at THEN
      RAISE EXCEPTION 'Impossible de fixer starts_at (%) avant la date limite d''inscription configurée (%). Adaptez d''abord registration_deadline.',
        NEW.starts_at, v_deadline;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_close_event_registrations_when_unpublished ON public.events;
DROP TRIGGER IF EXISTS trg_01_sync_event_status_to_reg_settings ON public.events;
CREATE TRIGGER trg_01_sync_event_status_to_reg_settings
  AFTER INSERT OR UPDATE OF status, starts_at ON public.events
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_event_status_to_registration_settings();

-- =============================================================================
-- 3. TABLE public.event_registration_groups (RESPONSABLE / DOSSIER)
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
    AND POSITION('@' IN TRIM(booker_email)) > 1
    AND TRIM(booker_email) !~ '\s'
    AND LENGTH(TRIM(booker_phone)) > 0
  ),
  CONSTRAINT chk_event_reg_groups_source CHECK (
    source IN ('public_web', 'member_portal', 'admin_manual')
  ),
  CONSTRAINT chk_event_reg_groups_channel CHECK (
    execution_channel IN ('authenticated_rpc', 'service_role_server')
  ),
  CONSTRAINT chk_event_reg_groups_token_expiry CHECK (
    token_expires_at > created_at
  )
);

CREATE INDEX IF NOT EXISTS idx_event_reg_groups_event_created
  ON public.event_registration_groups (event_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_event_reg_groups_booked_by
  ON public.event_registration_groups (booked_by_user_id, created_at DESC)
  WHERE booked_by_user_id IS NOT NULL;

-- =============================================================================
-- 4. TABLE public.event_registrations (1 LIGNE = 1 PARTICIPANT = 1 PLACE)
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

  -- Identité & coordonnées (distinctes du responsable ; email/tél participant facultatifs)
  participant_first_name TEXT NOT NULL,
  participant_last_name TEXT NOT NULL,
  participant_email TEXT NULL,
  participant_phone TEXT NULL,
  uses_booker_contact BOOLEAN NOT NULL DEFAULT FALSE,
  effective_contact_email TEXT NOT NULL,
  effective_contact_phone TEXT NOT NULL,
  participant_birth_date DATE NULL,

  -- Statut de réservation (indépendant du paiement : confirmed consomme 1 place)
  booking_status TEXT NOT NULL DEFAULT 'confirmed',

  -- Paiement espèces V1 (paiement intégral uniquement, découplé de booking_status)
  payment_status TEXT NOT NULL DEFAULT 'pending',
  payment_method TEXT NULL,
  amount_cents INTEGER NOT NULL,
  paid_amount_cents INTEGER NOT NULL DEFAULT 0,
  paid_at TIMESTAMPTZ NULL,
  paid_recorded_by UUID NULL REFERENCES auth.users(id) ON DELETE RESTRICT,

  -- Suivi des remboursements espèces V1 (synchronisé depuis public.event_cash_refunds)
  refund_status TEXT NOT NULL DEFAULT 'none',
  refunded_amount_cents INTEGER NOT NULL DEFAULT 0,
  refunded_at TIMESTAMPTZ NULL,
  refund_recorded_by UUID NULL REFERENCES auth.users(id) ON DELETE RESTRICT,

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
    AND POSITION('@' IN TRIM(effective_contact_email)) > 1
    AND TRIM(effective_contact_email) !~ '\s'
    AND LENGTH(TRIM(effective_contact_phone)) > 0
  ),

  -- [C6] Cohérence stricte entre uses_booker_contact et coordonnées effectives
  --      Empêche de falsifier effective_contact_email pour contourner l'anti-doublon.
  CONSTRAINT chk_event_reg_contact_coherence CHECK (
    uses_booker_contact = TRUE
    OR (
      uses_booker_contact = FALSE
      AND participant_email IS NOT NULL
      AND LENGTH(TRIM(participant_email)) > 0
      AND LOWER(TRIM(effective_contact_email)) = LOWER(TRIM(participant_email))
      AND (
        participant_phone IS NULL
        OR LENGTH(TRIM(participant_phone)) = 0
        OR TRIM(effective_contact_phone) = TRIM(participant_phone)
      )
    )
  ),

  -- [C6] Cohérence stricte entre participant_type, participant_user_id, applied_tariff_tier et applied_plan_code :
  --      - 'external' ne porte jamais de participant_user_id et ne peut jamais obtenir le tarif 'member'.
  --      - 'member' peut bénéficier du tarif 'member' (plan vérifié), 'external' ou 'free' ;
  --        la présence de participant_user_id à la création et son verrouillage RGPD sont
  --        garantis par enforce_event_registration_member_tariff().
  CONSTRAINT chk_event_reg_participant_tariff_coherence CHECK (
    (
      participant_type = 'external'
      AND participant_user_id IS NULL
      AND applied_tariff_tier IN ('external', 'free')
      AND applied_plan_code IS NULL
    )
    OR (
      participant_type = 'member'
      AND (
        (applied_tariff_tier = 'member' AND applied_plan_code IS NOT NULL)
        OR (applied_tariff_tier IN ('external', 'free') AND applied_plan_code IS NULL)
      )
    )
  ),

  -- Le tarif 'free' est réservé aux gratuités individuelles (toujours 0€ / not_applicable / sans plan)
  CONSTRAINT chk_event_reg_free_tariff_coherence CHECK (
    applied_tariff_tier <> 'free'
    OR (amount_cents = 0 AND payment_status = 'not_applicable' AND applied_plan_code IS NULL)
  ),

  -- V1 Paiement intégral en espèces uniquement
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
  ),

  -- Cohérence chronologique des horodatages (paiement, annulation, remboursement, jeton)
  CONSTRAINT chk_event_reg_dates_chronology CHECK (
    token_expires_at > created_at
    AND (cancelled_at IS NULL OR cancelled_at >= created_at)
    AND (refunded_at IS NULL OR paid_at IS NULL OR refunded_at >= paid_at)
    AND (refunded_at IS NULL OR cancelled_at IS NULL OR refunded_at >= cancelled_at)
  )
);

-- [C6] Index anti-doublon nominatif normalisé (compatible familles/enfants :
--      téléphone et email partagés autorisés pour des prénoms/noms distincts)
CREATE UNIQUE INDEX IF NOT EXISTS uq_event_reg_active_person
  ON public.event_registrations (
    event_id,
    LOWER(BTRIM(effective_contact_email)),
    public.normalize_event_identity_text(participant_first_name),
    public.normalize_event_identity_text(participant_last_name)
  )
  WHERE booking_status = 'confirmed';

-- Index anti-doublon sur compte participant (un même compte ne peut être confirmé 2 fois)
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
-- 5. TABLE public.event_payment_history (HISTORIQUE FINANCIER IMMUABLE)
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
    AND (
      (action = 'marked_paid' AND new_payment_status = 'paid' AND new_amount_cents > 0)
      OR (action = 'reverted_pending' AND previous_payment_status = 'paid' AND new_payment_status = 'pending')
      OR (action = 'cash_refund_recorded' AND previous_payment_status = 'paid' AND new_payment_status = 'paid' AND new_amount_cents > 0)
      OR (action = 'tariff_adjusted')
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_event_pay_hist_reg_created
  ON public.event_payment_history (registration_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_event_pay_hist_event_created
  ON public.event_payment_history (event_id, created_at DESC);

-- =============================================================================
-- 6. TABLE public.event_cash_refunds (SOURCE DE VÉRITÉ IMMUABLE REMBOURSEMENTS)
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
-- 7. FONCTIONS DE VÉRIFICATION ADMIN & TRIGGERS D'INTÉGRITÉ / IMMUABILITÉ
-- =============================================================================

-- 7.A [C5] Helper interne : vérifie directement en BDD dans auth.users qu'un UUID
--     correspond à un administrateur actif (role = 'ADMIN', non supprimé, non banni).
--     Ne fait JAMAIS confiance à un claim JWT potentiellement obsolète.
CREATE OR REPLACE FUNCTION public.is_active_verified_event_admin_id(
  p_admin_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_ok BOOLEAN := FALSE;
BEGIN
  IF p_admin_id IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    WHERE u.id = p_admin_id
      AND UPPER(COALESCE(u.raw_app_meta_data->>'role', '')) = 'ADMIN'
      AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until <= NOW())
  ) INTO v_ok;

  RETURN COALESCE(v_ok, FALSE);
END;
$$;

REVOKE ALL ON FUNCTION public.is_active_verified_event_admin_id(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_verified_event_admin_id(UUID) TO service_role;

-- 7.B [B4] Validation stricte à la création/modification d'un dossier (event_registration_groups)
--     - Service 'events' actif (fail-closed) obligatoire pour TOUS les canaux.
--     - Événement 'published', configuré dans event_registration_settings et non annulé obligatoire.
--     - Fermeture publique (registration_enabled, starts_at > NOW, registration_deadline)
--       appliquée pour 'public_web' et 'member_portal' ; préserve 'admin_manual'.
--     - Immuabilité de event_id et source après création.
CREATE OR REPLACE FUNCTION public.validate_event_registration_group()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_event RECORD;
  v_settings RECORD;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.event_id IS DISTINCT FROM OLD.event_id THEN
      RAISE EXCEPTION 'Impossible de déplacer un dossier d''inscription vers un autre événement.';
    END IF;
    IF NEW.source IS DISTINCT FROM OLD.source THEN
      RAISE EXCEPTION 'Impossible de modifier la source d''un dossier d''inscription après sa création.';
    END IF;
    RETURN NEW;
  END IF;

  -- TG_OP = 'INSERT'
  IF NOT public.is_events_service_active() THEN
    RAISE EXCEPTION 'EVENTS_SERVICE_DISABLED: le module événements est actuellement désactivé.';
  END IF;

  SELECT e.id, e.status, e.starts_at
  INTO v_event
  FROM public.events e
  WHERE e.id = NEW.event_id;

  IF v_event IS NULL THEN
    RAISE EXCEPTION 'Événement introuvable (%).', NEW.event_id;
  END IF;

  IF v_event.status <> 'published'::public.event_status THEN
    RAISE EXCEPTION 'EVENT_NOT_PUBLISHED: un événement au statut % n''accepte pas de nouvelles inscriptions.', v_event.status;
  END IF;

  SELECT s.*
  INTO v_settings
  FROM public.event_registration_settings s
  WHERE s.event_id = NEW.event_id;

  IF v_settings IS NULL THEN
    RAISE EXCEPTION 'EVENT_NOT_CONFIGURED: la configuration d''inscription de cet événement est absente.';
  END IF;

  IF v_settings.cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'EVENT_CANCELLED: cet événement est annulé et n''accepte plus d''inscriptions.';
  END IF;

  IF v_settings.capacity_mode NOT IN ('limited', 'unlimited') THEN
    RAISE EXCEPTION 'EVENT_NOT_CONFIGURED: le mode de capacité de cet événement n''est pas configuré.';
  END IF;

  -- Contrôles d'ouverture publique stricts pour public_web & member_portal
  -- (admin_manual reste autorisé sans ouvrir la réservation publique)
  IF NEW.source <> 'admin_manual' THEN
    IF NOT v_settings.registration_enabled THEN
      RAISE EXCEPTION 'REGISTRATION_CLOSED: les inscriptions publiques sont fermées pour cet événement.';
    END IF;
    IF v_event.starts_at IS NULL OR v_event.starts_at <= v_now THEN
      RAISE EXCEPTION 'EVENT_STARTED_OR_PAST: les inscriptions sont fermées car l''événement a déjà commencé ou est passé.';
    END IF;
    IF v_settings.registration_deadline IS NOT NULL AND v_now > v_settings.registration_deadline THEN
      RAISE EXCEPTION 'REGISTRATION_DEADLINE_PASSED: la date limite d''inscription est dépassée.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_event_reg_groups_updated_at ON public.event_registration_groups;
DROP TRIGGER IF EXISTS trg_01_validate_event_reg_group ON public.event_registration_groups;
DROP TRIGGER IF EXISTS trg_99_event_reg_groups_updated_at ON public.event_registration_groups;

CREATE TRIGGER trg_01_validate_event_reg_group
  BEFORE INSERT OR UPDATE ON public.event_registration_groups
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_event_registration_group();

CREATE TRIGGER trg_99_event_reg_groups_updated_at
  BEFORE UPDATE ON public.event_registration_groups
  FOR EACH ROW
  EXECUTE FUNCTION public.set_events_module_updated_at();

-- 7.C [B4 + C5 + C6] Validation en base sur public.event_registrations :
--     - Vérifie sur INSERT : service actif (fail-closed), événement publié/non annulé,
--       ouverture publique hors admin_manual, capacité atomique (FOR UPDATE),
--       plafond max_participants_per_booking hors admin_manual, cohérence uses_booker_contact.
--     - Vérifie sur INSERT/UPDATE : interdiction de réactiver cancelled -> confirmed,
--       immuabilité de event_id et registration_group_id, vérification ADMIN actif
--       lorsqu'un paid_recorded_by est enregistré.
CREATE OR REPLACE FUNCTION public.validate_event_registration_booking_rules()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_event RECORD;
  v_settings RECORD;
  v_group RECORD;
  v_confirmed_count INTEGER := 0;
  v_group_count INTEGER := 0;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.event_id IS DISTINCT FROM OLD.event_id THEN
      RAISE EXCEPTION 'Impossible de déplacer une inscription vers un autre événement.';
    END IF;

    IF NEW.registration_group_id IS DISTINCT FROM OLD.registration_group_id THEN
      RAISE EXCEPTION 'Impossible de déplacer une inscription vers un autre dossier.';
    END IF;

    IF OLD.booking_status = 'cancelled' AND NEW.booking_status = 'confirmed' THEN
      RAISE EXCEPTION 'Impossible de réactiver une réservation annulée. Créez une nouvelle inscription.';
    END IF;

    -- Interdire d'encaisser en espèces une réservation déjà annulée
    IF OLD.payment_status <> 'paid' AND NEW.payment_status = 'paid' AND NEW.booking_status = 'cancelled' THEN
      RAISE EXCEPTION 'Impossible d''enregistrer un paiement sur une réservation annulée.';
    END IF;

    -- [C5] Vérifier que l'administrateur enregistrant le paiement est bien actif en BDD
    IF NEW.paid_recorded_by IS NOT NULL AND NEW.paid_recorded_by IS DISTINCT FROM OLD.paid_recorded_by THEN
      IF NOT public.is_active_verified_event_admin_id(NEW.paid_recorded_by) THEN
        RAISE EXCEPTION 'ADMIN_INVALID: paid_recorded_by (%) ne correspond pas à un compte administrateur actif.', NEW.paid_recorded_by;
      END IF;
    END IF;

    -- [C6] Si uses_booker_contact passe à TRUE ou si effective_contact_email change sous uses_booker_contact
    IF NEW.uses_booker_contact = TRUE AND (
      NEW.uses_booker_contact IS DISTINCT FROM OLD.uses_booker_contact
      OR NEW.effective_contact_email IS DISTINCT FROM OLD.effective_contact_email
      OR NEW.effective_contact_phone IS DISTINCT FROM OLD.effective_contact_phone
    ) THEN
      SELECT g.booker_email, g.booker_phone
      INTO v_group
      FROM public.event_registration_groups g
      WHERE g.id = NEW.registration_group_id
        AND g.event_id = NEW.event_id;

      IF v_group IS NULL THEN
        RAISE EXCEPTION 'Dossier parent introuvable pour cette inscription.';
      END IF;

      IF LOWER(TRIM(NEW.effective_contact_email)) <> LOWER(TRIM(v_group.booker_email)) THEN
        RAISE EXCEPTION 'Incohérence contact : uses_booker_contact = TRUE impose effective_contact_email = booker_email.';
      END IF;

      IF (NEW.participant_phone IS NULL OR LENGTH(TRIM(NEW.participant_phone)) = 0)
         AND TRIM(NEW.effective_contact_phone) <> TRIM(v_group.booker_phone) THEN
        RAISE EXCEPTION 'Incohérence contact : uses_booker_contact = TRUE sans téléphone participant impose effective_contact_phone = booker_phone.';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- TG_OP = 'INSERT'
  IF NOT public.is_events_service_active() THEN
    RAISE EXCEPTION 'EVENTS_SERVICE_DISABLED: le module événements est actuellement désactivé.';
  END IF;

  SELECT e.id, e.status, e.starts_at
  INTO v_event
  FROM public.events e
  WHERE e.id = NEW.event_id;

  IF v_event IS NULL THEN
    RAISE EXCEPTION 'Événement introuvable (%).', NEW.event_id;
  END IF;

  IF v_event.status <> 'published'::public.event_status THEN
    RAISE EXCEPTION 'EVENT_NOT_PUBLISHED: un événement au statut % n''accepte pas de nouvelles inscriptions.', v_event.status;
  END IF;

  -- Verrou transactionnel sur la ligne de configuration de l'événement pour sérialiser
  -- de manière atomique le comptage des places confirmées en cas d'inscriptions concurrentes.
  SELECT s.*
  INTO v_settings
  FROM public.event_registration_settings s
  WHERE s.event_id = NEW.event_id
  FOR UPDATE;

  IF v_settings IS NULL THEN
    RAISE EXCEPTION 'EVENT_NOT_CONFIGURED: la configuration d''inscription de cet événement est absente.';
  END IF;

  IF v_settings.cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'EVENT_CANCELLED: cet événement est annulé et n''accepte plus d''inscriptions.';
  END IF;

  IF v_settings.capacity_mode NOT IN ('limited', 'unlimited') THEN
    RAISE EXCEPTION 'EVENT_NOT_CONFIGURED: le mode de capacité de cet événement n''est pas configuré.';
  END IF;

  SELECT g.id, g.source, g.booker_email, g.booker_phone
  INTO v_group
  FROM public.event_registration_groups g
  WHERE g.id = NEW.registration_group_id
    AND g.event_id = NEW.event_id;

  IF v_group IS NULL THEN
    RAISE EXCEPTION 'Dossier d''inscription introuvable ou rattaché à un autre événement.';
  END IF;

  -- Contrôles d'ouverture publique stricts pour public_web & member_portal
  -- (admin_manual reste autorisé sans ouvrir la réservation publique)
  IF v_group.source <> 'admin_manual' THEN
    IF NOT v_settings.registration_enabled THEN
      RAISE EXCEPTION 'REGISTRATION_CLOSED: les inscriptions publiques sont fermées pour cet événement.';
    END IF;
    IF v_event.starts_at IS NULL OR v_event.starts_at <= v_now THEN
      RAISE EXCEPTION 'EVENT_STARTED_OR_PAST: les inscriptions sont fermées car l''événement a déjà commencé ou est passé.';
    END IF;
    IF v_settings.registration_deadline IS NOT NULL AND v_now > v_settings.registration_deadline THEN
      RAISE EXCEPTION 'REGISTRATION_DEADLINE_PASSED: la date limite d''inscription est dépassée.';
    END IF;

    -- Plafond de participants par dossier sur les canaux publics/membres
    SELECT COUNT(*)::INTEGER
    INTO v_group_count
    FROM public.event_registrations r
    WHERE r.registration_group_id = NEW.registration_group_id
      AND r.booking_status = 'confirmed';

    IF NEW.booking_status = 'confirmed' AND v_group_count >= v_settings.max_participants_per_booking THEN
      RAISE EXCEPTION 'MAX_PARTICIPANTS_PER_BOOKING_EXCEEDED: maximum % participant(s) autorisé(s) par dossier.',
        v_settings.max_participants_per_booking;
    END IF;
  END IF;

  -- Contrôle atomique de la capacité (1 ligne confirmed = 1 place, même si payment_status = pending)
  IF NEW.booking_status = 'confirmed' AND v_settings.capacity_mode = 'limited' THEN
    SELECT COUNT(*)::INTEGER
    INTO v_confirmed_count
    FROM public.event_registrations r
    WHERE r.event_id = NEW.event_id
      AND r.booking_status = 'confirmed';

    IF v_confirmed_count >= v_settings.max_capacity THEN
      RAISE EXCEPTION 'EVENT_FULL: la capacité maximale de cet événement est atteinte.';
    END IF;
  END IF;

  -- [C6] Cohérence contact responsable quand uses_booker_contact = TRUE
  IF NEW.uses_booker_contact = TRUE THEN
    IF LOWER(TRIM(NEW.effective_contact_email)) <> LOWER(TRIM(v_group.booker_email)) THEN
      RAISE EXCEPTION 'Incohérence contact : uses_booker_contact = TRUE impose effective_contact_email = booker_email.';
    END IF;
    IF (NEW.participant_phone IS NULL OR LENGTH(TRIM(NEW.participant_phone)) = 0)
       AND TRIM(NEW.effective_contact_phone) <> TRIM(v_group.booker_phone) THEN
      RAISE EXCEPTION 'Incohérence contact : uses_booker_contact = TRUE sans téléphone participant impose effective_contact_phone = booker_phone.';
    END IF;
  END IF;

  -- [C5] Encaissement immédiat à la création : vérifier que paid_recorded_by est un ADMIN actif
  IF NEW.paid_recorded_by IS NOT NULL THEN
    IF NOT public.is_active_verified_event_admin_id(NEW.paid_recorded_by) THEN
      RAISE EXCEPTION 'ADMIN_INVALID: paid_recorded_by (%) ne correspond pas à un compte administrateur actif.', NEW.paid_recorded_by;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 7.D Immuabilité absolue des journaux financiers (UPDATE, DELETE, TRUNCATE)
CREATE OR REPLACE FUNCTION public.prevent_event_financial_history_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Les écritures financières d''événements (%) sont strictement immuables (UPDATE/DELETE/TRUNCATE interdit).', TG_TABLE_NAME;
END;
$$;

-- 7.E [C5] Validation stricte avant insertion dans event_payment_history
CREATE OR REPLACE FUNCTION public.validate_event_payment_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NOT public.is_active_verified_event_admin_id(NEW.recorded_by) THEN
    RAISE EXCEPTION 'ADMIN_INVALID: recorded_by (%) ne correspond pas à un compte administrateur actif.', NEW.recorded_by;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_event_payment_history_mutation ON public.event_payment_history;
DROP TRIGGER IF EXISTS trg_prevent_event_payment_history_truncate ON public.event_payment_history;
DROP TRIGGER IF EXISTS trg_01_validate_event_payment_history ON public.event_payment_history;
DROP TRIGGER IF EXISTS trg_02_prevent_event_payment_history_mutation ON public.event_payment_history;
DROP TRIGGER IF EXISTS trg_03_prevent_event_payment_history_truncate ON public.event_payment_history;

CREATE TRIGGER trg_01_validate_event_payment_history
  BEFORE INSERT ON public.event_payment_history
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_event_payment_history();

CREATE TRIGGER trg_02_prevent_event_payment_history_mutation
  BEFORE UPDATE OR DELETE ON public.event_payment_history
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_event_financial_history_mutation();

CREATE TRIGGER trg_03_prevent_event_payment_history_truncate
  BEFORE TRUNCATE ON public.event_payment_history
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.prevent_event_financial_history_mutation();

-- 7.F Validation stricte avant insertion d'un remboursement espèces (V1 intégral)
CREATE OR REPLACE FUNCTION public.validate_event_cash_refund()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_reg RECORD;
BEGIN
  -- [C5] Vérifier que l'administrateur enregistrant le remboursement est actif en BDD
  IF NOT public.is_active_verified_event_admin_id(NEW.recorded_by) THEN
    RAISE EXCEPTION 'ADMIN_INVALID: recorded_by (%) ne correspond pas à un compte administrateur actif.', NEW.recorded_by;
  END IF;

  SELECT id, event_id, booking_status, payment_status, paid_amount_cents, paid_at, cancelled_at, refund_status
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

  IF v_reg.refund_status <> 'to_refund' THEN
    RAISE EXCEPTION 'Le remboursement exige le statut préalable to_refund.';
  END IF;

  IF NEW.refund_amount_cents <> v_reg.paid_amount_cents THEN
    RAISE EXCEPTION 'En V1, le remboursement espèces doit être strictement intégral (attendu: % cents, reçu: % cents).',
      v_reg.paid_amount_cents, NEW.refund_amount_cents;
  END IF;

  -- Cohérence chronologique stricte
  IF v_reg.paid_at IS NOT NULL AND NEW.refunded_at < v_reg.paid_at THEN
    RAISE EXCEPTION 'La date de remboursement (%) ne peut pas être antérieure à la date d''encaissement (%).',
      NEW.refunded_at, v_reg.paid_at;
  END IF;

  IF v_reg.cancelled_at IS NOT NULL AND NEW.refunded_at < v_reg.cancelled_at THEN
    RAISE EXCEPTION 'La date de remboursement (%) ne peut pas être antérieure à la date d''annulation (%).',
      NEW.refunded_at, v_reg.cancelled_at;
  END IF;

  RETURN NEW;
END;
$$;

-- 7.G Synchronisation atomique event_cash_refunds -> event_registrations
CREATE OR REPLACE FUNCTION public.sync_event_cash_refund_to_registration()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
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

DROP TRIGGER IF EXISTS trg_prevent_event_cash_refund_mutation ON public.event_cash_refunds;
DROP TRIGGER IF EXISTS trg_prevent_event_cash_refunds_truncate ON public.event_cash_refunds;
DROP TRIGGER IF EXISTS trg_validate_event_cash_refund ON public.event_cash_refunds;
DROP TRIGGER IF EXISTS trg_sync_event_cash_refund ON public.event_cash_refunds;
DROP TRIGGER IF EXISTS trg_01_validate_event_cash_refund ON public.event_cash_refunds;
DROP TRIGGER IF EXISTS trg_02_prevent_event_cash_refund_mutation ON public.event_cash_refunds;
DROP TRIGGER IF EXISTS trg_03_prevent_event_cash_refunds_truncate ON public.event_cash_refunds;
DROP TRIGGER IF EXISTS trg_04_sync_event_cash_refund ON public.event_cash_refunds;

CREATE TRIGGER trg_01_validate_event_cash_refund
  BEFORE INSERT ON public.event_cash_refunds
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_event_cash_refund();

CREATE TRIGGER trg_02_prevent_event_cash_refund_mutation
  BEFORE UPDATE OR DELETE ON public.event_cash_refunds
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_event_financial_history_mutation();

CREATE TRIGGER trg_03_prevent_event_cash_refunds_truncate
  BEFORE TRUNCATE ON public.event_cash_refunds
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.prevent_event_financial_history_mutation();

CREATE TRIGGER trg_04_sync_event_cash_refund
  AFTER INSERT ON public.event_cash_refunds
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_event_cash_refund_to_registration();

-- 7.H [B5] Intégrité permanente des remboursements & verrouillage paiement post-annulation
--     - Interdit toute création directe au statut refunded.
--     - Interdit toute rétrogradation hors de refunded dès qu'un remboursement existe.
--     - Interdit toute altération des métadonnées de remboursement ou du paiement initial.
--     - Exige en permanence la concordance exacte avec public.event_cash_refunds.
--     - Interdit de repasser paid -> pending si cancelled / refund_status <> none / remboursement existant.
CREATE OR REPLACE FUNCTION public.require_event_cash_refund_ledger_match()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_has_refund_record BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.refund_status = 'refunded' THEN
      RAISE EXCEPTION 'Impossible de créer une réservation directement au statut refunded sans écriture préalable dans event_cash_refunds.';
    END IF;
    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  SELECT EXISTS (
    SELECT 1
    FROM public.event_cash_refunds r
    WHERE r.registration_id = OLD.id
  ) INTO v_has_refund_record;

  -- 1. Une fois remboursée ou dès qu'une ligne immuable existe dans event_cash_refunds
  IF OLD.refund_status = 'refunded' OR v_has_refund_record THEN
    IF NEW.refund_status <> 'refunded' THEN
      RAISE EXCEPTION 'Rétrogradation interdite : un remboursement validé dans event_cash_refunds ne peut jamais passer au statut %.', NEW.refund_status;
    END IF;

    IF OLD.refund_status = 'refunded' AND (
      NEW.refunded_amount_cents IS DISTINCT FROM OLD.refunded_amount_cents
      OR NEW.refunded_at IS DISTINCT FROM OLD.refunded_at
      OR NEW.refund_recorded_by IS DISTINCT FROM OLD.refund_recorded_by
      OR NEW.payment_status IS DISTINCT FROM OLD.payment_status
      OR NEW.paid_amount_cents IS DISTINCT FROM OLD.paid_amount_cents
      OR NEW.paid_at IS DISTINCT FROM OLD.paid_at
      OR NEW.paid_recorded_by IS DISTINCT FROM OLD.paid_recorded_by
    ) THEN
      RAISE EXCEPTION 'Les métadonnées d''un remboursement validé et du paiement initial encaissé sont strictement immuables.';
    END IF;
  END IF;

  -- 2. Tout état final NEW.refund_status = 'refunded' exige une concordance exacte avec le journal
  IF NEW.refund_status = 'refunded' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.event_cash_refunds r
      WHERE r.registration_id = NEW.id
        AND r.event_id = NEW.event_id
        AND r.refund_amount_cents = NEW.refunded_amount_cents
        AND r.refunded_at = NEW.refunded_at
        AND r.recorded_by = NEW.refund_recorded_by
    ) THEN
      RAISE EXCEPTION 'Le statut refunded exige une écriture concordante exacte dans event_cash_refunds.';
    END IF;
  END IF;

  -- 3. Interdire le retour paid -> pending/not_applicable après annulation ou remboursement
  IF OLD.payment_status = 'paid' AND NEW.payment_status <> 'paid' THEN
    IF OLD.booking_status = 'cancelled'
       OR NEW.booking_status = 'cancelled'
       OR OLD.refund_status <> 'none'
       OR NEW.refund_status <> 'none'
       OR v_has_refund_record THEN
      RAISE EXCEPTION 'Impossible de revenir sur un paiement encaissé lorsque la réservation est annulée, à rembourser ou remboursée.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- =============================================================================
-- 8. PRIVILÈGES DE TABLES & POLITIQUES ROW LEVEL SECURITY (RLS)
-- =============================================================================
-- Sécurité stricte sur les 5 tables dédiées au module d'inscriptions :
--   - anon          : AUCUN accès direct.
--   - authenticated : SELECT uniquement, filtré par RLS sur public.is_admin() = true.
--                     AUCUNE écriture directe autorisée hors RPC SECURITY DEFINER Phase 2.
--   - service_role  : accès serveur complet (clé strictement côté serveur Next.js).

REVOKE ALL ON TABLE public.event_registration_settings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.event_registration_groups FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.event_registrations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.event_payment_history FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.event_cash_refunds FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.event_registration_settings TO authenticated;
GRANT SELECT ON TABLE public.event_registration_groups TO authenticated;
GRANT SELECT ON TABLE public.event_registrations TO authenticated;
GRANT SELECT ON TABLE public.event_payment_history TO authenticated;
GRANT SELECT ON TABLE public.event_cash_refunds TO authenticated;

GRANT ALL ON TABLE public.event_registration_settings TO service_role;
GRANT ALL ON TABLE public.event_registration_groups TO service_role;
GRANT ALL ON TABLE public.event_registrations TO service_role;
GRANT ALL ON TABLE public.event_payment_history TO service_role;
GRANT ALL ON TABLE public.event_cash_refunds TO service_role;

ALTER TABLE public.event_registration_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_registration_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_payment_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_cash_refunds ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin read event_registration_settings" ON public.event_registration_settings;
CREATE POLICY "Admin read event_registration_settings"
  ON public.event_registration_settings
  FOR SELECT
  TO authenticated
  USING (public.is_admin() = true);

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
-- 9. FONCTIONS SOCLE SÉCURISÉES (PHASE 1)
-- =============================================================================

-- 9.A [C4] Hachage SHA-256 des jetons d'accès externes (aucun jeton en clair stocké)
--     search_path durci avec pg_temp explicitement en dernière position.
CREATE OR REPLACE FUNCTION public.hash_event_access_token(p_raw_token TEXT)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, extensions, public, pg_temp
AS $$
BEGIN
  IF p_raw_token IS NULL OR pg_catalog.length(pg_catalog.btrim(p_raw_token)) < 16 THEN
    RETURN NULL;
  END IF;
  RETURN pg_catalog.encode(
    digest(pg_catalog.convert_to(pg_catalog.btrim(p_raw_token), 'UTF8'), 'sha256'),
    'hex'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.hash_event_access_token(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hash_event_access_token(TEXT) TO service_role;

-- 9.B [C1 + C4] Générateur de référence lisible unique (12 caractères hex = 48 bits d'entropie)
--     - Applique UPPER() AVANT REGEXP_REPLACE() afin de préserver les préfixes en minuscules.
--     - Vérifie l'unicité sur LES DEUX tables (event_registration_groups ET event_registrations).
CREATE OR REPLACE FUNCTION public.generate_event_booking_code(p_prefix TEXT)
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, extensions, public, pg_temp
AS $$
DECLARE
  v_clean_prefix TEXT;
  v_ym TEXT;
  v_rand TEXT;
  v_candidate TEXT;
  v_attempt INTEGER := 0;
  v_exists BOOLEAN := FALSE;
BEGIN
  v_clean_prefix := pg_catalog.left(
    pg_catalog.regexp_replace(pg_catalog.upper(COALESCE(p_prefix, 'EVT')), '[^A-Z]', '', 'g'),
    6
  );
  IF pg_catalog.length(v_clean_prefix) = 0 THEN
    v_clean_prefix := 'EVT';
  END IF;

  v_ym := pg_catalog.to_char(NOW() AT TIME ZONE 'Europe/Paris', 'YYYYMM');

  LOOP
    v_attempt := v_attempt + 1;
    v_rand := pg_catalog.upper(pg_catalog.encode(gen_random_bytes(6), 'hex'));
    v_candidate := v_clean_prefix || '-' || v_ym || '-' || v_rand;

    SELECT (
      EXISTS (SELECT 1 FROM public.event_registration_groups WHERE group_reference = v_candidate)
      OR EXISTS (SELECT 1 FROM public.event_registrations WHERE booking_reference = v_candidate)
    ) INTO v_exists;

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

-- 9.C [C5 + C4] Résolution et vérification stricte en base de l'acteur administrateur
--     Ne se fie JAMAIS à un claim JWT app_metadata potentiellement obsolète :
--     vérifie systématiquement auth.users (role = 'ADMIN', deleted_at IS NULL, non banni)
--     aussi bien en session authentifiée qu'en appel serveur service_role.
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
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_auth_uid UUID;
  v_jwt_role TEXT;
BEGIN
  v_auth_uid := auth.uid();

  -- Cas 1 : Session utilisateur authentifiée (ignore tout p_actor_admin_id externe)
  IF v_auth_uid IS NOT NULL THEN
    IF public.is_active_verified_event_admin_id(v_auth_uid) THEN
      RETURN QUERY SELECT v_auth_uid, 'authenticated_rpc'::TEXT;
      RETURN;
    END IF;
    RETURN;
  END IF;

  -- Cas 2 : Appel serveur via service_role — exige un p_actor_admin_id réel, ADMIN et actif en BDD
  BEGIN
    v_jwt_role := COALESCE(auth.jwt()->>'role', '');
  EXCEPTION
    WHEN OTHERS THEN
      v_jwt_role := '';
  END;

  IF v_jwt_role = 'service_role' AND p_actor_admin_id IS NOT NULL THEN
    IF public.is_active_verified_event_admin_id(p_actor_admin_id) THEN
      RETURN QUERY SELECT p_actor_admin_id, 'service_role_server'::TEXT;
      RETURN;
    END IF;
  END IF;

  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_verified_event_admin_actor(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_verified_event_admin_actor(UUID) TO service_role;

-- 9.D Vérification réelle des droits du plan d'un participant pour le tarif membre
--     - Toujours évaluée sur p_participant_user_id (jamais sur booked_by_user_id).
--     - Préserve les abonnements historiques : ne filtre PAS sur plans.is_active.
--     - Se fonde strictement sur le statut réel de l'abonnement (active, started_at <= NOW,
--       ends_at NULL ou >= NOW) et les droits physiques réels du plan.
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
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_settings RECORD;
  v_plan RECORD;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  IF p_participant_user_id IS NULL OR p_event_id IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  SELECT s.event_id, s.member_eligible_tiers, s.member_eligible_plan_codes
  INTO v_settings
  FROM public.event_registration_settings s
  WHERE s.event_id = p_event_id;

  IF v_settings IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  SELECT p.code, p.tier
  INTO v_plan
  FROM public.subscriptions sub
  JOIN public.plans p ON p.id = sub.plan_id
  WHERE sub.user_id = p_participant_user_id
    AND sub.status = 'active'
    AND sub.started_at IS NOT NULL
    AND sub.started_at <= v_now
    AND (sub.ends_at IS NULL OR sub.ends_at >= v_now)
    AND COALESCE(p.is_digital_plan, FALSE) = FALSE
    AND COALESCE(p.tier, '') NOT IN ('free', 'credit_pack', 'premium_digital')
    AND p.commitment IS NOT NULL
    AND (COALESCE(p.allows_small_group, FALSE) = TRUE OR COALESCE(p.allows_private, FALSE) = TRUE)
    AND (
      CASE
        WHEN v_settings.member_eligible_plan_codes IS NOT NULL
             AND COALESCE(pg_catalog.array_length(v_settings.member_eligible_plan_codes, 1), 0) > 0
          THEN pg_catalog.lower(COALESCE(p.code, '')) = ANY(
            SELECT pg_catalog.lower(c) FROM pg_catalog.unnest(v_settings.member_eligible_plan_codes) AS c
          )
        ELSE COALESCE(p.tier, '') = ANY(COALESCE(v_settings.member_eligible_tiers, ARRAY[]::TEXT[]))
      END
    )
  ORDER BY
    CASE WHEN p.tier = 'premium_club' THEN 1 ELSE 2 END ASC,
    sub.started_at DESC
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

-- 9.E [C6 + C4] Calcul serveur obligatoire et déterministe du tarif d'un participant (contrat Phase 2)
--     - Évalue toujours à partir de p_participant_user_id (jamais booked_by_user_id).
--     - Cohérent avec chk_event_reg_participant_tariff_coherence :
--       * Compte utilisateur valide éligible club   -> participant_type = 'member',  applied_tariff_tier = 'member'
--       * Compte utilisateur valide non éligible    -> participant_type = 'member',  applied_tariff_tier = 'external' (si externes autorisés)
--       * Participant sans compte                   -> participant_type = 'external', applied_tariff_tier = 'external' (si externes autorisés)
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
  v_elig RECORD;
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
    INTO v_elig
    FROM public.resolve_event_member_tariff(p_participant_user_id, p_event_id) r;
  END IF;

  IF COALESCE(v_elig.is_eligible, FALSE) = TRUE AND v_elig.applied_plan_code IS NOT NULL THEN
    IF v_settings.member_price_cents IS NULL THEN
      RAISE EXCEPTION 'Tarif membre non configuré pour cet événement (%).', p_event_id;
    END IF;
    v_amount := v_settings.member_price_cents;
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

-- 9.F [B2 + B3 + B4 + C6] Verrou trigger PostgreSQL : tarification figée, rattachement
--     d'identité et anonymisation RGPD
--     Sépare STRICTEMENT :
--       1) Le snapshot financier (applied_tariff_tier, applied_plan_code, amount_cents) :
--          verrouillé après paiement, annulation ou remboursement ; toujours validé contre
--          les tarifs officiels et resolve_event_member_tariff() lors de la création ou
--          d'un ajustement tarifaire explicitement autorisé avant paiement.
--       2) Le rattachement d'identité (participant_user_id / participant_type) :
--          autorisé même si la réservation est déjà payée ou si le tarif catalogue de
--          l'événement a changé entre-temps, SANS jamais recalculer le montant historique.
--       3) L'anonymisation RGPD (participant_user_id -> NULL) :
--          autorisée EXCLUSIVEMENT si le compte n'existe plus actif dans auth.users
--          (ON DELETE SET NULL réel ou compte supprimé).
CREATE OR REPLACE FUNCTION public.enforce_event_registration_member_tariff()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_elig RECORD;
  v_settings RECORD;
  v_financial_fields_changed BOOLEAN := FALSE;
  v_identity_link_changed BOOLEAN := FALSE;
  v_account_still_active BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_financial_fields_changed :=
      NEW.applied_tariff_tier IS DISTINCT FROM OLD.applied_tariff_tier
      OR NEW.applied_plan_code IS DISTINCT FROM OLD.applied_plan_code
      OR NEW.amount_cents IS DISTINCT FROM OLD.amount_cents
      OR NEW.event_id IS DISTINCT FROM OLD.event_id;

    v_identity_link_changed :=
      NEW.participant_user_id IS DISTINCT FROM OLD.participant_user_id
      OR NEW.participant_type IS DISTINCT FROM OLD.participant_type;

    -- Cas 1 : Aucun changement tarifaire ni d'identité (ex: paiement, présence, notes, annulation, remboursement)
    IF NOT v_financial_fields_changed AND NOT v_identity_link_changed THEN
      RETURN NEW;
    END IF;

    -- Cas 2 [B3] : Passage participant_user_id -> NULL (anonymisation RGPD uniquement)
    IF OLD.participant_user_id IS NOT NULL AND NEW.participant_user_id IS NULL THEN
      SELECT EXISTS (
        SELECT 1
        FROM auth.users u
        WHERE u.id = OLD.participant_user_id
          AND u.deleted_at IS NULL
      ) INTO v_account_still_active;

      IF v_account_still_active THEN
        RAISE EXCEPTION 'DETACH_FORBIDDEN: impossible de mettre participant_user_id à NULL tant que le compte utilisateur (%) existe actif dans auth.users.', OLD.participant_user_id;
      END IF;

      IF v_financial_fields_changed OR NEW.participant_type IS DISTINCT FROM OLD.participant_type THEN
        RAISE EXCEPTION 'L''anonymisation RGPD doit conserver intégralement participant_type, applied_tariff_tier, applied_plan_code et amount_cents.';
      END IF;

      -- Compte réellement supprimé dans auth.users (ON DELETE SET NULL / RGPD) :
      -- conserve l'instantané historique et comptable intact.
      RETURN NEW;
    END IF;

    -- Cas 3 [B2] : Rattachement d'identité pur SANS modification financière
    --              Autorisé même si payment_status = 'paid' ou si le tarif catalogue
    --              de l'événement a changé depuis la réservation ; ne recalcule JAMAIS le tarif.
    IF NOT v_financial_fields_changed AND v_identity_link_changed THEN
      -- Interdire le transfert d'une place déjà liée vers un autre utilisateur sur un tarif membre
      -- ou après paiement / annulation / remboursement (seul le rattachement initial NULL -> UUID est libre)
      IF OLD.participant_user_id IS NOT NULL
         AND NEW.participant_user_id IS DISTINCT FROM OLD.participant_user_id
         AND (
           OLD.applied_tariff_tier = 'member'
           OR OLD.payment_status = 'paid'
           OR OLD.booking_status = 'cancelled'
           OR OLD.refund_status <> 'none'
         ) THEN
        RAISE EXCEPTION 'Impossible de réassigner participant_user_id vers un autre compte sur une réservation au tarif membre, payée, annulée ou remboursée.';
      END IF;

      -- Interdire toute incohérence participant_type / participant_user_id
      IF NEW.participant_type = 'member' AND NEW.participant_user_id IS NULL THEN
        RAISE EXCEPTION 'Un participant qualifié membre doit être rattaché à un compte utilisateur actif.';
      END IF;

      IF NEW.participant_type = 'external' AND NEW.participant_user_id IS NOT NULL THEN
        IF OLD.participant_user_id IS NULL THEN
          -- Rattachement d'un compte membre à une ancienne inscription externe : promotion automatique
          NEW.participant_type := 'member';
        ELSE
          RAISE EXCEPTION 'Un participant rattaché à un compte utilisateur ne peut pas être rétrogradé en participant_type = external.';
        END IF;
      END IF;

      IF NEW.participant_user_id IS NOT NULL THEN
        SELECT EXISTS (
          SELECT 1
          FROM auth.users u
          WHERE u.id = NEW.participant_user_id
            AND u.deleted_at IS NULL
        ) INTO v_account_still_active;

        IF NOT v_account_still_active THEN
          RAISE EXCEPTION 'PARTICIPANT_ACCOUNT_NOT_FOUND: le compte utilisateur (%) est introuvable ou supprimé.', NEW.participant_user_id;
        END IF;

        NEW.participant_type := 'member';
      END IF;

      RETURN NEW;
    END IF;

    -- Cas 4 : Modification financière (v_financial_fields_changed = TRUE)
    IF OLD.payment_status = 'paid'
       OR OLD.booking_status = 'cancelled'
       OR OLD.refund_status <> 'none' THEN
      RAISE EXCEPTION 'Les données tarifaires d''une réservation payée, annulée ou remboursée sont verrouillées.';
    END IF;
  END IF;

  -- Validation complète sur INSERT ou sur modification financière autorisée avant paiement
  IF TG_OP = 'INSERT' OR v_financial_fields_changed THEN
    IF NEW.participant_type = 'member' AND NEW.participant_user_id IS NULL THEN
      RAISE EXCEPTION 'Un participant qualifié membre doit être lié à son compte lors de la création.';
    END IF;

    IF NEW.participant_user_id IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1
        FROM auth.users u
        WHERE u.id = NEW.participant_user_id
          AND u.deleted_at IS NULL
      ) INTO v_account_still_active;

      IF NOT v_account_still_active THEN
        RAISE EXCEPTION 'PARTICIPANT_ACCOUNT_NOT_FOUND: le compte utilisateur (%) est introuvable ou supprimé.', NEW.participant_user_id;
      END IF;
    END IF;

    SELECT s.member_price_cents, s.external_price_cents, s.allow_external_registration
    INTO v_settings
    FROM public.event_registration_settings s
    WHERE s.event_id = NEW.event_id;

    IF v_settings IS NULL THEN
      RAISE EXCEPTION 'Configuration tarifaire introuvable pour l''événement (%).', NEW.event_id;
    END IF;

    IF NEW.applied_tariff_tier = 'member' THEN
      IF NEW.participant_user_id IS NULL THEN
        RAISE EXCEPTION 'Tarif membre refusé : un participant sans compte membre ne peut pas bénéficier du tarif membre.';
      END IF;

      SELECT r.is_eligible, r.applied_plan_code
      INTO v_elig
      FROM public.resolve_event_member_tariff(NEW.participant_user_id, NEW.event_id) r;

      IF NOT COALESCE(v_elig.is_eligible, FALSE) OR v_elig.applied_plan_code IS NULL THEN
        RAISE EXCEPTION 'Tarif membre refusé : le participant (%) ne dispose d''aucun abonnement club actif éligible.', NEW.participant_user_id;
      END IF;

      IF v_settings.member_price_cents IS NULL OR NEW.amount_cents IS DISTINCT FROM v_settings.member_price_cents THEN
        RAISE EXCEPTION 'Montant membre invalide : le tarif officiel est de % cents.', v_settings.member_price_cents;
      END IF;

      NEW.participant_type := 'member';
      NEW.applied_plan_code := v_elig.applied_plan_code;

    ELSIF NEW.applied_tariff_tier = 'external' THEN
      IF NOT v_settings.allow_external_registration THEN
        RAISE EXCEPTION 'EXTERNAL_REGISTRATION_DISABLED: les inscriptions externes sont désactivées pour cet événement.';
      END IF;

      IF v_settings.external_price_cents IS NULL OR NEW.amount_cents IS DISTINCT FROM v_settings.external_price_cents THEN
        RAISE EXCEPTION 'Montant externe invalide : le tarif officiel est de % cents.', v_settings.external_price_cents;
      END IF;

      NEW.applied_plan_code := NULL;

    ELSIF NEW.applied_tariff_tier = 'free' THEN
      -- [B4] Un participant externe en gratuité reste refusé si les externes sont désactivés
      IF NEW.participant_type = 'external' AND NOT v_settings.allow_external_registration THEN
        RAISE EXCEPTION 'EXTERNAL_REGISTRATION_DISABLED: les inscriptions externes (y compris gratuites) sont désactivées pour cet événement.';
      END IF;

      IF NEW.amount_cents <> 0 THEN
        RAISE EXCEPTION 'Une réservation gratuite doit avoir un montant de 0 centime.';
      END IF;

      NEW.applied_plan_code := NULL;

    ELSE
      RAISE EXCEPTION 'Tarif événement inconnu (%).', NEW.applied_tariff_tier;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Installation ordonnée des triggers sur public.event_registrations (ordre numérique explicite)
DROP TRIGGER IF EXISTS trg_event_registrations_updated_at ON public.event_registrations;
DROP TRIGGER IF EXISTS trg_enforce_event_reg_member_tariff ON public.event_registrations;
DROP TRIGGER IF EXISTS trg_require_event_cash_refund_ledger_match ON public.event_registrations;
DROP TRIGGER IF EXISTS trg_01_validate_event_reg_booking_rules ON public.event_registrations;
DROP TRIGGER IF EXISTS trg_02_enforce_event_reg_member_tariff ON public.event_registrations;
DROP TRIGGER IF EXISTS trg_03_require_event_cash_refund_ledger_match ON public.event_registrations;
DROP TRIGGER IF EXISTS trg_99_event_registrations_updated_at ON public.event_registrations;

CREATE TRIGGER trg_01_validate_event_reg_booking_rules
  BEFORE INSERT OR UPDATE ON public.event_registrations
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_event_registration_booking_rules();

CREATE TRIGGER trg_02_enforce_event_reg_member_tariff
  BEFORE INSERT OR UPDATE ON public.event_registrations
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_event_registration_member_tariff();

CREATE TRIGGER trg_03_require_event_cash_refund_ledger_match
  BEFORE INSERT OR UPDATE ON public.event_registrations
  FOR EACH ROW
  EXECUTE FUNCTION public.require_event_cash_refund_ledger_match();

CREATE TRIGGER trg_99_event_registrations_updated_at
  BEFORE UPDATE ON public.event_registrations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_events_module_updated_at();

-- 9.G [B1 + C3 + C4] Disponibilité publique qualitative des événements
--     - ZÉRO donnée personnelle (PII), ZÉRO confirmed_count, ZÉRO remaining_spots,
--       ZÉRO max_capacity exposés publiquement.
--     - Expose uniquement un indicateur qualitatif : 'available' | 'last_spots' | 'full' | 'closed'.
--     - Évalue public.is_events_service_active() une seule fois (STABLE, fail-closed).
--     - Masque les tarifs et paramètres d'inscription pour les événements archivés ('completed')
--       ou non ouverts.
CREATE OR REPLACE FUNCTION public.get_public_events_availability(
  p_event_ids UUID[] DEFAULT NULL
)
RETURNS TABLE (
  event_id UUID,
  availability_status TEXT,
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
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_service_active BOOLEAN := public.is_events_service_active();
BEGIN
  RETURN QUERY
  WITH counts AS (
    SELECT r.event_id, COUNT(*)::INTEGER AS cnt
    FROM public.event_registrations r
    WHERE r.booking_status = 'confirmed'
      AND (p_event_ids IS NULL OR r.event_id = ANY(p_event_ids))
    GROUP BY r.event_id
  ),
  computed AS (
    SELECT
      e.id AS event_id,
      (e.status = 'published'::public.event_status) AS is_published,
      s.capacity_mode,
      s.max_capacity,
      COALESCE(s.low_spots_threshold, 5) AS low_spots_threshold,
      COALESCE(c.cnt, 0) AS confirmed_cnt,
      COALESCE(s.registration_enabled, FALSE) AS reg_enabled,
      (s.cancelled_at IS NOT NULL) AS is_cancelled,
      COALESCE(s.allow_external_registration, FALSE) AS allow_ext,
      s.registration_deadline AS reg_deadline,
      s.member_price_cents AS mem_price,
      s.external_price_cents AS ext_price,
      (
        e.status = 'published'::public.event_status
        AND s.event_id IS NOT NULL
        AND s.cancelled_at IS NULL
        AND s.capacity_mode = 'limited'
        AND s.max_capacity IS NOT NULL
        AND COALESCE(c.cnt, 0) >= s.max_capacity
      ) AS calc_is_full,
      (
        v_service_active = TRUE
        AND e.status = 'published'::public.event_status
        AND s.event_id IS NOT NULL
        AND s.registration_enabled = TRUE
        AND s.cancelled_at IS NULL
        AND e.starts_at IS NOT NULL
        AND e.starts_at > v_now
        AND (s.registration_deadline IS NULL OR v_now <= s.registration_deadline)
        AND s.capacity_mode IN ('limited', 'unlimited')
        AND s.member_price_cents IS NOT NULL
        AND (s.allow_external_registration = FALSE OR s.external_price_cents IS NOT NULL)
        AND (
          s.capacity_mode = 'unlimited'
          OR (s.max_capacity IS NOT NULL AND COALESCE(c.cnt, 0) < s.max_capacity)
        )
      ) AS calc_reg_open
    FROM public.events e
    LEFT JOIN public.event_registration_settings s ON s.event_id = e.id
    LEFT JOIN counts c ON c.event_id = e.id
    WHERE e.status IN ('published'::public.event_status, 'completed'::public.event_status)
      AND (p_event_ids IS NULL OR e.id = ANY(p_event_ids))
  )
  SELECT
    cp.event_id,
    CASE
      WHEN NOT cp.is_published OR cp.is_cancelled OR NOT cp.reg_enabled THEN 'closed'::TEXT
      WHEN cp.calc_is_full THEN 'full'::TEXT
      WHEN NOT cp.calc_reg_open THEN 'closed'::TEXT
      WHEN cp.capacity_mode = 'limited'
           AND cp.max_capacity IS NOT NULL
           AND (cp.max_capacity - cp.confirmed_cnt) <= cp.low_spots_threshold
        THEN 'last_spots'::TEXT
      ELSE 'available'::TEXT
    END AS availability_status,
    cp.calc_is_full AS is_full,
    cp.calc_reg_open AS registration_open,
    CASE
      WHEN cp.is_published AND cp.reg_enabled AND NOT cp.is_cancelled THEN cp.allow_ext
      ELSE FALSE
    END AS allow_external_registration,
    CASE
      WHEN cp.is_published AND cp.reg_enabled AND NOT cp.is_cancelled THEN cp.reg_deadline
      ELSE NULL::TIMESTAMPTZ
    END AS registration_deadline,
    CASE
      WHEN cp.is_published AND cp.reg_enabled AND NOT cp.is_cancelled THEN cp.mem_price
      ELSE NULL::INTEGER
    END AS member_price_cents,
    CASE
      WHEN cp.is_published AND cp.reg_enabled AND NOT cp.is_cancelled AND cp.allow_ext THEN cp.ext_price
      ELSE NULL::INTEGER
    END AS external_price_cents
  FROM computed cp;
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_events_availability(UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_events_availability(UUID[]) TO anon, authenticated, service_role;

-- =============================================================================
-- 10. RÉVOCATION EXPLICITE DE TOUTES LES FONCTIONS TRIGGER (HORS POSTGREST)
-- =============================================================================
REVOKE ALL ON FUNCTION public.set_events_module_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_event_registration_settings() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_event_status_to_registration_settings() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_event_registration_group() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_event_registration_booking_rules() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_event_financial_history_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_event_payment_history() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_event_cash_refund() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_event_cash_refund_to_registration() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.require_event_cash_refund_ledger_match() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_event_registration_member_tariff() FROM PUBLIC, anon, authenticated;

COMMIT;
