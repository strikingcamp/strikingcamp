"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Calendar,
  CheckCircle2,
  Clock,
  LogOut,
  Mail,
  MapPin,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { formatCentsToEuros } from "@/lib/supabase/event-registrations-admin";
import type {
  GuestRegistrationAccessData,
  GuestRegistrationAccessItem,
} from "@/lib/supabase/event-registrations-public";
import {
  cancelGuestEventRegistrationAction,
  cancelGuestEventRegistrationGroupAction,
  clearGuestEventAccessSessionAction,
} from "@/app/evenements/actions";

interface GuestEventRegistrationViewProps {
  accessData: GuestRegistrationAccessData | null;
  statusHint?: string | null;
}

function formatParisDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
}

export default function GuestEventRegistrationView({
  accessData,
  statusHint,
}: GuestEventRegistrationViewProps) {
  const router = useRouter();
  const [confirmTarget, setConfirmTarget] = useState<
    | { kind: "registration"; item: GuestRegistrationAccessItem }
    | { kind: "group"; groupId: string; groupReference: string; confirmedCount: number }
    | null
  >(null);
  const [reason, setReason] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );
  const lockRef = useRef(false);

  const handleConfirmCancel = async () => {
    if (!confirmTarget || lockRef.current) return;
    lockRef.current = true;
    setIsSubmitting(true);
    setFeedback(null);

    try {
      const res =
        confirmTarget.kind === "registration"
          ? await cancelGuestEventRegistrationAction(confirmTarget.item.id, reason)
          : await cancelGuestEventRegistrationGroupAction(confirmTarget.groupId, reason);

      if (!res.success) {
        setFeedback({
          type: "error",
          text: res.error || "Impossible de traiter votre demande d'annulation.",
        });
      } else {
        setFeedback({
          type: "success",
          text: res.message || "Annulation confirmée.",
        });
        setConfirmTarget(null);
        setReason("");
        router.refresh();
      }
    } catch (err) {
      setFeedback({
        type: "error",
        text: (err as Error)?.message || "Erreur inattendue lors de l'annulation.",
      });
    } finally {
      lockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleCloseSession = async () => {
    await clearGuestEventAccessSessionAction();
    router.refresh();
  };

  if (!accessData) {
    const statusMessage =
      statusHint === "expired"
        ? "Ce lien sécurisé d'accès au dossier a expiré. Contactez le club avec votre référence de dossier."
        : statusHint === "rate_limited"
          ? "Trop de tentatives récentes. Veuillez patienter quelques minutes avant de réessayer."
          : statusHint === "invalid"
            ? "Le lien d'accès utilisé est invalide ou incomplet."
            : null;

    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 space-y-6 font-sans">
        <Link
          href="/evenements"
          className="inline-flex items-center gap-1.5 text-xs font-heading font-bold uppercase tracking-wider text-brand-blue hover:text-brand-white"
        >
          <ArrowLeft size={14} /> Retour aux événements
        </Link>

        <div className="bg-[#0c1322] border border-brand-white/10 rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-3">
            <span className="p-2.5 rounded-xl bg-brand-blue/15 text-brand-blue border border-brand-blue/30">
              <ShieldCheck size={22} />
            </span>
            <div>
              <h1 className="text-xl sm:text-2xl font-heading font-bold uppercase tracking-wider text-brand-white">
                Suivi de dossier événement
              </h1>
              <p className="text-xs text-brand-white/60 mt-0.5">
                Accès sécurisé sans création de compte
              </p>
            </div>
          </div>

          {statusMessage && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs">
              <AlertCircle size={15} className="shrink-0 mt-0.5 text-red-400" />
              <span>{statusMessage}</span>
            </div>
          )}

          <div className="space-y-3 text-xs text-brand-white/75 leading-relaxed">
            <p>
              Pour protéger vos données personnelles, la consultation et l&apos;annulation
              d&apos;un dossier sans compte s&apos;effectuent exclusivement via le{" "}
              <strong className="text-brand-white">
                lien personnel sécurisé présent dans votre e-mail de confirmation
              </strong>
              .
            </p>
            <div className="p-4 rounded-xl bg-[#070c16] border border-brand-white/10 space-y-2">
              <div className="font-heading font-bold uppercase text-brand-blue text-[11px] flex items-center gap-1.5">
                <Mail size={13} /> Vous êtes membre Striking Camp ?
              </div>
              <p className="text-brand-white/70">
                Retrouvez directement toutes vos inscriptions dans votre espace membre sans avoir
                besoin de lien e-mail.
              </p>
              <Link
                href="/membre/evenements"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand-blue hover:bg-brand-white text-brand-black text-xs font-heading font-bold uppercase tracking-wider transition-colors"
              >
                Accéder à Mes événements
              </Link>
            </div>
            <p className="text-[11px] text-brand-white/50">
              Lien perdu ou délai dépassé ? Contactez le club via{" "}
              <Link href="/contact" className="text-brand-blue underline">
                la page Contact
              </Link>{" "}
              en indiquant votre référence de dossier (`DOS-...`) ou de participant (`EVT-...`).
            </p>
          </div>
        </div>
      </div>
    );
  }

  const confirmedCount = accessData.registrations.filter(
    (r) => r.booking_status === "confirmed"
  ).length;

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-6 font-sans">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/evenements"
          className="inline-flex items-center gap-1.5 text-xs font-heading font-bold uppercase tracking-wider text-brand-blue hover:text-brand-white"
        >
          <ArrowLeft size={14} /> Retour aux événements
        </Link>
        <button
          type="button"
          onClick={() => void handleCloseSession()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/70 text-xs font-semibold border border-brand-white/10"
        >
          <LogOut size={13} /> Fermer cette session de suivi
        </button>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2.5 p-3.5 rounded-xl border text-xs ${
            feedback.type === "success"
              ? "bg-[#22c55e]/10 border-[#22c55e]/35 text-[#4ade80]"
              : "bg-red-500/10 border-red-500/35 text-red-200"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
          ) : (
            <AlertCircle size={15} className="shrink-0 mt-0.5 text-red-400" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Carte événement + dossier */}
      <div className="bg-[#0c1322] border border-brand-white/15 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-brand-white/10 pb-4">
          <div className="space-y-1.5">
            {accessData.group && (
              <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-brand-blue bg-brand-blue/10 border border-brand-blue/30 px-2.5 py-0.5 rounded">
                Dossier {accessData.group.group_reference}
              </span>
            )}
            <h1 className="text-xl sm:text-2xl font-heading font-black uppercase tracking-wider text-brand-white">
              {accessData.event.title}
            </h1>
            <div className="flex flex-wrap items-center gap-4 text-xs text-brand-white/65">
              <span className="inline-flex items-center gap-1.5">
                <Calendar size={13} className="text-brand-blue" />
                {accessData.event.date_display || "Date à venir"}
              </span>
              {accessData.event.time_display && (
                <span className="inline-flex items-center gap-1.5">
                  <Clock size={13} className="text-brand-blue" />
                  {accessData.event.time_display}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <MapPin size={13} className="text-brand-blue" />
                {accessData.event.location || "268 avenue de la Capelette, 13010 Marseille"}
              </span>
            </div>
          </div>

          {accessData.group?.can_cancel_group && accessData.registrations.length > 1 && (
            <button
              type="button"
              onClick={() =>
                setConfirmTarget({
                  kind: "group",
                  groupId: accessData.group!.id,
                  groupReference: accessData.group!.group_reference,
                  confirmedCount,
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300 text-xs font-heading font-bold uppercase tracking-wider border border-red-500/35 self-start shrink-0"
            >
              <Ban size={13} /> Annuler tout le dossier
            </button>
          )}
        </div>

        {accessData.event.status === "cancelled" && (
          <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/35 text-red-200 text-xs">
            <strong>Événement annulé :</strong>{" "}
            {accessData.event.cancellation_reason ||
              "Cet événement a été annulé par le club. Si vous aviez déjà réglé en espèces, un remboursement sera traité par l'accueil du club."}
          </div>
        )}

        {accessData.group && (
          <div className="p-3.5 rounded-xl bg-[#070c16] border border-brand-white/10 text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="text-brand-white/70">
              Responsable du dossier :{" "}
              <strong className="text-brand-white">
                {accessData.group.booker_first_name} {accessData.group.booker_last_name}
              </strong>{" "}
              ({accessData.group.booker_email})
            </span>
            {accessData.event.cancellation_deadline_at && (
              <span className="text-[11px] text-brand-white/50">
                Annulation en ligne possible jusqu&apos;au{" "}
                {formatParisDateTime(accessData.event.cancellation_deadline_at)}
              </span>
            )}
          </div>
        )}

        {/* Liste des participants */}
        <div className="space-y-3">
          <h2 className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue flex items-center gap-1.5">
            <Users size={13} /> Participants ({accessData.registrations.length})
          </h2>

          {accessData.registrations.map((reg) => (
            <div
              key={reg.id}
              className={`p-4 rounded-xl border text-xs space-y-3 ${
                reg.booking_status === "cancelled"
                  ? "bg-red-500/[0.04] border-red-500/20"
                  : "bg-[#070c16] border-brand-white/10"
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-brand-white text-sm">
                      {reg.participant_first_name} {reg.participant_last_name}
                    </span>
                    <span className="font-mono text-[11px] text-brand-blue">
                      {reg.booking_reference}
                    </span>
                    {reg.booking_status === "confirmed" ? (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-[#22c55e]/15 text-[#4ade80] border border-[#22c55e]/30">
                        Confirmée
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-red-500/15 text-red-300 border border-red-500/30">
                        Annulée
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-brand-white/60 mt-1">
                    {reg.amount_cents === 0
                      ? "Gratuit"
                      : `Montant : ${formatCentsToEuros(reg.amount_cents)}`}
                    {" • "}
                    {reg.payment_status === "paid"
                      ? `Payé en espèces (${formatCentsToEuros(reg.paid_amount_cents)})`
                      : reg.payment_status === "pending"
                        ? "Paiement en attente (espèces sur place)"
                        : "Aucun règlement requis"}
                    {reg.refund_status === "to_refund"
                      ? " • Remboursement espèces à traiter par le club"
                      : reg.refund_status === "refunded"
                        ? ` • Remboursé (${formatCentsToEuros(reg.refunded_amount_cents)})`
                        : ""}
                  </div>
                </div>

                {reg.can_cancel && (
                  <button
                    type="button"
                    onClick={() => setConfirmTarget({ kind: "registration", item: reg })}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-300 text-[11px] font-heading font-bold uppercase tracking-wider border border-red-500/30 self-start sm:self-auto"
                  >
                    <Ban size={12} /> Annuler
                  </button>
                )}
              </div>

              {reg.booking_status === "cancelled" && reg.cancelled_at && (
                <p className="text-[11px] text-red-200/80 border-t border-brand-white/5 pt-2">
                  Annulée le {formatParisDateTime(reg.cancelled_at)}
                  {reg.cancellation_reason ? ` — ${reg.cancellation_reason}` : ""}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Modale de confirmation d'annulation */}
      {confirmTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-brand-black/85 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#0c1322] border border-red-500/35 rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between p-4 border-b border-brand-white/10 bg-[#070c16]">
              <h3 className="text-sm font-heading font-bold uppercase tracking-wider text-brand-white">
                {confirmTarget.kind === "registration"
                  ? "Confirmer l'annulation"
                  : "Annuler tout le dossier"}
              </h3>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setConfirmTarget(null)}
                className="p-1 text-brand-white/60 hover:text-brand-white"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <p className="text-brand-white/80 leading-relaxed">
                {confirmTarget.kind === "registration"
                  ? `Vous êtes sur le point d'annuler l'inscription de ${confirmTarget.item.participant_first_name} ${confirmTarget.item.participant_last_name} (${confirmTarget.item.booking_reference}). La place sera immédiatement libérée.`
                  : `Vous êtes sur le point d'annuler les ${confirmTarget.confirmedCount} inscription(s) confirmée(s) du dossier ${confirmTarget.groupReference}. Toutes les places seront libérées.`}
              </p>
              <p className="text-[11px] text-amber-200/85 bg-amber-500/10 border border-amber-500/25 rounded-lg p-2.5">
                Si un paiement en espèces avait déjà été encaissé par le club, votre inscription
                passera en statut « À rembourser » pour traitement à l&apos;accueil du club.
              </p>
              <div>
                <label className="block text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/75 mb-1">
                  Motif (optionnel)
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Ex: Empêchement personnel"
                  className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-red-400"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-brand-white/10">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setConfirmTarget(null)}
                  className="px-3.5 py-2 rounded-lg bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/75 text-xs font-semibold border border-brand-white/10"
                >
                  Retour
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleConfirmCancel()}
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-heading font-bold uppercase tracking-wider disabled:opacity-50"
                >
                  {isSubmitting ? "Annulation..." : "Confirmer l'annulation"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
