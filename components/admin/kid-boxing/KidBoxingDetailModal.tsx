"use client";

import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  History,
  Loader2,
  Users,
  X,
  XCircle,
} from "lucide-react";
import {
  adminRecordManualKidBoxingInstallmentAction,
  adminUpdateKidBoxingRegistrationStatusAction,
} from "@/app/(admin)/admin/kid-boxing/actions";
import {
  formatKidBoxingEuros,
  getTodayParisIso,
  KID_BOXING_FORMULAS,
} from "@/lib/kid-boxing/pricing";
import {
  resolveKidBoxingSlotLabel,
  type DynamicKidBoxingSlot,
} from "@/lib/supabase/dynamic-schedule";
import type {
  KidBoxingManualPaymentMethod,
  KidBoxingRegistrationStatus,
  KidBoxingRegistrationWithDetails,
} from "@/lib/kid-boxing/types";

interface KidBoxingDetailModalProps {
  registration: KidBoxingRegistrationWithDetails;
  dynamicSlots?: DynamicKidBoxingSlot[];
  onClose: () => void;
  onUpdated: () => Promise<void>;
}

const REG_STATUS_BADGES: Record<string, { label: string; cls: string }> = {
  pending_review: {
    label: "En attente de validation",
    cls: "bg-brand-blue/15 text-brand-blue border-brand-blue/30",
  },
  approved: {
    label: "Approuvée",
    cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  },
  confirmed: {
    label: "Confirmée",
    cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  },
  rejected: {
    label: "Refusée",
    cls: "bg-red-500/15 text-red-300 border-red-500/30",
  },
  cancelled: {
    label: "Annulée",
    cls: "bg-slate-500/15 text-slate-300 border-slate-500/30",
  },
  pending_payment: {
    label: "En attente",
    cls: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  },
};

const PAY_STATUS_BADGES: Record<string, { label: string; cls: string }> = {
  pending: { label: "En attente", cls: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  partially_paid: {
    label: "Partiellement payé",
    cls: "bg-brand-blue/15 text-brand-blue border-brand-blue/30",
  },
  paid: { label: "Soldé", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  failed: { label: "Échec", cls: "bg-red-500/15 text-red-300 border-red-500/30" },
  overdue: { label: "En retard", cls: "bg-orange-500/15 text-orange-300 border-orange-500/30" },
  cancelled: { label: "Annulé", cls: "bg-slate-500/15 text-slate-300 border-slate-500/30" },
};

const INSTALLMENT_BADGES: Record<string, { label: string; cls: string }> = {
  paid: { label: "Payé", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  pending: { label: "En attente", cls: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  failed: { label: "Échec", cls: "bg-red-500/15 text-red-300 border-red-500/30" },
  overdue: { label: "En retard", cls: "bg-orange-500/15 text-orange-300 border-orange-500/30" },
  cancelled: { label: "Annulé", cls: "bg-slate-500/15 text-slate-300 border-slate-500/30" },
};

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  on_site_cash: "Espèces",
  bank_transfer: "Virement bancaire",
  check: "Chèque",
  stripe_card: "Carte Stripe",
  manual_pending: "Règlement au club",
};

export default function KidBoxingDetailModal({
  registration,
  dynamicSlots = [],
  onClose,
  onUpdated,
}: KidBoxingDetailModalProps) {
  const [activeTab, setActiveTab] = useState<"family" | "payments" | "history">("family");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Actions rapides de validation administrative (Accepter / Refuser)
  const [quickDecisionMode, setQuickDecisionMode] = useState<null | "approved" | "rejected">(null);
  const [quickDecisionNote, setQuickDecisionNote] = useState("");
  const [quickNotifyGuardian, setQuickNotifyGuardian] = useState(true);

  // Mise à jour manuelle du statut dossier
  const [nextStatus, setNextStatus] = useState<KidBoxingRegistrationStatus>(
    registration.registration_status
  );
  const [statusNote, setStatusNote] = useState("");
  const [adminNotes, setAdminNotes] = useState(registration.admin_notes || "");
  const [statusNotifyGuardian, setStatusNotifyGuardian] = useState(false);

  // Encaissement manuel d'une échéance (montant figé + date + moyen + référence + note)
  const [payingInstallmentNum, setPayingInstallmentNum] = useState<number | null>(null);
  const [manualMethod, setManualMethod] = useState<KidBoxingManualPaymentMethod>("on_site_cash");
  const [manualPaidDate, setManualPaidDate] = useState<string>(() => getTodayParisIso());
  const [manualReference, setManualReference] = useState("");
  const [manualNote, setManualNote] = useState("");

  const remainingCents = Math.max(0, registration.total_amount_cents - registration.paid_amount_cents);
  const paidInstallments = registration.installments.filter((i) => i.status === "paid");
  const canApproveRegistration = registration.registration_status === "pending_review";

  const regBadge =
    REG_STATUS_BADGES[registration.registration_status] || REG_STATUS_BADGES.pending_review;
  const payBadge = PAY_STATUS_BADGES[registration.payment_status] || PAY_STATUS_BADGES.pending;

  const openQuickDecision = (mode: "approved" | "rejected") => {
    if (mode === "approved" && !canApproveRegistration) return;
    setQuickDecisionMode(mode);
    setFeedback(null);
    if (mode === "approved") {
      setQuickDecisionNote(
        "Dossier familial vérifié et approuvé. Bienvenue au Striking Camp !"
      );
    } else {
      setQuickDecisionNote("");
    }
  };

  const handleQuickDecisionSubmit = async () => {
    if (!quickDecisionMode) return;
    setFeedback(null);
    setBusy(true);
    const res = await adminUpdateKidBoxingRegistrationStatusAction({
      registrationId: registration.id,
      nextStatus: quickDecisionMode,
      note: quickDecisionNote,
      notifyGuardian: quickNotifyGuardian,
    });
    setBusy(false);
    if (!res.success) {
      setFeedback({ type: "err", text: res.error || "Erreur lors de l'action." });
      return;
    }
    setQuickDecisionMode(null);
    setQuickDecisionNote("");
    setNextStatus(quickDecisionMode);
    setFeedback({
      type: "ok",
      text: `Statut du dossier mis à jour (${REG_STATUS_BADGES[quickDecisionMode]?.label || quickDecisionMode})${
        quickNotifyGuardian ? (res.emailSent ? " et e-mail envoyé à la famille." : " (e-mail non envoyé).") : "."
      }`,
    });
    await onUpdated();
  };

  const handleStatusSave = async () => {
    setFeedback(null);
    setBusy(true);
    const res = await adminUpdateKidBoxingRegistrationStatusAction({
      registrationId: registration.id,
      nextStatus,
      note: statusNote,
      adminNotes,
      notifyGuardian: statusNotifyGuardian,
    });
    setBusy(false);
    if (!res.success) {
      setFeedback({ type: "err", text: res.error || "Erreur lors de la mise à jour." });
      return;
    }
    setStatusNote("");
    setFeedback({ type: "ok", text: "Statut du dossier mis à jour et historisé." });
    await onUpdated();
  };

  const handleManualPayment = async (installmentNumber: number) => {
    setFeedback(null);
    setBusy(true);
    const res = await adminRecordManualKidBoxingInstallmentAction({
      registrationId: registration.id,
      installmentNumber,
      paymentMethod: manualMethod,
      paidDate: manualPaidDate,
      paymentReference: manualReference,
      note: manualNote,
    });
    setBusy(false);
    if (!res.success) {
      setFeedback({ type: "err", text: res.error || "Impossible d'enregistrer le règlement." });
      return;
    }
    setPayingInstallmentNum(null);
    setManualReference("");
    setManualNote("");
    setFeedback({
      type: "ok",
      text: `Paiement de l'échéance #${installmentNumber} enregistré (${PAYMENT_METHOD_LABELS[manualMethod]}).`,
    });
    await onUpdated();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-4xl bg-[#0c1322] border border-white/15 rounded-2xl shadow-2xl overflow-hidden my-8">
        {/* En-tête */}
        <div className="px-6 py-4 border-b border-white/10 flex items-start justify-between gap-4 bg-[#080d1a]">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold text-brand-blue">
                {registration.reference}
              </span>
              <span className="text-xs text-slate-400">· Saison {registration.season}</span>
              <span
                className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold uppercase ${regBadge.cls}`}
              >
                Inscription : {regBadge.label}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold uppercase ${payBadge.cls}`}
              >
                Paiement : {payBadge.label}
              </span>
            </div>
            <h2 className="text-lg font-heading font-black text-white uppercase">
              Famille {registration.guardian_first_name} {registration.guardian_last_name}
            </h2>
            <p className="text-xs text-slate-400">
              {KID_BOXING_FORMULAS[registration.formula_code].name} ·{" "}
              {resolveKidBoxingSlotLabel(
                registration.slot_code,
                dynamicSlots,
                registration.slot_label_snapshot
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Barre de décision administrative rapide (indépendante des paiements) */}
        <div className="px-6 py-3 bg-[#0a1020] border-b border-white/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Validation du dossier (indépendante du statut de paiement)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {canApproveRegistration && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openQuickDecision("approved")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500 hover:text-brand-black font-bold text-xs transition-colors"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Accepter l&apos;inscription
                </button>
              )}
              {registration.registration_status !== "rejected" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openQuickDecision("rejected")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/15 text-red-300 hover:bg-red-500 hover:text-white font-bold text-xs transition-colors"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Refuser
                </button>
              )}
            </div>
          </div>

          {quickDecisionMode && (
            <div className="rounded-xl bg-[#070c16] border border-brand-blue/30 p-3.5 space-y-2.5 text-xs">
              <p className="font-bold text-white">
                {quickDecisionMode === "approved"
                  ? "Confirmer l'approbation administrative de l'inscription"
                  : "Préciser le motif du refus"}
              </p>
              <textarea
                rows={2}
                value={quickDecisionNote}
                onChange={(e) => setQuickDecisionNote(e.target.value)}
                placeholder="Motif ou message de suivi..."
                className="w-full rounded-lg bg-[#0c1322] border border-white/15 px-3 py-2 text-xs text-white"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={quickNotifyGuardian}
                    onChange={(e) => setQuickNotifyGuardian(e.target.checked)}
                    className="rounded border-white/20 bg-[#0c1322]"
                  />
                  Envoyer un e-mail d&apos;information au responsable légal
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setQuickDecisionMode(null)}
                    className="px-3 py-1.5 rounded-lg bg-white/10 text-slate-300 hover:text-white"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleQuickDecisionSubmit}
                    className="px-4 py-1.5 rounded-lg bg-brand-blue text-brand-black font-bold hover:bg-white transition-colors disabled:opacity-50"
                  >
                    {busy ? "Traitement…" : "Confirmer"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Synthèse financière rapide */}
        <div className="grid grid-cols-3 gap-3 px-6 py-3 bg-[#070c16] border-b border-white/10 text-xs">
          <div>
            <p className="text-slate-400">Montant total ({registration.installments_count}x)</p>
            <p className="text-base font-heading font-bold text-white">
              {formatKidBoxingEuros(registration.total_amount_cents)}
            </p>
          </div>
          <div>
            <p className="text-slate-400">Encaissé</p>
            <p className="text-base font-heading font-bold text-emerald-300">
              {formatKidBoxingEuros(registration.paid_amount_cents)}
            </p>
          </div>
          <div>
            <p className="text-slate-400">Reste à régler</p>
            <p className="text-base font-heading font-bold text-amber-300">
              {formatKidBoxingEuros(remainingCents)}
            </p>
          </div>
        </div>

        {/* Onglets */}
        <div className="flex flex-wrap gap-1 px-6 pt-3 border-b border-white/10 bg-[#080d1a]">
          {[
            { id: "family", label: `Famille (${registration.participants.length})`, icon: Users },
            {
              id: "payments",
              label: `Échéances & Paiements (${paidInstallments.length}/${registration.installments.length})`,
              icon: CreditCard,
            },
            {
              id: "history",
              label: `Statut & Historique (${registration.history.length})`,
              icon: History,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as typeof activeTab)}
                className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-bold uppercase tracking-wider border-b-2 transition-colors ${
                  active
                    ? "border-brand-blue text-brand-blue"
                    : "border-transparent text-slate-400 hover:text-white"
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Contenu */}
        <div className="p-6 max-h-[60vh] overflow-y-auto space-y-5">
          {feedback && (
            <div
              className={`rounded-xl p-3 text-xs flex items-center gap-2 border ${
                feedback.type === "ok"
                  ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
                  : "bg-red-500/10 border-red-500/30 text-red-200"
              }`}
            >
              {feedback.type === "ok" ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* ONGLET 1 : FAMILLE & PARTICIPANTS */}
          {activeTab === "family" && (
            <div className="space-y-5">
              <div className="rounded-xl bg-[#070c16] border border-white/10 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <p className="text-slate-400">Responsable légal</p>
                  <p className="text-white font-semibold">
                    {registration.guardian_first_name} {registration.guardian_last_name}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">E-mail</p>
                  <p className="text-white">{registration.guardian_email}</p>
                </div>
                <div>
                  <p className="text-slate-400">Téléphone</p>
                  <p className="text-white">{registration.guardian_phone}</p>
                </div>
                <div>
                  <p className="text-slate-400">Adresse</p>
                  <p className="text-white">{registration.guardian_address || "Non renseignée"}</p>
                </div>
                <div>
                  <p className="text-slate-400">Contact d&apos;urgence</p>
                  <p className="text-white">
                    {registration.emergency_contact_name
                      ? `${registration.emergency_contact_name} (${registration.emergency_contact_phone || "—"})`
                      : "Non renseigné"}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Composition</p>
                  <p className="text-white">
                    {registration.parents_count} parent(s) · {registration.children_count} enfant(s)
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400">
                  Participants inscrits
                </h3>
                {registration.participants.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl bg-[#070c16] border border-white/10 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="text-white font-semibold">
                        {p.first_name} {p.last_name}
                      </p>
                      <p className="text-slate-400">Né(e) le {p.birth_date}</p>
                      {p.medical_notes && (
                        <p className="text-amber-300 mt-1">Note médicale : {p.medical_notes}</p>
                      )}
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-brand-blue/15 text-brand-blue border border-brand-blue/30">
                      {p.role === "parent" ? "Parent" : "Enfant"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ONGLET 2 : ÉCHÉANCIER & ENCAISSEMENTS MANUELS */}
          {activeTab === "payments" && (
            <div className="space-y-5">
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400">
                  Échéancier du dossier ({registration.installments_count}x)
                </h3>
                {registration.installments.map((inst) => {
                  const badge = INSTALLMENT_BADGES[inst.status] || INSTALLMENT_BADGES.pending;
                  const canManualPay =
                    inst.status !== "paid" &&
                    inst.status !== "cancelled" &&
                    registration.registration_status !== "cancelled" &&
                    registration.registration_status !== "rejected";
                  return (
                    <div
                      key={inst.id}
                      className="rounded-xl bg-[#070c16] border border-white/10 p-4 space-y-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-white font-bold">
                            Échéance {inst.installment_number}/{registration.installments_count} —{" "}
                            {formatKidBoxingEuros(inst.amount_cents)}
                          </p>
                          <p className="text-slate-400 mt-0.5">
                            Prévue le {inst.due_date}
                            {inst.paid_at
                              ? ` · Encaissée le ${new Date(inst.paid_at).toLocaleDateString("fr-FR")}`
                              : ""}
                            {inst.payment_method
                              ? ` · ${PAYMENT_METHOD_LABELS[inst.payment_method] || inst.payment_method}`
                              : ""}
                            {inst.payment_reference ? ` · Réf. ${inst.payment_reference}` : ""}
                          </p>
                          {inst.recorded_by_email && (
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Enregistré par : {inst.recorded_by_email}
                            </p>
                          )}
                          {inst.payment_note && (
                            <p className="text-[11px] text-slate-300 mt-0.5">
                              Note : {inst.payment_note}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`px-2.5 py-1 rounded-full border text-[10px] font-bold uppercase tracking-wider ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                          {canManualPay && (
                            <button
                              type="button"
                              onClick={() => {
                                if (payingInstallmentNum === inst.installment_number) {
                                  setPayingInstallmentNum(null);
                                } else {
                                  setPayingInstallmentNum(inst.installment_number);
                                  setManualPaidDate(getTodayParisIso());
                                  setManualReference("");
                                  setManualNote("");
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg bg-brand-blue/15 text-brand-blue hover:bg-brand-blue hover:text-brand-black font-bold text-[11px] transition-colors"
                            >
                              Enregistrer le paiement
                            </button>
                          )}
                        </div>
                      </div>

                      {payingInstallmentNum === inst.installment_number && (
                        <div className="border-t border-white/10 pt-3 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">
                                Moyen de paiement *
                              </label>
                              <select
                                value={manualMethod}
                                onChange={(e) =>
                                  setManualMethod(e.target.value as KidBoxingManualPaymentMethod)
                                }
                                className="w-full rounded-lg bg-[#0c1322] border border-white/15 px-2.5 py-2 text-xs text-white"
                              >
                                <option value="on_site_cash">Espèces</option>
                                <option value="bank_transfer">Virement bancaire</option>
                                <option value="check">Chèque</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">
                                Date d&apos;encaissement *
                              </label>
                              <input
                                type="date"
                                value={manualPaidDate}
                                onChange={(e) => setManualPaidDate(e.target.value)}
                                className="w-full rounded-lg bg-[#0c1322] border border-white/15 px-2.5 py-2 text-xs text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">
                                Référence éventuelle
                              </label>
                              <input
                                type="text"
                                value={manualReference}
                                onChange={(e) => setManualReference(e.target.value)}
                                placeholder="N° chèque, réf. virement..."
                                className="w-full rounded-lg bg-[#0c1322] border border-white/15 px-2.5 py-2 text-xs text-white"
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-end gap-2.5">
                            <div className="flex-1 min-w-[200px]">
                              <label className="block text-[11px] text-slate-400 mb-1">
                                Commentaire (facultatif)
                              </label>
                              <input
                                type="text"
                                value={manualNote}
                                onChange={(e) => setManualNote(e.target.value)}
                                placeholder="Ex. Remis en main propre à l'accueil"
                                className="w-full rounded-lg bg-[#0c1322] border border-white/15 px-2.5 py-2 text-xs text-white"
                              />
                            </div>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleManualPayment(inst.installment_number)}
                              className="py-2 px-4 rounded-lg bg-emerald-500 text-brand-black font-bold text-xs hover:bg-emerald-400 disabled:opacity-50"
                            >
                              {busy ? (
                                <Loader2 className="w-4 h-4 animate-spin mx-auto" />
                              ) : (
                                `Confirmer ${formatKidBoxingEuros(inst.amount_cents)}`
                              )}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Historique des paiements encaissés */}
              <div className="space-y-2.5 border-t border-white/10 pt-4">
                <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400">
                  Historique des paiements encaissés ({paidInstallments.length})
                </h3>
                {paidInstallments.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">
                    Aucun encaissement enregistré pour ce dossier.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-white/10">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#080d1a] text-[10px] uppercase text-slate-400">
                        <tr>
                          <th className="px-3 py-2">Échéance</th>
                          <th className="px-3 py-2">Montant</th>
                          <th className="px-3 py-2">Date</th>
                          <th className="px-3 py-2">Moyen</th>
                          <th className="px-3 py-2">Référence</th>
                          <th className="px-3 py-2">Administrateur</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/10 bg-[#070c16]">
                        {paidInstallments.map((p) => (
                          <tr key={p.id}>
                            <td className="px-3 py-2 text-white font-semibold">
                              #{p.installment_number}/{registration.installments_count}
                            </td>
                            <td className="px-3 py-2 text-emerald-300 font-bold">
                              {formatKidBoxingEuros(p.amount_cents)}
                            </td>
                            <td className="px-3 py-2 text-slate-300">
                              {p.paid_at
                                ? new Date(p.paid_at).toLocaleDateString("fr-FR")
                                : "—"}
                            </td>
                            <td className="px-3 py-2 text-slate-200">
                              {p.payment_method
                                ? PAYMENT_METHOD_LABELS[p.payment_method] || p.payment_method
                                : "—"}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-300">
                              {p.payment_reference || "—"}
                            </td>
                            <td className="px-3 py-2 text-slate-400">
                              {p.recorded_by_email || (p.recorded_by ? "Admin" : "Système")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ONGLET 3 : STATUT & HISTORIQUE IMMUABLE */}
          {activeTab === "history" && (
            <div className="space-y-5">
              <div className="rounded-xl bg-[#070c16] border border-white/10 p-4 space-y-3 text-xs">
                <h3 className="font-bold uppercase tracking-wider text-white">
                  Modifier le statut du dossier
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Statut de l&apos;inscription</label>
                    <select
                      value={nextStatus}
                      onChange={(e) =>
                        setNextStatus(e.target.value as KidBoxingRegistrationStatus)
                      }
                      className="w-full rounded-lg bg-[#0c1322] border border-white/15 px-3 py-2 text-white"
                    >
                      <option value="pending_review">En attente de validation</option>
                      {(canApproveRegistration ||
                        registration.registration_status === "approved") && (
                        <option value="approved">Approuvée</option>
                      )}
                      {registration.registration_status === "confirmed" && (
                        <option value="confirmed">Confirmée</option>
                      )}
                      <option value="rejected">Refusée</option>
                      <option value="cancelled">Annulée</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Motif de modification *</label>
                    <input
                      type="text"
                      value={statusNote}
                      onChange={(e) => setStatusNote(e.target.value)}
                      placeholder="Ex. Dossier complet vérifié"
                      className="w-full rounded-lg bg-[#0c1322] border border-white/15 px-3 py-2 text-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-slate-400 mb-1">Notes internes admin</label>
                    <textarea
                      rows={2}
                      value={adminNotes}
                      onChange={(e) => setAdminNotes(e.target.value)}
                      className="w-full rounded-lg bg-[#0c1322] border border-white/15 px-3 py-2 text-white"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={statusNotifyGuardian}
                      onChange={(e) => setStatusNotifyGuardian(e.target.checked)}
                      className="rounded border-white/20 bg-[#0c1322]"
                    />
                    Notifier la famille par e-mail
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleStatusSave}
                    className="px-4 py-2 rounded-lg bg-brand-blue text-brand-black font-bold text-xs uppercase tracking-wider hover:bg-white transition-colors disabled:opacity-50"
                  >
                    {busy ? "Enregistrement…" : "Enregistrer la modification"}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400">
                  Journal immuable des opérations
                </h3>
                {registration.history.map((h) => (
                  <div
                    key={h.id}
                    className="rounded-lg bg-[#070c16] border border-white/10 px-3.5 py-2.5 text-xs flex items-start justify-between gap-3"
                  >
                    <div>
                      <p className="text-white font-semibold">
                        {h.event_type}{" "}
                        {h.new_status && (
                          <span className="text-brand-blue font-mono">
                            ({h.previous_status ? `${h.previous_status} → ` : ""}
                            {h.new_status})
                          </span>
                        )}
                      </p>
                      {h.note && <p className="text-slate-300 mt-0.5">{h.note}</p>}
                    </div>
                    <div className="text-right text-[11px] text-slate-400 shrink-0">
                      <p>{new Date(h.created_at).toLocaleString("fr-FR")}</p>
                      <p className="uppercase">{h.actor_type}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
