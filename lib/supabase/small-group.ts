import { SupabaseClient } from "@supabase/supabase-js";
import { computeCumulativeAccess, type CumulativeMemberAccess } from "@/lib/access-control";

export interface MemberPlanAccess {
  hasActiveSubscription: boolean;
  hasSmallGroupAccess: boolean;
  hasPrivateAccess: boolean;
  isEssential: boolean;
  isAllAccess: boolean;
  isLadyStriking: boolean;
  isKidBoxing: boolean;
  selectedDiscipline?: string | null;
  birthDate?: string | null;
  privateSessionsQuota?: number | null;
  planName?: string;
  planType?: string;
  activePlanNames?: string[];
  activePlanCodes?: string[];
  validSubscriptionsCount?: number;
  availableCredits?: number;
  hasCreditAccess?: boolean;
}

export interface ClassSession {
  id: string;
  template_id?: string | null;
  discipline: string;
  type?: string | null;
  category?: string | null;
  target_age_group?: string | null;
  level?: string | null;
  starts_at: string;
  ends_at?: string | null;
  max_capacity?: number | null;
  is_active?: boolean | null;
  created_at?: string | null;
}

export interface SmallGroupBooking {
  id: string;
  user_id: string;
  class_session_id?: string | null;
  classSessionId?: string | null;
  discipline: string;
  sessionType: "Cours Privé" | "Cours Individuel" | "Small Group" | "Cours Adulte";
  day: string;
  time: string;
  level?: string;
  status: string;
  date?: string;
  startsAt?: string;
  created_at?: string;
  class_session?: ClassSession | null;
}

/**
 * Récupère l'ensemble des abonnements actifs du membre pour déterminer ses droits d'accès cumulés.
 */
export async function getMemberPlanAccess(
  supabase: SupabaseClient,
  userId: string
): Promise<MemberPlanAccess> {
  let subsData: any[] = [];
  try {
    const { data, error } = await supabase
      .from("subscriptions")
      .select(
        "id, status, started_at, ends_at, private_sessions_quota, selected_discipline, plan:plans(id, code, name, type, commitment, allows_private, allows_small_group)"
      )
      .eq("user_id", userId)
      .eq("status", "active")
      .order("started_at", { ascending: false });

    if (error) {
      if (error.code === "42703") {
        // Fallback sans selected_discipline si la colonne n'existe pas encore en base
        const fallback = await supabase
          .from("subscriptions")
          .select(
            "id, status, started_at, ends_at, private_sessions_quota, plan:plans(id, code, name, type, commitment, allows_private, allows_small_group)"
          )
          .eq("user_id", userId)
          .eq("status", "active")
          .order("started_at", { ascending: false });
        subsData = fallback.data || [];
      } else {
        console.error("Erreur récupération formule membre :", {
          message: error.message,
          code: error.code,
          details: error.details,
          hint: error.hint,
        });
      }
    } else {
      subsData = data || [];
    }
  } catch (err) {
    console.error("Exception getMemberPlanAccess subscriptions :", err);
  }

  let userBirthDate: string | null = null;
  try {
    const { data: profileData, error: profileErr } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .maybeSingle();

    if (!profileErr && profileData) {
      userBirthDate = profileData.birth_date || null;
    }
  } catch {
    // Ignorer si pas de date de naissance
  }

  const cumulative: CumulativeMemberAccess = computeCumulativeAccess(subsData);

  // Si selectedDiscipline n'est pas sur la table subscriptions, chercher sur membership_requests
  if (!cumulative.selectedDiscipline) {
    try {
      const { data: latestReq } = await supabase
        .from("membership_requests")
        .select("selected_discipline")
        .eq("user_id", userId)
        .not("selected_discipline", "is", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (latestReq?.selected_discipline) {
        cumulative.selectedDiscipline = latestReq.selected_discipline;
      }
    } catch {
      // Pas bloquant
    }
  }

  // Récupération non bloquante des packs de crédits actifs
  let availableCredits = 0;
  try {
    const nowIso = new Date().toISOString();
    const { data: creditPacks } = await supabase
      .from("member_session_credits")
      .select("remaining_credits, expires_at, status")
      .eq("user_id", userId)
      .eq("status", "active")
      .gt("remaining_credits", 0)
      .gte("expires_at", nowIso);

    if (creditPacks && creditPacks.length > 0) {
      availableCredits = creditPacks.reduce((acc, p) => acc + (p.remaining_credits || 0), 0);
    }
  } catch {
    // Non bloquant si la table n'est pas encore initialisée
  }

  const primaryPlanName =
    cumulative.activePlanNames.length > 0
      ? cumulative.activePlanNames.join(" + ")
      : availableCredits > 0
      ? `Pack de séances (${availableCredits} crédit${availableCredits > 1 ? "s" : ""})`
      : undefined;

  return {
    hasActiveSubscription: cumulative.hasActiveSubscription,
    hasSmallGroupAccess: cumulative.hasSmallGroupAccess,
    hasPrivateAccess: cumulative.hasPrivateAccess,
    isEssential: cumulative.isEssential,
    isAllAccess: cumulative.isAllAccess,
    isLadyStriking: cumulative.isLadyStriking,
    isKidBoxing: cumulative.isKidBoxing,
    selectedDiscipline: cumulative.selectedDiscipline,
    birthDate: userBirthDate,
    privateSessionsQuota: cumulative.privateSessionsQuota,
    planName: primaryPlanName,
    activePlanNames: cumulative.activePlanNames,
    activePlanCodes: cumulative.activePlanCodes,
    validSubscriptionsCount: cumulative.validSubscriptionsCount,
    availableCredits,
    hasCreditAccess: availableCredits > 0,
  };
}

/**
 * Récupère les réservations Small Group confirmées de l'utilisateur depuis public.bookings
 */
export async function getMemberUpcomingBookings(
  supabase: SupabaseClient,
  userId: string
): Promise<SmallGroupBooking[]> {
  // 1. Récupération des réservations réelles de l'utilisateur sur la table bookings
  const { data: bookings, error: bookingsError } = await supabase
    .from("bookings")
    .select("id, user_id, class_session_id, status, created_at")
    .eq("user_id", userId)
    .eq("status", "confirmed")
    .not("class_session_id", "is", null)
    .order("created_at", { ascending: false });

  if (bookingsError) {
    console.error("Erreur récupération réservations Small Group :", {
      message: bookingsError.message,
      code: bookingsError.code,
      details: bookingsError.details,
      hint: bookingsError.hint,
    });
    return [];
  }

  if (!bookings || bookings.length === 0) {
    return [];
  }

  // 2. Récupération des détails de chaque session depuis class_sessions
  const sessionIds = Array.from(
    new Set(
      bookings
        .map((b) => b.class_session_id as string)
        .filter((id): id is string => typeof id === "string" && id.length > 0)
    )
  );

  const sessionsMap = new Map<string, ClassSession>();

  if (sessionIds.length > 0) {
    const { data: sessions, error: sessionsError } = await supabase
      .from("class_sessions")
      .select("id, template_id, discipline, type, level, starts_at, ends_at, max_capacity, is_active")
      .in("id", sessionIds);

    if (sessionsError) {
      console.warn("Informations class_sessions :", {
        message: sessionsError.message,
        code: sessionsError.code,
      });
    } else if (sessions) {
      for (const s of sessions) {
        sessionsMap.set(s.id, s as ClassSession);
      }
    }
  }

  // 3. Formatage pour affichage en fuseau horaire Europe/Paris
  const result: SmallGroupBooking[] = [];

  for (const b of bookings) {
    const session = b.class_session_id ? sessionsMap.get(b.class_session_id) : undefined;

    if (!session?.starts_at) {
      continue;
    }

    let dayFormatted = "Séance réservée";
    let timeFormatted = "";
    let dateFormatted = "";

    const start = new Date(session.starts_at);
    
    const dayRaw = new Intl.DateTimeFormat("fr-FR", {
      timeZone: "Europe/Paris",
      weekday: "long",
    }).format(start);
    dayFormatted = dayRaw.charAt(0).toUpperCase() + dayRaw.slice(1);

    dateFormatted = new Intl.DateTimeFormat("fr-FR", {
      timeZone: "Europe/Paris",
      day: "numeric",
      month: "long",
    }).format(start);

    const sHours = new Intl.DateTimeFormat("fr-FR", {
      timeZone: "Europe/Paris",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(start);

    if (session.ends_at) {
      const end = new Date(session.ends_at);
      const eHours = new Intl.DateTimeFormat("fr-FR", {
        timeZone: "Europe/Paris",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(end);
      timeFormatted = `${sHours} – ${eHours}`;
    } else {
      timeFormatted = sHours;
    }

    const rawType = (session?.type || "").toLowerCase().trim();
    const isPrivate =
      rawType === "private" ||
      rawType === "prive" ||
      (session?.discipline || "").toLowerCase().includes("privé") ||
      (session?.discipline || "").toLowerCase().includes("prive") ||
      (session?.discipline || "").toLowerCase().includes("individuel");
    const sessionType: "Cours Individuel" | "Cours Adulte" = isPrivate
      ? "Cours Individuel"
      : "Cours Adulte";

    result.push({
      id: b.id,
      user_id: b.user_id,
      class_session_id: b.class_session_id,
      classSessionId: b.class_session_id,
      discipline: session?.discipline || (isPrivate ? "Cours Individuel" : "Cours Adulte"),
      sessionType,
      day: dayFormatted,
      time: timeFormatted,
      date: dateFormatted,
      startsAt: session.starts_at,
      level: session?.level || "Tous niveaux",
      status: "Réservation confirmée",
      created_at: b.created_at,
      class_session: session || null,
    });
  }

  // Tri chronologique croissant : la prochaine séance à venir apparaît en premier
  result.sort((a, b) => {
    const timeA = a.startsAt ? new Date(a.startsAt).getTime() : 0;
    const timeB = b.startsAt ? new Date(b.startsAt).getTime() : 0;
    return timeA - timeB;
  });

  return result;
}

/**
 * Retourne la date YYYY-MM-DD du lundi de la semaine en cours en fuseau Europe/Paris.
 */
export function getCurrentParisMondayDateStr(now: Date = new Date()): string {
  const parisDateStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const [y, m, d] = parisDateStr.split("-").map(Number);
  const noonUtc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dow = noonUtc.getUTCDay(); // 0 = Dimanche, 1 = Lundi, ...
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  noonUtc.setUTCDate(noonUtc.getUTCDate() + diffToMonday);
  return noonUtc.toISOString().slice(0, 10);
}

/**
 * Retourne l'instant UTC ISO correspondant au lundi 00:00:00 (heure Europe/Paris)
 * de la semaine en cours. Permet de filtrer `class_sessions` à partir de la semaine
 * courante et d'éviter la troncature PostgREST à 1 000 lignes.
 */
export function getCurrentParisWeekStartIso(now: Date = new Date()): string {
  const mondayStr = getCurrentParisMondayDateStr(now);
  const [y, m, d] = mondayStr.split("-").map(Number);
  const approxUtcMs = Date.UTC(y, m - 1, d, 0, 0, 0);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date(approxUtcMs));

  const getPart = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value || "0");
  const hour = getPart("hour") === 24 ? 0 : getPart("hour");
  const parisAsUtcMs = Date.UTC(
    getPart("year"),
    getPart("month") - 1,
    getPart("day"),
    hour,
    getPart("minute"),
    getPart("second")
  );
  const offsetMs = parisAsUtcMs - approxUtcMs;
  return new Date(approxUtcMs - offsetMs).toISOString();
}

/**
 * Récupère les sessions actives de cours depuis public.class_sessions
 * à partir du lundi 00h00 (Europe/Paris) de la semaine en cours afin d'éviter
 * que les séances passées historiques ne saturent le plafond PostgREST de 1 000 lignes.
 */
export async function getActiveClassSessions(
  supabase: SupabaseClient
): Promise<ClassSession[]> {
  const weekStartIso = getCurrentParisWeekStartIso();
  const { data, error } = await supabase
    .from("class_sessions")
    .select("*")
    .eq("is_active", true)
    .gte("starts_at", weekStartIso)
    .order("starts_at", { ascending: true })
    .limit(1000);

  if (error) {
    console.error("Erreur récupération class_sessions :", {
      message: error.message,
      code: error.code,
      details: error.details,
      hint: error.hint,
    });
    return [];
  }

  return (data || []).map((s: any) => {
    const discipline = s.discipline || "";
    let category = s.category;
    if (!category) {
      if (discipline.toLowerCase().includes("lady")) category = "lady_striking";
      else if (discipline.toLowerCase().includes("kid")) category = "kid_boxing";
      else category = "cours_adulte";
    }

    let target_age_group = s.target_age_group;
    if (!target_age_group) {
      if (category === "kid_boxing") {
        const lvl = s.level || "";
        if (lvl.includes("5-8") || lvl.includes("5_8")) target_age_group = "5_8";
        else if (lvl.includes("9-13") || lvl.includes("9_13")) target_age_group = "9_13";
        else target_age_group = "all";
      } else {
        target_age_group = "all";
      }
    }

    return {
      ...s,
      category,
      target_age_group,
    } as ClassSession;
  });
}

/**
 * Effectue la réservation d'une séance Small Group via la RPC create_small_group_booking
 */
export async function bookSmallGroupSession(
  supabase: SupabaseClient,
  classSessionId: string
): Promise<{
  success: boolean;
  error?: string;
  bookingId?: string;
  usedCredit?: boolean;
  remainingCredits?: number;
  creditPackId?: string;
  message?: string;
}> {
  try {
    // 1. Contrôle temporel strict : vérifier que la séance n'est pas terminée (now < ends_at)
    const { data: sessionData, error: sessionError } = await supabase
      .from("class_sessions")
      .select("id, ends_at, starts_at")
      .eq("id", classSessionId)
      .single();

    if (sessionError || !sessionData) {
      return {
        success: false,
        error: "Séance introuvable. Veuillez rafraîchir le planning.",
      };
    }

    if (sessionData.ends_at) {
      const sessionEndTime = new Date(sessionData.ends_at).getTime();
      if (Date.now() >= sessionEndTime) {
        return {
          success: false,
          error: "Cette séance est déjà terminée et ne peut plus être réservée.",
        };
      }
    }

    const { data, error } = await supabase.rpc("create_small_group_booking", {
      p_class_session_id: classSessionId,
    });

    if (error) {
      console.error("Erreur RPC create_small_group_booking :", {
        message: error.message,
        code: error.code,
        details: error.details,
        hint: error.hint,
      });
      return {
        success: false,
        error: error.message || "Erreur lors de la réservation.",
      };
    }

    if (data && typeof data === "object") {
      const res = data as Record<string, unknown>;
      if (res.success === false) {
        return {
          success: false,
          error: (res.message as string) || (res.error as string) || "Impossible de réserver ce cours.",
        };
      }

      return {
        success: true,
        bookingId: (res.booking_id as string) || undefined,
        usedCredit: Boolean(res.used_credit),
        remainingCredits: typeof res.remaining_credits === "number" ? res.remaining_credits : undefined,
        creditPackId: (res.credit_pack_id as string) || undefined,
        message: (res.message as string) || undefined,
      };
    }

    return {
      success: false,
      error: "Réponse inattendue du serveur.",
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Erreur de connexion. Veuillez vérifier votre accès internet et réessayer.";
    console.error("Erreur inattendue ou réseau dans bookSmallGroupSession :", err);
    return {
      success: false,
      error: errorMsg.includes("fetch") || errorMsg.includes("network")
        ? "Erreur de connexion. Veuillez vérifier votre accès internet et réessayer."
        : errorMsg || "Erreur réseau inattendue.",
    };
  }
}

/**
 * Annule une réservation Small Group via la RPC cancel_small_group_booking
 */
export async function cancelSmallGroupSession(
  supabase: SupabaseClient,
  bookingIdOrSessionId: string
): Promise<{ success: boolean; error?: string; restoredCredit?: boolean; message?: string }> {
  let effectiveBookingId = bookingIdOrSessionId;

  // Si l'identifiant passé est un class_session_id au lieu d'un booking_id, trouver le booking_id correspondant
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const { data: bookingMatch } = await supabase
        .from("bookings")
        .select("id")
        .eq("user_id", user.id)
        .eq("class_session_id", bookingIdOrSessionId)
        .eq("status", "confirmed")
        .limit(1)
        .maybeSingle();

      if (bookingMatch?.id) {
        effectiveBookingId = bookingMatch.id;
      }
    }
  } catch {
    // Continuer avec l'ID passé
  }

  // 1. Contrôle temporel strict : vérifier que la séance associée n'est pas terminée (now < ends_at)
  const { data: bookingData, error: bookingError } = await supabase
    .from("bookings")
    .select("id, class_session_id, class_session:class_sessions(id, ends_at, starts_at)")
    .eq("id", effectiveBookingId)
    .single();

  if (!bookingError && bookingData) {
    const session = Array.isArray(bookingData.class_session)
      ? bookingData.class_session[0]
      : bookingData.class_session;

    if (session?.ends_at) {
      const sessionEndTime = new Date(session.ends_at).getTime();
      if (Date.now() >= sessionEndTime) {
        return {
          success: false,
          error: "Cette séance est déjà terminée. Sa réservation ne peut plus être modifiée ou annulée.",
        };
      }
    }
  }

  const { data, error } = await supabase.rpc("cancel_small_group_booking", {
    p_booking_id: effectiveBookingId,
  });

  if (error) {
    console.error("Erreur RPC cancel_small_group_booking :", {
      message: error.message,
      code: error.code,
      details: error.details,
      hint: error.hint,
    });
    return {
      success: false,
      error: error.message || "Erreur lors de l'annulation.",
    };
  }

  if (data && typeof data === "object") {
    const res = data as Record<string, unknown>;
    if (res.success === false) {
      return {
        success: false,
        error: (res.message as string) || (res.error as string) || "Impossible d'annuler ce cours.",
      };
    }

    return {
      success: true,
      restoredCredit: Boolean(res.restored_credit),
      message: (res.message as string) || undefined,
    };
  }

  return {
    success: false,
    error: "Réponse inattendue du serveur.",
  };
}
