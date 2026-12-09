import {
  formatTimestamptzToParisInput,
  normalizeEventTimestamptz,
  parseParisInputToTimestamptz,
} from "@/lib/supabase/events";

export type EventCapacityMode = "unconfigured" | "limited" | "unlimited";

export type EligibleMemberTier = "premium_club" | "adult_monthly";

export const DEFAULT_MEMBER_ELIGIBLE_TIERS: EligibleMemberTier[] = [
  "premium_club",
  "adult_monthly",
];

export const DEFAULT_LOW_SPOTS_THRESHOLD = 5;
export const DEFAULT_CANCELLATION_DEADLINE_HOURS = 24;
export const DEFAULT_MAX_PARTICIPANTS_PER_BOOKING = 10;

export interface DbEventRegistrationSettingsRow {
  event_id: string;
  registration_enabled: boolean;
  capacity_mode: string;
  max_capacity: number | null;
  low_spots_threshold: number;
  member_price_cents: number | null;
  external_price_cents: number | null;
  allow_external_registration: boolean;
  member_eligible_tiers: string[] | null;
  member_eligible_plan_codes: string[] | null;
  registration_deadline: string | null;
  cancellation_deadline_hours: number;
  max_participants_per_booking: number;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface EventRegistrationSettings {
  eventId: string;
  registrationEnabled: boolean;
  capacityMode: EventCapacityMode;
  maxCapacity: number | null;
  lowSpotsThreshold: number;
  memberPriceCents: number | null;
  externalPriceCents: number | null;
  allowExternalRegistration: boolean;
  memberEligibleTiers: string[];
  memberEligiblePlanCodes: string[] | null;
  registrationDeadline: string | null;
  cancellationDeadlineHours: number;
  maxParticipantsPerBooking: number;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface EventRegistrationSettingsInput {
  registrationEnabled: boolean;
  capacityMode: EventCapacityMode;
  maxCapacity: number | null;
  lowSpotsThreshold: number;
  memberPriceCents: number | null;
  externalPriceCents: number | null;
  allowExternalRegistration: boolean;
  memberEligibleTiers: string[];
  memberEligiblePlanCodes: string[] | null;
  registrationDeadline: string | null;
  cancellationDeadlineHours: number;
  maxParticipantsPerBooking: number;
}

export interface EventRegistrationSettingsRpcPayload {
  registration_enabled: boolean;
  capacity_mode: EventCapacityMode;
  max_capacity: number | null;
  low_spots_threshold: number;
  member_price_cents: number | null;
  external_price_cents: number | null;
  allow_external_registration: boolean;
  member_eligible_tiers: string[];
  member_eligible_plan_codes: string[] | null;
  registration_deadline: string | null;
  cancellation_deadline_hours: number;
  max_participants_per_booking: number;
}

export interface AdminUpsertEventRegistrationSettingsRpcResponse {
  success: boolean;
  code: string;
  message: string;
  data?: {
    settings: DbEventRegistrationSettingsRow;
    confirmed_count: number;
  };
}

export interface EventSaveOperationReport {
  eventSaved: boolean;
  eventError?: string;
  registrationSettingsAttempted: boolean;
  registrationSettingsSaved: boolean;
  registrationSettingsErrorCode?: string;
  registrationSettingsError?: string;
}

export interface RegistrationSettingsValidationContext {
  targetStatus: "draft" | "published" | "completed" | "cancelled";
  targetStartsAt: string | null;
  confirmedCount?: number;
  existingCancelledAt?: string | null;
  nowMs?: number;
}

export type RegistrationSettingsValidationResult =
  | {
      ok: true;
      normalized: EventRegistrationSettingsInput;
      rpcPayload: EventRegistrationSettingsRpcPayload;
    }
  | {
      ok: false;
      code: string;
      error: string;
    };

export function createDefaultRegistrationSettingsInput(): EventRegistrationSettingsInput {
  return {
    registrationEnabled: false,
    capacityMode: "unconfigured",
    maxCapacity: null,
    lowSpotsThreshold: DEFAULT_LOW_SPOTS_THRESHOLD,
    memberPriceCents: null,
    externalPriceCents: null,
    allowExternalRegistration: true,
    memberEligibleTiers: [...DEFAULT_MEMBER_ELIGIBLE_TIERS],
    memberEligiblePlanCodes: null,
    registrationDeadline: null,
    cancellationDeadlineHours: DEFAULT_CANCELLATION_DEADLINE_HOURS,
    maxParticipantsPerBooking: DEFAULT_MAX_PARTICIPANTS_PER_BOOKING,
  };
}

export function mapDbRegistrationSettingsRow(
  row: DbEventRegistrationSettingsRow
): EventRegistrationSettings {
  const rawMode = (row.capacity_mode || "").toLowerCase();
  const capacityMode: EventCapacityMode =
    rawMode === "limited" || rawMode === "unlimited" ? rawMode : "unconfigured";

  const tiers =
    Array.isArray(row.member_eligible_tiers) && row.member_eligible_tiers.length > 0
      ? row.member_eligible_tiers.map((t) => String(t).trim()).filter(Boolean)
      : [...DEFAULT_MEMBER_ELIGIBLE_TIERS];

  const planCodes =
    Array.isArray(row.member_eligible_plan_codes) && row.member_eligible_plan_codes.length > 0
      ? row.member_eligible_plan_codes.map((c) => String(c).trim()).filter(Boolean)
      : null;

  return {
    eventId: row.event_id,
    registrationEnabled: Boolean(row.registration_enabled),
    capacityMode,
    maxCapacity: typeof row.max_capacity === "number" ? row.max_capacity : null,
    lowSpotsThreshold:
      typeof row.low_spots_threshold === "number"
        ? row.low_spots_threshold
        : DEFAULT_LOW_SPOTS_THRESHOLD,
    memberPriceCents:
      typeof row.member_price_cents === "number" ? row.member_price_cents : null,
    externalPriceCents:
      typeof row.external_price_cents === "number" ? row.external_price_cents : null,
    allowExternalRegistration: Boolean(row.allow_external_registration),
    memberEligibleTiers: tiers,
    memberEligiblePlanCodes: planCodes && planCodes.length > 0 ? planCodes : null,
    registrationDeadline: normalizeEventTimestamptz(row.registration_deadline),
    cancellationDeadlineHours:
      typeof row.cancellation_deadline_hours === "number"
        ? row.cancellation_deadline_hours
        : DEFAULT_CANCELLATION_DEADLINE_HOURS,
    maxParticipantsPerBooking:
      typeof row.max_participants_per_booking === "number"
        ? row.max_participants_per_booking
        : DEFAULT_MAX_PARTICIPANTS_PER_BOOKING,
    cancelledAt: normalizeEventTimestamptz(row.cancelled_at),
    cancellationReason: row.cancellation_reason || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function registrationSettingsToInput(
  settings?: EventRegistrationSettings | null
): EventRegistrationSettingsInput {
  if (!settings) {
    return createDefaultRegistrationSettingsInput();
  }
  return {
    registrationEnabled: settings.registrationEnabled,
    capacityMode: settings.capacityMode,
    maxCapacity: settings.capacityMode === "limited" ? settings.maxCapacity : null,
    lowSpotsThreshold: settings.lowSpotsThreshold,
    memberPriceCents: settings.memberPriceCents,
    externalPriceCents: settings.externalPriceCents,
    allowExternalRegistration: settings.allowExternalRegistration,
    memberEligibleTiers:
      settings.memberEligibleTiers.length > 0
        ? [...settings.memberEligibleTiers]
        : [...DEFAULT_MEMBER_ELIGIBLE_TIERS],
    memberEligiblePlanCodes: settings.memberEligiblePlanCodes
      ? [...settings.memberEligiblePlanCodes]
      : null,
    registrationDeadline: settings.registrationDeadline,
    cancellationDeadlineHours: settings.cancellationDeadlineHours,
    maxParticipantsPerBooking: settings.maxParticipantsPerBooking,
  };
}

export function centsToEurosInput(cents?: number | null): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) {
    return "";
  }
  const euros = cents / 100;
  return Number.isInteger(euros) ? String(euros) : euros.toFixed(2);
}

export function eurosInputToCents(
  raw: string
): { ok: true; cents: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim().replace(",", ".");
  if (!trimmed) {
    return { ok: true, cents: null };
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
    return {
      ok: false,
      error: "Le tarif doit être un nombre positif avec au maximum 2 décimales (ex. 45 ou 45,50).",
    };
  }
  const parsed = Number.parseFloat(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { ok: false, error: "Le tarif ne peut pas être négatif." };
  }
  return { ok: true, cents: Math.round(parsed * 100) };
}

export function parsePlanCodesInput(raw: string): string[] | null {
  const cleaned = raw
    .split(/[,\n;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  if (cleaned.length === 0) return null;
  return Array.from(new Set(cleaned));
}

export function formatPlanCodesInput(codes?: string[] | null): string {
  if (!codes || codes.length === 0) return "";
  return codes.join(", ");
}

export function formatRegistrationDeadlineToParisInput(value?: string | null): string {
  return formatTimestamptzToParisInput(value);
}

function normalizeStringArray(values?: string[] | null): string[] {
  if (!Array.isArray(values)) return [];
  return Array.from(new Set(values.map((v) => String(v).trim()).filter(Boolean)));
}

function arraysEqual(a: string[] | null, b: string[] | null): boolean {
  const listA = a ?? [];
  const listB = b ?? [];
  if (listA.length !== listB.length) return false;
  return listA.every((val, idx) => val === listB[idx]);
}

export function isDefaultUnconfiguredSettings(
  input: EventRegistrationSettingsInput
): boolean {
  const def = createDefaultRegistrationSettingsInput();
  const normalizedTiers = normalizeStringArray(input.memberEligibleTiers);
  const normalizedCodes = normalizeStringArray(input.memberEligiblePlanCodes);
  const normalizedDeadline = normalizeEventTimestamptz(input.registrationDeadline);

  return (
    input.registrationEnabled === def.registrationEnabled &&
    input.capacityMode === def.capacityMode &&
    input.maxCapacity === null &&
    input.lowSpotsThreshold === def.lowSpotsThreshold &&
    input.memberPriceCents === null &&
    input.externalPriceCents === null &&
    input.allowExternalRegistration === def.allowExternalRegistration &&
    arraysEqual(normalizedTiers, def.memberEligibleTiers) &&
    normalizedCodes.length === 0 &&
    normalizedDeadline === null &&
    input.cancellationDeadlineHours === def.cancellationDeadlineHours &&
    input.maxParticipantsPerBooking === def.maxParticipantsPerBooking
  );
}

export function areRegistrationSettingsEqual(
  existing: EventRegistrationSettings | null | undefined,
  candidate: EventRegistrationSettingsInput
): boolean {
  if (!existing) {
    return isDefaultUnconfiguredSettings(candidate);
  }

  const existingInput = registrationSettingsToInput(existing);
  const existingDeadline = normalizeEventTimestamptz(existingInput.registrationDeadline);
  const candidateDeadline = normalizeEventTimestamptz(candidate.registrationDeadline);

  return (
    existingInput.registrationEnabled === candidate.registrationEnabled &&
    existingInput.capacityMode === candidate.capacityMode &&
    (existingInput.capacityMode === "limited" ? existingInput.maxCapacity : null) ===
      (candidate.capacityMode === "limited" ? candidate.maxCapacity : null) &&
    existingInput.lowSpotsThreshold === candidate.lowSpotsThreshold &&
    existingInput.memberPriceCents === candidate.memberPriceCents &&
    existingInput.externalPriceCents === candidate.externalPriceCents &&
    existingInput.allowExternalRegistration === candidate.allowExternalRegistration &&
    arraysEqual(
      normalizeStringArray(existingInput.memberEligibleTiers),
      normalizeStringArray(candidate.memberEligibleTiers)
    ) &&
    arraysEqual(
      normalizeStringArray(existingInput.memberEligiblePlanCodes),
      normalizeStringArray(candidate.memberEligiblePlanCodes)
    ) &&
    existingDeadline === candidateDeadline &&
    existingInput.cancellationDeadlineHours === candidate.cancellationDeadlineHours &&
    existingInput.maxParticipantsPerBooking === candidate.maxParticipantsPerBooking
  );
}

export function validateEventRegistrationSettingsInput(
  input: EventRegistrationSettingsInput,
  ctx: RegistrationSettingsValidationContext
): RegistrationSettingsValidationResult {
  const nowMs = ctx.nowMs ?? Date.now();
  const confirmedCount = Math.max(0, Math.trunc(ctx.confirmedCount ?? 0));

  if (ctx.targetStatus === "cancelled" || ctx.existingCancelledAt) {
    return {
      ok: false,
      code: "EVENT_CANCELLED_IMMUTABLE",
      error: "Cet événement est annulé : ses paramètres d'inscription sont verrouillés.",
    };
  }

  if (
    input.capacityMode !== "unconfigured" &&
    input.capacityMode !== "limited" &&
    input.capacityMode !== "unlimited"
  ) {
    return {
      ok: false,
      code: "INVALID_SETTINGS_FORMAT",
      error: "Le mode de capacité sélectionné est invalide.",
    };
  }

  if (input.capacityMode === "unconfigured" && confirmedCount > 0) {
    return {
      ok: false,
      code: "CANNOT_UNCONFIGURE_WITH_REGISTRATIONS",
      error: `Impossible de repasser le mode de capacité à « Non configuré » : ${confirmedCount} inscription(s) confirmée(s) existent déjà.`,
    };
  }

  let resolvedMaxCapacity: number | null = null;
  if (input.capacityMode === "limited") {
    if (
      input.maxCapacity === null ||
      !Number.isInteger(input.maxCapacity) ||
      input.maxCapacity <= 0
    ) {
      return {
        ok: false,
        code: "INVALID_SETTINGS_FORMAT",
        error: "La capacité numérique maximale doit être un entier strictement supérieur à 0.",
      };
    }
    if (input.maxCapacity < confirmedCount) {
      return {
        ok: false,
        code: "CAPACITY_BELOW_CONFIRMED",
        error: `Impossible de fixer la capacité (${input.maxCapacity}) en dessous du nombre d'inscriptions déjà confirmées (${confirmedCount}).`,
      };
    }
    resolvedMaxCapacity = input.maxCapacity;
  }

  if (
    !Number.isInteger(input.lowSpotsThreshold) ||
    input.lowSpotsThreshold < 1 ||
    input.lowSpotsThreshold > 50
  ) {
    return {
      ok: false,
      code: "INVALID_SETTINGS_FORMAT",
      error: "Le seuil d'alerte « dernières places » doit être un entier compris entre 1 et 50.",
    };
  }

  if (
    !Number.isInteger(input.cancellationDeadlineHours) ||
    input.cancellationDeadlineHours < 0
  ) {
    return {
      ok: false,
      code: "INVALID_SETTINGS_FORMAT",
      error: "Le délai limite d'annulation (en heures) doit être un entier supérieur ou égal à 0.",
    };
  }

  if (
    !Number.isInteger(input.maxParticipantsPerBooking) ||
    input.maxParticipantsPerBooking < 1 ||
    input.maxParticipantsPerBooking > 20
  ) {
    return {
      ok: false,
      code: "INVALID_SETTINGS_FORMAT",
      error: "Le maximum de participants par dossier doit être compris entre 1 et 20.",
    };
  }

  if (
    input.memberPriceCents !== null &&
    (!Number.isInteger(input.memberPriceCents) || input.memberPriceCents < 0)
  ) {
    return {
      ok: false,
      code: "INVALID_SETTINGS_FORMAT",
      error: "Le tarif membre doit être un montant valide supérieur ou égal à 0 €.",
    };
  }

  if (
    input.externalPriceCents !== null &&
    (!Number.isInteger(input.externalPriceCents) || input.externalPriceCents < 0)
  ) {
    return {
      ok: false,
      code: "INVALID_SETTINGS_FORMAT",
      error: "Le tarif externe doit être un montant valide supérieur ou égal à 0 €.",
    };
  }

  const parsedDeadline = parseParisInputToTimestamptz(
    input.registrationDeadline,
    "La date limite d'inscription"
  );
  if (!parsedDeadline.ok) {
    return {
      ok: false,
      code: "INVALID_SETTINGS_FORMAT",
      error: parsedDeadline.error || "La date limite d'inscription est invalide.",
    };
  }

  const normalizedStartsAt = normalizeEventTimestamptz(ctx.targetStartsAt);
  if (parsedDeadline.iso && normalizedStartsAt) {
    if (new Date(parsedDeadline.iso).getTime() > new Date(normalizedStartsAt).getTime()) {
      return {
        ok: false,
        code: "INVALID_REGISTRATION_DEADLINE",
        error:
          "La date limite d'inscription ne peut pas être postérieure à la date de début réelle de l'événement.",
      };
    }
  }

  if (input.registrationEnabled) {
    if (ctx.targetStatus !== "published") {
      return {
        ok: false,
        code: "REGISTRATION_REQUIRES_PUBLISHED",
        error:
          "Impossible d'activer les inscriptions en ligne : l'événement doit être au statut « Publié ».",
      };
    }

    if (!normalizedStartsAt) {
      return {
        ok: false,
        code: "REGISTRATION_REQUIRES_STARTS_AT",
        error:
          "Impossible d'activer les inscriptions en ligne sans date et heure de début réelles (starts_at).",
      };
    }

    if (new Date(normalizedStartsAt).getTime() <= nowMs) {
      return {
        ok: false,
        code: "REGISTRATION_STARTS_AT_IN_PAST",
        error:
          "Impossible d'activer les inscriptions en ligne : la date réelle de début de l'événement est déjà passée.",
      };
    }

    if (input.capacityMode === "unconfigured") {
      return {
        ok: false,
        code: "REGISTRATION_REQUIRES_CAPACITY_MODE",
        error:
          "Sélectionnez un mode de capacité (limitée ou illimitée) avant d'ouvrir les inscriptions.",
      };
    }

    if (input.memberPriceCents === null) {
      return {
        ok: false,
        code: "REGISTRATION_REQUIRES_MEMBER_PRICE",
        error:
          "Renseignez le tarif membre (0 € pour gratuit) avant d'ouvrir les inscriptions.",
      };
    }

    if (input.allowExternalRegistration && input.externalPriceCents === null) {
      return {
        ok: false,
        code: "REGISTRATION_REQUIRES_EXTERNAL_PRICE",
        error:
          "Renseignez le tarif externe (ou désactivez les inscriptions externes) avant d'ouvrir les inscriptions.",
      };
    }
  }

  const eligibleTiers = normalizeStringArray(input.memberEligibleTiers);
  const eligiblePlanCodes = normalizeStringArray(input.memberEligiblePlanCodes);

  const normalized: EventRegistrationSettingsInput = {
    registrationEnabled: Boolean(input.registrationEnabled),
    capacityMode: input.capacityMode,
    maxCapacity: resolvedMaxCapacity,
    lowSpotsThreshold: input.lowSpotsThreshold,
    memberPriceCents: input.memberPriceCents,
    externalPriceCents: input.externalPriceCents,
    allowExternalRegistration: Boolean(input.allowExternalRegistration),
    memberEligibleTiers: eligibleTiers,
    memberEligiblePlanCodes: eligiblePlanCodes.length > 0 ? eligiblePlanCodes : null,
    registrationDeadline: parsedDeadline.iso,
    cancellationDeadlineHours: input.cancellationDeadlineHours,
    maxParticipantsPerBooking: input.maxParticipantsPerBooking,
  };

  return {
    ok: true,
    normalized,
    rpcPayload: {
      registration_enabled: normalized.registrationEnabled,
      capacity_mode: normalized.capacityMode,
      max_capacity: normalized.maxCapacity,
      low_spots_threshold: normalized.lowSpotsThreshold,
      member_price_cents: normalized.memberPriceCents,
      external_price_cents: normalized.externalPriceCents,
      allow_external_registration: normalized.allowExternalRegistration,
      member_eligible_tiers: normalized.memberEligibleTiers,
      member_eligible_plan_codes: normalized.memberEligiblePlanCodes,
      registration_deadline: normalized.registrationDeadline,
      cancellation_deadline_hours: normalized.cancellationDeadlineHours,
      max_participants_per_booking: normalized.maxParticipantsPerBooking,
    },
  };
}

export function mapRegistrationSettingsRpcError(
  code?: string | null,
  rawMessage?: string | null
): string {
  const cleanCode = (code || "").trim().toUpperCase();
  const msg = (rawMessage || "").trim();

  switch (cleanCode) {
    case "UNAUTHORIZED_ADMIN":
      return "Session administrateur invalide ou expirée. Veuillez vous reconnecter.";
    case "EVENT_NOT_FOUND":
      return "Événement introuvable en base de données. Veuillez actualiser la page.";
    case "EVENT_CANCELLED_IMMUTABLE":
      return "Cet événement est annulé : ses paramètres d'inscription sont définitivement verrouillés.";
    case "CAPACITY_BELOW_CONFIRMED":
      return (
        msg ||
        "Impossible de réduire la capacité maximale en dessous du nombre d'inscriptions déjà confirmées."
      );
    case "CANNOT_UNCONFIGURE_WITH_REGISTRATIONS":
      return (
        msg ||
        "Impossible de repasser le mode de capacité à « Non configuré » tant que des inscriptions confirmées existent."
      );
    case "INVALID_PAYLOAD":
    case "INVALID_SETTINGS_FORMAT":
      return msg || "Un ou plusieurs paramètres d'inscription ont un format invalide.";
    case "SERVICE_ROLE_MISSING":
      return "Configuration serveur incomplète (SUPABASE_SERVICE_ROLE_KEY manquante) pour enregistrer les paramètres d'inscription.";
    case "SETTINGS_INVALID": {
      if (msg.includes("chk_event_reg_settings_ready")) {
        return "Pour ouvrir les inscriptions, configurez la capacité, le tarif membre et (si autorisé) le tarif externe.";
      }
      if (msg.includes("starts_at")) {
        return "Impossible d'activer les inscriptions sans date de début réelle (starts_at) définie.";
      }
      if (msg.includes("date limite")) {
        return "La date limite d'inscription ne peut pas être postérieure au début de l'événement.";
      }
      if (msg.includes("chk_event_reg_settings_capacity_mode")) {
        return "Incohérence entre le mode de capacité et la capacité numérique maximale.";
      }
      if (msg.includes("chk_event_reg_settings_deadlines_and_limits")) {
        return "Vérifiez les bornes du délai d'annulation (>= 0), du seuil dernières places (1–50) et du maximum par dossier (1–20).";
      }
      return msg || "Les paramètres d'inscription ne respectent pas les règles métier.";
    }
    default:
      return msg || "Erreur lors de l'enregistrement des paramètres d'inscription.";
  }
}
