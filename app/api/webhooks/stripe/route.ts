import { NextRequest, NextResponse } from "next/server";
import type Stripe from "stripe";
import { getStripe, isStripeConfigured } from "@/lib/stripe";
import { handleKidBoxingStripeEvent } from "@/lib/kid-boxing/stripe";
import { KID_BOXING_STRIPE_ENABLED } from "@/lib/kid-boxing/types";

export async function POST(req: NextRequest) {
  const bodyText = await req.text();
  const signature = req.headers.get("stripe-signature");
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();

  // Fail-closed strict : jamais d'acceptation sans clé secrète + signature Stripe vérifiée
  if (!isStripeConfigured() || !webhookSecret) {
    console.error(
      "[Stripe Webhook] Configuration serveur incomplète (STRIPE_SECRET_KEY ou STRIPE_WEBHOOK_SECRET manquante)."
    );
    return NextResponse.json(
      { error: "Configuration webhook Stripe manquante côté serveur." },
      { status: 500 }
    );
  }

  if (!signature) {
    console.warn("[Stripe Webhook] Requête rejetée : en-tête stripe-signature absent.");
    return NextResponse.json(
      { error: "En-tête stripe-signature requis." },
      { status: 400 }
    );
  }

  let event: Stripe.Event;

  try {
    event = getStripe().webhooks.constructEvent(bodyText, signature, webhookSecret);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Signature invalide";
    console.error("[Stripe Webhook] Erreur vérification signature webhook :", message);
    return NextResponse.json(
      { error: `Erreur signature webhook : ${message}` },
      { status: 400 }
    );
  }

  // 1. Routage dédié au domaine KID BOXING (désactivé tant que KID_BOXING_STRIPE_ENABLED = false ;
  //    le code Stripe est conservé intact pour réactivation ultérieure)
  if (KID_BOXING_STRIPE_ENABLED) {
    try {
      const kbResult = await handleKidBoxingStripeEvent(event);
      if (kbResult.handled) {
        return NextResponse.json({
          received: true,
          domain: "kid_boxing",
          duplicate: Boolean(kbResult.duplicate),
          detail: kbResult.detail,
        });
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Erreur traitement webhook Kid Boxing";
      console.error("[Stripe Webhook] Erreur traitement Kid Boxing :", message);
      return NextResponse.json(
        { error: "Erreur interne lors du traitement du paiement." },
        { status: 500 }
      );
    }
  }

  // 2. Parcours historiques hors Kid Boxing : attribution automatique conservée désactivée
  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;

    console.log(
      `[Stripe Webhook] Événement checkout.session.completed reçu pour la session ${session?.id}. L'attribution automatique des packs adultes reste désactivée (validation administrative obligatoire).`
    );
    return NextResponse.json({
      received: true,
      message:
        "Direct credit allocation via Stripe webhook is disabled. Administrative approval required.",
    });
  }

  return NextResponse.json({ received: true });
}
