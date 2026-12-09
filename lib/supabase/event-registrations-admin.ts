import type { EventStatus } from "@/data/events";
import {
  mapDbRegistrationSettingsRow,
  type DbEventRegistrationSettingsRow,
  type EventRegistrationSettings,
} from "@/lib/supabase/event-registration-settings";

// ─────────────────────────────────────────────────────────────────────────────
// STATUTS & ENUMS EXACTS DU SCHÉMA SUPABASE (PHASE 1 REVIEWED + PHASE 2)
// ─────────────────────────────────────────────────────────────────────────────

export type EventBookingStatus = "confirmed" | "cancelled";
export type EventPaymentStatus = "pending" | "paid" | "not_applicable";
export type EventPaymentMethod = "cash" | null;
export type EventRefundStatus = "none" | "to_refund" | "refunded";
export type EventAttendanceStatus = "pending" | "present" | "absent";
export type EventParticipantType = "member" | "external";
export type EventAppliedTariffTier = "member" | "external" | "free";
export type EventRegistrationSource = "public_web" | "member_portal" | "admin_manual";
export type EventExecutionChannel = "authenticated_rpc" | "service_role_server";
export type EventPaymentHistoryAction =
  | "marked_paid"
  | "reverted_pending"
  | "cash_refund_recorded"
  | "tariff_adjusted";
export type EventCancelledByRole =
  | "member_self"
  | "member_booker"
  | "external_token_via_api"
  | "admin"
  | "event_cancelled";

export const MAX_ADMIN_MANUAL_PARTICIPANTS = 20;
export const MIN_ADMIN_REASON_LENGTH = 3;

// ─────────────────────────────────────────────────────────────────────────────
// STRUCTURES DE DONNÉES RETOURNÉES PAR LES RPC PHASE 2
// ─────────────────────────────────────────────────────────────────────────────

export interface AdminEventOverviewEvent {
  id: string;
  title: string;
  slug: string;
  status: EventStatus;
  starts_at: string | null;
  location: string | null;
  date_display: string | null;
  time_display: string | null;
}

/**
 * KPIs retournés directement par `admin_get_event_registrations_overview` côté PostgreSQL.
 * Tous les compteurs financiers et de places proviennent exclusivement de la base.
 */
export interface AdminEventOverviewSummary {
  total_registrations: number;
  confirmed_count: number;
  cancelled_count: number;
  present_count: number;
  absent_count: number;
  member_confirmed_count: number;
  external_confirmed_count: number;
  free_confirmed_count: number;
  remaining_spots: number | null;
  expected_confirmed_cents: number;
  collected_cents: number;
  pending_confirmed_cents: number;
  to_refund_count: number;
  to_refund_cents: number;
  refunded_count: number;
  refunded_cents: number;
}

/**
 * 1 ligne = 1 dossier de réservation (`public.event_registration_groups`).
 * Peut contenir 1 participant (individuel) ou N >= 2 participants (groupe).
 */
export interface AdminEventRegistrationGroup {
  id: string;
  group_reference: string;
  booked_by_user_id: string | null;
  booker_first_name: string;
  booker_last_name: string;
  booker_email: string;
  booker_phone: string;
  source: EventRegistrationSource;
  execution_channel: EventExecutionChannel;
  consent_contact: boolean;
  created_at: string;
}

/**
 * 1 ligne = 1 participant = 1 place (`public.event_registrations`).
 */
export interface AdminEventRegistrationItem {
  id: string;
  booking_reference: string;
  registration_group_id: string;
  group_reference: string;
  source: EventRegistrationSource;
  booked_by_user_id: string | null;
  participant_user_id: string | null;
  participant_type: EventParticipantType;
  applied_tariff_tier: EventAppliedTariffTier;
  applied_plan_code: string | null;
  participant_first_name: string;
  participant_last_name: string;
  participant_email: string | null;
  participant_phone: string | null;
  uses_booker_contact: boolean;
  effective_contact_email: string;
  effective_contact_phone: string;
  participant_birth_date: string | null;
  booking_status: EventBookingStatus;
  payment_status: EventPaymentStatus;
  payment_method: EventPaymentMethod;
  amount_cents: number;
  paid_amount_cents: number;
  paid_at: string | null;
  paid_recorded_by: string | null;
  refund_status: EventRefundStatus;
  refunded_amount_cents: number;
  refunded_at: string | null;
  refund_recorded_by: string | null;
  attendance_status: EventAttendanceStatus;
  participant_notes: string | null;
  admin_notes: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  cancelled_by: string | null;
  cancelled_by_role: EventCancelledByRole | null;
  created_at: string;
  updated_at: string;
}

/**
 * Journal financier immuable (`public.event_payment_history`).
 */
export interface AdminEventPaymentHistoryItem {
  id: string;
  registration_id: string;
  event_id: string;
  action: EventPaymentHistoryAction;
  previous_payment_status: EventPaymentStatus;
  new_payment_status: EventPaymentStatus;
  payment_method: EventPaymentMethod;
  previous_amount_cents: number;
  new_amount_cents: number;
  recorded_by: string;
  execution_channel: EventExecutionChannel;
  reason: string;
  created_at: string;
}

/**
 * Source de vérité immuable des remboursements espèces (`public.event_cash_refunds`).
 */
export interface AdminEventCashRefundItem {
  id: string;
  registration_id: string;
  event_id: string;
  refund_method: "cash";
  refund_amount_cents: number;
  recorded_by: string;
  execution_channel: EventExecutionChannel;
  reason: string;
  refunded_at: string;
  created_at: string;
}

/**
 * Synthèse agrégée par dossier, strictement dérivée côté serveur des lignes Supabase.
 * Distingue explicitement les dossiers (réservations) des participants individuels.
 */
export interface AdminEventGroupComputedStats {
  groupId: string;
  groupReference: string;
  isGroupBooking: boolean;
  totalParticipantsCount: number;
  confirmedParticipantsCount: number;
  cancelledParticipantsCount: number;
  expectedConfirmedCents: number;
  paidCents: number;
  remainingConfirmedCents: number;
  toRefundCount: number;
}

/**
 * Indicateurs structurés dérivés côté serveur à partir de `admin_get_event_registrations_overview`.
 * Sépare strictement : dossiers de réservation vs participants individuels.
 */
export interface AdminEventOverviewIndicators {
  // Dossiers (event_registration_groups)
  totalGroupsCount: number;
  activeGroupsCount: number;
  individualGroupsCount: number;
  multiParticipantGroupsCount: number;

  // Participants réels (event_registrations : 1 ligne = 1 participant = 1 place)
  totalParticipantsCount: number;
  confirmedParticipantsCount: number;
  cancelledParticipantsCount: number;

  // Paiements & remboursements (strictement issus des lignes Supabase)
  cashPaidCount: number;
  onlinePaidCount: number;
  pendingPaymentCount: number;
  freeNotApplicableCount: number;
  toRefundCount: number;
  refundedCount: number;

  // Garde anti-suppression définitive (couvre aussi les événements n'ayant que des annulées)
  hasAnyRegistrations: boolean;
  canDeleteEventPermanently: boolean;

  // Agrégats par dossier (clé = registration_group_id)
  groupStatsById: Record<string, AdminEventGroupComputedStats>;
}

export interface AdminEventRegistrationsOverview {
  event: AdminEventOverviewEvent;
  settings: EventRegistrationSettings | null;
  summary: AdminEventOverviewSummary;
  groups: AdminEventRegistrationGroup[];
  registrations: AdminEventRegistrationItem[];
  paymentHistory: AdminEventPaymentHistoryItem[];
  cashRefunds: AdminEventCashRefundItem[];
  indicators: AdminEventOverviewIndicators;
}

/**
 * Structure brute retournée par la RPC `admin_get_event_registrations_overview`.
 */
export interface RawAdminOverviewRpcData {
  event: AdminEventOverviewEvent;
  settings: DbEventRegistrationSettingsRow | null;
  summary: AdminEventOverviewSummary;
  groups: AdminEventRegistrationGroup[];
  registrations: AdminEventRegistrationItem[];
  payment_history: AdminEventPaymentHistoryItem[];
  cash_refunds: AdminEventCashRefundItem[];
}

export interface RawAdminRpcResponse<T = unknown> {
  success: boolean;
  code: string;
  message: string;
  already_paid?: boolean;
  already_cancelled?: boolean;
  data?: T;
}

// ─────────────────────────────────────────────────────────────────────────────
// PAYLOADS & RÉSULTATS DES MUTATIONS ADMIN PHASE 2.2
// ─────────────────────────────────────────────────────────────────────────────

export interface AdminCreateEventRegistrationsBookerInput {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  userId?: string | null;
}

export interface AdminCreateEventRegistrationParticipantInput {
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  birthDate?: string | null;
  participantUserId?: string | null;
  isFree?: boolean;
  notes?: string | null;
  adminNotes?: string | null;
}

export interface AdminCreateEventRegistrationsInput {
  eventId: string;
  booker: AdminCreateEventRegistrationsBookerInput;
  participants: AdminCreateEventRegistrationParticipantInput[];
  markPaidImmediately?: boolean;
  paymentReason?: string | null;
}

export interface AdminCreatedRegistrationSummary {
  id: string;
  booking_reference: string;
  participant_first_name: string;
  participant_last_name: string;
  participant_type: EventParticipantType;
  applied_tariff_tier: EventAppliedTariffTier;
  applied_plan_code: string | null;
  amount_cents: number;
  payment_status: EventPaymentStatus;
  paid_amount_cents: number;
}

export interface AdminCreateEventRegistrationsResultData {
  group_id: string;
  group_reference: string;
  registrations: AdminCreatedRegistrationSummary[];
}

export interface AdminUpdateEventRegistrationInput {
  attendanceStatus?: EventAttendanceStatus;
  adminNotes?: string | null;
  participantNotes?: string | null;
  participantEmail?: string | null;
  participantPhone?: string | null;
  participantBirthDate?: string | null;
}

export interface AdminUpdateEventRegistrationResultData {
  registration_id: string;
  attendance_status: EventAttendanceStatus;
}

export interface AdminLinkMemberEligibilityInfo {
  is_eligible: boolean;
  eligible_plan_code: string | null;
  eligible_tier: string | null;
}

export interface AdminLinkMemberResultData {
  registration_id: string;
  participant_user_id: string;
  participant_type?: EventParticipantType;
  tariff_unchanged: boolean;
  applied_tariff_tier: EventAppliedTariffTier;
  applied_plan_code?: string | null;
  amount_cents: number;
  member_eligibility: AdminLinkMemberEligibilityInfo;
}

export type AdminCashPaymentTargetStatus = "paid" | "pending";

export interface AdminRecordCashPaymentResultData {
  registration_id: string;
  payment_status?: EventPaymentStatus;
  paid_amount_cents?: number;
  paid_at?: string | null;
}

export interface AdminRecordCashRefundResultData {
  refund_id: string;
  registration_id: string;
  refund_amount_cents: number;
  refund_status: "refunded";
  refunded_at: string;
}

export interface AdminCancelRegistrationResultData {
  event_id?: string;
  registration_id: string;
  booking_reference?: string;
  payment_status?: EventPaymentStatus;
  paid_amount_cents?: number;
  refund_status: EventRefundStatus;
}

export interface AdminCancelGroupResultData {
  event_id: string;
  group_id: string;
  group_reference: string;
  cancelled_count: number;
  already_cancelled_count: number;
  to_refund_count: number;
}

export interface AdminCancelEventAffectedParticipant {
  registration_id: string;
  booking_reference: string;
  participant_first_name: string;
  participant_last_name: string;
  effective_contact_email: string;
  payment_status: EventPaymentStatus;
  paid_amount_cents: number;
  refund_status: EventRefundStatus;
}

export interface AdminCancelEventResultData {
  event_id: string;
  event_title: string;
  event_slug: string;
  cancelled_at: string;
  cancellation_reason: string;
  cancelled_registrations_count: number;
  to_refund_count: number;
  to_refund_cents: number;
  affected_participants: AdminCancelEventAffectedParticipant[];
}

export interface AdminMemberLookupOption {
  userId: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  phone: string | null;
}

export interface AdminEventRegistrationCounts {
  totalCount: number;
  confirmedCount: number;
  cancelledCount: number;
  hasAnyRegistrations: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// VALIDATEURS STRICTS (ALIGNÉS SUR LES CONTRATS SQL PHASE 2)
// ─────────────────────────────────────────────────────────────────────────────

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_YYYY_MM_DD_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const VALID_ATTENDANCE: ReadonlySet<string> = new Set(["pending", "present", "absent"]);

export function isValidUuid(value?: string | null): value is string {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

export function isValidEmailBasic(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  const atIndex = trimmed.indexOf("@");
  return atIndex > 0 && atIndex < trimmed.length - 1 && !/\s/.test(trimmed);
}

export function isValidIsoDateOnly(value: string): boolean {
  const trimmed = value.trim();
  if (!DATE_YYYY_MM_DD_REGEX.test(trimmed)) return false;
  const [y, m, d] = trimmed.split("-").map((n) => Number.parseInt(n, 10));
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

export function validateAdminReason(
  reason?: string | null,
  fieldLabel = "Le motif"
): { ok: true; reason: string } | { ok: false; code: string; error: string } {
  const clean = (reason ?? "").trim();
  if (clean.length < MIN_ADMIN_REASON_LENGTH) {
    return {
      ok: false,
      code: "REASON_REQUIRED",
      error: `${fieldLabel} doit contenir au moins ${MIN_ADMIN_REASON_LENGTH} caractères.`,
    };
  }
  return { ok: true, reason: clean };
}

export interface ValidatedAdminCreateRpcArgs {
  p_event_id: string;
  p_booker: {
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
    user_id: string | null;
  };
  p_participants: Array<{
    first_name: string;
    last_name: string;
    email: string | null;
    phone: string | null;
    birth_date: string | null;
    participant_user_id: string | null;
    is_free: boolean;
    notes: string | null;
    admin_notes: string | null;
  }>;
  p_mark_paid_immediately: boolean;
  p_payment_reason: string | null;
}

/**
 * Valide l'ajout manuel de 1 à 20 participants avant appel de
 * `admin_create_event_registrations`. Ne transmet aucun montant ni tarif :
 * toute tarification est exclusivement calculée côté PostgreSQL.
 */
export function validateAdminCreateRegistrationsInput(
  input: AdminCreateEventRegistrationsInput
):
  | { ok: true; rpcArgs: ValidatedAdminCreateRpcArgs }
  | { ok: false; code: string; error: string } {
  if (!isValidUuid(input.eventId)) {
    return {
      ok: false,
      code: "INVALID_PAYLOAD",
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
  const bookerUserId = input.booker.userId?.trim() || null;

  if (!bookerFirst || !bookerLast) {
    return {
      ok: false,
      code: "INVALID_BOOKER",
      error: "Le prénom et le nom du responsable du dossier sont obligatoires.",
    };
  }

  if (!isValidEmailBasic(bookerEmail)) {
    return {
      ok: false,
      code: "INVALID_BOOKER",
      error: "L'adresse e-mail du responsable du dossier est invalide.",
    };
  }

  if (bookerPhone.length < 6) {
    return {
      ok: false,
      code: "INVALID_BOOKER",
      error: "Le numéro de téléphone du responsable doit contenir au moins 6 caractères.",
    };
  }

  if (bookerUserId !== null && !isValidUuid(bookerUserId)) {
    return {
      ok: false,
      code: "INVALID_FORMAT",
      error: "L'identifiant du compte responsable est invalide.",
    };
  }

  if (!Array.isArray(input.participants)) {
    return {
      ok: false,
      code: "INVALID_PAYLOAD",
      error: "La liste des participants est invalide.",
    };
  }

  if (
    input.participants.length < 1 ||
    input.participants.length > MAX_ADMIN_MANUAL_PARTICIPANTS
  ) {
    return {
      ok: false,
      code: "INVALID_PARTICIPANTS_COUNT",
      error: `Le nombre de participants doit être compris entre 1 et ${MAX_ADMIN_MANUAL_PARTICIPANTS}.`,
    };
  }

  const normalizedParticipants: ValidatedAdminCreateRpcArgs["p_participants"] = [];
  const seenParticipantUserIds = new Set<string>();

  for (let i = 0; i < input.participants.length; i++) {
    const item = input.participants[i];
    const indexLabel = `#${i + 1}`;

    const firstName = (item?.firstName ?? "").trim();
    const lastName = (item?.lastName ?? "").trim();
    const email = (item?.email ?? "").trim().toLowerCase() || null;
    const phone = (item?.phone ?? "").trim() || null;
    const birthDate = (item?.birthDate ?? "").trim() || null;
    const participantUserId = (item?.participantUserId ?? "").trim() || null;
    const isFree = Boolean(item?.isFree);
    const notes = (item?.notes ?? "").trim() || null;
    const adminNotes = (item?.adminNotes ?? "").trim() || null;

    if (!firstName || !lastName) {
      return {
        ok: false,
        code: "INVALID_PARTICIPANT_DATA",
        error: `Le prénom et le nom sont obligatoires pour le participant ${indexLabel}.`,
      };
    }

    if (email !== null && !isValidEmailBasic(email)) {
      return {
        ok: false,
        code: "INVALID_PARTICIPANT_DATA",
        error: `L'adresse e-mail du participant ${indexLabel} est invalide.`,
      };
    }

    if (birthDate !== null && !isValidIsoDateOnly(birthDate)) {
      return {
        ok: false,
        code: "INVALID_FORMAT",
        error: `La date de naissance du participant ${indexLabel} doit être au format AAAA-MM-JJ.`,
      };
    }

    if (participantUserId !== null) {
      if (!isValidUuid(participantUserId)) {
        return {
          ok: false,
          code: "INVALID_FORMAT",
          error: `L'identifiant de compte membre du participant ${indexLabel} est invalide.`,
        };
      }
      if (seenParticipantUserIds.has(participantUserId)) {
        return {
          ok: false,
          code: "DUPLICATE_PARTICIPANT",
          error: `Le même compte membre ne peut pas être sélectionné deux fois dans le même dossier (participant ${indexLabel}).`,
        };
      }
      seenParticipantUserIds.add(participantUserId);
    }

    normalizedParticipants.push({
      first_name: firstName,
      last_name: lastName,
      email,
      phone,
      birth_date: birthDate,
      participant_user_id: participantUserId,
      is_free: isFree,
      notes,
      admin_notes: adminNotes,
    });
  }

  const markPaidImmediately = Boolean(input.markPaidImmediately);
  const rawPaymentReason = (input.paymentReason ?? "").trim();
  if (markPaidImmediately && rawPaymentReason.length > 0 && rawPaymentReason.length < MIN_ADMIN_REASON_LENGTH) {
    return {
      ok: false,
      code: "REASON_REQUIRED",
      error: `Le motif d'encaissement espèces doit contenir au moins ${MIN_ADMIN_REASON_LENGTH} caractères (ou être laissé vide pour le motif par défaut).`,
    };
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
        user_id: bookerUserId,
      },
      p_participants: normalizedParticipants,
      p_mark_paid_immediately: markPaidImmediately,
      p_payment_reason: markPaidImmediately && rawPaymentReason ? rawPaymentReason : null,
    },
  };
}

/**
 * Valide et filtre strictement les champs autorisés par `admin_update_event_registration`.
 * Aucun champ financier ni statut de réservation/paiement/remboursement n'est transmis.
 */
export function validateAdminUpdateRegistrationInput(
  input: AdminUpdateEventRegistrationInput
):
  | { ok: true; rpcUpdates: Record<string, string | null> }
  | { ok: false; code: string; error: string } {
  const rpcUpdates: Record<string, string | null> = {};

  if (input.attendanceStatus !== undefined) {
    if (!VALID_ATTENDANCE.has(input.attendanceStatus)) {
      return {
        ok: false,
        code: "INVALID_ATTENDANCE",
        error: "Statut de présence invalide (attendu : pending, present ou absent).",
      };
    }
    rpcUpdates.attendance_status = input.attendanceStatus;
  }

  if (input.adminNotes !== undefined) {
    rpcUpdates.admin_notes = (input.adminNotes ?? "").trim() || null;
  }

  if (input.participantNotes !== undefined) {
    rpcUpdates.participant_notes = (input.participantNotes ?? "").trim() || null;
  }

  if (input.participantEmail !== undefined) {
    const cleanEmail = (input.participantEmail ?? "").trim().toLowerCase() || null;
    if (cleanEmail !== null && !isValidEmailBasic(cleanEmail)) {
      return {
        ok: false,
        code: "INVALID_EMAIL",
        error: "L'adresse e-mail du participant est invalide.",
      };
    }
    rpcUpdates.participant_email = cleanEmail;
  }

  if (input.participantPhone !== undefined) {
    rpcUpdates.participant_phone = (input.participantPhone ?? "").trim() || null;
  }

  if (input.participantBirthDate !== undefined) {
    const cleanDate = (input.participantBirthDate ?? "").trim() || null;
    if (cleanDate !== null && !isValidIsoDateOnly(cleanDate)) {
      return {
        ok: false,
        code: "INVALID_BIRTH_DATE",
        error: "La date de naissance doit être au format AAAA-MM-JJ.",
      };
    }
    rpcUpdates.participant_birth_date = cleanDate;
  }

  if (Object.keys(rpcUpdates).length === 0) {
    return {
      ok: false,
      code: "INVALID_PAYLOAD",
      error: "Aucune modification autorisée n'a été fournie.",
    };
  }

  return { ok: true, rpcUpdates };
}

// ─────────────────────────────────────────────────────────────────────────────
// FORMATAGE & INDICATEURS DÉRIVÉS STRICTEMENT DES DONNÉES SUPABASE
// ─────────────────────────────────────────────────────────────────────────────

export function formatCentsToEuros(cents?: number | null): string {
  const safe = typeof cents === "number" && Number.isFinite(cents) ? cents : 0;
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: safe % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(safe / 100);
}

/**
 * Montant restant à régler pour une inscription individuelle,
 * strictement issu des colonnes `booking_status`, `payment_status`, `amount_cents`, `paid_amount_cents`.
 */
export function getRegistrationRemainingCents(
  reg: Pick<
    AdminEventRegistrationItem,
    "booking_status" | "payment_status" | "amount_cents" | "paid_amount_cents"
  >
): number {
  if (reg.booking_status !== "confirmed") return 0;
  if (reg.payment_status !== "pending") return 0;
  return Math.max(reg.amount_cents - reg.paid_amount_cents, 0);
}

/**
 * Construit les indicateurs métier (séparation stricte dossiers vs participants,
 * compteurs de paiements espèces/en ligne et garde anti-suppression définitive)
 * uniquement à partir des données retournées par `admin_get_event_registrations_overview`.
 */
export function buildAdminEventOverviewIndicators(
  raw: RawAdminOverviewRpcData
): AdminEventOverviewIndicators {
  const groups = Array.isArray(raw.groups) ? raw.groups : [];
  const registrations = Array.isArray(raw.registrations) ? raw.registrations : [];
  const summary = raw.summary;

  const groupStatsById: Record<string, AdminEventGroupComputedStats> = {};
  for (const g of groups) {
    groupStatsById[g.id] = {
      groupId: g.id,
      groupReference: g.group_reference,
      isGroupBooking: false,
      totalParticipantsCount: 0,
      confirmedParticipantsCount: 0,
      cancelledParticipantsCount: 0,
      expectedConfirmedCents: 0,
      paidCents: 0,
      remainingConfirmedCents: 0,
      toRefundCount: 0,
    };
  }

  let cashPaidCount = 0;
  let onlinePaidCount = 0;
  let pendingPaymentCount = 0;
  let freeNotApplicableCount = 0;

  for (const reg of registrations) {
    if (!groupStatsById[reg.registration_group_id]) {
      groupStatsById[reg.registration_group_id] = {
        groupId: reg.registration_group_id,
        groupReference: reg.group_reference,
        isGroupBooking: false,
        totalParticipantsCount: 0,
        confirmedParticipantsCount: 0,
        cancelledParticipantsCount: 0,
        expectedConfirmedCents: 0,
        paidCents: 0,
        remainingConfirmedCents: 0,
        toRefundCount: 0,
      };
    }

    const gs = groupStatsById[reg.registration_group_id];
    gs.totalParticipantsCount += 1;

    if (reg.booking_status === "confirmed") {
      gs.confirmedParticipantsCount += 1;
      gs.expectedConfirmedCents += reg.amount_cents;
      gs.remainingConfirmedCents += getRegistrationRemainingCents(reg);
    } else {
      gs.cancelledParticipantsCount += 1;
    }

    if (reg.payment_status === "paid") {
      gs.paidCents += reg.paid_amount_cents;
      if (reg.payment_method === "cash") {
        cashPaidCount += 1;
      } else {
        onlinePaidCount += 1;
      }
    } else if (reg.payment_status === "pending" && reg.booking_status === "confirmed") {
      pendingPaymentCount += 1;
    } else if (reg.payment_status === "not_applicable" && reg.booking_status === "confirmed") {
      freeNotApplicableCount += 1;
    }

    if (reg.refund_status === "to_refund") {
      gs.toRefundCount += 1;
    }
  }

  let activeGroupsCount = 0;
  let individualGroupsCount = 0;
  let multiParticipantGroupsCount = 0;

  for (const gs of Object.values(groupStatsById)) {
    gs.isGroupBooking = gs.totalParticipantsCount > 1;
    if (gs.confirmedParticipantsCount > 0) {
      activeGroupsCount += 1;
    }
    if (gs.isGroupBooking) {
      multiParticipantGroupsCount += 1;
    } else if (gs.totalParticipantsCount === 1) {
      individualGroupsCount += 1;
    }
  }

  const totalParticipantsCount = summary.total_registrations;
  const hasAnyRegistrations = totalParticipantsCount > 0 || groups.length > 0;
  const isEventCancelled =
    raw.event.status === "cancelled" || Boolean(raw.settings?.cancelled_at);

  return {
    totalGroupsCount: groups.length,
    activeGroupsCount,
    individualGroupsCount,
    multiParticipantGroupsCount,
    totalParticipantsCount,
    confirmedParticipantsCount: summary.confirmed_count,
    cancelledParticipantsCount: summary.cancelled_count,
    cashPaidCount,
    onlinePaidCount,
    pendingPaymentCount,
    freeNotApplicableCount,
    toRefundCount: summary.to_refund_count,
    refundedCount: summary.refunded_count,
    hasAnyRegistrations,
    canDeleteEventPermanently: !hasAnyRegistrations && !isEventCancelled,
    groupStatsById,
  };
}

export function mapRawAdminOverview(
  raw: RawAdminOverviewRpcData
): AdminEventRegistrationsOverview {
  return {
    event: raw.event,
    settings: raw.settings ? mapDbRegistrationSettingsRow(raw.settings) : null,
    summary: raw.summary,
    groups: Array.isArray(raw.groups) ? raw.groups : [],
    registrations: Array.isArray(raw.registrations) ? raw.registrations : [],
    paymentHistory: Array.isArray(raw.payment_history) ? raw.payment_history : [],
    cashRefunds: Array.isArray(raw.cash_refunds) ? raw.cash_refunds : [],
    indicators: buildAdminEventOverviewIndicators(raw),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// MAPPAGE EXHAUSTIF DES CODES D'ERREUR DES RPC ADMIN PHASE 2
// ─────────────────────────────────────────────────────────────────────────────

export function mapAdminEventRegistrationRpcError(
  code?: string | null,
  rawMessage?: string | null
): string {
  const cleanCode = (code || "").trim().toUpperCase();
  const msg = (rawMessage || "").trim();

  switch (cleanCode) {
    case "UNAUTHORIZED_ADMIN":
      return "Session administrateur invalide, expirée ou révoquée. Veuillez vous reconnecter.";
    case "SERVICE_ROLE_MISSING":
      return "Configuration serveur incomplète (SUPABASE_SERVICE_ROLE_KEY manquante).";
    case "EVENT_NOT_FOUND":
      return "Événement introuvable en base de données.";
    case "NOT_FOUND":
      return msg || "Inscription ou dossier introuvable.";
    case "EVENTS_SERVICE_DISABLED":
      return "Le module événements est actuellement désactivé dans les paramètres de service.";
    case "EVENT_NOT_PUBLISHED":
      return "L'événement doit être au statut « Publié » pour recevoir de nouvelles inscriptions.";
    case "EVENT_NOT_CONFIGURED":
      return "Configurez d'abord la capacité et les tarifs de l'événement avant d'ajouter un participant.";
    case "EVENT_CANCELLED":
    case "EVENT_ALREADY_CANCELLED":
    case "EVENT_CANCELLED_IMMUTABLE":
      return msg || "Cet événement est annulé et ne peut plus être modifié.";
    case "INSUFFICIENT_CAPACITY":
    case "EVENT_FULL":
      return msg || "La capacité maximale de cet événement est atteinte.";
    case "DUPLICATE_PARTICIPANT":
      return msg || "Un participant est déjà inscrit (confirmé) sur cet événement.";
    case "MEMBER_ALREADY_REGISTERED":
      return "Ce compte membre possède déjà une inscription confirmée sur cet événement.";
    case "MEMBER_NOT_FOUND":
    case "PARTICIPANT_ACCOUNT_NOT_FOUND":
    case "INVALID_BOOKER_ACCOUNT":
      return msg || "Compte membre introuvable ou supprimé.";
    case "REASSIGNMENT_FORBIDDEN":
      return (
        msg ||
        "Impossible de réassigner un compte déjà lié sur une inscription au tarif membre, payée, annulée ou remboursée."
      );
    case "EXTERNAL_REGISTRATION_DISABLED":
      return "Les inscriptions externes sont désactivées pour cet événement.";
    case "REASON_REQUIRED":
      return "Un motif d'au moins 3 caractères est obligatoire pour cette opération.";
    case "PAYMENT_NOT_APPLICABLE":
      return "Cette inscription est gratuite et ne requiert aucun encaissement.";
    case "CANNOT_PAY_CANCELLED":
      return "Impossible d'enregistrer un paiement sur une inscription annulée.";
    case "CANNOT_REVERT_PAYMENT":
      return "Impossible de repasser le paiement en attente sur une inscription annulée, à rembourser ou remboursée.";
    case "REFUND_REQUIRES_CANCELLED":
      return "Impossible de rembourser une inscription encore confirmée : annulez-la d'abord.";
    case "NOT_PAID":
      return "Aucun paiement encaissé en espèces à rembourser sur cette inscription.";
    case "ALREADY_REFUNDED":
      return "Cette inscription a déjà fait l'objet d'un remboursement intégral en espèces.";
    case "REFUND_STATUS_NOT_ELIGIBLE":
      return "Le remboursement exige le statut préalable « À rembourser ».";
    case "INVALID_ATTENDANCE":
      return "Statut de présence invalide.";
    case "INVALID_EMAIL":
      return "Adresse e-mail invalide.";
    case "INVALID_BIRTH_DATE":
      return "Format de date de naissance invalide (attendu : AAAA-MM-JJ).";
    case "INVALID_PARTICIPANTS_COUNT":
      return `Le nombre de participants doit être compris entre 1 et ${MAX_ADMIN_MANUAL_PARTICIPANTS}.`;
    case "INVALID_BOOKER":
    case "INVALID_PAYLOAD":
    case "INVALID_FORMAT":
    case "INVALID_PARTICIPANT_DATA":
      return msg || "Les données transmises sont incomplètes ou ont un format invalide.";
    default:
      return msg || "Une erreur est survenue lors de l'opération administrative.";
  }
}
