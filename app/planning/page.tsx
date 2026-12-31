import { createClient } from "@supabase/supabase-js";
import PlanningSection, { type PlanningLoadState } from "@/components/sections/PlanningSection";
import {
  type PlanningCategory,
  type DayName,
  type ScheduleCourse,
} from "@/data/planning";
import {
  buildPublicScheduleFromTemplates,
  createEmptyPublicSchedule,
  fetchActiveScheduleTemplates,
} from "@/lib/supabase/dynamic-schedule";

export const metadata = {
  title: "Planning des Cours de Boxe et Sports de Combat à Marseille (13010)",
  description:
    "Consultez les horaires et le planning des cours au Striking Camp Marseille (13010) : Boxe Anglaise, Kick Boxing, Muay Thaï, Lady Striking, Cours Adulte et cours individuels du lundi au samedi.",
  alternates: {
    canonical: "https://www.strikingcamp.com/planning",
  },
  openGraph: {
    title: "Planning des Cours de Boxe à Marseille (13010) | Striking Camp",
    description:
      "Consultez les horaires et le planning des cours au Striking Camp Marseille (13010) : Boxe Anglaise, Kick Boxing, Muay Thaï, Lady Striking, Cours Adulte et cours individuels.",
    url: "https://www.strikingcamp.com/planning",
    siteName: "Striking Camp",
    locale: "fr_FR",
    type: "website",
    images: [
      {
        url: "https://www.strikingcamp.com/sacSalle.jpg",
        width: 1200,
        height: 630,
        alt: "Planning et Horaires des Cours Striking Camp Marseille 13010",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Planning des Cours de Boxe à Marseille (13010) | Striking Camp",
    description:
      "Consultez les horaires et le planning des cours au Striking Camp Marseille (13010) : Boxe Anglaise, Kick Boxing, Muay Thaï, Lady Striking, Cours Adulte et cours individuels.",
    images: ["https://www.strikingcamp.com/sacSalle.jpg"],
  },
};

export const dynamic = "force-dynamic";

export default async function PlanningPage() {
  let scheduleData: Record<PlanningCategory, Record<DayName, ScheduleCourse[]>> =
    createEmptyPublicSchedule();
  let scheduleState: PlanningLoadState = "empty";
  let isSmallGroupActive = true;

  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey =
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseKey) {
      console.error("[PlanningPage] Configuration Supabase manquante.");
      scheduleState = "error";
    } else {
      const supabase = createClient(supabaseUrl, supabaseKey);

      const [settingsRes, templatesRes] = await Promise.all([
        supabase
          .from("service_settings")
          .select("service_key, is_active")
          .eq("service_key", "small_group")
          .maybeSingle(),
        fetchActiveScheduleTemplates(supabase, { type: "small_group" }),
      ]);

      if (settingsRes.data) {
        isSmallGroupActive = Boolean(settingsRes.data.is_active);
      }

      if (!templatesRes.ok) {
        console.error("[PlanningPage] Erreur chargement planning Supabase :", templatesRes.error);
        scheduleState = "error";
      } else if (templatesRes.templates.length === 0) {
        scheduleState = "empty";
      } else {
        scheduleData = buildPublicScheduleFromTemplates(templatesRes.templates);
        scheduleState = "loaded";
      }
    }
  } catch (err) {
    console.error("[PlanningPage] Exception lors du chargement du planning Supabase :", err);
    scheduleState = "error";
  }

  return (
    <div className="pt-20 bg-transparent min-h-screen">
      <PlanningSection
        initialScheduleData={scheduleData}
        scheduleState={scheduleState}
        isSmallGroupActive={isSmallGroupActive}
      />
    </div>
  );
}
