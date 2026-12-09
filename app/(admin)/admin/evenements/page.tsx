import { createClient, createAdminClient } from "@/lib/supabase/server";
import {
  attachAdminEventRegistrationData,
  getAdminEventsWithRealDates,
} from "@/lib/supabase/events";
import AdminEvenementsView from "@/components/admin/AdminEvenementsView";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Gestion des Événements | Administration Striking Camp",
  description: "Création, modification et gestion des stages et masterclasses du Striking Camp.",
};

export default async function AdminEvenementsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const isAdmin = (user?.app_metadata?.role || "").toUpperCase() === "ADMIN";

  const { events: baseEvents } = await getAdminEventsWithRealDates(supabase);

  let enrichedEvents = baseEvents;
  let registrationLoadWarning: string | null = null;

  if (isAdmin) {
    try {
      const adminSupabase = createAdminClient();
      const res = await attachAdminEventRegistrationData(adminSupabase, baseEvents);
      enrichedEvents = res.events;
      if (res.error) {
        registrationLoadWarning =
          "Impossible de charger complètement les paramètres d'inscription depuis Supabase.";
      }
    } catch (err) {
      console.warn(
        "[AdminEvenementsPage] Client service_role indisponible pour charger les paramètres d'inscription :",
        err
      );
      registrationLoadWarning =
        "Configuration serveur incomplète (SUPABASE_SERVICE_ROLE_KEY) : les paramètres d'inscription ne peuvent pas être chargés.";
    }
  }

  return (
    <AdminEvenementsView
      initialEvents={enrichedEvents}
      registrationLoadWarning={registrationLoadWarning}
    />
  );
}
