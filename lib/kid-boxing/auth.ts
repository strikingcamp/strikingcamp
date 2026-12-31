import crypto from "crypto";
import { cookies, headers } from "next/headers";
import { createAdminClient, createClient } from "@/lib/supabase/server";

export const KID_BOXING_ACCESS_COOKIE = "sc_kb_access" as const;

export function hashKidBoxingToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function generateKidBoxingAccessToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString("hex");
  return { rawToken, tokenHash: hashKidBoxingToken(rawToken) };
}

export async function setKidBoxingAccessCookie(rawToken: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(KID_BOXING_ACCESS_COOKIE, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 4, // 4 heures pour consulter le récapitulatif du dossier
  });
}

export async function getKidBoxingAccessCookie(): Promise<string | null> {
  const cookieStore = await cookies();
  const value = cookieStore.get(KID_BOXING_ACCESS_COOKIE)?.value?.trim();
  return value && value.length >= 32 ? value : null;
}

export async function getClientIpHash(scope: string = "kb"): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = h.get("x-real-ip")?.trim();
  const ip = forwarded || realIp || "unknown";
  return crypto.createHash("sha256").update(`${scope}:${ip}`).digest("hex");
}

/**
 * Vérifie que la requête provient soit du responsable légal détenteur du cookie
 * HttpOnly correspondant à ce dossier, soit d'un administrateur vérifié.
 */
export async function verifyKidBoxingRegistrationAccess(registrationId: string): Promise<{
  authorized: boolean;
  actorType: "guardian" | "admin" | null;
  actorUserId: string | null;
}> {
  const supabaseAdmin = createAdminClient();

  // 1. Vérification du cookie HttpOnly émis à la création du dossier
  const rawCookie = await getKidBoxingAccessCookie();
  if (rawCookie) {
    const cookieHash = hashKidBoxingToken(rawCookie);
    const { data: reg } = await supabaseAdmin
      .from("kid_boxing_registrations")
      .select("id, access_token_hash, access_token_expires_at")
      .eq("id", registrationId)
      .maybeSingle();

    if (reg?.access_token_hash && typeof reg.access_token_hash === "string") {
      const expiresAt = reg.access_token_expires_at
        ? Date.parse(reg.access_token_expires_at as string)
        : 0;
      if (!expiresAt || expiresAt > Date.now()) {
        const a = Buffer.from(cookieHash, "utf8");
        const b = Buffer.from(reg.access_token_hash, "utf8");
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
          return { authorized: true, actorType: "guardian", actorUserId: null };
        }
      }
    }
  }

  // 2. Sinon, vérification administrateur côté serveur
  try {
    const sessionClient = await createClient();
    const {
      data: { user },
    } = await sessionClient.auth.getUser();
    if (user && (user.app_metadata?.role || "").toUpperCase() === "ADMIN") {
      return { authorized: true, actorType: "admin", actorUserId: user.id };
    }
  } catch {
    // Non connecté
  }

  return { authorized: false, actorType: null, actorUserId: null };
}
