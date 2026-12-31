import { MetadataRoute } from "next";
import { getAllDisciplineSlugs } from "@/data/disciplines";
import { getAllFormatSlugs } from "@/data/formats";
import { fetchPublicCatalogServer } from "@/lib/supabase/public-plans";
import { getActiveCatalogPlanSlugs } from "@/lib/plans-public";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = "https://www.strikingcamp.com";
  const slugs = getAllDisciplineSlugs();
  const formatSlugs = getAllFormatSlugs();

  let planSlugs: string[] = [];
  try {
    const { plans, isSmallGroupActive, isPrivateActive } =
      await fetchPublicCatalogServer();
    const visiblePlans = plans.filter((p) => {
      if (p.type === "private" && !isPrivateActive) return false;
      if (p.type === "small_group" && !isSmallGroupActive) return false;
      return true;
    });
    planSlugs = getActiveCatalogPlanSlugs(visiblePlans);
  } catch {
    planSlugs = [];
  }

  const disciplineEntries: MetadataRoute.Sitemap = slugs.map((slug) => ({
    url: `${baseUrl}/disciplines/${slug}`,
    lastModified: new Date(),
    changeFrequency: "weekly",
    priority: 0.9,
  }));

  const formatEntries: MetadataRoute.Sitemap = formatSlugs.map((slug) => ({
    url: `${baseUrl}/cours/${slug}`,
    lastModified: new Date(),
    changeFrequency: "weekly",
    priority: 0.9,
  }));

  const planEntries: MetadataRoute.Sitemap = planSlugs.map((slug) => ({
    url: `${baseUrl}/tarifs/${slug}`,
    lastModified: new Date(),
    changeFrequency: "weekly",
    priority: 0.85,
  }));

  const staticEntries: MetadataRoute.Sitemap = [
    {
      url: baseUrl,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${baseUrl}/club`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/kid-boxing`,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/evenements`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${baseUrl}/planning`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${baseUrl}/tarifs`,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/cours-decouverte`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/faq`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${baseUrl}/contact`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${baseUrl}/mentions-legales`,
      lastModified: new Date(),
      changeFrequency: "yearly",
      priority: 0.1,
    },
    {
      url: `${baseUrl}/confidentialite`,
      lastModified: new Date(),
      changeFrequency: "yearly",
      priority: 0.1,
    },
    {
      url: `${baseUrl}/cookies`,
      lastModified: new Date(),
      changeFrequency: "yearly",
      priority: 0.1,
    },
  ];

  return [...staticEntries, ...disciplineEntries, ...formatEntries, ...planEntries];
}
