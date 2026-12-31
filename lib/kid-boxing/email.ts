import { getResendClient } from "@/lib/email";
import {
  formatKidBoxingEuros,
  getLegacyKidBoxingSlot,
  KID_BOXING_FORMULAS,
} from "./pricing";
import {
  KID_BOXING_SEASON,
  type KidBoxingFormulaCode,
  type KidBoxingInstallmentPreview,
  type KidBoxingSlotCode,
} from "./types";

const CLUB_ADDRESS = "268 avenue de la Capelette, 13010 Marseille";

function getFromAddress(): string {
  const raw = process.env.RESEND_FROM_EMAIL?.trim();
  return raw && raw.length > 0 ? raw : "Striking Camp <contact@strikingcamp.com>";
}

function getAdminRecipient(): string {
  return process.env.CONTACT_RECIPIENT_EMAIL?.trim() || "strikingcamp13@gmail.com";
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendKidBoxingApplicationReceivedEmail(params: {
  guardianEmail: string;
  guardianName: string;
  reference: string;
  formulaCode: KidBoxingFormulaCode;
  slotCode: KidBoxingSlotCode;
  slotLabel?: string;
  parentsCount: number;
  childrenCount: number;
  totalAmountCents: number;
  installmentsCount: number;
  installments: KidBoxingInstallmentPreview[];
}): Promise<{ sent: boolean; simulated?: boolean; error?: string }> {
  const resend = getResendClient();
  if (!resend) {
    console.warn(
      `[KidBoxingEmail] Accusé de réception non envoyé : RESEND_API_KEY absente ou vide (dossier=${params.reference}).`
    );
    return { sent: false, simulated: true };
  }

  const formula = KID_BOXING_FORMULAS[params.formulaCode];
  const slotFullLabel =
    params.slotLabel || getLegacyKidBoxingSlot(params.slotCode)?.fullLabel || params.slotCode;

  const scheduleRows = params.installments
    .map(
      (inst) => `
      <tr>
        <td style="padding: 6px 0; border-bottom: 1px solid #1e293b; color: #cbd5e1; font-size: 13px;">
          Échéance ${inst.installmentNumber}/${params.installmentsCount} — prévue le ${escapeHtml(inst.dueDate)}
        </td>
        <td style="padding: 6px 0; border-bottom: 1px solid #1e293b; color: #ffffff; font-size: 13px; text-align: right; font-weight: bold;">
          ${escapeHtml(formatKidBoxingEuros(inst.amountCents))}
        </td>
      </tr>`
    )
    .join("");

  try {
    const { data, error } = await resend.emails.send({
      from: getFromAddress(),
      to: [params.guardianEmail],
      subject: `KID BOXING ${KID_BOXING_SEASON} — Dossier reçu (${params.reference})`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #070c16; color: #ffffff; padding: 28px; border-radius: 10px; border: 1px solid #1e293b;">
          <div style="border-bottom: 2px solid #2faee0; padding-bottom: 14px; margin-bottom: 20px;">
            <h2 style="color: #2faee0; text-transform: uppercase; margin: 0; font-size: 19px;">Striking Camp Marseille — KID BOXING</h2>
            <p style="color: #94a3b8; font-size: 12px; margin: 4px 0 0 0;">Parent &amp; Kid Boxing • Saison ${KID_BOXING_SEASON} • Dossier ${escapeHtml(params.reference)}</p>
          </div>
          <p style="font-size: 14px; margin: 0 0 12px 0;">Bonjour <strong>${escapeHtml(params.guardianName)}</strong>,</p>
          <p style="font-size: 13px; color: #cbd5e1; line-height: 1.5; margin: 0 0 18px 0;">
            Nous avons bien reçu votre demande d&apos;inscription familiale <strong>${escapeHtml(formula.name)}</strong>.
            Votre dossier est actuellement <strong>en attente de validation par notre équipe administrative</strong>.
          </p>
          <div style="background: #0f172a; border: 1px solid #1e293b; border-radius: 8px; padding: 16px; margin-bottom: 18px; font-size: 13px;">
            <p style="margin: 0 0 6px 0;"><strong>Référence dossier :</strong> <span style="color: #2faee0; font-family: monospace;">${escapeHtml(params.reference)}</span></p>
            <p style="margin: 0 0 6px 0;"><strong>Statut du dossier :</strong> En attente de validation</p>
            <p style="margin: 0 0 6px 0;"><strong>Créneau souhaité :</strong> ${escapeHtml(slotFullLabel)} (hors vacances scolaires)</p>
            <p style="margin: 0 0 6px 0;"><strong>Composition :</strong> ${params.parentsCount} parent(s) · ${params.childrenCount} enfant(s)</p>
            <p style="margin: 0;"><strong>Montant total prévu :</strong> ${escapeHtml(formatKidBoxingEuros(params.totalAmountCents))} (paiement choisi en ${params.installmentsCount}x)</p>
          </div>
          <p style="font-size: 12px; color: #94a3b8; margin: 0 0 8px 0; text-transform: uppercase; font-weight: bold;">Échéancier prévisionnel (règlement au club : espèces, virement ou chèque)</p>
          <table style="width: 100%; border-collapse: collapse; margin-bottom: 18px;">
            ${scheduleRows}
          </table>
          <p style="font-size: 12px; color: #cbd5e1; line-height: 1.5; margin: 0 0 18px 0;">
            Aucun paiement en ligne n&apos;a été prélevé. Notre équipe va examiner votre demande d&apos;inscription, puis vous contactera pour la validation et le règlement auprès du club.
          </p>
          <p style="font-size: 11px; color: #64748b; text-align: center; border-top: 1px solid #1e293b; padding-top: 14px;">
            Striking Camp Marseille — ${CLUB_ADDRESS} — 06 14 95 88 49
          </p>
        </div>
      `,
    });

    if (error) {
      console.error("[KidBoxingEmail] Erreur Resend accusé réception :", error.message);
      return { sent: false, error: error.message };
    }
    console.info(
      `[KidBoxingEmail] Accusé de réception envoyé (id=${data?.id ?? "inconnu"}, dossier=${params.reference}).`
    );
    return { sent: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Erreur envoi e-mail.";
    console.error("[KidBoxingEmail] Exception accusé réception :", msg);
    return { sent: false, error: msg };
  }
}

export async function sendKidBoxingStatusUpdateEmail(params: {
  guardianEmail: string;
  guardianName: string;
  reference: string;
  statusLabel: string;
  message: string;
}): Promise<{ sent: boolean; error?: string }> {
  const resend = getResendClient();
  if (!resend) {
    console.warn(
      `[KidBoxingEmail] Notification statut non envoyée : RESEND_API_KEY absente (dossier=${params.reference}).`
    );
    return { sent: false };
  }

  try {
    const { data, error } = await resend.emails.send({
      from: getFromAddress(),
      to: [params.guardianEmail],
      subject: `KID BOXING ${KID_BOXING_SEASON} — ${params.statusLabel} (${params.reference})`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #070c16; color: #ffffff; padding: 28px; border-radius: 10px; border: 1px solid #1e293b;">
          <div style="border-bottom: 2px solid #2faee0; padding-bottom: 14px; margin-bottom: 20px;">
            <h2 style="color: #2faee0; text-transform: uppercase; margin: 0; font-size: 19px;">Striking Camp Marseille — KID BOXING</h2>
            <p style="color: #94a3b8; font-size: 12px; margin: 4px 0 0 0;">Dossier ${escapeHtml(params.reference)} • ${escapeHtml(params.statusLabel)}</p>
          </div>
          <p style="font-size: 14px; margin: 0 0 12px 0;">Bonjour <strong>${escapeHtml(params.guardianName)}</strong>,</p>
          <p style="font-size: 13px; color: #cbd5e1; line-height: 1.6; margin: 0 0 18px 0;">
            ${escapeHtml(params.message)}
          </p>
          <p style="font-size: 12px; color: #94a3b8; margin: 0 0 18px 0;">
            Pour toute question, contactez le club au 06 14 95 88 49 ou directement à l&apos;accueil.
          </p>
          <p style="font-size: 11px; color: #64748b; text-align: center; border-top: 1px solid #1e293b; padding-top: 14px;">
            Striking Camp Marseille — ${CLUB_ADDRESS}
          </p>
        </div>
      `,
    });

    if (error) {
      console.error("[KidBoxingEmail] Erreur Resend statut :", error.message);
      return { sent: false, error: error.message };
    }
    console.info(
      `[KidBoxingEmail] Notification statut envoyée (id=${data?.id ?? "inconnu"}, dossier=${params.reference}).`
    );
    return { sent: true };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : "Erreur envoi e-mail." };
  }
}

export async function sendKidBoxingPaymentConfirmedEmail(params: {
  guardianEmail: string;
  guardianName: string;
  reference: string;
  formulaCode: KidBoxingFormulaCode;
  slotCode: KidBoxingSlotCode;
  slotLabel?: string;
  installmentNumber: number;
  installmentsCount: number;
  paidInstallmentCents: number;
  totalAmountCents: number;
  totalPaidCents: number;
  installments: KidBoxingInstallmentPreview[];
}): Promise<{ sent: boolean; simulated?: boolean; error?: string }> {
  const resend = getResendClient();
  if (!resend) {
    console.warn(
      `[KidBoxingEmail] Envoi non effectué : RESEND_API_KEY absente ou vide (dossier=${params.reference}).`
    );
    return { sent: false, simulated: true };
  }

  const formula = KID_BOXING_FORMULAS[params.formulaCode];
  const slotFullLabel =
    params.slotLabel || getLegacyKidBoxingSlot(params.slotCode)?.fullLabel || params.slotCode;
  const remainingCents = Math.max(0, params.totalAmountCents - params.totalPaidCents);

  const scheduleRows = params.installments
    .map(
      (inst) => `
      <tr>
        <td style="padding: 6px 0; border-bottom: 1px solid #1e293b; color: #cbd5e1; font-size: 13px;">
          Échéance ${inst.installmentNumber}/${params.installmentsCount} — prévue le ${escapeHtml(inst.dueDate)}
        </td>
        <td style="padding: 6px 0; border-bottom: 1px solid #1e293b; color: #ffffff; font-size: 13px; text-align: right; font-weight: bold;">
          ${escapeHtml(formatKidBoxingEuros(inst.amountCents))}
        </td>
      </tr>`
    )
    .join("");

  try {
    const { data, error } = await resend.emails.send({
      from: getFromAddress(),
      to: [params.guardianEmail],
      subject: `KID BOXING ${KID_BOXING_SEASON} — Paiement confirmé (${params.reference})`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #070c16; color: #ffffff; padding: 28px; border-radius: 10px; border: 1px solid #1e293b;">
          <div style="border-bottom: 2px solid #2faee0; padding-bottom: 14px; margin-bottom: 20px;">
            <h2 style="color: #2faee0; text-transform: uppercase; margin: 0; font-size: 19px;">Striking Camp Marseille — KID BOXING</h2>
            <p style="color: #94a3b8; font-size: 12px; margin: 4px 0 0 0;">Parent &amp; Kid Boxing • Saison ${KID_BOXING_SEASON} • Dossier ${escapeHtml(params.reference)}</p>
          </div>
          <p style="font-size: 14px; margin: 0 0 12px 0;">Bonjour <strong>${escapeHtml(params.guardianName)}</strong>,</p>
          <p style="font-size: 13px; color: #cbd5e1; line-height: 1.5; margin: 0 0 18px 0;">
            Nous vous confirmons la réception du paiement de l&apos;échéance <strong>${params.installmentNumber}/${params.installmentsCount}</strong> (${escapeHtml(formatKidBoxingEuros(params.paidInstallmentCents))}) pour votre inscription familiale <strong>${escapeHtml(formula.name)}</strong>.
          </p>
          <div style="background: #0f172a; border: 1px solid #1e293b; border-radius: 8px; padding: 16px; margin-bottom: 18px; font-size: 13px;">
            <p style="margin: 0 0 6px 0;"><strong>Référence dossier :</strong> <span style="color: #2faee0; font-family: monospace;">${escapeHtml(params.reference)}</span></p>
            <p style="margin: 0 0 6px 0;"><strong>Créneau :</strong> ${escapeHtml(slotFullLabel)} (hors vacances scolaires)</p>
            <p style="margin: 0 0 6px 0;"><strong>Total réglé :</strong> ${escapeHtml(formatKidBoxingEuros(params.totalPaidCents))} / ${escapeHtml(formatKidBoxingEuros(params.totalAmountCents))}</p>
            <p style="margin: 0;"><strong>Reste à régler :</strong> ${escapeHtml(formatKidBoxingEuros(remainingCents))}</p>
          </div>
          <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px;">
            ${scheduleRows}
          </table>
          <p style="font-size: 11px; color: #64748b; text-align: center; border-top: 1px solid #1e293b; padding-top: 14px;">
            Striking Camp Marseille — ${CLUB_ADDRESS}
          </p>
        </div>
      `,
    });

    if (error) {
      console.error("[KidBoxingEmail] Erreur Resend confirmation :", error.message);
      return { sent: false, error: error.message };
    }
    console.info(`[KidBoxingEmail] Confirmation envoyée (id=${data?.id ?? "inconnu"}, dossier=${params.reference}).`);
    return { sent: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Erreur envoi e-mail.";
    console.error("[KidBoxingEmail] Exception :", msg);
    return { sent: false, error: msg };
  }
}

export async function sendKidBoxingPaymentFailedEmail(params: {
  guardianEmail: string;
  guardianName: string;
  reference: string;
  installmentNumber: number;
  installmentsCount: number;
  amountCents: number;
  reason?: string | null;
}): Promise<{ sent: boolean; error?: string }> {
  const resend = getResendClient();
  if (!resend) return { sent: false };

  try {
    const { error } = await resend.emails.send({
      from: getFromAddress(),
      to: [params.guardianEmail, getAdminRecipient()],
      subject: `[Action requise] Échec paiement KID BOXING (${params.reference})`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #070c16; color: #ffffff; padding: 28px; border-radius: 10px; border: 1px solid #7f1d1d;">
          <h2 style="color: #f87171; margin: 0 0 12px 0;">Échec de règlement — Dossier ${escapeHtml(params.reference)}</h2>
          <p style="font-size: 13px; color: #cbd5e1; line-height: 1.5;">
            Bonjour ${escapeHtml(params.guardianName)}, le règlement de l&apos;échéance <strong>${params.installmentNumber}/${params.installmentsCount}</strong> (${escapeHtml(formatKidBoxingEuros(params.amountCents))}) n&apos;a pas abouti.
          </p>
          ${params.reason ? `<p style="font-size: 12px; color: #fca5a5;">Motif indiqué : ${escapeHtml(params.reason)}</p>` : ""}
          <p style="font-size: 12px; color: #94a3b8;">
            Merci de contacter l&apos;équipe Striking Camp au 06 14 95 88 49 afin de régulariser votre échéance.
          </p>
          <p style="font-size: 11px; color: #64748b; border-top: 1px solid #1e293b; padding-top: 12px;">
            Striking Camp Marseille — ${CLUB_ADDRESS}
          </p>
        </div>
      `,
    });

    if (error) return { sent: false, error: error.message };
    return { sent: true };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : "Erreur envoi e-mail." };
  }
}
