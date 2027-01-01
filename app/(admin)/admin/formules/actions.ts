"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  updatePlanAdmin,
  togglePlanStatusAdmin,
  type UpdatePlanPayload,
} from "@/lib/supabase/admin";

export interface PlanActionResult {
  success: boolean;
  error?: string;
}

const PLAN_REVALIDATION_PATHS = [
  "/",
  "/tarifs",
  "/cours-decouverte",
  "/membre/adhesion",
  "/admin/formules",
  "/admin/abonnements",
  "/admin/defis",
] as const;

function revalidatePlanRoutes() {
  for (const path of PLAN_REVALIDATION_PATHS) {
    revalidatePath(path);
  }
  revalidatePath("/tarifs/[slug]", "page");
}

async function requireVerifiedAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      authorized: false as const,
      error: "Session invalide ou expirée. Veuillez vous reconnecter.",
    };
  }

  const role = String(user.app_metadata?.role || "").toUpperCase();
  if (role !== "ADMIN") {
    return {
      authorized: false as const,
      error: "Accès refusé : privilèges administrateur requis.",
    };
  }

  return { authorized: true as const, supabase, user };
}

/**
 * Server Action : Modifie une formule existante et revalide les pages dépendantes.
 */
export async function updatePlanServerAction(
  planId: string,
  payload: UpdatePlanPayload
): Promise<PlanActionResult> {
  try {
    if (!planId || typeof planId !== "string" || planId.trim() === "") {
      return { success: false, error: "Identifiant de la formule manquant." };
    }

    const auth = await requireVerifiedAdmin();
    if (!auth.authorized) {
      return { success: false, error: auth.error };
    }

    const res = await updatePlanAdmin(auth.supabase, planId, payload);

    if (res.success) {
      revalidatePlanRoutes();
      return { success: true };
    }

    return {
      success: false,
      error: res.error || "Erreur lors de la modification de la formule.",
    };
  } catch (err) {
    console.error("[updatePlanServerAction] Exception :", err);
    return {
      success: false,
      error: (err as Error).message || "Une erreur inattendue est survenue.",
    };
  }
}

/**
 * Server Action : Active ou désactive une formule et revalide les pages dépendantes.
 */
export async function togglePlanStatusServerAction(
  planId: string,
  isActive: boolean
): Promise<PlanActionResult> {
  try {
    if (!planId || typeof planId !== "string" || planId.trim() === "") {
      return { success: false, error: "Identifiant de la formule manquant." };
    }

    if (typeof isActive !== "boolean") {
      return { success: false, error: "Statut de la formule invalide." };
    }

    const auth = await requireVerifiedAdmin();
    if (!auth.authorized) {
      return { success: false, error: auth.error };
    }

    const res = await togglePlanStatusAdmin(auth.supabase, planId, isActive);

    if (res.success) {
      revalidatePlanRoutes();
      return { success: true };
    }

    return {
      success: false,
      error: res.error || "Erreur lors du changement de statut.",
    };
  } catch (err) {
    console.error("[togglePlanStatusServerAction] Exception :", err);
    return {
      success: false,
      error: (err as Error).message || "Une erreur inattendue est survenue.",
    };
  }
}
