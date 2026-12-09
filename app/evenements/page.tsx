import type { Metadata } from "next";
import EventsSection from "@/components/sections/EventsSection";
import { getPublicEvents } from "@/lib/supabase/events";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import {
  fetchPublicEventsAvailability,
  type PublicEventMemberPrefill,
} from "@/lib/supabase/event-registrations-public";

// Rendu dynamique pour disposer des disponibilités temps réel (`get_public_events_availability`)
// et détecter la session membre éventuelle (pré-remplissage sans exposition de données privées)
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Événements, Stages & Masterclasses de Boxe à Marseille (13010)",
  description:
    "Participez aux stages intensifs, masterclasses et camps d'entraînement de Boxe Anglaise, Kick Boxing et Muay Thaï au Striking Camp Marseille (13010).",
  alternates: {
    canonical: "https://www.strikingcamp.com/evenements",
  },
  openGraph: {
    title: "Événements & Stages de Boxe à Marseille (13010) | Striking Camp",
    description:
      "Participez aux stages intensifs, masterclasses et camps d'entraînement au Striking Camp Marseille (13010).",
    url: "https://www.strikingcamp.com/evenements",
    siteName: "Striking Camp",
    locale: "fr_FR",
    type: "website",
    images: [
      {
        url: "https://www.strikingcamp.com/sacSalle.jpg",
        width: 1200,
        height: 630,
        alt: "Événements et Stages Striking Camp Marseille 13010",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Événements & Stages de Boxe à Marseille (13010) | Striking Camp",
    description:
      "Participez aux stages intensifs et camps d'entraînement au Striking Camp Marseille.",
    images: ["https://www.strikingcamp.com/sacSalle.jpg"],
  },
};

export default async function EvenementsPage() {
  const supabase = await createClient();
  const [events, userRes] = await Promise.all([
    getPublicEvents(supabase),
    supabase.auth.getUser(),
  ]);

  let adminDb = null;
  try {
    adminDb = createAdminClient();
  } catch {
    adminDb = null;
  }

  const availabilityByEventId = await fetchPublicEventsAvailability(
    supabase,
    events.map((e) => e.id),
    adminDb
  );

  const user = userRes.data?.user ?? null;
  let memberPrefill: PublicEventMemberPrefill = {
    isAuthenticated: false,
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
  };

  if (user) {
    const meta = user.user_metadata || {};
    let firstName = String(meta.first_name || "").trim();
    let lastName = String(meta.last_name || "").trim();
    let phone = String(meta.phone || "").trim();

    const { data: profile } = await supabase
      .from("profiles")
      .select("first_name, last_name, phone")
      .eq("id", user.id)
      .maybeSingle();

    if (profile) {
      const p = profile as {
        first_name?: string | null;
        last_name?: string | null;
        phone?: string | null;
      };
      if (p.first_name) firstName = p.first_name.trim();
      if (p.last_name) lastName = p.last_name.trim();
      if (p.phone) phone = p.phone.trim();
    }

    memberPrefill = {
      isAuthenticated: true,
      userId: user.id,
      firstName,
      lastName,
      email: (user.email || "").trim(),
      phone,
    };
  }

  return (
    <div className="pt-24 pb-16 bg-transparent min-h-screen">
      <EventsSection
        initialEvents={events}
        initialAvailability={availabilityByEventId}
        memberPrefill={memberPrefill}
      />
    </div>
  );
}
