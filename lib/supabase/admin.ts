import { SupabaseClient } from "@supabase/supabase-js";
import { clubEvents, type ClubEvent } from "@/data/events";

export interface AdminDashboardStats {
  totalMembers: number;
  activeSubscriptionsCount: number;
  smallGroupSubscriptionsCount: number;
  privateSubscriptionsCount: number;
  todayBookingsCount: number;
  upcomingSessionsToday: AdminClassSessionSummary[];
  recentBookings: AdminBookingSummary[];
  featuredEvents: ClubEvent[];
}

export interface AdminClassSessionSummary {
  id: string;
  discipline: string;
  type: string;
  level?: string | null;
  starts_at: string;
  ends_at?: string | null;
  max_capacity: number;
  bookedCount: number;
  is_active: boolean;
}

export interface AdminBookingParticipant {
  bookingId: string;
  userId: string;
  memberName: string;
  phone: string;
  email?: string;
  planName: string;
  status: string; // 'confirmed' | 'cancelled' | 'attended' | 'no_show'
  attendanceStatus: "pending" | "present" | "absent";
  attendedAt?: string | null;
  createdAt: string;
  cancellationReason?: string | null;
  isLateCancellation?: boolean;
  isTrial?: boolean;
  trialBookingId?: string;
  sessionId?: string;
  sessionDiscipline?: string;
  sessionType?: string;
  sessionLevel?: string;
  sessionStartsAt?: string;
  sessionEndsAt?: string;
  sessionDateFormatted?: string;
  sessionTimeFormatted?: string;
}

export interface AdminSessionReservationsData {
  session: AdminClassSessionSummary | null;
  participants: AdminBookingParticipant[];
  allSessionsList: AdminClassSessionSummary[];
}

export interface AdminWeeklyReservationsData {
  weekMonday: string;
  weekSaturday: string;
  smallGroupSessions: AdminClassSessionSummary[];
  privateSessions: AdminClassSessionSummary[];
  bookingsBySessionId: Record<string, AdminBookingParticipant[]>;
}

export interface AdminBookingSummary {
  id: string;
  memberName: string;
  sessionName: string;
  sessionType?: string;
  sessionDate: string;
  sessionTime: string;
  sessionStartTime?: string;
  sessionEndTime?: string;
  durationFormatted?: string;
  status: string;
  created_at: string;
}

export interface AdminSessionFormData {
  discipline: string;
  type: "small_group" | "private";
  level?: string;
  starts_at: string;
  ends_at: string;
  max_capacity: number;
  is_active?: boolean;
}

export const ALLOWED_PRIVATE_SESSIONS_PER_PERIOD = [8, 12] as const;

export const PROTECTED_CREDIT_PACK_CODES = [
  "pack_10_small_group",
  "decouverte_1",
  "decouverte_3",
] as const;

const PROTECTED_CREDIT_PACK_CODE_SET = new Set<string>(PROTECTED_CREDIT_PACK_CODES);

export function isCreditPackPlan(plan: {
  code?: string | null;
  tier?: string | null;
  commitment?: string | null;
}): boolean {
  const normalizedCode = (plan.code || "").trim().toLowerCase();
  const normalizedTier = (plan.tier || "").trim().toLowerCase();
  const normalizedCommitment = (plan.commitment || "").trim().toLowerCase();

  return (
    normalizedTier === "credit_pack" ||
    normalizedCommitment === "once" ||
    PROTECTED_CREDIT_PACK_CODE_SET.has(normalizedCode)
  );
}

export function normalizePlanFeatures(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export interface AdminPlanItem {
  id: string;
  name: string;
  code?: string | null;
  type: string;
  tier?: string | null;
  commitment?: "monthly" | "annual" | "once" | string | null;
  price_cents: number;
  private_sessions_per_period?: number | null;
  allows_private?: boolean | null;
  allows_small_group?: boolean | null;
  allows_collective?: boolean | null;
  is_active: boolean;
  is_digital_plan?: boolean;
  display_order?: number | null;
  description?: string | null;
  features?: string[];
  badge_text?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface UpdatePlanPayload {
  name?: string;
  price_cents?: number;
  commitment?: "monthly" | "annual" | "once" | null;
  private_sessions_per_period?: number | null;
  is_active?: boolean;
  description?: string | null;
  features?: string[];
  badge_text?: string | null;
  display_order?: number;
}

export interface AdminMemberOption {
  id: string;
  first_name: string;
  last_name: string;
  phone?: string | null;
}

export interface AdminSubscriptionItem {
  id: string;
  userId: string;
  memberName: string;
  firstName: string;
  lastName: string;
  phone: string;
  planId: string;
  planName: string;
  planType: string;
  status: "active" | "paused" | "expired" | "cancelled";
  started_at: string;
  ends_at?: string | null;
  created_at: string;
}

export interface AdminSubscriptionsData {
  subscriptions: AdminSubscriptionItem[];
  plans: AdminPlanItem[];
  members: AdminMemberOption[];
  stats: {
    totalCount: number;
    activeSmallGroupCount: number;
    activePrivateCount: number;
    pausedCount: number;
    suspendedCount: number;
    expiredCount: number;
  };
}

export interface CreateSubscriptionPayload {
  userId: string;
  planId: string;
  status: "active" | "paused" | "expired";
  started_at: string;
  ends_at?: string | null;
}

export interface UpdateSubscriptionPayload {
  planId?: string;
  status?: "active" | "paused" | "expired" | "cancelled";
  started_at?: string;
  ends_at?: string | null;
}

export interface AdminMemberDetail {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  phone?: string | null;
  created_at?: string;
  updated_at?: string;
  activeSubscription?: {
    id: string;
    planId: string;
    planName: string;
    planType: string;
    status: "active" | "paused" | "expired" | "cancelled";
    started_at: string;
    ends_at?: string | null;
    private_sessions_quota?: number | null;
  } | null;
  subscriptions: Array<{
    id: string;
    planId: string;
    planName: string;
    planType: string;
    status: "active" | "paused" | "expired" | "cancelled";
    started_at: string;
    ends_at?: string | null;
    private_sessions_quota?: number | null;
    created_at: string;
  }>;
  bookings: Array<{
    id: string;
    discipline: string;
    sessionType: string;
    starts_at: string;
    ends_at?: string | null;
    status: string;
    created_at: string;
  }>;
  bookingsCount: number;
  creditPacks?: Array<{
    id: string;
    planName: string;
    totalCredits: number;
    remainingCredits: number;
    status: string;
    starts_at: string;
    expires_at: string;
    created_at: string;
  }>;
  creditTransactions?: Array<{
    id: string;
    credit_pack_id: string;
    delta: number;
    transaction_type: string;
    reason?: string | null;
    created_at: string;
  }>;
}

export interface AdminMembersPageData {
  members: AdminMemberDetail[];
  plans: AdminPlanItem[];
  stats: {
    totalMembers: number;
    withActiveSubscription: number;
    withoutSubscription: number;
    smallGroupMembers: number;
    privateMembers: number;
  };
}

export interface CreateMemberPayload {
  id?: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  password?: string;
  planId: string;
  subscriptionStartDate?: string;
  subscriptionEndDate?: string | null;
  subscriptionStatus?: "active" | "paused" | "expired";
  redirectTo?: string;
}

export interface UpdateMemberPayload {
  firstName?: string;
  lastName?: string;
  phone?: string;
}

const DAY_NAMES_FR = [
  "Dimanche",
  "Lundi",
  "Mardi",
  "Mercredi",
  "Jeudi",
  "Vendredi",
  "Samedi",
];

const MONTH_NAMES_FR = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
];

/**
 * Récupère l'ensemble des données du Dashboard Admin
 */
export async function getAdminDashboardData(
  supabase: SupabaseClient
): Promise<AdminDashboardStats> {
  try {
    // 1. & 2. & 3. & 4. & 5. Récupération parallèle des données de base du Dashboard
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);

    const [membersRes, subscriptionsRes, sessionsRes, recentBookingsRes, eventsRes] = await Promise.all([
      supabase
        .from("profiles")
        .select("*", { count: "exact", head: true }),
      supabase
        .from("subscriptions")
        .select("id, status, plan:plans(id, name, type)")
        .eq("status", "active"),
      supabase
        .from("class_sessions")
        .select("id, discipline, type, level, starts_at, ends_at, max_capacity, is_active")
        .gte("starts_at", startOfToday.toISOString())
        .lte("starts_at", endOfToday.toISOString())
        .order("starts_at", { ascending: true }),
      supabase
        .from("bookings")
        .select("id, user_id, class_session_id, status, created_at")
        .eq("status", "confirmed")
        .order("created_at", { ascending: false })
        .limit(6),
      supabase
        .from("events")
        .select("*")
        .in("status", ["published", "confirmed"])
        .order("is_featured", { ascending: false })
        .order("starts_at", { ascending: true, nullsFirst: false })
        .limit(3),
    ]);

    const totalMembersCount = membersRes.count;
    if (membersRes.error) {
      console.warn("Erreur comptage profiles :", membersRes.error.message);
    }

    const subscriptionsData = subscriptionsRes.data;
    const subError = subscriptionsRes.error;
    let smallGroupCount = 0;
    let privateCount = 0;

    if (!subError && subscriptionsData) {
      for (const sub of subscriptionsData) {
        const rawPlan = (Array.isArray(sub.plan) ? sub.plan[0] : sub.plan) as any;
        const pType = (rawPlan?.type || "").toLowerCase();
        const isPriv =
          pType === "private" ||
          pType === "prive" ||
          (rawPlan?.code || "").startsWith("priv_") ||
          (rawPlan?.name || "").toLowerCase().includes("privé") ||
          (rawPlan?.name || "").toLowerCase().includes("individuel");
        if (!isPriv) {
          smallGroupCount++;
        } else {
          privateCount++;
        }
      }
    }

    const todaySessions = sessionsRes.data;
    const sessionsError = sessionsRes.error;
    const upcomingSessionsToday: AdminClassSessionSummary[] = [];
    let todayBookingsTotal = 0;

    if (!sessionsError && todaySessions && todaySessions.length > 0) {
      const sessionIds = todaySessions.map((s) => s.id);

      const [sessionBookingsRes, sessionTrialBookingsRes] = await Promise.all([
        supabase
          .from("bookings")
          .select("id, class_session_id")
          .in("class_session_id", sessionIds)
          .eq("status", "confirmed"),
        supabase
          .from("trial_bookings")
          .select("id, class_session_id")
          .in("class_session_id", sessionIds)
          .eq("status", "confirmed"),
      ]);

      const sessionBookings = sessionBookingsRes.data;
      const sessionTrialBookings = sessionTrialBookingsRes.data;

      const bookingCountsBySession = new Map<string, number>();
      if (sessionBookings) {
        for (const b of sessionBookings) {
          if (b.class_session_id) {
            bookingCountsBySession.set(
              b.class_session_id,
              (bookingCountsBySession.get(b.class_session_id) || 0) + 1
            );
          }
        }
      }
      if (sessionTrialBookings) {
        for (const tb of sessionTrialBookings) {
          if (tb.class_session_id) {
            bookingCountsBySession.set(
              tb.class_session_id,
              (bookingCountsBySession.get(tb.class_session_id) || 0) + 1
            );
          }
        }
      }

      for (const s of todaySessions) {
        const count = bookingCountsBySession.get(s.id) || 0;
        todayBookingsTotal += count;

        upcomingSessionsToday.push({
          id: s.id,
          discipline: s.discipline,
          type: s.type || "small_group",
          level: s.level,
          starts_at: s.starts_at,
          ends_at: s.ends_at,
          max_capacity: s.max_capacity || (s.type === "private" ? 6 : 12),
          bookedCount: count,
          is_active: s.is_active ?? true,
        });
      }
    }

    // 4. Dernières réservations enregistrées
    const recentBookingsData = recentBookingsRes.data;
    const recentBookings: AdminBookingSummary[] = [];

    if (recentBookingsData && recentBookingsData.length > 0) {
      const recentUserIds = Array.from(
        new Set(recentBookingsData.map((b) => b.user_id).filter(Boolean))
      );
      const recentSessionIds = Array.from(
        new Set(recentBookingsData.map((b) => b.class_session_id).filter(Boolean))
      );

      const authAdmin = (supabase as any).auth?.admin;
      const hasAuthAdmin = authAdmin && typeof authAdmin.listUsers === "function";

      const [profsRes, authListRes, sesssRes] = await Promise.all([
        supabase
          .from("profiles")
          .select("id, first_name, last_name, phone")
          .in("id", recentUserIds),
        hasAuthAdmin ? authAdmin.listUsers() : Promise.resolve({ data: null }),
        supabase
          .from("class_sessions")
          .select("id, discipline, type, starts_at, ends_at")
          .in("id", recentSessionIds),
      ]);

      const profMap = new Map((profsRes.data || []).map((p) => [p.id, p]));
      const authUsersMap = new Map<string, { email?: string; first_name?: string; last_name?: string }>();
      if (authListRes?.data?.users) {
        for (const u of authListRes.data.users) {
          if (recentUserIds.includes(u.id)) {
            authUsersMap.set(u.id, {
              email: u.email,
              first_name: u.user_metadata?.first_name,
              last_name: u.user_metadata?.last_name,
            });
          }
        }
      }
      const sessMap = new Map((sesssRes.data || []).map((s) => [s.id, s]));

      for (const b of recentBookingsData) {
        const rawProf = profMap.get(b.user_id);
        const rawAuth = authUsersMap.get(b.user_id);
        const rawSess = sessMap.get(b.class_session_id);

        const fName = (rawProf?.first_name || rawAuth?.first_name || "").trim();
        const lName = (rawProf?.last_name || rawAuth?.last_name || "").trim();

        let memberName = "";
        if (fName || lName) {
          memberName = `${fName} ${lName ? lName.toUpperCase() : ""}`.trim();
        } else if (rawAuth?.email) {
          memberName = rawAuth.email;
        } else {
          memberName = "Membre";
        }

        let sessionDate = "—";
        let sessionTime = "—";
        let sessionStartTime = "";
        let sessionEndTime = "";
        let durationFormatted = "";

        if (rawSess?.starts_at) {
          const sDate = new Date(rawSess.starts_at);
          const rawFormattedDate = new Intl.DateTimeFormat("fr-FR", {
            timeZone: "Europe/Paris",
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
          }).format(sDate);
          sessionDate = rawFormattedDate.charAt(0).toUpperCase() + rawFormattedDate.slice(1);

          sessionStartTime = formatToParisTime(rawSess.starts_at);
          sessionEndTime = rawSess.ends_at ? formatToParisTime(rawSess.ends_at) : "";

          if (rawSess.ends_at) {
            const diffMs = new Date(rawSess.ends_at).getTime() - new Date(rawSess.starts_at).getTime();
            const diffMin = Math.round(diffMs / 60000);
            durationFormatted = `${diffMin} min`;
          } else {
            durationFormatted = rawSess.type === "private" ? "50 min" : "60 min";
          }

          sessionTime = sessionEndTime ? `${sessionStartTime} → ${sessionEndTime}` : sessionStartTime;
        }

        const isPrivate =
          rawSess?.type === "private" ||
          (rawSess?.discipline || "").toLowerCase().includes("priv");

        recentBookings.push({
          id: b.id as string,
          memberName,
          sessionName: rawSess?.discipline || (isPrivate ? "Cours Individuel" : "Cours Adulte"),
          sessionType: rawSess?.type || (isPrivate ? "private" : "small_group"),
          sessionDate,
          sessionTime,
          sessionStartTime,
          sessionEndTime,
          durationFormatted,
          status: (b.status as string) || "confirmé",
          created_at: b.created_at as string,
        });
      }
    }

    // 5. Événements à venir
    let featuredEvents: ClubEvent[] = [];
    try {
      const dbEvents = eventsRes.data;
      const eventsErr = eventsRes.error;

      if (!eventsErr && dbEvents && dbEvents.length > 0) {
        const { mapDbEventToClubEvent } = await import("./events");
        featuredEvents = dbEvents.map(mapDbEventToClubEvent);
      } else {
        featuredEvents = clubEvents
          .filter((e) => e.status === "published")
          .slice(0, 3);
      }
    } catch {
      featuredEvents = clubEvents
        .filter((e) => e.status === "published")
        .slice(0, 3);
    }

    return {
      totalMembers: totalMembersCount || 0,
      activeSubscriptionsCount: subscriptionsData?.length || 0,
      smallGroupSubscriptionsCount: smallGroupCount,
      privateSubscriptionsCount: privateCount,
      todayBookingsCount: todayBookingsTotal,
      upcomingSessionsToday,
      recentBookings,
      featuredEvents,
    };
  } catch (err) {
    console.error("Erreur récupération données Admin Dashboard :", err);
    return {
      totalMembers: 0,
      activeSubscriptionsCount: 0,
      smallGroupSubscriptionsCount: 0,
      privateSubscriptionsCount: 0,
      todayBookingsCount: 0,
      upcomingSessionsToday: [],
      recentBookings: [],
      featuredEvents: clubEvents.slice(0, 3),
    };
  }
}

/**
 * Récupère toutes les séances de la semaine avec le nombre réel d'inscrits pour l'Admin
 */
export async function getAdminWeeklyPlanning(
  supabase: SupabaseClient,
  startDateISO: string,
  endDateISO: string
): Promise<AdminClassSessionSummary[]> {
  const { data: sessions, error } = await supabase
    .from("class_sessions")
    .select("id, discipline, type, level, starts_at, ends_at, max_capacity, is_active")
    .gte("starts_at", startDateISO)
    .lte("starts_at", endDateISO)
    .order("starts_at", { ascending: true });

  if (error) {
    console.error("Erreur récupération planning admin :", {
      message: error.message,
      code: error.code,
    });
    return [];
  }

  if (!sessions || sessions.length === 0) {
    return [];
  }

  const sessionIds = sessions.map((s) => s.id);

  const { data: sessionBookings, error: bookingsError } = await supabase
    .from("bookings")
    .select("id, class_session_id")
    .in("class_session_id", sessionIds)
    .eq("status", "confirmed");

  if (bookingsError) {
    console.warn("Erreur récupération bookings pour planning admin :", bookingsError.message);
  }

  const bookingCountsMap = new Map<string, number>();
  if (sessionBookings) {
    for (const b of sessionBookings) {
      if (b.class_session_id) {
        bookingCountsMap.set(
          b.class_session_id,
          (bookingCountsMap.get(b.class_session_id) || 0) + 1
        );
      }
    }
  }

  return sessions.map((s) => ({
    id: s.id,
    discipline: s.discipline,
    type: s.type || "small_group",
    level: s.level,
    starts_at: s.starts_at,
    ends_at: s.ends_at,
    max_capacity: s.max_capacity || (s.type === "private" ? 6 : 12),
    bookedCount: bookingCountsMap.get(s.id) || 0,
    is_active: s.is_active ?? true,
  }));
}

/**
 * Récupère les réservations réelles et l'émargement d'une séance spécifique pour l'Admin
 */
export async function getAdminSessionReservations(
  supabase: SupabaseClient,
  sessionId?: string | null
): Promise<AdminSessionReservationsData> {
  try {
    // 1. Récupération de toutes les séances disponibles pour le sélecteur
    const { data: allSessionsRaw, error: allSessErr } = await supabase
      .from("class_sessions")
      .select("id, discipline, type, level, starts_at, ends_at, max_capacity, is_active")
      .order("starts_at", { ascending: true });

    if (allSessErr) {
      console.error("Erreur chargement liste séances pour réservations :", allSessErr);
    }

    const allSessions = allSessionsRaw || [];
    const allSessionIds = allSessions.map((s) => s.id);

    // Comptage des réservations confirmées par séance
    const { data: allBookingsCount } = await supabase
      .from("bookings")
      .select("id, class_session_id")
      .in("class_session_id", allSessionIds)
      .eq("status", "confirmed");

    const countsMap = new Map<string, number>();
    if (allBookingsCount) {
      for (const b of allBookingsCount) {
        if (b.class_session_id) {
          countsMap.set(
            b.class_session_id,
            (countsMap.get(b.class_session_id) || 0) + 1
          );
        }
      }
    }

    const allSessionsList: AdminClassSessionSummary[] = allSessions.map((s) => ({
      id: s.id,
      discipline: s.discipline,
      type: s.type || "small_group",
      level: s.level,
      starts_at: s.starts_at,
      ends_at: s.ends_at,
      max_capacity: s.max_capacity || (s.type === "private" ? 6 : 12),
      bookedCount: countsMap.get(s.id) || 0,
      is_active: s.is_active ?? true,
    }));

    // 2. Déterminer la séance active (celle fournie en paramètre ou la première par défaut)
    let activeSessionRaw = allSessions.find((s) => s.id === sessionId);
    if (!activeSessionRaw && allSessions.length > 0) {
      activeSessionRaw = allSessions[0];
    }

    if (!activeSessionRaw) {
      return {
        session: null,
        participants: [],
        allSessionsList,
      };
    }

    const activeSession: AdminClassSessionSummary = {
      id: activeSessionRaw.id,
      discipline: activeSessionRaw.discipline,
      type: activeSessionRaw.type || "small_group",
      level: activeSessionRaw.level,
      starts_at: activeSessionRaw.starts_at,
      ends_at: activeSessionRaw.ends_at,
      max_capacity: activeSessionRaw.max_capacity || (activeSessionRaw.type === "private" ? 6 : 12),
      bookedCount: countsMap.get(activeSessionRaw.id) || 0,
      is_active: activeSessionRaw.is_active ?? true,
    };

    // 3. Récupérer toutes les réservations de cette séance spécifique
    const { data: bookingsData, error: bError } = await supabase
      .from("bookings")
      .select("id, user_id, class_session_id, status, attendance_status, attended_at, created_at")
      .eq("class_session_id", activeSession.id)
      .order("created_at", { ascending: true });

    if (bError) {
      console.error("Erreur récupération réservations séance :", bError);
      return {
        session: activeSession,
        participants: [],
        allSessionsList,
      };
    }

    const bookings = bookingsData || [];
    if (bookings.length === 0) {
      return {
        session: activeSession,
        participants: [],
        allSessionsList,
      };
    }

    const userIds = Array.from(new Set(bookings.map((b) => b.user_id)));

    const authAdmin = (supabase as any).auth?.admin;
    const hasAuthAdmin = authAdmin && typeof authAdmin.listUsers === "function";

    // 4. Récupérer les profils, les métadonnées auth et les abonnements des participants
    const [profilesRes, authListRes, subsRes] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, first_name, last_name, phone")
        .in("id", userIds),
      hasAuthAdmin ? authAdmin.listUsers() : Promise.resolve({ data: null }),
      supabase
        .from("subscriptions")
        .select("id, user_id, status, plan:plans(name, type)")
        .in("user_id", userIds)
        .eq("status", "active"),
    ]);

    const profilesMap = new Map<string, { first_name?: string; last_name?: string; phone?: string }>();
    if (profilesRes.data) {
      for (const p of profilesRes.data) {
        profilesMap.set(p.id, p);
      }
    }

    const authUsersMap = new Map<string, { email?: string; first_name?: string; last_name?: string; phone?: string }>();
    if (authListRes?.data?.users) {
      for (const u of authListRes.data.users) {
        if (userIds.includes(u.id)) {
          authUsersMap.set(u.id, {
            email: u.email,
            first_name: u.user_metadata?.first_name,
            last_name: u.user_metadata?.last_name,
            phone: u.user_metadata?.phone || u.phone,
          });
        }
      }
    }

    const subsMap = new Map<string, string>();
    if (subsRes.data) {
      for (const sub of subsRes.data) {
        const rawPlan = Array.isArray(sub.plan) ? sub.plan[0] : sub.plan;
        if (rawPlan?.name) {
          subsMap.set(sub.user_id, rawPlan.name);
        }
      }
    }

    // 6. Assembler la liste des participants avec l'émargement réel
    const participants: AdminBookingParticipant[] = bookings.map((b) => {
      const prof = profilesMap.get(b.user_id);
      const auth = authUsersMap.get(b.user_id);
      const fName = (prof?.first_name || auth?.first_name || "").trim();
      const lName = (prof?.last_name || auth?.last_name || "").trim();
      let memberName = "";
      if (fName || lName) {
        memberName = `${fName} ${lName ? lName.toUpperCase() : ""}`.trim();
      } else if (auth?.email) {
        memberName = auth.email;
      } else {
        memberName = "Membre";
      }

      const phone = prof?.phone || auth?.phone || "—";
      const email = auth?.email;
      const planName = subsMap.get(b.user_id) || "Formule Active";

      let formattedDate = "—";
      if (b.created_at) {
        const d = new Date(b.created_at);
        const day = String(d.getDate()).padStart(2, "0");
        const month = String(d.getMonth() + 1).padStart(2, "0");
        const hours = String(d.getHours()).padStart(2, "0");
        const mins = String(d.getMinutes()).padStart(2, "0");
        formattedDate = `${day}/${month}/${d.getFullYear()} à ${hours}:${mins}`;
      }

      let formattedAttendedAt: string | null = null;
      if (b.attended_at) {
        const ad = new Date(b.attended_at);
        const ah = String(ad.getHours()).padStart(2, "0");
        const am = String(ad.getMinutes()).padStart(2, "0");
        formattedAttendedAt = `${ah}:${am}`;
      }

      const rawAttStatus = (b.attendance_status as "pending" | "present" | "absent") || "pending";

      return {
        bookingId: b.id,
        userId: b.user_id,
        memberName,
        phone,
        email,
        planName,
        status: b.status || "confirmed",
        attendanceStatus: rawAttStatus,
        attendedAt: formattedAttendedAt,
        createdAt: formattedDate,
      };
    });

    return {
      session: activeSession,
      participants,
      allSessionsList,
    };
  } catch (err) {
    console.error("Erreur getAdminSessionReservations :", err);
    return {
      session: null,
      participants: [],
      allSessionsList: [],
    };
  }
}

/**
 * Convertit un timestamp ISO ou objet Date en YYYY-MM-DD strict en heure de Paris
 */
export function formatToParisDate(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  return new Intl.DateTimeFormat("fr-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/**
 * Convertit un timestamp ISO ou objet Date en HH:MM strict en heure de Paris
 */
export function formatToParisTime(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

/**
 * Convertit une date 'YYYY-MM-DD' et heure 'HH:mm' ou 'HH:mm:ss' (fuseau Europe/Paris)
 * en chaîne ISO 8601 UTC absolue (ex: '2026-09-10T07:30:00.000Z').
 * Gère automatiquement et fidèlement les transitions heure d'été (UTC+2) et d'hiver (UTC+1).
 */
export function parisLocalToUtcIso(dateStr: string, timeStr: string): string {
  const formattedTime = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
  const [year, month, day] = dateStr.split("-").map(Number);
  const [hour, minute, second] = formattedTime.split(":").map(Number);

  const guess = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hour12: false,
  });

  const parts = dtf.formatToParts(guess);
  const pYear = Number(parts.find((p) => p.type === "year")?.value || year);
  const pMonth = Number(parts.find((p) => p.type === "month")?.value || month);
  const pDay = Number(parts.find((p) => p.type === "day")?.value || day);
  let pHour = Number(parts.find((p) => p.type === "hour")?.value || hour);
  if (pHour === 24) pHour = 0;
  const pMin = Number(parts.find((p) => p.type === "minute")?.value || minute);

  const parisTimeAtGuess = Date.UTC(pYear, pMonth - 1, pDay, pHour, pMin, second);
  const targetWallTime = Date.UTC(year, month - 1, day, hour, minute, second);
  const diffMs = parisTimeAtGuess - guess.getTime();

  return new Date(targetWallTime - diffMs).toISOString();
}


/**
 * Récupère toutes les séances (Small Group & Privées) et toutes les réservations d'une semaine.
 * SOURCE DE VÉRITÉ : Le planning officiel est défini par `recurring_schedule_templates`.
 * Les réservations réelles proviennent de `class_sessions` -> `bookings`.
 * Protection absolue des séances ayant des réservations réelles existantes.
 */
export async function getAdminWeeklyReservationsData(
  supabase: SupabaseClient,
  mondayStr: string,
  saturdayStr: string
): Promise<AdminWeeklyReservationsData> {
  try {
    // Calcul précis des dates du Lundi au Dimanche (index 0 à 6)
    const mondayParts = mondayStr.split("-").map(Number);
    const dayDateStrings: string[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(Date.UTC(mondayParts[0], mondayParts[1] - 1, mondayParts[2] + i, 12, 0, 0));
      const yyyy = d.getUTCFullYear();
      const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
      const dd = String(d.getUTCDate()).padStart(2, "0");
      dayDateStrings.push(`${yyyy}-${mm}-${dd}`);
    }

    // 1. Récupération des templates récurrents officiels Small Group (SOURCE DE VÉRITÉ)
    const { data: rawTemplates, error: tmplErr } = await supabase
      .from("recurring_schedule_templates")
      .select("id, day_of_week, start_time, end_time, type, discipline, level, max_capacity, is_active, category, target_age_group")
      .eq("is_active", true)
      .eq("type", "small_group")
      .order("day_of_week", { ascending: true })
      .order("start_time", { ascending: true });

    if (tmplErr) {
      console.error("[getAdminWeeklyReservationsData] Erreur templates récurrents :", tmplErr);
    }

    // 2. Récupération des séances physiques de la plage (avec marge 1 jour avant/après pour UTC)
    const rangeStart = new Date(`${mondayStr}T00:00:00Z`);
    rangeStart.setDate(rangeStart.getDate() - 1);
    const rangeEnd = new Date(`${saturdayStr}T23:59:59Z`);
    rangeEnd.setDate(rangeEnd.getDate() + 2);

    const { data: rawSessions, error: sessErr } = await supabase
      .from("class_sessions")
      .select("id, template_id, discipline, type, level, starts_at, ends_at, max_capacity, is_active")
      .gte("starts_at", rangeStart.toISOString())
      .lte("starts_at", rangeEnd.toISOString())
      .order("starts_at", { ascending: true });

    if (sessErr) {
      console.error("[getAdminWeeklyReservationsData] Erreur sessions :", sessErr);
    }

    // Filtrage déterministe en fuseau horaire Europe/Paris
    const weekSessions = (rawSessions || []).filter((s) => {
      const pDate = formatToParisDate(s.starts_at);
      return pDate >= mondayStr && pDate <= saturdayStr;
    });

    const sessionIds = weekSessions.map((s) => s.id);

    // 3. Récupération parallèle des réservations membres et essais associées
    let allBookings: any[] = [];
    let allTrialBookings: any[] = [];

    if (sessionIds.length > 0) {
      const [bookingsRes, trialBookingsRes] = await Promise.all([
        supabase
          .from("bookings")
          .select("id, user_id, class_session_id, status, attendance_status, attended_at, is_late_cancellation, cancellation_reason, created_at")
          .in("class_session_id", sessionIds)
          .order("created_at", { ascending: true }),
        supabase
          .from("trial_bookings")
          .select("id, class_session_id, first_name, last_name, email, phone, status, attendance_status, attended_at, created_at")
          .in("class_session_id", sessionIds)
          .order("created_at", { ascending: true }),
      ]);

      if (bookingsRes.error) {
        console.error("[getAdminWeeklyReservationsData] Erreur bookings :", bookingsRes.error);
      } else {
        allBookings = bookingsRes.data || [];
      }

      if (trialBookingsRes.error) {
        console.warn("[getAdminWeeklyReservationsData] Information trial_bookings :", trialBookingsRes.error.message);
      } else {
        allTrialBookings = trialBookingsRes.data || [];
      }
    }

    // 4. Récupération parallèle des profils, auth et abonnements des membres
    const userIds = Array.from(new Set(allBookings.map((b) => b.user_id)));
    const profilesMap = new Map<string, { first_name?: string | null; last_name?: string | null; phone?: string | null }>();
    const authUsersMap = new Map<string, { email?: string; first_name?: string; last_name?: string; phone?: string }>();
    const userSubsListMap = new Map<
      string,
      Array<{ status: string; planName: string; allowsPrivate: boolean }>
    >();

    if (userIds.length > 0) {
      const authAdmin = (supabase as any).auth?.admin;
      const hasAuthAdmin = authAdmin && typeof authAdmin.listUsers === "function";

      const [profilesRes, authListRes, subsRes] = await Promise.all([
        supabase
          .from("profiles")
          .select("id, first_name, last_name, phone")
          .in("id", userIds),
        hasAuthAdmin ? authAdmin.listUsers() : Promise.resolve({ data: null }),
        supabase
          .from("subscriptions")
          .select("id, user_id, status, started_at, plan:plans(name, type, allows_private)")
          .in("user_id", userIds)
          .order("started_at", { ascending: false }),
      ]);

      if (profilesRes.data) {
        for (const p of profilesRes.data) {
          profilesMap.set(p.id, p);
        }
      }

      if (authListRes?.data?.users) {
        for (const u of authListRes.data.users) {
          if (userIds.includes(u.id)) {
            authUsersMap.set(u.id, {
              email: u.email,
              first_name: u.user_metadata?.first_name,
              last_name: u.user_metadata?.last_name,
              phone: u.user_metadata?.phone || u.phone,
            });
          }
        }
      }

      if (subsRes.data) {
        for (const sub of subsRes.data) {
          const rawPlan = Array.isArray(sub.plan) ? sub.plan[0] : sub.plan;
          if (rawPlan?.name) {
            if (!userSubsListMap.has(sub.user_id)) {
              userSubsListMap.set(sub.user_id, []);
            }
            userSubsListMap.get(sub.user_id)!.push({
              status: sub.status,
              planName: rawPlan.name,
              allowsPrivate: Boolean(rawPlan.allows_private),
            });
          }
        }
      }
    }

    // 5. Indexation des réservations par class_session_id
    const bookingsBySessionId: Record<string, AdminBookingParticipant[]> = {};
    const confirmedCountsMap = new Map<string, number>();

    for (const b of allBookings) {
      const prof = profilesMap.get(b.user_id);
      const authUser = authUsersMap.get(b.user_id);

      const fName = (prof?.first_name || authUser?.first_name || "").trim();
      const lName = (prof?.last_name || authUser?.last_name || "").trim();

      let memberName = "";
      if (fName || lName) {
        memberName = `${fName} ${lName ? lName.toUpperCase() : ""}`.trim();
      } else if (authUser?.email) {
        memberName = authUser.email;
      } else {
        memberName = "Membre";
      }

      const phone = prof?.phone || authUser?.phone || "—";
      const email = authUser?.email;

      const sess = weekSessions.find((s) => s.id === b.class_session_id);
      const isPrivateSession =
        (sess?.type || "").toLowerCase() === "private" ||
        (sess?.discipline || "").toLowerCase().includes("privé");

      const userSubs = userSubsListMap?.get(b.user_id) || [];
      let planName = "";

      if (isPrivateSession) {
        // Chercher en priorité un abonnement privé actif
        const activePrivSub = userSubs.find((s) => s.allowsPrivate && s.status === "active");
        if (activePrivSub) {
          planName = activePrivSub.planName;
        } else {
          // Sinon un abonnement privé quel que soit le statut (ex: paused)
          const anyPrivSub = userSubs.find((s) => s.allowsPrivate);
          if (anyPrivSub) {
            planName = `${anyPrivSub.planName}${anyPrivSub.status !== "active" ? ` (${anyPrivSub.status})` : ""}`;
          }
        }
      }

      if (!planName) {
        const activeSub = userSubs.find((s) => s.status === "active");
        if (activeSub) {
          planName = activeSub.planName;
        } else if (userSubs.length > 0) {
          const firstSub = userSubs[0];
          planName = `${firstSub.planName}${firstSub.status !== "active" ? ` (${firstSub.status})` : ""}`;
        } else {
          planName = "Formule Active";
        }
      }

      let formattedDate = "—";
      if (b.created_at) {
        const d = new Date(b.created_at);
        const day = String(d.getDate()).padStart(2, "0");
        const month = String(d.getMonth() + 1).padStart(2, "0");
        const hours = String(d.getHours()).padStart(2, "0");
        const mins = String(d.getMinutes()).padStart(2, "0");
        formattedDate = `${day}/${month}/${d.getFullYear()} à ${hours}:${mins}`;
      }

      let formattedAttendedAt: string | null = null;
      if (b.attended_at) {
        const ad = new Date(b.attended_at);
        const ah = String(ad.getHours()).padStart(2, "0");
        const am = String(ad.getMinutes()).padStart(2, "0");
        formattedAttendedAt = `${ah}:${am}`;
      }

      let sessionDateFormatted: string | undefined;
      let sessionTimeFormatted: string | undefined;
      if (sess?.starts_at) {
        const sDate = new Date(sess.starts_at);
        sessionDateFormatted = new Intl.DateTimeFormat("fr-FR", {
          timeZone: "Europe/Paris",
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
        }).format(sDate);
        sessionTimeFormatted = formatToParisTime(sess.starts_at);
      }

      const participant: AdminBookingParticipant = {
        bookingId: b.id,
        userId: b.user_id,
        memberName,
        phone,
        email,
        planName,
        status: b.status || "confirmed",
        attendanceStatus: (b.attendance_status as "pending" | "present" | "absent") || "pending",
        attendedAt: formattedAttendedAt,
        createdAt: formattedDate,
        cancellationReason: b.cancellation_reason || null,
        isLateCancellation: Boolean(b.is_late_cancellation),
        sessionId: sess?.id,
        sessionDiscipline: sess?.discipline,
        sessionType: sess?.type || "private",
        sessionLevel: sess?.level || undefined,
        sessionStartsAt: sess?.starts_at,
        sessionEndsAt: sess?.ends_at || undefined,
        sessionDateFormatted,
        sessionTimeFormatted,
      };

      if (!bookingsBySessionId[b.class_session_id]) {
        bookingsBySessionId[b.class_session_id] = [];
      }
      bookingsBySessionId[b.class_session_id].push(participant);

      if (b.status === "confirmed") {
        confirmedCountsMap.set(
          b.class_session_id,
          (confirmedCountsMap.get(b.class_session_id) || 0) + 1
        );
      }
    }

    // 5. bis Ajout des participants aux Cours d'Essai
    for (const tb of allTrialBookings) {
      const sess = weekSessions.find((s) => s.id === tb.class_session_id);
      const fName = (tb.first_name || "").trim();
      const lName = (tb.last_name || "").trim();
      const memberName = `${fName} ${lName ? lName.toUpperCase() : ""}`.trim() || "Prospect Essai";

      let formattedDate = "—";
      if (tb.created_at) {
        const d = new Date(tb.created_at);
        const day = String(d.getDate()).padStart(2, "0");
        const month = String(d.getMonth() + 1).padStart(2, "0");
        const hours = String(d.getHours()).padStart(2, "0");
        const mins = String(d.getMinutes()).padStart(2, "0");
        formattedDate = `${day}/${month}/${d.getFullYear()} à ${hours}:${mins}`;
      }

      let formattedAttendedAt: string | null = null;
      if (tb.attended_at) {
        const ad = new Date(tb.attended_at);
        const ah = String(ad.getHours()).padStart(2, "0");
        const am = String(ad.getMinutes()).padStart(2, "0");
        formattedAttendedAt = `${ah}:${am}`;
      }

      let sessionDateFormatted: string | undefined;
      let sessionTimeFormatted: string | undefined;
      if (sess?.starts_at) {
        const sDate = new Date(sess.starts_at);
        sessionDateFormatted = new Intl.DateTimeFormat("fr-FR", {
          timeZone: "Europe/Paris",
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
        }).format(sDate);
        sessionTimeFormatted = formatToParisTime(sess.starts_at);
      }

      const trialParticipant: AdminBookingParticipant = {
        bookingId: tb.id,
        userId: `trial_${tb.id}`,
        memberName,
        phone: tb.phone || "—",
        email: tb.email,
        planName: "COURS D'ESSAI",
        status: tb.status || "confirmed",
        attendanceStatus: (tb.attendance_status as "pending" | "present" | "absent") || "pending",
        attendedAt: formattedAttendedAt,
        createdAt: formattedDate,
        isTrial: true,
        trialBookingId: tb.id,
        sessionId: sess?.id,
        sessionDiscipline: sess?.discipline,
        sessionType: sess?.type || "small_group",
        sessionLevel: sess?.level || undefined,
        sessionStartsAt: sess?.starts_at,
        sessionEndsAt: sess?.ends_at || undefined,
        sessionDateFormatted,
        sessionTimeFormatted,
      };

      if (!bookingsBySessionId[tb.class_session_id]) {
        bookingsBySessionId[tb.class_session_id] = [];
      }
      bookingsBySessionId[tb.class_session_id].push(trialParticipant);

      if (tb.status === "confirmed") {
        confirmedCountsMap.set(
          tb.class_session_id,
          (confirmedCountsMap.get(tb.class_session_id) || 0) + 1
        );
      }
    }

    // 6. Extraction des Cours Individuels (max_capacity = 6 par défaut)
    const privateSessions: AdminClassSessionSummary[] = [];
    for (const s of weekSessions) {
      const rawType = (s.type || "").toLowerCase().trim();
      const isPriv =
        rawType === "private" ||
        rawType === "prive" ||
        (s.discipline || "").toLowerCase().includes("privé") ||
        (s.discipline || "").toLowerCase().includes("prive");

      if (isPriv) {
        privateSessions.push({
          id: s.id,
          discipline: s.discipline,
          type: "private",
          level: s.level || "Individuel",
          starts_at: s.starts_at,
          ends_at: s.ends_at,
          max_capacity: s.max_capacity || 6,
          bookedCount: confirmedCountsMap.get(s.id) || 0,
          is_active: s.is_active ?? true,
        });
      }
    }

    // 7. Construction du planning officiel SMALL GROUP
    // SOURCE DE VÉRITÉ : Toutes les séances physiques réelles de class_sessions sont incluses
    const physicalSmallGroupSessions = weekSessions.filter((s) => {
      const rawType = (s.type || "").toLowerCase().trim();
      const isPriv =
        rawType === "private" ||
        rawType === "prive" ||
        (s.discipline || "").toLowerCase().includes("privé") ||
        (s.discipline || "").toLowerCase().includes("prive");
      return !isPriv;
    });

    const smallGroupSessions: AdminClassSessionSummary[] = [];
    const coveredSlotsByDateAndHour = new Set<string>();

    // Étape A : Inclusion SYSTÉMATIQUE de toutes les séances physiques Small Group de class_sessions
    for (const ps of physicalSmallGroupSessions) {
      const pDate = formatToParisDate(ps.starts_at);
      const pTime = formatToParisTime(ps.starts_at);
      coveredSlotsByDateAndHour.add(`${pDate}_${pTime}`);

      smallGroupSessions.push({
        id: ps.id,
        discipline: ps.discipline,
        type: "small_group",
        level: ps.level || "Tous niveaux",
        starts_at: ps.starts_at,
        ends_at: ps.ends_at,
        max_capacity: ps.max_capacity || 12,
        bookedCount: confirmedCountsMap.get(ps.id) || 0,
        is_active: ps.is_active ?? true,
      });
    }

    // Étape B : Compléter uniquement les créneaux manquants prévus par les templates récurrents
    for (let dayIdx = 0; dayIdx < 6; dayIdx++) {
      const dayDateStr = dayDateStrings[dayIdx];
      const dayTemplates = (rawTemplates || []).filter((t) => t.day_of_week === dayIdx);

      for (const t of dayTemplates) {
        const tmplStartHm = t.start_time.slice(0, 5);
        const tmplEndHm = t.end_time.slice(0, 5);
        const slotKey = `${dayDateStr}_${tmplStartHm}`;

        // Vérifier si une séance physique existe déjà pour ce jour et cet horaire (ou rattachée par template_id)
        const alreadyCoveredByPhysical = physicalSmallGroupSessions.some((ps) => {
          const pDate = formatToParisDate(ps.starts_at);
          const pTime = formatToParisTime(ps.starts_at);
          return (
            (pDate === dayDateStr && pTime === tmplStartHm) ||
            Boolean(ps.template_id && ps.template_id === t.id && pDate === dayDateStr)
          );
        });

        if (!alreadyCoveredByPhysical && !coveredSlotsByDateAndHour.has(slotKey)) {
          coveredSlotsByDateAndHour.add(slotKey);
          const virtualId = `tmpl_${t.id}_${dayDateStr}`;
          const virtualStartIso = `${dayDateStr}T${tmplStartHm}:00+02:00`;
          const virtualEndIso = `${dayDateStr}T${tmplEndHm}:00+02:00`;

          smallGroupSessions.push({
            id: virtualId,
            discipline: t.discipline,
            type: "small_group",
            level: t.level || "Tous niveaux",
            starts_at: virtualStartIso,
            ends_at: virtualEndIso,
            max_capacity: t.max_capacity || 12,
            bookedCount: 0,
            is_active: true,
          });
        }
      }
    }

    // Tri chronologique des séances Small Group
    smallGroupSessions.sort(
      (a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime()
    );

    return {
      weekMonday: mondayStr,
      weekSaturday: saturdayStr,
      smallGroupSessions,
      privateSessions,
      bookingsBySessionId,
    };
  } catch (err) {
    console.error("[getAdminWeeklyReservationsData] Exception :", err);
    return {
      weekMonday: mondayStr,
      weekSaturday: saturdayStr,
      smallGroupSessions: [],
      privateSessions: [],
      bookingsBySessionId: {},
    };
  }
}

/**
 * Pointe la présence d'un membre à une séance via la RPC admin_mark_attendance (Admin uniquement)
 */
export async function markAttendanceAdmin(
  supabase: SupabaseClient,
  bookingId: string,
  status: "pending" | "present" | "absent"
): Promise<{ success: boolean; error?: string; attendanceStatus?: string; attendedAt?: string | null }> {
  const { data, error } = await supabase.rpc("admin_mark_attendance", {
    p_booking_id: bookingId,
    p_status: status,
  });

  if (error) {
    console.error("Erreur RPC admin_mark_attendance :", error);
    return { success: false, error: error.message };
  }

  if (data && typeof data === "object") {
    if (!data.success) {
      return {
        success: false,
        error: (data.error as string) || "Impossible d'enregistrer l'émargement.",
      };
    }

    return {
      success: true,
      attendanceStatus: data.attendance_status as string,
      attendedAt: data.attended_at as string | null,
    };
  }

  return { success: false, error: "Réponse inattendue du serveur." };
}

/**
 * Pointe la présence d'un prospect de cours d'essai via la RPC admin_mark_trial_attendance (Admin uniquement)
 */
export async function markTrialAttendanceAdmin(
  supabase: SupabaseClient,
  trialBookingId: string,
  status: "pending" | "present" | "absent" | "cancelled"
): Promise<{ success: boolean; error?: string; attendanceStatus?: string; attendedAt?: string | null }> {
  const { data, error } = await supabase.rpc("admin_mark_trial_attendance", {
    p_trial_booking_id: trialBookingId,
    p_status: status,
  });

  if (error) {
    console.error("Erreur RPC admin_mark_trial_attendance :", error);
    return { success: false, error: error.message };
  }

  if (data && typeof data === "object") {
    const res = data as Record<string, unknown>;
    if (!res.success) {
      return {
        success: false,
        error: (res.error as string) || "Impossible d'enregistrer l'émargement du cours d'essai.",
      };
    }

    return {
      success: true,
      attendanceStatus: res.attendance_status as string,
      attendedAt: res.attended_at as string | null,
    };
  }

  return { success: false, error: "Réponse inattendue du serveur." };
}

/**
 * Annule un cours d'essai côté Admin via la RPC admin_cancel_trial_booking
 */
export async function cancelTrialBookingAdmin(
  supabase: SupabaseClient,
  trialBookingId: string,
  reason?: string
): Promise<{ success: boolean; error?: string }> {
  // L'annulation administrative passe impérativement par la route serveur
  // pour garantir le passage à 'cancelled', la libération de la place,
  // et l'envoi systématique des deux e-mails Resend (prospect et administrateur).
  // Aucun fallback direct n'est autorisé afin d'éviter toute annulation silencieuse sans emails.
  try {
    const res = await fetch("/api/admin/trial-bookings/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trialBookingId, reason }),
    });

    const data = await res.json();

    if (!res.ok || !data.success) {
      return {
        success: false,
        error:
          data.message ||
          data.error ||
          "Échec lors de l'annulation administrative. Les e-mails de notification n'ont pas pu être garantis.",
      };
    }

    return { success: true };
  } catch (fetchErr) {
    console.error("Erreur réseau route /api/admin/trial-bookings/cancel :", fetchErr);
    return {
      success: false,
      error:
        "Erreur de communication avec le serveur. L'annulation n'a pas été effectuée afin d'éviter toute désynchronisation des notifications par e-mail.",
    };
  }
}

/**
 * Créer une nouvelle séance dans public.class_sessions (Admin uniquement)
 */
export async function createClassSessionAdmin(
  supabase: SupabaseClient,
  formData: AdminSessionFormData
): Promise<{ success: boolean; data?: unknown; error?: string }> {
  const { data, error } = await supabase
    .from("class_sessions")
    .insert([
      {
        discipline: formData.discipline.trim(),
        type: formData.type,
        level: formData.level?.trim() || null,
        starts_at: formData.starts_at,
        ends_at: formData.ends_at,
        max_capacity: formData.max_capacity || (formData.type === "private" ? 6 : 12),
        is_active: formData.is_active ?? true,
      },
    ])
    .select("id")
    .single();

  if (error) {
    console.error("Erreur création class_sessions par admin :", error);
    return { success: false, error: error.message };
  }

  return { success: true, data };
}

/**
 * Mettre à jour une séance existante dans public.class_sessions (Admin uniquement)
 */
export async function updateClassSessionAdmin(
  supabase: SupabaseClient,
  sessionId: string,
  formData: Partial<AdminSessionFormData>
): Promise<{ success: boolean; error?: string }> {
  const payload: Record<string, unknown> = {};
  if (formData.discipline !== undefined) payload.discipline = formData.discipline.trim();
  if (formData.type !== undefined) payload.type = formData.type;
  if (formData.level !== undefined) payload.level = formData.level?.trim() || null;
  if (formData.starts_at !== undefined) payload.starts_at = formData.starts_at;
  if (formData.ends_at !== undefined) payload.ends_at = formData.ends_at;
  if (formData.max_capacity !== undefined) payload.max_capacity = formData.max_capacity;
  if (formData.is_active !== undefined) payload.is_active = formData.is_active;

  const { error } = await supabase
    .from("class_sessions")
    .update(payload)
    .eq("id", sessionId);

  if (error) {
    console.error("Erreur modification class_sessions par admin :", error);
    return { success: false, error: error.message };
  }

  return { success: true };
}

/**
 * Activer ou désactiver une séance (Admin uniquement)
 */
export async function toggleClassSessionActiveAdmin(
  supabase: SupabaseClient,
  sessionId: string,
  isActive: boolean
): Promise<{ success: boolean; error?: string }> {
  const { error } = await supabase
    .from("class_sessions")
    .update({ is_active: isActive })
    .eq("id", sessionId);

  if (error) {
    console.error("Erreur changement statut class_sessions par admin :", error);
    return { success: false, error: error.message };
  }

  return { success: true };
}

/**
 * Récupère l'ensemble des abonnements, formules et membres pour la gestion Admin
 */
export async function getAdminSubscriptionsData(
  supabase: SupabaseClient
): Promise<AdminSubscriptionsData> {
  try {
    // DIAGNOSTIC TEMPORAIRE AUTH
    const { data: authUser, error: authUserError } = await supabase.auth.getUser();
    const userRole = authUser?.user?.app_metadata?.role;
    console.log("DIAGNOSTIC AUTH ADMIN >>>", {
      userId: authUser?.user?.id ?? "N/A",
      email: authUser?.user?.email ?? "N/A",
      app_metadata_role: userRole ?? "AUCUN_ROLE",
      user_metadata_role: authUser?.user?.user_metadata?.role ?? "N/A",
      auth_error: authUserError?.message ?? null,
    });

    // 1. Récupérer toutes les formules depuis public.plans (diagnostic exhaustif select *)
    const { data: plansData, error: plansError } = await supabase
      .from("plans")
      .select("*")
      .order("name", { ascending: true });

    console.log("DIAGNOSTIC PLANS COMPLET >>>", {
      count: plansData?.length ?? 0,
      raw_rows: plansData ?? [],
      error: plansError
        ? `message=${plansError.message} | code=${plansError.code} | details=${plansError.details} | hint=${plansError.hint}`
        : null,
    });

    const plans: AdminPlanItem[] = (plansData || []).map((p: Record<string, unknown>) => ({
      id: (p.id as string) || "",
      name: (p.name as string) || (p.title as string) || "Formule",
      code: (p.code as string) || null,
      type: (((p.type as string) || (p.category as string) || "small_group") as string).toLowerCase(),
      commitment: (p.commitment as "monthly" | "annual" | null) || "monthly",
      price_cents: typeof p.price_cents === "number" ? p.price_cents : 0,
      private_sessions_per_period: typeof p.private_sessions_per_period === "number" ? p.private_sessions_per_period : null,
      allows_private: typeof p.allows_private === "boolean" ? p.allows_private : null,
      allows_small_group: typeof p.allows_small_group === "boolean" ? p.allows_small_group : null,
      allows_collective: typeof p.allows_collective === "boolean" ? p.allows_collective : null,
      is_active: p.is_active !== false,
      display_order: typeof p.display_order === "number" ? p.display_order : 0,
    }));

    // 2. Récupérer tous les membres depuis public.profiles (diagnostic exhaustif select *)
    const { data: profilesData, error: profilesError } = await supabase
      .from("profiles")
      .select("*");

    console.log("DIAGNOSTIC PROFILES COMPLET >>>", {
      count: profilesData?.length ?? 0,
      columns_found: profilesData && profilesData.length > 0 ? Object.keys(profilesData[0]) : [],
      raw_rows: profilesData ?? [],
      error: profilesError
        ? `message=${profilesError.message} | code=${profilesError.code} | details=${profilesError.details} | hint=${profilesError.hint}`
        : null,
    });

    const members: AdminMemberOption[] = (profilesData || []).map((p: Record<string, unknown>) => ({
      id: (p.id as string) || "",
      first_name: (p.first_name as string) || (p.firstname as string) || (p.name as string) || "",
      last_name: (p.last_name as string) || (p.lastname as string) || "",
      phone: (p.phone as string) || (p.telephone as string) || null,
    }));

    const profilesMap = new Map<string, { first_name: string; last_name: string; phone: string }>();
    for (const m of members) {
      profilesMap.set(m.id, {
        first_name: m.first_name,
        last_name: m.last_name,
        phone: m.phone || "—",
      });
    }

    const plansMap = new Map<string, AdminPlanItem>();
    for (const p of plans) {
      plansMap.set(p.id, p);
    }

    // 3. Récupérer tous les abonnements depuis public.subscriptions
    const { data: subsData, error: subsError } = await supabase
      .from("subscriptions")
      .select(
        "id, user_id, plan_id, status, started_at, ends_at, created_at, plan:plans(id, name, type, commitment, allows_private, allows_small_group, allows_collective)"
      )
      .order("created_at", { ascending: false });

    if (subsError) {
      const errorDetails = [
        `message=${subsError.message ?? "N/A"}`,
        `code=${subsError.code ?? "N/A"}`,
        `details=${subsError.details ?? "N/A"}`,
        `hint=${subsError.hint ?? "N/A"}`,
      ].join(" | ");

      console.error("ERREUR SUPABASE SUBSCRIPTIONS >>> " + errorDetails);
    }

    let activeSmallGroupCount = 0;
    let activePrivateCount = 0;
    let pausedCount = 0;
    let expiredCount = 0;

    const subscriptions: AdminSubscriptionItem[] = [];

    if (subsData) {
      for (const s of subsData as Record<string, unknown>[]) {
        const rawPlan = Array.isArray(s.plan) ? s.plan[0] : (s.plan as Record<string, unknown> | null);
        const planId = (s.plan_id as string) || (rawPlan?.id as string) || "";
        const fallbackPlan = plansMap.get(planId);

        const planName = (rawPlan?.name as string) || fallbackPlan?.name || "Formule non définie";
        const planType = ((rawPlan?.type as string) || fallbackPlan?.type || "small_group").toLowerCase();

        const prof = profilesMap.get(s.user_id as string);
        const firstName = prof?.first_name || "";
        const lastName = prof?.last_name || "";
        const memberName = `${firstName} ${lastName}`.trim() || "Membre";
        const phone = prof?.phone || "—";

        const rawStatus = (s.status as string) || "active";
        let status: "active" | "paused" | "expired" | "cancelled" = "active";
        if (rawStatus === "suspended" || rawStatus === "paused") {
          status = "paused";
          pausedCount++;
        } else if (rawStatus === "expired") {
          status = "expired";
          expiredCount++;
        } else if (rawStatus === "cancelled") {
          status = "cancelled";
        } else {
          status = "active";
          const isPriv =
            planType === "private" ||
            planType === "prive" ||
            ((rawPlan as any)?.code || fallbackPlan?.code || "").startsWith("priv_") ||
            planName.toLowerCase().includes("privé") ||
            planName.toLowerCase().includes("individuel");
          if (!isPriv) {
            activeSmallGroupCount++;
          } else {
            activePrivateCount++;
          }
        }

        subscriptions.push({
          id: s.id as string,
          userId: s.user_id as string,
          memberName,
          firstName,
          lastName,
          phone,
          planId,
          planName,
          planType,
          status,
          started_at: (s.started_at as string) || (s.created_at as string) || new Date().toISOString(),
          ends_at: (s.ends_at as string) || null,
          created_at: (s.created_at as string) || new Date().toISOString(),
        });
      }
    }

    return {
      subscriptions,
      plans,
      members,
      stats: {
        totalCount: subscriptions.length,
        activeSmallGroupCount,
        activePrivateCount,
        pausedCount,
        suspendedCount: pausedCount,
        expiredCount,
      },
    };
  } catch (err) {
    console.error("Erreur getAdminSubscriptionsData :", err);
    return {
      subscriptions: [],
      plans: [],
      members: [],
      stats: {
        totalCount: 0,
        activeSmallGroupCount: 0,
        activePrivateCount: 0,
        pausedCount: 0,
        suspendedCount: 0,
        expiredCount: 0,
      },
    };
  }
}

/**
 * Créer / Attribuer un abonnement à un membre (Admin uniquement)
 */
export async function createSubscriptionAdmin(
  supabase: SupabaseClient,
  payload: CreateSubscriptionPayload
): Promise<{ success: boolean; data?: unknown; error?: string }> {
  try {
    if (!payload.userId) {
      return { success: false, error: "Veuillez sélectionner un membre." };
    }
    if (!payload.planId) {
      return { success: false, error: "Veuillez sélectionner une formule." };
    }
    if (!payload.started_at) {
      return { success: false, error: "Veuillez renseigner une date de début." };
    }

    if (payload.ends_at) {
      const startMs = new Date(payload.started_at).getTime();
      const endMs = new Date(payload.ends_at).getTime();
      if (endMs <= startMs) {
        return { success: false, error: "La date de fin doit être postérieure à la date de début." };
      }
    }

    const rawStatus = payload.status || "active";
    const dbStatus = rawStatus === ("suspended" as string) ? "paused" : rawStatus;

    const insertData: Record<string, unknown> = {
      user_id: payload.userId,
      plan_id: payload.planId,
      status: dbStatus,
      started_at: payload.started_at,
      ends_at: payload.ends_at || null,
    };

    const { data, error } = await supabase
      .from("subscriptions")
      .insert([insertData])
      .select("id")
      .single();

    if (error) {
      console.error("Erreur création abonnement :", error);
      return { success: false, error: error.message };
    }

    return { success: true, data };
  } catch (err) {
    console.error("Erreur createSubscriptionAdmin :", err);
    return { success: false, error: (err as Error).message || "Erreur inconnue." };
  }
}

/**
 * Modifier un abonnement existant (Admin uniquement)
 */
export async function updateSubscriptionAdmin(
  supabase: SupabaseClient,
  subscriptionId: string,
  payload: UpdateSubscriptionPayload
): Promise<{ success: boolean; error?: string }> {
  try {
    if (!subscriptionId) {
      return { success: false, error: "Identifiant d'abonnement manquant." };
    }

    if (payload.started_at && payload.ends_at) {
      const startMs = new Date(payload.started_at).getTime();
      const endMs = new Date(payload.ends_at).getTime();
      if (endMs <= startMs) {
        return { success: false, error: "La date de fin doit être postérieure à la date de début." };
      }
    }

    const updateData: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (payload.planId !== undefined) {
      updateData.plan_id = payload.planId;

      // Synchronisation déterministe du quota de séances privées selon la formule choisie
      const { data: targetPlan } = await supabase
        .from("plans")
        .select("type, private_sessions_per_period")
        .eq("id", payload.planId)
        .maybeSingle();

      if (targetPlan) {
        if (targetPlan.type === "private") {
          updateData.private_sessions_quota = targetPlan.private_sessions_per_period || 8;
        } else {
          updateData.private_sessions_quota = null;
        }
      }
    }
    if (payload.status !== undefined) {
      updateData.status = payload.status === ("suspended" as string) ? "paused" : payload.status;
    }
    if (payload.started_at !== undefined) updateData.started_at = payload.started_at;
    if (payload.ends_at !== undefined) updateData.ends_at = payload.ends_at;

    const { error } = await supabase
      .from("subscriptions")
      .update(updateData)
      .eq("id", subscriptionId);

    if (error) {
      console.error("Erreur modification abonnement :", error);
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err) {
    console.error("Erreur updateSubscriptionAdmin :", err);
    return { success: false, error: (err as Error).message || "Erreur inconnue." };
  }
}

/**
 * Changer le statut d'un abonnement (Admin uniquement)
 */
export async function toggleSubscriptionStatusAdmin(
  supabase: SupabaseClient,
  subscriptionId: string,
  newStatus: "active" | "paused" | "expired" | "cancelled"
): Promise<{ success: boolean; error?: string }> {
  try {
    const dbStatus = newStatus === ("suspended" as string) ? "paused" : newStatus;
    const { error } = await supabase
      .from("subscriptions")
      .update({ status: dbStatus })
      .eq("id", subscriptionId);

    if (error) {
      console.error("Erreur changement statut abonnement :", error);
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err) {
    console.error("Erreur toggleSubscriptionStatusAdmin :", err);
    return { success: false, error: (err as Error).message || "Erreur inconnue." };
  }
}

/**
 * Récupère la liste complète des formules pour l'administration (/admin/formules)
 */
export async function getAdminPlansData(
  supabase: SupabaseClient
): Promise<AdminPlanItem[]> {
  try {
    const { data, error } = await supabase
      .from("plans")
      .select(
        "id, name, code, type, tier, commitment, price_cents, private_sessions_per_period, allows_private, allows_small_group, allows_collective, is_active, is_digital_plan, display_order, description, features, badge_text, created_at, updated_at"
      )
      .order("display_order", { ascending: true })
      .order("name", { ascending: true });

    if (error) {
      console.error("Erreur getAdminPlansData :", {
        message: error.message,
        code: error.code,
        details: error.details,
        hint: error.hint,
      });
      return [];
    }

    return (data || []).map((p: Record<string, unknown>) => {
      const code = typeof p.code === "string" ? p.code : null;
      const tier = typeof p.tier === "string" ? p.tier : null;
      const rawCommitment =
        typeof p.commitment === "string" && p.commitment.trim() !== ""
          ? p.commitment.trim().toLowerCase()
          : null;
      const isPack = isCreditPackPlan({ code, tier, commitment: rawCommitment });
      const commitment = isPack ? rawCommitment : rawCommitment || "monthly";

      return {
        id: (p.id as string) || "",
        name: (p.name as string) || "Formule",
        code,
        type: (((p.type as string) || "small_group") as string).toLowerCase(),
        tier,
        commitment,
        price_cents: typeof p.price_cents === "number" ? p.price_cents : 0,
        private_sessions_per_period:
          typeof p.private_sessions_per_period === "number"
            ? p.private_sessions_per_period
            : null,
        allows_private: typeof p.allows_private === "boolean" ? p.allows_private : null,
        allows_small_group:
          typeof p.allows_small_group === "boolean" ? p.allows_small_group : null,
        allows_collective:
          typeof p.allows_collective === "boolean" ? p.allows_collective : null,
        is_active: p.is_active !== false,
        is_digital_plan: p.is_digital_plan === true,
        display_order: typeof p.display_order === "number" ? p.display_order : 0,
        description:
          typeof p.description === "string" && p.description.trim() !== ""
            ? p.description.trim()
            : null,
        features: normalizePlanFeatures(p.features),
        badge_text:
          typeof p.badge_text === "string" && p.badge_text.trim() !== ""
            ? p.badge_text.trim()
            : null,
        created_at: (p.created_at as string) || undefined,
        updated_at: (p.updated_at as string) || undefined,
      };
    });
  } catch (err) {
    console.error("Erreur getAdminPlansData :", err);
    return [];
  }
}

/**
 * Modifier une formule existante (Admin uniquement)
 */
export async function updatePlanAdmin(
  supabase: SupabaseClient,
  planId: string,
  payload: UpdatePlanPayload
): Promise<{ success: boolean; error?: string }> {
  try {
    if (!planId || typeof planId !== "string" || planId.trim() === "") {
      return { success: false, error: "Identifiant de la formule manquant." };
    }

    const { data: existingPlan, error: fetchError } = await supabase
      .from("plans")
      .select("id, code, type, tier, commitment, private_sessions_per_period")
      .eq("id", planId)
      .maybeSingle();

    if (fetchError) {
      console.error("Erreur lecture formule existante :", fetchError);
      return { success: false, error: fetchError.message };
    }

    if (!existingPlan) {
      return { success: false, error: "Formule introuvable." };
    }

    const existingCode = String(existingPlan.code || "").trim().toLowerCase();
    if (existingCode === "kid_boxing_season" || existingCode === "kid_boxing") {
      return {
        success: false,
        error:
          "La ligne historique Kid Boxing (kid_boxing_season) est protégée contre toute modification accidentelle. Les tarifs officiels Kid Boxing (350 € Enfant seul / 499 € Parent + Enfants) sont gérés par le module dédié /admin/kid-boxing.",
      };
    }

    const existingType = String(existingPlan.type || "").toLowerCase();
    const isCreditPack = isCreditPackPlan({
      code: typeof existingPlan.code === "string" ? existingPlan.code : null,
      tier: typeof existingPlan.tier === "string" ? existingPlan.tier : null,
      commitment: typeof existingPlan.commitment === "string" ? existingPlan.commitment : null,
    });

    const updateData: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (payload.name !== undefined) {
      if (typeof payload.name !== "string") {
        return { success: false, error: "Le nom de la formule est invalide." };
      }
      const trimmedName = payload.name.trim();
      if (trimmedName.length < 2) {
        return {
          success: false,
          error: "Le nom de la formule doit contenir au moins 2 caractères.",
        };
      }
      if (trimmedName.length > 120) {
        return {
          success: false,
          error: "Le nom de la formule ne doit pas dépasser 120 caractères.",
        };
      }
      updateData.name = trimmedName;
    }

    if (payload.price_cents !== undefined) {
      if (
        typeof payload.price_cents !== "number" ||
        !Number.isFinite(payload.price_cents) ||
        payload.price_cents < 0
      ) {
        return {
          success: false,
          error: "Le tarif doit être un montant positif ou nul.",
        };
      }
      updateData.price_cents = Math.round(payload.price_cents);
    }

    if (payload.commitment !== undefined) {
      if (isCreditPack) {
        if (payload.commitment !== null) {
          const normalizedCommitment = String(payload.commitment).trim().toLowerCase();
          if (normalizedCommitment !== "" && normalizedCommitment !== "once") {
            return {
              success: false,
              error:
                "Les packs de crédits conservent obligatoirement leur statut d'achat unique et ne peuvent pas passer en engagement mensuel ou annuel.",
            };
          }
        }
        // IMPORTANT (ENUM public.commitment_type = 'monthly' | 'annual' en Production) :
        // Ne jamais écrire la colonne `commitment` (ni "once") pour un pack de crédits
        // afin de préserver exactement la valeur présente en base (NULL en production).
      } else {
        const normalizedCommitment = String(payload.commitment || "").trim().toLowerCase();
        if (normalizedCommitment !== "monthly" && normalizedCommitment !== "annual") {
          return {
            success: false,
            error: "Le type d'engagement doit être « monthly » ou « annual ».",
          };
        }
        updateData.commitment = normalizedCommitment;
      }
    }

    if (payload.private_sessions_per_period !== undefined) {
      if (existingType === "private") {
        if (
          typeof payload.private_sessions_per_period !== "number" ||
          !(ALLOWED_PRIVATE_SESSIONS_PER_PERIOD as readonly number[]).includes(
            payload.private_sessions_per_period
          )
        ) {
          return {
            success: false,
            error: "Le nombre de séances privées autorisé est strictement de 8 ou 12.",
          };
        }
        updateData.private_sessions_per_period = payload.private_sessions_per_period;
      } else if (payload.private_sessions_per_period !== null) {
        return {
          success: false,
          error:
            "Le nombre de séances privées ne s'applique qu'aux formules de type « private ».",
        };
      } else {
        updateData.private_sessions_per_period = null;
      }
    }

    if (payload.description !== undefined) {
      if (payload.description === null) {
        updateData.description = null;
      } else if (typeof payload.description !== "string") {
        return { success: false, error: "La description est invalide." };
      } else {
        const trimmedDesc = payload.description.trim();
        if (trimmedDesc.length > 1000) {
          return {
            success: false,
            error: "La description ne doit pas dépasser 1000 caractères.",
          };
        }
        updateData.description = trimmedDesc === "" ? null : trimmedDesc;
      }
    }

    if (payload.badge_text !== undefined) {
      if (payload.badge_text === null) {
        updateData.badge_text = null;
      } else if (typeof payload.badge_text !== "string") {
        return { success: false, error: "Le badge commercial est invalide." };
      } else {
        const trimmedBadge = payload.badge_text.trim();
        if (trimmedBadge.length > 80) {
          return {
            success: false,
            error: "Le badge commercial ne doit pas dépasser 80 caractères.",
          };
        }
        updateData.badge_text = trimmedBadge === "" ? null : trimmedBadge;
      }
    }

    if (payload.display_order !== undefined) {
      if (
        typeof payload.display_order !== "number" ||
        !Number.isInteger(payload.display_order) ||
        payload.display_order < 0 ||
        payload.display_order > 9999
      ) {
        return {
          success: false,
          error: "L'ordre d'affichage doit être un nombre entier compris entre 0 et 9999.",
        };
      }
      updateData.display_order = payload.display_order;
    }

    if (payload.features !== undefined) {
      if (!Array.isArray(payload.features)) {
        return {
          success: false,
          error: "La liste des avantages doit être un tableau de textes.",
        };
      }
      const sanitizedFeatures: string[] = [];
      for (const rawItem of payload.features) {
        if (typeof rawItem !== "string") {
          return {
            success: false,
            error: "Chaque avantage doit être une chaîne de caractères valide.",
          };
        }
        const trimmed = rawItem.trim();
        if (trimmed.length === 0) continue;
        if (trimmed.length > 200) {
          return {
            success: false,
            error: "Chaque avantage ne doit pas dépasser 200 caractères.",
          };
        }
        sanitizedFeatures.push(trimmed);
      }
      if (sanitizedFeatures.length > 25) {
        return {
          success: false,
          error: "Une formule ne peut pas contenir plus de 25 avantages.",
        };
      }
      updateData.features = sanitizedFeatures;
    }

    if (payload.is_active !== undefined) {
      if (typeof payload.is_active !== "boolean") {
        return { success: false, error: "Le statut actif/inactif est invalide." };
      }
      updateData.is_active = payload.is_active;
    }

    // Protection stricte : les champs techniques ne sont jamais modifiés depuis l'admin formules
    delete updateData.code;
    delete updateData.tier;
    delete updateData.type;
    delete updateData.stripe_price_id;
    delete updateData.stripe_product_id;

    const { error } = await supabase
      .from("plans")
      .update(updateData)
      .eq("id", planId);

    if (error) {
      console.error("Erreur modification formule :", error);
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err) {
    console.error("Erreur updatePlanAdmin :", err);
    return { success: false, error: (err as Error).message || "Erreur inconnue." };
  }
}

/**
 * Activer ou Désactiver une formule (Admin uniquement)
 */
export async function togglePlanStatusAdmin(
  supabase: SupabaseClient,
  planId: string,
  isActive: boolean
): Promise<{ success: boolean; error?: string }> {
  try {
    if (!planId || typeof planId !== "string" || planId.trim() === "") {
      return { success: false, error: "Identifiant de la formule manquant." };
    }

    if (typeof isActive !== "boolean") {
      return { success: false, error: "Statut de la formule invalide." };
    }

    const { data: existingPlan, error: fetchError } = await supabase
      .from("plans")
      .select("id, code")
      .eq("id", planId)
      .maybeSingle();

    if (fetchError) {
      console.error("Erreur lecture formule pour changement de statut :", fetchError);
      return { success: false, error: fetchError.message };
    }

    const existingCode = String(existingPlan?.code || "").trim().toLowerCase();
    if (existingCode === "kid_boxing_season" || existingCode === "kid_boxing") {
      return {
        success: false,
        error:
          "La ligne historique Kid Boxing (kid_boxing_season) est protégée : son statut ne peut pas être modifié depuis /admin/formules.",
      };
    }

    const { error } = await supabase
      .from("plans")
      .update({
        is_active: isActive,
        updated_at: new Date().toISOString(),
      })
      .eq("id", planId);

    if (error) {
      console.error("Erreur toggle statut formule :", error);
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err) {
    console.error("Erreur togglePlanStatusAdmin :", err);
    return { success: false, error: (err as Error).message || "Erreur inconnue." };
  }
}

/**
 * Récupère l'ensemble des membres, leurs abonnements et leurs réservations pour /admin/membres
 */
export async function getAdminMembersData(
  supabase: SupabaseClient
): Promise<AdminMembersPageData> {
  try {
    // 1. & 2. & 3. & 4. & 5. & 6. Récupération parallèle des profils, abonnements, réservations, formules, packs de crédits et transactions
    const [profilesRes, subscriptionsRes, bookingsRes, plansRes, creditPacksRes, creditTxRes] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, first_name, last_name, phone, created_at, updated_at")
        .order("last_name", { ascending: true })
        .order("first_name", { ascending: true }),
      supabase
        .from("subscriptions")
        .select(
          "id, user_id, plan_id, status, started_at, ends_at, private_sessions_quota, created_at, plan:plans(id, name, type, price_cents, commitment, private_sessions_per_period, allows_private, allows_small_group, allows_collective)"
        )
        .order("created_at", { ascending: false }),
      supabase
        .from("bookings")
        .select("id, user_id, class_session_id, status, created_at, class_session:class_sessions(id, discipline, type, starts_at, ends_at)")
        .order("created_at", { ascending: false }),
      supabase
        .from("plans")
        .select("id, name, code, type, commitment, price_cents, private_sessions_per_period, allows_private, allows_small_group, allows_collective, is_active, display_order")
        .order("display_order", { ascending: true }),
      supabase
        .from("member_session_credits")
        .select("id, user_id, plan_id, total_credits, remaining_credits, status, starts_at, expires_at, created_at, plan:plans(name)")
        .order("created_at", { ascending: false }),
      supabase
        .from("session_credit_transactions")
        .select("id, credit_pack_id, user_id, delta, transaction_type, reason, created_at")
        .order("created_at", { ascending: false }),
    ]);

    const profilesData = profilesRes.data;
    if (profilesRes.error) {
      console.error("Erreur getAdminMembersData (profiles) :", profilesRes.error);
    }

    const subscriptionsData = subscriptionsRes.data;
    if (subscriptionsRes.error) {
      console.error("Erreur getAdminMembersData (subscriptions) :", subscriptionsRes.error);
    }

    const bookingsData = bookingsRes.data;
    if (bookingsRes.error) {
      console.error("Erreur getAdminMembersData (bookings) :", bookingsRes.error);
    }

    const plansData = plansRes.data;
    if (plansRes.error) {
      console.error("Erreur getAdminMembersData (plans) :", plansRes.error);
    }

    const creditPacksData = creditPacksRes.data || [];
    const creditTxData = creditTxRes.data || [];

    const plans: AdminPlanItem[] = (plansData || []).map((p: Record<string, unknown>) => ({
      id: (p.id as string) || "",
      name: (p.name as string) || "Formule",
      code: (p.code as string) || null,
      type: (((p.type as string) || "small_group") as string).toLowerCase(),
      commitment: (p.commitment as "monthly" | "annual" | null) || "monthly",
      price_cents: typeof p.price_cents === "number" ? p.price_cents : 0,
      private_sessions_per_period: typeof p.private_sessions_per_period === "number" ? p.private_sessions_per_period : null,
      allows_private: typeof p.allows_private === "boolean" ? p.allows_private : null,
      allows_small_group: typeof p.allows_small_group === "boolean" ? p.allows_small_group : null,
      allows_collective: typeof p.allows_collective === "boolean" ? p.allows_collective : null,
      is_active: p.is_active !== false,
      display_order: typeof p.display_order === "number" ? p.display_order : 0,
    }));

    // Indexer les abonnements par user_id
    const subsByUser: Record<string, AdminMemberDetail["subscriptions"]> = {};
    const activeSubByUser: Record<string, AdminMemberDetail["activeSubscription"]> = {};

    for (const sub of subscriptionsData || []) {
      const uId = sub.user_id;
      if (!uId) continue;

      const rawPlan = Array.isArray(sub.plan) ? sub.plan[0] : sub.plan;
      const rawStatus = (sub.status as string) || "active";
      const subStatus: "active" | "paused" | "expired" | "cancelled" =
        rawStatus === "suspended" || rawStatus === "paused" ? "paused" : (rawStatus as any);

      const subItem = {
        id: sub.id,
        planId: sub.plan_id || rawPlan?.id || "",
        planName: rawPlan?.name || "Formule Inconnue",
        planType: (rawPlan?.type || "small_group").toLowerCase(),
        status: subStatus,
        started_at: sub.started_at,
        ends_at: sub.ends_at || null,
        private_sessions_quota: typeof sub.private_sessions_quota === "number" ? sub.private_sessions_quota : null,
        created_at: sub.created_at || sub.started_at,
      };

      if (!subsByUser[uId]) {
        subsByUser[uId] = [];
      }
      subsByUser[uId].push(subItem);

      if (subItem.status === "active" && !activeSubByUser[uId]) {
        activeSubByUser[uId] = subItem;
      }
    }

    // Indexer les réservations par user_id
    const bookingsByUser: Record<string, AdminMemberDetail["bookings"]> = {};

    for (const b of bookingsData || []) {
      const uId = b.user_id;
      if (!uId) continue;

      const rawSession = Array.isArray(b.class_session) ? b.class_session[0] : b.class_session;
      const bItem = {
        id: b.id,
        discipline: rawSession?.discipline || "Séance",
        sessionType: rawSession?.type || "small_group",
        starts_at: rawSession?.starts_at || b.created_at,
        ends_at: rawSession?.ends_at || null,
        status: b.status || "confirmed",
        created_at: b.created_at,
      };

      if (!bookingsByUser[uId]) {
        bookingsByUser[uId] = [];
      }
      bookingsByUser[uId].push(bItem);
    }

    // Indexer les packs de crédits par user_id
    const creditPacksByUser: Record<string, NonNullable<AdminMemberDetail["creditPacks"]>> = {};
    for (const pack of creditPacksData) {
      const uId = pack.user_id;
      if (!uId) continue;
      const rawPlan = Array.isArray(pack.plan) ? pack.plan[0] : pack.plan;
      const packItem = {
        id: pack.id,
        planName: rawPlan?.name || "Pack de séances",
        totalCredits: pack.total_credits || 0,
        remainingCredits: pack.remaining_credits || 0,
        status: pack.status || "active",
        starts_at: pack.starts_at,
        expires_at: pack.expires_at,
        created_at: pack.created_at,
      };
      if (!creditPacksByUser[uId]) {
        creditPacksByUser[uId] = [];
      }
      creditPacksByUser[uId].push(packItem);
    }

    // Indexer les transactions de crédits par user_id
    const creditTxByUser: Record<string, NonNullable<AdminMemberDetail["creditTransactions"]>> = {};
    for (const tx of creditTxData) {
      const uId = tx.user_id;
      if (!uId) continue;
      const txItem = {
        id: tx.id,
        credit_pack_id: tx.credit_pack_id,
        delta: tx.delta,
        transaction_type: tx.transaction_type,
        reason: tx.reason,
        created_at: tx.created_at,
      };
      if (!creditTxByUser[uId]) {
        creditTxByUser[uId] = [];
      }
      creditTxByUser[uId].push(txItem);
    }

    // Assembler la liste des membres
    const members: AdminMemberDetail[] = (profilesData || []).map((p) => {
      const fName = (p.first_name || "").trim();
      const lName = (p.last_name || "").trim();
      let fullName = `${lName} ${fName}`.trim();
      if (!fullName) {
        fullName = `Membre #${p.id.slice(0, 6)}`;
      }

      const userSubs = subsByUser[p.id] || [];
      const activeSub = activeSubByUser[p.id] || null;
      const userBookings = bookingsByUser[p.id] || [];
      const userCreditPacks = creditPacksByUser[p.id] || [];
      const userCreditTx = creditTxByUser[p.id] || [];

      return {
        id: p.id,
        firstName: fName,
        lastName: lName,
        fullName,
        phone: p.phone || null,
        created_at: p.created_at,
        updated_at: p.updated_at,
        activeSubscription: activeSub,
        subscriptions: userSubs,
        bookings: userBookings,
        bookingsCount: userBookings.length,
        creditPacks: userCreditPacks,
        creditTransactions: userCreditTx,
      };
    });

    // Statistiques globales
    const stats = {
      totalMembers: members.length,
      withActiveSubscription: members.filter((m) => !!m.activeSubscription).length,
      withoutSubscription: members.filter((m) => !m.activeSubscription).length,
      smallGroupMembers: members.filter((m) => m.activeSubscription?.planType === "small_group").length,
      privateMembers: members.filter((m) => m.activeSubscription?.planType === "private").length,
    };

    return {
      members,
      plans,
      stats,
    };
  } catch (err) {
    console.error("Erreur getAdminMembersData :", err);
    return {
      members: [],
      plans: [],
      stats: {
        totalMembers: 0,
        withActiveSubscription: 0,
        withoutSubscription: 0,
        smallGroupMembers: 0,
        privateMembers: 0,
      },
    };
  }
}



/**
 * Détermine l'URL canonique absolue pour les redirections d'authentification.
 * - En local : http://localhost:3000
 * - En production : https://strikingcamp.com (ou NEXT_PUBLIC_SITE_URL sur Vercel)
 */
import { getAuthRedirectUrl } from "@/lib/auth-helpers";
export { getAuthRedirectUrl };

/**
 * Crée un nouveau membre orchestré (Auth -> Profile -> Subscription)
 * Côté serveur avec privilèges administrateur (service_role).
 */
export async function createMemberAdmin(
  supabase: SupabaseClient,
  payload: CreateMemberPayload
): Promise<{ success: boolean; data?: { id: string; subscriptionId?: string }; error?: string }> {
  try {
    // 1. VÉRIFICATION STRICTE DE L'EXISTENCE ET DU STATUT DE LA FORMULE DANS public.plans
    const cleanPlanId = payload.planId.trim();

    const { data: allPlans, error: allPlansError } = await supabase
      .from("plans")
      .select("id, name, type, commitment, price_cents, is_active, private_sessions_per_period");

    const selectedPlan = allPlans?.find((p) => p.id === cleanPlanId);

    if (allPlansError || !selectedPlan || selectedPlan.is_active === false) {
      return {
        success: false,
        error: `La formule sélectionnée est introuvable ou inactive (ID: ${cleanPlanId}).`,
      };
    }

    const planData = selectedPlan;

    // 2. CRÉATION DU COMPTE AVEC ENVOI D'INVITATION PAR EMAIL DANS auth.users
    const memberEmail = payload.email.trim().toLowerCase();
    const resetRedirectTo = getAuthRedirectUrl("/reset-password");

    console.log("--> [createMemberAdmin] Envoi invitation à :", memberEmail);
    console.log("--> [createMemberAdmin] URL redirectTo :", resetRedirectTo);

    const { data: authData, error: authError } = await supabase.auth.admin.inviteUserByEmail(
      memberEmail,
      {
        data: {
          first_name: payload.firstName.trim(),
          last_name: payload.lastName.trim(),
          phone: payload.phone.trim(),
          role: "CLIENT",
        },
        redirectTo: resetRedirectTo,
      }
    );

    if (authError) {
      console.log("MESSAGE:", authError?.message);
      console.log("CODE:", (authError as { code?: string })?.code || "AUTH_ERROR");
      console.log("DETAILS:", (authError as { details?: string })?.details || null);
      console.log("HINT:", (authError as { hint?: string })?.hint || null);
      console.log("ERROR KEYS:", Object.keys(authError || {}));
      console.error("DIAGNOSTIC SUPABASE AUTH ADMIN INVITE USER >>>", authError);

      const isDuplicate =
        authError.message?.toLowerCase().includes("already registered") ||
        authError.message?.toLowerCase().includes("already exists");

      return {
        success: false,
        error: isDuplicate
          ? "Un compte existe déjà avec cette adresse email."
          : `[Auth Invitation] ${authError.message}`,
      };
    }

    const authUserId = authData.user?.id;
    if (!authUserId) {
      return { success: false, error: "Identifiant utilisateur Auth introuvable après création." };
    }

    // Assurer la présence du rôle CLIENT dans app_metadata
    try {
      await supabase.auth.admin.updateUserById(authUserId, {
        app_metadata: {
          role: "CLIENT",
        },
      });
    } catch (roleErr) {
      console.warn("Mise à jour app_metadata non bloquante :", roleErr);
    }

    // 3. CRÉATION / MISE À JOUR DU PROFIL DANS public.profiles (sans colonne email)
    const profilePayload: Record<string, unknown> = {
      id: authUserId,
      first_name: payload.firstName.trim(),
      last_name: payload.lastName.trim(),
      phone: payload.phone.trim(),
      updated_at: new Date().toISOString(),
    };

    const { data: profileData, error: profileError } = await supabase
      .from("profiles")
      .upsert(profilePayload, { onConflict: "id" })
      .select("id")
      .maybeSingle();

    if (profileError) {
      console.log("MESSAGE:", profileError?.message);
      console.log("CODE:", profileError?.code);
      console.log("DETAILS:", profileError?.details);
      console.log("HINT:", profileError?.hint);
      console.log("ERROR KEYS:", Object.keys(profileError || {}));
      console.error("DIAGNOSTIC COMPLET UPSERT PROFILES >>>", profileError);

      // ROLLBACK COMPENSATOIRE 1 : Supprimer l'utilisateur Auth créé
      try {
        await supabase.auth.admin.deleteUser(authUserId);
      } catch (cleanupErr) {
        console.warn("Rollback deleteUser failed:", cleanupErr);
      }

      const formattedError = `[Profil: Code ${profileError.code || "N/A"}] ${profileError.message || "Erreur création profil"}${
        profileError.details ? ` | Détails: ${profileError.details}` : ""
      }${profileError.hint ? ` | Hint: ${profileError.hint}` : ""}`;

      return { success: false, error: formattedError };
    }

    // 4. CALCUL DES DATES ET DU QUOTA POUR L'ABONNEMENT
    const startDateObj = payload.subscriptionStartDate
      ? new Date(payload.subscriptionStartDate)
      : new Date();
    const startedAtIso = startDateObj.toISOString();

    let endsAtIso: string | null = null;
    if (payload.subscriptionEndDate) {
      endsAtIso = new Date(payload.subscriptionEndDate).toISOString();
    } else if (planData.commitment === "annual") {
      const annualEnd = new Date(startDateObj);
      annualEnd.setFullYear(annualEnd.getFullYear() + 1);
      endsAtIso = annualEnd.toISOString();
    } else if (planData.commitment === "monthly") {
      const monthlyEnd = new Date(startDateObj);
      monthlyEnd.setMonth(monthlyEnd.getMonth() + 1);
      endsAtIso = monthlyEnd.toISOString();
    }

    const quota =
      typeof planData.private_sessions_per_period === "number" &&
      planData.private_sessions_per_period > 0
        ? planData.private_sessions_per_period
        : (planData.type === "private" ? 8 : null);

    const rawSubStatus = payload.subscriptionStatus || "active";
    const dbSubStatus = rawSubStatus === ("suspended" as string) ? "paused" : rawSubStatus;

    const subscriptionPayload: Record<string, unknown> = {
      user_id: authUserId,
      plan_id: payload.planId,
      status: dbSubStatus,
      started_at: startedAtIso,
      ends_at: endsAtIso,
      private_sessions_quota: quota,
    };

    // 5. CRÉATION DE L'ABONNEMENT DANS public.subscriptions
    const { data: subData, error: subError } = await supabase
      .from("subscriptions")
      .insert([subscriptionPayload])
      .select("id")
      .maybeSingle();

    if (subError) {
      console.log("MESSAGE:", subError?.message);
      console.log("CODE:", subError?.code);
      console.log("DETAILS:", subError?.details);
      console.log("HINT:", subError?.hint);
      console.log("ERROR KEYS:", Object.keys(subError || {}));
      console.error("DIAGNOSTIC INSERT SUBSCRIPTIONS ERROR >>>", subError);

      // ROLLBACK COMPENSATOIRE 2 : Supprimer Profile puis Auth User
      try {
        await supabase.from("profiles").delete().eq("id", authUserId);
      } catch (profCleanupErr) {
        console.warn("Rollback delete profile failed:", profCleanupErr);
      }

      try {
        await supabase.auth.admin.deleteUser(authUserId);
      } catch (authCleanupErr) {
        console.warn("Rollback deleteUser failed:", authCleanupErr);
      }

      const formattedError = `[Abonnement: Code ${subError.code || "N/A"}] ${subError.message || "Erreur création abonnement"}${
        subError.details ? ` | Détails: ${subError.details}` : ""
      }${subError.hint ? ` | Hint: ${subError.hint}` : ""}`;

      return { success: false, error: formattedError };
    }

    return {
      success: true,
      data: {
        id: profileData?.id || authUserId,
        subscriptionId: subData?.id || undefined,
      },
    };
  } catch (err) {
    const errObj = (err || {}) as Record<string, unknown>;
    const error = err as { message?: string; code?: string; details?: string; hint?: string };

    console.log("MESSAGE:", error?.message || (err as Error)?.message);
    console.log("CODE:", error?.code || "EXCEPTION");
    console.log("DETAILS:", error?.details || null);
    console.log("HINT:", error?.hint || null);
    console.log("ERROR KEYS:", Object.keys(errObj));
    console.error("DIAGNOSTIC EXCEPTION createMemberAdmin >>>", {
      message: error?.message || (err as Error)?.message,
      code: error?.code,
      details: error?.details,
      hint: error?.hint,
      raw: err,
    });

    const formattedError = `[Code ${error?.code || "EXCEPTION"}] ${error?.message || (err as Error).message || "Erreur inconnue."}${
      error?.details ? ` | Détails: ${error.details}` : ""
    }${error?.hint ? ` | Hint: ${error.hint}` : ""}`;

    return { success: false, error: formattedError };
  }
}

/**
 * Modifier les informations d'un profil membre (Admin uniquement)
 */
export async function updateMemberAdmin(
  supabase: SupabaseClient,
  memberId: string,
  payload: UpdateMemberPayload
): Promise<{ success: boolean; error?: string }> {
  try {
    if (!memberId) {
      return { success: false, error: "Identifiant du membre manquant." };
    }

    const updateData: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (payload.firstName !== undefined) updateData.first_name = payload.firstName.trim();
    if (payload.lastName !== undefined) updateData.last_name = payload.lastName.trim();
    if (payload.phone !== undefined) updateData.phone = payload.phone.trim() || null;

    const { error } = await supabase
      .from("profiles")
      .update(updateData)
      .eq("id", memberId);

    if (error) {
      console.error("DIAGNOSTIC COMPLET UPDATE PROFILES >>>", {
        message: error.message,
        code: error.code,
        details: error.details,
        hint: error.hint,
      });
      const formattedError = `[Code ${error.code || "N/A"}] ${error.message || "Erreur Supabase"}${
        error.details ? ` | Détails: ${error.details}` : ""
      }${error.hint ? ` | Hint: ${error.hint}` : ""}`;
      return { success: false, error: formattedError };
    }

    return { success: true };
  } catch (err) {
    const errObj = err as Record<string, unknown>;
    const message = (errObj?.message as string) || (err as Error)?.message || "Erreur inconnue.";
    const code = (errObj?.code as string) || "EXCEPTION";
    const details = (errObj?.details as string) || null;
    const hint = (errObj?.hint as string) || null;

    console.error("DIAGNOSTIC EXCEPTION updateMemberAdmin >>>", {
      message,
      code,
      details,
      hint,
      raw: err,
    });
    const formattedError = `[Code ${code}] ${message}${details ? ` | Détails: ${details}` : ""}${hint ? ` | Hint: ${hint}` : ""}`;
    return { success: false, error: formattedError };
  }
}

/**
 * Récupère l'ensemble des événements du club pour l'administration.
 * Tente d'abord Supabase, avec fallback résilient sur clubEvents.
 */
export async function getAdminEventsData(supabase: SupabaseClient): Promise<ClubEvent[]> {
  try {
    const { data, error } = await supabase
      .from("events")
      .select("*")
      .order("created_at", { ascending: false });

    if (error || !data || data.length === 0) {
      if (error) {
        console.warn("[getAdminEventsData] Repli sur clubEvents statiques :", error.message);
      }
      return clubEvents;
    }

    const { mapDbEventToClubEvent } = await import("./events");
    return data.map(mapDbEventToClubEvent);
  } catch (err) {
    console.warn("[getAdminEventsData] Exception, repli sur clubEvents :", err);
    return clubEvents;
  }
}
