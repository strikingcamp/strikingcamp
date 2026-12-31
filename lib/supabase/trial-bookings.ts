import { SupabaseClient } from "@supabase/supabase-js";
import { formatToParisDate, formatToParisTime } from "@/lib/supabase/admin";

export interface TrialBookingPayload {
  classSessionId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  consentContact: boolean;
  honeypot?: string;
}

export interface TrialBookingResult {
  success: boolean;
  bookingId?: string;
  discipline?: string;
  startsAt?: string;
  endsAt?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  message?: string;
  error?: string;
}

export interface TrialSessionOption {
  id: string;
  discipline: string;
  type: "small_group" | "private";
  level?: string | null;
  starts_at: string;
  ends_at?: string | null;
  dayName: string;
  dateStr: string;
  dateFormatted: string;
  timeFormatted: string;
  placesAvailable: number;
  maxCapacity: number;
  isAvailable: boolean;
}

export interface TrialDisciplineOption {
  name: string;
  description?: string;
  availableCount: number;
  scheduleSummary: string | null;
}

const COMMERCIAL_TRIAL_DISCIPLINE_ORDER = [
  "Kick Boxing",
  "Boxe Thaï",
  "Boxe Anglaise",
  "Lady Striking",
] as const;

export type CommercialTrialDiscipline = (typeof COMMERCIAL_TRIAL_DISCIPLINE_ORDER)[number];

/**
 * Normalise le nom brut d'une discipline stockée dans `class_sessions` vers
 * l'une des 4 disciplines commerciales éligibles aux cours d'essai.
 * Retourne `null` pour toute discipline non éligible (ex: Kid Boxing, Boxing Bag, KB Shred, Striking).
 */
export function normalizeTrialDisciplineName(
  raw: string | null | undefined
): CommercialTrialDiscipline | null {
  const clean = (raw || "").trim().toLowerCase();
  if (!clean) return null;
  if (clean === "kick boxing" || clean === "kickboxing" || clean === "kick-boxing") {
    return "Kick Boxing";
  }
  if (clean === "boxe thaï" || clean === "boxe thai" || clean === "muay thaï" || clean === "muay thai") {
    return "Boxe Thaï";
  }
  if (clean === "boxe anglaise" || clean === "boxing") {
    return "Boxe Anglaise";
  }
  if (clean === "lady striking") {
    return "Lady Striking";
  }
  return null;
}

/**
 * Regroupe dynamiquement les séances d'essai disponibles par discipline commerciale
 * et synthétise les jours/horaires réellement configurés dans Supabase.
 */
export function groupTrialSessionsByDiscipline(
  sessions: TrialSessionOption[]
): Record<CommercialTrialDiscipline, { availableCount: number; scheduleSummary: string | null; sessions: TrialSessionOption[] }> {
  const map: Record<
    CommercialTrialDiscipline,
    { availableCount: number; scheduleSummary: string | null; sessions: TrialSessionOption[] }
  > = {
    "Kick Boxing": { availableCount: 0, scheduleSummary: null, sessions: [] },
    "Boxe Thaï": { availableCount: 0, scheduleSummary: null, sessions: [] },
    "Boxe Anglaise": { availableCount: 0, scheduleSummary: null, sessions: [] },
    "Lady Striking": { availableCount: 0, scheduleSummary: null, sessions: [] },
  };

  for (const s of sessions) {
    if (!s.isAvailable || s.placesAvailable <= 0) continue;
    const norm = normalizeTrialDisciplineName(s.discipline);
    if (!norm) continue;
    map[norm].sessions.push(s);
    map[norm].availableCount += 1;
  }

  for (const disc of COMMERCIAL_TRIAL_DISCIPLINE_ORDER) {
    const list = map[disc].sessions;
    if (list.length === 0) continue;
    const uniqueSlots: string[] = [];
    for (const s of list) {
      const startOnly = (s.timeFormatted.split("→")[0] || s.timeFormatted).trim();
      const label = `${s.dayName} ${startOnly}`;
      if (!uniqueSlots.includes(label)) {
        uniqueSlots.push(label);
      }
    }
    map[disc].scheduleSummary = uniqueSlots.slice(0, 3).join(" · ");
  }

  return map;
}

/**
 * Vérifie si le service Small Group est actif dans public.service_settings.
 * Source unique de vérité pour la disponibilité du Small Group.
 */
export async function isSmallGroupServiceActive(
  supabase: SupabaseClient
): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from("service_settings")
      .select("is_active")
      .eq("service_key", "small_group")
      .maybeSingle();

    if (error || !data) {
      return false;
    }

    return Boolean(data.is_active);
  } catch (err) {
    console.error("[isSmallGroupServiceActive] Erreur lecture service_settings :", err);
    return false;
  }
}

/**
 * Vérifie si le service Cours Privés est actif dans public.service_settings.
 */
export async function isPrivateServiceActive(
  supabase: SupabaseClient
): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from("service_settings")
      .select("is_active")
      .eq("service_key", "private")
      .maybeSingle();

    if (error || !data) {
      return true; // Actif par défaut si non spécifié
    }

    return Boolean(data.is_active);
  } catch (err) {
    console.error("[isPrivateServiceActive] Erreur lecture service_settings :", err);
    return true;
  }
}

/**
 * Récupère dynamiquement l'ensemble des créneaux réels futurs éligibles aux cours d'essai.
 * - Source unique de vérité : `public.class_sessions` (géré par l'administrateur).
 * - Aucun jour ni horaire n'est codé en dur.
 * - Filtre strict : futures (`starts_at > NOW()` et non terminées), actives (`is_active = true`),
 *   `type = 'small_group'`, disciplines commerciales éligibles (Kick Boxing, Boxe Thaï, Boxe Anglaise, Lady Striking),
 *   et places restantes > 0.
 * - Calcule les places restantes réelles (`max_capacity` de la séance - bookings confirmés - trial_bookings confirmés).
 * - Utilise strictement le fuseau Europe/Paris pour le formatage.
 */
export async function getAvailableTrialSessions(
  supabase: SupabaseClient
): Promise<TrialSessionOption[]> {
  try {
    const now = new Date();
    const nowIso = now.toISOString();

    // 0. Vérification du statut du service Small Group dans service_settings
    const smallGroupActive = await isSmallGroupServiceActive(supabase);
    if (!smallGroupActive) {
      return [];
    }

    // 1. Récupération dynamique des séances futures actives de type small_group
    const { data: sessions, error: sessionsErr } = await supabase
      .from("class_sessions")
      .select("id, discipline, type, level, starts_at, ends_at, max_capacity, is_active")
      .eq("type", "small_group")
      .eq("is_active", true)
      .gt("starts_at", nowIso)
      .order("starts_at", { ascending: true })
      .limit(200);

    if (sessionsErr || !sessions) {
      console.error("[getAvailableTrialSessions] Erreur lecture class_sessions :", sessionsErr);
      return [];
    }

    if (sessions.length === 0) {
      return [];
    }

    // 2. Filtrage dynamique par discipline commerciale autorisée & séance non terminée
    //    (aucun jour ni horaire prédéfini en dur)
    const trialSessions = sessions.filter((s) => {
      if (s.ends_at && new Date(s.ends_at).getTime() <= now.getTime()) {
        return false;
      }
      return normalizeTrialDisciplineName(s.discipline) !== null;
    });

    if (trialSessions.length === 0) {
      return [];
    }

    const sessionIds = trialSessions.map((s) => s.id);

    // 3. Récupération des réservations membres confirmées
    const { data: memberBookings } = await supabase
      .from("bookings")
      .select("id, class_session_id")
      .in("class_session_id", sessionIds)
      .eq("status", "confirmed");

    const memberCounts = new Map<string, number>();
    for (const b of memberBookings || []) {
      if (b.class_session_id) {
        memberCounts.set(b.class_session_id, (memberCounts.get(b.class_session_id) || 0) + 1);
      }
    }

    // 4. Récupération des réservations d'essai confirmées
    const { data: trialBookings } = await supabase
      .from("trial_bookings")
      .select("id, class_session_id")
      .in("class_session_id", sessionIds)
      .eq("status", "confirmed");

    const trialCounts = new Map<string, number>();
    for (const tb of trialBookings || []) {
      if (tb.class_session_id) {
        trialCounts.set(tb.class_session_id, (trialCounts.get(tb.class_session_id) || 0) + 1);
      }
    }

    // 5. Construction des options formatées (uniquement les séances réservables avec places > 0)
    const result: TrialSessionOption[] = [];

    for (const s of trialSessions) {
      const normalizedDisc = normalizeTrialDisciplineName(s.discipline);
      if (!normalizedDisc) continue;

      const maxCap = typeof s.max_capacity === "number" && s.max_capacity > 0 ? s.max_capacity : 12;
      const bookedM = memberCounts.get(s.id) || 0;
      const bookedT = trialCounts.get(s.id) || 0;
      const placesOccupied = bookedM + bookedT;
      const placesRemaining = Math.max(0, maxCap - placesOccupied);

      if (placesRemaining <= 0) {
        continue;
      }

      // Calcul des dates et heures en fuseau Europe/Paris
      const dateStr = formatToParisDate(s.starts_at);
      const startTime = formatToParisTime(s.starts_at);
      let endTime = "";
      if (s.ends_at) {
        endTime = formatToParisTime(s.ends_at);
      } else {
        const sDate = new Date(s.starts_at);
        const eDate = new Date(sDate.getTime() + 60 * 60 * 1000);
        endTime = formatToParisTime(eDate);
      }

      const sDateObj = new Date(s.starts_at);
      const dayNameRaw = new Intl.DateTimeFormat("fr-FR", {
        timeZone: "Europe/Paris",
        weekday: "long",
      }).format(sDateObj);
      const dayName = dayNameRaw.charAt(0).toUpperCase() + dayNameRaw.slice(1);

      const dayNum = new Intl.DateTimeFormat("fr-FR", {
        timeZone: "Europe/Paris",
        day: "numeric",
      }).format(sDateObj);

      const monthName = new Intl.DateTimeFormat("fr-FR", {
        timeZone: "Europe/Paris",
        month: "long",
      }).format(sDateObj);

      const dateFormatted = `${dayName} ${dayNum} ${monthName}`;
      const timeFormatted = `${startTime} → ${endTime}`;

      result.push({
        id: s.id,
        discipline: normalizedDisc,
        type: "small_group",
        level: s.level || "Fondamentaux",
        starts_at: s.starts_at,
        ends_at: s.ends_at,
        dayName,
        dateStr,
        dateFormatted,
        timeFormatted,
        placesAvailable: placesRemaining,
        maxCapacity: maxCap,
        isAvailable: placesRemaining > 0,
      });
    }

    return result;
  } catch (err) {
    console.error("[getAvailableTrialSessions] Exception :", err);
    return [];
  }
}

/**
 * Appelle la RPC sécurisée create_trial_booking pour enregistrer le cours d'essai.
 */
export async function executeTrialBookingRpc(
  supabase: SupabaseClient,
  payload: TrialBookingPayload
): Promise<TrialBookingResult> {
  try {
    const { data, error } = await supabase.rpc("create_trial_booking", {
      p_class_session_id: payload.classSessionId,
      p_first_name: payload.firstName,
      p_last_name: payload.lastName,
      p_email: payload.email,
      p_phone: payload.phone,
      p_consent: payload.consentContact,
    });

    if (error) {
      console.error("[executeTrialBookingRpc] Erreur Supabase RPC :", error);
      return {
        success: false,
        error: error.message || "Erreur lors de la réservation.",
        message: error.message,
      };
    }

    if (data && typeof data === "object") {
      const res = data as Record<string, unknown>;
      if (res.success === false) {
        return {
          success: false,
          error: (res.error as string) || "RESERVATION_FAILED",
          message: (res.message as string) || "Impossible de réserver ce cours d'essai.",
        };
      }

      return {
        success: true,
        bookingId: res.booking_id as string,
        discipline: res.discipline as string,
        startsAt: res.starts_at as string,
        endsAt: res.ends_at as string,
        firstName: res.first_name as string,
        lastName: res.last_name as string,
        email: res.email as string,
        phone: res.phone as string,
        message: (res.message as string) || "Votre cours d'essai a été réservé avec succès.",
      };
    }

    return {
      success: false,
      error: "UNEXPECTED_RESPONSE",
      message: "Réponse inattendue du serveur.",
    };
  } catch (err) {
    console.error("[executeTrialBookingRpc] Exception :", err);
    return {
      success: false,
      error: "SERVER_EXCEPTION",
      message: (err as Error).message || "Une erreur inattendue est survenue.",
    };
  }
}
