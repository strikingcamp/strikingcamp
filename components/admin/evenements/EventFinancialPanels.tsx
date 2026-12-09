"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  Clock,
  History,
  Lock,
  RotateCcw,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  formatCentsToEuros,
  getRegistrationRemainingCents,
  MIN_ADMIN_REASON_LENGTH,
  validateAdminReason,
  type AdminEventCashRefundItem,
  type AdminEventPaymentHistoryItem,
  type AdminEventRegistrationItem,
} from "@/lib/supabase/event-registrations-admin";
import {
  recordEventCashPaymentServerAction,
  recordEventCashRefundServerAction,
} from "@/app/(admin)/admin/evenements/registrations-actions";

export type FinancialActionKind =
  | "record_cash_payment"
  | "revert_to_pending"
  | "record_cash_refund";

export interface AllowedFinancialActions {
  canRecordCashPayment: boolean;
  canRevertToPending: boolean;
  canRecordCashRefund: boolean;
}

/**
 * Détermine les actions financières pertinentes à afficher côté interface.
 * Ces règles d'affichage ne remplacent jamais les contrôles de la RPC PostgreSQL,
 * qui reste l'autorité finale.
 */
export function getAllowedFinancialActions(
  reg: Pick<
    AdminEventRegistrationItem,
    "booking_status" | "payment_status" | "amount_cents" | "paid_amount_cents" | "refund_status"
  >,
  isEventCancelled = false
): AllowedFinancialActions {
  const canRecordCashPayment =
    !isEventCancelled &&
    reg.booking_status === "confirmed" &&
    reg.payment_status === "pending" &&
    reg.amount_cents > 0;

  const canRevertToPending =
    !isEventCancelled &&
    reg.booking_status === "confirmed" &&
    reg.payment_status === "paid" &&
    reg.amount_cents > 0 &&
    reg.refund_status === "none";

  // Les remboursements espèces en attente restent strictement autorisés
  // y compris lorsque l'événement est annulé.
  const canRecordCashRefund =
    reg.booking_status === "cancelled" &&
    reg.payment_status === "paid" &&
    reg.paid_amount_cents > 0 &&
    reg.refund_status === "to_refund";

  return {
    canRecordCashPayment,
    canRevertToPending,
    canRecordCashRefund,
  };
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

export function getPaymentHistoryVisualMeta(
  action: AdminEventPaymentHistoryItem["action"]
): {
  label: string;
  badgeClass: string;
} {
  switch (action) {
    case "marked_paid":
      return {
        label: "Paiement espèces",
        badgeClass: "bg-[#22c55e]/15 text-[#4ade80] border-[#22c55e]/30",
      };
    case "reverted_pending":
      return {
        label: "Correction paiement",
        badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/30",
      };
    case "cash_refund_recorded":
      return {
        label: "Remboursement espèces",
        badgeClass: "bg-brand-blue/15 text-brand-blue border-brand-blue/30",
      };
    case "tariff_adjusted":
      return {
        label: "Ajustement tarifaire",
        badgeClass: "bg-brand-white/10 text-brand-white/75 border-brand-white/15",
      };
  }
}

function getTariffLabel(reg: AdminEventRegistrationItem): string {
  if (reg.applied_tariff_tier === "member") {
    return reg.applied_plan_code
      ? `Tarif membre (${reg.applied_plan_code})`
      : "Tarif membre";
  }
  if (reg.applied_tariff_tier === "free") {
    return "Gratuit";
  }
  return "Tarif externe";
}

// ─────────────────────────────────────────────────────────────────────────────
// MODALE DE CONFIRMATION DES OPÉRATIONS FINANCIÈRES (PAIEMENT / CORRECTION / REMBOURSEMENT)
// ─────────────────────────────────────────────────────────────────────────────

export interface EventFinancialActionModalProps {
  registration: AdminEventRegistrationItem;
  action: FinancialActionKind;
  isEventCancelled?: boolean;
  onClose: () => void;
  onSuccess: (message: string) => Promise<void>;
}

export function EventFinancialActionModal({
  registration,
  action,
  isEventCancelled = false,
  onClose,
  onSuccess,
}: EventFinancialActionModalProps) {
  const [reason, setReason] = useState<string>(() =>
    action === "record_cash_payment" ? "Encaissement espèces à l'accueil" : ""
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const allowed = getAllowedFinancialActions(registration, isEventCancelled);
  const remainingCents = getRegistrationRemainingCents(registration);

  const isActionEligible =
    (action === "record_cash_payment" && allowed.canRecordCashPayment) ||
    (action === "revert_to_pending" && allowed.canRevertToPending) ||
    (action === "record_cash_refund" && allowed.canRecordCashRefund);

  const modalTitle =
    action === "record_cash_payment"
      ? "Enregistrer un paiement en espèces"
      : action === "revert_to_pending"
        ? "Corriger un paiement (Payé → En attente)"
        : "Enregistrer un remboursement intégral en espèces";

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;

    setErrorMessage(null);

    const reasonLabel =
      action === "record_cash_payment"
        ? "Le motif d'encaissement"
        : action === "revert_to_pending"
          ? "Le motif de correction"
          : "Le motif de remboursement";

    const reasonCheck = validateAdminReason(reason, reasonLabel);
    if (!reasonCheck.ok) {
      setErrorMessage(reasonCheck.error);
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);

    try {
      if (action === "record_cash_payment") {
        const res = await recordEventCashPaymentServerAction(
          registration.id,
          "paid",
          reasonCheck.reason
        );
        if (!res.success) {
          setErrorMessage(res.error || "Impossible d'enregistrer ce paiement en espèces.");
          submitLockRef.current = false;
          setIsSubmitting(false);
          return;
        }
        await onSuccess(res.message || "Paiement en espèces intégral enregistré.");
        onClose();
        return;
      }

      if (action === "revert_to_pending") {
        const res = await recordEventCashPaymentServerAction(
          registration.id,
          "pending",
          reasonCheck.reason
        );
        if (!res.success) {
          setErrorMessage(res.error || "Impossible de corriger ce paiement.");
          submitLockRef.current = false;
          setIsSubmitting(false);
          return;
        }
        await onSuccess(res.message || "Paiement repassé en attente et tracé dans l'historique.");
        onClose();
        return;
      }

      const res = await recordEventCashRefundServerAction(registration.id, reasonCheck.reason);
      if (!res.success) {
        setErrorMessage(res.error || "Impossible d'enregistrer ce remboursement en espèces.");
        submitLockRef.current = false;
        setIsSubmitting(false);
        return;
      }
      await onSuccess(res.message || "Remboursement intégral en espèces enregistré.");
      onClose();
    } catch (err) {
      setErrorMessage((err as Error)?.message || "Erreur inattendue lors de l'opération.");
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-brand-black/85 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="financial-action-modal-title"
    >
      <div
        className={`bg-[#0c1322] border rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden my-6 ${
          action === "record_cash_payment"
            ? "border-[#22c55e]/35"
            : action === "revert_to_pending"
              ? "border-amber-500/35"
              : "border-brand-blue/40"
        }`}
      >
        {/* En-tête */}
        <div className="flex items-center justify-between gap-3 p-5 border-b border-brand-white/10 bg-[#070c16]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`p-2 rounded-lg border shrink-0 ${
                action === "record_cash_payment"
                  ? "bg-[#22c55e]/10 text-[#4ade80] border-[#22c55e]/30"
                  : action === "revert_to_pending"
                    ? "bg-amber-500/10 text-amber-300 border-amber-500/30"
                    : "bg-brand-blue/10 text-brand-blue border-brand-blue/30"
              }`}
            >
              {action === "revert_to_pending" ? <RotateCcw size={17} /> : <Banknote size={17} />}
            </span>
            <h3
              id="financial-action-modal-title"
              className="text-base font-heading font-bold uppercase tracking-wider text-brand-white"
            >
              {modalTitle}
            </h3>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Fermer la modale financière"
            className="p-1.5 rounded-lg text-brand-white/60 hover:text-brand-white hover:bg-brand-white/10 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-5 space-y-4">
          {errorMessage && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-xs">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {!isActionEligible && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
              <Lock size={14} className="shrink-0 mt-0.5" />
              <span>
                Les conditions métier actuelles de cette inscription ne permettent pas cette
                opération.
              </span>
            </div>
          )}

          {/* Récapitulatif lecture seule (source Supabase) */}
          <div className="bg-[#070c16] border border-brand-white/10 rounded-xl p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-brand-white/5">
              <div>
                <div className="font-semibold text-brand-white">
                  {registration.participant_first_name} {registration.participant_last_name}
                </div>
                <div className="text-[11px] text-brand-white/55 mt-0.5">
                  <span className="font-mono text-brand-blue">{registration.booking_reference}</span>
                  {" • "}
                  <span className="font-mono">{registration.group_reference}</span>
                </div>
              </div>
              <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-brand-white/5 text-brand-white/70 border border-brand-white/10">
                {getTariffLabel(registration)}
              </span>
            </div>

            {action === "record_cash_payment" && (
              <dl className="grid grid-cols-2 gap-2.5">
                <div>
                  <dt className="text-[10px] uppercase text-brand-white/45">Montant attendu</dt>
                  <dd className="font-heading font-bold text-sm text-brand-white mt-0.5">
                    {formatCentsToEuros(registration.amount_cents)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase text-brand-white/45">Montant restant dû</dt>
                  <dd className="font-heading font-bold text-sm text-[#4ade80] mt-0.5">
                    {formatCentsToEuros(remainingCents)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase text-brand-white/45">Statut actuel</dt>
                  <dd className="text-amber-300 font-semibold mt-0.5">En attente (espèces)</dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase text-brand-white/45">Mode de règlement</dt>
                  <dd className="text-brand-white font-semibold mt-0.5">Espèces intégral (V1)</dd>
                </div>
              </dl>
            )}

            {action === "revert_to_pending" && (
              <dl className="grid grid-cols-2 gap-2.5">
                <div>
                  <dt className="text-[10px] uppercase text-brand-white/45">Montant attendu</dt>
                  <dd className="font-heading font-bold text-sm text-brand-white mt-0.5">
                    {formatCentsToEuros(registration.amount_cents)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase text-brand-white/45">
                    Paiement enregistré
                  </dt>
                  <dd className="font-heading font-bold text-sm text-[#4ade80] mt-0.5">
                    {formatCentsToEuros(registration.paid_amount_cents)}
                  </dd>
                </div>
                <div className="col-span-2 pt-1.5 border-t border-brand-white/5">
                  <dt className="text-[10px] uppercase text-brand-white/45">
                    Changement de statut demandé
                  </dt>
                  <dd className="text-amber-300 font-semibold mt-0.5">
                    Payé (espèces) → En attente de paiement (tracé dans l&apos;historique immuable)
                  </dd>
                </div>
              </dl>
            )}

            {action === "record_cash_refund" && (
              <dl className="grid grid-cols-2 gap-2.5">
                <div>
                  <dt className="text-[10px] uppercase text-brand-white/45">
                    Montant initial payé
                  </dt>
                  <dd className="font-heading font-bold text-sm text-brand-white mt-0.5">
                    {formatCentsToEuros(registration.paid_amount_cents)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase text-brand-white/45">
                    Montant intégral à rembourser
                  </dt>
                  <dd className="font-heading font-bold text-sm text-brand-blue mt-0.5">
                    {formatCentsToEuros(registration.paid_amount_cents)} (fixé par Supabase)
                  </dd>
                </div>
                <div className="col-span-2 pt-1.5 border-t border-brand-white/5 text-[11px] text-brand-white/70">
                  Remboursement intégral en espèces uniquement (aucun montant libre ni remboursement
                  partiel). L&apos;historique du paiement initial reste intégralement conservé.
                </div>
              </dl>
            )}
          </div>

          {/* Motif obligatoire (exigé par les RPC financières) */}
          <div>
            <label
              htmlFor="financial-action-reason"
              className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
            >
              {action === "record_cash_payment"
                ? "Motif d'encaissement espèces"
                : action === "revert_to_pending"
                  ? "Motif de correction obligatoire"
                  : "Motif du remboursement obligatoire"}{" "}
              <span className="text-brand-blue">*</span>
            </label>
            <textarea
              id="financial-action-reason"
              rows={2}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                action === "record_cash_payment"
                  ? "Ex: Encaissement espèces à l'accueil"
                  : action === "revert_to_pending"
                    ? "Ex: Erreur de ligne lors du pointage espèces"
                    : "Ex: Remboursement espèces remis en main propre suite à annulation"
              }
              className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg p-3 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
            />
            <p className="text-[10px] text-brand-white/45 mt-1">
              Minimum {MIN_ADMIN_REASON_LENGTH} caractères. Conservé de manière immuable dans le
              journal financier.
            </p>
          </div>

          {/* Récapitulatif explicite de confirmation avant action */}
          {reason.trim().length >= MIN_ADMIN_REASON_LENGTH && (
            <div className="p-3 rounded-lg bg-brand-white/[0.03] border border-brand-white/10 text-[11px] text-brand-white/75 flex items-start gap-2">
              <ShieldCheck size={14} className="text-brand-blue shrink-0 mt-0.5" />
              <span>
                Motif enregistré : <strong className="text-brand-white">« {reason.trim()} »</strong>
              </span>
            </div>
          )}

          {/* Boutons d'action */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-brand-white/10">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/75 text-xs font-semibold border border-brand-white/10"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !isActionEligible}
              className={`px-4 py-2 rounded-lg text-xs font-heading font-bold uppercase tracking-wider transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                action === "record_cash_payment"
                  ? "bg-[#22c55e] hover:bg-[#4ade80] text-brand-black"
                  : action === "revert_to_pending"
                    ? "bg-amber-400 hover:bg-amber-300 text-brand-black"
                    : "bg-brand-blue hover:bg-brand-white text-brand-black"
              }`}
            >
              {isSubmitting
                ? "Traitement..."
                : action === "record_cash_payment"
                  ? "Confirmer le paiement espèces"
                  : action === "revert_to_pending"
                    ? "Confirmer la correction"
                    : "Confirmer le remboursement espèces"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// PANNEAUX FINANCIERS (ONGLET PAIEMENTS & HISTORIQUE + ONGLET REMBOURSEMENTS)
// ─────────────────────────────────────────────────────────────────────────────

export interface EventFinancialPanelsProps {
  mode: "payments" | "refunds";
  registrations: AdminEventRegistrationItem[];
  paymentHistory: AdminEventPaymentHistoryItem[];
  cashRefunds: AdminEventCashRefundItem[];
  isEventCancelled?: boolean;
  onFinancialAction: (
    registration: AdminEventRegistrationItem,
    action: FinancialActionKind
  ) => void;
  onSelectRegistration: (registration: AdminEventRegistrationItem) => void;
}

export default function EventFinancialPanels({
  mode,
  registrations,
  paymentHistory,
  cashRefunds,
  isEventCancelled = false,
  onFinancialAction,
  onSelectRegistration,
}: EventFinancialPanelsProps) {
  const registrationsById = useMemo(() => {
    const map: Record<string, AdminEventRegistrationItem> = {};
    for (const r of registrations) {
      map[r.id] = r;
    }
    return map;
  }, [registrations]);

  const pendingPayments = useMemo(
    () =>
      registrations.filter(
        (r) => getAllowedFinancialActions(r, isEventCancelled).canRecordCashPayment
      ),
    [registrations, isEventCancelled]
  );

  const recordedPayments = useMemo(
    () => registrations.filter((r) => r.payment_status === "paid"),
    [registrations]
  );

  const toRefundRegistrations = useMemo(
    () =>
      registrations.filter(
        (r) => getAllowedFinancialActions(r, isEventCancelled).canRecordCashRefund
      ),
    [registrations, isEventCancelled]
  );

  if (mode === "refunds") {
    return (
      <div className="space-y-5">
        {/* File prioritaire : remboursements espèces à traiter */}
        <div className="bg-[#0c1322] border border-orange-500/25 rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-orange-500/[0.06] border-b border-orange-500/20 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-heading font-bold uppercase tracking-wider text-orange-300">
                Remboursements espèces en attente ({toRefundRegistrations.length})
              </h3>
              <p className="text-[11px] text-brand-white/55 mt-0.5">
                Inscriptions annulées ayant déjà été encaissées en espèces (remboursement intégral uniquement).
              </p>
            </div>
          </div>

          {toRefundRegistrations.length === 0 ? (
            <div className="p-6 text-center text-xs text-brand-white/50">
              Aucun remboursement espèces en attente pour cet événement.
            </div>
          ) : (
            <div className="divide-y divide-brand-white/5">
              {toRefundRegistrations.map((reg) => (
                <div
                  key={reg.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs hover:bg-brand-white/[0.02]"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectRegistration(reg)}
                        className="font-semibold text-brand-white hover:text-brand-blue transition-colors"
                      >
                        {reg.participant_first_name} {reg.participant_last_name}
                      </button>
                      <span className="font-mono text-[11px] text-brand-blue">
                        {reg.booking_reference}
                      </span>
                      <span className="font-mono text-[10px] text-brand-white/50">
                        {reg.group_reference}
                      </span>
                    </div>
                    <div className="text-[11px] text-brand-white/60">
                      Annulée le {formatParisDateTime(reg.cancelled_at)}
                      {reg.cancellation_reason ? ` • Motif : ${reg.cancellation_reason}` : ""}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-start sm:self-auto">
                    <div className="text-right">
                      <span className="block text-[10px] uppercase text-orange-300/80">
                        À rembourser (intégral)
                      </span>
                      <strong className="font-heading font-bold text-sm text-brand-white">
                        {formatCentsToEuros(reg.paid_amount_cents)}
                      </strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => onFinancialAction(reg, "record_cash_refund")}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-brand-blue hover:bg-brand-white text-brand-black text-[11px] font-heading font-bold uppercase tracking-wider transition-colors"
                    >
                      <Banknote size={13} /> Rembourser en espèces
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Historique immuable : event_cash_refunds */}
        <div className="bg-[#0c1322] border border-brand-white/10 rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-[#070c16] border-b border-brand-white/10 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue flex items-center gap-1.5">
                <History size={13} /> Historique des remboursements espèces ({cashRefunds.length})
              </h3>
              <p className="text-[11px] text-brand-white/50 mt-0.5">
                Source de vérité immuable (`event_cash_refunds`) — consultation en lecture seule.
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-[10px] text-brand-white/45">
              <Lock size={10} /> Immuable
            </span>
          </div>

          {cashRefunds.length === 0 ? (
            <div className="p-6 text-center text-xs text-brand-white/50">
              Aucun remboursement espèces enregistré pour cet événement.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-xs">
                <thead className="bg-[#070c16]/60 text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/50">
                  <tr>
                    <th className="px-3.5 py-2.5 text-left">Date</th>
                    <th className="px-3.5 py-2.5 text-left">Participant</th>
                    <th className="px-3.5 py-2.5 text-left">Méthode</th>
                    <th className="px-3.5 py-2.5 text-left">Montant remboursé</th>
                    <th className="px-3.5 py-2.5 text-left">Motif</th>
                    <th className="px-3.5 py-2.5 text-left">Admin responsable</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-brand-white/5">
                  {cashRefunds.map((rf) => {
                    const reg = registrationsById[rf.registration_id];
                    return (
                      <tr key={rf.id} className="hover:bg-brand-white/[0.02]">
                        <td className="px-3.5 py-2.5 whitespace-nowrap text-brand-white/75">
                          {formatParisDateTime(rf.refunded_at)}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          {reg ? (
                            <button
                              type="button"
                              onClick={() => onSelectRegistration(reg)}
                              className="text-left hover:text-brand-blue transition-colors"
                            >
                              <div className="font-semibold text-brand-white">
                                {reg.participant_first_name} {reg.participant_last_name}
                              </div>
                              <div className="font-mono text-[10px] text-brand-blue">
                                {reg.booking_reference}
                              </div>
                            </button>
                          ) : (
                            <span className="font-mono text-[10px] text-brand-white/55">
                              {rf.registration_id}
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-brand-blue/15 text-brand-blue border border-brand-blue/30">
                            Espèces
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap font-heading font-bold text-brand-white">
                          {formatCentsToEuros(rf.refund_amount_cents)}
                        </td>
                        <td className="px-3.5 py-2.5 text-brand-white/80 max-w-xs">
                          {rf.reason}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap font-mono text-[10px] text-brand-white/50">
                          {rf.recorded_by}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── MODE "payments" : Règlements en attente + Paiements enregistrés + Journal immuable ──
  return (
    <div className="space-y-5">
      {isEventCancelled && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs">
          <Lock size={14} className="shrink-0 mt-0.5 text-red-300" />
          <span>
            Événement annulé : les nouveaux encaissements espèces et corrections de paiement sont
            verrouillés. L&apos;historique financier complet reste consultable et les remboursements
            en attente restent traitables dans l&apos;onglet « Remboursements ».
          </span>
        </div>
      )}

      {/* 1. Règlements espèces en attente */}
      <div className="bg-[#0c1322] border border-amber-500/25 rounded-xl overflow-hidden">
        <div className="px-4 py-3 bg-amber-500/[0.05] border-b border-amber-500/20">
          <h3 className="text-xs font-heading font-bold uppercase tracking-wider text-amber-300">
            Règlements espèces en attente ({pendingPayments.length})
          </h3>
          <p className="text-[11px] text-brand-white/55 mt-0.5">
            Inscriptions confirmées dont le paiement en espèces reste à encaisser sur place.
          </p>
        </div>

        {pendingPayments.length === 0 ? (
          <div className="p-6 text-center text-xs text-brand-white/50">
            Aucun règlement en attente pour cet événement.
          </div>
        ) : (
          <div className="divide-y divide-brand-white/5">
            {pendingPayments.map((reg) => (
              <div
                key={reg.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs hover:bg-brand-white/[0.02]"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectRegistration(reg)}
                      className="font-semibold text-brand-white hover:text-brand-blue transition-colors"
                    >
                      {reg.participant_first_name} {reg.participant_last_name}
                    </button>
                    <span className="font-mono text-[11px] text-brand-blue">
                      {reg.booking_reference}
                    </span>
                    <span className="font-mono text-[10px] text-brand-white/50">
                      {reg.group_reference}
                    </span>
                  </div>
                  <div className="text-[11px] text-brand-white/60">
                    {getTariffLabel(reg)} • {reg.effective_contact_email}
                  </div>
                </div>

                <div className="flex items-center gap-3 self-start sm:self-auto">
                  <div className="text-right">
                    <span className="block text-[10px] uppercase text-amber-300/80">
                      Restant dû
                    </span>
                    <strong className="font-heading font-bold text-sm text-brand-white">
                      {formatCentsToEuros(getRegistrationRemainingCents(reg))}
                    </strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => onFinancialAction(reg, "record_cash_payment")}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#22c55e] hover:bg-[#4ade80] text-brand-black text-[11px] font-heading font-bold uppercase tracking-wider transition-colors"
                  >
                    <Banknote size={13} /> Encaisser espèces
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2. Paiements enregistrés */}
      <div className="bg-[#0c1322] border border-brand-white/10 rounded-xl overflow-hidden">
        <div className="px-4 py-3 bg-[#070c16] border-b border-brand-white/10">
          <h3 className="text-xs font-heading font-bold uppercase tracking-wider text-[#4ade80] flex items-center gap-1.5">
            <CheckCircle2 size={13} /> Paiements enregistrés ({recordedPayments.length})
          </h3>
          <p className="text-[11px] text-brand-white/50 mt-0.5">
            Encaissements validés. La correction vers « En attente » n&apos;est autorisée que si la réservation est encore confirmée et non remboursée.
          </p>
        </div>

        {recordedPayments.length === 0 ? (
          <div className="p-6 text-center text-xs text-brand-white/50">
            Aucun paiement encaissé pour cet événement.
          </div>
        ) : (
          <div className="divide-y divide-brand-white/5">
            {recordedPayments.map((reg) => {
              const allowed = getAllowedFinancialActions(reg, isEventCancelled);
              return (
                <div
                  key={reg.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs hover:bg-brand-white/[0.02]"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectRegistration(reg)}
                        className="font-semibold text-brand-white hover:text-brand-blue transition-colors"
                      >
                        {reg.participant_first_name} {reg.participant_last_name}
                      </button>
                      <span className="font-mono text-[11px] text-brand-blue">
                        {reg.booking_reference}
                      </span>
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-[#22c55e]/15 text-[#4ade80] border border-[#22c55e]/30">
                        {reg.payment_method === "cash" ? "Espèces" : "En ligne"}
                      </span>
                      {reg.booking_status === "cancelled" && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-red-500/15 text-red-300 border border-red-500/30">
                          Annulée
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-brand-white/55">
                      Encaissé le {formatParisDateTime(reg.paid_at)}
                      {reg.paid_recorded_by ? ` • Admin : ${reg.paid_recorded_by}` : ""}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-start sm:self-auto">
                    <strong className="font-heading font-bold text-sm text-[#4ade80]">
                      {formatCentsToEuros(reg.paid_amount_cents)}
                    </strong>
                    {allowed.canRevertToPending && (
                      <button
                        type="button"
                        onClick={() => onFinancialAction(reg, "revert_to_pending")}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 text-[10px] font-heading font-bold uppercase tracking-wider border border-amber-500/30 transition-colors"
                      >
                        <RotateCcw size={11} /> Corriger → En attente
                      </button>
                    )}
                    {allowed.canRecordCashRefund && (
                      <button
                        type="button"
                        onClick={() => onFinancialAction(reg, "record_cash_refund")}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-blue/15 hover:bg-brand-blue/25 text-brand-blue text-[10px] font-heading font-bold uppercase tracking-wider border border-brand-blue/35 transition-colors"
                      >
                        <Banknote size={11} /> Rembourser espèces
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. Journal financier immuable : event_payment_history */}
      <div className="bg-[#0c1322] border border-brand-white/10 rounded-xl overflow-hidden">
        <div className="px-4 py-3 bg-[#070c16] border-b border-brand-white/10 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue flex items-center gap-1.5">
              <History size={13} /> Historique financier complet ({paymentHistory.length})
            </h3>
            <p className="text-[11px] text-brand-white/50 mt-0.5">
              Journal immuable (`event_payment_history`) — aucune écriture ne peut être modifiée ou supprimée.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-[10px] text-brand-white/45">
            <Lock size={10} /> Immuable
          </span>
        </div>

        {paymentHistory.length === 0 ? (
          <div className="p-6 text-center text-xs text-brand-white/50">
            Aucune opération financière enregistrée dans l&apos;historique de cet événement.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-xs">
              <thead className="bg-[#070c16]/60 text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/50">
                <tr>
                  <th className="px-3.5 py-2.5 text-left">Date</th>
                  <th className="px-3.5 py-2.5 text-left">Type d&apos;opération</th>
                  <th className="px-3.5 py-2.5 text-left">Participant</th>
                  <th className="px-3.5 py-2.5 text-left">Transition statut</th>
                  <th className="px-3.5 py-2.5 text-left">Montant</th>
                  <th className="px-3.5 py-2.5 text-left">Motif</th>
                  <th className="px-3.5 py-2.5 text-left">Admin responsable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-white/5">
                {paymentHistory.map((h) => {
                  const meta = getPaymentHistoryVisualMeta(h.action);
                  const reg = registrationsById[h.registration_id];
                  const displayedAmountCents =
                    h.action === "reverted_pending"
                      ? h.previous_amount_cents
                      : h.new_amount_cents;

                  return (
                    <tr key={h.id} className="hover:bg-brand-white/[0.02]">
                      <td className="px-3.5 py-2.5 whitespace-nowrap text-brand-white/75">
                        <span className="inline-flex items-center gap-1">
                          <Clock size={11} className="text-brand-white/40" />
                          {formatParisDateTime(h.created_at)}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        {reg ? (
                          <button
                            type="button"
                            onClick={() => onSelectRegistration(reg)}
                            className="text-left hover:text-brand-blue transition-colors"
                          >
                            <div className="font-semibold text-brand-white">
                              {reg.participant_first_name} {reg.participant_last_name}
                            </div>
                            <div className="font-mono text-[10px] text-brand-blue">
                              {reg.booking_reference}
                            </div>
                          </button>
                        ) : (
                          <span className="font-mono text-[10px] text-brand-white/55">
                            {h.registration_id}
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap font-mono text-[11px] text-brand-white/75">
                        {h.previous_payment_status} → {h.new_payment_status}
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap font-heading font-bold text-brand-white">
                        {formatCentsToEuros(displayedAmountCents)}
                      </td>
                      <td className="px-3.5 py-2.5 text-brand-white/80 max-w-xs">{h.reason}</td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap font-mono text-[10px] text-brand-white/50">
                        {h.recorded_by}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
