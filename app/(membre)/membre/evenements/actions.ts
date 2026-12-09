"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import {
  mapPublicEventRpcError,
  type MemberEventRegistrationItem,
} from "@/lib/supabase/event-registrations-public";
import { isValidUuid } from "@/lib/supabase/event-registrations-admin";

export interface MemberEventActionResult<T = unknown> {
  success: boolean;
  code: string;
  message?: string;
  error?: string;
  data?: T;
}

async function requireAuthenticatedMember() {
  const sessionSupabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await sessionSupabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false as const,
      code: "UNAUTHORIZED",
      error: "Votre session a expiré. Veuillez vous reconnecter.",
    };
  }

  try {
    const adminDb = createAdminClient();
    return { ok: true as const, userId: user.id, adminDb };
  } catch (err) {
    console.error("[membre/evenements/actions] createAdminClient indisponible :", err);
    return {
      ok: false as const,
      code: "SERVICE_ROLE_MISSING",
      error: mapPublicEventRpcError("SERVICE_ROLE_MISSING"),
    };
  }
}

/**
 * Récupère les inscriptions aux événements du membre authentifié (`get_my_event_registrations`).
 * Strictement isolé à `user.id` vérifié côté serveur — zéro donnée d'un autre membre ni `admin_notes`.
 */
export async function getMyEventRegistrationsAction(): Promise<
  MemberEventActionResult<MemberEventRegistrationItem[]>
> {
  try {
    const auth = await requireAuthenticatedMember();
    if (!auth.ok) {
      return { success: false, code: auth.code, error: auth.error };
    }

    const { data, error } = await auth.adminDb.rpc("get_my_event_registrations", {
      p_user_id: auth.userId,
    });

    if (error) {
      console.error("[get_my_event_registrations] PostgREST :", error);
      return {
        success: false,
        code: error.code || "RPC_ERROR",
        error: mapPublicEventRpcError(error.code, error.message),
      };
    }

    const rpcRes = data as {
      success: boolean;
      code: string;
      message?: string;
      data?: { registrations: MemberEventRegistrationItem[] };
    } | null;

    if (!rpcRes || !rpcRes.success) {
      return {
        success: false,
        code: rpcRes?.code || "FETCH_FAILED",
        error: mapPublicEventRpcError(rpcRes?.code, rpcRes?.message),
      };
    }

    return {
      success: true,
      code: "OK",
      data: Array.isArray(rpcRes.data?.registrations) ? rpcRes.data.registrations : [],
    };
  } catch (err) {
    console.error("[getMyEventRegistrationsAction] Exception :", err);
    return {
      success: false,
      code: "INTERNAL_ERROR",
      error: "Impossible de charger vos inscriptions aux événements.",
    };
  }
}

/**
 * Annulation individuelle depuis l'espace membre (`cancel_event_registration` via `p_actor_user_id`).
 */
export async function cancelMyEventRegistrationAction(
  registrationId: string,
  reason?: string | null
): Promise<
  MemberEventActionResult<{
    registration_id: string;
    booking_reference: string;
    refund_status: string;
  }>
> {
  try {
    const auth = await requireAuthenticatedMember();
    if (!auth.ok) {
      return { success: false, code: auth.code, error: auth.error };
    }

    if (!isValidUuid(registrationId)) {
      return { success: false, code: "INVALID_ID", error: "Identifiant d'inscription invalide." };
    }

    const { data, error } = await auth.adminDb.rpc("cancel_event_registration", {
      p_registration_id: registrationId.trim(),
      p_raw_token: null,
      p_actor_user_id: auth.userId,
      p_reason: (reason ?? "").trim() || null,
    });

    if (error) {
      console.error("[cancelMyEventRegistrationAction] PostgREST :", error);
      return {
        success: false,
        code: error.code || "RPC_ERROR",
        error: mapPublicEventRpcError(error.code, error.message),
      };
    }

    const rpcRes = data as {
      success: boolean;
      code: string;
      message?: string;
      data?: {
        registration_id: string;
        booking_reference: string;
        refund_status: string;
      };
    } | null;

    if (!rpcRes || !rpcRes.success) {
      return {
        success: false,
        code: rpcRes?.code || "CANCEL_FAILED",
        error: mapPublicEventRpcError(rpcRes?.code, rpcRes?.message),
      };
    }

    revalidatePath("/membre/evenements");
    revalidatePath("/evenements");
    revalidatePath("/admin/evenements");

    return {
      success: true,
      code: rpcRes.code || "CANCELLED",
      message: rpcRes.message || "Inscription annulée et place libérée.",
      data: rpcRes.data,
    };
  } catch (err) {
    console.error("[cancelMyEventRegistrationAction] Exception :", err);
    return {
      success: false,
      code: "INTERNAL_ERROR",
      error: "Erreur inattendue lors de l'annulation.",
    };
  }
}

/**
 * Annulation complète d'un dossier de groupe depuis l'espace membre (`cancel_event_registration_group`).
 * Autorisé uniquement si le membre connecté est le responsable (`booked_by_user_id = user.id`).
 */
export async function cancelMyEventRegistrationGroupAction(
  registrationGroupId: string,
  reason?: string | null
): Promise<
  MemberEventActionResult<{
    group_id: string;
    group_reference: string;
    cancelled_count: number;
    to_refund_count: number;
  }>
> {
  try {
    const auth = await requireAuthenticatedMember();
    if (!auth.ok) {
      return { success: false, code: auth.code, error: auth.error };
    }

    if (!isValidUuid(registrationGroupId)) {
      return { success: false, code: "INVALID_ID", error: "Identifiant de dossier invalide." };
    }

    const { data, error } = await auth.adminDb.rpc("cancel_event_registration_group", {
      p_registration_group_id: registrationGroupId.trim(),
      p_raw_token: null,
      p_actor_user_id: auth.userId,
      p_reason: (reason ?? "").trim() || null,
    });

    if (error) {
      console.error("[cancelMyEventRegistrationGroupAction] PostgREST :", error);
      return {
        success: false,
        code: error.code || "RPC_ERROR",
        error: mapPublicEventRpcError(error.code, error.message),
      };
    }

    const rpcRes = data as {
      success: boolean;
      code: string;
      message?: string;
      data?: {
        group_id: string;
        group_reference: string;
        cancelled_count: number;
        to_refund_count: number;
      };
    } | null;

    if (!rpcRes || !rpcRes.success) {
      return {
        success: false,
        code: rpcRes?.code || "CANCEL_FAILED",
        error: mapPublicEventRpcError(rpcRes?.code, rpcRes?.message),
      };
    }

    revalidatePath("/membre/evenements");
    revalidatePath("/evenements");
    revalidatePath("/admin/evenements");

    return {
      success: true,
      code: rpcRes.code || "GROUP_CANCELLED",
      message: rpcRes.message || "Dossier annulé et places libérées.",
      data: rpcRes.data,
    };
  } catch (err) {
    console.error("[cancelMyEventRegistrationGroupAction] Exception :", err);
    return {
      success: false,
      code: "INTERNAL_ERROR",
      error: "Erreur inattendue lors de l'annulation du dossier.",
    };
  }
}
