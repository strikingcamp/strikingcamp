import type { Metadata } from "next";
import PricingSection from "@/components/sections/PricingSection";
import { fetchPublicCatalogServer } from "@/lib/supabase/public-plans";

export const metadata: Metadata = {
  title: "Tarifs et Formules de Boxe à Marseille (13010)",
  description:
    "Découvrez les tarifs et formules d'abonnement au Striking Camp Marseille (13010) : Cours Adultes (Sans engagement, Essentiel avec 1 discipline au choix dont Lady Striking, All Access), Kid Boxing et Cours Individuels.",
  alternates: {
    canonical: "https://www.strikingcamp.com/tarifs",
  },
  openGraph: {
    title: "Tarifs et Formules de Boxe à Marseille (13010) | Striking Camp",
    description:
      "Découvrez les tarifs et formules d'abonnement au Striking Camp Marseille (13010) : Cours Adultes (Sans engagement, Essentiel avec Lady Striking au choix, All Access), Kid Boxing et Cours Individuels.",
    url: "https://www.strikingcamp.com/tarifs",
    siteName: "Striking Camp",
    locale: "fr_FR",
    type: "website",
    images: [
      {
        url: "https://www.strikingcamp.com/sacSalle.jpg",
        width: 1200,
        height: 630,
        alt: "Tarifs et Formules Striking Camp Marseille 13010",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Tarifs et Formules de Boxe à Marseille (13010) | Striking Camp",
    description:
      "Découvrez les tarifs et formules d'abonnement au Striking Camp Marseille (13010) : Cours Adultes, Kid Boxing et Cours Individuels.",
    images: ["https://www.strikingcamp.com/sacSalle.jpg"],
  },
};

export const dynamic = "force-dynamic";

export default async function TarifsPage() {
  const { plans, isSmallGroupActive, isPrivateActive } =
    await fetchPublicCatalogServer();

  return (
    <div className="pt-20 bg-transparent min-h-screen">
      <PricingSection
        isSmallGroupActive={isSmallGroupActive}
        isPrivateActive={isPrivateActive}
        initialPlans={plans}
      />
    </div>
  );
}
