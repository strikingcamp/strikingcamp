"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import {
  isValidUuid,
  mapAdminEventRegistrationRpcError,
  mapRawAdminOverview,
  validateAdminCreateRegistrationsInput,
  validateAdminReason,
  validateAdminUpdateRegistrationInput,
  type AdminCancelEventResultData,
  type AdminCancelGroupResultData,
  type AdminCancelRegistrationResultData,
  type AdminCashPaymentTargetStatus,
  type AdminCreateEventRegistrationsInput,
  type AdminCreateEventRegistrationsResultData,
  type AdminEventRegistrationCounts,
  type AdminEventRegistrationsOverview,
  type AdminLinkMemberResultData,
  type AdminMemberLookupOption,
  type AdminRecordCashPaymentResultData,
  type AdminRecordCashRefundResultData,
  type AdminUpdateEventRegistrationInput,
  type AdminUpdateEventRegistrationResultData,
  type RawAdminOverviewRpcData,
  type RawAdminRpcResponse,
} from "@/lib/supabase/event-registrations-admin";

export interface AdminRegistrationActionResult<T = unknown> {
  success: boolean;
  code: string;
  message?: string;
  error?: string;
  data?: T;
  alreadyPaid?: boolean;
  alreadyCancelled?: boolean;
}

/**
 * Contrôle strict de session administrateur + obtention exclusive de `createAdminClient()`
 * (service_role). Aucun fallback sur le client de session n'est autorisé pour les RPC Phase 2.
 */
async function requireVerifiedAdminServiceClient(): Promise<
  | { ok: true; adminUserId: string; adminDb: SupabaseClient }
  | { ok: false; code: string; error: string }
> {
  const sessionSupabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await sessionSupabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      code: "UNAUTHORIZED_ADMIN",
      error: mapAdminEventRegistrationRpcError("UNAUTHORIZED_ADMIN"),
    };
  }

  const role = (user.app_metadata?.role || "").toUpperCase();
  if (role !== "ADMIN") {
    return {
      ok: false,
      code: "UNAUTHORIZED_ADMIN",
      error: "Accès refusé. Privilèges administrateur requis.",
    };
  }

  try {
    const adminDb = createAdminClient();
    return { ok: true, adminUserId: user.id, adminDb };
  } catch (err) {
    console.error("[registrations-actions] createAdminClient indisponible :", err);
    return {
      ok: false,
      code: "SERVICE_ROLE_MISSING",
      error: mapAdminEventRegistrationRpcError("SERVICE_ROLE_MISSING"),
    };
  }
}

function invalidateEventRegistrationCaches() {
  revalidatePath("/admin/evenements");
  revalidatePath("/evenements");
  revalidatePath("/admin");
}

function normalizeRpcFailure<T>(
  rpcName: string,
  code?: string | null,
  message?: string | null
): AdminRegistrationActionResult<T> {
  const resolvedCode = (code || "RPC_ERROR").trim().toUpperCase();
  const translated = mapAdminEventRegistrationRpcError(resolvedCode, message);
  console.warn(`[${rpcName}] Échec métier (${resolvedCode}) :`, message);
  return {
    success: false,
    code: resolvedCode,
    error: translated,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. CONSULTATION COMPLÈTE D'UN ÉVÉNEMENT (admin_get_event_registrations_overview)
// ─────────────────────────────────────────────────────────────────────────────

export async function getEventRegistrationsOverviewServerAction(
  eventId: string
): Promise<AdminRegistrationActionResult<AdminEventRegistrationsOverview>> {
  try {
    const auth = await requireVerifiedAdminServiceClient();
    if (!auth.ok) {
      return { success: false, code: auth.code, error: auth.error };
    }

    if (!isValidUuid(eventId)) {
      return {
        success: false,
        code: "INVALID_PAYLOAD",
        error: "Identifiant d'événement invalide.",
      };
    }

    const { data, error } = await auth.adminDb.rpc("admin_get_event_registrations_overview", {
      p_actor_admin_id: auth.adminUserId,
      p_event_id: eventId.trim(),
    });

    if (error) {
      console.error("[admin_get_event_registrations_overview] Erreur PostgREST :", error);
      return normalizeRpcFailure("admin_get_event_registrations_overview", error.code, error.message);
    }

    const rpcRes = data as RawAdminRpcResponse<RawAdminOverviewRpcData> | null;
    if (!rpcRes || !rpcRes.success || !rpcRes.data) {
      return normalizeRpcFailure(
        "admin_get_event_registrations_overview",
        rpcRes?.code,
        rpcRes?.message
      );
    }

    return {
      success: true,
      code: rpcRes.code || "OK",
      data: mapRawAdminOverview(rpcRes.data),
    };
  } catch (err) {
    console.error("[getEventRegistrationsOverviewServerAction] Exception :", err);
    return {
      success: false,
      code: "INTERNAL_ERROR",
      error: (err as Error)?.message || "Erreur interne lors du chargement des inscriptions.",
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. AJOUT MANUEL DE 1 À 20 PARTICIPANTS (admin_create_event_registrations)
// ─────────────────────────────────────────────────────────────────────────────

export async function adminCreateEventRegistrationsServerAction(
  input: AdminCreateEventRegistrationsInput
): Promise<AdminRegistrationActionResult<AdminCreateEventRegistrationsResultData>> {
  try {
    const auth = await requireVerifiedAdminServiceClient();
    if (!auth.ok) {
      return { success: false, code: auth.code, error: auth.error };
    }

    const validation = validateAdminCreateRegistrationsInput(input);
    if (!validation.ok) {
      return {
        success: false,
        code: validation.code,
        error: validation.error,
      };
    }

    const { data, error } = await auth.adminDb.rpc("admin_create_event_registrations", {
      p_actor_admin_id: auth.adminUserId,
      p_event_id: validation.rpcArgs.p_event_id,
      p_booker: validation.rpcArgs.p_booker,
      p_participants: validation.rpcArgs.p_participants,
      p_mark_paid_immediately: validation.rpcArgs.p_mark_paid_immediately,
      p_payment_reason: validation.rpcArgs.p_payment_reason,
    });

    if (error) {
      console.error("[admin_create_event_registrations] Erreur PostgREST :", error);
      return normalizeRpcFailure("admin_create_event_registrations", error.code, error.message);
    }

    const rpcRes = data as RawAdminRpcResponse<AdminCreateEventRegistrationsResultData> | null;
    if (!rpcRes || !rpcRes.success || !rpcRes.data) {
      return normalizeRpcFailure(
        "admin_create_event_registrations",
        rpcRes?.code,
        rpcRes?.message
      );
    }

    invalidateEventRegistrationCaches();
    return {
      success: true,
      code: rpcRes.code || "CREATED",
      message: rpcRes.message,
      data: rpcRes.data,
    };
  } catch (err) {
    console.error("[adminCreateEventRegistrationsServerAction] Exception :", err);
    return {
      success: false,
      code: "INTERNAL_ERROR",
      error: (err as Error)?.message || "Erreur interne lors de l'ajout manuel.",
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. MODIFICATION OPÉRATIONNELLE AUTORISÉE (admin_update_event_registration)
// ─────────────────────────────────────────────────────────────────────────────

export async function updateEventRegistrationServerAction(
  registrationId: string,
  updates: AdminUpdateEventRegistrationInput
): Promise<AdminRegistrationActionResult<AdminUpdateEventRegistrationResultData>> {
  try {
    const auth = await requireVerifiedAdminServiceClient();
    if (!auth.ok) {
      return { success: false, code: auth.code, error: auth.error };
    }

    if (!isValidUuid(registrationId)) {
      return {
        success: false,
        code: "INVALID_PAYLOAD",
        error: "Identifiant d'inscription invalide.",
      };
    }

    const validation = validateAdminUpdateRegistrationInput(updates);
    if (!validation.ok) {
      return {
        success: false,
        code: validation.code,
        error: validation.error,
      };
    }

    const { data, error } = await auth.adminDb.rpc("admin_update_event_registration", {
      p_actor_admin_id: auth.adminUserId,
      p_registration_id: registrationId.trim(),
      p_updates: validation.rpcUpdates,
    });

    if (error) {
      console.error("[admin_update_event_registration] Erreur PostgREST :", error);
      return normalizeRpcFailure("admin_update_event_registration", error.code, error.message);
    }

    const rpcRes = data as RawAdminRpcResponse<AdminUpdateEventRegistrationResultData> | null;
    if (!rpcRes || !rpcRes.success || !rpcRes.data) {
      return normalizeRpcFailure(
        "admin_update_event_registration",
        rpcRes?.code,
        rpcRes?.message
      );
    }

    invalidateEventRegistrationCaches();
    return {
      success: true,
      code: rpcRes.code || "UPDATED",
      message: rpcRes.message,
      data: rpcRes.data,
    };
  } catch (err) {
    console.error("[updateEventRegistrationServerAction] Exception :", err);
    return {
      success: false,
      code: "INTERNAL_ERROR",
      error: (err as Error)?.message || "Erreur interne lors de la mise à jour.",
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. RATTACHEMENT À UN COMPTE MEMBRE (admin_link_event_registration_member)
// ─────────────────────────────────────────────────────────────────────────────

export async function linkEventRegistrationMemberServerAction(
  registrationId: string,
  participantUserId: string
): Promise<AdminRegistrationActionResult<AdminLinkMemberResultData>> {
  try {
    const auth = await requireVerifiedAdminServiceClient();
    if (!auth.ok) {
      return { success: false, code: auth.code, error: auth.error };
    }

    if (!isValidUuid(registrationId) || !isValidUuid(participantUserId)) {
      return {
        success: false,
        code: "INVALID_PAYLOAD",
        error: "Identifiant d'inscription et compte membre valides requis.",
      };
    }

    const { data, error } = await auth.adminDb.rpc("admin_link_event_registration_member", {
      p_actor_admin_id: auth.adminUserId,
      p_registration_id: registrationId.trim(),
      p_participant_user_id: participantUserId.trim(),
    });

    if (error) {
      console.error("[admin_link_event_registration_member] Erreur PostgREST :", error);
      return normalizeRpcFailure(
        "admin_link_event_registration_member",
        error.code,
        error.message
      );
    }

    const rpcRes = data as RawAdminRpcResponse<AdminLinkMemberResultData> | null;
    if (!rpcRes || !rpcRes.success || !rpcRes.data) {
      return normalizeRpcFailure(
        "admin_link_event_registration_member",
        rpcRes?.code,
        rpcRes?.message
      );
    }

    invalidateEventRegistrationCaches();
    return {
      success: true,
      code: rpcRes.code || "MEMBER_LINKED",
      message: rpcRes.message,
      data: rpcRes.data,
    };
  } catch (err) {
    console.error("[linkEventRegistrationMemberServerAction] Exception :", err);
    return {
      success: false,
      code: "INTERNAL_ERROR",
      error: (err as Error)?.message || "Erreur interne lors du rattachement membre.",
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. PAIEMENT ESPÈCES / CORRECTION (admin_record_event_cash_payment)
// ─────────────────────────────────────────────────────────────────────────────

export async function recordEventCashPaymentServerAction(
  registrationId: string,
  targetStatus: AdminCashPaymentTargetStatus,
  reason: string
): Promise<AdminRegistrationActionResult<AdminRecordCashPaymentResultData>> {
  try {
    const auth = await requireVerifiedAdminServiceClient();
    if (!auth.ok) {
      return { success: false, code: auth.code, error: auth.error };
    }

    if (!isValidUuid(registrationId)) {
      return {
        success: false,
        code: "INVALID_PAYLOAD",
        error: "Identifiant d'inscription invalide.",
      };
    }

    if (targetStatus !== "paid" && targetStatus !== "pending") {
      return {
        success: false,
        code: "INVALID_PAYLOAD",
        error: "Statut de paiement cible invalide (attendu : paid ou pending).",
      };
    }

    const reasonCheck = validateAdminReason(reason, "Le motif financier");
    if (!reasonCheck.ok) {
      return {
        success: false,
        code: reasonCheck.code,
        error: reasonCheck.error,
      };
    }

    const { data, error } = await auth.adminDb.rpc("admin_record_event_cash_payment", {
      p_actor_admin_id: auth.adminUserId,
      p_registration_id: registrationId.trim(),
      p_target_status: targetStatus,
      p_reason: reasonCheck.reason,
    });

    if (error) {
      console.error("[admin_record_event_cash_payment] Erreur PostgREST :", error);
      return normalizeRpcFailure("admin_record_event_cash_payment", error.code, error.message);
    }

    const rpcRes = data as RawAdminRpcResponse<AdminRecordCashPaymentResultData> | null;
    if (!rpcRes || !rpcRes.success) {
      return normalizeRpcFailure(
        "admin_record_event_cash_payment",
        rpcRes?.code,
        rpcRes?.message
      );
    }

    invalidateEventRegistrationCaches();
    return {
      success: true,
      code: rpcRes.code || "PAYMENT_RECORDED",
      message: rpcRes.message,
      alreadyPaid: Boolean(rpcRes.already_paid),
      data: rpcRes.data,
    };
  } catch (err) {
    console.error("[recordEventCashPaymentServerAction] Exception :", err);
    return {
      success: false,
      code: "INTERNAL_ERROR",
      error: (err as Error)?.message || "Erreur interne lors de l'enregistrement du paiement.",
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. REMBOURSEMENT ESPÈCES INTÉGRAL V1 (admin_record_event_cash_refund)
//    Aucun montant transmis côté client : le montant est imposé côté PostgreSQL.
// ─────────────────────────────────────────────────────────────────────────────

export async function recordEventCashRefundServerAction(
  registrationId: string,
  reason: string
): Promise<AdminRegistrationActionResult<AdminRecordCashRefundResultData>> {
  try {
    const auth = await requireVerifiedAdminServiceClient();
    if (!auth.ok) {
      return { success: false, code: auth.code, error: auth.error };
    }

    if (!isValidUuid(registrationId)) {
      return {
        success: false,
        code: "INVALID_PAYLOAD",
        error: "Identifiant d'inscription invalide.",
      };
    }

    const reasonCheck = validateAdminReason(reason, "Le motif de remboursement");
    if (!reasonCheck.ok) {
      return {
        success: false,
        code: reasonCheck.code,
        error: reasonCheck.error,
      };
    }

    const { data, error } = await auth.adminDb.rpc("admin_record_event_cash_refund", {
      p_actor_admin_id: auth.adminUserId,
      p_registration_id: registrationId.trim(),
      p_reason: reasonCheck.reason,
    });

    if (error) {
      console.error("[admin_record_event_cash_refund] Erreur PostgREST :", error);
      return normalizeRpcFailure("admin_record_event_cash_refund", error.code, error.message);
    }

    const rpcRes = data as RawAdminRpcResponse<AdminRecordCashRefundResultData> | null;
    if (!rpcRes || !rpcRes.success || !rpcRes.data) {
      return normalizeRpcFailure(
        "admin_record_event_cash_refund",
        rpcRes?.code,
        rpcRes?.message
      );
    }

    invalidateEventRegistrationCaches();
    return {
      success: true,
      code: rpcRes.code || "REFUND_RECORDED",
      message: rpcRes.message,
      data: rpcRes.data,
    };
  } catch (err) {
    console.error("[recordEventCashRefundServerAction] Exception :", err);
    return {
      success: false,
      code: "INTERNAL_ERROR",
      error: (err as Error)?.message || "Erreur interne lors du remboursement.",
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. ANNULATION INDIVIDUELLE ADMIN (admin_cancel_event_registration)
// ─────────────────────────────────────────────────────────────────────────────

export async function cancelEventRegistrationServerAction(
  registrationId: string,
  reason: string
): Promise<AdminRegistrationActionResult<AdminCancelRegistrationResultData>> {
  try {
    const auth = await requireVerifiedAdminServiceClient();
    if (!auth.ok) {
      return { success: false, code: auth.code, error: auth.error };
    }

    if (!isValidUuid(registrationId)) {
      return {
        success: false,
        code: "INVALID_PAYLOAD",
        error: "Identifiant d'inscription invalide.",
      };
    }

    const reasonCheck = validateAdminReason(reason, "Le motif d'annulation");
    if (!reasonCheck.ok) {
      return {
        success: false,
        code: reasonCheck.code,
        error: reasonCheck.error,
      };
    }

    const { data, error } = await auth.adminDb.rpc("admin_cancel_event_registration", {
      p_actor_admin_id: auth.adminUserId,
      p_registration_id: registrationId.trim(),
      p_reason: reasonCheck.reason,
    });

    if (error) {
      console.error("[admin_cancel_event_registration] Erreur PostgREST :", error);
      return normalizeRpcFailure("admin_cancel_event_registration", error.code, error.message);
    }

    const rpcRes = data as RawAdminRpcResponse<AdminCancelRegistrationResultData> | null;
    if (!rpcRes || !rpcRes.success || !rpcRes.data) {
      return normalizeRpcFailure(
        "admin_cancel_event_registration",
        rpcRes?.code,
        rpcRes?.message
      );
    }

    invalidateEventRegistrationCaches();
    return {
      success: true,
      code: rpcRes.code || "CANCELLED",
      message: rpcRes.message,
      alreadyCancelled: Boolean(rpcRes.already_cancelled),
      data: rpcRes.data,
    };
  } catch (err) {
    console.error("[cancelEventRegistrationServerAction] Exception :", err);
    return {
      success: false,
      code: "INTERNAL_ERROR",
      error: (err as Error)?.message || "Erreur interne lors de l'annulation.",
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 8. ANNULATION DE GROUPE ADMIN (admin_cancel_event_registration_group)
// ─────────────────────────────────────────────────────────────────────────────

export async function cancelEventRegistrationGroupServerAction(
  registrationGroupId: string,
  reason: string
): Promise<AdminRegistrationActionResult<AdminCancelGroupResultData>> {
  try {
    const auth = await requireVerifiedAdminServiceClient();
    if (!auth.ok) {
      return { success: false, code: auth.code, error: auth.error };
    }

    if (!isValidUuid(registrationGroupId)) {
      return {
        success: false,
        code: "INVALID_PAYLOAD",
        error: "Identifiant de dossier invalide.",
      };
    }

    const reasonCheck = validateAdminReason(reason, "Le motif d'annulation du dossier");
    if (!reasonCheck.ok) {
      return {
        success: false,
        code: reasonCheck.code,
        error: reasonCheck.error,
      };
    }

    const { data, error } = await auth.adminDb.rpc("admin_cancel_event_registration_group", {
      p_actor_admin_id: auth.adminUserId,
      p_registration_group_id: registrationGroupId.trim(),
      p_reason: reasonCheck.reason,
    });

    if (error) {
      console.error("[admin_cancel_event_registration_group] Erreur PostgREST :", error);
      return normalizeRpcFailure(
        "admin_cancel_event_registration_group",
        error.code,
        error.message
      );
    }

    const rpcRes = data as RawAdminRpcResponse<AdminCancelGroupResultData> | null;
    if (!rpcRes || !rpcRes.success || !rpcRes.data) {
      return normalizeRpcFailure(
        "admin_cancel_event_registration_group",
        rpcRes?.code,
        rpcRes?.message
      );
    }

    invalidateEventRegistrationCaches();
    return {
      success: true,
      code: rpcRes.code || "GROUP_CANCELLED",
      message: rpcRes.message,
      data: rpcRes.data,
    };
  } catch (err) {
    console.error("[cancelEventRegistrationGroupServerAction] Exception :", err);
    return {
      success: false,
      code: "INTERNAL_ERROR",
      error: (err as Error)?.message || "Erreur interne lors de l'annulation du dossier.",
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 9. ANNULATION GLOBALE IRRÉVERSIBLE D'UN ÉVÉNEMENT (admin_cancel_event)
// ─────────────────────────────────────────────────────────────────────────────

export async function cancelEventServerAction(
  eventId: string,
  reason: string
): Promise<AdminRegistrationActionResult<AdminCancelEventResultData>> {
  try {
    const auth = await requireVerifiedAdminServiceClient();
    if (!auth.ok) {
      return { success: false, code: auth.code, error: auth.error };
    }

    if (!isValidUuid(eventId)) {
      return {
        success: false,
        code: "INVALID_PAYLOAD",
        error: "Identifiant d'événement invalide.",
      };
    }

    const reasonCheck = validateAdminReason(reason, "Le motif d'annulation de l'événement");
    if (!reasonCheck.ok) {
      return {
        success: false,
        code: reasonCheck.code,
        error: reasonCheck.error,
      };
    }

    const { data, error } = await auth.adminDb.rpc("admin_cancel_event", {
      p_actor_admin_id: auth.adminUserId,
      p_event_id: eventId.trim(),
      p_reason: reasonCheck.reason,
    });

    if (error) {
      console.error("[admin_cancel_event] Erreur PostgREST :", error);
      return normalizeRpcFailure("admin_cancel_event", error.code, error.message);
    }

    const rpcRes = data as RawAdminRpcResponse<AdminCancelEventResultData> | null;
    if (!rpcRes || !rpcRes.success || !rpcRes.data) {
      return normalizeRpcFailure("admin_cancel_event", rpcRes?.code, rpcRes?.message);
    }

    invalidateEventRegistrationCaches();
    return {
      success: true,
      code: rpcRes.code || "EVENT_CANCELLED",
      message: rpcRes.message,
      data: rpcRes.data,
    };
  } catch (err) {
    console.error("[cancelEventServerAction] Exception :", err);
    return {
      success: false,
      code: "INTERNAL_ERROR",
      error: (err as Error)?.message || "Erreur interne lors de l'annulation de l'événement.",
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 10. RECHERCHE SERVEUR LECTURE SEULE DE COMPTES MEMBRES (rattachement & ajout manuel)
// ─────────────────────────────────────────────────────────────────────────────

export async function searchMembersForEventLinkServerAction(
  query: string
): Promise<AdminRegistrationActionResult<AdminMemberLookupOption[]>> {
  try {
    const auth = await requireVerifiedAdminServiceClient();
    if (!auth.ok) {
      return { success: false, code: auth.code, error: auth.error };
    }

    const cleanQuery = (query ?? "").trim().toLowerCase();

    const [profilesRes, usersRes] = await Promise.all([
      auth.adminDb
        .from("profiles")
        .select("id, first_name, last_name, phone")
        .order("last_name", { ascending: true })
        .order("first_name", { ascending: true }),
      auth.adminDb.auth.admin.listUsers({ page: 1, perPage: 1000 }),
    ]);

    if (profilesRes.error) {
      console.error("[searchMembersForEventLinkServerAction] Erreur profiles :", profilesRes.error);
      return {
        success: false,
        code: "LOOKUP_FAILED",
        error: "Impossible de charger les profils membres.",
      };
    }

    if (usersRes.error) {
      console.error("[searchMembersForEventLinkServerAction] Erreur auth.users :", usersRes.error);
      return {
        success: false,
        code: "LOOKUP_FAILED",
        error: "Impossible de charger les comptes membres.",
      };
    }

    const nowMs = Date.now();
    const activeEmailByUserId = new Map<string, string>();
    for (const u of usersRes.data?.users || []) {
      const deletedAt = (u as { deleted_at?: string | null }).deleted_at;
      const bannedUntil = (u as { banned_until?: string | null }).banned_until;
      if (deletedAt) continue;
      if (bannedUntil && new Date(bannedUntil).getTime() > nowMs) continue;
      if (u.id && u.email) {
        activeEmailByUserId.set(u.id, u.email.toLowerCase());
      }
    }

    const matches: AdminMemberLookupOption[] = [];
    for (const p of (profilesRes.data || []) as Array<{
      id: string;
      first_name: string | null;
      last_name: string | null;
      phone: string | null;
    }>) {
      const email = activeEmailByUserId.get(p.id);
      if (!email) continue;

      const firstName = (p.first_name || "").trim();
      const lastName = (p.last_name || "").trim();
      const fullName = `${firstName} ${lastName}`.trim() || email;
      const phone = p.phone ? p.phone.trim() : null;

      if (cleanQuery) {
        const haystack = `${firstName} ${lastName} ${email} ${phone || ""}`.toLowerCase();
        if (!haystack.includes(cleanQuery)) continue;
      }

      matches.push({
        userId: p.id,
        firstName,
        lastName,
        fullName,
        email,
        phone,
      });

      if (matches.length >= 15) break;
    }

    return {
      success: true,
      code: "OK",
      data: matches,
    };
  } catch (err) {
    console.error("[searchMembersForEventLinkServerAction] Exception :", err);
    return {
      success: false,
      code: "INTERNAL_ERROR",
      error: (err as Error)?.message || "Erreur interne lors de la recherche membre.",
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 11. COMPTAGE TOTAL DES INSCRIPTIONS PAR ÉVÉNEMENT (confirmées + annulées)
//     Permet de protéger contre la suppression définitive même si un événement
//     ne comporte que des inscriptions annulées, sans toucher à la Phase 2.1.
// ─────────────────────────────────────────────────────────────────────────────

export async function getEventsRegistrationTotalCountsServerAction(
  eventIds: string[]
): Promise<AdminRegistrationActionResult<Record<string, AdminEventRegistrationCounts>>> {
  try {
    const auth = await requireVerifiedAdminServiceClient();
    if (!auth.ok) {
      return { success: false, code: auth.code, error: auth.error };
    }

    const validIds = Array.from(
      new Set((eventIds || []).map((id) => id.trim()).filter((id) => isValidUuid(id)))
    );

    const counts: Record<string, AdminEventRegistrationCounts> = {};
    for (const id of validIds) {
      counts[id] = {
        totalCount: 0,
        confirmedCount: 0,
        cancelledCount: 0,
        hasAnyRegistrations: false,
      };
    }

    if (validIds.length === 0) {
      return { success: true, code: "OK", data: counts };
    }

    const { data, error } = await auth.adminDb
      .from("event_registrations")
      .select("event_id, booking_status")
      .in("event_id", validIds);

    if (error) {
      console.error("[getEventsRegistrationTotalCountsServerAction] Erreur :", error);
      return {
        success: false,
        code: error.code || "QUERY_FAILED",
        error: "Impossible de compter les inscriptions existantes.",
      };
    }

    for (const row of (data || []) as Array<{ event_id: string; booking_status: string }>) {
      const entry = counts[row.event_id];
      if (!entry) continue;
      entry.totalCount += 1;
      if (row.booking_status === "confirmed") {
        entry.confirmedCount += 1;
      } else if (row.booking_status === "cancelled") {
        entry.cancelledCount += 1;
      }
      entry.hasAnyRegistrations = entry.totalCount > 0;
    }

    return {
      success: true,
      code: "OK",
      data: counts,
    };
  } catch (err) {
    console.error("[getEventsRegistrationTotalCountsServerAction] Exception :", err);
    return {
      success: false,
      code: "INTERNAL_ERROR",
      error: (err as Error)?.message || "Erreur interne lors du comptage des inscriptions.",
    };
  }
}
