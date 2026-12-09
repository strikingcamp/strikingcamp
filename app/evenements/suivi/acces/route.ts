import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { GUEST_EVENT_ACCESS_COOKIE } from "@/lib/supabase/event-registrations-public";

export const dynamic = "force-dynamic";

const GUEST_EVENT_ACCESS_COOKIE_PATH = "/evenements/suivi";

function clearGuestAccessCookie(res: NextResponse): void {
  res.cookies.set(GUEST_EVENT_ACCESS_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: GUEST_EVENT_ACCESS_COOKIE_PATH,
    maxAge: 0,
  });
}

/**
 * Échange sécurisé du lien invité reçu par e-mail (`/evenements/suivi/acces?token=...`) :
 * 1. Applique le rate limiting PostgreSQL (`check_event_api_rate_limit`).
 * 2. Valide le jeton côté serveur via `get_event_registration_access`.
 * 3. Dépose le jeton dans un cookie HttpOnly (Path=/evenements/suivi, SameSite=Lax, Max-Age=1800)
 *    puis redirige en 303 vers `/evenements/suivi` SANS le token dans l'URL.
 * Ainsi, aucun token brut n'est jamais exposé au JS client ni conservé dans l'historique URL.
 */
export async function GET(request: NextRequest) {
  const token = (request.nextUrl.searchParams.get("token") || "").trim();
  const redirectBase = new URL("/evenements/suivi", request.url);

  if (!token || token.length < 32 || token.length > 128) {
    redirectBase.searchParams.set("status", "invalid");
    const res = NextResponse.redirect(redirectBase, 303);
    clearGuestAccessCookie(res);
    return res;
  }

  try {
    const adminDb = createAdminClient();
    const forwarded = request.headers.get("x-forwarded-for") || "";
    const clientIp =
      forwarded.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
    const keyHash = crypto
      .createHash("sha256")
      .update(`guest_access_exchange:${clientIp}`)
      .digest("hex");

    const { data: rl } = await adminDb.rpc("check_event_api_rate_limit", {
      p_scope: "guest_access_lookup",
      p_key_hash: keyHash,
      p_max_attempts: 15,
      p_window_seconds: 600,
      p_block_seconds: 900,
    });

    if (rl && typeof rl === "object" && (rl as { allowed?: boolean }).allowed === false) {
      redirectBase.searchParams.set("status", "rate_limited");
      const res = NextResponse.redirect(redirectBase, 303);
      clearGuestAccessCookie(res);
      return res;
    }

    const { data, error } = await adminDb.rpc("get_event_registration_access", {
      p_raw_token: token,
    });

    const rpcRes = data as { success?: boolean; code?: string } | null;
    if (error || !rpcRes || !rpcRes.success) {
      const code = (rpcRes?.code || "invalid").toLowerCase();
      redirectBase.searchParams.set("status", code === "token_expired" ? "expired" : "invalid");
      const res = NextResponse.redirect(redirectBase, 303);
      clearGuestAccessCookie(res);
      return res;
    }

    const res = NextResponse.redirect(redirectBase, 303);
    res.cookies.set(GUEST_EVENT_ACCESS_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: GUEST_EVENT_ACCESS_COOKIE_PATH,
      maxAge: 60 * 30,
    });
    return res;
  } catch (err) {
    console.error("[GET /evenements/suivi/acces] Exception :", err);
    redirectBase.searchParams.set("status", "error");
    const res = NextResponse.redirect(redirectBase, 303);
    clearGuestAccessCookie(res);
    return res;
  }
}
