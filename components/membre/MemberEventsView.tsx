"use client";

import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Ban,
  Banknote,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  History,
  MapPin,
  RefreshCw,
  User,
  Users,
  X,
} from "lucide-react";
import { formatCentsToEuros } from "@/lib/supabase/event-registrations-admin";
import {
  groupMemberEventRegistrations,
  type MemberEventCategoryBucket,
  type MemberEventDossierGroup,
  type MemberEventRegistrationItem,
} from "@/lib/supabase/event-registrations-public";
import {
  cancelMyEventRegistrationAction,
  cancelMyEventRegistrationGroupAction,
  getMyEventRegistrationsAction,
} from "@/app/(membre)/membre/evenements/actions";

interface MemberEventsViewProps {
  initialRegistrations: MemberEventRegistrationItem[];
  initialError?: string | null;
  memberDisplayName?: string;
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

function getPaymentBadge(reg: MemberEventRegistrationItem) {
  if (reg.payment_status === "paid") {
    return {
      label: `Payé (${formatCentsToEuros(reg.paid_amount_cents)})`,
      className: "bg-[#22c55e]/15 text-[#4ade80] border-[#22c55e]/30",
    };
  }
  if (reg.payment_status === "pending") {
    return {
      label: `À régler sur place (${formatCentsToEuros(reg.amount_cents)})`,
      className: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    };
  }
  return {
    label: "Gratuit",
    className: "bg-brand-white/10 text-brand-white/70 border-brand-white/15",
  };
}

function getRefundBadge(reg: MemberEventRegistrationItem) {
  if (reg.refund_status === "to_refund") {
    return {
      label: "Remboursement espèces à traiter",
      className: "bg-orange-500/15 text-orange-300 border-orange-500/30",
    };
  }
  if (reg.refund_status === "refunded") {
    return {
      label: `Remboursé (${formatCentsToEuros(reg.refunded_amount_cents)})`,
      className: "bg-brand-blue/15 text-brand-blue border-brand-blue/30",
    };
  }
  return null;
}

export default function MemberEventsView({
  initialRegistrations,
  initialError = null,
  memberDisplayName,
}: MemberEventsViewProps) {
  const [registrations, setRegistrations] =
    useState<MemberEventRegistrationItem[]>(initialRegistrations);
  const [activeBucket, setActiveBucket] = useState<MemberEventCategoryBucket>("upcoming");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [selectedDossierId, setSelectedDossierId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<
    | { kind: "registration"; reg: MemberEventRegistrationItem }
    | { kind: "group"; dossier: MemberEventDossierGroup }
    | null
  >(null);
  const [cancelReason, setCancelReason] = useState("");
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const cancelLockRef = useRef(false);
  const [referenceNowMs] = useState<number>(() => Date.now());

  const dossiers = useMemo(
    () => groupMemberEventRegistrations(registrations, referenceNowMs),
    [registrations, referenceNowMs]
  );

  const counts = useMemo(
    () => ({
      upcoming: dossiers.filter((d) => d.bucket === "upcoming").length,
      past: dossiers.filter((d) => d.bucket === "past").length,
      cancelled: dossiers.filter((d) => d.bucket === "cancelled").length,
    }),
    [dossiers]
  );

  const visibleDossiers = useMemo(
    () => dossiers.filter((d) => d.bucket === activeBucket),
    [dossiers, activeBucket]
  );

  const selectedDossier = useMemo(
    () =>
      selectedDossierId ? dossiers.find((d) => d.groupId === selectedDossierId) ?? null : null,
    [dossiers, selectedDossierId]
  );

  const handleRefresh = async () => {
    setIsRefreshing(true);
    setErrorMessage(null);
    const res = await getMyEventRegistrationsAction();
    if (res.success && res.data) {
      setRegistrations(res.data);
    } else {
      setErrorMessage(res.error || "Impossible d'actualiser vos inscriptions.");
    }
    setIsRefreshing(false);
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget || cancelLockRef.current) return;
    cancelLockRef.current = true;
    setIsCancelling(true);
    setCancelError(null);
    setFeedbackBanner(null);

    try {
      const res =
        cancelTarget.kind === "registration"
          ? await cancelMyEventRegistrationAction(cancelTarget.reg.id, cancelReason)
          : await cancelMyEventRegistrationGroupAction(
              cancelTarget.dossier.groupId,
              cancelReason
            );

      if (!res.success) {
        setCancelError(res.error || "Impossible d'annuler cette inscription.");
        cancelLockRef.current = false;
        setIsCancelling(false);
        return;
      }

      setFeedbackBanner(res.message || "Annulation enregistrée.");
      setCancelTarget(null);
      setCancelReason("");
      await handleRefresh();
    } catch (err) {
      setCancelError((err as Error)?.message || "Erreur inattendue lors de l'annulation.");
    } finally {
      cancelLockRef.current = false;
      setIsCancelling(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-6 pt-2 pb-12 font-sans">
      {/* En-tête */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-brand-white/10 pb-5">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-brand-blue/10 border border-brand-blue/20 rounded-full text-brand-blue text-[11px] font-semibold uppercase tracking-wider">
            Espace Membre
          </div>
          <h1 className="text-2xl sm:text-3xl font-heading font-black uppercase tracking-wider text-brand-white">
            Mes <span className="text-brand-blue">Événements</span>
          </h1>
          <p className="text-xs text-brand-white/60">
            Consultez vos inscriptions aux stages et masterclasses, vos dossiers de groupe et vos
            statuts de paiement.
          </p>
        </div>

        <div className="flex items-center gap-2.5 self-start sm:self-auto flex-wrap">
          <button
            type="button"
            disabled={isRefreshing}
            onClick={() => void handleRefresh()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-brand-white/5 hover:bg-brand-white/10 text-brand-white text-xs font-heading font-bold uppercase tracking-wider border border-brand-white/10 disabled:opacity-50"
          >
            <RefreshCw size={13} className={isRefreshing ? "animate-spin" : ""} /> Actualiser
          </button>
          <Link
            href="/evenements"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-blue hover:bg-brand-white text-brand-black text-xs font-heading font-bold uppercase tracking-wider transition-colors shadow-lg shadow-brand-blue/20"
          >
            Voir les événements <ArrowRight size={13} />
          </Link>
        </div>
      </div>

      {/* Messages retour */}
      {errorMessage && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-500/10 border border-red-500/35 text-red-200 text-xs">
          <AlertCircle size={15} className="shrink-0 mt-0.5 text-red-400" />
          <span>{errorMessage}</span>
        </div>
      )}

      {feedbackBanner && (
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#22c55e]/10 border border-[#22c55e]/35 text-[#4ade80] text-xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={15} className="shrink-0" />
            <span>{feedbackBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="text-[11px] text-brand-white/60 hover:text-brand-white"
          >
            Fermer
          </button>
        </div>
      )}

      {/* Onglets : À venir / Passées / Annulées */}
      <div
        role="tablist"
        aria-label="Catégories de mes événements"
        className="flex flex-wrap items-center gap-2"
      >
        {(
          [
            { id: "upcoming", label: "À venir", count: counts.upcoming },
            { id: "past", label: "Passées", count: counts.past },
            { id: "cancelled", label: "Annulées", count: counts.cancelled },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeBucket === tab.id}
            onClick={() => setActiveBucket(tab.id)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-heading font-bold uppercase tracking-wider transition-colors border ${
              activeBucket === tab.id
                ? "bg-brand-blue text-brand-black border-brand-blue"
                : "bg-[#0c1322] text-brand-white/75 hover:text-brand-white border-brand-white/10"
            }`}
          >
            <span>{tab.label}</span>
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                activeBucket === tab.id
                  ? "bg-brand-black/20 text-brand-black"
                  : "bg-brand-white/10 text-brand-white/75"
              }`}
            >
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* Liste des dossiers ou état vide */}
      {visibleDossiers.length === 0 ? (
        <div className="bg-[#0c1322] border border-brand-white/10 border-dashed rounded-2xl p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-brand-white/5 text-brand-white/30 flex items-center justify-center mx-auto">
            <Calendar size={24} />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-heading font-bold uppercase tracking-wider text-brand-white">
              {activeBucket === "upcoming"
                ? "Aucune inscription à venir"
                : activeBucket === "past"
                  ? "Aucune inscription passée"
                  : "Aucune inscription annulée"}
            </h2>
            <p className="text-xs text-brand-white/55 max-w-md mx-auto">
              {activeBucket === "upcoming"
                ? "Découvrez nos prochains stages techniques, masterclasses et camps d'entraînement pour réserver votre place."
                : activeBucket === "past"
                  ? "Vos participations aux éditions terminées apparaîtront ici."
                  : "Les inscriptions ou événements annulés apparaîtront dans cet onglet avec leur statut de remboursement."}
            </p>
          </div>
          {activeBucket === "upcoming" && (
            <Link
              href="/evenements"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-blue hover:bg-brand-white text-brand-black text-xs font-heading font-black uppercase tracking-wider transition-colors"
            >
              Découvrir les prochains événements <ArrowRight size={14} />
            </Link>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {visibleDossiers.map((dossier) => (
            <div
              key={dossier.groupId}
              className={`bg-[#0c1322] border rounded-2xl p-5 space-y-4 transition-colors ${
                dossier.bucket === "cancelled"
                  ? "border-red-500/25"
                  : dossier.isGroupBooking
                    ? "border-purple-500/30"
                    : "border-brand-white/10 hover:border-brand-blue/35"
              }`}
            >
              {/* En-tête dossier */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-brand-blue bg-brand-blue/10 border border-brand-blue/30 px-2 py-0.5 rounded">
                      {dossier.groupReference}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                        dossier.isGroupBooking
                          ? "bg-purple-500/20 text-purple-200 border-purple-500/35"
                          : "bg-brand-white/5 text-brand-white/70 border-brand-white/15"
                      }`}
                    >
                      {dossier.isGroupBooking ? (
                        <>
                          <Users size={10} /> Groupe ({dossier.registrations.length} participants)
                        </>
                      ) : (
                        <>
                          <User size={10} /> Individuel
                        </>
                      )}
                    </span>
                    {dossier.eventStatus === "cancelled" && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-red-500/15 text-red-300 border border-red-500/30">
                        Événement annulé
                      </span>
                    )}
                    {dossier.toRefundCount > 0 && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-orange-500/15 text-orange-300 border border-orange-500/30">
                        Remboursement en attente
                      </span>
                    )}
                  </div>

                  <h2 className="text-lg font-heading font-bold uppercase tracking-wider text-brand-white">
                    {dossier.eventTitle}
                  </h2>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-brand-white/65">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar size={12} className="text-brand-blue" />
                      {dossier.eventDateDisplay || "Date à venir"}
                    </span>
                    {dossier.eventTimeDisplay && (
                      <span className="inline-flex items-center gap-1.5">
                        <Clock size={12} className="text-brand-blue" />
                        {dossier.eventTimeDisplay}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin size={12} className="text-brand-blue" />
                      {dossier.eventLocation || "Striking Camp Marseille"}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start shrink-0 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setSelectedDossierId(dossier.groupId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-blue/15 hover:bg-brand-blue/25 text-brand-blue text-xs font-heading font-bold uppercase tracking-wider border border-brand-blue/35 transition-colors"
                  >
                    <Eye size={13} /> Détail du dossier
                  </button>
                  {dossier.canCancelGroup && (
                    <button
                      type="button"
                      onClick={() => {
                        setCancelError(null);
                        setCancelReason("");
                        setCancelTarget({ kind: "group", dossier });
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-300 text-xs font-heading font-bold uppercase tracking-wider border border-red-500/30 transition-colors"
                    >
                      <Ban size={12} /> Annuler le dossier
                    </button>
                  )}
                </div>
              </div>

              {/* Aperçu participants du dossier */}
              <div className="space-y-2 pt-3 border-t border-brand-white/5">
                {dossier.registrations.map((reg) => {
                  const payBadge = getPaymentBadge(reg);
                  const refundBadge = getRefundBadge(reg);
                  return (
                    <div
                      key={reg.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-[#070c16] border border-brand-white/10 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-brand-white">
                            {reg.participant_first_name} {reg.participant_last_name}
                          </span>
                          <span className="font-mono text-[10px] text-brand-blue">
                            {reg.booking_reference}
                          </span>
                          {reg.booking_status === "confirmed" ? (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-[#22c55e]/15 text-[#4ade80] border border-[#22c55e]/30">
                              Confirmée
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-red-500/15 text-red-300 border border-red-500/30">
                              Annulée
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${payBadge.className}`}
                          >
                            {payBadge.label}
                          </span>
                          {refundBadge && (
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${refundBadge.className}`}
                            >
                              {refundBadge.label}
                            </span>
                          )}
                        </div>
                      </div>

                      {reg.can_cancel && (
                        <button
                          type="button"
                          onClick={() => {
                            setCancelError(null);
                            setCancelReason("");
                            setCancelTarget({ kind: "registration", reg });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-300 text-[11px] font-heading font-bold uppercase tracking-wider border border-red-500/30 self-start sm:self-auto"
                        >
                          <Ban size={11} /> Annuler
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── MODALE DE DÉTAIL D'UN DOSSIER (STRICTEMENT DONNÉES AUTORISÉES MEMBRE) ── */}
      {selectedDossier && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-brand-black/85 backdrop-blur-sm overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="member-dossier-detail-title"
        >
          <div className="bg-[#0c1322] border border-brand-white/15 rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden my-6">
            <div className="flex items-start justify-between gap-3 p-5 border-b border-brand-white/10 bg-[#070c16]">
              <div>
                <span className="font-mono text-xs font-bold text-brand-blue">
                  Dossier {selectedDossier.groupReference}
                </span>
                <h3
                  id="member-dossier-detail-title"
                  className="text-lg font-heading font-bold uppercase tracking-wider text-brand-white mt-0.5"
                >
                  {selectedDossier.eventTitle}
                </h3>
                <p className="text-xs text-brand-white/60 mt-0.5">
                  {selectedDossier.eventDateDisplay || "Date à venir"}
                  {selectedDossier.eventTimeDisplay ? ` • ${selectedDossier.eventTimeDisplay}` : ""}
                  {" • "}
                  {selectedDossier.eventLocation || "268 avenue de la Capelette, 13010 Marseille"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDossierId(null)}
                aria-label="Fermer le détail du dossier"
                className="p-1.5 rounded-lg text-brand-white/60 hover:text-brand-white hover:bg-brand-white/10"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto text-xs">
              {/* Synthèse autorisée */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-[#070c16] border border-brand-white/10">
                  <span className="block text-[10px] uppercase text-brand-white/45">
                    Rôle sur le dossier
                  </span>
                  <strong className="text-brand-white mt-0.5 block">
                    {selectedDossier.isBooker
                      ? `Responsable${memberDisplayName ? ` (${memberDisplayName})` : ""}`
                      : "Participant rattaché"}
                  </strong>
                </div>
                <div className="p-3 rounded-xl bg-[#070c16] border border-brand-white/10">
                  <span className="block text-[10px] uppercase text-brand-white/45">
                    Participants visibles
                  </span>
                  <strong className="text-brand-white mt-0.5 block">
                    {selectedDossier.registrations.length} ({selectedDossier.confirmedCount}{" "}
                    confirmé{selectedDossier.confirmedCount > 1 ? "s" : ""})
                  </strong>
                </div>
                <div className="p-3 rounded-xl bg-[#070c16] border border-brand-white/10 col-span-2 sm:col-span-1">
                  <span className="block text-[10px] uppercase text-brand-white/45">
                    Montant confirmé
                  </span>
                  <strong className="text-brand-blue font-heading font-bold text-sm mt-0.5 block">
                    {selectedDossier.totalAmountCents === 0
                      ? "Gratuit"
                      : formatCentsToEuros(selectedDossier.totalAmountCents)}
                  </strong>
                </div>
              </div>

              {/* Détail de chaque participant autorisé + suivi chronologique accessible au membre */}
              <div className="space-y-3">
                <h4 className="font-heading font-bold uppercase tracking-wider text-brand-blue flex items-center gap-1.5">
                  <Users size={13} /> Participants &amp; suivi
                </h4>

                {selectedDossier.registrations.map((reg) => {
                  const payBadge = getPaymentBadge(reg);
                  const refundBadge = getRefundBadge(reg);
                  return (
                    <div
                      key={reg.id}
                      className="p-4 rounded-xl bg-[#070c16] border border-brand-white/10 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-brand-white text-sm">
                            {reg.participant_first_name} {reg.participant_last_name}
                          </div>
                          <div className="text-[11px] text-brand-white/55">
                            <span className="font-mono text-brand-blue">
                              {reg.booking_reference}
                            </span>
                            {" • "}
                            {reg.applied_tariff_tier === "member"
                              ? "Tarif membre"
                              : reg.applied_tariff_tier === "free"
                                ? "Gratuit"
                                : "Tarif externe"}
                          </div>
                        </div>

                        {reg.can_cancel && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelError(null);
                              setCancelReason("");
                              setCancelTarget({ kind: "registration", reg });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300 text-[11px] font-heading font-bold uppercase tracking-wider border border-red-500/35"
                          >
                            <Ban size={11} /> Annuler
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${payBadge.className}`}
                        >
                          {payBadge.label}
                        </span>
                        {refundBadge && (
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${refundBadge.className}`}
                          >
                            {refundBadge.label}
                          </span>
                        )}
                      </div>

                      {/* Chronologie accessible au membre (aucune note admin ni table financière interne) */}
                      <div className="pt-2 border-t border-brand-white/5 text-[11px] text-brand-white/60 space-y-1">
                        <div className="flex items-center gap-1.5">
                          <History size={11} className="text-brand-blue shrink-0" />
                          <span>Inscrit le {formatParisDateTime(reg.created_at)}</span>
                        </div>
                        {reg.paid_at && (
                          <div className="flex items-center gap-1.5 text-[#4ade80]">
                            <Banknote size={11} className="shrink-0" />
                            <span>
                              Paiement espèces enregistré le {formatParisDateTime(reg.paid_at)} (
                              {formatCentsToEuros(reg.paid_amount_cents)})
                            </span>
                          </div>
                        )}
                        {reg.cancelled_at && (
                          <div className="flex items-center gap-1.5 text-red-300">
                            <Ban size={11} className="shrink-0" />
                            <span>
                              Annulée le {formatParisDateTime(reg.cancelled_at)}
                              {reg.cancellation_reason ? ` — ${reg.cancellation_reason}` : ""}
                            </span>
                          </div>
                        )}
                        {reg.refunded_at && (
                          <div className="flex items-center gap-1.5 text-brand-blue">
                            <CheckCircle2 size={11} className="shrink-0" />
                            <span>
                              Remboursement espèces effectué le{" "}
                              {formatParisDateTime(reg.refunded_at)} (
                              {formatCentsToEuros(reg.refunded_amount_cents)})
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 p-4 border-t border-brand-white/10 bg-[#070c16]">
              <div>
                {selectedDossier.canCancelGroup && (
                  <button
                    type="button"
                    onClick={() => {
                      setCancelError(null);
                      setCancelReason("");
                      setCancelTarget({ kind: "group", dossier: selectedDossier });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300 text-xs font-heading font-bold uppercase tracking-wider border border-red-500/35"
                  >
                    <Ban size={12} /> Annuler tout le dossier
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedDossierId(null)}
                className="px-4 py-2 rounded-lg bg-brand-white/10 hover:bg-brand-white/15 text-brand-white text-xs font-heading font-bold uppercase tracking-wider border border-brand-white/15"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODALE DE CONFIRMATION D'ANNULATION MEMBRE ── */}
      {cancelTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-brand-black/85 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#0c1322] border border-red-500/35 rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between p-4 border-b border-brand-white/10 bg-[#070c16]">
              <h3 className="text-sm font-heading font-bold uppercase tracking-wider text-brand-white">
                {cancelTarget.kind === "registration"
                  ? "Confirmer l'annulation"
                  : "Annuler tout le dossier"}
              </h3>
              <button
                type="button"
                disabled={isCancelling}
                onClick={() => setCancelTarget(null)}
                className="p-1 text-brand-white/60 hover:text-brand-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {cancelError && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-200">
                  <AlertCircle size={14} className="shrink-0 mt-0.5 text-red-400" />
                  <span>{cancelError}</span>
                </div>
              )}

              <p className="text-brand-white/85 leading-relaxed">
                {cancelTarget.kind === "registration"
                  ? `Vous allez annuler l'inscription de ${cancelTarget.reg.participant_first_name} ${cancelTarget.reg.participant_last_name} (${cancelTarget.reg.booking_reference}) pour « ${cancelTarget.reg.event_title} ». La place sera libérée immédiatement.`
                  : `Vous allez annuler les ${cancelTarget.dossier.confirmedCount} inscription(s) confirmée(s) du dossier ${cancelTarget.dossier.groupReference} pour « ${cancelTarget.dossier.eventTitle} ».`}
              </p>

              <p className="text-[11px] text-amber-200/85 bg-amber-500/10 border border-amber-500/25 rounded-lg p-3 leading-relaxed">
                Si un règlement en espèces avait déjà été encaissé par le club, votre inscription
                passera au statut « À rembourser » (traité directement en espèces à l&apos;accueil
                du club).
              </p>

              <div>
                <label className="block text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/75 mb-1">
                  Motif d&apos;annulation (optionnel)
                </label>
                <input
                  type="text"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Ex: Empêchement personnel"
                  className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-red-400"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-brand-white/10">
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={() => setCancelTarget(null)}
                  className="px-3.5 py-2 rounded-lg bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/75 text-xs font-semibold border border-brand-white/10"
                >
                  Retour
                </button>
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={() => void handleConfirmCancel()}
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-heading font-bold uppercase tracking-wider disabled:opacity-50"
                >
                  {isCancelling ? "Annulation..." : "Confirmer l'annulation"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
