import { SupabaseClient } from "@supabase/supabase-js";
import { clubEvents, type ClubEvent, type EventCategory, type EventStatus } from "@/data/events";
import {
  mapDbRegistrationSettingsRow,
  type DbEventRegistrationSettingsRow,
  type EventRegistrationSettings,
} from "@/lib/supabase/event-registration-settings";

export type { ClubEvent, EventCategory, EventStatus };

export const EVENT_TIMEZONE = "Europe/Paris";

const PARIS_DATETIME_LOCAL_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
const EXPLICIT_TZ_REGEX = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i;

export interface EventDateParseResult {
  ok: boolean;
  iso: string | null;
  error?: string;
}

export interface AdminEventScheduleSummary {
  hasRealStartDate: boolean;
  hasRealEndDate: boolean;
  startsAtParisInput: string;
  endsAtParisInput: string;
  startsAtParisFormatted: string | null;
  endsAtParisFormatted: string | null;
}

export interface AdminEventsLoadResult {
  events: ClubEvent[];
  isFallback: boolean;
  error?: string;
}

export interface DbEventRow {
  id: string;
  title: string;
  slug: string;
  category: string;
  category_label: string;
  status: string;
  is_featured: boolean;
  date_display?: string | null;
  time_display?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  location?: string | null;
  coach?: string | null;
  price?: string | null;
  spots?: string | null;
  description?: string | null;
  highlights?: string[] | null;
  registration_url?: string | null;
  image_url?: string | null;
  created_at?: string;
  updated_at?: string;
}

function getTimeZoneParts(
  date: Date,
  timeZone: string = EVENT_TIMEZONE
): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(date);
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== "literal") {
      map[part.type] = Number.parseInt(part.value, 10);
    }
  }

  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
    second: map.second,
  };
}

function getParisOffsetMs(utcMs: number): number {
  const parts = getTimeZoneParts(new Date(utcMs), EVENT_TIMEZONE);
  const asUtcMs = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
  return asUtcMs - utcMs;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Normalise une chaîne TIMESTAMPTZ issue de PostgreSQL / ISO-8601 en ISO UTC canonique,
 * ou retourne null si la valeur est absente ou invalide.
 */
export function normalizeEventTimestamptz(value?: string | null): string | null {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

/**
 * Convertit un TIMESTAMPTZ (ISO/PostgreSQL) vers la valeur d'un champ
 * `<input type="datetime-local">` exprimée en heure locale Europe/Paris (`YYYY-MM-DDTHH:mm`).
 */
export function formatTimestamptzToParisInput(value?: string | null): string {
  const normalized = normalizeEventTimestamptz(value);
  if (!normalized) return "";

  const parts = getTimeZoneParts(new Date(normalized), EVENT_TIMEZONE);
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}T${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

/**
 * Convertit une saisie `<input type="datetime-local">` (interprétée en heure Europe/Paris)
 * ou une chaîne ISO avec fuseau explicite en TIMESTAMPTZ UTC ISO-8601 pour PostgreSQL.
 *
 * - Gère automatiquement les changements d'heure CET (+01:00) / CEST (+02:00).
 * - Rejette les dates calendaires impossibles (ex: 31 février) et les heures inexistantes
 *   lors du passage à l'heure d'été en France.
 */
export function parseParisInputToTimestamptz(
  value?: string | null,
  fieldLabel: string = "La date"
): EventDateParseResult {
  if (value === null || value === undefined) {
    return { ok: true, iso: null };
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return { ok: true, iso: null };
  }

  // Cas 1 : chaîne déjà dotée d'un fuseau explicite (ex: ISO UTC envoyé depuis le client)
  if (EXPLICIT_TZ_REGEX.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      return {
        ok: false,
        iso: null,
        error: `${fieldLabel} n'est pas une date/heure valide.`,
      };
    }
    return { ok: true, iso: parsed.toISOString() };
  }

  // Cas 2 : saisie murale `YYYY-MM-DDTHH:mm` (ou `:ss`) en heure Europe/Paris
  const match = trimmed.match(PARIS_DATETIME_LOCAL_REGEX);
  if (!match) {
    return {
      ok: false,
      iso: null,
      error: `${fieldLabel} doit être au format date/heure valide (Europe/Paris).`,
    };
  }

  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  const hour = Number.parseInt(match[4], 10);
  const minute = Number.parseInt(match[5], 10);
  const second = match[6] ? Number.parseInt(match[6], 10) : 0;

  // Vérification calendaire stricte (rejette 2026-02-31, 25:00, etc.)
  const checkUtc = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    checkUtc.getUTCFullYear() !== year ||
    checkUtc.getUTCMonth() !== month - 1 ||
    checkUtc.getUTCDate() !== day ||
    checkUtc.getUTCHours() !== hour ||
    checkUtc.getUTCMinutes() !== minute ||
    checkUtc.getUTCSeconds() !== second
  ) {
    return {
      ok: false,
      iso: null,
      error: `${fieldLabel} correspond à une date ou heure inexistante.`,
    };
  }

  const targetWallUtcMs = checkUtc.getTime();
  // Résolution en 2 passes pour gérer exactement la frontière CET/CEST
  const pass1UtcMs = targetWallUtcMs - getParisOffsetMs(targetWallUtcMs);
  const resolvedUtcMs = targetWallUtcMs - getParisOffsetMs(pass1UtcMs);

  // Vérification aller-retour : détecte une heure inexistante lors du passage à l'heure d'été
  const roundTrip = getTimeZoneParts(new Date(resolvedUtcMs), EVENT_TIMEZONE);
  if (
    roundTrip.year !== year ||
    roundTrip.month !== month ||
    roundTrip.day !== day ||
    roundTrip.hour !== hour ||
    roundTrip.minute !== minute
  ) {
    return {
      ok: false,
      iso: null,
      error: `${fieldLabel} tombe sur une heure inexistante lors du passage à l'heure d'été (Europe/Paris).`,
    };
  }

  return { ok: true, iso: new Date(resolvedUtcMs).toISOString() };
}

/**
 * Valide et normalise la paire (startsAt, endsAt) en TIMESTAMPTZ Europe/Paris -> UTC ISO.
 * - Autorise NULL/NULL (compatibilité événements existants ou brouillons).
 * - Interdit endsAt sans startsAt.
 * - Exige endsAt strictement postérieure à startsAt.
 */
export function validateEventScheduleDates(
  rawStartsAt?: string | null,
  rawEndsAt?: string | null
): { ok: true; startsAt: string | null; endsAt: string | null } | { ok: false; error: string } {
  const parsedStart = parseParisInputToTimestamptz(rawStartsAt, "La date et l'heure de début");
  if (!parsedStart.ok) {
    return { ok: false, error: parsedStart.error || "Date de début invalide." };
  }

  const parsedEnd = parseParisInputToTimestamptz(rawEndsAt, "La date et l'heure de fin");
  if (!parsedEnd.ok) {
    return { ok: false, error: parsedEnd.error || "Date de fin invalide." };
  }

  if (parsedEnd.iso && !parsedStart.iso) {
    return {
      ok: false,
      error: "Veuillez renseigner la date et l'heure de début avant de définir une date de fin.",
    };
  }

  if (parsedStart.iso && parsedEnd.iso) {
    if (new Date(parsedEnd.iso).getTime() <= new Date(parsedStart.iso).getTime()) {
      return {
        ok: false,
        error: "La date et l'heure de fin doivent être postérieures à la date et l'heure de début.",
      };
    }
  }

  return {
    ok: true,
    startsAt: parsedStart.iso,
    endsAt: parsedEnd.iso,
  };
}

/**
 * Formate une date TIMESTAMPTZ en libellé lisible français (fuseau Europe/Paris),
 * ex : "Samedi 18 avril 2026".
 */
export function formatEventParisDateDisplay(value?: string | null): string {
  const normalized = normalizeEventTimestamptz(value);
  if (!normalized) return "";

  try {
    const formatted = new Intl.DateTimeFormat("fr-FR", {
      timeZone: EVENT_TIMEZONE,
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date(normalized));
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  } catch {
    return normalized;
  }
}

/**
 * Formate une plage horaire TIMESTAMPTZ en heure locale Europe/Paris,
 * ex : "14:00 – 17:30" ou "14:00".
 */
export function formatEventParisTimeDisplay(
  startsAt?: string | null,
  endsAt?: string | null
): string {
  const normalizedStart = normalizeEventTimestamptz(startsAt);
  if (!normalizedStart) return "";

  try {
    const timeFmt = new Intl.DateTimeFormat("fr-FR", {
      timeZone: EVENT_TIMEZONE,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const startH = timeFmt.format(new Date(normalizedStart));
    const normalizedEnd = normalizeEventTimestamptz(endsAt);
    if (normalizedEnd) {
      const endH = timeFmt.format(new Date(normalizedEnd));
      return `${startH} – ${endH}`;
    }
    return startH;
  } catch {
    return "";
  }
}

/**
 * Formate un TIMESTAMPTZ complet en affichage court admin Europe/Paris,
 * ex : "18/04/2026 à 14:00".
 */
export function formatEventParisDateTimeShort(value?: string | null): string | null {
  const normalized = normalizeEventTimestamptz(value);
  if (!normalized) return null;

  try {
    const d = new Date(normalized);
    const datePart = new Intl.DateTimeFormat("fr-FR", {
      timeZone: EVENT_TIMEZONE,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(d);
    const timePart = new Intl.DateTimeFormat("fr-FR", {
      timeZone: EVENT_TIMEZONE,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(d);
    return `${datePart} à ${timePart}`;
  } catch {
    return normalized;
  }
}

/**
 * Prépare le résumé structuré des dates réelles d'un événement (prêt pour
 * l'éditeur admin et la future section de paramètres d'inscription).
 */
export function buildAdminEventScheduleSummary(
  startsAt?: string | null,
  endsAt?: string | null
): AdminEventScheduleSummary {
  const normalizedStart = normalizeEventTimestamptz(startsAt);
  const normalizedEnd = normalizeEventTimestamptz(endsAt);

  return {
    hasRealStartDate: Boolean(normalizedStart),
    hasRealEndDate: Boolean(normalizedEnd),
    startsAtParisInput: formatTimestamptzToParisInput(normalizedStart),
    endsAtParisInput: formatTimestamptzToParisInput(normalizedEnd),
    startsAtParisFormatted: formatEventParisDateTimeShort(normalizedStart),
    endsAtParisFormatted: formatEventParisDateTimeShort(normalizedEnd),
  };
}

/**
 * Mappe une ligne brute PostgreSQL vers l'interface ClubEvent
 */
export function mapDbEventToClubEvent(row: DbEventRow): ClubEvent {
  const normalizedStartsAt = normalizeEventTimestamptz(row.starts_at);
  const normalizedEndsAt = normalizeEventTimestamptz(row.ends_at);

  // Déduire date et heure lisibles en Europe/Paris si starts_at est renseigné et pas date_display/time_display
  const displayDate = row.date_display || formatEventParisDateDisplay(normalizedStartsAt);
  const displayTime =
    row.time_display || formatEventParisTimeDisplay(normalizedStartsAt, normalizedEndsAt);

  // Normalisation du statut (alignée strictement sur l'enum PostgreSQL public.event_status)
  let mappedStatus: EventStatus = "published";
  const rawStatus = (row.status || "").toLowerCase();
  if (rawStatus === "draft") mappedStatus = "draft";
  else if (rawStatus === "completed" || rawStatus === "passe") mappedStatus = "completed";
  else if (rawStatus === "cancelled") mappedStatus = "cancelled";
  else mappedStatus = "published";

  // Normalisation de la catégorie
  let mappedCat: EventCategory = "stage";
  const rawCat = (row.category || "").toLowerCase();
  if (rawCat === "camp") mappedCat = "camp";
  else if (rawCat === "special") mappedCat = "special";
  else if (rawCat === "passe" || mappedStatus === "completed") mappedCat = "passe";
  else mappedCat = "stage";

  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    category: mappedCat,
    categoryLabel: row.category_label || (mappedCat === "camp" ? "Camp Intensif" : "Stage Technique"),
    status: mappedStatus,
    isFeatured: Boolean(row.is_featured),
    date: displayDate || "Date à venir",
    time: displayTime || "Horaires à venir",
    startsAt: normalizedStartsAt,
    endsAt: normalizedEndsAt,
    location: row.location || "Striking Camp Marseille (13010)",
    coach: row.coach || "Mahfoud Mohamed",
    price: row.price || "Sur réservation",
    spots: row.spots || undefined,
    description: row.description || "",
    highlights: Array.isArray(row.highlights) ? row.highlights : [],
    registrationUrl: row.registration_url || "/connexion",
    imageUrl: row.image_url || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Charge l'ensemble des événements côté serveur pour `/admin/evenements`
 * en sélectionnant explicitement les dates réelles TIMESTAMPTZ (`starts_at`, `ends_at`)
 * ainsi que les champs éditoriaux. Prépare l'intégration future des paramètres d'inscription
 * sans appeler encore les RPC d'inscription.
 */
export async function getAdminEventsWithRealDates(
  supabase: SupabaseClient
): Promise<AdminEventsLoadResult> {
  try {
    const { data, error } = await supabase
      .from("events")
      .select(
        "id, title, slug, category, category_label, status, is_featured, date_display, time_display, starts_at, ends_at, location, coach, price, spots, description, highlights, registration_url, image_url, created_at, updated_at"
      )
      .order("created_at", { ascending: false });

    if (error) {
      console.warn("[getAdminEventsWithRealDates] Repli sur clubEvents statiques :", error.message);
      return {
        events: clubEvents.map((evt) => ({
          ...evt,
          startsAt: normalizeEventTimestamptz(evt.startsAt),
          endsAt: normalizeEventTimestamptz(evt.endsAt),
        })),
        isFallback: true,
        error: error.message,
      };
    }

    if (!data || data.length === 0) {
      return {
        events: clubEvents.map((evt) => ({
          ...evt,
          startsAt: normalizeEventTimestamptz(evt.startsAt),
          endsAt: normalizeEventTimestamptz(evt.endsAt),
        })),
        isFallback: true,
      };
    }

    return {
      events: (data as DbEventRow[]).map(mapDbEventToClubEvent),
      isFallback: false,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erreur de chargement des événements.";
    console.warn("[getAdminEventsWithRealDates] Exception, repli sur clubEvents :", err);
    return {
      events: clubEvents.map((evt) => ({
        ...evt,
        startsAt: normalizeEventTimestamptz(evt.startsAt),
        endsAt: normalizeEventTimestamptz(evt.endsAt),
      })),
      isFallback: true,
      error: message,
    };
  }
}

const EVENT_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Enrichit les événements admin avec leurs paramètres d'inscription
 * (`event_registration_settings`) et le nombre d'inscriptions confirmées
 * (`event_registrations` où `booking_status = 'confirmed'`).
 * Doit recevoir exclusivement un client serveur `createAdminClient()` (service_role).
 */
export async function attachAdminEventRegistrationData(
  adminSupabase: SupabaseClient,
  events: ClubEvent[]
): Promise<{ events: ClubEvent[]; error?: string }> {
  const uuidEventIds = events
    .map((evt) => evt.id)
    .filter((id) => EVENT_UUID_REGEX.test(id));

  if (uuidEventIds.length === 0) {
    return {
      events: events.map((evt) => ({
        ...evt,
        registrationSettings: evt.registrationSettings ?? null,
        confirmedRegistrationsCount: evt.confirmedRegistrationsCount ?? 0,
      })),
    };
  }

  try {
    const [settingsRes, confirmedRegsRes] = await Promise.all([
      adminSupabase
        .from("event_registration_settings")
        .select(
          "event_id, registration_enabled, capacity_mode, max_capacity, low_spots_threshold, member_price_cents, external_price_cents, allow_external_registration, member_eligible_tiers, member_eligible_plan_codes, registration_deadline, cancellation_deadline_hours, max_participants_per_booking, cancelled_at, cancellation_reason, created_at, updated_at"
        )
        .in("event_id", uuidEventIds),
      adminSupabase
        .from("event_registrations")
        .select("event_id")
        .eq("booking_status", "confirmed")
        .in("event_id", uuidEventIds),
    ]);

    const errors: string[] = [];
    const settingsByEventId = new Map<string, EventRegistrationSettings>();
    const confirmedCountByEventId = new Map<string, number>();

    if (settingsRes.error) {
      errors.push(settingsRes.error.message);
      console.warn(
        "[attachAdminEventRegistrationData] Erreur lecture event_registration_settings :",
        settingsRes.error.message
      );
    } else if (Array.isArray(settingsRes.data)) {
      for (const row of settingsRes.data as DbEventRegistrationSettingsRow[]) {
        settingsByEventId.set(row.event_id, mapDbRegistrationSettingsRow(row));
      }
    }

    if (confirmedRegsRes.error) {
      errors.push(confirmedRegsRes.error.message);
      console.warn(
        "[attachAdminEventRegistrationData] Erreur lecture event_registrations :",
        confirmedRegsRes.error.message
      );
    } else if (Array.isArray(confirmedRegsRes.data)) {
      for (const row of confirmedRegsRes.data as { event_id: string }[]) {
        confirmedCountByEventId.set(
          row.event_id,
          (confirmedCountByEventId.get(row.event_id) ?? 0) + 1
        );
      }
    }

    return {
      events: events.map((evt) => ({
        ...evt,
        registrationSettings: settingsByEventId.get(evt.id) ?? null,
        confirmedRegistrationsCount: confirmedCountByEventId.get(evt.id) ?? 0,
      })),
      error: errors.length > 0 ? errors.join(" | ") : undefined,
    };
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Erreur lors du chargement des paramètres d'inscription.";
    console.warn("[attachAdminEventRegistrationData] Exception :", err);
    return {
      events: events.map((evt) => ({
        ...evt,
        registrationSettings: evt.registrationSettings ?? null,
        confirmedRegistrationsCount: evt.confirmedRegistrationsCount ?? 0,
      })),
      error: message,
    };
  }
}

/**
 * Récupère tous les événements publiés pour le site public
 * Avec résilience totale : fallback gracieux sur les données statiques si Supabase n'est pas encore migré
 */
export async function getPublicEvents(supabase?: SupabaseClient): Promise<ClubEvent[]> {
  try {
    if (!supabase) {
      return clubEvents;
    }

    const { data, error } = await supabase
      .from("events")
      .select("*")
      .in("status", ["published", "completed"])
      .order("is_featured", { ascending: false })
      .order("starts_at", { ascending: true, nullsFirst: false });

    if (error) {
      console.warn("[getPublicEvents] Fallback sur clubEvents statiques :", error.message);
      return clubEvents;
    }

    if (!data || data.length === 0) {
      return clubEvents;
    }

    return (data as DbEventRow[]).map(mapDbEventToClubEvent);
  } catch (err) {
    console.warn("[getPublicEvents] Exception, fallback sur clubEvents :", err);
    return clubEvents;
  }
}
