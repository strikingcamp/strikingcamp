-- =============================================================================
-- STRIKING CAMP — PHASE 1.4 / MIGRATION #2 (MOTEUR DE PLANNING 100 % DYNAMIQUE — B2)
-- Fichier : 20261231_02_dynamic_schedule_engine_b2.sql
-- =============================================================================
-- Objectifs :
--   1. Corriger le crash fatal `23505 unique_violation` dans `generate_recurring_schedule`
--      en séparant strictement la génération `type = 'small_group'` et `type = 'private'`.
--   2. Supprimer intégralement les 36 anciens créneaux privés codés en dur et
--      la capacité figée `max_capacity = 1` : la table `recurring_schedule_templates`
--      devient l'unique source de vérité pour TOUTES les disciplines et TOUS les formats.
--   3. Normaliser les métadonnées `category` sur `recurring_schedule_templates`
--      (ex: les 2 créneaux Lady Striking classés à tort `cours_adulte`) et propager
--      systématiquement `category` et `target_age_group` dans `class_sessions`.
--   4. Préserver strictement :
--        - Toutes les séances historiques `collective` (dont 5 liées à `trial_bookings`) :
--          AUCUNE ligne historique n'est modifiée ou désactivée.
--        - Le statut `is_active = FALSE` des séances ponctuellement annulées par l'admin
--          (ne jamais les réactiver de force sur `ON CONFLICT DO UPDATE`).
--        - Les capacités des séances déjà réservées (`GREATEST(EXCLUDED.max_capacity, booked)`).
--   5. Corriger `maintain_schedule_horizon(p_target_weeks_ahead)` pour vérifier
--      l'horizon PAR TEMPLATE ACTIF (`type IN ('small_group', 'private')`) sans
--      être bloqué par les anciennes séances `collective`.
--   6. Sécuriser `generate_recurring_schedule` et `maintain_schedule_horizon`
--      (search_path durci, garde d'autorisation interne, `REVOKE PUBLIC/anon/authenticated`).
-- =============================================================================

BEGIN;

-- 1. Harmonisation non destructive de la colonne `category` sur recurring_schedule_templates
--    (corrige notamment les 2 créneaux Lady Striking classés 'cours_adulte')
UPDATE public.recurring_schedule_templates
SET category = 'lady_striking',
    updated_at = NOW()
WHERE LOWER(discipline) LIKE '%lady%'
  AND category IS DISTINCT FROM 'lady_striking';

UPDATE public.recurring_schedule_templates
SET category = 'kid_boxing',
    updated_at = NOW()
WHERE LOWER(discipline) LIKE '%kid%'
  AND category IS DISTINCT FROM 'kid_boxing';

UPDATE public.recurring_schedule_templates
SET category = 'cours_individuel',
    updated_at = NOW()
WHERE type = 'private'
  AND category IS DISTINCT FROM 'cours_individuel';

-- 2. Refonte 100 % dynamique, générique et idempotente de generate_recurring_schedule
CREATE OR REPLACE FUNCTION public.generate_recurring_schedule(
  p_start_date DATE DEFAULT (DATE_TRUNC('week', (NOW() AT TIME ZONE 'Europe/Paris'))::DATE),
  p_weeks_count INT DEFAULT 12
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_inserted_group INT := 0;
  v_inserted_priv INT := 0;
BEGIN
  -- Contrôle strict d'accès : réservé au service interne (service_role/postgres) ou ADMIN authentifié
  IF COALESCE(pg_catalog.current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     AND CURRENT_USER NOT IN ('postgres', 'supabase_admin', 'service_role')
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN: Action réservée aux administrateurs ou au service interne.';
  END IF;

  IF p_weeks_count IS NULL OR p_weeks_count < 1 OR p_weeks_count > 13 THEN
    RAISE EXCEPTION 'p_weeks_count doit être compris entre 1 et 13 (reçu: %)', p_weeks_count;
  END IF;

  IF p_start_date IS NULL OR EXTRACT(ISODOW FROM p_start_date)::INT <> 1 THEN
    RAISE EXCEPTION 'p_start_date doit être un lundi (date reçue: %)', p_start_date;
  END IF;

  -- ───────────────────────────────────────────────────────────────────────────
  -- A. GÉNÉRATION GÉNÉRIQUE DES COURS COLLECTIFS / PROGRAMMES (`small_group`)
  --    Kick Boxing, Boxe Thaï, Boxe anglaise, Lady Striking, Kid Boxing, et
  --    toute future discipline créée depuis l'administration.
  -- ───────────────────────────────────────────────────────────────────────────
  WITH active_sg_templates AS (
    SELECT
      t.id AS template_id,
      t.discipline,
      t.type,
      t.level,
      CASE
        WHEN LOWER(t.discipline) LIKE '%lady%' THEN 'lady_striking'
        WHEN LOWER(t.discipline) LIKE '%kid%' THEN 'kid_boxing'
        WHEN t.category IN ('cours_adulte', 'lady_striking', 'kid_boxing') THEN t.category
        ELSE 'cours_adulte'
      END AS category,
      COALESCE(NULLIF(t.target_age_group, ''), 'all') AS target_age_group,
      t.day_of_week AS d_off,
      t.start_time AS t_start,
      t.end_time AS t_end,
      GREATEST(1, COALESCE(t.max_capacity, 12)) AS max_capacity
    FROM public.recurring_schedule_templates t
    WHERE t.is_active = TRUE
      AND t.type = 'small_group'
      AND t.end_time > t.start_time
  ),
  instantiated_group AS (
    SELECT
      tmpl.template_id,
      tmpl.discipline,
      tmpl.type,
      tmpl.level,
      tmpl.category,
      tmpl.target_age_group,
      (((p_start_date + (w.week_num * 7 + tmpl.d_off))::DATE + tmpl.t_start)::TIMESTAMP AT TIME ZONE 'Europe/Paris') AS starts_at,
      (((p_start_date + (w.week_num * 7 + tmpl.d_off))::DATE + tmpl.t_end)::TIMESTAMP AT TIME ZONE 'Europe/Paris') AS ends_at,
      tmpl.max_capacity
    FROM generate_series(0, p_weeks_count - 1) AS w(week_num)
    CROSS JOIN active_sg_templates tmpl
  ),
  ins_group AS (
    INSERT INTO public.class_sessions (
      template_id, discipline, type, level, category, target_age_group,
      starts_at, ends_at, max_capacity, is_active
    )
    SELECT
      template_id, discipline, type, level, category, target_age_group,
      starts_at, ends_at, max_capacity, TRUE
    FROM instantiated_group
    ON CONFLICT (type, discipline, starts_at) WHERE type IN ('small_group', 'collective')
    DO UPDATE SET
      template_id = EXCLUDED.template_id,
      level = EXCLUDED.level,
      category = EXCLUDED.category,
      target_age_group = EXCLUDED.target_age_group,
      ends_at = EXCLUDED.ends_at,
      -- Ne jamais réduire la capacité en dessous des réservations déjà confirmées
      max_capacity = GREATEST(
        EXCLUDED.max_capacity,
        (
          SELECT COUNT(*)::INT FROM public.bookings b
          WHERE b.class_session_id = public.class_sessions.id AND b.status = 'confirmed'
        ) + (
          SELECT COUNT(*)::INT FROM public.trial_bookings tb
          WHERE tb.class_session_id = public.class_sessions.id AND tb.status = 'confirmed'
        )
      )
      -- `is_active` est volontairement conservé tel quel pour ne pas réouvrir une séance annulée ponctuellement
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_inserted_group FROM ins_group;

  -- ───────────────────────────────────────────────────────────────────────────
  -- B. GÉNÉRATION 100 % DYNAMIQUE DES COURS INDIVIDUELS (`private`)
  --    Exclusivement pilotée par `recurring_schedule_templates` (aucun horaire
  --    ni capacité figée à 1).
  -- ───────────────────────────────────────────────────────────────────────────
  WITH active_priv_templates AS (
    SELECT
      t.id AS template_id,
      t.discipline,
      t.type,
      t.level,
      'cours_individuel'::TEXT AS category,
      'all'::TEXT AS target_age_group,
      t.day_of_week AS d_off,
      t.start_time AS t_start,
      t.end_time AS t_end,
      GREATEST(1, COALESCE(t.max_capacity, 6)) AS max_capacity
    FROM public.recurring_schedule_templates t
    WHERE t.is_active = TRUE
      AND t.type = 'private'
      AND t.end_time > t.start_time
  ),
  instantiated_priv AS (
    SELECT
      tmpl.template_id,
      tmpl.discipline,
      tmpl.type,
      tmpl.level,
      tmpl.category,
      tmpl.target_age_group,
      (((p_start_date + (w.week_num * 7 + tmpl.d_off))::DATE + tmpl.t_start)::TIMESTAMP AT TIME ZONE 'Europe/Paris') AS starts_at,
      (((p_start_date + (w.week_num * 7 + tmpl.d_off))::DATE + tmpl.t_end)::TIMESTAMP AT TIME ZONE 'Europe/Paris') AS ends_at,
      tmpl.max_capacity
    FROM generate_series(0, p_weeks_count - 1) AS w(week_num)
    CROSS JOIN active_priv_templates tmpl
  ),
  ins_priv AS (
    INSERT INTO public.class_sessions (
      template_id, discipline, type, level, category, target_age_group,
      starts_at, ends_at, max_capacity, is_active
    )
    SELECT
      template_id, discipline, type, level, category, target_age_group,
      starts_at, ends_at, max_capacity, TRUE
    FROM instantiated_priv
    ON CONFLICT (starts_at) WHERE type = 'private'
    DO UPDATE SET
      template_id = EXCLUDED.template_id,
      discipline = EXCLUDED.discipline,
      level = EXCLUDED.level,
      category = EXCLUDED.category,
      target_age_group = EXCLUDED.target_age_group,
      ends_at = EXCLUDED.ends_at,
      max_capacity = GREATEST(
        EXCLUDED.max_capacity,
        (
          SELECT COUNT(*)::INT FROM public.bookings b
          WHERE b.class_session_id = public.class_sessions.id AND b.status = 'confirmed'
        )
      )
      -- `is_active` conservé pour respecter les fermetures ponctuelles administratives
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_inserted_priv FROM ins_priv;

  RETURN jsonb_build_object(
    'success', TRUE,
    'start_date', p_start_date,
    'weeks_generated', p_weeks_count,
    'small_group_processed', v_inserted_group,
    'private_processed', v_inserted_priv,
    'total_processed', v_inserted_group + v_inserted_priv,
    'generated_at', NOW()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.generate_recurring_schedule(DATE, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_recurring_schedule(DATE, INT) TO service_role, postgres;

-- 3. Refonte de maintain_schedule_horizon(INT) :
--    - Ignore les anciennes séances 'collective' (sans les modifier ni les supprimer)
--    - Vérifie l'horizon PAR TEMPLATE ACTIF afin qu'aucun créneau ne reste orphelin
--    - Calcule le lundi courant en fuseau Europe/Paris
CREATE OR REPLACE FUNCTION public.maintain_schedule_horizon(
  p_target_weeks_ahead INT DEFAULT 12
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_paris_today DATE := (NOW() AT TIME ZONE 'Europe/Paris')::DATE;
  v_current_monday DATE;
  v_target_end_date DATE;
  v_target_monday DATE;
  v_active_templates_count INT := 0;
  v_templates_missing_future INT := 0;
  v_min_template_latest DATE;
  v_start_monday DATE;
  v_missing_weeks INT := 0;
  v_remaining_weeks INT;
  v_chunk_weeks INT;
  v_chunk_monday DATE;
  v_batches_count INT := 0;
  v_last_gen_result JSONB;
BEGIN
  IF p_target_weeks_ahead IS NULL OR p_target_weeks_ahead < 1 OR p_target_weeks_ahead > 52 THEN
    RAISE EXCEPTION 'p_target_weeks_ahead doit être compris entre 1 et 52 (reçu: %)', p_target_weeks_ahead;
  END IF;

  v_current_monday := (v_paris_today - (EXTRACT(ISODOW FROM v_paris_today)::INT - 1))::DATE;
  v_target_end_date := (v_paris_today + (p_target_weeks_ahead * 7))::DATE;
  v_target_monday := (v_target_end_date - (EXTRACT(ISODOW FROM v_target_end_date)::INT - 1))::DATE;

  -- Évaluation par template actif (small_group & private uniquement)
  SELECT
    COUNT(*)::INT,
    COUNT(*) FILTER (WHERE max_future_date IS NULL)::INT,
    MIN(max_future_date)
  INTO v_active_templates_count, v_templates_missing_future, v_min_template_latest
  FROM (
    SELECT
      t.id,
      MAX((cs.starts_at AT TIME ZONE 'Europe/Paris')::DATE)
        FILTER (WHERE cs.is_active = TRUE AND cs.starts_at >= NOW()) AS max_future_date
    FROM public.recurring_schedule_templates t
    LEFT JOIN public.class_sessions cs ON cs.template_id = t.id
    WHERE t.is_active = TRUE
      AND t.type IN ('small_group', 'private')
    GROUP BY t.id
  ) per_tmpl;

  IF v_active_templates_count = 0 THEN
    RETURN jsonb_build_object(
      'success', TRUE,
      'status', 'NO_ACTIVE_TEMPLATES',
      'active_templates_count', 0,
      'missing_weeks_generated', 0,
      'message', 'Aucun template de planning actif configuré.'
    );
  END IF;

  IF v_templates_missing_future > 0 OR v_min_template_latest IS NULL THEN
    -- Au moins un template actif n'a aucune séance future : on génère de la semaine courante
    -- jusqu'à la semaine cible (inclus) afin que chaque jour de la semaine atteigne v_target_monday.
    v_start_monday := v_current_monday;
    v_missing_weeks := ((v_target_monday - v_current_monday) / 7) + 1;
  ELSIF v_min_template_latest < v_target_monday THEN
    v_start_monday := GREATEST(
      v_current_monday,
      (v_min_template_latest - (EXTRACT(ISODOW FROM v_min_template_latest)::INT - 1) + 7)::DATE
    );
    v_missing_weeks := GREATEST(
      1,
      ((v_target_monday - v_start_monday) / 7) + 1
    );
  ELSE
    RETURN jsonb_build_object(
      'success', TRUE,
      'status', 'UP_TO_DATE',
      'active_templates_count', v_active_templates_count,
      'min_template_horizon_date', v_min_template_latest,
      'target_horizon_date', v_target_end_date,
      'missing_weeks_generated', 0,
      'message', 'Tous les templates actifs couvrent déjà l''horizon cible.'
    );
  END IF;

  v_remaining_weeks := v_missing_weeks;
  v_chunk_monday := v_start_monday;

  WHILE v_remaining_weeks > 0 LOOP
    v_chunk_weeks := LEAST(v_remaining_weeks, 13);
    v_last_gen_result := public.generate_recurring_schedule(v_chunk_monday, v_chunk_weeks);
    v_batches_count := v_batches_count + 1;
    v_remaining_weeks := v_remaining_weeks - v_chunk_weeks;
    v_chunk_monday := (v_chunk_monday + (v_chunk_weeks * 7))::DATE;
  END LOOP;

  RETURN jsonb_build_object(
    'success', TRUE,
    'status', 'HORIZON_MAINTAINED',
    'active_templates_count', v_active_templates_count,
    'templates_previously_missing', v_templates_missing_future,
    'generated_from_monday', v_start_monday,
    'missing_weeks_generated', v_missing_weeks,
    'batches_executed', v_batches_count,
    'target_horizon_date', v_target_end_date,
    'last_batch_result', v_last_gen_result,
    'maintained_at', NOW()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.maintain_schedule_horizon(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintain_schedule_horizon(INT) TO service_role, postgres;

-- 4. Synchronisation immédiate sur 12 semaines pour combler les 11 templates orphelins
SELECT public.maintain_schedule_horizon(12);

NOTIFY pgrst, 'reload schema';

COMMIT;
