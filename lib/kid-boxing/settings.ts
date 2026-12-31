import { createAdminClient } from "@/lib/supabase/server";
import type { KidBoxingAgeSettings } from "./types";

export const DEFAULT_KID_BOXING_AGE_SETTINGS: Readonly<
  Pick<KidBoxingAgeSettings, "minChildAge" | "maxChildAge" | "ageRestrictionEnabled">
> = {
  minChildAge: 5,
  maxChildAge: 13,
  ageRestrictionEnabled: true,
};

/**
 * Sanitise et valide les paramètres d'âge Kid Boxing.
 * Retourne systématiquement les valeurs par défaut (5–13 ans, contrôle activé)
 * si les valeurs sont absentes, nulles, hors limites (1..17) ou incohérentes (min > max).
 */
export function sanitizeKidBoxingAgeSettings(raw: {
  min_child_age?: unknown;
  max_child_age?: unknown;
  age_restriction_enabled?: unknown;
  minChildAge?: unknown;
  maxChildAge?: unknown;
  ageRestrictionEnabled?: unknown;
  updated_at?: unknown;
  updated_by?: unknown;
} | null | undefined): KidBoxingAgeSettings {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_KID_BOXING_AGE_SETTINGS, updatedAt: null, updatedBy: null, source: "fallback" };
  }

  const minCandidate = raw.min_child_age ?? raw.minChildAge;
  const maxCandidate = raw.max_child_age ?? raw.maxChildAge;
  const enabledCandidate = raw.age_restriction_enabled ?? raw.ageRestrictionEnabled;

  const min = typeof minCandidate === "number" ? Math.trunc(minCandidate) : Number.NaN;
  const max = typeof maxCandidate === "number" ? Math.trunc(maxCandidate) : Number.NaN;
  const enabled = typeof enabledCandidate === "boolean" ? enabledCandidate : null;

  if (
    !Number.isInteger(min) ||
    !Number.isInteger(max) ||
    enabled === null ||
    min < 1 ||
    min > 17 ||
    max < 1 ||
    max > 17 ||
    min > max
  ) {
    return { ...DEFAULT_KID_BOXING_AGE_SETTINGS, updatedAt: null, updatedBy: null, source: "fallback" };
  }

  return {
    minChildAge: min,
    maxChildAge: max,
    ageRestrictionEnabled: enabled,
    updatedAt: typeof raw.updated_at === "string" ? raw.updated_at : null,
    updatedBy: typeof raw.updated_by === "string" ? raw.updated_by : null,
    source: "database",
  };
}

/**
 * Lit les paramètres d'âge KID BOXING côté serveur (via service_role uniquement).
 * Ne jamais faire confiance à des bornes envoyées par le navigateur.
 * Retourne un fallback sûr (5–13 ans, activé) si la table `kid_boxing_settings`
 * n'est pas encore créée ou si la ligne est absente/incohérente.
 */
export async function getKidBoxingAgeSettingsServer(): Promise<KidBoxingAgeSettings> {
  try {
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("kid_boxing_settings")
      .select("min_child_age, max_child_age, age_restriction_enabled, updated_at, updated_by")
      .eq("id", 1)
      .maybeSingle();

    if (error || !data) {
      return {
        ...DEFAULT_KID_BOXING_AGE_SETTINGS,
        updatedAt: null,
        updatedBy: null,
        source: "fallback",
      };
    }

    return sanitizeKidBoxingAgeSettings(data);
  } catch (err) {
    console.warn("[KidBoxingSettings] Fallback par défaut utilisé :", err);
    return {
      ...DEFAULT_KID_BOXING_AGE_SETTINGS,
      updatedAt: null,
      updatedBy: null,
      source: "fallback",
    };
  }
}
