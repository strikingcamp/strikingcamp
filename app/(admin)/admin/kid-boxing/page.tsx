import type { Metadata } from "next";
import { getAdminKidBoxingOverviewAction } from "./actions";
import { getKidBoxingAgeSettingsServer } from "@/lib/kid-boxing/settings";
import { createAdminClient } from "@/lib/supabase/server";
import {
  extractKidBoxingDynamicSlots,
  fetchActiveScheduleTemplates,
} from "@/lib/supabase/dynamic-schedule";
import AdminKidBoxingView from "@/components/admin/kid-boxing/AdminKidBoxingView";

export const metadata: Metadata = {
  title: "Kid Boxing — Administration | Striking Camp Marseille",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AdminKidBoxingPage() {
  const [overview, ageSettings, templatesRes] = await Promise.all([
    getAdminKidBoxingOverviewAction(),
    getKidBoxingAgeSettingsServer(),
    fetchActiveScheduleTemplates(createAdminClient(), { type: "small_group" }),
  ]);

  const dynamicSlots = templatesRes.ok
    ? extractKidBoxingDynamicSlots(templatesRes.templates)
    : [];

  return (
    <AdminKidBoxingView
      initialRegistrations={overview.registrations}
      initialKpis={overview.kpis}
      initialAgeSettings={ageSettings}
      dynamicSlots={dynamicSlots}
      migrationMissing={overview.migrationMissing}
      initialError={overview.error}
    />
  );
}
