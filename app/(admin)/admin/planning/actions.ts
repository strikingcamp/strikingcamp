"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { assertAdminUser } from "@/lib/supabase/auth-admin";

export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0=Lundi, 5=Samedi
export type SessionType = "small_group" | "private";
export type PlanningCategory = "cours_adulte" | "lady_striking" | "kid_boxing";
export type TargetAgeGroup = "all" | "5_8" | "9_13";

export interface RecurringTemplateItem {
  id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  type: SessionType;
  category?: PlanningCategory | string;
  target_age_group?: TargetAgeGroup | string;
  discipline: string;
  level: string;
  max_capacity: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface AdminDatedSessionParticipant {
  bookingId: string;
  userId: string;
  memberName: string;
  phone: string;
  email?: string;
  planName: string;
  status: string;
  attendanceStatus: "pending" | "present" | "absent";
  createdAt: string;
}

export interface AdminDatedSessionItem {
  id: string;
  template_id?: string | null;
  type: SessionType;
  category?: PlanningCategory | string;
  target_age_group?: TargetAgeGroup | string;
  discipline: string;
  level: string;
  starts_at: string;
  ends_at: string;
  max_capacity: number;
  is_active: boolean;
  bookedCount: number;
  participants?: AdminDatedSessionParticipant[];
}

export interface AdminPlanningDataResult {
  success: boolean;
  templates: RecurringTemplateItem[];
  sessions: AdminDatedSessionItem[];
  error?: string;
}

export interface MutationResult {
  success: boolean;
  data?: any;
  error?: string;
  hasBookings?: boolean;
  bookingsCount?: number;
  message?: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidUuid(id: string | null | undefined): boolean {
  if (!id || typeof id !== "string") return false;
  return UUID_REGEX.test(id.trim());
}

/**
 * Vérifie l'authentification et le rôle ADMIN côté serveur via assertAdminUser (app_metadata uniquement).
 */
async function verifyAdminAuth() {
  return await assertAdminUser();
}

/**
 * Récupère les données complètes de planning pour l'administration :
 * - Les modèles récurrents (semaine type)
 * - Les séances physiques datées avec décompte des réservations
 */
export async function getAdminPlanningDataServerAction(): Promise<AdminPlanningDataResult> {
  try {
    await verifyAdminAuth();
    const adminSupabase = createAdminClient();

    // 1. Récupération des templates récurrents
    let templates: RecurringTemplateItem[] = [];
    const { data: tmplData, error: tmplError } = await adminSupabase
      .from("recurring_schedule_templates")
      .select("*")
      .order("day_of_week", { ascending: true })
      .order("start_time", { ascending: true });

    if (tmplError) {
      console.warn("[getAdminPlanningDataServerAction] Note sur templates récurrents :", tmplError.message);
    } else if (tmplData) {
      templates = tmplData as RecurringTemplateItem[];
    }

    // 2. Récupération des séances datées (horizon 4 semaines autour d'aujourd'hui pour l'admin)
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - 7); // 1 semaine en arrière
    const endDate = new Date();
    endDate.setDate(endDate.getDate() + 28); // 4 semaines en avant

    const { data: sessionsData, error: sessionsError } = await adminSupabase
      .from("class_sessions")
      .select("id, template_id, type, discipline, level, starts_at, ends_at, max_capacity, is_active")
      .gte("starts_at", startDate.toISOString())
      .lte("starts_at", endDate.toISOString())
      .order("starts_at", { ascending: true });

    if (sessionsError) {
      console.error("[getAdminPlanningDataServerAction] Erreur sessions :", sessionsError.message);
    }

    const rawSessions = sessionsData || [];
    const sessionIds = rawSessions.map((s) => s.id);

    // 3. Récupération des réservations confirmées associées (membres + essais)
    const countsMap = new Map<string, number>();
    if (sessionIds.length > 0) {
      const { data: bookingsData } = await adminSupabase
        .from("bookings")
        .select("id, class_session_id")
        .in("class_session_id", sessionIds)
        .eq("status", "confirmed");

      if (bookingsData) {
        for (const b of bookingsData) {
          if (b.class_session_id) {
            countsMap.set(b.class_session_id, (countsMap.get(b.class_session_id) || 0) + 1);
          }
        }
      }

      const { data: trialBookingsData } = await adminSupabase
        .from("trial_bookings")
        .select("id, class_session_id")
        .in("class_session_id", sessionIds)
        .eq("status", "confirmed");

      if (trialBookingsData) {
        for (const tb of trialBookingsData) {
          if (tb.class_session_id) {
            countsMap.set(tb.class_session_id, (countsMap.get(tb.class_session_id) || 0) + 1);
          }
        }
      }
    }

    const sessions: AdminDatedSessionItem[] = rawSessions.map((s) => ({
      id: s.id,
      template_id: s.template_id,
      type: (s.type === "private" ? "private" : "small_group") as SessionType,
      discipline: s.discipline,
      level: s.level || "Tous niveaux",
      starts_at: s.starts_at,
      ends_at: s.ends_at || s.starts_at,
      max_capacity: s.max_capacity ?? (s.type === "private" ? 6 : 12),
      is_active: s.is_active ?? true,
      bookedCount: countsMap.get(s.id) || 0,
    }));

    return {
      success: true,
      templates,
      sessions,
    };
  } catch (err: any) {
    console.error("[getAdminPlanningDataServerAction] Exception :", err);
    return {
      success: false,
      templates: [],
      sessions: [],
      error: err?.message || "Erreur lors du chargement du planning administrateur.",
    };
  }
}

import { parisLocalToUtcIso } from "@/lib/supabase/admin";
import { getCurrentParisMondayDateStr } from "@/lib/supabase/small-group";

function revalidatePlanningPaths() {
  revalidatePath("/planning");
  revalidatePath("/kid-boxing");
  revalidatePath("/disciplines/kid-boxing");
  revalidatePath("/admin/planning");
  revalidatePath("/admin/kid-boxing");
  revalidatePath("/admin/cours-prives");
  revalidatePath("/admin/reservations");
  revalidatePath("/admin/parametres");
  revalidatePath("/membre/planning");
}

/**
 * Synchronise précisément les séances class_sessions pour un template donné sur les 12 prochaines semaines.
 * Gère avec exactitude le fuseau Europe/Paris (UTC+2 été / UTC+1 hiver) et remonte les erreurs éventuelles.
 */
async function syncClassSessionsForTemplate(
  adminSupabase: any,
  template: RecurringTemplateItem
): Promise<{ syncedCount: number; errors: string[] }> {
  const currentMondayStr = getCurrentWeekMondayIso();
  const [mYear, mMonth, mDay] = currentMondayStr.split("-").map(Number);
  let syncedCount = 0;
  const errors: string[] = [];

  for (let w = 0; w < 12; w++) {
    const d = new Date(Date.UTC(mYear, mMonth - 1, mDay + (w * 7) + template.day_of_week, 12, 0, 0));
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(d.getUTCDate()).padStart(2, "0");
    const dateStr = `${yyyy}-${mm}-${dd}`;

    const startTime = template.start_time.slice(0, 5);
    const endTime = template.end_time
      ? template.end_time.slice(0, 5)
      : `${startTime.slice(0, 2)}:50`;

    const starts_at = parisLocalToUtcIso(dateStr, startTime);
    const ends_at = parisLocalToUtcIso(dateStr, endTime);

    // Vérifier si une séance existe déjà
    let query = adminSupabase
      .from("class_sessions")
      .select("id, is_active, template_id")
      .eq("starts_at", starts_at);
    if (template.type === "private") {
      query = query.eq("type", "private");
    } else {
      query = query.eq("template_id", template.id);
    }
    const { data: existing, error: existingErr } = await query.maybeSingle();

    if (existingErr) {
      errors.push(`${dateStr} (lecture) : ${existingErr.message}`);
      continue;
    }

    const resolvedCategory =
      template.type === "private"
        ? "cours_individuel"
        : template.discipline.toLowerCase().includes("lady")
        ? "lady_striking"
        : template.discipline.toLowerCase().includes("kid")
        ? "kid_boxing"
        : template.category || "cours_adulte";
    const resolvedAgeGroup = template.target_age_group || "all";

    if (existing) {
      const sessionPayload: Record<string, any> = {
        template_id: template.id,
        discipline: template.discipline,
        level: template.level,
        category: resolvedCategory,
        target_age_group: resolvedAgeGroup,
        max_capacity: template.max_capacity,
        is_active: template.is_active,
      };

      const { error: updateErr } = await adminSupabase
        .from("class_sessions")
        .update(sessionPayload)
        .eq("id", existing.id);

      if (updateErr) {
        errors.push(`${dateStr} (maj) : ${updateErr.message}`);
      } else {
        syncedCount++;
      }
    } else if (template.is_active) {
      const insertPayload: Record<string, any> = {
        template_id: template.id,
        discipline: template.discipline,
        type: template.type,
        level: template.level,
        category: resolvedCategory,
        target_age_group: resolvedAgeGroup,
        starts_at,
        ends_at,
        max_capacity: template.max_capacity,
        is_active: true,
      };

      const { error: insertErr } = await adminSupabase
        .from("class_sessions")
        .insert(insertPayload);

      if (insertErr) {
        errors.push(`${dateStr} (création) : ${insertErr.message}`);
      } else {
        syncedCount++;
      }
    }
  }

  if (errors.length > 0) {
    console.error(
      `[syncClassSessionsForTemplate] ${errors.length} erreur(s) pour template ${template.id} :`,
      errors
    );
  }

  return { syncedCount, errors };
}

/**
 * Appelle la RPC `generate_recurring_schedule` en respectant la signature réelle
 * `(p_start_date, p_weeks_count)` avec repli sur `(p_start_date, p_days_count)`.
 */
async function invokeGenerateRecurringScheduleRpc(
  adminSupabase: any,
  startDateIso: string
): Promise<{ ok: boolean; error?: string; data?: unknown }> {
  const genRes = await adminSupabase.rpc("generate_recurring_schedule", {
    p_start_date: startDateIso,
    p_weeks_count: 12,
  });

  if (genRes.error) {
    const fallbackRes = await adminSupabase.rpc("generate_recurring_schedule", {
      p_start_date: startDateIso,
      p_days_count: 84,
    });
    if (!fallbackRes.error) {
      return { ok: true, data: fallbackRes.data };
    }
    return {
      ok: false,
      error: genRes.error.message || fallbackRes.error.message,
    };
  }

  return { ok: true, data: genRes.data };
}

function normalizeTime(timeStr: string): string {
  const trimmed = timeStr.trim();
  if (trimmed.length === 5) {
    return `${trimmed}:00`;
  }
  return trimmed;
}

/**
 * Crée un nouveau modèle récurrent dans recurring_schedule_templates
 * et instancie automatiquement les séances physiques correspondantes sur les 12 semaines futures.
 */
export async function createRecurringTemplateServerAction(payload: {
  day_of_week: number;
  start_time: string;
  end_time: string;
  type: SessionType;
  category?: PlanningCategory | string;
  target_age_group?: TargetAgeGroup | string;
  discipline: string;
  level: string;
  max_capacity: number;
}): Promise<MutationResult> {
  try {
    await verifyAdminAuth();
    const adminSupabase = createAdminClient();

    const startTimeFormatted = normalizeTime(payload.start_time);
    const endTimeFormatted = normalizeTime(payload.end_time);

    const effectiveDiscipline = payload.discipline;
    const effectiveLevel =
      effectiveDiscipline === "Lady Striking"
        ? "100% féminin"
        : payload.level === "100% féminin"
        ? "Fondamentaux"
        : payload.level;

    let computedCategory = payload.category || "cours_adulte";
    if (payload.type === "private") computedCategory = "cours_individuel";
    else if (effectiveDiscipline.toLowerCase().includes("lady")) computedCategory = "lady_striking";
    else if (effectiveDiscipline.toLowerCase().includes("kid")) computedCategory = "kid_boxing";

    let computedAgeGroup = payload.type === "private" ? "all" : (payload.target_age_group || "all");
    if (computedCategory === "kid_boxing" && computedAgeGroup === "all") {
      if (effectiveLevel.includes("5-8") || effectiveLevel.includes("5_8")) computedAgeGroup = "5_8";
      else if (effectiveLevel.includes("9-13") || effectiveLevel.includes("9_13")) computedAgeGroup = "9_13";
    }

    const rawCap = Number(payload.max_capacity);
    const validatedCapacity = (!isNaN(rawCap) && rawCap >= 1 && Number.isInteger(rawCap))
      ? rawCap
      : payload.type === "private"
      ? 6
      : 12;

    // 1. Insertion dans recurring_schedule_templates (avec persistance explicite category + target_age_group)
    const insertData: Record<string, any> = {
      day_of_week: payload.day_of_week,
      start_time: startTimeFormatted,
      end_time: endTimeFormatted,
      type: payload.type,
      discipline: effectiveDiscipline,
      level: effectiveLevel,
      category: computedCategory,
      target_age_group: computedAgeGroup,
      max_capacity: validatedCapacity,
      is_active: true,
      updated_at: new Date().toISOString(),
    };

    const { data: newTmpl, error: insertError } = await adminSupabase
      .from("recurring_schedule_templates")
      .insert(insertData)
      .select("*")
      .single();

    if (insertError || !newTmpl) {
      console.error(`[AdminPlanning:Create ERROR] Step: insert_template | Code: ${insertError?.code} | Message: ${insertError?.message}`);
      return {
        success: false,
        error: insertError?.message || "Impossible de créer ce créneau récurrent.",
      };
    }

    // Normaliser l'objet retourné
    const normalizedNewTmpl = {
      ...newTmpl,
      category: newTmpl.category || computedCategory,
      target_age_group: newTmpl.target_age_group || computedAgeGroup,
    };

    // 2. Synchronisation directe des 12 semaines
    let syncErrors: string[] = [];
    try {
      const syncRes = await syncClassSessionsForTemplate(
        adminSupabase,
        normalizedNewTmpl as RecurringTemplateItem
      );
      syncErrors = syncRes.errors;
    } catch (syncErr) {
      const msg = syncErr instanceof Error ? syncErr.message : String(syncErr);
      console.error("[AdminPlanning:Create] Erreur synchronisation directe :", msg);
      syncErrors.push(msg);
    }

    // 3. Déclenchement de la génération immédiate sur l'horizon pour instancier les séances
    const rpcRes = await invokeGenerateRecurringScheduleRpc(
      adminSupabase,
      getCurrentWeekMondayIso()
    );
    if (!rpcRes.ok) {
      console.warn("[AdminPlanning:Create] RPC generate_recurring_schedule :", rpcRes.error);
    }

    revalidatePlanningPaths();

    const syncWarning =
      syncErrors.length > 0 && !rpcRes.ok
        ? ` Attention : synchronisation partielle des séances datées (${syncErrors.length} erreur(s)). Utilisez « Synchroniser le planning » si besoin.`
        : "";

    return {
      success: true,
      data: newTmpl,
      message: `Créneau récurrent ${payload.discipline} (${payload.start_time}) créé et planifié.${syncWarning}`,
    };
  } catch (err: any) {
    console.error("[AdminPlanning:Create EXCEPTION] :", err?.message || err);
    return { success: false, error: err?.message || "Erreur serveur inattendue." };
  }
}


/**
 * Met à jour un modèle récurrent dans recurring_schedule_templates.
 * Si cascadeFutureSessions === true, répercute sur les séances futures qui n'ont AUCUNE réservation confirmée.
 */
export async function updateRecurringTemplateServerAction(
  templateId: string,
  payload: {
    day_of_week?: number;
    start_time?: string;
    end_time?: string;
    type?: SessionType;
    category?: PlanningCategory | string;
    target_age_group?: TargetAgeGroup | string;
    discipline?: string;
    level?: string;
    max_capacity?: number;
    is_active?: boolean;
  },
  forceCascade = false
): Promise<MutationResult> {
  if (!isValidUuid(templateId)) {
    return {
      success: false,
      error: `Identifiant de modèle récurrent invalide : "${templateId}". Un identifiant UUID Supabase valide est requis.`,
    };
  }

  try {
    await verifyAdminAuth();
    const adminSupabase = createAdminClient();

    const normalizedPayload = {
      ...payload,
      start_time: payload.start_time ? normalizeTime(payload.start_time) : undefined,
      end_time: payload.end_time ? normalizeTime(payload.end_time) : undefined,
    };

    // 1. Récupération du template actuel pour détecter les changements d'horaire, de jour ou de discipline
    const { data: oldTmpl, error: fetchOldErr } = await adminSupabase
      .from("recurring_schedule_templates")
      .select("*")
      .eq("id", templateId)
      .single();

    if (fetchOldErr || !oldTmpl) {
      console.error(`[AdminPlanning:Update ERROR] Step: fetch_old_template | TemplateId: ${templateId} | Code: ${fetchOldErr?.code} | Message: ${fetchOldErr?.message}`);
      return { success: false, error: fetchOldErr?.message || "Créneau introuvable." };
    }

    const targetDiscipline = normalizedPayload.discipline ?? oldTmpl.discipline;
    if (targetDiscipline === "Lady Striking") {
      normalizedPayload.level = "100% féminin";
    } else if (normalizedPayload.level === "100% féminin") {
      normalizedPayload.level = "Fondamentaux";
    }

    const isScheduleOrDisciplineChanged = Boolean(
      oldTmpl && (
        (normalizedPayload.day_of_week !== undefined && normalizedPayload.day_of_week !== oldTmpl.day_of_week) ||
        (normalizedPayload.start_time && normalizedPayload.start_time.slice(0, 5) !== oldTmpl.start_time.slice(0, 5)) ||
        (normalizedPayload.end_time && normalizedPayload.end_time.slice(0, 5) !== oldTmpl.end_time.slice(0, 5)) ||
        (normalizedPayload.discipline && normalizedPayload.discipline !== oldTmpl.discipline)
      )
    );

    if (normalizedPayload.max_capacity !== undefined) {
      const cap = Number(normalizedPayload.max_capacity);
      if (isNaN(cap) || cap < 1 || !Number.isInteger(cap)) {
        return {
          success: false,
          error: "La capacité maximale doit être un entier positif supérieur ou égal à 1.",
        };
      }
      normalizedPayload.max_capacity = cap;
    }

    // 2. Vérification des réservations (membres ET cours d'essai) sur les séances de la semaine courante et futures
    const currentWeekMondayIso = `${getCurrentWeekMondayIso()}T00:00:00.000Z`;
    const { data: futureSessions } = await adminSupabase
      .from("class_sessions")
      .select("id")
      .eq("template_id", templateId)
      .gte("starts_at", currentWeekMondayIso);

    const futureSessionIds = (futureSessions || []).map((s) => s.id);
    let totalBookings = 0;
    const bookedCountPerSession = new Map<string, number>();

    if (futureSessionIds.length > 0) {
      const { data: memberBookingsData } = await adminSupabase
        .from("bookings")
        .select("class_session_id")
        .in("class_session_id", futureSessionIds)
        .eq("status", "confirmed");

      const { data: trialBookingsData } = await adminSupabase
        .from("trial_bookings")
        .select("class_session_id")
        .in("class_session_id", futureSessionIds)
        .eq("status", "confirmed");

      for (const b of (memberBookingsData || [])) {
        if (b.class_session_id) {
          bookedCountPerSession.set(b.class_session_id, (bookedCountPerSession.get(b.class_session_id) || 0) + 1);
        }
      }
      for (const tb of (trialBookingsData || [])) {
        if (tb.class_session_id) {
          bookedCountPerSession.set(tb.class_session_id, (bookedCountPerSession.get(tb.class_session_id) || 0) + 1);
        }
      }

      totalBookings = (memberBookingsData?.length || 0) + (trialBookingsData?.length || 0);
    }

    // SÉCURITÉ CAPACITÉ : Refuser si l'admin réduit la capacité sous le nombre de personnes déjà inscrites
    if (normalizedPayload.max_capacity !== undefined && futureSessionIds.length > 0) {
      let maxBookedOnAnySession = 0;
      for (const count of bookedCountPerSession.values()) {
        if (count > maxBookedOnAnySession) {
          maxBookedOnAnySession = count;
        }
      }

      if (normalizedPayload.max_capacity < maxBookedOnAnySession) {
        return {
          success: false,
          error: `Impossible de réduire la capacité à ${normalizedPayload.max_capacity} places : ${maxBookedOnAnySession} personnes sont déjà inscrites.`,
        };
      }
    }

    // Si des réservations existent et que l'administrateur modifie jour/horaire/discipline sans avoir forcé l'action
    if (isScheduleOrDisciplineChanged && totalBookings > 0 && !forceCascade) {
      return {
        success: false,
        hasBookings: true,
        bookingsCount: totalBookings,
        message: `Attention : ${totalBookings} réservation(s) confirmée(s) (membres ou cours d'essai) existent déjà sur les séances futures de ce créneau. Les séances déjà réservées seront préservées. Confirmez-vous la modification récurrente ?`,
      };
    }

    // Identifier les séances qui ONT des réservations (strictement préservées) et celles NON réservées
    let unbookedSessionIds: string[] = [];
    if (futureSessionIds.length > 0) {
      const bookedIdsSet = new Set(bookedCountPerSession.keys());
      unbookedSessionIds = futureSessionIds.filter((id) => !bookedIdsSet.has(id));
    }

    // 3. Mise à jour du template (avec persistance explicite de category & target_age_group)
    const targetType = normalizedPayload.type ?? oldTmpl.type;
    let resolvedCategory = normalizedPayload.category ?? oldTmpl.category ?? "cours_adulte";
    if (targetType === "private") resolvedCategory = "cours_individuel";
    else if (targetDiscipline.toLowerCase().includes("lady")) resolvedCategory = "lady_striking";
    else if (targetDiscipline.toLowerCase().includes("kid")) resolvedCategory = "kid_boxing";

    const resolvedAgeGroup =
      targetType === "private"
        ? "all"
        : normalizedPayload.target_age_group ?? oldTmpl.target_age_group ?? "all";

    const updatePayload: Record<string, any> = {
      updated_at: new Date().toISOString(),
      category: resolvedCategory,
      target_age_group: resolvedAgeGroup,
    };
    if (normalizedPayload.day_of_week !== undefined) updatePayload.day_of_week = normalizedPayload.day_of_week;
    if (normalizedPayload.start_time !== undefined) updatePayload.start_time = normalizedPayload.start_time;
    if (normalizedPayload.end_time !== undefined) updatePayload.end_time = normalizedPayload.end_time;
    if (normalizedPayload.type !== undefined) updatePayload.type = normalizedPayload.type;
    if (normalizedPayload.discipline !== undefined) updatePayload.discipline = normalizedPayload.discipline;
    if (normalizedPayload.level !== undefined) updatePayload.level = normalizedPayload.level;
    if (normalizedPayload.max_capacity !== undefined) updatePayload.max_capacity = normalizedPayload.max_capacity;
    if (normalizedPayload.is_active !== undefined) updatePayload.is_active = normalizedPayload.is_active;

    const { data: updatedTmpl, error: tmplErr } = await adminSupabase
      .from("recurring_schedule_templates")
      .update(updatePayload)
      .eq("id", templateId)
      .select("*")
      .single();

    if (tmplErr) {
      console.error(`[AdminPlanning:Update ERROR] Step: update_template | Code: ${tmplErr.code} | Message: ${tmplErr.message}`);
      return { success: false, error: tmplErr.message };
    }

    // 4. Synchronisation des séances physiques
    const syncErrors: string[] = [];
    let rpcError: string | undefined;

    if (isScheduleOrDisciplineChanged) {
      // Cas A : L'horaire, le jour ou la discipline a changé.
      // -> Supprimer les futures occurrences NON réservées à l'ancien horaire (évite tout doublon)
      if (unbookedSessionIds.length > 0) {
        const { error: delErr } = await adminSupabase
          .from("class_sessions")
          .delete()
          .in("id", unbookedSessionIds);
        if (delErr) {
          console.error("[AdminPlanning:Update] Erreur suppression anciennes séances :", delErr.message);
          syncErrors.push(delErr.message);
        }
      }

      // -> Synchroniser directement les nouvelles occurrences au nouvel horaire pour les 12 prochaines semaines
      try {
        const syncRes = await syncClassSessionsForTemplate(
          adminSupabase,
          updatedTmpl as RecurringTemplateItem
        );
        syncErrors.push(...syncRes.errors);
      } catch (syncErr) {
        const msg = syncErr instanceof Error ? syncErr.message : String(syncErr);
        console.error("[AdminPlanning:Update] Erreur synchronisation directe :", msg);
        syncErrors.push(msg);
      }

      // -> Déclencher la génération d'horizon
      const rpcRes = await invokeGenerateRecurringScheduleRpc(
        adminSupabase,
        getCurrentWeekMondayIso()
      );
      if (!rpcRes.ok) {
        rpcError = rpcRes.error;
        console.warn("[AdminPlanning:Update] RPC generate_recurring_schedule :", rpcRes.error);
      }
    } else {
      // Cas B : Changement simple (niveau, capacité, is_active)
      // -> Mise à jour de toutes les séances futures (ouvre les nouvelles places ou ajuste le niveau)
      if (futureSessionIds.length > 0) {
        const sessionPatch: any = {
          category: resolvedCategory,
          target_age_group: resolvedAgeGroup,
        };
        if (normalizedPayload.level) sessionPatch.level = normalizedPayload.level;
        if (normalizedPayload.max_capacity !== undefined) sessionPatch.max_capacity = normalizedPayload.max_capacity;
        if (typeof normalizedPayload.is_active === "boolean") sessionPatch.is_active = normalizedPayload.is_active;

        if (Object.keys(sessionPatch).length > 0) {
          const { error: patchErr } = await adminSupabase
            .from("class_sessions")
            .update(sessionPatch)
            .in("id", futureSessionIds);
          if (patchErr) {
            console.error("[AdminPlanning:Update] Erreur mise à jour séances futures :", patchErr.message);
            syncErrors.push(patchErr.message);
          }
        }
      }

      try {
        const syncRes = await syncClassSessionsForTemplate(
          adminSupabase,
          updatedTmpl as RecurringTemplateItem
        );
        syncErrors.push(...syncRes.errors);
      } catch (syncErr) {
        const msg = syncErr instanceof Error ? syncErr.message : String(syncErr);
        console.error("[AdminPlanning:Update] Erreur sync in situ :", msg);
        syncErrors.push(msg);
      }
    }

    revalidatePlanningPaths();

    const syncWarning =
      syncErrors.length > 0 && rpcError
        ? ` Attention : synchronisation partielle des séances futures (${syncErrors.length} erreur(s)).`
        : "";

    return {
      success: true,
      data: updatedTmpl,
      message:
        (isScheduleOrDisciplineChanged
          ? "Créneau repositionné et futures séances synchronisées au nouvel horaire."
          : "Modèle récurrent et séances futures synchronisés avec succès.") + syncWarning,
    };
  } catch (err: any) {
    console.error("[AdminPlanning:Update EXCEPTION] :", err?.message || err);
    return { success: false, error: err?.message || "Erreur lors de la modification." };
  }
}

/**
 * Active ou désactive un modèle récurrent
 */
export async function toggleRecurringTemplateStatusServerAction(
  templateId: string,
  isActive: boolean
): Promise<MutationResult> {
  return updateRecurringTemplateServerAction(templateId, { is_active: isActive }, true);
}

/**
 * Active ou désactive tous les créneaux d'un type donné pour une journée entière (ex: fermer/ouvrir les cours privés le Samedi)
 */
export async function toggleDayTemplatesStatusServerAction(
  dayOfWeek: number,
  type: SessionType,
  isActive: boolean
): Promise<MutationResult> {
  try {
    await verifyAdminAuth();
    const adminSupabase = createAdminClient();

    const { data: tmpls, error } = await adminSupabase
      .from("recurring_schedule_templates")
      .select("*")
      .eq("day_of_week", dayOfWeek)
      .eq("type", type);

    if (error || !tmpls) {
      return { success: false, error: error?.message || "Erreur lors de la récupération des créneaux du jour." };
    }

    for (const t of tmpls) {
      await updateRecurringTemplateServerAction(t.id, { is_active: isActive }, true);
    }

    revalidatePlanningPaths();

    return {
      success: true,
      message: `Disponibilité du jour mise à jour (${isActive ? "Ouvert" : "Fermé"}).`,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Erreur lors du changement de statut journalier." };
  }
}


/**
 * Supprime un modèle récurrent (ou le désactive si des séances avec historique existent)
 */
export async function deleteRecurringTemplateServerAction(templateId: string): Promise<MutationResult> {
  if (!isValidUuid(templateId)) {
    return {
      success: false,
      error: `Identifiant de modèle récurrent invalide : "${templateId}". Un identifiant UUID Supabase valide est requis.`,
    };
  }

  try {
    await verifyAdminAuth();
    const adminSupabase = createAdminClient();

    // Vérifier si des réservations existent sur les séances associées (membres ET essais)
    const { data: sessions } = await adminSupabase
      .from("class_sessions")
      .select("id")
      .eq("template_id", templateId);

    const sIds = (sessions || []).map((s) => s.id);
    let bookingsCount = 0;
    if (sIds.length > 0) {
      const { count: mCount } = await adminSupabase
        .from("bookings")
        .select("id", { count: "exact", head: true })
        .in("class_session_id", sIds);

      const { count: tCount } = await adminSupabase
        .from("trial_bookings")
        .select("id", { count: "exact", head: true })
        .in("class_session_id", sIds);

      bookingsCount = (mCount || 0) + (tCount || 0);
    }

    if (bookingsCount > 0) {
      // Protection stricte : ne pas supprimer le template pour préserver l'intégrité historique, désactivation à la place
      await adminSupabase
        .from("recurring_schedule_templates")
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq("id", templateId);

      // Désactiver les séances non réservées de la semaine courante et futures
      const currentWeekMondayIso = `${getCurrentWeekMondayIso()}T00:00:00.000Z`;
      await adminSupabase
        .from("class_sessions")
        .update({ is_active: false })
        .eq("template_id", templateId)
        .gte("starts_at", currentWeekMondayIso);

      revalidatePlanningPaths();

      return {
        success: true,
        message: "Le créneau comporte un historique de réservations : il a été désactivé sans perte de données.",
      };
    }

    // Si aucune réservation n'existe : suppression propre
    await adminSupabase.from("class_sessions").delete().eq("template_id", templateId);
    await adminSupabase.from("recurring_schedule_templates").delete().eq("id", templateId);

    revalidatePlanningPaths();

    return {
      success: true,
      message: "Créneau récurrent supprimé avec succès.",
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Erreur lors de la suppression." };
  }
}

/**
 * Modifie UNIQUEMENT une séance physique datée précise dans class_sessions.
 * N'altère PAS le modèle récurrent pour les autres semaines.
 */
export async function updateSingleDatedSessionServerAction(
  sessionId: string,
  payload: {
    discipline?: string;
    level?: string;
    starts_at?: string;
    ends_at?: string;
    max_capacity?: number;
    is_active?: boolean;
    category?: PlanningCategory;
    target_age_group?: TargetAgeGroup;
  }
): Promise<MutationResult> {
  if (!isValidUuid(sessionId)) {
    return {
      success: false,
      error: `Identifiant de séance invalide : "${sessionId}". Un identifiant UUID Supabase valide est requis.`,
    };
  }

  try {
    await verifyAdminAuth();
    const adminSupabase = createAdminClient();

    // 1. Récupération de la séance
    const { data: session, error: fetchErr } = await adminSupabase
      .from("class_sessions")
      .select("id, starts_at, ends_at, max_capacity, is_active")
      .eq("id", sessionId)
      .single();

    if (fetchErr || !session) {
      return { success: false, error: "Séance introuvable." };
    }

    const now = new Date();
    if (session.ends_at && new Date(session.ends_at) <= now) {
      return { success: false, error: "Impossible de modifier une séance passée ou terminée." };
    }

    const patch: Record<string, any> = {};
    if (payload.discipline !== undefined) patch.discipline = payload.discipline;
    if (payload.level !== undefined) patch.level = payload.level;
    if (payload.starts_at !== undefined) patch.starts_at = payload.starts_at;
    if (payload.ends_at !== undefined) patch.ends_at = payload.ends_at;
    if (payload.is_active !== undefined) patch.is_active = payload.is_active;

    if (payload.max_capacity !== undefined) {
      const cap = Number(payload.max_capacity);
      if (isNaN(cap) || cap < 1 || !Number.isInteger(cap)) {
        return {
          success: false,
          error: "La capacité maximale doit être un entier positif supérieur ou égal à 1.",
        };
      }
      patch.max_capacity = cap;

      // Décompte des réservations confirmées existantes
      const { count: memberCount } = await adminSupabase
        .from("bookings")
        .select("id", { count: "exact", head: true })
        .eq("class_session_id", sessionId)
        .eq("status", "confirmed");

      const { count: trialCount } = await adminSupabase
        .from("trial_bookings")
        .select("id", { count: "exact", head: true })
        .eq("class_session_id", sessionId)
        .eq("status", "confirmed");

      const totalBooked = (memberCount || 0) + (trialCount || 0);

      if (cap < totalBooked) {
        return {
          success: false,
          error: `Impossible de réduire la capacité à ${cap} places : ${totalBooked} personne(s) sont déjà inscrite(s).`,
        };
      }
    }

    if (patch.discipline === "Lady Striking") {
      patch.level = "100% féminin";
    } else if (patch.discipline && patch.discipline !== "Lady Striking" && patch.level === "100% féminin") {
      patch.level = "Fondamentaux";
    }

    const { data: updatedSession, error: updateError } = await adminSupabase
      .from("class_sessions")
      .update(patch)
      .eq("id", sessionId)
      .select("*")
      .single();

    if (updateError) {
      return { success: false, error: updateError.message };
    }

    revalidatePath("/admin/planning");
    revalidatePath("/admin/cours-prives");
    revalidatePath("/admin/reservations");
    revalidatePath("/membre/planning");

    return {
      success: true,
      data: updatedSession,
      message: "Séance ponctuelle mise à jour avec succès.",
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Erreur lors de la mise à jour." };
  }
}

/**
 * Active / désactive une séance physique datée
 */
export async function toggleSingleSessionStatusServerAction(
  sessionId: string,
  isActive: boolean
): Promise<MutationResult> {
  if (!isValidUuid(sessionId)) {
    return {
      success: false,
      error: `Identifiant de séance invalide : "${sessionId}". Un identifiant UUID Supabase valide est requis.`,
    };
  }
  return updateSingleDatedSessionServerAction(sessionId, { is_active: isActive });
}

/**
 * Déclenche manuellement la prolongation / maintenance de l'horizon de planning (12 semaines).
 */
export async function triggerScheduleGenerationServerAction(): Promise<MutationResult> {
  try {
    await verifyAdminAuth();
    const adminSupabase = createAdminClient();

    let genRes = await adminSupabase.rpc("maintain_schedule_horizon", {
      p_target_weeks_ahead: 12,
    });

    if (genRes.error) {
      // Fallback vers generate_recurring_schedule
      genRes = await adminSupabase.rpc("generate_recurring_schedule", {
        p_start_date: getCurrentWeekMondayIso(),
        p_weeks_count: 12,
      });
      if (genRes.error) {
        genRes = await adminSupabase.rpc("generate_recurring_schedule", {
          p_start_date: getCurrentWeekMondayIso(),
          p_days_count: 84,
        });
      }
    }

    if (genRes.error) {
      return { success: false, error: genRes.error.message };
    }

    revalidatePlanningPaths();

    return {
      success: true,
      data: genRes.data,
      message: "Génération et maintien de l'horizon de 12 semaines terminés avec succès.",
    };
  } catch (err: any) {
    return { success: false, error: err?.message || "Erreur lors de la génération." };
  }
}

/**
 * Calcule la date du lundi de la semaine en cours en fuseau Europe/Paris (YYYY-MM-DD).
 * Évite le décalage UTC autour de minuit qui produisait un dimanche et faisait échouer
 * la vérification ISODOW = 1 dans `generate_recurring_schedule`.
 */
function getCurrentWeekMondayIso(): string {
  return getCurrentParisMondayDateStr();
}
