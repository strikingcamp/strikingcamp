import type { SupabaseClient } from "@supabase/supabase-js";
import {
  DAYS_ORDER,
  type DayName,
  type PlanningCategory,
  type ScheduleCourse,
} from "@/data/planning";
import { getDisciplinePlanningCategory, getTargetAgeGroup } from "@/lib/access-control";
import { getLegacyKidBoxingSlot } from "@/lib/kid-boxing/pricing";
import type { KidBoxingLegacySlotCode, KidBoxingSlotCode } from "@/lib/kid-boxing/types";

export interface DynamicScheduleTemplate {
  id: string;
  day_of_week: number;
  start_time: string;
  end_time: string | null;
  type: string;
  discipline: string;
  level: string | null;
  max_capacity: number | null;
  is_active: boolean;
  category?: string | null;
  target_age_group?: string | null;
}

export interface DynamicKidBoxingSlot {
  id: string;
  dayOfWeek: number;
  dayLabel: DayName;
  startTime: string;
  endTime: string;
  timeLabel: string;
  fullLabel: string;
  maxCapacity: number | null;
  level: string | null;
  /**
   * Identifiant historique compatible avec `kid_boxing_registrations.slot_code`
   * (`mercredi_16h00` pour Mercredi, `samedi_15h00` pour Samedi).
   * `null` si l'administrateur a configuré un autre jour.
   */
  legacySlotCode: KidBoxingLegacySlotCode | null;
  /**
   * Code normalisé utilisable sur tous les jours de la semaine (utilise `legacySlotCode`
   * pour Mercredi/Samedi afin de préserver la compatibilité ascendante, sinon ex: `jeudi_17h00`).
   */
  dynamicSlotCode: string;
}

export interface DynamicCapacitySummary {
  min: number | null;
  max: number | null;
  distinctValues: number[];
  templateCount: number;
  displayLabel: string;
}

export type DynamicTemplatesResult =
  | { ok: true; templates: DynamicScheduleTemplate[] }
  | { ok: false; templates: []; error: string };

export function formatHourFr(hhmm: string): string {
  const clean = (hhmm || "").trim().slice(0, 5);
  const [h, m] = clean.split(":");
  if (!h || !m) return clean;
  return `${h}h${m}`;
}

export function createEmptyPublicSchedule(): Record<
  PlanningCategory,
  Record<DayName, ScheduleCourse[]>
> {
  const initDays = (): Record<DayName, ScheduleCourse[]> => ({
    Lundi: [],
    Mardi: [],
    Mercredi: [],
    Jeudi: [],
    Vendredi: [],
    Samedi: [],
    Dimanche: [],
  });
  return {
    "Cours Adulte": initDays(),
    "Lady Striking": initDays(),
    "Kid Boxing": initDays(),
  };
}

/**
 * Lit les templates de planning actifs depuis `public.recurring_schedule_templates`.
 * Distingue strictement un succès vide (`ok: true, templates: []`) d'une erreur Supabase (`ok: false`).
 * Ne retourne JAMAIS de faux horaires statiques de remplacement.
 */
export async function fetchActiveScheduleTemplates(
  supabase: SupabaseClient,
  options?: { type?: "small_group" | "private" | "all" }
): Promise<DynamicTemplatesResult> {
  try {
    let query = supabase
      .from("recurring_schedule_templates")
      .select(
        "id, day_of_week, start_time, end_time, type, discipline, level, max_capacity, is_active, category, target_age_group"
      )
      .eq("is_active", true)
      .order("day_of_week", { ascending: true })
      .order("start_time", { ascending: true });

    if (options?.type && options.type !== "all") {
      query = query.eq("type", options.type);
    }

    const { data, error } = await query;

    if (error) {
      return {
        ok: false,
        templates: [],
        error: error.message || "Erreur de lecture du planning Supabase.",
      };
    }

    return {
      ok: true,
      templates: (data || []) as DynamicScheduleTemplate[],
    };
  } catch (err) {
    return {
      ok: false,
      templates: [],
      error: err instanceof Error ? err.message : "Erreur inattendue de lecture du planning.",
    };
  }
}

/**
 * Construit la grille publique par catégorie (Cours Adulte, Lady Striking, Kid Boxing)
 * exclusivement à partir des templates actifs retournés par Supabase.
 */
export function buildPublicScheduleFromTemplates(
  templates: DynamicScheduleTemplate[]
): Record<PlanningCategory, Record<DayName, ScheduleCourse[]>> {
  const dynamicSchedule = createEmptyPublicSchedule();

  for (const t of templates) {
    if (t.is_active === false) continue;
    if (t.type !== "small_group") continue;

    const day = DAYS_ORDER[t.day_of_week];
    if (!day) continue;

    const start = (t.start_time || "").slice(0, 5);
    const end = t.end_time ? t.end_time.slice(0, 5) : "";
    const timeFormatted = end ? `${start} → ${end}` : start;

    const categoryKey = getDisciplinePlanningCategory(t.discipline, t.category ?? undefined);
    const cat: PlanningCategory =
      categoryKey === "lady_striking"
        ? "Lady Striking"
        : categoryKey === "kid_boxing"
        ? "Kid Boxing"
        : "Cours Adulte";

    const ageGroup = getTargetAgeGroup(t.level ?? undefined, t.target_age_group ?? undefined);

    dynamicSchedule[cat][day].push({
      name: t.discipline,
      level: t.level || undefined,
      time: timeFormatted,
      places: "",
      category: categoryKey,
      ageGroup,
    });
  }

  return dynamicSchedule;
}

/**
 * Mappe un `day_of_week` (0=Lundi .. 6=Dimanche) vers un code historique `KidBoxingSlotCode`
 * compatible avec les identifiants historiques de `kid_boxing_registrations`.
 */
export function mapDayOfWeekToLegacyKidBoxingSlotCode(
  dayOfWeek: number
): KidBoxingLegacySlotCode | null {
  if (dayOfWeek === 2) return "mercredi_16h00";
  if (dayOfWeek === 5) return "samedi_15h00";
  return null;
}

const DAY_SLUGS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"] as const;

export function buildDynamicKidBoxingSlotCode(
  dayOfWeek: number,
  startTime: string
): string {
  const legacy = mapDayOfWeekToLegacyKidBoxingSlotCode(dayOfWeek);
  if (legacy) return legacy;
  const daySlug = DAY_SLUGS[dayOfWeek] || "jour";
  const hhmm = formatHourFr(startTime).replace(/[^0-9h]/g, "");
  return `${daySlug}_${hhmm || "00h00"}`;
}

/**
 * Extrait les créneaux Kid Boxing actifs depuis les templates Supabase.
 * Ne génère JAMAIS d'horaires inventés si aucun créneau Kid Boxing n'est actif.
 */
export function extractKidBoxingDynamicSlots(
  templates: DynamicScheduleTemplate[]
): DynamicKidBoxingSlot[] {
  const kidTemplates = templates
    .filter((t) => {
      if (t.is_active === false) return false;
      if (t.type !== "small_group") return false;
      const cat = getDisciplinePlanningCategory(t.discipline, t.category ?? undefined);
      return cat === "kid_boxing";
    })
    .sort((a, b) => {
      if (a.day_of_week !== b.day_of_week) return a.day_of_week - b.day_of_week;
      return (a.start_time || "").localeCompare(b.start_time || "");
    });

  return kidTemplates
    .map((t) => {
      const dayLabel = DAYS_ORDER[t.day_of_week];
      if (!dayLabel) return null;
      const startTime = (t.start_time || "").slice(0, 5);
      const endTime = t.end_time ? t.end_time.slice(0, 5) : "";
      const timeLabel = endTime
        ? `${formatHourFr(startTime)} – ${formatHourFr(endTime)}`
        : formatHourFr(startTime);

      return {
        id: t.id,
        dayOfWeek: t.day_of_week,
        dayLabel,
        startTime,
        endTime,
        timeLabel,
        fullLabel: `${dayLabel} · ${timeLabel}`,
        maxCapacity: typeof t.max_capacity === "number" ? t.max_capacity : null,
        level: t.level || null,
        legacySlotCode: mapDayOfWeekToLegacyKidBoxingSlotCode(t.day_of_week),
        dynamicSlotCode: buildDynamicKidBoxingSlotCode(t.day_of_week, startTime),
      } satisfies DynamicKidBoxingSlot;
    })
    .filter((slot): slot is DynamicKidBoxingSlot => slot !== null);
}

/**
 * Résout le libellé affiché pour un `slot_code` historique (`mercredi_16h00` / `samedi_15h00`)
 * en priorité depuis les créneaux dynamiques actifs configurés par l'administrateur,
 * avec repli sûr pour les dossiers historiques dont le créneau a été ultérieurement désactivé.
 */
export function resolveKidBoxingSlotLabel(
  slotCode: KidBoxingSlotCode,
  dynamicSlots: DynamicKidBoxingSlot[],
  snapshotLabel?: string | null
): string {
  if (snapshotLabel && snapshotLabel.trim().length > 0) {
    return snapshotLabel.trim();
  }
  const matched = dynamicSlots.find(
    (s) => s.legacySlotCode === slotCode || s.dynamicSlotCode === slotCode
  );
  if (matched) return matched.fullLabel;
  return getLegacyKidBoxingSlot(slotCode)?.fullLabel || slotCode;
}

/**
 * Résume de façon lisible une liste de créneaux Kid Boxing dynamiques
 * (ex: "Samedi 15h00 – 16h00" ou "Mercredi 11h00 – 12h30 · Samedi 15h00 – 16h30").
 */
export function formatKidBoxingSlotsSummary(slots: DynamicKidBoxingSlot[]): string | null {
  if (!slots || slots.length === 0) return null;
  return slots.map((s) => `${s.dayLabel} ${s.timeLabel}`).join(" · ");
}

/**
 * Calcule les capacités réelles configurées dans `recurring_schedule_templates`
 * pour un type de séance donné (`small_group` ou `private`), sans aucune valeur figée.
 */
export function computeDynamicCapacitySummary(
  templates: DynamicScheduleTemplate[],
  type: "small_group" | "private"
): DynamicCapacitySummary {
  const active = templates.filter(
    (t) => t.is_active !== false && t.type === type && typeof t.max_capacity === "number" && t.max_capacity > 0
  );

  if (active.length === 0) {
    return {
      min: null,
      max: null,
      distinctValues: [],
      templateCount: 0,
      displayLabel: "Non configuré",
    };
  }

  const values = Array.from(new Set(active.map((t) => Number(t.max_capacity)))).sort(
    (a, b) => a - b
  );
  const min = values[0];
  const max = values[values.length - 1];

  return {
    min,
    max,
    distinctValues: values,
    templateCount: active.length,
    displayLabel: min === max ? `${max} max` : `${min} à ${max} max`,
  };
}
