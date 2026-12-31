import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { isStripeConfigured } from "@/lib/stripe";
import {
  getClientIpHash,
  verifyKidBoxingRegistrationAccess,
} from "@/lib/kid-boxing/auth";
import { createKidBoxingCheckoutSession } from "@/lib/kid-boxing/stripe";
import { isValidUuid } from "@/lib/kid-boxing/validation";
import {
  KID_BOXING_STRIPE_ENABLED,
  type KidBoxingInstallmentRow,
  type KidBoxingRegistrationRow,
} from "@/lib/kid-boxing/types";

export async function POST(req: NextRequest) {
  try {
    // Paiement en ligne Stripe temporairement désactivé pour KID BOXING
    // (code Stripe conservé dans lib/kid-boxing/stripe.ts pour réactivation ultérieure).
    if (!KID_BOXING_STRIPE_ENABLED) {
      return NextResponse.json(
        {
          code: "KID_BOXING_STRIPE_DISABLED",
          error:
            "Le paiement en ligne Stripe est désactivé pour KID BOXING. Les dossiers sont validés par l'administration et réglés auprès du club (espèces, virement ou chèque).",
        },
        { status: 403 }
      );
    }

    const body = (await req.json().catch(() => null)) as { registrationId?: string } | null;
    const registrationId = String(body?.registrationId || "").trim();

    if (!isValidUuid(registrationId)) {
      return NextResponse.json(
        { error: "Identifiant de dossier invalide." },
        { status: 400 }
      );
    }

    // 1. Autorisation stricte (cookie HttpOnly du dossier ou ADMIN)
    const auth = await verifyKidBoxingRegistrationAccess(registrationId);
    if (!auth.authorized) {
      return NextResponse.json(
        { error: "Accès non autorisé pour initier le paiement de ce dossier." },
        { status: 403 }
      );
    }

    // 2. Fail-closed strict : jamais de paiement simulé si Stripe n'est pas configuré
    if (!isStripeConfigured()) {
      return NextResponse.json(
        {
          code: "STRIPE_NOT_CONFIGURED",
          error:
            "Le paiement en ligne Stripe n'est pas encore activé sur cet environnement. Votre dossier est bien enregistré en attente de paiement.",
        },
        { status: 503 }
      );
    }

    const supabaseAdmin = createAdminClient();

    // 3. Rate limiting checkout (clé isolée par scope)
    try {
      const ipHash = await getClientIpHash("kid_boxing_checkout");
      const { data: rl } = await supabaseAdmin.rpc("check_event_api_rate_limit", {
        p_scope: "kid_boxing_checkout",
        p_key_hash: ipHash,
        p_max_attempts: 15,
        p_window_seconds: 600,
        p_block_seconds: 900,
      });
      if (rl && typeof rl === "object" && (rl as { allowed?: boolean }).allowed === false) {
        return NextResponse.json(
          { error: "Trop de tentatives de paiement. Merci de patienter quelques minutes." },
          { status: 429 }
        );
      }
    } catch {
      // Non bloquant
    }

    // 4. Charger le dossier et son échéance #1 depuis PostgreSQL (source unique des montants)
    const [{ data: reg, error: regErr }, { data: inst1, error: instErr }] = await Promise.all([
      supabaseAdmin
        .from("kid_boxing_registrations")
        .select("*")
        .eq("id", registrationId)
        .maybeSingle(),
      supabaseAdmin
        .from("kid_boxing_installments")
        .select("*")
        .eq("registration_id", registrationId)
        .eq("installment_number", 1)
        .maybeSingle(),
    ]);

    if (regErr || !reg) {
      return NextResponse.json({ error: "Dossier Kid Boxing introuvable." }, { status: 404 });
    }

    const registration = reg as KidBoxingRegistrationRow;
    if (registration.registration_status === "cancelled") {
      return NextResponse.json(
        { error: "Ce dossier a été annulé et ne peut plus être réglé." },
        { status: 409 }
      );
    }

    if (instErr || !inst1) {
      return NextResponse.json(
        { error: "Échéancier introuvable pour ce dossier." },
        { status: 404 }
      );
    }

    const installment1 = inst1 as KidBoxingInstallmentRow;
    if (installment1.status === "paid") {
      return NextResponse.json(
        { error: "La première échéance de ce dossier est déjà réglée.", code: "ALREADY_PAID" },
        { status: 409 }
      );
    }

    const origin = req.nextUrl.origin;
    const checkout = await createKidBoxingCheckoutSession({
      registration,
      installment1,
      baseUrl: process.env.NEXT_PUBLIC_SITE_URL?.trim() || origin,
    });

    return NextResponse.json({
      success: true,
      sessionId: checkout.sessionId,
      url: checkout.url,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Erreur création session Stripe.";
    console.error("[KidBoxingCheckout] Exception :", message);
    return NextResponse.json(
      { error: "Impossible d'initialiser la page de paiement Stripe. Merci de réessayer." },
      { status: 500 }
    );
  }
}
