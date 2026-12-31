-- =============================================================================
-- STRIKING CAMP — PHASE 1.4 / MIGRATION #3 (COURS INDIVIDUELS — B4)
-- Fichier : 20261231_03_private_booking_and_daily_slots_b4.sql
-- =============================================================================
-- Objectifs :
--   1. Harmoniser `public.create_private_booking(UUID)` avec `get_member_private_quota_status()` :
--        - Préserver intégralement la logique de capacité 4 à 6 pratiquants (`COALESCE(max_capacity, 6)`)
--          déjà en production.
--        - Lire le quota dans l'ordre `COALESCE(s.private_sessions_quota, p.private_sessions_per_period, 8)`
--          (préserve strictement le quota 12 des abonnés existants, applique 8 aux nouveaux plans).
--        - Remplacer le message d'erreur figé `(12/12)` par un formatage dynamique `(%s/%s)`.
--        - Vérifier également `ends_at <= v_now` et durcir `search_path`.
--   2. Rendre `public.admin_generate_daily_private_slots(DATE)` 100 % dynamique :
--        - Supprimer les 6 créneaux horaires codés en dur (`08:00..16:00`) et `max_capacity = 1`.
--        - Lire exclusivement `public.recurring_schedule_templates` (`is_active = TRUE`, `type = 'private'`).
-- =============================================================================

BEGIN;

-- 1. Harmonisation de create_private_booking(UUID)
CREATE OR REPLACE FUNCTION public.create_private_booking(p_class_session_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_user_id UUID;
  v_sub RECORD;
  v_session RECORD;
  v_now TIMESTAMPTZ := NOW();
  v_cycle_start TIMESTAMPTZ;
  v_cycle_end TIMESTAMPTZ;
  v_months_elapsed INT;
  v_quota_total INT := 0;
  v_sessions_consumed INT := 0;
  v_sessions_remaining INT := 0;
  v_current_participants INT := 0;
  v_max_capacity INT := 6;
  v_new_booking_id UUID;
BEGIN
  -- 0. Statut global du service Cours Individuel
  IF NOT public.is_service_active('private') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'SERVICE_UNAVAILABLE',
      'message', 'Le service Cours Individuels est actuellement désactivé et indisponible à la réservation.'
    );
  END IF;

  -- 1. Authentification
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'UNAUTHORIZED',
      'message', 'Veuillez vous connecter pour réserver un Cours Individuel.'
    );
  END IF;

  -- 2. Verrouillage exclusif de l'abonnement privé actif du membre
  SELECT
    s.id,
    s.started_at,
    s.ends_at,
    s.private_sessions_quota,
    p.name AS plan_name,
    p.type AS plan_type,
    p.allows_private,
    p.private_sessions_per_period
  INTO v_sub
  FROM public.subscriptions s
  JOIN public.plans p ON s.plan_id = p.id
  WHERE s.user_id = v_user_id
    AND s.status = 'active'
    AND (s.ends_at IS NULL OR s.ends_at >= v_now)
    AND p.allows_private = TRUE
    AND p.type = 'private'
  ORDER BY s.started_at DESC
  LIMIT 1
  FOR UPDATE OF s;

  IF v_sub IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'NO_ACTIVE_PRIVATE_PLAN',
      'message', 'Vous devez posséder une formule Cours Individuel active pour réserver.'
    );
  END IF;

  -- 3. Verrouillage exclusif de la séance cible
  SELECT id, discipline, type, starts_at, ends_at, max_capacity, is_active
  INTO v_session
  FROM public.class_sessions
  WHERE id = p_class_session_id
  FOR UPDATE;

  IF v_session IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'SESSION_NOT_FOUND',
      'message', 'Séance introuvable.'
    );
  END IF;

  IF v_session.is_active = FALSE THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'SESSION_INACTIVE',
      'message', 'Ce créneau n''est plus disponible.'
    );
  END IF;

  IF v_session.type <> 'private' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'INVALID_SESSION_TYPE',
      'message', 'Ce créneau n''est pas un Cours Individuel.'
    );
  END IF;

  IF v_session.ends_at IS NOT NULL AND v_session.ends_at <= v_now THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'SESSION_ALREADY_FINISHED',
      'message', 'Impossible de réserver un créneau déjà terminé.'
    );
  END IF;

  IF v_session.starts_at <= v_now THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'SESSION_ALREADY_STARTED',
      'message', 'Impossible de réserver un créneau déjà commencé ou passé.'
    );
  END IF;

  -- 4. Vérification anti-doublon pour ce membre sur cette séance
  IF EXISTS (
    SELECT 1 FROM public.bookings
    WHERE class_session_id = p_class_session_id
      AND user_id = v_user_id
      AND status = 'confirmed'
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'ALREADY_BOOKED',
      'message', 'Vous avez déjà réservé cette séance.'
    );
  END IF;

  -- 5. Vérification de la capacité dynamique sous verrou (4 à 6 pratiquants, configurable admin)
  v_max_capacity := GREATEST(1, COALESCE(v_session.max_capacity, 6));

  SELECT COUNT(id)
  INTO v_current_participants
  FROM public.bookings
  WHERE class_session_id = p_class_session_id
    AND status = 'confirmed';

  IF v_current_participants >= v_max_capacity THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'SESSION_FULL',
      'message', 'Cette séance est complète. Il n''y a plus de place disponible.'
    );
  END IF;

  -- 6. Calcul du solde de quota sous verrou (aligné sur get_member_private_quota_status)
  v_quota_total := COALESCE(
    v_sub.private_sessions_quota,
    v_sub.private_sessions_per_period,
    8
  );

  IF v_now >= v_sub.started_at THEN
    v_months_elapsed := (
      (EXTRACT(YEAR FROM v_now) - EXTRACT(YEAR FROM v_sub.started_at)) * 12 +
      (EXTRACT(MONTH FROM v_now) - EXTRACT(MONTH FROM v_sub.started_at))
    );

    v_cycle_start := v_sub.started_at + (v_months_elapsed || ' months')::INTERVAL;
    IF v_cycle_start > v_now THEN
      v_months_elapsed := v_months_elapsed - 1;
      v_cycle_start := v_sub.started_at + (v_months_elapsed || ' months')::INTERVAL;
    END IF;

    v_cycle_end := v_cycle_start + INTERVAL '1 month';
  ELSE
    v_cycle_start := v_sub.started_at;
    v_cycle_end := v_sub.started_at + INTERVAL '1 month';
  END IF;

  SELECT COUNT(b.id)
  INTO v_sessions_consumed
  FROM public.bookings b
  JOIN public.class_sessions cs ON b.class_session_id = cs.id
  WHERE b.user_id = v_user_id
    AND cs.type = 'private'
    AND cs.starts_at >= v_cycle_start
    AND cs.starts_at < v_cycle_end
    AND (
      b.status = 'confirmed'
      OR (b.status = 'cancelled' AND b.is_late_cancellation = TRUE)
    );

  v_sessions_remaining := GREATEST(0, v_quota_total - v_sessions_consumed);

  -- 7. Blocage strict si quota mensuel épuisé (message dynamique sans 12/12 codé en dur)
  IF v_sessions_remaining <= 0 THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'PRIVATE_QUOTA_EXHAUSTED',
      'message', pg_catalog.format(
        'Vous avez utilisé toutes vos séances de Cours Individuels pour le cycle en cours (%s/%s).',
        v_quota_total,
        v_quota_total
      )
    );
  END IF;

  -- 8. Insertion sécurisée de la réservation
  INSERT INTO public.bookings (
    user_id,
    class_session_id,
    status,
    attendance_status,
    is_late_cancellation,
    created_at
  ) VALUES (
    v_user_id,
    p_class_session_id,
    'confirmed',
    'pending',
    FALSE,
    v_now
  )
  RETURNING id INTO v_new_booking_id;

  RETURN jsonb_build_object(
    'success', true,
    'booking_id', v_new_booking_id,
    'capacity', v_max_capacity,
    'booked_count', v_current_participants + 1,
    'remaining_places', v_max_capacity - (v_current_participants + 1),
    'remaining_sessions', v_sessions_remaining - 1,
    'message', 'Votre réservation de Cours Individuel est confirmée avec succès.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_private_booking(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_private_booking(UUID) TO authenticated, service_role, postgres;

-- 2. Refonte 100 % dynamique de admin_generate_daily_private_slots(DATE)
--    Lit exclusivement `recurring_schedule_templates` (aucun horaire ni capacité codés en dur)
CREATE OR REPLACE FUNCTION public.admin_generate_daily_private_slots(p_date date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_count INT := 0;
  v_dow INT;
  v_tmpl RECORD;
  v_start_ts TIMESTAMPTZ;
  v_end_ts TIMESTAMPTZ;
BEGIN
  IF NOT public.is_admin() THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'FORBIDDEN',
      'message', 'Action réservée aux administrateurs.'
    );
  END IF;

  IF p_date IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'INVALID_DATE',
      'message', 'La date cible est obligatoire.'
    );
  END IF;

  -- Conversion ISODOW (1=Lundi..7=Dimanche) vers convention Striking Camp (0=Lundi..6=Dimanche)
  v_dow := EXTRACT(ISODOW FROM p_date)::INT - 1;

  FOR v_tmpl IN
    SELECT
      id,
      discipline,
      level,
      start_time,
      end_time,
      GREATEST(1, COALESCE(max_capacity, 6)) AS max_capacity
    FROM public.recurring_schedule_templates
    WHERE is_active = TRUE
      AND type = 'private'
      AND day_of_week = v_dow
      AND end_time > start_time
    ORDER BY start_time ASC
  LOOP
    v_start_ts := ((p_date + v_tmpl.start_time)::TIMESTAMP AT TIME ZONE 'Europe/Paris');
    v_end_ts := ((p_date + v_tmpl.end_time)::TIMESTAMP AT TIME ZONE 'Europe/Paris');

    INSERT INTO public.class_sessions (
      template_id,
      discipline,
      type,
      level,
      category,
      target_age_group,
      starts_at,
      ends_at,
      max_capacity,
      is_active
    ) VALUES (
      v_tmpl.id,
      v_tmpl.discipline,
      'private',
      v_tmpl.level,
      'cours_individuel',
      'all',
      v_start_ts,
      v_end_ts,
      v_tmpl.max_capacity,
      TRUE
    )
    ON CONFLICT (starts_at) WHERE type = 'private' DO NOTHING;

    IF FOUND THEN
      v_count := v_count + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'slots_created', v_count,
    'target_date', p_date,
    'message', pg_catalog.format('%s créneau(x) de cours individuel généré(s) pour le %s.', v_count, p_date)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_generate_daily_private_slots(DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_generate_daily_private_slots(DATE) TO authenticated, service_role, postgres;

NOTIFY pgrst, 'reload schema';

COMMIT;
