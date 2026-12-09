"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  ShieldAlert,
  Users,
  X,
} from "lucide-react";
import type { EventStatus } from "@/data/events";
import {
  formatCentsToEuros,
  MIN_ADMIN_REASON_LENGTH,
  validateAdminReason,
  type AdminEventGroupComputedStats,
  type AdminEventOverviewEvent,
  type AdminEventOverviewIndicators,
  type AdminEventOverviewSummary,
  type AdminEventRegistrationGroup,
  type AdminEventRegistrationItem,
} from "@/lib/supabase/event-registrations-admin";
import {
  cancelEventRegistrationGroupServerAction,
  cancelEventRegistrationServerAction,
  cancelEventServerAction,
} from "@/app/(admin)/admin/evenements/registrations-actions";

export type EventCancelTarget =
  | {
      kind: "registration";
      event: AdminEventOverviewEvent;
      registration: AdminEventRegistrationItem;
    }
  | {
      kind: "group";
      event: AdminEventOverviewEvent;
      group: AdminEventRegistrationGroup;
      groupStats: AdminEventGroupComputedStats;
      members: AdminEventRegistrationItem[];
    }
  | {
      kind: "event";
      event: AdminEventOverviewEvent;
      summary: AdminEventOverviewSummary;
      indicators: AdminEventOverviewIndicators;
      registrations: AdminEventRegistrationItem[];
    };

export function canCancelIndividualRegistration(
  reg: Pick<AdminEventRegistrationItem, "booking_status">,
  isEventCancelled: boolean
): boolean {
  return reg.booking_status === "confirmed" && !isEventCancelled;
}

export function canCancelRegistrationGroup(
  groupStats: Pick<
    AdminEventGroupComputedStats,
    "isGroupBooking" | "confirmedParticipantsCount"
  > | null,
  isEventCancelled: boolean
): boolean {
  return Boolean(
    !isEventCancelled &&
      groupStats &&
      groupStats.isGroupBooking &&
      groupStats.confirmedParticipantsCount > 0
  );
}

export function canCancelEntireEvent(
  eventStatus: EventStatus,
  cancelledAt?: string | null
): boolean {
  return eventStatus !== "cancelled" && !cancelledAt;
}

export function doesEventTitleMatchConfirmation(
  typedTitle: string,
  actualTitle: string
): boolean {
  const expected = actualTitle.trim();
  return expected.length > 0 && typedTitle.trim() === expected;
}

function getTariffLabel(reg: AdminEventRegistrationItem): string {
  if (reg.applied_tariff_tier === "member") {
    return reg.applied_plan_code
      ? `Tarif membre (${reg.applied_plan_code})`
      : "Tarif membre";
  }
  if (reg.applied_tariff_tier === "free") return "Gratuit";
  return "Tarif externe";
}

export interface EventCancelConfirmModalProps {
  target: EventCancelTarget;
  onClose: () => void;
  onCompleted: (result: { message: string; toRefundCount: number; kind: EventCancelTarget["kind"] }) => Promise<void>;
}

export default function EventCancelConfirmModal({
  target,
  onClose,
  onCompleted,
}: EventCancelConfirmModalProps) {
  const [reason, setReason] = useState("");
  const [explicitChecked, setExplicitChecked] = useState(false);
  const [typedEventTitle, setTypedEventTitle] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  // Calcul strictement informatif à partir des lignes Supabase déjà chargées
  // (aucun montant n'est envoyé à la RPC ; PostgreSQL applique les règles finales)
  const groupRefundPreviewCents = useMemo(() => {
    if (target.kind !== "group") return 0;
    return target.members
      .filter((m) => m.booking_status === "confirmed" && m.payment_status === "paid")
      .reduce((acc, m) => acc + m.paid_amount_cents, 0);
  }, [target]);

  const eventRefundPreviewCents = useMemo(() => {
    if (target.kind !== "event") return 0;
    const confirmedPaidCents = target.registrations
      .filter((r) => r.booking_status === "confirmed" && r.payment_status === "paid")
      .reduce((acc, r) => acc + r.paid_amount_cents, 0);
    return confirmedPaidCents + target.summary.to_refund_cents;
  }, [target]);

  const titleMatches =
    target.kind === "event"
      ? doesEventTitleMatchConfirmation(typedEventTitle, target.event.title)
      : true;

  const canSubmit =
    reason.trim().length >= MIN_ADMIN_REASON_LENGTH &&
    (target.kind === "registration" ||
      (target.kind === "group" && explicitChecked) ||
      (target.kind === "event" && explicitChecked && titleMatches));

  const modalTitle =
    target.kind === "registration"
      ? "Annuler l'inscription individuelle"
      : target.kind === "group"
        ? "Annuler tout le dossier de groupe"
        : "Annuler définitivement cet événement";

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;

    setErrorMessage(null);

    const reasonCheck = validateAdminReason(reason, "Le motif d'annulation");
    if (!reasonCheck.ok) {
      setErrorMessage(reasonCheck.error);
      return;
    }

    if (target.kind === "group" && !explicitChecked) {
      setErrorMessage(
        "Veuillez confirmer que vous souhaitez annuler tous les participants encore actifs de ce dossier."
      );
      return;
    }

    if (target.kind === "event") {
      if (!explicitChecked) {
        setErrorMessage(
          "Veuillez cocher la case confirmant le caractère irréversible de l'annulation de l'événement."
        );
        return;
      }
      if (!doesEventTitleMatchConfirmation(typedEventTitle, target.event.title)) {
        setErrorMessage(
          "Veuillez saisir le nom exact de l'événement pour confirmer son annulation définitive."
        );
        return;
      }
    }

    submitLockRef.current = true;
    setIsSubmitting(true);

    try {
      if (target.kind === "registration") {
        const res = await cancelEventRegistrationServerAction(
          target.registration.id,
          reasonCheck.reason
        );
        if (!res.success || !res.data) {
          setErrorMessage(res.error || "Impossible d'annuler cette inscription.");
          submitLockRef.current = false;
          setIsSubmitting(false);
          return;
        }
        await onCompleted({
          message: res.message || "Inscription annulée et place libérée.",
          toRefundCount: res.data.refund_status === "to_refund" ? 1 : 0,
          kind: "registration",
        });
        onClose();
        return;
      }

      if (target.kind === "group") {
        const res = await cancelEventRegistrationGroupServerAction(
          target.group.id,
          reasonCheck.reason
        );
        if (!res.success || !res.data) {
          setErrorMessage(res.error || "Impossible d'annuler ce dossier de groupe.");
          submitLockRef.current = false;
          setIsSubmitting(false);
          return;
        }
        await onCompleted({
          message:
            res.message ||
            `${res.data.cancelled_count} inscription(s) du dossier annulée(s).`,
          toRefundCount: res.data.to_refund_count,
          kind: "group",
        });
        onClose();
        return;
      }

      const res = await cancelEventServerAction(target.event.id, reasonCheck.reason);
      if (!res.success || !res.data) {
        setErrorMessage(res.error || "Impossible d'annuler définitivement cet événement.");
        submitLockRef.current = false;
        setIsSubmitting(false);
        return;
      }
      await onCompleted({
        message:
          res.message ||
          `Événement annulé définitivement (${res.data.cancelled_registrations_count} inscription(s) annulée(s)).`,
        toRefundCount: res.data.to_refund_count,
        kind: "event",
      });
      onClose();
    } catch (err) {
      setErrorMessage((err as Error)?.message || "Erreur inattendue lors de l'annulation.");
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-brand-black/85 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-confirm-modal-title"
    >
      <div
        className={`bg-[#0c1322] border rounded-2xl w-full shadow-2xl overflow-hidden my-6 ${
          target.kind === "event"
            ? "max-w-2xl border-red-500/50"
            : "max-w-xl border-red-500/35"
        }`}
      >
        {/* En-tête */}
        <div className="flex items-center justify-between gap-3 p-5 border-b border-brand-white/10 bg-[#070c16]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="p-2 rounded-lg bg-red-500/15 text-red-400 border border-red-500/30 shrink-0">
              {target.kind === "event" ? <ShieldAlert size={18} /> : <Ban size={17} />}
            </span>
            <div className="min-w-0">
              <h3
                id="cancel-confirm-modal-title"
                className="text-base font-heading font-bold uppercase tracking-wider text-brand-white"
              >
                {modalTitle}
              </h3>
              {target.kind === "event" && (
                <p className="text-[11px] text-red-300 mt-0.5">
                  Opération irréversible — aucun retour arrière possible.
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Fermer la modale d'annulation"
            className="p-1.5 rounded-lg text-brand-white/60 hover:text-brand-white hover:bg-brand-white/10 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {errorMessage && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-xs">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* ── CAS 1 : ANNULATION INDIVIDUELLE ── */}
          {target.kind === "registration" && (
            <div className="bg-[#070c16] border border-brand-white/10 rounded-xl p-4 space-y-3 text-xs">
              <div className="pb-2 border-b border-brand-white/5">
                <div className="font-semibold text-brand-white text-sm">
                  {target.registration.participant_first_name}{" "}
                  {target.registration.participant_last_name}
                </div>
                <div className="text-[11px] text-brand-white/60 mt-0.5">
                  <span className="font-mono text-brand-blue">
                    {target.registration.booking_reference}
                  </span>
                  {" • "}
                  <span className="font-mono">{target.registration.group_reference}</span>
                  {" • "}
                  <span>{target.event.title}</span>
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-2.5">
                <div>
                  <dt className="text-[10px] uppercase text-brand-white/45">Tarif appliqué</dt>
                  <dd className="text-brand-white font-semibold mt-0.5">
                    {getTariffLabel(target.registration)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase text-brand-white/45">Montant payé</dt>
                  <dd className="text-brand-white font-heading font-bold text-sm mt-0.5">
                    {formatCentsToEuros(target.registration.paid_amount_cents)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase text-brand-white/45">Statut paiement</dt>
                  <dd className="text-brand-white/85 mt-0.5">
                    {target.registration.payment_status === "paid"
                      ? "Payé (espèces)"
                      : target.registration.payment_status === "pending"
                        ? "En attente"
                        : "Non applicable (gratuit)"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase text-brand-white/45">
                    Statut remboursement
                  </dt>
                  <dd className="text-brand-white/85 mt-0.5">
                    {target.registration.refund_status === "to_refund"
                      ? "À rembourser"
                      : target.registration.refund_status === "refunded"
                        ? "Remboursé"
                        : "Aucun"}
                  </dd>
                </div>
              </dl>

              <div className="pt-2 border-t border-brand-white/5 text-[11px] text-brand-white/70 space-y-1">
                <p>• L&apos;inscription est conservée dans l&apos;historique (aucune suppression physique) et libère 1 place.</p>
                {target.registration.payment_status === "paid" ? (
                  <p className="text-orange-300">
                    • Un paiement a déjà été encaissé : cette inscription passera au statut « À rembourser » (le remboursement espèces devra être enregistré séparément).
                  </p>
                ) : (
                  <p>• Aucun paiement encaissé : aucun remboursement ne sera généré.</p>
                )}
              </div>
            </div>
          )}

          {/* ── CAS 2 : ANNULATION COMPLÈTE D'UN DOSSIER DE GROUPE ── */}
          {target.kind === "group" && (
            <div className="bg-[#070c16] border border-brand-white/10 rounded-xl p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-brand-white/5">
                <div>
                  <span className="font-mono font-bold text-brand-blue text-sm">
                    {target.group.group_reference}
                  </span>
                  <div className="text-[11px] text-brand-white/65 mt-0.5">
                    Responsable :{" "}
                    <strong className="text-brand-white">
                      {target.group.booker_first_name} {target.group.booker_last_name}
                    </strong>{" "}
                    ({target.group.booker_email})
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-purple-500/20 text-purple-200 border border-purple-500/35">
                  <Users size={11} /> {target.groupStats.totalParticipantsCount} participants
                </span>
              </div>

              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <dt className="text-[10px] uppercase text-brand-white/45">Total participants</dt>
                  <dd className="font-heading font-bold text-sm text-brand-white mt-0.5">
                    {target.groupStats.totalParticipantsCount}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase text-brand-white/45">Confirmés actifs</dt>
                  <dd className="font-heading font-bold text-sm text-red-300 mt-0.5">
                    {target.groupStats.confirmedParticipantsCount}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase text-brand-white/45">Total encaissé</dt>
                  <dd className="font-heading font-bold text-sm text-[#4ade80] mt-0.5">
                    {formatCentsToEuros(target.groupStats.paidCents)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase text-brand-white/45">
                    Passera à rembourser
                  </dt>
                  <dd className="font-heading font-bold text-sm text-orange-300 mt-0.5">
                    {formatCentsToEuros(groupRefundPreviewCents)}
                  </dd>
                </div>
              </dl>

              {/* Liste des participants du dossier */}
              <div className="space-y-1.5 pt-2 border-t border-brand-white/5">
                <span className="block text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/50">
                  Participants du dossier
                </span>
                <div className="space-y-1 max-h-40 overflow-y-auto">
                  {target.members.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#0c1322] border border-brand-white/10 text-[11px]"
                    >
                      <span className="text-brand-white font-medium">
                        {m.participant_first_name} {m.participant_last_name}{" "}
                        <span className="font-mono text-[10px] text-brand-blue ml-1">
                          {m.booking_reference}
                        </span>
                      </span>
                      <span className="text-brand-white/65 shrink-0">
                        {m.booking_status === "confirmed" ? "Confirmé → sera annulé" : "Déjà annulé"}
                        {m.payment_status === "paid"
                          ? ` • Payé (${formatCentsToEuros(m.paid_amount_cents)})`
                          : ""}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-brand-white/5 text-[11px] text-brand-white/70 space-y-1">
                <p>• Traitement atomique PostgreSQL : tous les participants encore confirmés du dossier seront annulés et leurs places libérées.</p>
                <p>• Les paiements déjà encaissés passeront en « À rembourser » sans exécuter de remboursement automatique.</p>
              </div>
            </div>
          )}

          {/* ── CAS 3 : ANNULATION GLOBALE IRRÉVERSIBLE D'UN ÉVÉNEMENT ── */}
          {target.kind === "event" && (
            <div className="space-y-3 text-xs">
              <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/35 text-red-200 flex items-start gap-2.5">
                <AlertTriangle size={16} className="shrink-0 mt-0.5 text-red-400" />
                <div className="space-y-1">
                  <p className="font-heading font-bold uppercase tracking-wider text-red-300">
                    Attention — Action irréversible
                  </p>
                  <p className="text-[11px] leading-relaxed text-red-100/90">
                    L&apos;événement passera définitivement au statut <strong>Annulé</strong>, ne
                    pourra jamais être réactivé ni republié, et toutes les inscriptions confirmées
                    seront annulées. Les paiements déjà encaissés passeront en « À rembourser »
                    dans l&apos;onglet Remboursements (aucun remboursement automatique).
                  </p>
                </div>
              </div>

              <div className="bg-[#070c16] border border-brand-white/10 rounded-xl p-4 space-y-3">
                <div className="pb-2 border-b border-brand-white/5">
                  <div className="font-heading font-bold uppercase text-sm text-brand-white">
                    {target.event.title}
                  </div>
                  <div className="text-[11px] text-brand-white/60 mt-0.5">
                    {target.event.date_display || "Date non affichée"}
                    {target.event.time_display ? ` • ${target.event.time_display}` : ""}
                  </div>
                </div>

                <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <dt className="text-[10px] uppercase text-brand-white/45">Total dossiers</dt>
                    <dd className="font-heading font-bold text-sm text-brand-white mt-0.5">
                      {target.indicators.totalGroupsCount}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase text-brand-white/45">
                      Confirmés concernés
                    </dt>
                    <dd className="font-heading font-bold text-sm text-red-300 mt-0.5">
                      {target.summary.confirmed_count}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase text-brand-white/45">Déjà annulés</dt>
                    <dd className="font-heading font-bold text-sm text-brand-white/75 mt-0.5">
                      {target.summary.cancelled_count}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase text-brand-white/45">
                      Montant total encaissé
                    </dt>
                    <dd className="font-heading font-bold text-sm text-[#4ade80] mt-0.5">
                      {formatCentsToEuros(target.summary.collected_cents)}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-[10px] uppercase text-brand-white/45">
                      Montant total susceptible d&apos;être à rembourser
                    </dt>
                    <dd className="font-heading font-bold text-sm text-orange-300 mt-0.5">
                      {formatCentsToEuros(eventRefundPreviewCents)}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          )}

          {/* Motif obligatoire (commun aux 3 niveaux) */}
          <div>
            <label
              htmlFor="cancel-modal-reason"
              className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
            >
              Motif d&apos;annulation obligatoire <span className="text-red-400">*</span>
            </label>
            <textarea
              id="cancel-modal-reason"
              rows={2}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                target.kind === "registration"
                  ? "Ex: Désistement du participant communiqué par téléphone"
                  : target.kind === "group"
                    ? "Ex: Annulation complète du dossier demandée par le responsable"
                    : "Ex: Indisponibilité de la salle / report impossible"
              }
              className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg p-3 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-red-400"
            />
            <p className="text-[10px] text-brand-white/45 mt-1">
              Minimum {MIN_ADMIN_REASON_LENGTH} caractères requis et conservé dans l&apos;historique.
            </p>
          </div>

          {/* Confirmation explicite pour groupe et événement */}
          {(target.kind === "group" || target.kind === "event") && (
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-red-500/[0.06] border border-red-500/25 cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={explicitChecked}
                onChange={(e) => setExplicitChecked(e.target.checked)}
                className="mt-0.5 rounded border-red-400/40 text-red-500 focus:ring-red-500"
              />
              <span className="text-brand-white/85 leading-relaxed">
                {target.kind === "group"
                  ? `Je confirme l'annulation atomique de tous les participants encore actifs (${target.groupStats.confirmedParticipantsCount}) du dossier ${target.group.group_reference}.`
                  : "Je confirme vouloir annuler définitivement cet événement. Je comprends que cette action est irréversible et que les remboursements espèces resteront à traiter manuellement."}
              </span>
            </label>
          )}

          {/* Saisie du nom exact de l'événement (niveau 3 uniquement) */}
          {target.kind === "event" && (
            <div>
              <label
                htmlFor="cancel-event-title-confirm"
                className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
              >
                Saisissez le nom exact de l&apos;événement pour confirmer{" "}
                <span className="text-red-400">*</span>
              </label>
              <p className="text-[11px] text-brand-white/55 mb-1.5">
                Nom attendu :{" "}
                <code className="px-1.5 py-0.5 rounded bg-[#070c16] border border-brand-white/10 text-brand-white select-all">
                  {target.event.title}
                </code>
              </p>
              <input
                id="cancel-event-title-confirm"
                type="text"
                value={typedEventTitle}
                onChange={(e) => setTypedEventTitle(e.target.value)}
                placeholder="Recopiez exactement le titre de l'événement"
                className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-red-400"
              />
            </div>
          )}

          {/* Boutons */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-brand-white/10">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/75 text-xs font-semibold border border-brand-white/10"
            >
              Fermer
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !canSubmit}
              className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-heading font-bold uppercase tracking-wider shadow-lg shadow-red-600/25 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {isSubmitting
                ? "Annulation en cours..."
                : target.kind === "registration"
                  ? "Confirmer l'annulation"
                  : target.kind === "group"
                    ? "Annuler tout le dossier"
                    : "Annuler définitivement cet événement"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
