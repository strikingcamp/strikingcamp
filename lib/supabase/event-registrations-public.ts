import type { SupabaseClient } from "@supabase/supabase-js";
import type { EventStatus } from "@/data/events";
import {
  isValidEmailBasic,
  isValidIsoDateOnly,
  isValidUuid,
  type EventAppliedTariffTier,
  type EventAttendanceStatus,
  type EventBookingStatus,
  type EventPaymentMethod,
  type EventPaymentStatus,
  type EventRefundStatus,
} from "@/lib/supabase/event-registrations-admin";

// ─────────────────────────────────────────────────────────────────────────────
// CONSTANTES & TYPES PUBLICS / MEMBRES (ALIGNÉS SUR LES RPC PHASE 1 & PHASE 2)
// ─────────────────────────────────────────────────────────────────────────────

export const MAX_PUBLIC_PARTICIPANTS_HARD_LIMIT = 20;
export const DEFAULT_PUBLIC_MAX_PARTICIPANTS = 10;
export const GUEST_EVENT_ACCESS_COOKIE = "sc_evt_access";

export type PublicEventAvailabilityStatus =
  | "available"
  | "last_spots"
  | "full"
  | "closed";

/**
 * Données de disponibilité exposées publiquement par `get_public_events_availability`.
 * ZÉRO max_capacity, ZÉRO remaining_spots, ZÉRO PII.
 */
export interface PublicEventAvailability {
  eventId: string;
  availabilityStatus: PublicEventAvailabilityStatus;
  isFull: boolean;
  registrationOpen: boolean;
  allowExternalRegistration: boolean;
  registrationDeadline: string | null;
  memberPriceCents: number | null;
  externalPriceCents: number | null;
  /** Optionnel : bornage de formulaire lu côté serveur sur événements ouverts uniquement */
  maxParticipantsPerBooking: number;
  /** Optionnel : délai d'annulation informatif en heures lu côté serveur sur événements ouverts */
  cancellationDeadlineHours: number;
}

export interface PublicEventMemberPrefill {
  isAuthenticated: boolean;
  userId?: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
}

export interface PublicRegistrationBookerInput {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  consentContact: boolean;
}

export interface PublicRegistrationParticipantInput {
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  birthDate?: string | null;
  notes?: string | null;
  /** Uniquement autorisé pour un membre connecté (au plus 1 participant par dossier) */
  isSelf?: boolean;
}

export interface CreatePublicEventRegistrationInput {
  eventId: string;
  booker: PublicRegistrationBookerInput;
  participants: PublicRegistrationParticipantInput[];
}

export interface ValidatedPublicCreateRpcArgs {
  p_event_id: string;
  p_booker: {
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
    consent_contact: true;
  };
  p_participants: Array<{
    first_name: string;
    last_name: string;
    email: string | null;
    phone: string | null;
    birth_date: string | null;
    notes: string | null;
    is_self: boolean;
  }>;
}

/**
 * Réponse sécurisée retournée au navigateur après création.
 * Ne contient JAMAIS `group_access_token` ni `access_token` (Règle #10).
 */
export interface PublicCreatedRegistrationItem {
  id: string;
  booking_reference: string;
  participant_first_name: string;
  participant_last_name: string;
  participant_type: "member" | "external";
  applied_tariff_tier: EventAppliedTariffTier;
  applied_plan_code: string | null;
  amount_cents: number;
  payment_status: EventPaymentStatus;
  payment_method: EventPaymentMethod;
  booking_status: EventBookingStatus;
  is_member_eligible: boolean;
}

export interface PublicCreateRegistrationResult {
  event_id: string;
  event_title: string;
  event_slug: string;
  event_starts_at: string | null;
  group_id: string;
  group_reference: string;
  participants_count: number;
  total_amount_cents: number;
  payment_method: EventPaymentMethod;
  registrations: PublicCreatedRegistrationItem[];
  is_authenticated_member: boolean;
  confirmation_email_sent: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// TYPES ESPACE MEMBRE (`get_my_event_registrations`) & ACCÈS INVITÉ (`get_event_registration_access`)
// ─────────────────────────────────────────────────────────────────────────────

export interface MemberEventRegistrationItem {
  id: string;
  booking_reference: string;
  registration_group_id: string;
  group_reference: string;
  event_id: string;
  event_title: string;
  event_slug: string;
  event_status: EventStatus;
  event_starts_at: string | null;
  event_location: string | null;
  event_date_display: string | null;
  event_time_display: string | null;
  is_self: boolean;
  is_booker: boolean;
  participant_first_name: string;
  participant_last_name: string;
  participant_type: "member" | "external";
  applied_tariff_tier: EventAppliedTariffTier;
  applied_plan_code: string | null;
  booking_status: EventBookingStatus;
  payment_status: EventPaymentStatus;
  payment_method: EventPaymentMethod;
  amount_cents: number;
  paid_amount_cents: number;
  paid_at: string | null;
  refund_status: EventRefundStatus;
  refunded_amount_cents: number;
  refunded_at: string | null;
  attendance_status: EventAttendanceStatus;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  can_cancel: boolean;
}

export type MemberEventCategoryBucket = "upcoming" | "past" | "cancelled";

export interface MemberEventDossierGroup {
  groupId: string;
  groupReference: string;
  eventId: string;
  eventTitle: string;
  eventSlug: string;
  eventStatus: EventStatus;
  eventStartsAt: string | null;
  eventLocation: string | null;
  eventDateDisplay: string | null;
  eventTimeDisplay: string | null;
  isBooker: boolean;
  isGroupBooking: boolean;
  canCancelGroup: boolean;
  confirmedCount: number;
  cancelledCount: number;
  totalAmountCents: number;
  paidAmountCents: number;
  toRefundCount: number;
  bucket: MemberEventCategoryBucket;
  registrations: MemberEventRegistrationItem[];
  createdAt: string;
}

export interface GuestRegistrationAccessItem {
  id: string;
  booking_reference: string;
  participant_first_name: string;
  participant_last_name: string;
  participant_type: "member" | "external";
  applied_tariff_tier: EventAppliedTariffTier;
  applied_plan_code: string | null;
  booking_status: EventBookingStatus;
  payment_status: EventPaymentStatus;
  payment_method: EventPaymentMethod;
  amount_cents: number;
  paid_amount_cents: number;
  paid_at: string | null;
  refund_status: EventRefundStatus;
  refunded_amount_cents: number;
  refunded_at: string | null;
  attendance_status: EventAttendanceStatus;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  can_cancel: boolean;
}

export interface GuestRegistrationAccessData {
  access_scope: "group" | "participant";
  group?: {
    id: string;
    group_reference: string;
    booker_first_name: string;
    booker_last_name: string;
    booker_email: string;
    created_at: string;
    can_cancel_group: boolean;
  };
  event: {
    id: string;
    title: string;
    slug: string;
    status: EventStatus;
    starts_at: string | null;
    location: string | null;
    date_display: string | null;
    time_display: string | null;
    cancelled_at: string | null;
    cancellation_reason: string | null;
    cancellation_deadline_at: string | null;
  };
  registrations: GuestRegistrationAccessItem[];
}

// ─────────────────────────────────────────────────────────────────────────────
// CHARGEMENT SERVEUR DES DISPONIBILITÉS PUBLIQUES
// ─────────────────────────────────────────────────────────────────────────────

interface RawPublicAvailabilityRow {
  event_id: string;
  availability_status: string;
  is_full: boolean;
  registration_open: boolean;
  allow_external_registration: boolean;
  registration_deadline: string | null;
  member_price_cents: number | null;
  external_price_cents: number | null;
}

export async function fetchPublicEventsAvailability(
  supabase: SupabaseClient,
  eventIds: string[],
  adminSupabase?: SupabaseClient | null
): Promise<Record<string, PublicEventAvailability>> {
  const validIds = Array.from(
    new Set((eventIds || []).map((id) => id.trim()).filter((id) => isValidUuid(id)))
  );

  if (validIds.length === 0) {
    return {};
  }

  const { data, error } = await supabase.rpc("get_public_events_availability", {
    p_event_ids: validIds,
  });

  if (error || !Array.isArray(data)) {
    console.warn("[fetchPublicEventsAvailability] Erreur RPC :", error?.message);
    return {};
  }

  const openEventIds: string[] = [];
  const result: Record<string, PublicEventAvailability> = {};

  for (const row of data as RawPublicAvailabilityRow[]) {
    const rawStatus = (row.availability_status || "closed").toLowerCase();
    const availabilityStatus: PublicEventAvailabilityStatus =
      rawStatus === "available" ||
      rawStatus === "last_spots" ||
      rawStatus === "full"
        ? rawStatus
        : "closed";

    result[row.event_id] = {
      eventId: row.event_id,
      availabilityStatus,
      isFull: Boolean(row.is_full),
      registrationOpen: Boolean(row.registration_open),
      allowExternalRegistration: Boolean(row.allow_external_registration),
      registrationDeadline: row.registration_deadline || null,
      memberPriceCents:
        typeof row.member_price_cents === "number" ? row.member_price_cents : null,
      externalPriceCents:
        typeof row.external_price_cents === "number" ? row.external_price_cents : null,
      maxParticipantsPerBooking: DEFAULT_PUBLIC_MAX_PARTICIPANTS,
      cancellationDeadlineHours: 24,
    };

    if (row.registration_open) {
      openEventIds.push(row.event_id);
    }
  }

  // Enrichissement serveur strictement non-sensible (uniquement max_participants_per_booking
  // et cancellation_deadline_hours pour les événements ouverts — ZÉRO capacité/places restantes)
  if (adminSupabase && openEventIds.length > 0) {
    try {
      const { data: metaRows } = await adminSupabase
        .from("event_registration_settings")
        .select("event_id, max_participants_per_booking, cancellation_deadline_hours")
        .in("event_id", openEventIds)
        .eq("registration_enabled", true)
        .is("cancelled_at", null);

      if (Array.isArray(metaRows)) {
        for (const m of metaRows as Array<{
          event_id: string;
          max_participants_per_booking: number | null;
          cancellation_deadline_hours: number | null;
        }>) {
          const entry = result[m.event_id];
          if (!entry) continue;
          if (
            typeof m.max_participants_per_booking === "number" &&
            m.max_participants_per_booking >= 1 &&
            m.max_participants_per_booking <= MAX_PUBLIC_PARTICIPANTS_HARD_LIMIT
          ) {
            entry.maxParticipantsPerBooking = m.max_participants_per_booking;
          }
          if (
            typeof m.cancellation_deadline_hours === "number" &&
            m.cancellation_deadline_hours >= 0
          ) {
            entry.cancellationDeadlineHours = m.cancellation_deadline_hours;
          }
        }
      }
    } catch (metaErr) {
      console.warn(
        "[fetchPublicEventsAvailability] Lecture optionnelle limites formulaire ignorée :",
        metaErr
      );
    }
  }

  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
// VALIDATION DU FORMULAIRE PUBLIC D'INSCRIPTION (CLIENT + SERVEUR)
// ─────────────────────────────────────────────────────────────────────────────

function normalizeDuplicateKey(
  firstName: string,
  lastName: string,
  effectiveEmail: string,
  birthDate: string | null
): string {
  const norm = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase();
  return `${norm(firstName)}|${norm(lastName)}|${effectiveEmail.trim().toLowerCase()}|${birthDate || ""}`;
}

export function validatePublicEventRegistrationInput(
  input: CreatePublicEventRegistrationInput,
  options?: {
    isAuthenticatedMember?: boolean;
    maxParticipants?: number;
  }
):
  | { ok: true; rpcArgs: ValidatedPublicCreateRpcArgs }
  | { ok: false; code: string; error: string } {
  const isAuth = Boolean(options?.isAuthenticatedMember);
  const maxAllowed = Math.min(
    Math.max(1, options?.maxParticipants ?? MAX_PUBLIC_PARTICIPANTS_HARD_LIMIT),
    MAX_PUBLIC_PARTICIPANTS_HARD_LIMIT
  );

  if (!isValidUuid(input.eventId)) {
    return {
      ok: false,
      code: "INVALID_EVENT_ID",
      error: "Identifiant d'événement invalide.",
    };
  }

  if (!input.booker) {
    return {
      ok: false,
      code: "INVALID_BOOKER",
      error: "Les coordonnées du responsable du dossier sont obligatoires.",
    };
  }

  const bookerFirst = (input.booker.firstName ?? "").trim();
  const bookerLast = (input.booker.lastName ?? "").trim();
  const bookerEmail = (input.booker.email ?? "").trim().toLowerCase();
  const bookerPhone = (input.booker.phone ?? "").trim();

  if (!bookerFirst || !bookerLast) {
    return {
      ok: false,
      code: "INVALID_BOOKER_NAME",
      error: "Le prénom et le nom du responsable du dossier sont obligatoires.",
    };
  }

  if (!isValidEmailBasic(bookerEmail)) {
    return {
      ok: false,
      code: "INVALID_BOOKER_EMAIL",
      error: "L'adresse e-mail du responsable est invalide.",
    };
  }

  if (bookerPhone.length < 6) {
    return {
      ok: false,
      code: "INVALID_BOOKER_PHONE",
      error: "Le numéro de téléphone du responsable doit contenir au moins 6 caractères.",
    };
  }

  if (!input.booker.consentContact) {
    return {
      ok: false,
      code: "CONSENT_REQUIRED",
      error: "Veuillez accepter d'être contacté concernant cette inscription.",
    };
  }

  if (!Array.isArray(input.participants) || input.participants.length < 1) {
    return {
      ok: false,
      code: "INVALID_PARTICIPANTS_COUNT",
      error: "Veuillez renseigner au moins 1 participant.",
    };
  }

  if (input.participants.length > maxAllowed) {
    return {
      ok: false,
      code: "MAX_PARTICIPANTS_PER_BOOKING_EXCEEDED",
      error: `Maximum ${maxAllowed} participant(s) autorisé(s) par dossier.`,
    };
  }

  const normalizedParticipants: ValidatedPublicCreateRpcArgs["p_participants"] = [];
  const seenIdentityKeys = new Set<string>();
  let selfCount = 0;

  for (let i = 0; i < input.participants.length; i++) {
    const p = input.participants[i];
    const label = `#${i + 1}`;
    const firstName = (p?.firstName ?? "").trim();
    const lastName = (p?.lastName ?? "").trim();
    const email = (p?.email ?? "").trim().toLowerCase() || null;
    const phone = (p?.phone ?? "").trim() || null;
    const birthDate = (p?.birthDate ?? "").trim() || null;
    const notes = (p?.notes ?? "").trim() || null;
    const isSelf = Boolean(p?.isSelf);

    if (!firstName || !lastName) {
      return {
        ok: false,
        code: "INVALID_PARTICIPANT_DATA",
        error: `Le prénom et le nom sont obligatoires pour le participant ${label}.`,
      };
    }

    if (email !== null && !isValidEmailBasic(email)) {
      return {
        ok: false,
        code: "INVALID_PARTICIPANT_DATA",
        error: `L'adresse e-mail du participant ${label} est invalide.`,
      };
    }

    if (birthDate !== null && !isValidIsoDateOnly(birthDate)) {
      return {
        ok: false,
        code: "INVALID_BIRTH_DATE",
        error: `La date de naissance du participant ${label} doit être au format AAAA-MM-JJ.`,
      };
    }

    if (isSelf) {
      if (!isAuth) {
        return {
          ok: false,
          code: "UNAUTHORIZED",
          error: "Vous devez être connecté pour vous inscrire en tant que membre.",
        };
      }
      selfCount += 1;
      if (selfCount > 1) {
        return {
          ok: false,
          code: "MULTIPLE_SELF_PARTICIPANTS",
          error: "Un seul participant du dossier peut correspondre à votre compte membre.",
        };
      }
    }

    const effectiveEmail = email || bookerEmail;
    const dupKey = normalizeDuplicateKey(firstName, lastName, effectiveEmail, birthDate);
    if (seenIdentityKeys.has(dupKey)) {
      return {
        ok: false,
        code: "DUPLICATE_PARTICIPANT",
        error: `Le participant ${label} (${firstName} ${lastName}) est en doublon dans ce dossier.`,
      };
    }
    seenIdentityKeys.add(dupKey);

    normalizedParticipants.push({
      first_name: firstName,
      last_name: lastName,
      email,
      phone,
      birth_date: birthDate,
      notes,
      is_self: isSelf,
    });
  }

  return {
    ok: true,
    rpcArgs: {
      p_event_id: input.eventId.trim(),
      p_booker: {
        first_name: bookerFirst,
        last_name: bookerLast,
        email: bookerEmail,
        phone: bookerPhone,
        consent_contact: true,
      },
      p_participants: normalizedParticipants,
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// REGROUPEMENT & CATÉGORISATION DES DOSSIERS MEMBRE (À VENIR / PASSÉES / ANNULÉES)
// ─────────────────────────────────────────────────────────────────────────────

export function categorizeMemberDossier(
  registrations: MemberEventRegistrationItem[],
  nowMs: number = Date.now()
): MemberEventCategoryBucket {
  if (registrations.length === 0) return "cancelled";

  const first = registrations[0];
  const confirmedCount = registrations.filter((r) => r.booking_status === "confirmed").length;

  // 1. Si l'événement est annulé OU toutes les inscriptions du dossier sont annulées -> "Annulées"
  if (first.event_status === "cancelled" || confirmedCount === 0) {
    return "cancelled";
  }

  // 2. Si l'événement est terminé ou sa date de début est dépassée -> "Passées"
  if (first.event_status === "completed") {
    return "past";
  }
  if (first.event_starts_at) {
    const startMs = new Date(first.event_starts_at).getTime();
    if (!Number.isNaN(startMs) && startMs <= nowMs) {
      return "past";
    }
  }

  // 3. Sinon -> "À venir"
  return "upcoming";
}

export function groupMemberEventRegistrations(
  registrations: MemberEventRegistrationItem[],
  nowMs: number = Date.now()
): MemberEventDossierGroup[] {
  const order: string[] = [];
  const byGroup: Record<string, MemberEventRegistrationItem[]> = {};

  for (const reg of registrations) {
    if (!byGroup[reg.registration_group_id]) {
      byGroup[reg.registration_group_id] = [];
      order.push(reg.registration_group_id);
    }
    byGroup[reg.registration_group_id].push(reg);
  }

  return order.map((groupId) => {
    const items = byGroup[groupId];
    const first = items[0];
    const confirmedCount = items.filter((r) => r.booking_status === "confirmed").length;
    const cancelledCount = items.filter((r) => r.booking_status === "cancelled").length;
    const totalAmountCents = items
      .filter((r) => r.booking_status === "confirmed")
      .reduce((acc, r) => acc + r.amount_cents, 0);
    const paidAmountCents = items
      .filter((r) => r.payment_status === "paid")
      .reduce((acc, r) => acc + r.paid_amount_cents, 0);
    const toRefundCount = items.filter((r) => r.refund_status === "to_refund").length;
    const isBooker = items.some((r) => r.is_booker);
    const hasCancellableConfirmed = items.some((r) => r.can_cancel);

    return {
      groupId,
      groupReference: first.group_reference,
      eventId: first.event_id,
      eventTitle: first.event_title,
      eventSlug: first.event_slug,
      eventStatus: first.event_status,
      eventStartsAt: first.event_starts_at,
      eventLocation: first.event_location,
      eventDateDisplay: first.event_date_display,
      eventTimeDisplay: first.event_time_display,
      isBooker,
      isGroupBooking: items.length > 1,
      canCancelGroup: isBooker && items.length > 1 && hasCancellableConfirmed,
      confirmedCount,
      cancelledCount,
      totalAmountCents,
      paidAmountCents,
      toRefundCount,
      bucket: categorizeMemberDossier(items, nowMs),
      registrations: items,
      createdAt: first.created_at,
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// MAPPAGE DES CODES D'ERREUR RPC PUBLIQUES & MEMBRES
// ─────────────────────────────────────────────────────────────────────────────

export function mapPublicEventRpcError(
  code?: string | null,
  rawMessage?: string | null
): string {
  const cleanCode = (code || "").trim().toUpperCase();
  const msg = (rawMessage || "").trim();

  switch (cleanCode) {
    case "RATE_LIMITED":
      return (
        msg ||
        "Trop de tentatives en peu de temps. Veuillez patienter quelques minutes avant de réessayer."
      );
    case "EVENTS_SERVICE_DISABLED":
      return "Les inscriptions en ligne aux événements sont temporairement suspendues.";
    case "EVENT_NOT_FOUND":
      return "Cet événement est introuvable.";
    case "EVENT_CANCELLED":
      return "Cet événement a été annulé et n'accepte plus d'inscriptions.";
    case "EVENT_NOT_PUBLISHED":
    case "EVENT_NOT_CONFIGURED":
    case "REGISTRATION_CLOSED":
      return "Les inscriptions en ligne sont actuellement fermées pour cet événement.";
    case "EVENT_STARTED_OR_PAST":
      return "Les inscriptions sont closes car cet événement a déjà commencé ou est terminé.";
    case "REGISTRATION_DEADLINE_PASSED":
      return "La date limite d'inscription pour cet événement est dépassée.";
    case "EVENT_FULL":
      return "Cet événement vient d'atteindre sa capacité maximale et est désormais complet.";
    case "INSUFFICIENT_CAPACITY":
      return (
        msg ||
        "Il ne reste plus assez de places disponibles pour le nombre de participants sélectionné."
      );
    case "MAX_PARTICIPANTS_PER_BOOKING_EXCEEDED":
      return msg || "Le nombre de participants dépasse la limite autorisée par dossier.";
    case "EXTERNAL_REGISTRATION_DISABLED":
      return "Cet événement est réservé aux membres disposant d'un abonnement club éligible.";
    case "DUPLICATE_PARTICIPANT":
      return "Un participant de ce dossier est déjà inscrit à cet événement.";
    case "CONSENT_REQUIRED":
      return "Veuillez accepter d'être contacté concernant cette inscription.";
    case "UNAUTHORIZED":
      return "Une session membre connectée est requise pour cette opération.";
    case "FORBIDDEN":
      return (
        msg ||
        "Vous n'êtes pas autorisé à effectuer cette action ou votre lien d'accès a expiré."
      );
    case "TOKEN_EXPIRED":
      return "Ce lien d'accès sécurisé a expiré. Veuillez contacter le club avec votre référence de dossier.";
    case "TOKEN_NOT_FOUND":
    case "INVALID_TOKEN":
      return "Lien d'accès invalide ou dossier introuvable.";
    case "EVENT_NOT_CANCELLABLE":
    case "CANCELLATION_NOT_AVAILABLE":
      return "L'annulation en ligne n'est plus disponible pour cet événement. Veuillez contacter le club.";
    case "CANCELLATION_DEADLINE_PASSED":
      return (
        msg ||
        "Le délai d'annulation en ligne avant le début de l'événement est dépassé. Veuillez contacter le club."
      );
    case "SERVICE_ROLE_MISSING":
      return "Le service d'inscription en ligne est momentanément indisponible. Veuillez réessayer plus tard.";
    default:
      return msg || "Une erreur est survenue lors de l'opération. Veuillez réessayer.";
  }
}
