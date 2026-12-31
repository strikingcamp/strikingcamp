import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import PlanDetailView from "@/components/sections/PlanDetailView";
import { fetchPublicCatalogServer } from "@/lib/supabase/public-plans";
import {
  findPublicPlanBySlug,
  getOtherCatalogPlans,
  getPlanDisplayDescription,
  getPlanSlug,
  isPublicCreditPack,
  mergePackWithPublicPlan,
} from "@/lib/plans-public";
import { getPlanEditorialContent } from "@/data/plan-details";

export const dynamic = "force-dynamic";

interface TarifDetailPageProps {
  params: Promise<{ slug: string }>;
}

const SITE_URL = "https://www.strikingcamp.com";

export async function generateMetadata({
  params,
}: TarifDetailPageProps): Promise<Metadata> {
  const { slug } = await params;

  if (slug.trim().toLowerCase() === "kid-boxing") {
    return {
      title: "Kid Boxing — Parent & Kid Boxing | Striking Camp Marseille",
      alternates: { canonical: `${SITE_URL}/kid-boxing` },
    };
  }

  const { plans, isSmallGroupActive, isPrivateActive } =
    await fetchPublicCatalogServer();
  const plan = findPublicPlanBySlug(slug, plans);

  if (
    !plan ||
    (plan.type === "private" && !isPrivateActive) ||
    (plan.type === "small_group" && !isSmallGroupActive)
  ) {
    return {
      title: "Formule introuvable | Striking Camp Marseille",
      robots: { index: false, follow: false },
    };
  }

  const canonicalSlug = getPlanSlug(plan);
  const canonicalUrl = `${SITE_URL}/tarifs/${canonicalSlug}`;
  const description = `${getPlanDisplayDescription(
    plan
  )} Entraînement au Striking Camp Marseille (13010), 268 avenue de la Capelette.`;

  return {
    title: `${plan.name} — Formule & Tarif à Marseille (13010)`,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: `${plan.name} | Striking Camp Marseille (13010)`,
      description,
      url: canonicalUrl,
      siteName: "Striking Camp",
      locale: "fr_FR",
      type: "website",
      images: [
        {
          url: `${SITE_URL}/sacSalle.jpg`,
          width: 1200,
          height: 630,
          alt: `${plan.name} — Striking Camp Marseille 13010`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${plan.name} | Striking Camp Marseille`,
      description,
      images: [`${SITE_URL}/sacSalle.jpg`],
    },
  };
}

export default async function TarifDetailPage({
  params,
}: TarifDetailPageProps) {
  const { slug } = await params;

  // Kid Boxing dispose de son parcours familial dédié sur /kid-boxing
  if (slug.trim().toLowerCase() === "kid-boxing") {
    redirect("/kid-boxing");
  }

  const { plans, isSmallGroupActive, isPrivateActive } =
    await fetchPublicCatalogServer();
  const plan = findPublicPlanBySlug(slug, plans);

  if (
    !plan ||
    (plan.type === "private" && !isPrivateActive) ||
    (plan.type === "small_group" && !isSmallGroupActive)
  ) {
    notFound();
  }

  const canonicalSlug = getPlanSlug(plan);
  const editorial = getPlanEditorialContent(plan);
  const otherPlans = getOtherCatalogPlans(plan, plans).filter((other) => {
    if (other.type === "private" && !isPrivateActive) return false;
    if (other.type === "small_group" && !isSmallGroupActive) return false;
    return true;
  });

  const codeLower = (plan.code || "").toLowerCase();
  const resolvedPack =
    isPublicCreditPack(plan) &&
    (codeLower === "decouverte_1" ||
      codeLower === "decouverte_3" ||
      codeLower === "pack_10_small_group")
      ? mergePackWithPublicPlan(
          codeLower as "decouverte_1" | "decouverte_3" | "pack_10_small_group",
          plans
        )
      : null;

  const offerJsonLd = {
    "@context": "https://schema.org",
    "@type": "Offer",
    name: `${plan.name} — Striking Camp Marseille`,
    description: getPlanDisplayDescription(plan),
    price: (plan.price_cents / 100).toFixed(2),
    priceCurrency: "EUR",
    availability: "https://schema.org/InStock",
    url: `${SITE_URL}/tarifs/${canonicalSlug}`,
    offeredBy: {
      "@type": "SportsActivityLocation",
      name: "Striking Camp",
      telephone: "+33614958849",
      url: SITE_URL,
      address: {
        "@type": "PostalAddress",
        streetAddress: "268 avenue de la Capelette",
        addressLocality: "Marseille",
        postalCode: "13010",
        addressCountry: "FR",
      },
    },
  };

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Accueil",
        item: SITE_URL,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Tarifs",
        item: `${SITE_URL}/tarifs`,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: plan.name,
        item: `${SITE_URL}/tarifs/${canonicalSlug}`,
      },
    ],
  };

  const faqJsonLd =
    editorial.faq.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: editorial.faq.map((item) => ({
            "@type": "Question",
            name: item.question,
            acceptedAnswer: {
              "@type": "Answer",
              text: item.answer,
            },
          })),
        }
      : null;

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(offerJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      {faqJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
        />
      )}
      <PlanDetailView
        plan={plan}
        resolvedPack={resolvedPack}
        editorial={editorial}
        otherPlans={otherPlans}
      />
    </>
  );
}
