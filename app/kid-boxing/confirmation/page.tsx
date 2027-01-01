import crypto from "crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Clock, ShieldCheck, XCircle } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/server";
import { getKidBoxingAccessCookie, hashKidBoxingToken } from "@/lib/kid-boxing/auth";
import {
  formatKidBoxingEuros,
  KID_BOXING_FORMULAS,
} from "@/lib/kid-boxing/pricing";
import {
  extractKidBoxingDynamicSlots,
  fetchActiveScheduleTemplates,
  formatKidBoxingSlotsSummary,
  resolveKidBoxingSlotLabel,
  type DynamicKidBoxingSlot,
} from "@/lib/supabase/dynamic-schedule";
import {
  KID_BOXING_SEASON,
  type KidBoxingInstallmentRow,
  type KidBoxingParticipantRow,
  type KidBoxingRegistrationRow,
} from "@/lib/kid-boxing/types";

export const metadata: Metadata = {
  title: "Suivi dossier KID BOXING | Striking Camp Marseille",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const REG_STATUS_UI: Record<
  string,
  { label: string; description: string; badgeClass: string; tone: "pending" | "ok" | "warn" | "err" }
> = {
  pending_review: {
    label: "En attente de validation",
    description:
      "Votre demande d'inscription a bien été reçue. L'équipe administrative examine votre dossier avant de vous confirmer l'inscription.",
    badgeClass: "bg-brand-blue/15 text-brand-blue border-brand-blue/30",
    tone: "pending",
  },
  approved: {
    label: "Inscription approuvée",
    description:
      "Votre dossier familial est validé par l'administration du club. Le suivi de vos échéances de règlement est affiché ci-dessous.",
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    tone: "ok",
  },
  confirmed: {
    label: "Inscription confirmée",
    description:
      "Votre dossier familial est validé par l'administration du club. Le suivi de vos échéances de règlement est affiché ci-dessous.",
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    tone: "ok",
  },
  rejected: {
    label: "Demande refusée",
    description:
      "Votre demande n'a pas pu être retenue. Pour plus d'informations, contactez l'équipe au 06 14 95 88 49.",
    badgeClass: "bg-red-500/15 text-red-300 border-red-500/30",
    tone: "err",
  },
  cancelled: {
    label: "Inscription annulée",
    description: "Ce dossier a été annulé.",
    badgeClass: "bg-slate-500/15 text-slate-300 border-slate-500/30",
    tone: "err",
  },
  pending_payment: {
    label: "En attente de validation",
    description: "Votre dossier est enregistré et en attente de traitement par le club.",
    badgeClass: "bg-brand-blue/15 text-brand-blue border-brand-blue/30",
    tone: "pending",
  },
};

const PAY_STATUS_UI: Record<string, { label: string; className: string }> = {
  pending: { label: "Paiement en attente", className: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  partially_paid: {
    label: "Partiellement réglé",
    className: "bg-brand-blue/15 text-brand-blue border-brand-blue/30",
  },
  paid: { label: "Soldé", className: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  overdue: { label: "Échéance en retard", className: "bg-orange-500/15 text-orange-300 border-orange-500/30" },
  failed: { label: "Incident de paiement", className: "bg-red-500/15 text-red-300 border-red-500/30" },
  cancelled: { label: "Annulé", className: "bg-slate-500/15 text-slate-300 border-slate-500/30" },
};

const INSTALLMENT_STATUS_LABELS: Record<string, { label: string; className: string }> = {
  paid: { label: "Payé", className: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  pending: { label: "En attente", className: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  failed: { label: "Échec", className: "bg-red-500/15 text-red-300 border-red-500/30" },
  overdue: { label: "En retard", className: "bg-orange-500/15 text-orange-300 border-orange-500/30" },
  cancelled: { label: "Annulé", className: "bg-slate-500/15 text-slate-300 border-slate-500/30" },
};

const METHOD_LABELS: Record<string, string> = {
  on_site_cash: "Espèces",
  bank_transfer: "Virement bancaire",
  check: "Chèque",
  stripe_card: "Carte bancaire",
};

export default async function KidBoxingConfirmationPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string }>;
}) {
  const sp = await searchParams;
  const reference = (sp.ref || "").trim().toUpperCase();

  let registration: KidBoxingRegistrationRow | null = null;
  let participants: KidBoxingParticipantRow[] = [];
  let installments: KidBoxingInstallmentRow[] = [];
  let dynamicSlots: DynamicKidBoxingSlot[] = [];

  if (reference) {
    const rawCookie = await getKidBoxingAccessCookie();
    if (rawCookie) {
      const cookieHash = hashKidBoxingToken(rawCookie);
      const supabaseAdmin = createAdminClient();
      const { data: regRow } = await supabaseAdmin
        .from("kid_boxing_registrations")
        .select("*")
        .eq("reference", reference)
        .maybeSingle();

      if (regRow?.access_token_hash && typeof regRow.access_token_hash === "string") {
        const a = Buffer.from(cookieHash, "utf8");
        const b = Buffer.from(regRow.access_token_hash, "utf8");
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
          registration = regRow as KidBoxingRegistrationRow;
          const [{ data: parts }, { data: insts }, templatesRes] = await Promise.all([
            supabaseAdmin
              .from("kid_boxing_participants")
              .select("*")
              .eq("registration_id", registration.id)
              .order("role", { ascending: true }),
            supabaseAdmin
              .from("kid_boxing_installments")
              .select("*")
              .eq("registration_id", registration.id)
              .order("installment_number", { ascending: true }),
            fetchActiveScheduleTemplates(supabaseAdmin, { type: "small_group" }),
          ]);
          participants = (parts as KidBoxingParticipantRow[] | null) ?? [];
          installments = (insts as KidBoxingInstallmentRow[] | null) ?? [];
          if (templatesRes.ok) {
            dynamicSlots = extractKidBoxingDynamicSlots(templatesRes.templates);
          }
        }
      }
    }
  }

  const regUi = registration
    ? REG_STATUS_UI[registration.registration_status] || REG_STATUS_UI.pending_review
    : null;
  const payUi = registration
    ? PAY_STATUS_UI[registration.payment_status] || PAY_STATUS_UI.pending
    : null;

  return (
    <main className="min-h-screen bg-[#070c16] text-white pt-28 pb-20 px-4 sm:px-6 lg:px-8">
      <div className="max-w-3xl mx-auto space-y-6">
        {!registration || !regUi || !payUi ? (
          <div className="bg-[#0c1322] border border-white/10 rounded-2xl p-8 text-center space-y-4">
            <ShieldCheck className="w-10 h-10 text-brand-blue mx-auto" />
            <h1 className="text-2xl font-heading font-bold uppercase">
              Suivi de dossier KID BOXING
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              {reference ? (
                <>
                  Le dossier <strong className="font-mono text-brand-blue">{reference}</strong> est
                  protégé. Pour des raisons de confidentialité, seul le navigateur ayant créé le
                  dossier peut afficher son détail en ligne.
                </>
              ) : (
                "Aucune référence de dossier spécifiée."
              )}
            </p>
            <p className="text-xs text-slate-400">
              Pour toute question sur votre inscription, contactez le club au{" "}
              <a href="tel:0614958849" className="text-brand-blue underline">
                06 14 95 88 49
              </a>{" "}
              — 268 avenue de la Capelette, 13010 Marseille.
            </p>
            <div className="pt-2">
              <Link
                href="/kid-boxing"
                className="inline-flex items-center px-5 py-2.5 rounded-lg bg-brand-blue text-brand-black font-heading font-bold text-xs uppercase tracking-wider hover:bg-white transition-colors"
              >
                Retour à l&apos;inscription Kid Boxing
              </Link>
            </div>
          </div>
        ) : (
          <div className="bg-[#0c1322] border border-white/10 rounded-2xl p-6 sm:p-8 space-y-6">
            {/* En-tête : statut inscription et statut paiements STRICTEMENT SÉPARÉS */}
            <div className="flex items-start gap-4">
              <div
                className={`w-12 h-12 rounded-xl border flex items-center justify-center shrink-0 ${regUi.badgeClass}`}
              >
                {regUi.tone === "ok" ? (
                  <CheckCircle2 className="w-6 h-6" />
                ) : regUi.tone === "err" ? (
                  <XCircle className="w-6 h-6" />
                ) : (
                  <Clock className="w-6 h-6" />
                )}
              </div>
              <div className="space-y-2 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full border ${regUi.badgeClass}`}
                  >
                    Inscription : {regUi.label}
                  </span>
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full border ${payUi.className}`}
                  >
                    Paiement : {payUi.label}
                  </span>
                </div>
                <h1 className="text-2xl font-heading font-black uppercase text-white">
                  Dossier <span className="text-brand-blue font-mono">{registration.reference}</span>
                </h1>
                <p className="text-sm text-slate-300 leading-relaxed">{regUi.description}</p>
              </div>
            </div>

            {registration.registration_status === "pending_review" && (
              <div className="rounded-xl bg-brand-blue/10 border border-brand-blue/25 p-4 text-xs text-slate-200 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-brand-blue shrink-0 mt-0.5" />
                <span>
                  Aucun règlement en ligne n&apos;est demandé. Le paiement de votre échéancier (
                  {registration.installments_count}x) s&apos;effectuera directement auprès du club
                  par espèces, virement ou chèque.
                </span>
              </div>
            )}

            {/* Détails du dossier */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#070c16] border border-white/10 rounded-xl p-4 text-xs">
              <div>
                <p className="text-slate-400 uppercase font-bold tracking-wider">Formule</p>
                <p className="text-white font-semibold mt-0.5">
                  {KID_BOXING_FORMULAS[registration.formula_code].name} · Saison {KID_BOXING_SEASON}
                </p>
              </div>
              <div>
                <p className="text-slate-400 uppercase font-bold tracking-wider">
                  Planning hebdomadaire
                </p>
                <p className="text-white font-semibold mt-0.5">
                  {formatKidBoxingSlotsSummary(dynamicSlots) ||
                    resolveKidBoxingSlotLabel(
                      registration.slot_code,
                      dynamicSlots,
                      registration.slot_label_snapshot
                    )}
                </p>
              </div>
              <div>
                <p className="text-slate-400 uppercase font-bold tracking-wider">Total dossier</p>
                <p className="text-white font-bold mt-0.5">
                  {formatKidBoxingEuros(registration.total_amount_cents)}
                </p>
              </div>
              <div>
                <p className="text-slate-400 uppercase font-bold tracking-wider">Déjà réglé</p>
                <p className="text-emerald-300 font-bold mt-0.5">
                  {formatKidBoxingEuros(registration.paid_amount_cents)}
                </p>
              </div>
            </div>

            {/* Participants */}
            <div className="space-y-2">
              <h2 className="text-xs font-bold uppercase tracking-widest text-slate-400">
                Participants ({participants.length})
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {participants.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-lg bg-[#070c16] border border-white/10 px-3.5 py-2.5 text-xs flex items-center justify-between"
                  >
                    <span className="font-semibold text-white">
                      {p.first_name} {p.last_name}
                    </span>
                    <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-white/10 text-slate-300">
                      {p.role === "parent" ? "Parent" : "Enfant"}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Échéancier */}
            <div className="space-y-2">
              <h2 className="text-xs font-bold uppercase tracking-widest text-slate-400">
                Échéancier ({registration.installments_count}x)
              </h2>
              <div className="space-y-2">
                {installments.map((inst) => {
                  const badge =
                    INSTALLMENT_STATUS_LABELS[inst.status] || INSTALLMENT_STATUS_LABELS.pending;
                  return (
                    <div
                      key={inst.id}
                      className="rounded-lg bg-[#070c16] border border-white/10 px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <p className="font-semibold text-white">
                          Échéance {inst.installment_number}/{registration.installments_count}
                        </p>
                        <p className="text-slate-400">
                          {registration.registration_status === "approved" ||
                          registration.registration_status === "confirmed"
                            ? `Date limite : ${inst.due_date}`
                            : inst.installment_number === 1
                              ? "À la date d'approbation"
                              : `+${inst.installment_number - 1} mois après approbation`}
                          {inst.paid_at
                            ? ` · Réglée le ${new Date(inst.paid_at).toLocaleDateString("fr-FR")}`
                            : ""}
                          {inst.payment_method && METHOD_LABELS[inst.payment_method]
                            ? ` · ${METHOD_LABELS[inst.payment_method]}`
                            : ""}
                          {inst.payment_reference ? ` · Réf. ${inst.payment_reference}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-bold text-white">
                          {formatKidBoxingEuros(inst.amount_cents)}
                        </span>
                        <span
                          className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full border ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 text-xs text-slate-400">
              <span>Striking Camp — 268 avenue de la Capelette, 13010 Marseille</span>
              <Link href="/" className="text-brand-blue font-semibold hover:underline">
                Retour à l&apos;accueil
              </Link>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
