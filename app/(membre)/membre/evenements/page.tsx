import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import {
  mapPublicEventRpcError,
  type MemberEventRegistrationItem,
} from "@/lib/supabase/event-registrations-public";
import MemberEventsView from "@/components/membre/MemberEventsView";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Mes Événements — Espace Membre | Striking Camp",
  robots: { index: false, follow: false },
};

export default async function MembreEvenementsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/connexion?next=/membre/evenements");
  }

  let initialRegistrations: MemberEventRegistrationItem[] = [];
  let initialError: string | null = null;

  try {
    const adminDb = createAdminClient();
    const { data, error } = await adminDb.rpc("get_my_event_registrations", {
      p_user_id: user.id,
    });

    if (error) {
      initialError = mapPublicEventRpcError(error.code, error.message);
    } else {
      const rpcRes = data as {
        success?: boolean;
        code?: string;
        message?: string;
        data?: { registrations?: MemberEventRegistrationItem[] };
      } | null;

      if (!rpcRes || !rpcRes.success) {
        initialError = mapPublicEventRpcError(rpcRes?.code, rpcRes?.message);
      } else {
        initialRegistrations = Array.isArray(rpcRes.data?.registrations)
          ? rpcRes.data.registrations
          : [];
      }
    }
  } catch (err) {
    console.error("[MembreEvenementsPage] Erreur chargement inscriptions :", err);
    initialError = "Impossible de charger vos inscriptions aux événements pour le moment.";
  }

  const meta = user.user_metadata || {};
  const memberDisplayName =
    `${String(meta.first_name || "").trim()} ${String(meta.last_name || "").trim()}`.trim() ||
    undefined;

  return (
    <MemberEventsView
      initialRegistrations={initialRegistrations}
      initialError={initialError}
      memberDisplayName={memberDisplayName}
    />
  );
}
