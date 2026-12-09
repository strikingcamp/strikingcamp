import type { Metadata } from "next";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/server";
import {
  GUEST_EVENT_ACCESS_COOKIE,
  type GuestRegistrationAccessData,
} from "@/lib/supabase/event-registrations-public";
import GuestEventRegistrationView from "@/components/events/GuestEventRegistrationView";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Suivi de dossier événement | Striking Camp Marseille",
  description: "Consultation sécurisée de votre dossier d'inscription à un événement Striking Camp.",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function EvenementsSuiviPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const params = await searchParams;
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(GUEST_EVENT_ACCESS_COOKIE)?.value?.trim() || null;

  let accessData: GuestRegistrationAccessData | null = null;
  let statusHint: string | null = params?.status || null;

  if (rawToken) {
    try {
      const adminDb = createAdminClient();
      const { data, error } = await adminDb.rpc("get_event_registration_access", {
        p_raw_token: rawToken,
      });

      const rpcRes = data as {
        success?: boolean;
        code?: string;
        data?: GuestRegistrationAccessData;
      } | null;

      if (!error && rpcRes?.success && rpcRes.data) {
        accessData = rpcRes.data;
        statusHint = null;
      } else {
        statusHint =
          rpcRes?.code === "TOKEN_EXPIRED" ? "expired" : "invalid";
      }
    } catch (err) {
      console.error("[EvenementsSuiviPage] Erreur lecture dossier invité :", err);
      statusHint = "error";
    }
  }

  return (
    <div className="pt-28 pb-20 min-h-screen bg-transparent">
      <GuestEventRegistrationView accessData={accessData} statusHint={statusHint} />
    </div>
  );
}
