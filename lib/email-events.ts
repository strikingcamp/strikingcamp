import { getResendClient } from "@/lib/email";
import { formatCentsToEuros } from "@/lib/supabase/event-registrations-admin";

const CLUB_ADDRESS = "268 avenue de la Capelette, 13010 Marseille";

function getFromAddress(): string {
  const raw = process.env.RESEND_FROM_EMAIL?.trim();
  return raw && raw.length > 0 ? raw : "Striking Camp <contact@strikingcamp.com>";
}

function getBaseSiteUrl(): string {
  const raw =
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.SITE_URL ||
    "https://www.strikingcamp.com";
  return raw.replace(/\/+$/, "");
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface EventConfirmationEmailRegistration {
  bookingReference: string;
  participantFirstName: string;
  participantLastName: string;
  appliedTariffTier: "member" | "external" | "free";
  amountCents: number;
  paymentStatus: "pending" | "paid" | "not_applicable";
}

export interface SendEventRegistrationConfirmationEmailParams {
  bookerEmail: string;
  bookerFirstName: string;
  bookerLastName: string;
  eventTitle: string;
  eventDateDisplay: string;
  eventTimeDisplay: string;
  eventLocation: string;
  groupReference: string;
  totalAmountCents: number;
  registrations: EventConfirmationEmailRegistration[];
  /**
   * Uniquement utilisé côté serveur pour composer le lien sécurisé d'accès invité
   * (`/evenements/suivi/acces?token=...`). Ne jamais renvoyer au navigateur.
   */
  guestGroupAccessToken?: string | null;
  isAuthenticatedMember: boolean;
}

/**
 * Envoie l'e-mail de confirmation d'inscription à un événement/stage via Resend.
 * - Pour un membre connecté : lien direct vers `/membre/evenements`.
 * - Pour un visiteur sans compte : lien sécurisé serveur vers `/evenements/suivi/acces?token=...`
 *   qui échange le jeton en cookie HttpOnly avant d'afficher le dossier.
 * - Ne déclare jamais une inscription comme payée si payment_status = 'pending'.
 */
export async function sendEventRegistrationConfirmationEmail(
  params: SendEventRegistrationConfirmationEmailParams
): Promise<{ sent: boolean; simulated?: boolean; messageId?: string; error?: string }> {
  const resend = getResendClient();
  const baseUrl = getBaseSiteUrl();

  const manageUrl = params.isAuthenticatedMember
    ? `${baseUrl}/membre/evenements`
    : params.guestGroupAccessToken
      ? `${baseUrl}/evenements/suivi/acces?token=${encodeURIComponent(params.guestGroupAccessToken)}`
      : `${baseUrl}/evenements`;

  if (!resend) {
    console.warn(
      `[EventRegistrationEmail] Envoi non effectué (mode simulation) : la variable d'environnement RESEND_API_KEY est absente ou vide. ` +
        `Aucun e-mail n'a été transmis à Resend (dossier=${params.groupReference}, ` +
        `participants=${params.registrations.length}, parcours=${params.isAuthenticatedMember ? "membre" : "visiteur"}).`
    );
    return { sent: false, simulated: true };
  }

  const safeBookerName = escapeHtml(
    `${params.bookerFirstName} ${params.bookerLastName}`.trim()
  );
  const safeTitle = escapeHtml(params.eventTitle);
  const safeDate = escapeHtml(params.eventDateDisplay || "Date communiquée par le club");
  const safeTime = escapeHtml(params.eventTimeDisplay || "");
  const safeLocation = escapeHtml(params.eventLocation || CLUB_ADDRESS);
  const safeGroupRef = escapeHtml(params.groupReference);

  const paymentSummaryHtml =
    params.totalAmountCents > 0
      ? `<p style="color: #fbbf24; font-size: 13px; margin: 0; line-height: 1.5;">
           <strong>Règlement en attente (espèces sur place) :</strong> ${escapeHtml(
             formatCentsToEuros(params.totalAmountCents)
           )} à régler en espèces directement à l&apos;accueil du club le jour de l&apos;événement.
         </p>`
      : `<p style="color: #4ade80; font-size: 13px; margin: 0; line-height: 1.5;">
           <strong>Inscription gratuite :</strong> aucun règlement requis.
         </p>`;

  const participantsRows = params.registrations
    .map((r) => {
      const fullName = escapeHtml(`${r.participantFirstName} ${r.participantLastName}`);
      const ref = escapeHtml(r.bookingReference);
      const tariffLabel =
        r.appliedTariffTier === "member"
          ? "Tarif membre"
          : r.appliedTariffTier === "free"
            ? "Gratuit"
            : "Tarif externe";
      const amountLabel =
        r.amountCents > 0 ? escapeHtml(formatCentsToEuros(r.amountCents)) : "Gratuit";
      return `
        <tr>
          <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #ffffff; font-size: 13px;">
            <strong>${fullName}</strong><br />
            <span style="color: #38bdf8; font-family: monospace; font-size: 11px;">${ref}</span>
          </td>
          <td style="padding: 8px 0; border-bottom: 1px solid #1e293b; color: #94a3b8; font-size: 12px; text-align: right;">
            ${tariffLabel}<br />
            <strong style="color: #ffffff;">${amountLabel}</strong>
          </td>
        </tr>`;
    })
    .join("");

  const manageCtaLabel = params.isAuthenticatedMember
    ? "Gérer mes événements (Espace membre)"
    : "Consulter ou annuler mon dossier";

  const manageNote = params.isAuthenticatedMember
    ? "Vous pouvez retrouver ce dossier et demander une annulation dans les délais prévus depuis votre espace membre."
    : "Conservez cet e-mail : ce lien personnel et sécurisé vous permet de consulter votre dossier ou de demander une annulation dans les délais prévus, sans créer de compte.";

  try {
    const { data, error } = await resend.emails.send({
      from: getFromAddress(),
      to: [params.bookerEmail],
      subject: `Confirmation d'inscription — ${params.eventTitle} (${params.groupReference})`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #070c16; color: #ffffff; padding: 32px; border-radius: 10px; border: 1px solid #1e293b;">
          <div style="border-bottom: 2px solid #2faee0; padding-bottom: 16px; margin-bottom: 24px;">
            <h2 style="color: #2faee0; text-transform: uppercase; margin: 0; font-size: 20px; letter-spacing: 1px;">Striking Camp Marseille</h2>
            <p style="color: #94a3b8; font-size: 13px; margin: 4px 0 0 0;">Confirmation d&apos;inscription — Dossier ${safeGroupRef}</p>
          </div>

          <p style="font-size: 15px; color: #ffffff; margin-bottom: 14px;">
            Bonjour <strong>${safeBookerName}</strong>,
          </p>
          <p style="font-size: 14px; color: #cbd5e1; line-height: 1.5; margin-bottom: 20px;">
            Votre inscription à l&apos;événement <strong>${safeTitle}</strong> est bien enregistrée.
          </p>

          <div style="background: #0f172a; border: 1px solid #1e293b; border-radius: 8px; padding: 18px; margin-bottom: 20px;">
            <table style="width: 100%; border-collapse: collapse;">
              <tr>
                <td style="padding: 6px 0; color: #64748b; font-size: 12px; font-weight: bold; text-transform: uppercase; width: 130px;">Référence dossier</td>
                <td style="padding: 6px 0; color: #2faee0; font-family: monospace; font-size: 14px; font-weight: bold;">${safeGroupRef}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #64748b; font-size: 12px; font-weight: bold; text-transform: uppercase;">Événement</td>
                <td style="padding: 6px 0; color: #ffffff; font-size: 14px; font-weight: bold;">${safeTitle}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #64748b; font-size: 12px; font-weight: bold; text-transform: uppercase;">Date &amp; horaires</td>
                <td style="padding: 6px 0; color: #ffffff; font-size: 13px;">${safeDate}${safeTime ? ` • ${safeTime}` : ""}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #64748b; font-size: 12px; font-weight: bold; text-transform: uppercase;">Lieu</td>
                <td style="padding: 6px 0; color: #cbd5e1; font-size: 13px;">${safeLocation}</td>
              </tr>
            </table>
          </div>

          <div style="background: #0f172a; border: 1px solid #1e293b; border-radius: 8px; padding: 18px; margin-bottom: 20px;">
            <p style="margin: 0 0 10px 0; font-size: 12px; font-weight: bold; text-transform: uppercase; color: #2faee0;">
              Participants inscrits (${params.registrations.length})
            </p>
            <table style="width: 100%; border-collapse: collapse;">
              ${participantsRows}
            </table>
          </div>

          <div style="background: rgba(251, 191, 36, 0.08); border: 1px solid rgba(251, 191, 36, 0.25); border-radius: 8px; padding: 14px; margin-bottom: 24px;">
            ${paymentSummaryHtml}
          </div>

          <div style="text-align: center; margin: 24px 0;">
            <a href="${manageUrl}" style="display: inline-block; background: #2faee0; color: #070c16; font-weight: bold; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px;">
              ${manageCtaLabel}
            </a>
          </div>

          <p style="font-size: 12px; color: #94a3b8; line-height: 1.5; text-align: center; margin-bottom: 24px;">
            ${manageNote}
          </p>

          <div style="border-top: 1px solid #1e293b; padding-top: 16px; font-size: 11px; color: #64748b; text-align: center;">
            Striking Camp Marseille — ${CLUB_ADDRESS}
          </div>
        </div>
      `,
    });

    if (error) {
      console.error(
        `[EventRegistrationEmail] Échec Resend API (dossier=${params.groupReference}) :`,
        { name: error.name, message: error.message }
      );
      return { sent: false, error: error.message };
    }

    console.info(
      `[EventRegistrationEmail] E-mail de confirmation envoyé via Resend (id=${data?.id ?? "inconnu"}, ` +
        `dossier=${params.groupReference}, participants=${params.registrations.length}, ` +
        `parcours=${params.isAuthenticatedMember ? "membre" : "visiteur"}).`
    );

    return { sent: true, messageId: data?.id };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Erreur inattendue d'envoi e-mail.";
    console.error(
      `[EventRegistrationEmail] Exception lors de l'envoi Resend (dossier=${params.groupReference}) :`,
      msg
    );
    return { sent: false, error: msg };
  }
}
