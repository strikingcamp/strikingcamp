"use server";

import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { sendEventRegistrationConfirmationEmail } from "@/lib/email-events";
import {
  fetchPublicEventsAvailability,
  GUEST_EVENT_ACCESS_COOKIE,
  mapPublicEventRpcError,
  validatePublicEventRegistrationInput,
  type CreatePublicEventRegistrationInput,
  type PublicCreateRegistrationResult,
  type PublicCreatedRegistrationItem,
  type PublicEventAvailability,
} from "@/lib/supabase/event-registrations-public";
import {
  isValidUuid,
  type EventPaymentMethod,
} from "@/lib/supabase/event-registrations-admin";

export interface PublicEventActionResult<T = unknown> {
  success: boolean;
  code: string;
  message?: string;
  error?: string;
  data?: T;
}

function hashRateLimitKey(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

async function getClientIpHashSalt(): Promise<string> {
  const hdrs = await headers();
  const forwarded = hdrs.get("x-forwarded-for") || "";
  const firstIp = forwarded.split(",")[0]?.trim() || hdrs.get("x-real-ip") || "unknown";
  return firstIp;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. CRÉATION D'UNE INSCRIPTION PUBLIQUE OU MEMBRE (`create_event_registrations`)
//    - ZÉRO token brut retourné au navigateur (Règle #10).
//    - Envoi serveur de l'e-mail de confirmation via Resend (lien sécurisé invité).
// ─────────────────────────────────────────────────────────────────────────────

interface RawCreateEventRegistrationsRpcResponse {
  success: boolean;
  code: string;
  message?: string;
  data?: {
    event_id: string;
    event_title: string;
    event_slug: string;
    event_starts_at: string | null;
    group_id: string;
    group_reference: string;
    group_access_token?: string;
    token_expires_at?: string;
    participants_count: number;
    total_amount_cents: number;
    payment_method: EventPaymentMethod;
    registrations: Array<
      PublicCreatedRegistrationItem & {
        access_token?: string;
      }
    >;
  };
}

export async function createPublicEventRegistrationAction(
  input: CreatePublicEventRegistrationInput
): Promise<PublicEventActionResult<PublicCreateRegistrationResult>> {
  try {
    // 1. Détection serveur exclusive de la session membre (jamais de user_id client)
    const sessionClient = await createClient();
    const {
      data: { user },
    } = await sessionClient.auth.getUser();
    const authenticatedUserId = user?.id ?? null;

    // 2. Validation stricte des champs côté serveur
    const validation = validatePublicEventRegistrationInput(input, {
      isAuthenticatedMember: Boolean(authenticatedUserId),
    });
    if (!validation.ok) {
      return {
        success: false,
        code: validation.code,
        error: validation.error,
      };
    }

    let adminDb;
    try {
      adminDb = createAdminClient();
    } catch (err) {
      console.error("[createPublicEventRegistrationAction] service_role indisponible :", err);
      return {
        success: false,
        code: "SERVICE_ROLE_MISSING",
        error: mapPublicEventRpcError("SERVICE_ROLE_MISSING"),
      };
    }

    // 3. Rate limiting persistant PostgreSQL (anti-abus & protection spam)
    const ipAddress = await getClientIpHashSalt();
    const rlKey = hashRateLimitKey(
      `create_event_reg:${validation.rpcArgs.p_event_id}:${authenticatedUserId || ipAddress}:${validation.rpcArgs.p_booker.email}`
    );
    const { data: rlData } = await adminDb.rpc("check_event_api_rate_limit", {
      p_scope: "public_event_registration",
      p_key_hash: rlKey,
      p_max_attempts: 8,
      p_window_seconds: 600,
      p_block_seconds: 900,
    });

    if (rlData && typeof rlData === "object" && (rlData as { allowed?: boolean }).allowed === false) {
      const retrySec = Number((rlData as { retry_after_seconds?: number }).retry_after_seconds || 60);
      const retryMin = Math.max(1, Math.ceil(retrySec / 60));
      return {
        success: false,
        code: "RATE_LIMITED",
        error: `Trop de tentatives récentes. Veuillez patienter environ ${retryMin} minute(s) avant de réessayer.`,
      };
    }

    // 4. Appel exclusif de la RPC transactionnelle `create_event_registrations`
    const source = authenticatedUserId ? "member_portal" : "public_web";
    const { data, error } = await adminDb.rpc("create_event_registrations", {
      p_event_id: validation.rpcArgs.p_event_id,
      p_source: source,
      p_booked_by_user_id: authenticatedUserId,
      p_booker: validation.rpcArgs.p_booker,
      p_participants: validation.rpcArgs.p_participants,
      p_request_metadata: {
        channel: "next_server_action",
        authenticated: Boolean(authenticatedUserId),
      },
    });

    if (error) {
      console.error("[create_event_registrations] Erreur PostgREST :", error);
      return {
        success: false,
        code: error.code || "RPC_ERROR",
        error: mapPublicEventRpcError(error.code, error.message),
      };
    }

    const rpcRes = data as RawCreateEventRegistrationsRpcResponse | null;
    if (!rpcRes || !rpcRes.success || !rpcRes.data) {
      const errCode = rpcRes?.code || "REGISTRATION_FAILED";
      return {
        success: false,
        code: errCode,
        error: mapPublicEventRpcError(errCode, rpcRes?.message),
      };
    }

    // 5. Récupérer les libellés de date/lieu de l'événement pour l'e-mail de confirmation
    const { data: evtMeta } = await adminDb
      .from("events")
      .select("date_display, time_display, location")
      .eq("id", rpcRes.data.event_id)
      .maybeSingle();

    // 6. Filtrer STRICTEMENT tous les tokens bruts avant construction du retour client (Règle #10)
    const sanitizedRegistrations: PublicCreatedRegistrationItem[] = (
      rpcRes.data.registrations || []
    ).map((r) => ({
      id: r.id,
      booking_reference: r.booking_reference,
      participant_first_name: r.participant_first_name,
      participant_last_name: r.participant_last_name,
      participant_type: r.participant_type,
      applied_tariff_tier: r.applied_tariff_tier,
      applied_plan_code: r.applied_plan_code,
      amount_cents: r.amount_cents,
      payment_status: r.payment_status,
      payment_method: r.payment_method,
      booking_status: r.booking_status,
      is_member_eligible: Boolean(r.is_member_eligible),
    }));

    // 7. Envoi serveur de l'e-mail de confirmation (Resend) — seul canal recevant le lien invité
    const emailRes = await sendEventRegistrationConfirmationEmail({
      bookerEmail: validation.rpcArgs.p_booker.email,
      bookerFirstName: validation.rpcArgs.p_booker.first_name,
      bookerLastName: validation.rpcArgs.p_booker.last_name,
      eventTitle: rpcRes.data.event_title,
      eventDateDisplay: (evtMeta as { date_display?: string } | null)?.date_display || "",
      eventTimeDisplay: (evtMeta as { time_display?: string } | null)?.time_display || "",
      eventLocation:
        (evtMeta as { location?: string } | null)?.location ||
        "268 avenue de la Capelette, 13010 Marseille",
      groupReference: rpcRes.data.group_reference,
      totalAmountCents: rpcRes.data.total_amount_cents,
      registrations: sanitizedRegistrations.map((r) => ({
        bookingReference: r.booking_reference,
        participantFirstName: r.participant_first_name,
        participantLastName: r.participant_last_name,
        appliedTariffTier: r.applied_tariff_tier,
        amountCents: r.amount_cents,
        paymentStatus: r.payment_status,
      })),
      guestGroupAccessToken: authenticatedUserId
        ? null
        : (rpcRes.data.group_access_token ?? null),
      isAuthenticatedMember: Boolean(authenticatedUserId),
    });

    revalidatePath("/evenements");
    revalidatePath("/admin/evenements");
    if (authenticatedUserId) {
      revalidatePath("/membre/evenements");
    }

    return {
      success: true,
      code: rpcRes.code || "CREATED",
      message: rpcRes.message || "Inscription confirmée avec succès.",
      data: {
        event_id: rpcRes.data.event_id,
        event_title: rpcRes.data.event_title,
        event_slug: rpcRes.data.event_slug,
        event_starts_at: rpcRes.data.event_starts_at,
        group_id: rpcRes.data.group_id,
        group_reference: rpcRes.data.group_reference,
        participants_count: rpcRes.data.participants_count,
        total_amount_cents: rpcRes.data.total_amount_cents,
        payment_method: rpcRes.data.payment_method,
        registrations: sanitizedRegistrations,
        is_authenticated_member: Boolean(authenticatedUserId),
        confirmation_email_sent: emailRes.sent,
      },
    };
  } catch (err) {
    console.error("[createPublicEventRegistrationAction] Exception :", err);
    return {
      success: false,
      code: "INTERNAL_ERROR",
      error: "Une erreur inattendue est survenue lors de l'inscription. Veuillez réessayer.",
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. RAFRAÎCHISSEMENT LIVE DES DISPONIBILITÉS PUBLIQUES
// ─────────────────────────────────────────────────────────────────────────────

export async function refreshPublicEventsAvailabilityAction(
  eventIds: string[]
): Promise<PublicEventActionResult<Record<string, PublicEventAvailability>>> {
  try {
    const supabase = await createClient();
    let adminDb = null;
    try {
      adminDb = createAdminClient();
    } catch {
      adminDb = null;
    }
    const map = await fetchPublicEventsAvailability(supabase, eventIds, adminDb);
    return { success: true, code: "OK", data: map };
  } catch (err) {
    console.error("[refreshPublicEventsAvailabilityAction] Exception :", err);
    return {
      success: false,
      code: "REFRESH_FAILED",
      error: "Impossible d'actualiser les disponibilités.",
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. ANNULATION INVITÉ SÉCURISÉE (COOKIE HTTPONLY EXCLUSIF — ZÉRO TOKEN CLIENT)
// ─────────────────────────────────────────────────────────────────────────────

export async function cancelGuestEventRegistrationAction(
  registrationId: string,
  reason?: string | null
): Promise<PublicEventActionResult<{ registration_id: string; refund_status: string }>> {
  try {
    if (!isValidUuid(registrationId)) {
      return { success: false, code: "INVALID_ID", error: "Identifiant d'inscription invalide." };
    }

    const cookieStore = await cookies();
    const rawToken = cookieStore.get(GUEST_EVENT_ACCESS_COOKIE)?.value?.trim();
    if (!rawToken) {
      return {
        success: false,
        code: "FORBIDDEN",
        error: "Session de suivi expirée. Rouvrez le lien sécurisé reçu dans votre e-mail de confirmation.",
      };
    }

    const adminDb = createAdminClient();
    const ipAddress = await getClientIpHashSalt();
    const rlKey = hashRateLimitKey(`guest_cancel_reg:${registrationId}:${ipAddress}`);
    const { data: rlData } = await adminDb.rpc("check_event_api_rate_limit", {
      p_scope: "guest_event_cancel",
      p_key_hash: rlKey,
      p_max_attempts: 10,
      p_window_seconds: 600,
      p_block_seconds: 900,
    });
    if (rlData && typeof rlData === "object" && (rlData as { allowed?: boolean }).allowed === false) {
      return {
        success: false,
        code: "RATE_LIMITED",
        error: mapPublicEventRpcError("RATE_LIMITED"),
      };
    }

    const { data, error } = await adminDb.rpc("cancel_event_registration", {
      p_registration_id: registrationId.trim(),
      p_raw_token: rawToken,
      p_actor_user_id: null,
      p_reason: (reason ?? "").trim() || null,
    });

    if (error) {
      console.error("[cancelGuestEventRegistrationAction] PostgREST :", error);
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
      data?: { registration_id: string; refund_status: string };
    } | null;

    if (!rpcRes || !rpcRes.success) {
      return {
        success: false,
        code: rpcRes?.code || "CANCEL_FAILED",
        error: mapPublicEventRpcError(rpcRes?.code, rpcRes?.message),
      };
    }

    revalidatePath("/evenements");
    revalidatePath("/evenements/suivi");
    revalidatePath("/admin/evenements");

    return {
      success: true,
      code: rpcRes.code || "CANCELLED",
      message: rpcRes.message || "Inscription annulée avec succès.",
      data: rpcRes.data,
    };
  } catch (err) {
    console.error("[cancelGuestEventRegistrationAction] Exception :", err);
    return {
      success: false,
      code: "INTERNAL_ERROR",
      error: "Impossible d'annuler cette inscription pour le moment.",
    };
  }
}

export async function cancelGuestEventRegistrationGroupAction(
  registrationGroupId: string,
  reason?: string | null
): Promise<PublicEventActionResult<{ cancelled_count: number; to_refund_count: number }>> {
  try {
    if (!isValidUuid(registrationGroupId)) {
      return { success: false, code: "INVALID_ID", error: "Identifiant de dossier invalide." };
    }

    const cookieStore = await cookies();
    const rawToken = cookieStore.get(GUEST_EVENT_ACCESS_COOKIE)?.value?.trim();
    if (!rawToken) {
      return {
        success: false,
        code: "FORBIDDEN",
        error: "Session de suivi expirée. Rouvrez le lien sécurisé reçu dans votre e-mail de confirmation.",
      };
    }

    const adminDb = createAdminClient();
    const ipAddress = await getClientIpHashSalt();
    const rlKey = hashRateLimitKey(`guest_cancel_grp:${registrationGroupId}:${ipAddress}`);
    const { data: rlData } = await adminDb.rpc("check_event_api_rate_limit", {
      p_scope: "guest_event_cancel",
      p_key_hash: rlKey,
      p_max_attempts: 10,
      p_window_seconds: 600,
      p_block_seconds: 900,
    });
    if (rlData && typeof rlData === "object" && (rlData as { allowed?: boolean }).allowed === false) {
      return {
        success: false,
        code: "RATE_LIMITED",
        error: mapPublicEventRpcError("RATE_LIMITED"),
      };
    }

    const { data, error } = await adminDb.rpc("cancel_event_registration_group", {
      p_registration_group_id: registrationGroupId.trim(),
      p_raw_token: rawToken,
      p_actor_user_id: null,
      p_reason: (reason ?? "").trim() || null,
    });

    if (error) {
      console.error("[cancelGuestEventRegistrationGroupAction] PostgREST :", error);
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
      data?: { cancelled_count: number; to_refund_count: number };
    } | null;

    if (!rpcRes || !rpcRes.success) {
      return {
        success: false,
        code: rpcRes?.code || "CANCEL_FAILED",
        error: mapPublicEventRpcError(rpcRes?.code, rpcRes?.message),
      };
    }

    revalidatePath("/evenements");
    revalidatePath("/evenements/suivi");
    revalidatePath("/admin/evenements");

    return {
      success: true,
      code: rpcRes.code || "GROUP_CANCELLED",
      message: rpcRes.message || "Dossier annulé avec succès.",
      data: rpcRes.data,
    };
  } catch (err) {
    console.error("[cancelGuestEventRegistrationGroupAction] Exception :", err);
    return {
      success: false,
      code: "INTERNAL_ERROR",
      error: "Impossible d'annuler ce dossier pour le moment.",
    };
  }
}

export async function clearGuestEventAccessSessionAction(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(GUEST_EVENT_ACCESS_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/evenements/suivi",
    maxAge: 0,
  });
}
