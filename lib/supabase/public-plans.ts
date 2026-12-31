import { createClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/server";
import {
  normalizePublicPlanRow,
  sortPublicPlans,
  type PublicPlan,
} from "@/lib/plans-public";

export interface PublicCatalogServerData {
  plans: PublicPlan[];
  isSmallGroupActive: boolean;
  isPrivateActive: boolean;
}

const PUBLIC_PLANS_SELECT =
  "id, name, code, type, tier, commitment, price_cents, private_sessions_per_period, allows_private, allows_small_group, allows_collective, is_active, is_digital_plan, display_order, description, features, badge_text";

/**
 * Charge le catalogue des formules actives (`public.plans`) et l'état des services côté serveur.
 * Utilise `createAdminClient()` côté serveur (la table `public.plans` n'étant pas ouverte au rôle `anon`),
 * sans jamais exposer aucune clé au navigateur.
 */
export async function fetchPublicCatalogServer(): Promise<PublicCatalogServerData> {
  let isSmallGroupActive = true;
  let isPrivateActive = true;
  let plans: PublicPlan[] = [];

  try {
    const supabase = process.env.SUPABASE_SERVICE_ROLE_KEY
      ? createAdminClient()
      : createClient(
          process.env.NEXT_PUBLIC_SUPABASE_URL!,
          process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
        );

    const [settingsRes, plansRes] = await Promise.all([
      supabase.from("service_settings").select("service_key, is_active"),
      supabase
        .from("plans")
        .select(PUBLIC_PLANS_SELECT)
        .eq("is_active", true)
        .order("display_order", { ascending: true })
        .order("name", { ascending: true }),
    ]);

    if (settingsRes.data && settingsRes.data.length > 0) {
      for (const s of settingsRes.data) {
        if (s.service_key === "small_group") isSmallGroupActive = Boolean(s.is_active);
        if (s.service_key === "private") isPrivateActive = Boolean(s.is_active);
      }
    }

    if (plansRes.error) {
      console.warn("[fetchPublicCatalogServer] Erreur lecture public.plans :", plansRes.error.message);
    } else if (plansRes.data && plansRes.data.length > 0) {
      plans = sortPublicPlans(
        plansRes.data.map((row) => normalizePublicPlanRow(row as Record<string, unknown>))
      );
    }
  } catch (err) {
    console.warn("[fetchPublicCatalogServer] Exception récupération Supabase :", err);
  }

  return {
    plans,
    isSmallGroupActive,
    isPrivateActive,
  };
}
