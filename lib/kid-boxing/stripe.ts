import type Stripe from "stripe";
import { getStripe, isStripeConfigured } from "@/lib/stripe";
import { createAdminClient } from "@/lib/supabase/server";
import {
  sendKidBoxingPaymentConfirmedEmail,
  sendKidBoxingPaymentFailedEmail,
} from "./email";
import { getLegacyKidBoxingSlot, KID_BOXING_FORMULAS } from "./pricing";
import {
  KID_BOXING_SEASON,
  type KidBoxingInstallmentRow,
  type KidBoxingRegistrationRow,
} from "./types";

const KID_BOXING_DOMAIN = "kid_boxing" as const;

function getSafeSiteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (raw && /^https?:\/\//i.test(raw)) {
    return raw.replace(/\/+$/, "");
  }
  return "http://localhost:3000";
}

function getDueDateUnixTimestamp(dueDateIso: string): number {
  const parsed = Date.parse(`${dueDateIso}T09:00:00Z`);
  const minFuture = Math.floor(Date.now() / 1000) + 120;
  if (!Number.isFinite(parsed)) {
    return Math.floor(Date.now() / 1000) + 30 * 86400;
  }
  const ts = Math.floor(parsed / 1000);
  return ts > minFuture ? ts : minFuture;
}

/**
 * Crée une session Stripe Checkout réelle pour l'échéance #1 (ou paiement 1x intégral).
 * - Si paiement en 2x ou 3x : enregistre la carte off_session afin de créer l'échéancier Stripe
 *   uniquement après confirmation webhook de l'échéance #1.
 * - Ne marque JAMAIS le dossier comme payé.
 */
export async function createKidBoxingCheckoutSession(params: {
  registration: KidBoxingRegistrationRow;
  installment1: KidBoxingInstallmentRow;
  baseUrl?: string;
}): Promise<{ sessionId: string; url: string; stripeCustomerId: string }> {
  if (!isStripeConfigured()) {
    throw new Error(
      "STRIPE_NOT_CONFIGURED: Le paiement en ligne Stripe n'est pas configuré sur le serveur."
    );
  }

  const stripe = getStripe();
  const supabase = createAdminClient();
  const { registration, installment1 } = params;
  const baseUrl = (params.baseUrl || getSafeSiteUrl()).replace(/\/+$/, "");

  const formula = KID_BOXING_FORMULAS[registration.formula_code];
  const slot = getLegacyKidBoxingSlot(registration.slot_code) ?? {
    code: registration.slot_code,
    dayLabel: registration.slot_label_snapshot || registration.slot_code,
    timeLabel: "",
    fullLabel: registration.slot_label_snapshot || registration.slot_code,
    note: "",
  };

  // 1. Créer ou réutiliser le Customer Stripe lié à cette famille
  let stripeCustomerId = registration.stripe_customer_id;
  if (!stripeCustomerId) {
    const customer = await stripe.customers.create({
      email: registration.guardian_email,
      name: `${registration.guardian_first_name} ${registration.guardian_last_name}`.trim(),
      phone: registration.guardian_phone,
      metadata: {
        domain: KID_BOXING_DOMAIN,
        registration_id: registration.id,
        reference: registration.reference,
        season: registration.season,
      },
    });
    stripeCustomerId = customer.id;

    await supabase
      .from("kid_boxing_registrations")
      .update({ stripe_customer_id: stripeCustomerId })
      .eq("id", registration.id);
  }

  const isSplitPayment = registration.installments_count > 1;
  const itemLabel = isSplitPayment
    ? `KID BOXING ${KID_BOXING_SEASON} — ${formula.name} (Échéance 1/${registration.installments_count})`
    : `KID BOXING ${KID_BOXING_SEASON} — ${formula.name}`;

  const itemDescription = [
    `Dossier ${registration.reference}`,
    slot.fullLabel,
    `${registration.parents_count} parent(s) · ${registration.children_count} enfant(s)`,
    isSplitPayment
      ? `Paiement en ${registration.installments_count} fois sans frais`
      : "Paiement comptant 1 fois",
  ].join(" · ");

  const sharedMetadata: Record<string, string> = {
    domain: KID_BOXING_DOMAIN,
    registration_id: registration.id,
    reference: registration.reference,
    installment_number: "1",
    installments_count: String(registration.installments_count),
    formula_code: registration.formula_code,
    slot_code: registration.slot_code,
  };

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer: stripeCustomerId,
    currency: "eur",
    locale: "fr",
    client_reference_id: registration.reference,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "eur",
          unit_amount: installment1.amount_cents,
          product_data: {
            name: itemLabel,
            description: itemDescription,
          },
        },
      },
    ],
    metadata: sharedMetadata,
    payment_intent_data: {
      metadata: sharedMetadata,
      ...(isSplitPayment ? { setup_future_usage: "off_session" } : {}),
    },
    success_url: `${baseUrl}/kid-boxing/confirmation?ref=${encodeURIComponent(registration.reference)}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${baseUrl}/kid-boxing/confirmation?ref=${encodeURIComponent(registration.reference)}&cancelled=1`,
  });

  if (!session.url) {
    throw new Error("Stripe Checkout n'a pas retourné d'URL de redirection.");
  }

  // Persister l'identifiant de session Checkout sur l'échéance #1 (sans modifier son statut)
  await supabase
    .from("kid_boxing_installments")
    .update({ stripe_checkout_session_id: session.id })
    .eq("id", installment1.id);

  return {
    sessionId: session.id,
    url: session.url,
    stripeCustomerId,
  };
}

/**
 * Programme automatiquement les échéances restantes (#2 et éventuellement #3)
 * via un Stripe Subscription Schedule fini (`end_behavior: "cancel"`).
 * Appelé EXCLUSIVEMENT depuis le webhook vérifié `checkout.session.completed`.
 */
export async function scheduleRemainingKidBoxingInstallments(params: {
  stripeCustomerId: string;
  paymentMethodId: string;
  registration: KidBoxingRegistrationRow;
  remainingInstallments: KidBoxingInstallmentRow[];
}): Promise<string | null> {
  const { stripeCustomerId, paymentMethodId, registration, remainingInstallments } = params;
  if (remainingInstallments.length === 0) return null;

  const stripe = getStripe();
  const supabase = createAdminClient();

  // S'assurer que le moyen de paiement est bien attaché et défini par défaut sur le Customer
  try {
    await stripe.paymentMethods.attach(paymentMethodId, { customer: stripeCustomerId });
  } catch {
    // Déjà attaché au customer lors du Checkout off_session : on ignore l'erreur idempotente
  }

  await stripe.customers.update(stripeCustomerId, {
    invoice_settings: {
      default_payment_method: paymentMethodId,
    },
  });

  const formula = KID_BOXING_FORMULAS[registration.formula_code];
  const product = await stripe.products.create({
    name: `KID BOXING ${KID_BOXING_SEASON} — ${formula.name} (${registration.reference})`,
    metadata: {
      domain: KID_BOXING_DOMAIN,
      registration_id: registration.id,
      reference: registration.reference,
    },
  });

  const sortedRemaining = [...remainingInstallments].sort(
    (a, b) => a.installment_number - b.installment_number
  );

  const phases: Stripe.SubscriptionScheduleCreateParams.Phase[] = sortedRemaining.map((inst) => ({
    iterations: 1,
    collection_method: "charge_automatically",
    default_payment_method: paymentMethodId,
    items: [
      {
        quantity: 1,
        price_data: {
          currency: "eur",
          product: product.id,
          unit_amount: inst.amount_cents,
          recurring: {
            interval: "month",
            interval_count: 1,
          },
        },
      },
    ],
    metadata: {
      domain: KID_BOXING_DOMAIN,
      registration_id: registration.id,
      reference: registration.reference,
      installment_number: String(inst.installment_number),
      installments_count: String(registration.installments_count),
    },
  }));

  const startDate = getDueDateUnixTimestamp(sortedRemaining[0].due_date);

  const schedule = await stripe.subscriptionSchedules.create({
    customer: stripeCustomerId,
    start_date: startDate,
    end_behavior: "cancel",
    default_settings: {
      collection_method: "charge_automatically",
      default_payment_method: paymentMethodId,
    },
    metadata: {
      domain: KID_BOXING_DOMAIN,
      registration_id: registration.id,
      reference: registration.reference,
      installments_count: String(registration.installments_count),
    },
    phases,
  });

  await supabase
    .from("kid_boxing_registrations")
    .update({ stripe_schedule_id: schedule.id })
    .eq("id", registration.id);

  await supabase.from("kid_boxing_status_history").insert({
    registration_id: registration.id,
    event_type: "stripe_schedule_created",
    previous_status: registration.payment_status,
    new_status: registration.payment_status,
    actor_type: "stripe_webhook",
    note: `Échéancier Stripe programmé (${sortedRemaining.length} échéance(s) restante(s)).`,
    metadata: {
      stripe_schedule_id: schedule.id,
      installment_numbers: sortedRemaining.map((i) => i.installment_number),
    },
  });

  return schedule.id;
}

/**
 * Extrait les métadonnées Kid Boxing d'un objet Stripe (Session, Invoice, PaymentIntent).
 */
export function extractKidBoxingMetadataFromEvent(
  event: Stripe.Event
): {
  isKidBoxing: boolean;
  registrationId?: string;
  installmentNumber?: number;
  stripeCustomerId?: string;
} {
  const obj = event.data.object as unknown as Record<string, unknown>;
  const directMeta = (obj?.metadata || {}) as Record<string, string | undefined>;

  if (directMeta.domain === KID_BOXING_DOMAIN) {
    return {
      isKidBoxing: true,
      registrationId: directMeta.registration_id,
      installmentNumber: directMeta.installment_number
        ? Number.parseInt(directMeta.installment_number, 10)
        : undefined,
      stripeCustomerId: typeof obj.customer === "string" ? obj.customer : undefined,
    };
  }

  // Pour les factures Stripe (invoice.paid / invoice.payment_failed), vérifier subscription_details / parent / lines
  const parent = (obj?.parent || {}) as Record<string, unknown>;
  const subDetails = (parent?.subscription_details || obj?.subscription_details || {}) as Record<
    string,
    unknown
  >;
  const subMeta = (subDetails?.metadata || {}) as Record<string, string | undefined>;
  if (subMeta.domain === KID_BOXING_DOMAIN) {
    return {
      isKidBoxing: true,
      registrationId: subMeta.registration_id,
      installmentNumber: subMeta.installment_number
        ? Number.parseInt(subMeta.installment_number, 10)
        : undefined,
      stripeCustomerId: typeof obj.customer === "string" ? obj.customer : undefined,
    };
  }

  const lines = (obj?.lines as { data?: Array<{ metadata?: Record<string, string> }> } | undefined)
    ?.data;
  if (Array.isArray(lines)) {
    for (const line of lines) {
      if (line?.metadata?.domain === KID_BOXING_DOMAIN) {
        return {
          isKidBoxing: true,
          registrationId: line.metadata.registration_id,
          installmentNumber: line.metadata.installment_number
            ? Number.parseInt(line.metadata.installment_number, 10)
            : undefined,
          stripeCustomerId: typeof obj.customer === "string" ? obj.customer : undefined,
        };
      }
    }
  }

  return {
    isKidBoxing: false,
    stripeCustomerId: typeof obj?.customer === "string" ? obj.customer : undefined,
  };
}

/**
 * Enregistre un événement Stripe de façon idempotente dans `public.stripe_webhook_events`.
 * Retourne `false` si l'événement a déjà été traité ou est en cours (code PostgreSQL 23505).
 */
async function claimStripeWebhookEvent(event: Stripe.Event): Promise<boolean> {
  const supabase = createAdminClient();
  const { error } = await supabase.from("stripe_webhook_events").insert({
    stripe_event_id: event.id,
    event_type: event.type,
    domain: KID_BOXING_DOMAIN,
    status: "processing",
  });

  if (error) {
    if (error.code === "23505") {
      return false;
    }
    throw new Error(`Erreur enregistrement idempotence webhook : ${error.message}`);
  }
  return true;
}

async function finalizeStripeWebhookEvent(
  eventId: string,
  status: "processed" | "ignored"
): Promise<void> {
  const supabase = createAdminClient();
  await supabase
    .from("stripe_webhook_events")
    .update({ status })
    .eq("stripe_event_id", eventId);
}

async function releaseStripeWebhookEventClaim(eventId: string): Promise<void> {
  const supabase = createAdminClient();
  await supabase
    .from("stripe_webhook_events")
    .delete()
    .eq("stripe_event_id", eventId)
    .eq("status", "processing");
}

async function fetchRegistrationAndInstallments(registrationId: string): Promise<{
  registration: KidBoxingRegistrationRow | null;
  installments: KidBoxingInstallmentRow[];
}> {
  const supabase = createAdminClient();
  const [{ data: reg }, { data: insts }] = await Promise.all([
    supabase
      .from("kid_boxing_registrations")
      .select("*")
      .eq("id", registrationId)
      .maybeSingle(),
    supabase
      .from("kid_boxing_installments")
      .select("*")
      .eq("registration_id", registrationId)
      .order("installment_number", { ascending: true }),
  ]);

  return {
    registration: (reg as KidBoxingRegistrationRow | null) ?? null,
    installments: (insts as KidBoxingInstallmentRow[] | null) ?? [],
  };
}

/**
 * Traite un événement Stripe vérifié concernant le domaine KID BOXING.
 */
export async function handleKidBoxingStripeEvent(
  event: Stripe.Event
): Promise<{ handled: boolean; duplicate?: boolean; detail?: string }> {
  const extracted = extractKidBoxingMetadataFromEvent(event);
  let registrationId = extracted.registrationId;
  const installmentNumber = extracted.installmentNumber;

  // Fallback sur invoice.* si les métadonnées n'étaient que sur le customer
  if (!extracted.isKidBoxing) {
    if (
      (event.type === "invoice.paid" || event.type === "invoice.payment_failed") &&
      extracted.stripeCustomerId
    ) {
      const supabase = createAdminClient();
      const { data: regByCustomer } = await supabase
        .from("kid_boxing_registrations")
        .select("id")
        .eq("stripe_customer_id", extracted.stripeCustomerId)
        .not("stripe_schedule_id", "is", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (regByCustomer?.id) {
        registrationId = regByCustomer.id as string;
      } else {
        return { handled: false };
      }
    } else {
      return { handled: false };
    }
  }

  if (!registrationId) {
    return { handled: false };
  }

  const claimed = await claimStripeWebhookEvent(event);
  if (!claimed) {
    return { handled: true, duplicate: true, detail: "Événement Stripe déjà traité (idempotence)." };
  }

  try {
    const supabase = createAdminClient();
    const { registration, installments } = await fetchRegistrationAndInstallments(registrationId);
    if (!registration) {
      console.warn(
        `[KidBoxingStripe] Dossier introuvable pour event ${event.id} (${registrationId}).`
      );
      await finalizeStripeWebhookEvent(event.id, "ignored");
      return { handled: true, detail: "Dossier introuvable." };
    }

    // ── 1. checkout.session.completed (Échéance #1 ou paiement 1x) ───────────
    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status !== "paid") {
        await finalizeStripeWebhookEvent(event.id, "ignored");
        return {
          handled: true,
          detail: `Session ${session.id} non payée (status=${session.payment_status}).`,
        };
      }

      const targetInstNum = installmentNumber || 1;
      const targetInst = installments.find((i) => i.installment_number === targetInstNum);
      if (
        targetInst &&
        typeof session.amount_total === "number" &&
        session.amount_total !== targetInst.amount_cents
      ) {
        throw new Error(
          `Montant Stripe incohérent pour ${registration.reference} échéance #${targetInstNum} (reçu=${session.amount_total}, attendu=${targetInst.amount_cents}).`
        );
      }

      const paymentIntentId =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id ?? null;
      const customerId =
        typeof session.customer === "string" ? session.customer : session.customer?.id ?? null;

      const { data: rpcRes, error: rpcErr } = await supabase.rpc(
        "record_kid_boxing_installment_payment",
        {
          p_registration_id: registration.id,
          p_installment_number: targetInstNum,
          p_actor_type: "stripe_webhook",
          p_payment_method: "stripe_card",
          p_stripe_checkout_session_id: session.id,
          p_stripe_payment_intent_id: paymentIntentId,
          p_stripe_customer_id: customerId,
          p_note: `Paiement Stripe Checkout confirmé (${session.id}).`,
        }
      );

      if (rpcErr) {
        throw new Error(`RPC record_kid_boxing_installment_payment échouée : ${rpcErr.message}`);
      }

      // Si paiement en 2x ou 3x : programmer les échéances restantes via Subscription Schedule
      if (
        registration.installments_count > 1 &&
        !registration.stripe_schedule_id &&
        customerId &&
        paymentIntentId
      ) {
        try {
          const stripe = getStripe();
          const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
          const paymentMethodId =
            typeof pi.payment_method === "string" ? pi.payment_method : pi.payment_method?.id;

          if (paymentMethodId) {
            const remaining = installments.filter(
              (i) => i.installment_number > 1 && i.status !== "paid" && i.status !== "cancelled"
            );
            await scheduleRemainingKidBoxingInstallments({
              stripeCustomerId: customerId,
              paymentMethodId,
              registration,
              remainingInstallments: remaining,
            });
          } else {
            console.error(
              `[KidBoxingStripe] Aucun payment_method réutilisable sur PI ${paymentIntentId} pour programmer les échéances restantes (${registration.reference}).`
            );
          }
        } catch (schedErr) {
          const msg = schedErr instanceof Error ? schedErr.message : String(schedErr);
          console.error(
            `[KidBoxingStripe] Erreur création échéancier Stripe pour ${registration.reference} :`,
            msg
          );
          await supabase.from("kid_boxing_status_history").insert({
            registration_id: registration.id,
            event_type: "stripe_schedule_error",
            actor_type: "stripe_webhook",
            note: `Échec création automatique de l'échéancier Stripe : ${msg}`,
            metadata: { stripe_event_id: event.id },
          });
        }
      }

      const updated = await fetchRegistrationAndInstallments(registration.id);
      const paidInst = updated.installments.find((i) => i.installment_number === targetInstNum);
      if (updated.registration && paidInst && !(rpcRes as { already_paid?: boolean })?.already_paid) {
        await sendKidBoxingPaymentConfirmedEmail({
          guardianEmail: updated.registration.guardian_email,
          guardianName:
            `${updated.registration.guardian_first_name} ${updated.registration.guardian_last_name}`.trim(),
          reference: updated.registration.reference,
          formulaCode: updated.registration.formula_code,
          slotCode: updated.registration.slot_code,
          installmentNumber: targetInstNum,
          installmentsCount: updated.registration.installments_count,
          paidInstallmentCents: paidInst.amount_cents,
          totalAmountCents: updated.registration.total_amount_cents,
          totalPaidCents: updated.registration.paid_amount_cents,
          installments: updated.installments.map((i) => ({
            installmentNumber: i.installment_number,
            amountCents: i.amount_cents,
            dueDate: i.due_date,
          })),
        });
      }

      await finalizeStripeWebhookEvent(event.id, "processed");
      return { handled: true, detail: `Échéance #${targetInstNum} encaissée.` };
    }

    // ── 2. invoice.paid (Échéances #2 et #3 du Subscription Schedule) ────────
    if (event.type === "invoice.paid") {
      const invoice = event.data.object as Stripe.Invoice;
      const nextUnpaid = installments.find(
        (i) =>
          (installmentNumber ? i.installment_number === installmentNumber : i.installment_number >= 2) &&
          i.status !== "paid" &&
          i.status !== "cancelled"
      );

      if (!nextUnpaid) {
        await finalizeStripeWebhookEvent(event.id, "ignored");
        return { handled: true, detail: "Aucune échéance restante à encaisser pour cette facture." };
      }

      if (
        typeof invoice.amount_paid === "number" &&
        invoice.amount_paid !== nextUnpaid.amount_cents
      ) {
        throw new Error(
          `Montant facture Stripe incohérent pour ${registration.reference} échéance #${nextUnpaid.installment_number} (reçu=${invoice.amount_paid}, attendu=${nextUnpaid.amount_cents}).`
        );
      }

      const { data: rpcRes, error: rpcErr } = await supabase.rpc(
        "record_kid_boxing_installment_payment",
        {
          p_registration_id: registration.id,
          p_installment_number: nextUnpaid.installment_number,
          p_actor_type: "stripe_webhook",
          p_payment_method: "stripe_card",
          p_stripe_invoice_id: invoice.id,
          p_note: `Échéance #${nextUnpaid.installment_number} prélevée automatiquement (Facture ${invoice.id}).`,
        }
      );

      if (rpcErr) {
        throw new Error(`RPC record_kid_boxing_installment_payment échouée : ${rpcErr.message}`);
      }

      const updated = await fetchRegistrationAndInstallments(registration.id);
      if (updated.registration && !(rpcRes as { already_paid?: boolean })?.already_paid) {
        await sendKidBoxingPaymentConfirmedEmail({
          guardianEmail: updated.registration.guardian_email,
          guardianName:
            `${updated.registration.guardian_first_name} ${updated.registration.guardian_last_name}`.trim(),
          reference: updated.registration.reference,
          formulaCode: updated.registration.formula_code,
          slotCode: updated.registration.slot_code,
          installmentNumber: nextUnpaid.installment_number,
          installmentsCount: updated.registration.installments_count,
          paidInstallmentCents: nextUnpaid.amount_cents,
          totalAmountCents: updated.registration.total_amount_cents,
          totalPaidCents: updated.registration.paid_amount_cents,
          installments: updated.installments.map((i) => ({
            installmentNumber: i.installment_number,
            amountCents: i.amount_cents,
            dueDate: i.due_date,
          })),
        });
      }

      await finalizeStripeWebhookEvent(event.id, "processed");
      return {
        handled: true,
        detail: `Échéance #${nextUnpaid.installment_number} encaissée via facture.`,
      };
    }

    // ── 3. Échec de paiement (invoice.payment_failed / payment_intent.payment_failed) ─
    if (
      event.type === "invoice.payment_failed" ||
      event.type === "payment_intent.payment_failed"
    ) {
      const obj = event.data.object as unknown as Record<string, unknown>;
      const targetInst =
        installments.find(
          (i) =>
            (installmentNumber
              ? i.installment_number === installmentNumber
              : i.status === "pending" || i.status === "overdue" || i.status === "failed") &&
            i.status !== "paid" &&
            i.status !== "cancelled"
        ) ?? null;

      if (!targetInst) {
        await finalizeStripeWebhookEvent(event.id, "ignored");
        return { handled: true, detail: "Aucune échéance impayée trouvée pour cet échec." };
      }

      const lastPaymentError = obj.last_payment_error as { message?: string } | undefined;
      const failureReason =
        lastPaymentError?.message || "Paiement refusé par l'établissement bancaire.";

      const { error: rpcErr } = await supabase.rpc("mark_kid_boxing_installment_failed", {
        p_registration_id: registration.id,
        p_installment_number: targetInst.installment_number,
        p_failure_reason: failureReason,
        p_stripe_invoice_id:
          event.type === "invoice.payment_failed" ? String(obj.id || "") || null : null,
        p_stripe_payment_intent_id:
          event.type === "payment_intent.payment_failed" ? String(obj.id || "") || null : null,
      });

      if (rpcErr) {
        throw new Error(`RPC mark_kid_boxing_installment_failed échouée : ${rpcErr.message}`);
      }

      await sendKidBoxingPaymentFailedEmail({
        guardianEmail: registration.guardian_email,
        guardianName: `${registration.guardian_first_name} ${registration.guardian_last_name}`.trim(),
        reference: registration.reference,
        installmentNumber: targetInst.installment_number,
        installmentsCount: registration.installments_count,
        amountCents: targetInst.amount_cents,
        reason: failureReason,
      });

      await finalizeStripeWebhookEvent(event.id, "processed");
      return {
        handled: true,
        detail: `Échec enregistré sur échéance #${targetInst.installment_number}.`,
      };
    }

    await finalizeStripeWebhookEvent(event.id, "ignored");
    return { handled: true, detail: `Événement Kid Boxing ignoré (${event.type}).` };
  } catch (err) {
    // Libérer le verrou d'idempotence afin que Stripe puisse retenter après une erreur transitoire
    await releaseStripeWebhookEventClaim(event.id);
    throw err;
  }
}
