"use client";

import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import {
  Check,
  Clock,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  X,
  CheckCircle2,
  MessageCircle,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { useMember, type BookingSlot } from "./MemberContext";
import type { ClassSession } from "@/lib/supabase/small-group";
import { formatToParisDate, formatToParisTime } from "@/lib/supabase/admin";
import { DAYS_ORDER, getLevelBadgeClasses, type DayName } from "@/data/planning";
import { getDisciplinePlanningCategory, getTargetAgeGroup } from "@/lib/access-control";
import { cn } from "@/lib/utils";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TYPES
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

type Category = "Cours Individuels" | "Cours Adultes";

interface DemoSlot {
  id: string;
  templateId?: string | null;
  classSessionId?: string;
  bookingId?: string;
  category: Category;
  planningCategory?: "cours_adulte" | "lady_striking" | "kid_boxing";
  targetAgeGroup?: "all" | "5_8" | "9_13";
  day: DayName;
  dateStr: string;
  startTime: string;
  endTime: string;
  discipline: string;
  level: string;
  maxCapacity: number;
  bookedCount: number;
  isOccupiedByOther?: boolean;
  isBookedByMe?: boolean;
  startsAtIso: string;
  endsAtIso?: string | null;
  isPast?: boolean;
}

const MONTH_NAMES_FR = [
  "Janvier", "Février", "Mars", "Avril", "Mai", "Juin",
  "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"
];

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 1. COURS PRIVÉS : CONFIGURATION STRICTE DU PARCOURS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const PRIVATE_DISCIPLINES = [
  { name: "Boxe anglaise", desc: "Technique de poings, esquives, combinaisons et précision" },
  { name: "Kick Boxing", desc: "Pieds-poings, timing, enchaînements et déplacements" },
  { name: "Boxe Thaï", desc: "Poings, pieds, coudes, genoux et clinch (Muay Thaï)" },
  {
    name: "Préparation physique (Boxing Shred)",
    desc: "Conditionnement métabolique, cardio-boxe, explosivité et endurance",
  },
];

function formatCycleDateFr(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const raw = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    day: "numeric",
    month: "long",
  }).format(d);
  return raw.replace(/\b([a-zà-ÿ])/gi, (m) => m.toUpperCase());
}

const PRIVATE_LEVELS = [
  { name: "Débutant", desc: "Apprentissage des fondamentaux, garde, posture et coordination" },
  { name: "Intermédiaire", desc: "Perfectionnement technique, fluidité, vitesse et rythme" },
  { name: "Confirmé", desc: "Intensité combat, sparring guidé, précision et stratégie" },
];

function getCurrentWeekMonday(): Date {
  const parisTodayStr = formatToParisDate(new Date());
  const [year, month, day] = parisTodayStr.split("-").map(Number);
  const d = new Date(year, month - 1, day, 12, 0, 0);
  const dayOfWeek = d.getDay(); // 0 = Dimanche, 1 = Lundi, ...
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  d.setDate(d.getDate() + diffToMonday);
  d.setHours(0, 0, 0, 0);
  return d;
}

function getCurrentDayName(): DayName {
  const parisTodayStr = formatToParisDate(new Date());
  const [year, month, day] = parisTodayStr.split("-").map(Number);
  const d = new Date(year, month - 1, day, 12, 0, 0);
  const dayIndex = d.getDay();
  const map: Record<number, DayName> = {
    1: "Lundi",
    2: "Mardi",
    3: "Mercredi",
    4: "Jeudi",
    5: "Vendredi",
    6: "Samedi",
    0: "Dimanche",
  };
  return map[dayIndex] || "Lundi";
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// GÉNÉRATEUR DES CRÉNEAUX CONNECTÉ À SUPABASE
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function generateSlotsFromData(
  availableSessions: ClassSession[],
  userBookingsList: BookingSlot[],
  allConfirmedBookings: { class_session_id: string; user_id: string }[],
  currentUserId: string | null,
  mondayDate: Date,
  dayDateMap: Record<DayName, { dateNum: number; fullDateLabel: string; dateStr: string }>
): DemoSlot[] {
  const defaultMondayStr = dayDateMap["Lundi"]?.dateStr || formatToParisDate(mondayDate);
  const slots: DemoSlot[] = [];

  if (availableSessions && availableSessions.length > 0) {
    const mondayStr = dayDateMap["Lundi"]?.dateStr || defaultMondayStr;
    const saturdayStr = dayDateMap["Samedi"]?.dateStr || "";

    // Filtrer les sessions actives de la semaine demandée avec le fuseau horaire de Paris
    const weekSessions = availableSessions.filter((s) => {
      if (s.is_active === false) return false;
      const sDateStr = formatToParisDate(s.starts_at);
      return sDateStr >= mondayStr && (!saturdayStr || sDateStr <= saturdayStr);
    });

    if (weekSessions.length > 0) {
      // Regrouper par template_id + date Paris pour détecter d'éventuels doublons
      const templateDateMap = new Map<string, ClassSession[]>();
      for (const s of weekSessions) {
        if (s.template_id) {
          const key = `${s.template_id}_${formatToParisDate(s.starts_at)}`;
          const list = templateDateMap.get(key) || [];
          list.push(s);
          templateDateMap.set(key, list);
        }
      }

      // Pour les templates multi-séances sur le même jour, trier par created_at décroissant
      templateDateMap.forEach((list) => {
        if (list.length > 1) {
          list.sort((a, b) => {
            const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
            const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
            return timeB - timeA;
          });
        }
      });

      for (const s of weekSessions) {
        const sDateStr = formatToParisDate(s.starts_at);

        // Trouver le jour de la semaine correspondant à la date Paris
        const matchedDay = DAYS_ORDER.find((d) => dayDateMap[d]?.dateStr === sDateStr);
        if (!matchedDay) continue;

        const dateInfo = dayDateMap[matchedDay];
        const dStr = dateInfo?.dateStr || sDateStr;

        const startTime = formatToParisTime(s.starts_at);
        const rawType = (s.type || "").toLowerCase().trim();
        const isPriv =
          rawType === "private" ||
          rawType === "prive" ||
          (s.discipline || "").toLowerCase().includes("privé") ||
          (s.discipline || "").toLowerCase().includes("prive") ||
          (s.discipline || "").toLowerCase().includes("individuel");
        const category: Category = isPriv ? "Cours Individuels" : "Cours Adultes";

        const isCardio =
          (s.level || "").toLowerCase().includes("cardio") ||
          (s.discipline || "").toLowerCase().includes("cardio") ||
          rawType.includes("cardio");

        let endTime = "";
        if (s.ends_at) {
          endTime = formatToParisTime(s.ends_at);
        } else {
          const durationMinutes = isPriv || isCardio ? 50 : 60;
          const sDate = new Date(s.starts_at);
          const eDate = new Date(sDate.getTime() + durationMinutes * 60 * 1000);
          endTime = formatToParisTime(eDate);
        }

        const maxCapacity = s.max_capacity ?? (isPriv ? 6 : 12);

        // Réservations confirmées associées à cette séance (class_session.id)
        const bookingsForSession = allConfirmedBookings.filter(
          (b) => b.class_session_id === s.id
        );
        const bookedCount = bookingsForSession.length;

        // Est-ce que l'utilisateur connecté est inscrit ?
        const userBookingMatch = userBookingsList.find(
          (b) => b.class_session_id === s.id || b.classSessionId === s.id || b.id === s.id
        );
        const isBookedByMe = Boolean(
          userBookingMatch ||
          (currentUserId &&
            bookingsForSession.some(
              (b) => b.user_id === currentUserId
            ))
        );

        // Détection de séance doublon pour le même template sur le même jour :
        if (s.template_id) {
          const key = `${s.template_id}_${sDateStr}`;
          const siblings = templateDateMap.get(key);
          if (siblings && siblings.length > 1) {
            const isCanonical = siblings[0].id === s.id;
            if (!isCanonical && !isBookedByMe) {
              continue;
            }
          }
        }

        const isOccupiedByOther = bookedCount >= maxCapacity && !isBookedByMe;

        const endsAtIso = s.ends_at || null;
        // Règle temporelle stricte : un cours dont l'heure de début est passée est verrouillé
        const isPast = Boolean(s.starts_at && Date.now() >= new Date(s.starts_at).getTime());

        const rawDisc = s.discipline || "";
        const discipline = rawDisc.toLowerCase() === "boxing" ? "Boxe anglaise" : rawDisc;

        slots.push({
          id: s.id,
          templateId: s.template_id,
          classSessionId: s.id,
          bookingId: userBookingMatch?.id,
          category,
          planningCategory: getDisciplinePlanningCategory(s.discipline, s.category),
          targetAgeGroup: getTargetAgeGroup(s.level, s.target_age_group),
          day: matchedDay,
          dateStr: dStr,
          startTime,
          endTime,
          discipline,
          level: s.level || (isPriv ? "Individuel (50 min)" : "Fondamentaux"),
          maxCapacity,
          bookedCount,
          isOccupiedByOther,
          isBookedByMe,
          startsAtIso: s.starts_at,
          endsAtIso,
          isPast,
        });
      }

      return slots;
    }
  }

  return slots;
}

export default function MemberPlanningView() {
  const {
    currentUserId,
    userBookings,
    availableSessions,
    allConfirmedBookings,
    privateQuota,
    hasPrivateAccess,
    hasActiveSubscription,
    hasSmallGroupAccess,
    isEssential,
    isAllAccess,
    isLadyStriking,
    isKidBoxing,
    selectedDiscipline: memberSelectedDiscipline,
    planName,
    isSmallGroupEnabled,
    isPrivateEnabled,
    bookSmallGroup,
    cancelSmallGroup,
    bookSlot,
    cancelPrivate,
    removeSynchronizedBooking,
    availableCredits,
    hasCreditAccess,
    pendingPackRequest,
    refreshCredits,
  } = useMember();

  // Catégories autorisées selon les droits réels du membre ET l'activation globale des services
  const availableCategories: Category[] = useMemo(() => {
    const cats: Category[] = [];
    const canAccessPrivate = isPrivateEnabled && hasPrivateAccess;
    const canAccessSmallGroup = isSmallGroupEnabled && (hasSmallGroupAccess || hasCreditAccess || !hasActiveSubscription);

    if (canAccessPrivate) cats.push("Cours Individuels");
    if (canAccessSmallGroup) cats.push("Cours Adultes");

    // Fallback de sécurité si aucun abonnement actif détecté
    if (cats.length === 0 && isSmallGroupEnabled) {
      cats.push("Cours Adultes");
    }
    return cats;
  }, [isPrivateEnabled, hasPrivateAccess, isSmallGroupEnabled, hasSmallGroupAccess, hasCreditAccess, hasActiveSubscription]);

  // Onglets & Navigation
  const [activeCategory, setActiveCategory] = useState<Category>(() => availableCategories[0] || "Cours Adultes");
  const [weekOffset, setWeekOffset] = useState<number>(0);

  // Synchronisation automatique de la catégorie active selon les droits réels
  useEffect(() => {
    if (availableCategories.length > 0 && !availableCategories.includes(activeCategory)) {
      setActiveCategory(availableCategories[0]);
    }
  }, [availableCategories, activeCategory]);

  // État du parcours en entonnoir pour Cours Privés
  const [selectedDiscipline, setSelectedDiscipline] = useState<string>(PRIVATE_DISCIPLINES[0].name);
  const [selectedLevel, setSelectedLevel] = useState<string>(PRIVATE_LEVELS[0].name);
  const [selectedDayName, setSelectedDayName] = useState<DayName>(() => getCurrentDayName());
  const [selectedSlotForBooking, setSelectedSlotForBooking] = useState<DemoSlot | null>(null);

  // Modals d'annulation et alertes
  const [slotForCancel, setSlotForCancel] = useState<DemoSlot | null>(null);
  const [blockedLateSlot, setBlockedLateSlot] = useState<DemoSlot | null>(null);
  const [isPrivatePlanRequiredModalOpen, setIsPrivatePlanRequiredModalOpen] = useState(false);
  const [isSuccessModalOpen, setIsSuccessModalOpen] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);

  // Quota partagé
  const remainingQuota = privateQuota?.sessionsRemaining ?? 6;
  const totalQuota = privateQuota?.quotaTotal ?? 8;
  const cycleStartLabel = formatCycleDateFr(privateQuota?.cycleStart);
  const cycleEndLabel = formatCycleDateFr(privateQuota?.cycleEnd);

  // Dates de la semaine (calcul dynamique à partir de la date réelle du jour)
  const mondayDate = useMemo(() => {
    const d = getCurrentWeekMonday();
    d.setDate(d.getDate() + (weekOffset * 7));
    return d;
  }, [weekOffset]);

  const sundayDate = useMemo(() => {
    const d = new Date(mondayDate);
    d.setDate(d.getDate() + 6);
    return d;
  }, [mondayDate]);

  const weekLabel = `${mondayDate.getDate()} ${MONTH_NAMES_FR[mondayDate.getMonth()]} – ${sundayDate.getDate()} ${MONTH_NAMES_FR[sundayDate.getMonth()]} ${sundayDate.getFullYear()}`;

  // Calcul des dates par jour pour le calendrier
  const dayDateMap = useMemo(() => {
    const map: Record<DayName, { dateNum: number; fullDateLabel: string; dateStr: string }> = {
      Lundi: { dateNum: 0, fullDateLabel: "", dateStr: "" },
      Mardi: { dateNum: 0, fullDateLabel: "", dateStr: "" },
      Mercredi: { dateNum: 0, fullDateLabel: "", dateStr: "" },
      Jeudi: { dateNum: 0, fullDateLabel: "", dateStr: "" },
      Vendredi: { dateNum: 0, fullDateLabel: "", dateStr: "" },
      Samedi: { dateNum: 0, fullDateLabel: "", dateStr: "" },
      Dimanche: { dateNum: 0, fullDateLabel: "", dateStr: "" },
    };

    DAYS_ORDER.forEach((day, idx) => {
      const d = new Date(mondayDate);
      d.setDate(d.getDate() + idx);
      const dateNum = d.getDate();
      const monthName = MONTH_NAMES_FR[d.getMonth()];
      const dateStr = formatToParisDate(d);

      map[day] = {
        dateNum,
        fullDateLabel: `${day} ${dateNum} ${monthName}`,
        dateStr,
      };
    });

    return map;
  }, [mondayDate]);

  // Quota hebdomadaire pour la formule Adulte Essentiel (3 séances max par semaine calendaire)
  const currentWeekBookingsCount = useMemo(() => {
    const mondayStr = dayDateMap["Lundi"]?.dateStr || formatToParisDate(mondayDate);
    const sundayStr = dayDateMap["Dimanche"]?.dateStr || formatToParisDate(sundayDate);
    const bookedSessionIds = new Set<string>();

    // 1. Décompte depuis userBookings
    for (const b of userBookings) {
      if (b.status === "cancelled") continue;
      const sId = b.class_session_id || b.classSessionId || b.id;
      let dateIso = b.startsAt;
      if (!dateIso && sId) {
        const matchS = availableSessions.find((s) => s.id === sId);
        if (matchS) dateIso = matchS.starts_at;
      }
      if (dateIso) {
        const bDateStr = formatToParisDate(dateIso);
        if (bDateStr >= mondayStr && (!sundayStr || bDateStr <= sundayStr)) {
          if (sId) bookedSessionIds.add(sId);
        }
      }
    }

    // 2. Décompte depuis allConfirmedBookings pour currentUserId
    if (currentUserId) {
      for (const b of allConfirmedBookings) {
        if (b.user_id === currentUserId && b.class_session_id) {
          const matchS = availableSessions.find((s) => s.id === b.class_session_id);
          if (matchS) {
            const sDateStr = formatToParisDate(matchS.starts_at);
            if (sDateStr >= mondayStr && (!sundayStr || sDateStr <= sundayStr)) {
              bookedSessionIds.add(b.class_session_id);
            }
          }
        }
      }
    }

    return bookedSessionIds.size;
  }, [userBookings, allConfirmedBookings, availableSessions, currentUserId, dayDateMap, mondayDate, sundayDate]);

  const isWeeklyLimitReached = isEssential && currentWeekBookingsCount >= 3;

  // Génération dynamique des créneaux connectés à la base Supabase (filtrés selon les services activés)
  const slots = useMemo(() => {
    const rawSlots = generateSlotsFromData(
      availableSessions,
      userBookings,
      allConfirmedBookings,
      currentUserId,
      mondayDate,
      dayDateMap
    );
    return rawSlots.filter(s => {
      if (s.category === "Cours Adultes" && !isSmallGroupEnabled) return false;
      if (s.category === "Cours Individuels" && !isPrivateEnabled) return false;
      return true;
    });
  }, [availableSessions, userBookings, allConfirmedBookings, currentUserId, mondayDate, dayDateMap, isSmallGroupEnabled, isPrivateEnabled]);

  // Créneaux privés pour le jour sélectionné (triés chronologiquement)
  const privateSlotsForSelectedDay = useMemo(() => {
    return slots
      .filter(s => s.category === "Cours Individuels" && s.day === selectedDayName)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [slots, selectedDayName]);

  // Groupement des séances Small Group par jour
  const weekSessionsByDay = useMemo(() => {
    const grouped: Record<DayName, DemoSlot[]> = {
      Lundi: [], Mardi: [], Mercredi: [], Jeudi: [], Vendredi: [], Samedi: [], Dimanche: [],
    };

    for (const s of slots) {
      if (s.category === activeCategory) {
        if (grouped[s.day]) {
          grouped[s.day].push(s);
        }
      }
    }

    for (const day of DAYS_ORDER) {
      grouped[day].sort((a, b) => a.startTime.localeCompare(b.startTime));
    }

    return grouped;
  }, [slots, activeCategory]);

  const activeDaysWithSessions = DAYS_ORDER.filter(day => (weekSessionsByDay[day]?.length || 0) > 0);

  const parisTodayStr = formatToParisDate(new Date());

  // Synchronisation automatique : si le jour sélectionné est antérieur à aujourd'hui, basculer sur un jour valide
  useEffect(() => {
    const todayStr = formatToParisDate(new Date());
    const selectedDateStr = dayDateMap[selectedDayName]?.dateStr;
    if (selectedDateStr && selectedDateStr < todayStr) {
      const currentDay = getCurrentDayName();
      if (dayDateMap[currentDay]?.dateStr && dayDateMap[currentDay].dateStr >= todayStr) {
        setSelectedDayName(currentDay);
      } else {
        const firstValidDay = DAYS_ORDER.find((d) => dayDateMap[d]?.dateStr && dayDateMap[d].dateStr >= todayStr);
        if (firstValidDay) {
          setSelectedDayName(firstValidDay);
        }
      }
    }
  }, [dayDateMap, selectedDayName]);

  const canGoPrevDay = useMemo(() => {
    const currentIndex = DAYS_ORDER.indexOf(selectedDayName);
    if (currentIndex > 0) {
      const prevDay = DAYS_ORDER[currentIndex - 1];
      const prevDateStr = dayDateMap[prevDay]?.dateStr;
      return Boolean(prevDateStr && prevDateStr >= parisTodayStr);
    }
    return weekOffset > 0;
  }, [selectedDayName, dayDateMap, parisTodayStr, weekOffset]);

  // Navigation jour par jour
  const handlePrevDay = () => {
    const currentIndex = DAYS_ORDER.indexOf(selectedDayName);
    if (currentIndex > 0) {
      const targetDay = DAYS_ORDER[currentIndex - 1];
      const targetDateStr = dayDateMap[targetDay]?.dateStr;
      if (!targetDateStr || targetDateStr >= parisTodayStr) {
        setSelectedDayName(targetDay);
      }
    } else if (weekOffset > 0) {
      setWeekOffset((prev) => prev - 1);
      setSelectedDayName("Dimanche");
    }
  };

  const handleNextDay = () => {
    const currentIndex = DAYS_ORDER.indexOf(selectedDayName);
    if (currentIndex < DAYS_ORDER.length - 1) {
      setSelectedDayName(DAYS_ORDER[currentIndex + 1]);
    } else {
      setWeekOffset((prev) => prev + 1);
      setSelectedDayName("Lundi");
    }
  };

  const handleResetToToday = () => {
    setWeekOffset(0);
    setSelectedDayName(getCurrentDayName());
  };

  const isTodaySelected = weekOffset === 0 && selectedDayName === getCurrentDayName();
  const smallGroupSessionsForSelectedDay = weekSessionsByDay[selectedDayName] || [];
  const handleCancelClick = (session: DemoSlot) => {
    setBookingError(null);
    // Verrouillage absolu : les séances terminées ne peuvent pas être annulées
    if (session.isPast) {
      return;
    }

    let isLessThan24Hours = false;
    if (session.startsAtIso) {
      const sessionStartTime = new Date(session.startsAtIso).getTime();
      isLessThan24Hours = sessionStartTime - Date.now() < 24 * 3600 * 1000;
    } else if (session.dateStr && session.startTime) {
      const sessionStartTime = new Date(`${session.dateStr}T${session.startTime}:00`).getTime();
      isLessThan24Hours = sessionStartTime - Date.now() < 24 * 3600 * 1000;
    }

    if (isLessThan24Hours) {
      setBlockedLateSlot(session);
    } else {
      setSlotForCancel(session);
    }
  };

  // Confirmation réservation (RPC Supabase pour Small Group)
  const handleConfirmBooking = async () => {
    if (!selectedSlotForBooking) return;

    // Verrouillage absolu : impossible de réserver une séance terminée ou déjà occupée
    if (selectedSlotForBooking.isPast) {
      setBookingError("Cette séance est terminée et ne peut plus être réservée.");
      return;
    }

    if (selectedSlotForBooking.isOccupiedByOther) {
      setBookingError("Ce créneau est déjà réservé par un autre membre.");
      return;
    }

    setIsSubmitting(true);
    setBookingError(null);

    const isPriv = selectedSlotForBooking.category === "Cours Individuels";
    const discipline = isPriv ? selectedDiscipline : selectedSlotForBooking.discipline;
    const level = isPriv ? selectedLevel : selectedSlotForBooking.level;
    const day = selectedSlotForBooking.day;

    // 1. Réservation réelle Cours Adultes via RPC Supabase
    if (!isPriv) {
      const targetSessionId = selectedSlotForBooking.classSessionId || selectedSlotForBooking.id;

      if (!targetSessionId || !targetSessionId.includes("-")) {
        const errorMsg = "Impossible de réserver : cette séance ne possède pas d'identifiant Supabase valide (UUID). Veuillez rafraîchir le planning.";
        setBookingError(errorMsg);
        setIsSubmitting(false);
        return;
      }

      const result = await bookSmallGroup(targetSessionId);

      if (!result.success) {
        setBookingError(result.error || "Impossible de réserver ce cours adulte.");
        setIsSubmitting(false);
        return;
      }
      // Rafraîchir les crédits au cas où un crédit pack a été consommé
      await refreshCredits();
    } else {
      // 2. Réservation Cours Privé
      const sessionId = selectedSlotForBooking.classSessionId || selectedSlotForBooking.id;

      const result = await bookSlot({
        id: selectedSlotForBooking.id,
        classSessionId: sessionId,
        discipline,
        sessionType: "Cours Individuel",
        day,
        time: `${selectedSlotForBooking.startTime} → ${selectedSlotForBooking.endTime}`,
        date: dayDateMap[day]?.fullDateLabel || "",
        level,
      });

      console.log("[MemberPlanningView] Résultat réservation cours individuel :", result);

      if (!result.success) {
        setBookingError(result.error || "Impossible de réserver ce cours individuel.");
        setIsSubmitting(false);
        return;
      }
    }

    setIsSubmitting(false);
    setSuccessMessage(`Votre séance ${discipline} (${level}) du ${day} à ${selectedSlotForBooking.startTime} est confirmée.`);
    setSelectedSlotForBooking(null);
    setIsSuccessModalOpen(true);
  };

  // Confirmation annulation
  const handleConfirmCancel = async () => {
    if (!slotForCancel) return;

    setIsSubmitting(true);
    setBookingError(null);

    try {
      const isPriv = slotForCancel.category === "Cours Individuels";
      const targetSessionId = slotForCancel.classSessionId || slotForCancel.id;

      let bookingIdToCancel = slotForCancel.bookingId;
      if (!bookingIdToCancel) {
        const match = userBookings.find(
          (b) =>
            (targetSessionId && (b.class_session_id === targetSessionId || b.classSessionId === targetSessionId || b.id === targetSessionId)) ||
            (b.day === slotForCancel.day && b.time.startsWith(slotForCancel.startTime))
        );
        bookingIdToCancel = match?.id || targetSessionId;
      }

      if (isPriv) {
        if (bookingIdToCancel && bookingIdToCancel.includes("-")) {
          const res = await cancelPrivate(bookingIdToCancel);
          if (!res.success) {
            setBookingError(res.error || res.message || "Impossible d'annuler cette séance privée.");
            setIsSubmitting(false);
            return;
          }
        } else if (bookingIdToCancel) {
          removeSynchronizedBooking(bookingIdToCancel, true);
        }
      } else {
        if (bookingIdToCancel && bookingIdToCancel.includes("-")) {
          const res = await cancelSmallGroup(bookingIdToCancel);
          if (!res.success) {
            setBookingError(res.error || "Impossible d'annuler cette réservation.");
            setIsSubmitting(false);
            return;
          }
          // Rafraîchir les crédits au cas où un crédit pack a été restitué
          await refreshCredits();
        } else if (bookingIdToCancel) {
          removeSynchronizedBooking(bookingIdToCancel, false);
        }
      }

      setIsSubmitting(false);
      setSlotForCancel(null);
      setSuccessMessage("Réservation annulée avec succès. La place a été libérée et le planning a été mis à jour.");
      setIsSuccessModalOpen(true);
    } catch (err) {
      setBookingError((err as Error).message || "Erreur lors de l'annulation.");
      setIsSubmitting(false);
    }
  };

  // Lien WhatsApp prérempli pour contacter le coach
  const coachWhatsAppUrl = useMemo(() => {
    if (!blockedLateSlot) return "https://wa.me/33600000000";
    const msg = encodeURIComponent(
      `Bonjour coach, je souhaite modifier ou annuler ma séance de ${blockedLateSlot.discipline} (${blockedLateSlot.level}) programmée le ${blockedLateSlot.day} de ${blockedLateSlot.startTime} à ${blockedLateSlot.endTime}.`
    );
    return `https://wa.me/33600000000?text=${msg}`;
  }, [blockedLateSlot]);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-6 pt-2 pb-16">

      {/* Titre */}
      <div className="space-y-1">
        <h1 className="text-3xl sm:text-4xl font-heading font-black uppercase tracking-wider text-brand-white">
          Planning des cours
        </h1>
        <p className="text-xs sm:text-sm text-brand-white/50">
          Consultez les créneaux officiels et gérez vos réservations en direct.
        </p>
      </div>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          ONGLETS DES CATÉGORIES ACTIVÉES
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {availableCategories.length > 1 && (
        <div className="bg-[#0f172a] p-1.5 rounded-2xl border border-brand-white/10 grid grid-cols-2 gap-1.5 shadow-xl shadow-black/30">
          {availableCategories.includes("Cours Individuels") && (
            <button
              onClick={() => setActiveCategory("Cours Individuels")}
              className={cn(
                "py-3.5 px-2 rounded-xl font-heading font-black text-xs sm:text-sm uppercase tracking-wider transition-all duration-200 cursor-pointer flex items-center justify-center gap-2",
                activeCategory === "Cours Individuels"
                  ? "bg-[#00d8ff] text-black shadow-lg shadow-[#00d8ff]/20"
                  : "text-brand-white/70 hover:text-brand-white hover:bg-brand-white/5"
              )}
            >
              <span>Cours Individuels</span>
            </button>
          )}

          {availableCategories.includes("Cours Adultes") && (
            <button
              onClick={() => setActiveCategory("Cours Adultes")}
              className={cn(
                "py-3.5 px-2 rounded-xl font-heading font-black text-xs sm:text-sm uppercase tracking-wider transition-all duration-200 cursor-pointer flex items-center justify-center gap-2",
                activeCategory === "Cours Adultes"
                  ? "bg-[#00d8ff] text-black shadow-lg shadow-[#00d8ff]/20"
                  : "text-brand-white/70 hover:text-brand-white hover:bg-brand-white/5"
              )}
            >
              <span>Cours Adultes</span>
            </button>
          )}
        </div>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          NAVIGATION SEMAINE
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <div className="bg-[#0b1322] border border-brand-white/10 rounded-2xl p-3.5 sm:p-4 flex items-center justify-between shadow-lg">
        <button
          onClick={() => setWeekOffset(prev => Math.max(0, prev - 1))}
          disabled={weekOffset <= 0}
          className={cn(
            "p-2.5 rounded-xl transition-colors flex items-center gap-1.5 text-xs font-heading font-bold uppercase",
            weekOffset <= 0
              ? "opacity-30 bg-brand-white/5 text-brand-white/30 cursor-not-allowed select-none"
              : "bg-brand-white/5 hover:bg-brand-white/10 text-brand-white cursor-pointer"
          )}
        >
          <ChevronLeft size={16} />
          <span className="hidden sm:inline">Semaine précédente</span>
        </button>

        <div className="text-center">
          <span className="text-[10px] font-bold uppercase tracking-widest text-[#00d8ff] block">
            Semaine
          </span>
          <span className="text-sm sm:text-base font-heading font-bold uppercase tracking-wider text-brand-white">
            {weekLabel}
          </span>
        </div>

        <button
          onClick={() => setWeekOffset(prev => prev + 1)}
          className="p-2.5 rounded-xl bg-brand-white/5 hover:bg-brand-white/10 text-brand-white transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-heading font-bold uppercase"
        >
          <span className="hidden sm:inline">Semaine suivante</span>
          <ChevronRight size={16} />
        </button>
      </div>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          SECTION 1 : COURS INDIVIDUELS (PARCOURS EN ENTONNOIR)
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {activeCategory === "Cours Individuels" && (
        <div className="space-y-6">

          {/* En-tête Quota Bleu/Cyan Striking Camp */}
          <div className="bg-gradient-to-r from-[#0b1b33] to-[#0f172a] border border-[#00d8ff]/30 rounded-2xl p-5 shadow-xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-xl sm:text-2xl font-heading font-black uppercase tracking-wider text-brand-white">
                    COURS INDIVIDUELS
                  </h2>
                  <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-[#00d8ff]/15 text-[#00d8ff] border border-[#00d8ff]/30">
                    Formule Active
                  </span>
                </div>
                <p className="text-sm font-heading font-bold text-[#00d8ff]">
                  {remainingQuota} / {totalQuota} séances restantes ce mois-ci
                </p>
                <p className="text-xs text-brand-white/60 font-medium">
                  {cycleStartLabel && cycleEndLabel ? (
                    <>
                      Cycle : <strong>{cycleStartLabel}</strong> → <strong>{cycleEndLabel}</strong>
                    </>
                  ) : (
                    "Cycle mensuel en cours"
                  )}
                </p>
              </div>

              <div className="text-xs text-brand-white/70 bg-black/40 px-3.5 py-2.5 rounded-xl border border-brand-white/10 flex items-center gap-2">
                <Clock size={15} className="text-[#00d8ff] shrink-0" />
                <span>Petit effectif (4 à 6 pratiquants) · <strong>50 min</strong> · Suivi individualisé</span>
              </div>
            </div>

            {/* Capsules de quota Cyan */}
            <div className="pt-2 border-t border-[#00d8ff]/20">
              <div className="grid grid-cols-8 gap-1.5">
                {Array.from({ length: totalQuota }).map((_, i) => {
                  const isAvail = i < remainingQuota;
                  return (
                    <div
                      key={i}
                      className={cn(
                        "h-2.5 rounded-full transition-all duration-300",
                        isAvail
                          ? "bg-[#00d8ff] shadow-sm shadow-[#00d8ff]/50"
                          : "bg-zinc-800 border border-zinc-700"
                      )}
                      title={isAvail ? "Séance disponible" : "Séance consommée"}
                    />
                  );
                })}
              </div>
            </div>

            {/* Règle des 24h */}
            <div className="bg-black/40 rounded-xl p-3 text-xs text-[#00d8ff]/90">
              <strong>Règle des 24h :</strong> Modification / annulation libre à ≥ 24h. À moins de 24h, modification directe verrouillée.
            </div>
          </div>

          {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
              LE PARCOURS DE RÉSERVATION PAS À PAS
              ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
          <div className="bg-[#0f172a] border border-brand-white/10 rounded-2xl p-5 sm:p-6 space-y-6 shadow-xl">

            {/* ÉTAPE 1 : CHOIX DE LA DISCIPLINE */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 border-b border-brand-white/10 pb-2">
                <span className="w-6 h-6 rounded-full bg-[#00d8ff]/20 text-[#00d8ff] border border-[#00d8ff]/30 flex items-center justify-center text-xs font-black">
                  1
                </span>
                <h3 className="text-sm sm:text-base font-heading font-black uppercase tracking-wider text-brand-white">
                  Choisissez votre Discipline
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {PRIVATE_DISCIPLINES.map(d => {
                  const isSel = selectedDiscipline === d.name;
                  return (
                    <button
                      key={d.name}
                      onClick={() => setSelectedDiscipline(d.name)}
                      className={cn(
                        "p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-1.5",
                        isSel
                          ? "bg-[#00d8ff]/15 border-[#00d8ff] text-brand-white shadow-md shadow-[#00d8ff]/10"
                          : "bg-brand-white/5 border-brand-white/10 text-brand-white/60 hover:text-brand-white hover:bg-brand-white/10"
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <div className="font-heading font-bold text-xs uppercase text-brand-white">{d.name}</div>
                        {isSel && <Check size={14} className="text-[#00d8ff]" />}
                      </div>
                      <div className="text-[10px] text-brand-white/40 leading-tight mt-0.5 line-clamp-2">{d.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* ÉTAPE 2 : CHOIX DU NIVEAU */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 border-b border-brand-white/10 pb-2">
                <span className="w-6 h-6 rounded-full bg-[#00d8ff]/20 text-[#00d8ff] border border-[#00d8ff]/30 flex items-center justify-center text-xs font-black">
                  2
                </span>
                <h3 className="text-sm sm:text-base font-heading font-black uppercase tracking-wider text-brand-white">
                  Choisissez votre Niveau
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {PRIVATE_LEVELS.map(l => {
                  const isSel = selectedLevel === l.name;
                  return (
                    <button
                      key={l.name}
                      onClick={() => setSelectedLevel(l.name)}
                      className={cn(
                        "p-3.5 rounded-xl border text-left transition-all cursor-pointer",
                        isSel
                          ? "bg-[#00d8ff]/15 border-[#00d8ff] text-brand-white shadow-md shadow-[#00d8ff]/10"
                          : "bg-brand-white/5 border-brand-white/10 text-brand-white/60 hover:text-brand-white hover:bg-brand-white/10"
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-heading font-bold text-sm uppercase text-brand-white">{l.name}</span>
                        {isSel && <Check size={16} className="text-[#00d8ff]" />}
                      </div>
                      <p className="text-[11px] text-brand-white/50 mt-1 leading-snug">{l.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* ÉTAPE 3 : CHOIX DE LA DATE (CALENDRIER SEMAINE DU LUNDI AU SAMEDI) */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 border-b border-brand-white/10 pb-2">
                <span className="w-6 h-6 rounded-full bg-[#00d8ff]/20 text-[#00d8ff] border border-[#00d8ff]/30 flex items-center justify-center text-xs font-black">
                  3
                </span>
                <h3 className="text-sm sm:text-base font-heading font-black uppercase tracking-wider text-brand-white">
                  Choisissez la Date
                </h3>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
                {DAYS_ORDER.map(day => {
                  const isSel = selectedDayName === day;
                  const dayInfo = dayDateMap[day];
                  const daySlotsCount = slots.filter(s => s.category === "Cours Individuels" && s.day === day).length;
                  const isPastDay = Boolean(dayInfo?.dateStr && dayInfo.dateStr < parisTodayStr);

                  return (
                    <button
                      key={day}
                      type="button"
                      disabled={isPastDay}
                      onClick={() => !isPastDay && setSelectedDayName(day)}
                      className={cn(
                        "p-3 rounded-xl border text-center transition-all flex flex-col items-center justify-center gap-1",
                        isPastDay
                          ? "opacity-35 bg-zinc-900/40 border-zinc-800/40 text-zinc-600 cursor-not-allowed select-none"
                          : isSel
                          ? "bg-[#00d8ff] text-black font-black border-[#00d8ff] shadow-lg shadow-[#00d8ff]/20 cursor-pointer"
                          : "bg-brand-white/5 border-brand-white/10 text-brand-white/70 hover:text-brand-white hover:bg-brand-white/10 cursor-pointer"
                      )}
                    >
                      <span className={cn(
                        "text-[10px] uppercase font-bold tracking-wider",
                        isPastDay ? "text-zinc-600" : isSel ? "text-black/80" : "text-brand-white/50"
                      )}>
                        {day}
                      </span>
                      <span className="text-xl font-heading font-black leading-none">
                        {dayInfo.dateNum}
                      </span>
                      <span className={cn(
                        "text-[9px] uppercase font-semibold",
                        isPastDay ? "text-zinc-600" : isSel ? "text-black/70" : "text-[#00d8ff]"
                      )}>
                        {daySlotsCount} créneau{daySlotsCount > 1 ? "x" : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* ÉTAPE 4 : SÉLECTION DE L'HORAIRE PARMI LES 6 CRÉNEAUX OFFICIELS */}
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between border-b border-brand-white/10 pb-2">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-[#00d8ff]/20 text-[#00d8ff] border border-[#00d8ff]/30 flex items-center justify-center text-xs font-black">
                    4
                  </span>
                  <h3 className="text-sm sm:text-base font-heading font-black uppercase tracking-wider text-brand-white">
                    Créneaux disponibles pour le {dayDateMap[selectedDayName].fullDateLabel}
                  </h3>
                </div>
                <span className="text-[11px] text-brand-white/50">
                  {selectedDiscipline} · {selectedLevel}
                </span>
              </div>

              {/* Grille des 6 horaires */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {privateSlotsForSelectedDay.map(slot => {
                  const isMine = slot.isBookedByMe;
                  const isOcc = slot.isOccupiedByOther;

                  // 🔷 1. MA RÉSERVATION EXISTANTE
                  if (isMine) {
                    if (slot.isPast) {
                      return (
                        <div
                          key={slot.id}
                          className="p-4 rounded-xl border border-zinc-800 bg-zinc-900/80 opacity-70 flex flex-col justify-between gap-3 shadow-md shadow-black/20 select-none"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-base font-heading font-bold text-zinc-400 flex items-center gap-1.5">
                              <Clock size={15} />
                              {slot.startTime} → {slot.endTime}
                            </span>
                            <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded bg-zinc-800 text-zinc-400 border border-zinc-700">
                              SÉANCE PASSÉE
                            </span>
                          </div>
                          <div className="text-xs text-zinc-500">
                            {slot.discipline} ({slot.level})
                          </div>
                          <div className="w-full py-2 bg-zinc-800/80 border border-zinc-700/80 rounded-lg text-xs font-semibold uppercase text-zinc-300 text-center flex items-center justify-center gap-1.5">
                            <Check size={14} className="text-[#00d8ff]" />
                            Séance passée
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={slot.id}
                        className="p-4 rounded-xl border border-brand-blue bg-gradient-to-br from-brand-blue/20 to-[#0f172a] flex flex-col justify-between gap-3 shadow-lg shadow-brand-blue/10"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-base font-heading font-black text-brand-white flex items-center gap-1.5">
                            <Clock size={15} className="text-[#00d8ff]" />
                            {slot.startTime} → {slot.endTime}
                          </span>
                          <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded bg-brand-blue text-black">
                            MA SÉANCE
                          </span>
                        </div>
                        <div className="text-xs text-brand-white/70">
                          {slot.discipline} ({slot.level})
                        </div>
                        <button
                          onClick={() => handleCancelClick(slot)}
                          className="w-full py-2 bg-red-500/10 hover:bg-red-500 text-red-400 hover:text-white border border-red-500/30 rounded-lg text-xs font-heading font-black uppercase tracking-wider transition-all cursor-pointer"
                        >
                          Annuler ma séance
                        </button>
                      </div>
                    );
                  }

                  // ⚪ 2. HORAIRE PASSÉ (NON RÉSERVÉ PAR MOI)
                  if (slot.isPast) {
                    return (
                      <div
                        key={slot.id}
                        className="p-4 rounded-xl border border-zinc-800 bg-zinc-950/60 opacity-50 flex flex-col justify-between gap-3 cursor-not-allowed select-none"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-base font-heading font-bold text-zinc-500 flex items-center gap-1.5">
                            <Clock size={15} />
                            {slot.startTime} → {slot.endTime}
                          </span>
                          <span className="text-[9px] font-bold uppercase px-2 py-0.5 rounded bg-zinc-800 text-zinc-500 border border-zinc-700">
                            Terminé
                          </span>
                        </div>
                        <div className="text-xs text-zinc-600">
                          Horaire dépassé
                        </div>
                        <div className="w-full py-2 bg-zinc-900/80 border border-zinc-800 rounded-lg text-xs font-semibold uppercase text-zinc-600 text-center">
                          Séance terminée
                        </div>
                      </div>
                    );
                  }

                  // ⚪ 2. HORAIRE OCCUPÉ PAR UN TIERS (GRISÉ & DÉSACTIVÉ)
                  if (isOcc) {
                    return (
                      <div
                        key={slot.id}
                        className="p-4 rounded-xl border border-zinc-800 bg-zinc-900/60 opacity-50 flex flex-col justify-between gap-3 cursor-not-allowed select-none"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-base font-heading font-bold text-zinc-500 flex items-center gap-1.5">
                            <Clock size={15} />
                            {slot.startTime} → {slot.endTime}
                          </span>
                          <span className="text-[9px] font-bold uppercase px-2 py-0.5 rounded bg-zinc-800 text-zinc-400 border border-zinc-700">
                            Complet
                          </span>
                        </div>
                        <div className="text-xs text-zinc-600">
                          Séance complète ({slot.bookedCount}/{slot.maxCapacity})
                        </div>
                        <div className="w-full py-2 bg-zinc-800/80 border border-zinc-700/80 rounded-lg text-xs font-semibold uppercase text-zinc-500 text-center">
                          Complet
                        </div>
                      </div>
                    );
                  }

                  // 🔷 3. CRÉNEAU DISPONIBLE
                  if (!hasPrivateAccess) {
                    return (
                      <div
                        key={slot.id}
                        className="p-4 rounded-xl border border-zinc-800 bg-zinc-900/60 opacity-80 flex flex-col justify-between gap-3 shadow-md shadow-black/20"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-base font-heading font-bold text-zinc-300 flex items-center gap-1.5">
                            <Clock size={15} className="text-zinc-500" />
                            {slot.startTime} → {slot.endTime}
                          </span>
                          <span className="text-[9px] font-bold uppercase px-2 py-0.5 rounded bg-zinc-800 text-zinc-400 border border-zinc-700">
                            Formule Cours Individuel requise
                          </span>
                        </div>
                        <div className="text-xs text-zinc-400">
                          Petit effectif (4 à 6 pratiquants · 50 min) · Suivi individualisé · Réservé aux abonnés Cours Individuels
                        </div>
                        <button
                          onClick={() => setIsPrivatePlanRequiredModalOpen(true)}
                          className="w-full py-2.5 bg-zinc-800/90 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 hover:border-zinc-500 font-heading font-bold text-xs uppercase tracking-wider rounded-lg transition-all cursor-pointer flex items-center justify-center"
                        >
                          Formule Cours Individuel requise
                        </button>
                      </div>
                    );
                  }

                  // 🔷 Membre avec formule cours individuel active : bouton actif & modal de confirmation standard
                  const remainingPlaces = Math.max(0, slot.maxCapacity - slot.bookedCount);

                  return (
                    <div
                      key={slot.id}
                      className="p-4 rounded-xl border border-[#00d8ff]/30 bg-gradient-to-br from-[#0b1b33]/40 to-[#0f172a] hover:border-[#00d8ff] hover:bg-[#0b1b33]/70 transition-all duration-200 flex flex-col justify-between gap-3 shadow-md shadow-black/20"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-base font-heading font-black text-brand-white flex items-center gap-1.5">
                          <Clock size={15} className="text-[#00d8ff]" />
                          {slot.startTime} → {slot.endTime}
                        </span>
                        <span className="text-[9px] font-bold uppercase px-2 py-0.5 rounded bg-[#00d8ff]/15 text-[#00d8ff] border border-[#00d8ff]/30">
                          {remainingPlaces} place{remainingPlaces > 1 ? "s" : ""} libre{remainingPlaces > 1 ? "s" : ""}
                        </span>
                      </div>
                      <div className="text-xs text-brand-white/60">
                        Petit effectif ({slot.bookedCount}/{slot.maxCapacity} inscrits · 50 min) · Suivi individualisé
                      </div>
                      <button
                        onClick={() => {
                          setBookingError(null);
                          setSelectedSlotForBooking(slot);
                        }}
                        className="w-full py-2.5 bg-[#00d8ff] hover:bg-brand-white text-black font-heading font-black text-xs uppercase tracking-wider rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-md shadow-[#00d8ff]/20"
                      >
                        Réserver ce créneau
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

          </div>

        </div>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          SECTION 2 : COURS ADULTES (AFFICHAGE PAR JOUR DU CALENDRIER RÉEL)
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {activeCategory === "Cours Adultes" && (
        <div className="space-y-6">
          {/* Banner adaptatif selon la formule du membre */}
          {isEssential ? (
            <div className="bg-gradient-to-r from-[#11223f] to-[#0a1120] border border-brand-blue/30 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-heading font-black uppercase px-2 py-0.5 rounded bg-brand-blue text-brand-black">
                    Formule Essentiel
                  </span>
                  <span className="text-xs font-bold text-brand-white">
                    Discipline choisie : <strong className="text-brand-blue uppercase">{memberSelectedDiscipline || "Kick Boxing"}</strong>
                  </span>
                </div>
                <p className="text-[11px] text-brand-white/60">
                  Accès libre à tous les créneaux de votre discipline, dans la limite de 3 séances par semaine.
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="px-4 py-2 bg-[#0a1120] border border-brand-white/10 rounded-xl text-center">
                  <span className="text-[9px] text-brand-white/40 block uppercase font-bold">Séances cette semaine</span>
                  <span className={cn(
                    "text-sm font-heading font-black",
                    isWeeklyLimitReached ? "text-brand-white/80" : "text-brand-blue"
                  )}>
                    {currentWeekBookingsCount} / 3 séances
                  </span>
                </div>
              </div>
            </div>
          ) : isLadyStriking ? (
            <div className="bg-gradient-to-r from-pink-950/40 to-[#0a1120] border border-pink-500/30 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3 text-xs text-pink-300 shadow-xl">
              <div className="flex items-center gap-2.5">
                <span className="text-[10px] font-heading font-black uppercase px-2 py-0.5 rounded bg-pink-500 text-black shrink-0">
                  Lady Striking
                </span>
                <span>Accès exclusif aux créneaux de la section 100% féminine.</span>
              </div>
            </div>
          ) : isKidBoxing ? (
            <div className="bg-gradient-to-r from-[#11223f] to-[#0a1120] border border-brand-blue/30 rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3 text-xs text-brand-blue shadow-xl">
              <div className="flex items-center gap-2.5">
                <span className="text-[10px] font-heading font-black uppercase px-2 py-0.5 rounded bg-brand-blue text-brand-black shrink-0">
                  Kid Boxing
                </span>
                <span>Accès aux créneaux adaptés à la tranche d&apos;âge (5–8 ans / 9–13 ans).</span>
              </div>
            </div>
          ) : !hasActiveSubscription && !hasSmallGroupAccess && hasCreditAccess ? (
            <div className="bg-gradient-to-r from-[#0b1b33] to-[#0a1120] border border-[#00d8ff]/30 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-heading font-black uppercase px-2 py-0.5 rounded bg-[#00d8ff] text-black">
                    Packs de séances
                  </span>
                  <span className="text-xs font-bold text-brand-white">
                    {availableCredits} séance{availableCredits > 1 ? "s" : ""} disponible{availableCredits > 1 ? "s" : ""}
                  </span>
                </div>
                <p className="text-[11px] text-brand-white/60">
                  Vous pouvez réserver n&apos;importe quel créneau Cours Adultes avec vos crédits disponibles.
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <Link
                  href="/tarifs"
                  className="px-3.5 py-1.5 bg-[#00d8ff]/15 hover:bg-[#00d8ff]/25 text-[#00d8ff] border border-[#00d8ff]/30 rounded-xl text-xs font-heading font-bold uppercase transition-all"
                >
                  Recharger
                </Link>
              </div>
            </div>
          ) : !hasActiveSubscription && !hasSmallGroupAccess && pendingPackRequest ? (
            <div className="bg-gradient-to-r from-[#172033] to-[#0c182c] border border-amber-400/40 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-heading font-black uppercase px-2 py-0.5 rounded bg-amber-400 text-black">
                    Demande en attente
                  </span>
                  <span className="text-xs font-bold text-brand-white">
                    {pendingPackRequest.plan?.name || "Pack Cours Adultes"}
                  </span>
                </div>
                <p className="text-[11px] text-brand-white/70">
                  Votre demande est en cours de validation par l&apos;équipe Striking Camp. Vos crédits seront utilisables dès confirmation.
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="px-3 py-1 bg-amber-400/10 border border-amber-400/20 text-amber-300 text-xs font-heading font-bold uppercase rounded-xl">
                  Validation en cours
                </span>
              </div>
            </div>
          ) : (
            <div className="bg-brand-blue/10 border border-brand-blue/20 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs text-brand-blue">
              <span>
                <strong>Planning Cours Adulte All Access :</strong> Accès illimité à toutes les séances collectives encadrées par le coach Mahfoud.
              </span>
              <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-brand-blue text-brand-black shrink-0">
                All Access
              </span>
            </div>
          )}

          {/* 1. SÉLECTEUR CALENDRIER DES 7 JOURS DE LA SEMAINE */}
          <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
            {DAYS_ORDER.map((day) => {
              const isSel = selectedDayName === day;
              const dayInfo = dayDateMap[day];
              const daySessionsCount = weekSessionsByDay[day]?.length || 0;
              const isToday = weekOffset === 0 && day === getCurrentDayName();
              const isPastDay = Boolean(dayInfo?.dateStr && dayInfo.dateStr < parisTodayStr);

              return (
                <button
                  key={day}
                  type="button"
                  disabled={isPastDay}
                  onClick={() => !isPastDay && setSelectedDayName(day)}
                  className={cn(
                    "p-3 rounded-xl border text-center transition-all flex flex-col items-center justify-center gap-1 relative",
                    isPastDay
                      ? "opacity-35 bg-zinc-900/40 border-zinc-800/40 text-zinc-600 cursor-not-allowed select-none"
                      : isSel
                      ? "bg-[#00d8ff] text-black font-black border-[#00d8ff] shadow-lg shadow-[#00d8ff]/20 cursor-pointer"
                      : "bg-brand-white/5 border-brand-white/10 text-brand-white/70 hover:text-brand-white hover:bg-brand-white/10 cursor-pointer"
                  )}
                >
                  {isToday && !isSel && !isPastDay && (
                    <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#00d8ff]" />
                  )}
                  <span
                    className={cn(
                      "text-[10px] uppercase font-bold tracking-wider",
                      isPastDay ? "text-zinc-600" : isSel ? "text-black/80" : "text-brand-white/50"
                    )}
                  >
                    {day}
                  </span>
                  <span className="text-xl font-heading font-black leading-none">
                    {dayInfo.dateNum}
                  </span>
                  <span
                    className={cn(
                      "text-[9px] uppercase font-semibold",
                      isPastDay ? "text-zinc-600" : isSel ? "text-black/70" : "text-[#00d8ff]"
                    )}
                  >
                    {daySessionsCount} cours
                  </span>
                </button>
              );
            })}
          </div>

          {/* 2. BARRE DE NAVIGATION JOUR PAR JOUR */}
          <div className="bg-[#0b1322] border border-brand-white/10 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg">
            <button
              type="button"
              disabled={!canGoPrevDay}
              onClick={handlePrevDay}
              className={cn(
                "p-2.5 rounded-xl transition-colors flex items-center gap-1.5 text-xs font-heading font-bold uppercase self-start sm:self-auto",
                !canGoPrevDay
                  ? "opacity-30 bg-brand-white/5 text-brand-white/30 cursor-not-allowed select-none"
                  : "bg-brand-white/5 hover:bg-brand-white/10 text-brand-white cursor-pointer"
              )}
            >
              <ChevronLeft size={16} />
              <span>Jour précédent</span>
            </button>

            <div className="text-center space-y-0.5">
              <div className="flex items-center justify-center gap-2">
                <span className="text-xs sm:text-sm font-heading font-black uppercase tracking-wider text-[#00d8ff]">
                  {dayDateMap[selectedDayName].fullDateLabel} {mondayDate.getFullYear()}
                </span>
                {isTodaySelected && (
                  <span className="px-2 py-0.5 rounded-full bg-[#00d8ff]/20 text-[#00d8ff] border border-[#00d8ff]/40 text-[9px] font-heading font-black uppercase">
                    Aujourd&apos;hui
                  </span>
                )}
              </div>
              <span className="text-[11px] text-brand-white/50 block">
                {smallGroupSessionsForSelectedDay.length} séance{smallGroupSessionsForSelectedDay.length > 1 ? "s" : ""} programmée{smallGroupSessionsForSelectedDay.length > 1 ? "s" : ""}
              </span>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-auto">
              {!isTodaySelected && (
                <button
                  onClick={handleResetToToday}
                  className="px-3 py-2 rounded-xl bg-[#00d8ff]/15 hover:bg-[#00d8ff]/30 text-[#00d8ff] border border-[#00d8ff]/30 text-xs font-heading font-bold uppercase transition-colors cursor-pointer"
                >
                  Aujourd&apos;hui
                </button>
              )}

              <button
                onClick={handleNextDay}
                className="p-2.5 rounded-xl bg-brand-white/5 hover:bg-brand-white/10 text-brand-white transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-heading font-bold uppercase"
              >
                <span>Jour suivant</span>
                <ChevronRight size={16} />
              </button>
            </div>
          </div>

          {/* 3. LISTE DES COURS SMALL GROUP DU JOUR SÉLECTIONNÉ */}
          <div className="space-y-4">
            {smallGroupSessionsForSelectedDay.length === 0 ? (
              <div className="bg-[#0f172a] border border-brand-white/10 rounded-2xl p-8 text-center space-y-2">
                <p className="text-sm font-heading font-bold uppercase text-brand-white">
                  Aucun cours Adulte programmé pour le {dayDateMap[selectedDayName].fullDateLabel}
                </p>
                <p className="text-xs text-brand-white/50">
                  Sélectionnez un autre jour dans le calendrier ou naviguez avec les flèches pour voir les séances disponibles.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {smallGroupSessionsForSelectedDay.map((session) => {
                  const isMine = session.isBookedByMe;
                  const isFull = session.bookedCount >= session.maxCapacity;
                  const isPast = Boolean(session.isPast);

                  return (
                    <div
                      key={session.id}
                      className={cn(
                        "border rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all duration-200",
                        isPast
                          ? isMine
                            ? "bg-[#0b1320]/80 border-zinc-800/80 opacity-70"
                            : "bg-zinc-950/60 border-zinc-800/60 opacity-50 select-none"
                          : isMine
                          ? "bg-gradient-to-r from-brand-blue/15 to-[#0f172a] border-brand-blue"
                          : isFull
                          ? "bg-zinc-900/50 border-zinc-800 opacity-60"
                          : "bg-[#0f172a] hover:bg-[#162032] border-brand-white/10"
                      )}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span
                            className={cn(
                              "text-base sm:text-lg font-heading font-bold uppercase tracking-wide",
                              isPast ? "text-zinc-400" : "text-brand-white"
                            )}
                          >
                            {session.discipline}
                          </span>
                          <span
                            className={cn(
                              "text-[10px] font-bold uppercase px-2 py-0.5 rounded border",
                              isPast
                                ? "bg-zinc-800/60 text-zinc-500 border-zinc-700/60"
                                : getLevelBadgeClasses(session.level, session.discipline)
                            )}
                          >
                            {session.discipline === "Lady Striking" ? "100% féminin" : session.level}
                          </span>
                          {!isPast && isFull && (
                            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded border bg-red-500/20 text-red-400 border-red-500/30">
                              Complet
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-3 text-xs text-brand-white/60">
                          <span
                            className={cn(
                              "flex items-center gap-1 font-bold",
                              isPast ? "text-zinc-400" : "text-[#00d8ff]"
                            )}
                          >
                            <Clock size={13} />
                            {session.startTime} → {session.endTime}
                          </span>
                          <span className="text-brand-white/40">• 60 min</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-end">
                        {isPast ? (
                          isMine ? (
                            <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-zinc-800/80 border border-zinc-700 text-zinc-300 rounded-xl text-xs font-bold uppercase select-none">
                              <Check size={14} className="text-[#00d8ff]" />
                              Séance passée
                            </div>
                          ) : (
                            <div className="px-4 py-2 bg-zinc-900/80 border border-zinc-800 text-zinc-500 rounded-xl text-xs font-semibold uppercase select-none">
                              Terminé
                            </div>
                          )
                        ) : isMine ? (
                          <div className="flex items-center gap-2">
                            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-brand-blue/20 border border-brand-blue text-[#00d8ff] rounded-lg text-xs font-black uppercase">
                              <Check size={14} />
                              Inscrit
                            </div>
                            <button
                              onClick={() => handleCancelClick(session)}
                              className="px-3 py-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-400 rounded-lg text-xs font-bold uppercase transition-colors cursor-pointer border border-red-500/20"
                            >
                              Annuler
                            </button>
                          </div>
                        ) : isFull ? (
                          <div className="px-4 py-2 bg-zinc-800 text-zinc-500 border border-zinc-700 rounded-xl text-xs font-semibold uppercase">
                            Complet
                          </div>
                        ) : !hasActiveSubscription && !hasSmallGroupAccess ? (
                          hasCreditAccess ? (
                            <button
                              onClick={() => {
                                setBookingError(null);
                                setSelectedSlotForBooking(session);
                              }}
                              className="px-4 py-2.5 rounded-xl font-heading font-black text-xs uppercase tracking-wider bg-[#00d8ff] hover:bg-brand-white text-black transition-all cursor-pointer shadow-md shadow-[#00d8ff]/20 flex items-center gap-1.5"
                            >
                              <span>RÉSERVER</span>
                              <span className="px-1.5 py-0.5 rounded bg-black/20 text-[10px] font-bold">1 CRÉDIT</span>
                            </button>
                          ) : pendingPackRequest ? (
                            <div
                              title="Votre demande de pack de séances est en cours de validation par Striking Camp."
                              className="px-3.5 py-2 bg-amber-400/10 border border-amber-400/20 text-amber-300 rounded-xl text-[11px] font-heading font-bold uppercase text-center"
                            >
                              Pack en validation
                            </div>
                          ) : (
                            <Link
                              href="/tarifs"
                              className="px-4 py-2 bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/80 border border-brand-white/10 rounded-xl text-xs font-heading font-bold uppercase transition-all"
                            >
                              Adhésion / Pack requis
                            </Link>
                          )
                        ) : isEssential && memberSelectedDiscipline && !session.discipline.toLowerCase().includes(memberSelectedDiscipline.toLowerCase()) && !memberSelectedDiscipline.toLowerCase().includes(session.discipline.toLowerCase()) ? (
                          <div
                            title={`Votre formule Essentiel donne accès à la discipline ${memberSelectedDiscipline}`}
                            className="px-3 py-2 bg-zinc-900 border border-zinc-800 text-zinc-500 rounded-xl text-[11px] font-heading font-semibold uppercase text-center"
                          >
                            Hors discipline ({memberSelectedDiscipline})
                          </div>
                        ) : isEssential && isWeeklyLimitReached ? (
                          <div
                            title="Vous avez atteint le maximum de 3 séances pour cette semaine"
                            className="px-3.5 py-2 bg-brand-white/5 border border-brand-white/10 text-brand-white/70 rounded-xl text-[11px] font-heading font-bold uppercase text-center"
                          >
                            Quota 3/3 atteint
                          </div>
                        ) : isLadyStriking && !session.discipline.toLowerCase().includes("lady") && session.planningCategory !== "lady_striking" ? (
                          <div className="px-3 py-2 bg-zinc-900 border border-zinc-800 text-zinc-500 rounded-xl text-[11px] font-heading font-semibold uppercase text-center">
                            Réservé Cours Adulte
                          </div>
                        ) : (session.planningCategory === "lady_striking" || session.discipline.toLowerCase().includes("lady")) && !isLadyStriking && (!memberSelectedDiscipline || !memberSelectedDiscipline.toLowerCase().includes("lady")) ? (
                          <div className="px-3 py-2 bg-zinc-900 border border-pink-500/20 text-pink-400/80 rounded-xl text-[11px] font-heading font-semibold uppercase text-center">
                            100% Féminin
                          </div>
                        ) : (
                          <button
                            onClick={() => setSelectedSlotForBooking(session)}
                            className="px-5 py-2.5 rounded-xl font-heading font-black text-xs uppercase tracking-wider bg-[#00d8ff] hover:bg-brand-white text-black transition-all cursor-pointer shadow-md shadow-[#00d8ff]/20"
                          >
                            RÉSERVER
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}



      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          MODAL 1 : CONFIRMATION DE RÉSERVATION
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <AnimatePresence>
        {selectedSlotForBooking && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setSelectedSlotForBooking(null)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            />

            <motion.div
              initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              className="relative w-full max-w-md bg-[#0f172a] border border-brand-white/10 rounded-2xl p-6 sm:p-8 shadow-2xl z-10 space-y-5"
            >
              <div className="flex items-center justify-between pb-3 border-b border-brand-white/10">
                <h3 className="text-xl font-heading font-bold uppercase tracking-wider text-brand-white">
                  Confirmer la réservation
                </h3>
                <button onClick={() => setSelectedSlotForBooking(null)} className="text-brand-white/50 hover:text-brand-white">
                  <X size={18} />
                </button>
              </div>

              {selectedSlotForBooking.category === "Cours Individuels" && (
                <div className="p-3.5 bg-[#0b1b33] border border-[#00d8ff]/30 rounded-xl flex items-center justify-between">
                  <div className="text-xs">
                    <span className="font-bold text-[#00d8ff] block uppercase">Décompte de séance</span>
                    <span className="text-brand-white/70">Solde restant après confirmation : {Math.max(0, remainingQuota - 1)} / {totalQuota}</span>
                  </div>
                  <span className="text-xs font-black px-2 py-0.5 rounded bg-[#00d8ff]/20 text-[#00d8ff] border border-[#00d8ff]/30">
                    -1 séance
                  </span>
                </div>
              )}

              {selectedSlotForBooking.category === "Cours Adultes" && !hasActiveSubscription && !hasSmallGroupAccess && hasCreditAccess && (
                <div className="p-3.5 bg-[#0b1b33] border border-[#00d8ff]/30 rounded-xl flex items-center justify-between">
                  <div className="text-xs">
                    <span className="font-bold text-[#00d8ff] block uppercase">Décompte Pack de séances</span>
                    <span className="text-brand-white/70">1 séance sera débitée. Solde restant : {Math.max(0, availableCredits - 1)} / {availableCredits}</span>
                  </div>
                  <span className="text-xs font-black px-2 py-0.5 rounded bg-[#00d8ff]/20 text-[#00d8ff] border border-[#00d8ff]/30">
                    -1 crédit
                  </span>
                </div>
              )}

              <div className="bg-brand-white/5 border border-brand-white/10 rounded-xl p-4 space-y-2 text-xs">
                <div className="flex justify-between border-b border-brand-white/10 pb-2">
                  <span className="text-brand-white/50 uppercase">Discipline</span>
                  <span className="font-bold text-brand-white">
                    {selectedSlotForBooking.category === "Cours Individuels" ? selectedDiscipline : selectedSlotForBooking.discipline}
                  </span>
                </div>
                <div className="flex justify-between border-b border-brand-white/10 pb-2">
                  <span className="text-brand-white/50 uppercase">Niveau</span>
                  <span className="font-bold text-[#00d8ff]">
                    {selectedSlotForBooking.category === "Cours Individuels" ? selectedLevel : selectedSlotForBooking.level}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-brand-white/50 uppercase">Date & Créneau</span>
                  <span className="font-bold text-brand-white">{selectedSlotForBooking.day} · {selectedSlotForBooking.startTime} → {selectedSlotForBooking.endTime}</span>
                </div>
              </div>

              {/* Error Message */}
              {bookingError && (
                <div className="p-3.5 bg-red-500/10 border border-red-500/30 rounded-xl flex items-start gap-2.5 text-xs text-red-400">
                  <AlertCircle size={16} className="shrink-0 mt-0.5" />
                  <span>{bookingError}</span>
                </div>
              )}

              <div className="flex gap-3">
                <button
                  onClick={() => {
                    setSelectedSlotForBooking(null);
                    setBookingError(null);
                  }}
                  disabled={isSubmitting}
                  className="flex-1 py-3 bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/70 font-heading font-bold text-xs uppercase rounded-xl transition-all cursor-pointer disabled:opacity-50"
                >
                  Annuler
                </button>
                <button
                  onClick={handleConfirmBooking}
                  disabled={isSubmitting}
                  className="flex-1 py-3 font-heading font-black text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer text-black bg-[#00d8ff] hover:bg-brand-white shadow-lg shadow-[#00d8ff]/20 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      <span>Confirmation...</span>
                    </>
                  ) : (
                    <span>Confirmer</span>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          MODAL 2 : ANNULATION AUTORISÉE (≥ 24H)
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <AnimatePresence>
        {slotForCancel && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => {
                if (!isSubmitting) {
                  setSlotForCancel(null);
                  setBookingError(null);
                }
              }}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            />

            <motion.div
              initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              className="relative w-full max-w-md bg-[#0f172a] border border-[#00d8ff]/30 rounded-2xl p-6 sm:p-8 shadow-2xl z-10 space-y-5"
            >
              <div>
                <h3 className="text-xl font-heading font-bold uppercase tracking-wider text-brand-white">
                  Annulation autorisée (&ge; 24h)
                </h3>
                <p className="text-xs text-[#00d8ff] mt-0.5">
                  Cette annulation intervient plus de 24h avant le cours.
                </p>
              </div>

              {/* Error Message */}
              {bookingError && (
                <div className="p-3.5 bg-red-500/10 border border-red-500/30 rounded-xl flex items-start gap-2.5 text-xs text-red-400">
                  <AlertCircle size={16} className="shrink-0 mt-0.5" />
                  <span>{bookingError}</span>
                </div>
              )}

              {slotForCancel.category === "Cours Individuels" && (
                <div className="p-3.5 bg-[#0b1b33] border border-[#00d8ff]/30 rounded-xl text-xs space-y-1">
                  <div className="font-bold uppercase text-[#00d8ff] flex items-center gap-1.5">
                    <CheckCircle2 size={14} className="text-[#00d8ff]" />
                    <span>Restitution intégrale du quota</span>
                  </div>
                  <p className="text-brand-white/80 text-[11px]">
                    La séance sera immédiatement restituée à votre quota (nouveau solde : {Math.min(totalQuota, remainingQuota + 1)} / {totalQuota}).
                  </p>
                </div>
              )}

              {slotForCancel.category === "Cours Adultes" && (
                <div className="p-3.5 bg-[#0b1b33] border border-[#00d8ff]/30 rounded-xl text-xs space-y-1">
                  <div className="font-bold uppercase text-[#00d8ff] flex items-center gap-1.5">
                    <CheckCircle2 size={14} className="text-[#00d8ff]" />
                    <span>Annulation sans frais (&ge; 24h)</span>
                  </div>
                  <p className="text-brand-white/80 text-[11px]">
                    Si cette réservation a utilisé un crédit de séance, 1 crédit sera immédiatement restitué à votre pack.
                  </p>
                </div>
              )}

              <div className="bg-brand-white/5 border border-brand-white/10 rounded-xl p-3.5 text-xs space-y-1.5">
                <div className="text-brand-white/50 uppercase">Séance concernée :</div>
                <div className="font-bold text-brand-white text-sm">{slotForCancel.discipline} ({slotForCancel.level})</div>
                <div className="text-[#00d8ff] font-semibold">{slotForCancel.day} · {slotForCancel.startTime} → {slotForCancel.endTime}</div>
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => {
                    setSlotForCancel(null);
                    setBookingError(null);
                  }}
                  disabled={isSubmitting}
                  className="flex-1 py-3 bg-brand-white/10 hover:bg-brand-white/20 text-brand-white font-heading font-bold text-xs uppercase rounded-xl transition-all cursor-pointer disabled:opacity-50"
                >
                  Garder ma place
                </button>
                <button
                  onClick={handleConfirmCancel}
                  disabled={isSubmitting}
                  className="flex-1 py-3 bg-red-500/20 hover:bg-red-500 text-red-300 hover:text-white border border-red-500/30 hover:border-red-500 font-heading font-bold text-xs uppercase rounded-xl transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      <span>Annulation...</span>
                    </>
                  ) : (
                    <span>Confirmer l&apos;annulation</span>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          MODAL 3 : ANNULATION IMPOSSIBLE (< 24H)
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <AnimatePresence>
        {blockedLateSlot && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setBlockedLateSlot(null)}
              className="fixed inset-0 bg-black/85 backdrop-blur-sm"
            />

            <motion.div
              initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              className="relative w-full max-w-md bg-[#0f172a] border border-red-500/40 rounded-2xl p-6 sm:p-8 shadow-2xl z-10 space-y-5"
            >
              <div className="pb-3 border-b border-brand-white/10">
                <h3 className="text-lg sm:text-xl font-heading font-black uppercase tracking-wider text-brand-white">
                  Annulation impossible
                </h3>
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-500/30 inline-block mt-0.5">
                  Délai inférieur à 24h
                </span>
              </div>

              <div className="bg-red-950/30 border border-red-500/30 rounded-xl p-4 space-y-2 text-xs text-red-200/90 leading-relaxed">
                <p className="font-semibold text-red-300 flex items-center gap-1.5">
                  <AlertTriangle size={15} className="text-red-400 shrink-0" />
                  Règle d&apos;annulation stricte des 24 heures :
                </p>
                <p>
                  Cette réservation ne peut plus être annulée en ligne car la séance commence dans moins de 24 heures.
                </p>
                <p className="text-red-300/80">
                  Pour toute demande exceptionnelle, veuillez contacter votre coach.
                </p>
              </div>

              <div className="bg-brand-white/5 border border-brand-white/10 rounded-xl p-3.5 text-xs space-y-1">
                <div className="text-brand-white/50 uppercase">Séance concernée :</div>
                <div className="font-bold text-brand-white text-sm">{blockedLateSlot.discipline} ({blockedLateSlot.level})</div>
                <div className="text-[#00d8ff] font-semibold">{blockedLateSlot.day} · {blockedLateSlot.startTime} → {blockedLateSlot.endTime}</div>
              </div>

              <div className="space-y-2">
                <a
                  href={coachWhatsAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-3 bg-[#25D366] hover:bg-[#1EBE5D] text-black font-heading font-black text-xs uppercase tracking-wider rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-[#25D366]/20 cursor-pointer"
                >
                  <MessageCircle size={16} />
                  Contacter le coach sur WhatsApp
                </a>
                <button
                  onClick={() => setBlockedLateSlot(null)}
                  className="w-full py-2.5 bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/70 font-heading font-bold text-xs uppercase rounded-xl transition-all cursor-pointer"
                >
                  Fermer
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          MODAL 4 : FORMULE COURS PRIVÉ REQUISE
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <AnimatePresence>
        {isPrivatePlanRequiredModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsPrivatePlanRequiredModalOpen(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            />

            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 15 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 15 }}
              className="relative w-full max-w-md bg-[#0f172a] border border-[#00d8ff]/30 rounded-2xl p-6 sm:p-8 shadow-2xl z-10 space-y-5"
            >
              <div className="pb-3 border-b border-brand-white/10">
                <h3 className="text-lg sm:text-xl font-heading font-black uppercase tracking-wider text-brand-white">
                  Formule Cours Individuel requise
                </h3>
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#00d8ff]/20 text-[#00d8ff] border border-[#00d8ff]/30 inline-block mt-0.5">
                  Accès réservé
                </span>
              </div>

              <div className="bg-[#0b1b33]/60 border border-[#00d8ff]/20 rounded-xl p-4 space-y-2 text-xs text-brand-white/80 leading-relaxed">
                <p className="font-semibold text-brand-white">
                  Vous devez posséder une formule Cours Individuel active pour pouvoir réserver cette séance.
                </p>
                <p className="text-brand-white/60">
                  Consultez nos formules pour accéder aux réservations de Cours Individuels (petit effectif de 4 à 6 pratiquants) et bénéficier d&apos;un accompagnement technique individualisé avec votre coach.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <button
                  onClick={() => setIsPrivatePlanRequiredModalOpen(false)}
                  className="flex-1 py-3 bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/70 font-heading font-bold text-xs uppercase rounded-xl transition-all cursor-pointer border border-brand-white/10 text-center"
                >
                  Fermer
                </button>
                <Link
                  href="/tarifs"
                  className="flex-1 py-3 bg-[#00d8ff] hover:bg-brand-white text-black font-heading font-black text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer text-center flex items-center justify-center gap-2 shadow-lg shadow-[#00d8ff]/20"
                >
                  Voir les formules
                </Link>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          MODAL 4 : SUCCÈS & RETOUR VISUEL
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <AnimatePresence>
        {isSuccessModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setIsSuccessModalOpen(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            />

            <motion.div
              initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              className="relative w-full max-w-md bg-[#0f172a] border border-brand-white/10 rounded-2xl p-6 sm:p-8 shadow-2xl z-10 text-center space-y-4"
            >
              <div className="w-14 h-14 rounded-full bg-[#00d8ff]/20 text-[#00d8ff] border border-[#00d8ff]/30 flex items-center justify-center mx-auto">
                <CheckCircle2 size={32} />
              </div>
              <h3 className="text-2xl font-heading font-bold uppercase tracking-wider text-brand-white">
                Opération validée
              </h3>
              <p className="text-xs text-brand-white/70 leading-relaxed max-w-xs mx-auto">
                {successMessage}
              </p>
              <button
                onClick={() => setIsSuccessModalOpen(false)}
                className="w-full py-3 bg-[#00d8ff] hover:bg-brand-white text-black font-heading font-black text-xs uppercase tracking-wider rounded-xl transition-colors cursor-pointer"
              >
                Retour au planning
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
}
