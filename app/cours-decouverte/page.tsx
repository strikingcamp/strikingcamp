import type { Metadata } from "next";
import DiscoveryPageView from "@/components/sections/DiscoveryPageView";
import { fetchPublicCatalogServer } from "@/lib/supabase/public-plans";
import { classifyPublicPlans } from "@/lib/plans-public";

export const metadata: Metadata = {
  title: "Cours Découverte — Boxe & Sports de Combat à Marseille (13010)",
  description:
    "Commencez par une offre découverte au Striking Camp Marseille (13010). Testez le club en groupe réduit, sans engagement, et trouvez la discipline qui vous correspond.",
  alternates: {
    canonical: "https://www.strikingcamp.com/cours-decouverte",
  },
  openGraph: {
    title: "Cours Découverte de Boxe à Marseille (13010) | Striking Camp",
    description:
      "Découvrez l'univers Striking Camp, entraînez-vous en groupe réduit et trouvez la discipline qui vous correspond avec nos offres découverte sans engagement.",
    url: "https://www.strikingcamp.com/cours-decouverte",
    siteName: "Striking Camp",
    locale: "fr_FR",
    type: "website",
    images: [
      {
        url: "https://www.strikingcamp.com/sacSalle.jpg",
        width: 1200,
        height: 630,
        alt: "Cours Découverte Striking Camp Marseille 13010",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Cours Découverte de Boxe à Marseille (13010) | Striking Camp",
    description:
      "Offres découverte en groupe réduit au Striking Camp Marseille (13010) : testez le club sans engagement.",
    images: ["https://www.strikingcamp.com/sacSalle.jpg"],
  },
};

export const dynamic = "force-dynamic";

export default async function CoursDecouvertePage() {
  const { plans, isSmallGroupActive } = await fetchPublicCatalogServer();
  const catalog = classifyPublicPlans(plans);

  const dynamicOffers = [
    ...catalog.discoveryPacks.map((pack) => ({
      "@type": "Offer",
      name: pack.name,
      price: (pack.priceCents / 100).toFixed(2),
      priceCurrency: "EUR",
      description: pack.description,
      url: "https://www.strikingcamp.com/cours-decouverte#offres",
    })),
    ...(catalog.monthlyDiscoveryPlan
      ? [
          {
            "@type": "Offer",
            name: catalog.monthlyDiscoveryPlan.name,
            price: (catalog.monthlyDiscoveryPlan.price_cents / 100).toFixed(2),
            priceCurrency: "EUR",
            description:
              catalog.monthlyDiscoveryPlan.description ||
              "Accès illimité aux cours adultes pendant 30 jours, sans engagement",
            url: "https://www.strikingcamp.com/tarifs#cours-adultes",
          },
        ]
      : []),
  ];

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SportsActivityLocation",
    name: "Striking Camp - Cours Découverte",
    description:
      "Séances découverte de boxe anglaise, kickboxing et boxe thaï en groupe réduit à Marseille 13010.",
    url: "https://www.strikingcamp.com/cours-decouverte",
    telephone: "06 14 95 88 49",
    address: {
      "@type": "PostalAddress",
      streetAddress: "268 avenue de la Capelette",
      addressLocality: "Marseille",
      postalCode: "13010",
      addressCountry: "FR",
    },
    geo: {
      "@type": "GeoCoordinates",
      latitude: 43.2798,
      longitude: 5.4011,
    },
    ...(dynamicOffers.length > 0 ? { offers: dynamicOffers } : {}),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <div className="pt-20 bg-transparent min-h-screen">
        <DiscoveryPageView
          isSmallGroupActive={isSmallGroupActive}
          initialPlans={plans}
        />
      </div>
    </>
  );
}
