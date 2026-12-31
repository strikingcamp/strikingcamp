import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";
import { getDisciplineBySlug } from "@/data/disciplines";
import DisciplineDetailView from "@/components/sections/DisciplineDetailView";
import KickBoxingDetailView from "@/components/sections/KickBoxingDetailView";
import KidBoxingDetailView from "@/components/sections/KidBoxingDetailView";
import {
  extractKidBoxingDynamicSlots,
  fetchActiveScheduleTemplates,
  type DynamicKidBoxingSlot,
} from "@/lib/supabase/dynamic-schedule";

export const dynamic = "force-dynamic";

interface DisciplinePageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: DisciplinePageProps): Promise<Metadata> {
  const { slug } = await params;
  const discipline = getDisciplineBySlug(slug);

  if (!discipline) {
    return {
      title: "Discipline non trouvée | Striking Camp",
    };
  }

  const canonicalUrl = `https://www.strikingcamp.com/disciplines/${discipline.slug}`;

  return {
    title: discipline.metaTitle,
    description: discipline.metaDescription,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: `${discipline.metaTitle} | Striking Camp`,
      description: discipline.metaDescription,
      url: canonicalUrl,
      siteName: "Striking Camp",
      locale: "fr_FR",
      type: "website",
      images: [
        {
          url: `https://www.strikingcamp.com${discipline.image}`,
          width: 1200,
          height: 630,
          alt: discipline.alt,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${discipline.metaTitle} | Striking Camp`,
      description: discipline.metaDescription,
      images: [`https://www.strikingcamp.com${discipline.image}`],
    },
  };
}

export default async function DisciplinePage({ params }: DisciplinePageProps) {
  const { slug } = await params;

  if (slug === "striking") {
    permanentRedirect("/disciplines/kick-boxing");
  }

  const discipline = getDisciplineBySlug(slug);

  if (!discipline) {
    notFound();
  }

  // Schema.org Structured Data : Course & BreadcrumbList
  const courseJsonLd = {
    "@context": "https://schema.org",
    "@type": "Course",
    name: `${discipline.title} — Striking Camp Marseille`,
    description: discipline.metaDescription,
    provider: {
      "@type": "SportsActivityLocation",
      name: "Striking Camp",
      image: "https://www.strikingcamp.com/icon.png",
      address: {
        "@type": "PostalAddress",
        streetAddress: "268 avenue de la Capelette",
        addressLocality: "Marseille",
        postalCode: "13010",
        addressCountry: "FR",
      },
      telephone: "06.14.95.88.49",
      url: "https://www.strikingcamp.com",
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
        item: "https://www.strikingcamp.com",
      },
      {
        "@type": "ListItem",
        position: 2,
        name:
          discipline.kind === "private_prestation"
            ? "Coaching individuel"
            : discipline.kind === "specific_program"
            ? "Programmes"
            : "Disciplines",
        item:
          discipline.kind === "private_prestation"
            ? "https://www.strikingcamp.com/cours/coaching-prive"
            : discipline.kind === "specific_program"
            ? "https://www.strikingcamp.com/#programmes"
            : "https://www.strikingcamp.com/#disciplines",
      },
      {
        "@type": "ListItem",
        position: 3,
        name: discipline.title,
        item: `https://www.strikingcamp.com/disciplines/${discipline.slug}`,
      },
    ],
  };

  let kidBoxingDynamicSlots: DynamicKidBoxingSlot[] = [];
  let kidBoxingScheduleError = false;

  if (discipline.slug === "kid-boxing") {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey =
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (supabaseUrl && supabaseKey) {
      const supabase = createClient(supabaseUrl, supabaseKey);
      const templatesRes = await fetchActiveScheduleTemplates(supabase, {
        type: "small_group",
      });
      if (templatesRes.ok) {
        kidBoxingDynamicSlots = extractKidBoxingDynamicSlots(templatesRes.templates);
      } else {
        kidBoxingScheduleError = true;
      }
    } else {
      kidBoxingScheduleError = true;
    }
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(courseJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      {discipline.slug === "kick-boxing" ? (
        <KickBoxingDetailView discipline={discipline} />
      ) : discipline.slug === "kid-boxing" ? (
        <KidBoxingDetailView
          discipline={discipline}
          dynamicSlots={kidBoxingDynamicSlots}
          scheduleError={kidBoxingScheduleError}
        />
      ) : (
        <DisciplineDetailView discipline={discipline} />
      )}
    </>
  );
}
