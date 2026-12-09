"use server";

import { revalidatePath } from "next/cache";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EventCategory, EventStatus } from "@/data/events";
import {
  formatEventParisDateDisplay,
  formatEventParisTimeDisplay,
  normalizeEventTimestamptz,
  validateEventScheduleDates,
} from "@/lib/supabase/events";
import {
  areRegistrationSettingsEqual,
  isDefaultUnconfiguredSettings,
  mapDbRegistrationSettingsRow,
  mapRegistrationSettingsRpcError,
  validateEventRegistrationSettingsInput,
  type AdminUpsertEventRegistrationSettingsRpcResponse,
  type DbEventRegistrationSettingsRow,
  type EventRegistrationSettings,
  type EventRegistrationSettingsInput,
  type EventRegistrationSettingsRpcPayload,
  type EventSaveOperationReport,
} from "@/lib/supabase/event-registration-settings";

export interface EventMutationResultData {
  id: string;
  slug: string;
  startsAt: string | null;
  endsAt: string | null;
  status: EventStatus;
  registrationSettings?: EventRegistrationSettings | null;
  confirmedRegistrationsCount?: number;
}

export interface EventMutationPayload {
  title: string;
  slug?: string;
  category: EventCategory;
  categoryLabel?: string;
  status: EventStatus;
  isFeatured?: boolean;
  dateDisplay: string;
  timeDisplay: string;
  startsAt?: string | null;
  endsAt?: string | null;
  location: string;
  coach: string;
  price: string;
  spots?: string | null;
  description: string;
  highlights: string[];
  registrationUrl?: string | null;
  imageUrl?: string | null;
  registrationSettings?: EventRegistrationSettingsInput | null;
}

export interface ActionResult<T = unknown> {
  success: boolean;
  code?: string;
  data?: T;
  error?: string;
  message?: string;
  operationReport?: EventSaveOperationReport;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_DB_STATUSES: ReadonlySet<EventStatus> = new Set([
  "draft",
  "published",
  "completed",
  "cancelled",
]);

function isUuid(str: string): boolean {
  return UUID_REGEX.test(str);
}

function normalizeDbStatus(status?: string | null): EventStatus | null {
  const clean = (status || "").trim().toLowerCase() as EventStatus;
  return VALID_DB_STATUSES.has(clean) ? clean : null;
}

/**
 * Génère un slug URL propre à partir d'une chaîne
 */
function slugify(text: string): string {
  return text
    .toString()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/**
 * Vérification stricte de l'authentification et du rôle ADMIN
 */
async function verifyAdminAuth() {
  const sessionSupabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await sessionSupabase.auth.getUser();

  if (authError || !user) {
    return {
      authorized: false as const,
      error: "Session invalide ou expirée. Veuillez vous reconnecter.",
    };
  }

  const role = (user.app_metadata?.role || "").toUpperCase();
  if (role !== "ADMIN") {
    return {
      authorized: false as const,
      error: "Accès refusé. Privilèges administrateur requis.",
    };
  }

  return { authorized: true as const, user, sessionSupabase };
}

/**
 * Client DB pour les écritures CMS sur public.events (comportement existant préservé).
 */
function getEventsDbClient(sessionSupabase: SupabaseClient): SupabaseClient {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      return createAdminClient();
    } catch (err) {
      console.warn("[getEventsDbClient] Fallback sur sessionSupabase admin :", err);
    }
  }
  return sessionSupabase;
}

/**
 * Client service_role STRICT pour toutes les lectures/écritures du système d'inscription
 * (`event_registration_settings`, `event_registrations`, RPC `admin_upsert_event_registration_settings`).
 * Aucun fallback sur `sessionSupabase`.
 */
function requireRegistrationAdminClient():
  | { ok: true; adminDb: SupabaseClient }
  | { ok: false; code: string; error: string } {
  try {
    const adminDb = createAdminClient();
    return { ok: true, adminDb };
  } catch (err) {
    console.error("[requireRegistrationAdminClient] createAdminClient indisponible :", err);
    return {
      ok: false,
      code: "SERVICE_ROLE_MISSING",
      error: mapRegistrationSettingsRpcError("SERVICE_ROLE_MISSING"),
    };
  }
}

/**
 * Invalide les caches Next.js pertinents
 */
function invalidateEventsCaches() {
  revalidatePath("/evenements");
  revalidatePath("/admin/evenements");
  revalidatePath("/admin");
}

interface ResolvedEventRow {
  id: string;
  status?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
}

/**
 * Résout l'identifiant réel UUID d'un événement en base.
 */
async function resolveRealEventId(
  db: SupabaseClient,
  idOrFallback: string,
  slugHint?: string,
  titleHint?: string
): Promise<ResolvedEventRow | null> {
  if (isUuid(idOrFallback)) {
    const { data } = await db
      .from("events")
      .select("id, status, starts_at, ends_at")
      .eq("id", idOrFallback)
      .maybeSingle();
    return (data as ResolvedEventRow | null) || null;
  }

  if (slugHint) {
    const { data: bySlug } = await db
      .from("events")
      .select("id, status, starts_at, ends_at")
      .eq("slug", slugHint)
      .maybeSingle();

    if (bySlug) return bySlug as ResolvedEventRow;
  }

  if (titleHint) {
    const { data: byTitle } = await db
      .from("events")
      .select("id, status, starts_at, ends_at")
      .ilike("title", titleHint.trim())
      .maybeSingle();

    if (byTitle) return byTitle as ResolvedEventRow;
  }

  return null;
}

/**
 * Lecture serveur (service_role uniquement) des paramètres d'inscription et du nombre
 * d'inscriptions confirmées pour un événement donné.
 */
async function readEventRegistrationState(
  adminDb: SupabaseClient,
  eventId: string
): Promise<{
  settings: EventRegistrationSettings | null;
  confirmedCount: number;
  error?: string;
}> {
  const [settingsRes, confirmedRes] = await Promise.all([
    adminDb
      .from("event_registration_settings")
      .select(
        "event_id, registration_enabled, capacity_mode, max_capacity, low_spots_threshold, member_price_cents, external_price_cents, allow_external_registration, member_eligible_tiers, member_eligible_plan_codes, registration_deadline, cancellation_deadline_hours, max_participants_per_booking, cancelled_at, cancellation_reason, created_at, updated_at"
      )
      .eq("event_id", eventId)
      .maybeSingle(),
    adminDb
      .from("event_registrations")
      .select("id", { count: "exact", head: true })
      .eq("event_id", eventId)
      .eq("booking_status", "confirmed"),
  ]);

  if (settingsRes.error) {
    return {
      settings: null,
      confirmedCount: 0,
      error: settingsRes.error.message,
    };
  }
  if (confirmedRes.error) {
    return {
      settings: settingsRes.data
        ? mapDbRegistrationSettingsRow(settingsRes.data as DbEventRegistrationSettingsRow)
        : null,
      confirmedCount: 0,
      error: confirmedRes.error.message,
    };
  }

  return {
    settings: settingsRes.data
      ? mapDbRegistrationSettingsRow(settingsRes.data as DbEventRegistrationSettingsRow)
      : null,
    confirmedCount: confirmedRes.count ?? 0,
  };
}

/**
 * Appel exclusif serveur (service_role) de la RPC `admin_upsert_event_registration_settings`.
 */
async function executeUpsertRegistrationSettingsRpc(
  adminDb: SupabaseClient,
  actorAdminId: string,
  eventId: string,
  rpcPayload: EventRegistrationSettingsRpcPayload
): Promise<
  | {
      ok: true;
      settings: EventRegistrationSettings;
      confirmedCount: number;
    }
  | {
      ok: false;
      code: string;
      error: string;
    }
> {
  const { data, error } = await adminDb.rpc("admin_upsert_event_registration_settings", {
    p_actor_admin_id: actorAdminId,
    p_event_id: eventId,
    p_settings: rpcPayload,
  });

  if (error) {
    console.error("[admin_upsert_event_registration_settings] Erreur PostgREST :", error);
    return {
      ok: false,
      code: error.code || "RPC_ERROR",
      error: mapRegistrationSettingsRpcError(error.code, error.message),
    };
  }

  const rpcRes = data as AdminUpsertEventRegistrationSettingsRpcResponse | null;
  if (!rpcRes || !rpcRes.success || !rpcRes.data?.settings) {
    const code = rpcRes?.code || "SETTINGS_INVALID";
    return {
      ok: false,
      code,
      error: mapRegistrationSettingsRpcError(code, rpcRes?.message),
    };
  }

  return {
    ok: true,
    settings: mapDbRegistrationSettingsRow(rpcRes.data.settings),
    confirmedCount:
      typeof rpcRes.data.confirmed_count === "number" ? rpcRes.data.confirmed_count : 0,
  };
}

/**
 * Action Serveur : Créer un nouvel événement (et ses paramètres d'inscription si renseignés)
 */
export async function createEventServerAction(
  payload: EventMutationPayload
): Promise<ActionResult<EventMutationResultData>> {
  try {
    const auth = await verifyAdminAuth();
    if (!auth.authorized) {
      return { success: false, code: "UNAUTHORIZED_ADMIN", error: auth.error };
    }

    if (!payload.title || !payload.title.trim()) {
      return { success: false, error: "Le titre de l'événement est obligatoire." };
    }

    const dbStatus = normalizeDbStatus(payload.status);
    if (!dbStatus) {
      return {
        success: false,
        error: "Statut d'événement invalide (attendu : draft, published ou completed).",
      };
    }

    if (dbStatus === "cancelled") {
      return {
        success: false,
        error: "Impossible de créer un événement directement au statut annulé.",
      };
    }

    const scheduleCheck = validateEventScheduleDates(payload.startsAt, payload.endsAt);
    if (!scheduleCheck.ok) {
      return { success: false, error: scheduleCheck.error };
    }

    // Pré-vérification complète des paramètres d'inscription AVANT toute écriture en base
    const shouldUpsertSettings = Boolean(
      payload.registrationSettings &&
        !isDefaultUnconfiguredSettings(payload.registrationSettings)
    );

    let registrationAdminDb: SupabaseClient | null = null;
    let validatedSettingsRpcPayload: EventRegistrationSettingsRpcPayload | null = null;

    if (shouldUpsertSettings && payload.registrationSettings) {
      const adminClientCheck = requireRegistrationAdminClient();
      if (!adminClientCheck.ok) {
        return {
          success: false,
          code: adminClientCheck.code,
          error: adminClientCheck.error,
          operationReport: {
            eventSaved: false,
            registrationSettingsAttempted: false,
            registrationSettingsSaved: false,
            registrationSettingsErrorCode: adminClientCheck.code,
            registrationSettingsError: adminClientCheck.error,
          },
        };
      }
      registrationAdminDb = adminClientCheck.adminDb;

      const settingsValidation = validateEventRegistrationSettingsInput(
        payload.registrationSettings,
        {
          targetStatus: dbStatus,
          targetStartsAt: scheduleCheck.startsAt,
          confirmedCount: 0,
        }
      );

      if (!settingsValidation.ok) {
        return {
          success: false,
          code: settingsValidation.code,
          error: settingsValidation.error,
          operationReport: {
            eventSaved: false,
            registrationSettingsAttempted: false,
            registrationSettingsSaved: false,
            registrationSettingsErrorCode: settingsValidation.code,
            registrationSettingsError: settingsValidation.error,
          },
        };
      }

      validatedSettingsRpcPayload = settingsValidation.rpcPayload;
    }

    // Étape 1 : Insertion dans public.events
    const db = registrationAdminDb || getEventsDbClient(auth.sessionSupabase);
    const baseSlug = payload.slug?.trim() ? slugify(payload.slug) : slugify(payload.title);
    const slug = baseSlug || `event-${Date.now()}`;

    if (payload.isFeatured) {
      await db
        .from("events")
        .update({ is_featured: false })
        .neq("id", "00000000-0000-0000-0000-000000000000");
    }

    const resolvedDateDisplay =
      payload.dateDisplay.trim() ||
      formatEventParisDateDisplay(scheduleCheck.startsAt) ||
      "Date à venir";
    const resolvedTimeDisplay =
      payload.timeDisplay.trim() ||
      formatEventParisTimeDisplay(scheduleCheck.startsAt, scheduleCheck.endsAt) ||
      "Horaires à venir";

    const insertData = {
      title: payload.title.trim(),
      slug,
      category: payload.category || "stage",
      category_label: payload.categoryLabel?.trim() || "Stage Technique",
      status: dbStatus,
      is_featured: Boolean(payload.isFeatured),
      date_display: resolvedDateDisplay,
      time_display: resolvedTimeDisplay,
      starts_at: scheduleCheck.startsAt,
      ends_at: scheduleCheck.endsAt,
      location: payload.location.trim() || "Striking Camp Marseille",
      coach: payload.coach.trim() || "Mahfoud Mohamed",
      price: payload.price.trim() || "Sur réservation",
      spots: payload.spots?.trim() || null,
      description: payload.description.trim() || "",
      highlights: Array.isArray(payload.highlights)
        ? payload.highlights.filter((h) => h.trim())
        : [],
      registration_url: payload.registrationUrl?.trim() || "/connexion",
      image_url: payload.imageUrl?.trim() || null,
    };

    const { data, error } = await db
      .from("events")
      .insert(insertData)
      .select("id, slug, status, starts_at, ends_at")
      .single();

    if (error || !data) {
      console.error("[createEventServerAction] Erreur Supabase :", error);
      const errMsg = `Erreur base de données : ${error?.message || "création impossible"}`;
      return {
        success: false,
        error: errMsg,
        operationReport: {
          eventSaved: false,
          eventError: errMsg,
          registrationSettingsAttempted: false,
          registrationSettingsSaved: false,
        },
      };
    }

    const savedEventData: EventMutationResultData = {
      id: data.id,
      slug: data.slug,
      status: normalizeDbStatus(data.status) || dbStatus,
      startsAt: normalizeEventTimestamptz(data.starts_at),
      endsAt: normalizeEventTimestamptz(data.ends_at),
      registrationSettings: null,
      confirmedRegistrationsCount: 0,
    };

    // Étape 2 : Sauvegarde des paramètres d'inscription via RPC (uniquement si configurés)
    if (shouldUpsertSettings && registrationAdminDb && validatedSettingsRpcPayload) {
      const rpcRes = await executeUpsertRegistrationSettingsRpc(
        registrationAdminDb,
        auth.user.id,
        savedEventData.id,
        validatedSettingsRpcPayload
      );

      if (!rpcRes.ok) {
        invalidateEventsCaches();
        return {
          success: false,
          code: rpcRes.code,
          error: rpcRes.error,
          data: savedEventData,
          operationReport: {
            eventSaved: true,
            registrationSettingsAttempted: true,
            registrationSettingsSaved: false,
            registrationSettingsErrorCode: rpcRes.code,
            registrationSettingsError: rpcRes.error,
          },
        };
      }

      savedEventData.registrationSettings = rpcRes.settings;
      savedEventData.confirmedRegistrationsCount = rpcRes.confirmedCount;
    }

    invalidateEventsCaches();
    return {
      success: true,
      data: savedEventData,
      message: "Événement créé avec succès.",
      operationReport: {
        eventSaved: true,
        registrationSettingsAttempted: shouldUpsertSettings,
        registrationSettingsSaved: shouldUpsertSettings,
      },
    };
  } catch (err) {
    console.error("[createEventServerAction] Exception :", err);
    return {
      success: false,
      error: (err as Error)?.message || "Erreur interne du serveur.",
      operationReport: {
        eventSaved: false,
        eventError: (err as Error)?.message || "Erreur interne du serveur.",
        registrationSettingsAttempted: false,
        registrationSettingsSaved: false,
      },
    };
  }
}

/**
 * Action Serveur : Mettre à jour un événement existant (et ses paramètres d'inscription si modifiés)
 */
export async function updateEventServerAction(
  id: string,
  payload: EventMutationPayload
): Promise<ActionResult<EventMutationResultData>> {
  try {
    const auth = await verifyAdminAuth();
    if (!auth.authorized) {
      return { success: false, code: "UNAUTHORIZED_ADMIN", error: auth.error };
    }

    if (!id || typeof id !== "string") {
      return { success: false, error: "Identifiant d'événement manquant." };
    }

    if (!payload.title || !payload.title.trim()) {
      return { success: false, error: "Le titre de l'événement est obligatoire." };
    }

    const dbStatus = normalizeDbStatus(payload.status);
    if (!dbStatus) {
      return {
        success: false,
        error: "Statut d'événement invalide (attendu : draft, published, completed ou cancelled).",
      };
    }

    const db = getEventsDbClient(auth.sessionSupabase);
    const baseSlug = payload.slug?.trim() ? slugify(payload.slug) : slugify(payload.title);

    const resolved = await resolveRealEventId(db, id, baseSlug, payload.title);
    if (!resolved || !resolved.id) {
      return {
        success: false,
        code: "EVENT_NOT_FOUND",
        error:
          "Cet événement n'a pas été trouvé dans la base de données. Veuillez actualiser la page.",
      };
    }

    const realId = resolved.id;
    const currentDbStatus = normalizeDbStatus(resolved.status) || "draft";

    // Préserver starts_at et ends_at existants si non fournis ; sinon valider strictement
    const rawStartsAt =
      payload.startsAt !== undefined ? payload.startsAt : (resolved.starts_at ?? null);
    const rawEndsAt =
      payload.endsAt !== undefined ? payload.endsAt : (resolved.ends_at ?? null);

    const scheduleCheck = validateEventScheduleDates(rawStartsAt, rawEndsAt);
    if (!scheduleCheck.ok) {
      return { success: false, error: scheduleCheck.error };
    }

    // Immutabilité d'un événement déjà annulé (trigger sync_event_status_to_registration_settings)
    if (currentDbStatus === "cancelled" && dbStatus !== "cancelled") {
      return {
        success: false,
        code: "EVENT_CANCELLED_IMMUTABLE",
        error:
          "Cet événement est annulé et ne peut jamais être republié ou réactivé.",
      };
    }

    // Lecture préalable de l'état d'inscription (service_role strict) si la modale envoie des settings
    // ou si service_role est disponible pour vérifier les contraintes triggers avant écriture
    const hasSettingsPayload =
      payload.registrationSettings !== undefined && payload.registrationSettings !== null;

    let registrationAdminDb: SupabaseClient | null = null;
    let existingSettings: EventRegistrationSettings | null = null;
    let existingConfirmedCount = 0;
    let shouldUpsertSettings = false;
    let validatedSettingsRpcPayload: EventRegistrationSettingsRpcPayload | null = null;
    let runRpcBeforeEventUpdate = false;

    if (hasSettingsPayload && payload.registrationSettings) {
      const adminClientCheck = requireRegistrationAdminClient();
      if (!adminClientCheck.ok) {
        return {
          success: false,
          code: adminClientCheck.code,
          error: adminClientCheck.error,
          operationReport: {
            eventSaved: false,
            registrationSettingsAttempted: false,
            registrationSettingsSaved: false,
            registrationSettingsErrorCode: adminClientCheck.code,
            registrationSettingsError: adminClientCheck.error,
          },
        };
      }
      registrationAdminDb = adminClientCheck.adminDb;

      const currentRegState = await readEventRegistrationState(registrationAdminDb, realId);
      if (currentRegState.error) {
        return {
          success: false,
          error: `Impossible de lire la configuration d'inscription actuelle : ${currentRegState.error}`,
          operationReport: {
            eventSaved: false,
            registrationSettingsAttempted: false,
            registrationSettingsSaved: false,
            registrationSettingsError: currentRegState.error,
          },
        };
      }

      existingSettings = currentRegState.settings;
      existingConfirmedCount = currentRegState.confirmedCount;

      if (existingSettings?.cancelledAt && dbStatus !== "cancelled") {
        return {
          success: false,
          code: "EVENT_CANCELLED_IMMUTABLE",
          error:
            "Cet événement comporte une annulation enregistrée et ne peut pas changer de statut.",
        };
      }

      if (
        dbStatus === "cancelled" &&
        !existingSettings?.cancelledAt &&
        existingConfirmedCount > 0
      ) {
        return {
          success: false,
          code: "USE_ADMIN_CANCEL_EVENT",
          error:
            "Impossible de passer cet événement au statut annulé depuis ce formulaire tant que des inscriptions confirmées existent.",
        };
      }

      shouldUpsertSettings = !areRegistrationSettingsEqual(
        existingSettings,
        payload.registrationSettings
      );

      // Si l'événement est déjà annulé, ne jamais appeler la RPC (verrouillée côté BDD)
      if (currentDbStatus === "cancelled" || existingSettings?.cancelledAt) {
        if (shouldUpsertSettings) {
          const cancelledMsg = mapRegistrationSettingsRpcError("EVENT_CANCELLED_IMMUTABLE");
          return {
            success: false,
            code: "EVENT_CANCELLED_IMMUTABLE",
            error: cancelledMsg,
            operationReport: {
              eventSaved: false,
              registrationSettingsAttempted: false,
              registrationSettingsSaved: false,
              registrationSettingsErrorCode: "EVENT_CANCELLED_IMMUTABLE",
              registrationSettingsError: cancelledMsg,
            },
          };
        }
      }

      // Vérifier l'éventuel conflit T5 : nouvelle starts_at < ancienne registration_deadline en base
      const existingDeadlineMs = existingSettings?.registrationDeadline
        ? new Date(existingSettings.registrationDeadline).getTime()
        : null;
      const newStartsAtMs = scheduleCheck.startsAt
        ? new Date(scheduleCheck.startsAt).getTime()
        : null;
      const wouldViolateExistingDeadlineOnEventUpdate =
        existingDeadlineMs !== null &&
        newStartsAtMs !== null &&
        existingDeadlineMs > newStartsAtMs;

      if (shouldUpsertSettings) {
        const settingsValidation = validateEventRegistrationSettingsInput(
          payload.registrationSettings,
          {
            targetStatus: dbStatus,
            targetStartsAt: scheduleCheck.startsAt,
            confirmedCount: existingConfirmedCount,
            existingCancelledAt: existingSettings?.cancelledAt ?? null,
          }
        );

        if (!settingsValidation.ok) {
          return {
            success: false,
            code: settingsValidation.code,
            error: settingsValidation.error,
            operationReport: {
              eventSaved: false,
              registrationSettingsAttempted: false,
              registrationSettingsSaved: false,
              registrationSettingsErrorCode: settingsValidation.code,
              registrationSettingsError: settingsValidation.error,
            },
          };
        }

        validatedSettingsRpcPayload = settingsValidation.rpcPayload;

        if (wouldViolateExistingDeadlineOnEventUpdate) {
          // La nouvelle deadline est déjà vérifiée <= newStartsAt < existingDeadline <= oldStartsAt.
          // Un unique appel RPC avant UPDATE public.events ne peut réussir que si l'état ACTUEL de
          // public.events accepte déjà la valeur registration_enabled cible (sinon le trigger V2/V3
          // refuserait ou écraserait registration_enabled).
          const currentEventAcceptsTargetActivation =
            !settingsValidation.normalized.registrationEnabled ||
            (currentDbStatus === "published" && Boolean(resolved.starts_at));

          if (!currentEventAcceptsTargetActivation) {
            return {
              success: false,
              code: "DEADLINE_REQUIRES_TWO_STEP_SAVE",
              error:
                "Vous avancez la date de début avant l'ancienne date limite tout en publiant et ouvrant les inscriptions. Enregistrez d'abord la nouvelle date (sans ouvrir les inscriptions), puis activez l'ouverture.",
              operationReport: {
                eventSaved: false,
                registrationSettingsAttempted: false,
                registrationSettingsSaved: false,
                registrationSettingsErrorCode: "DEADLINE_REQUIRES_TWO_STEP_SAVE",
                registrationSettingsError:
                  "Ajustez d'abord la date de début et la date limite avant d'ouvrir les inscriptions.",
              },
            };
          }

          runRpcBeforeEventUpdate = true;
        }
      } else if (wouldViolateExistingDeadlineOnEventUpdate) {
        return {
          success: false,
          code: "INVALID_REGISTRATION_DEADLINE",
          error:
            "La nouvelle date de début réelle est antérieure à la date limite d'inscription configurée. Modifiez ou effacez d'abord la date limite d'inscription.",
          operationReport: {
            eventSaved: false,
            registrationSettingsAttempted: false,
            registrationSettingsSaved: false,
            registrationSettingsErrorCode: "INVALID_REGISTRATION_DEADLINE",
            registrationSettingsError:
              "La nouvelle date de début est antérieure à la date limite d'inscription configurée.",
          },
        };
      }
    }

    const writeDb = registrationAdminDb || db;

    const resolvedDateDisplay =
      payload.dateDisplay.trim() ||
      formatEventParisDateDisplay(scheduleCheck.startsAt) ||
      "Date à venir";
    const resolvedTimeDisplay =
      payload.timeDisplay.trim() ||
      formatEventParisTimeDisplay(scheduleCheck.startsAt, scheduleCheck.endsAt) ||
      "Horaires à venir";

    const effectiveIsFeatured =
      currentDbStatus === "cancelled" || dbStatus === "cancelled"
        ? false
        : Boolean(payload.isFeatured);

    const updateData = {
      title: payload.title.trim(),
      slug: baseSlug,
      category: payload.category || "stage",
      category_label: payload.categoryLabel?.trim() || "Stage Technique",
      status: dbStatus,
      is_featured: effectiveIsFeatured,
      date_display: resolvedDateDisplay,
      time_display: resolvedTimeDisplay,
      starts_at: scheduleCheck.startsAt,
      ends_at: scheduleCheck.endsAt,
      location: payload.location.trim() || "Striking Camp Marseille",
      coach: payload.coach.trim() || "Mahfoud Mohamed",
      price: payload.price.trim() || "Sur réservation",
      spots: payload.spots?.trim() || null,
      description: payload.description.trim() || "",
      highlights: Array.isArray(payload.highlights)
        ? payload.highlights.filter((h) => h.trim())
        : [],
      registration_url: payload.registrationUrl?.trim() || "/connexion",
      image_url: payload.imageUrl?.trim() || null,
      updated_at: new Date().toISOString(),
    };

    // ─── BRANCHE B : Avance conjointe (1 appel RPC d'abord, puis UPDATE public.events) ───
    if (
      runRpcBeforeEventUpdate &&
      shouldUpsertSettings &&
      registrationAdminDb &&
      validatedSettingsRpcPayload
    ) {
      const rpcRes = await executeUpsertRegistrationSettingsRpc(
        registrationAdminDb,
        auth.user.id,
        realId,
        validatedSettingsRpcPayload
      );

      if (!rpcRes.ok) {
        return {
          success: false,
          code: rpcRes.code,
          error: rpcRes.error,
          operationReport: {
            eventSaved: false,
            registrationSettingsAttempted: true,
            registrationSettingsSaved: false,
            registrationSettingsErrorCode: rpcRes.code,
            registrationSettingsError: rpcRes.error,
          },
        };
      }

      if (effectiveIsFeatured) {
        await writeDb.from("events").update({ is_featured: false }).neq("id", realId);
      }

      const { data, error } = await writeDb
        .from("events")
        .update(updateData)
        .eq("id", realId)
        .select("id, slug, status, starts_at, ends_at")
        .single();

      if (error) {
        console.error("[updateEventServerAction] Erreur Supabase (après RPC) :", error);
        invalidateEventsCaches();
        const eventErrMsg = `Erreur mise à jour de l'événement : ${error.message}`;
        return {
          success: false,
          error: eventErrMsg,
          data: {
            id: realId,
            slug: baseSlug,
            status: currentDbStatus,
            startsAt: normalizeEventTimestamptz(resolved.starts_at),
            endsAt: normalizeEventTimestamptz(resolved.ends_at),
            registrationSettings: rpcRes.settings,
            confirmedRegistrationsCount: rpcRes.confirmedCount,
          },
          operationReport: {
            eventSaved: false,
            eventError: eventErrMsg,
            registrationSettingsAttempted: true,
            registrationSettingsSaved: true,
          },
        };
      }

      invalidateEventsCaches();
      return {
        success: true,
        data: {
          id: data?.id || realId,
          slug: data?.slug || baseSlug,
          status: normalizeDbStatus(data?.status) || dbStatus,
          startsAt: normalizeEventTimestamptz(data?.starts_at ?? scheduleCheck.startsAt),
          endsAt: normalizeEventTimestamptz(data?.ends_at ?? scheduleCheck.endsAt),
          registrationSettings: rpcRes.settings,
          confirmedRegistrationsCount: rpcRes.confirmedCount,
        },
        message: "Événement et paramètres d'inscription mis à jour avec succès.",
        operationReport: {
          eventSaved: true,
          registrationSettingsAttempted: true,
          registrationSettingsSaved: true,
        },
      };
    }

    // ─── BRANCHE A (standard) : UPDATE public.events d'abord, puis RPC si modifiés ───
    if (effectiveIsFeatured) {
      await writeDb.from("events").update({ is_featured: false }).neq("id", realId);
    }

    const { data, error } = await writeDb
      .from("events")
      .update(updateData)
      .eq("id", realId)
      .select("id, slug, status, starts_at, ends_at")
      .single();

    if (error) {
      console.error("[updateEventServerAction] Erreur Supabase :", error);
      const eventErrMsg = `Erreur mise à jour : ${error.message}`;
      return {
        success: false,
        error: eventErrMsg,
        operationReport: {
          eventSaved: false,
          eventError: eventErrMsg,
          registrationSettingsAttempted: false,
          registrationSettingsSaved: false,
        },
      };
    }

    const savedEventData: EventMutationResultData = {
      id: data?.id || realId,
      slug: data?.slug || baseSlug,
      status: normalizeDbStatus(data?.status) || dbStatus,
      startsAt: normalizeEventTimestamptz(data?.starts_at ?? scheduleCheck.startsAt),
      endsAt: normalizeEventTimestamptz(data?.ends_at ?? scheduleCheck.endsAt),
      registrationSettings: existingSettings,
      confirmedRegistrationsCount: existingConfirmedCount,
    };

    if (shouldUpsertSettings && registrationAdminDb && validatedSettingsRpcPayload) {
      const rpcRes = await executeUpsertRegistrationSettingsRpc(
        registrationAdminDb,
        auth.user.id,
        realId,
        validatedSettingsRpcPayload
      );

      if (!rpcRes.ok) {
        // Relire l'état réel de event_registration_settings (au cas où un trigger sur public.events
        // aurait fermé registration_enabled lors d'une dépublication)
        const refreshed = await readEventRegistrationState(registrationAdminDb, realId);
        if (!refreshed.error) {
          savedEventData.registrationSettings = refreshed.settings;
          savedEventData.confirmedRegistrationsCount = refreshed.confirmedCount;
        }
        invalidateEventsCaches();
        return {
          success: false,
          code: rpcRes.code,
          error: rpcRes.error,
          data: savedEventData,
          operationReport: {
            eventSaved: true,
            registrationSettingsAttempted: true,
            registrationSettingsSaved: false,
            registrationSettingsErrorCode: rpcRes.code,
            registrationSettingsError: rpcRes.error,
          },
        };
      }

      savedEventData.registrationSettings = rpcRes.settings;
      savedEventData.confirmedRegistrationsCount = rpcRes.confirmedCount;
    } else if (registrationAdminDb && existingSettings) {
      // Aucun appel RPC nécessaire, mais on relit la ligne si le trigger SQL a fermé registration_enabled
      const refreshed = await readEventRegistrationState(registrationAdminDb, realId);
      if (!refreshed.error) {
        savedEventData.registrationSettings = refreshed.settings;
        savedEventData.confirmedRegistrationsCount = refreshed.confirmedCount;
      }
    }

    invalidateEventsCaches();
    return {
      success: true,
      data: savedEventData,
      message: shouldUpsertSettings
        ? "Événement et paramètres d'inscription mis à jour avec succès."
        : "Événement mis à jour avec succès.",
      operationReport: {
        eventSaved: true,
        registrationSettingsAttempted: shouldUpsertSettings,
        registrationSettingsSaved: shouldUpsertSettings,
      },
    };
  } catch (err) {
    console.error("[updateEventServerAction] Exception :", err);
    return {
      success: false,
      error: (err as Error)?.message || "Erreur interne du serveur.",
      operationReport: {
        eventSaved: false,
        eventError: (err as Error)?.message || "Erreur interne du serveur.",
        registrationSettingsAttempted: false,
        registrationSettingsSaved: false,
      },
    };
  }
}

/**
 * Action Serveur : Basculer le statut de publication (publié <-> brouillon / terminé)
 */
export async function togglePublishEventServerAction(
  id: string,
  newStatus: "published" | "draft" | "completed"
): Promise<
  ActionResult<{
    id: string;
    status: EventStatus;
    registrationSettings?: EventRegistrationSettings | null;
    confirmedRegistrationsCount?: number;
  }>
> {
  try {
    const auth = await verifyAdminAuth();
    if (!auth.authorized) {
      return { success: false, error: auth.error };
    }

    const db = getEventsDbClient(auth.sessionSupabase);
    const resolved = await resolveRealEventId(db, id);
    const realId = resolved?.id || id;

    if (!isUuid(realId)) {
      return {
        success: false,
        error:
          "Impossible d'identifier l'événement dans la base. Veuillez actualiser la page.",
      };
    }

    if (normalizeDbStatus(resolved?.status) === "cancelled") {
      return {
        success: false,
        code: "EVENT_CANCELLED_IMMUTABLE",
        error: "Un événement annulé ne peut jamais être republié ou réactivé.",
      };
    }

    const dbStatus = normalizeDbStatus(newStatus);
    if (!dbStatus || dbStatus === "cancelled") {
      return { success: false, error: "Statut cible invalide." };
    }

    const { error } = await db
      .from("events")
      .update({ status: dbStatus, updated_at: new Date().toISOString() })
      .eq("id", realId);

    if (error) {
      return { success: false, error: error.message };
    }

    let refreshedSettings: EventRegistrationSettings | null | undefined;
    let refreshedConfirmedCount: number | undefined;
    const adminCheck = requireRegistrationAdminClient();
    if (adminCheck.ok) {
      const state = await readEventRegistrationState(adminCheck.adminDb, realId);
      if (!state.error) {
        refreshedSettings = state.settings;
        refreshedConfirmedCount = state.confirmedCount;
      }
    }

    invalidateEventsCaches();
    return {
      success: true,
      data: {
        id: realId,
        status: dbStatus,
        ...(refreshedSettings !== undefined ? { registrationSettings: refreshedSettings } : {}),
        ...(refreshedConfirmedCount !== undefined
          ? { confirmedRegistrationsCount: refreshedConfirmedCount }
          : {}),
      },
      message:
        dbStatus === "published"
          ? "Événement publié en ligne."
          : dbStatus === "completed"
            ? "Événement marqué comme terminé."
            : "Événement mis en brouillon.",
    };
  } catch (err) {
    return { success: false, error: (err as Error)?.message || "Erreur interne." };
  }
}

/**
 * Action Serveur : Basculer le statut "Mis en avant"
 */
export async function toggleFeaturedEventServerAction(
  id: string,
  makeFeatured: boolean
): Promise<ActionResult<{ id: string }>> {
  try {
    const auth = await verifyAdminAuth();
    if (!auth.authorized) {
      return { success: false, error: auth.error };
    }

    const db = getEventsDbClient(auth.sessionSupabase);
    const resolved = await resolveRealEventId(db, id);
    const realId = resolved?.id || id;

    if (!isUuid(realId)) {
      return {
        success: false,
        error:
          "Impossible d'identifier l'événement dans la base. Veuillez actualiser la page.",
      };
    }

    if (makeFeatured && normalizeDbStatus(resolved?.status) === "cancelled") {
      return {
        success: false,
        code: "EVENT_CANCELLED_IMMUTABLE",
        error: "Un événement annulé ne peut pas être mis en vedette.",
      };
    }

    if (makeFeatured) {
      await db.from("events").update({ is_featured: false }).neq("id", realId);
    }

    const { error } = await db
      .from("events")
      .update({ is_featured: makeFeatured, updated_at: new Date().toISOString() })
      .eq("id", realId);

    if (error) {
      return { success: false, error: error.message };
    }

    invalidateEventsCaches();
    return {
      success: true,
      data: { id: realId },
      message: makeFeatured
        ? "Événement défini comme mis en avant."
        : "Mise en avant retirée.",
    };
  } catch (err) {
    return { success: false, error: (err as Error)?.message || "Erreur interne." };
  }
}

/**
 * Action Serveur : Supprimer un événement
 */
export async function deleteEventServerAction(id: string): Promise<ActionResult> {
  try {
    const auth = await verifyAdminAuth();
    if (!auth.authorized) {
      return { success: false, error: auth.error };
    }

    const db = getEventsDbClient(auth.sessionSupabase);
    const resolved = await resolveRealEventId(db, id);
    const realId = resolved?.id || id;

    if (!isUuid(realId)) {
      return {
        success: false,
        error:
          "Impossible d'identifier l'événement dans la base. Veuillez actualiser la page.",
      };
    }

    if (normalizeDbStatus(resolved?.status) === "cancelled") {
      return {
        success: false,
        code: "EVENT_CANCELLED_IMMUTABLE",
        error: "Un événement annulé ne peut pas être supprimé définitivement.",
      };
    }

    // Protection serveur stricte : interdire la suppression si annulé ou s'il existe
    // au moins 1 inscription (confirmée OU annulée) ou 1 dossier.
    const adminCheck = requireRegistrationAdminClient();
    if (!adminCheck.ok) {
      return {
        success: false,
        code: adminCheck.code,
        error:
          "Suppression temporairement bloquée : impossible de vérifier l'absence d'inscriptions côté serveur.",
      };
    }

    const adminDb = adminCheck.adminDb;
    const [settingsCheck, regsCheck, groupsCheck] = await Promise.all([
      adminDb
        .from("event_registration_settings")
        .select("event_id, cancelled_at")
        .eq("event_id", realId)
        .maybeSingle(),
      adminDb
        .from("event_registrations")
        .select("id", { count: "exact", head: true })
        .eq("event_id", realId),
      adminDb
        .from("event_registration_groups")
        .select("id", { count: "exact", head: true })
        .eq("event_id", realId),
    ]);

    if (settingsCheck.error || regsCheck.error || groupsCheck.error) {
      return {
        success: false,
        code: "DELETE_GUARD_FAILED",
        error:
          "Suppression bloquée : impossible de vérifier l'historique d'inscriptions de cet événement.",
      };
    }

    if (settingsCheck.data?.cancelled_at) {
      return {
        success: false,
        code: "EVENT_CANCELLED_IMMUTABLE",
        error: "Un événement annulé ne peut pas être supprimé définitivement.",
      };
    }

    if ((regsCheck.count ?? 0) > 0 || (groupsCheck.count ?? 0) > 0) {
      return {
        success: false,
        code: "EVENT_HAS_REGISTRATIONS",
        error:
          "Suppression définitive bloquée : cet événement possède déjà des inscriptions (confirmées ou annulées). Conservez son historique.",
      };
    }

    // Si une configuration d'inscription vierge (0 inscription, non annulée) existe,
    // la retirer avant de supprimer l'événement (FK ON DELETE RESTRICT).
    if (settingsCheck.data?.event_id) {
      const { error: delSettingsError } = await adminDb
        .from("event_registration_settings")
        .delete()
        .eq("event_id", realId);

      if (delSettingsError) {
        return {
          success: false,
          code: delSettingsError.code || "DELETE_SETTINGS_FAILED",
          error:
            "Impossible de retirer les paramètres d'inscription avant suppression de l'événement.",
        };
      }
    }

    const { error } = await adminDb.from("events").delete().eq("id", realId);

    if (error) {
      if (error.code === "23503") {
        return {
          success: false,
          code: "EVENT_HAS_REGISTRATIONS",
          error:
            "Suppression définitive bloquée : cet événement est référencé par des inscriptions existantes.",
        };
      }
      return { success: false, error: error.message };
    }

    invalidateEventsCaches();
    return { success: true, message: "Événement supprimé avec succès." };
  } catch (err) {
    return { success: false, error: (err as Error)?.message || "Erreur interne." };
  }
}
