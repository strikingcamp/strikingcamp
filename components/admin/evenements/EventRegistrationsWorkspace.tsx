"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Banknote,
  Calendar,
  CheckCircle2,
  Clock,
  FolderKanban,
  History,
  MapPin,
  RefreshCw,
  ShieldAlert,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import type { ClubEvent, EventStatus } from "@/data/events";
import {
  formatCentsToEuros,
  type AdminEventRegistrationGroup,
  type AdminEventRegistrationItem,
  type AdminEventRegistrationsOverview,
} from "@/lib/supabase/event-registrations-admin";
import { getEventRegistrationsOverviewServerAction } from "@/app/(admin)/admin/evenements/registrations-actions";
import EventParticipantsTable from "@/components/admin/evenements/EventParticipantsTable";
import EventRegistrationDetailModal from "@/components/admin/evenements/EventRegistrationDetailModal";
import EventManualRegistrationModal from "@/components/admin/evenements/EventManualRegistrationModal";
import EventFinancialPanels, {
  EventFinancialActionModal,
  type FinancialActionKind,
} from "@/components/admin/evenements/EventFinancialPanels";
import EventCancelConfirmModal, {
  canCancelEntireEvent,
  type EventCancelTarget,
} from "@/components/admin/evenements/EventCancelConfirmModal";

interface EventRegistrationsWorkspaceProps {
  event: ClubEvent;
  onBack: () => void;
  onOverviewLoaded?: (overview: AdminEventRegistrationsOverview) => void;
}

function getStatusBadge(status: EventStatus) {
  switch (status) {
    case "published":
      return {
        label: "En ligne",
        className: "bg-[#22c55e]/15 text-[#4ade80] border-[#22c55e]/30",
      };
    case "draft":
      return {
        label: "Brouillon",
        className: "bg-amber-500/15 text-amber-300 border-amber-500/30",
      };
    case "completed":
      return {
        label: "Terminé",
        className: "bg-brand-white/10 text-brand-white/60 border-brand-white/15",
      };
    case "cancelled":
      return {
        label: "Annulé",
        className: "bg-red-500/15 text-red-300 border-red-500/30",
      };
  }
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

export default function EventRegistrationsWorkspace({
  event,
  onBack,
  onOverviewLoaded,
}: EventRegistrationsWorkspaceProps) {
  const [overview, setOverview] = useState<AdminEventRegistrationsOverview | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"participants" | "payments" | "refunds">(
    "participants"
  );
  const [selectedRegistrationId, setSelectedRegistrationId] = useState<string | null>(null);
  const [isManualModalOpen, setIsManualModalOpen] = useState<boolean>(false);
  const [pendingFinancialAction, setPendingFinancialAction] = useState<{
    registrationId: string;
    action: FinancialActionKind;
  } | null>(null);
  const [pendingCancelTarget, setPendingCancelTarget] = useState<EventCancelTarget | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    message: string;
    showRefundsShortcut?: boolean;
  } | null>(null);

  const loadOverview = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    const res = await getEventRegistrationsOverviewServerAction(event.id);
    if (res.success && res.data) {
      setOverview(res.data);
      onOverviewLoaded?.(res.data);
    } else {
      setErrorMessage(
        res.error || "Impossible de charger les inscriptions de cet événement."
      );
    }
    setIsLoading(false);
  }, [event.id, onOverviewLoaded]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadOverview();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadOverview]);

  const currentStatus: EventStatus = overview?.event.status ?? event.status;
  const statusBadge = getStatusBadge(currentStatus);

  const settings = overview?.settings ?? event.registrationSettings ?? null;
  const summary = overview?.summary ?? null;
  const indicators = overview?.indicators ?? null;
  const isEventCancelled = !canCancelEntireEvent(currentStatus, settings?.cancelledAt);

  // Capacité totale & places restantes (exclusivement issues de settings + summary Supabase)
  const capacityDisplay = !settings || settings.capacityMode === "unconfigured"
    ? "Non configurée"
    : settings.capacityMode === "unlimited"
      ? "Illimitée"
      : `${settings.maxCapacity ?? 0} places`;

  const remainingDisplay = !settings || settings.capacityMode === "unconfigured"
    ? "Non configurée"
    : settings.capacityMode === "unlimited"
      ? "Illimitée"
      : summary?.remaining_spots !== null && summary?.remaining_spots !== undefined
        ? `${summary.remaining_spots} place${summary.remaining_spots > 1 ? "s" : ""}`
        : "—";

  // Conditions d'ouverture de l'ajout manuel alignées sur `admin_create_event_registrations`
  const manualAddDisabledReason = !overview
    ? "Chargement des données en cours..."
    : currentStatus === "cancelled" || Boolean(settings?.cancelledAt)
      ? "Impossible d'ajouter des participants sur un événement annulé."
      : currentStatus !== "published"
        ? "L'événement doit être au statut « Publié » pour ajouter des participants."
        : !settings || settings.capacityMode === "unconfigured"
          ? "Configurez d'abord la capacité et les tarifs de l'événement (Phase 2.1)."
          : settings.capacityMode === "limited" &&
              summary?.remaining_spots !== null &&
              summary?.remaining_spots !== undefined &&
              summary.remaining_spots <= 0
            ? "La capacité maximale de cet événement est atteinte."
            : null;

  const selectedRegistration =
    selectedRegistrationId && overview
      ? overview.registrations.find((r) => r.id === selectedRegistrationId) ?? null
      : null;

  const selectedRegistrationGroup =
    selectedRegistration && overview
      ? overview.groups.find((g) => g.id === selectedRegistration.registration_group_id) ?? null
      : null;

  const selectedRegistrationGroupMembers =
    selectedRegistration && overview
      ? overview.registrations.filter(
          (r) => r.registration_group_id === selectedRegistration.registration_group_id
        )
      : [];

  const financialTargetRegistration =
    pendingFinancialAction && overview
      ? overview.registrations.find((r) => r.id === pendingFinancialAction.registrationId) ?? null
      : null;

  const handleOpenFinancialAction = (
    reg: AdminEventRegistrationItem,
    action: FinancialActionKind
  ) => {
    setFeedbackBanner(null);
    setPendingFinancialAction({ registrationId: reg.id, action });
  };

  const handleFinancialActionSuccess = async (message: string) => {
    setFeedbackBanner({ message });
    await loadOverview();
  };

  const handleRequestCancelRegistration = (reg: AdminEventRegistrationItem) => {
    if (!overview) return;
    setFeedbackBanner(null);
    setPendingCancelTarget({
      kind: "registration",
      event: overview.event,
      registration: reg,
    });
  };

  const handleRequestCancelGroup = (group: AdminEventRegistrationGroup) => {
    if (!overview) return;
    const groupStats = overview.indicators.groupStatsById[group.id];
    if (!groupStats) return;
    const members = overview.registrations.filter(
      (r) => r.registration_group_id === group.id
    );
    setFeedbackBanner(null);
    setPendingCancelTarget({
      kind: "group",
      event: overview.event,
      group,
      groupStats,
      members,
    });
  };

  const handleRequestCancelEvent = () => {
    if (!overview || isEventCancelled) return;
    setFeedbackBanner(null);
    setPendingCancelTarget({
      kind: "event",
      event: overview.event,
      summary: overview.summary,
      indicators: overview.indicators,
      registrations: overview.registrations,
    });
  };

  const handleCancelCompleted = async (result: {
    message: string;
    toRefundCount: number;
    kind: EventCancelTarget["kind"];
  }) => {
    setFeedbackBanner({
      message: result.message,
      showRefundsShortcut: result.toRefundCount > 0,
    });
    if (result.kind === "event") {
      setIsManualModalOpen(false);
    }
    await loadOverview();
  };

  return (
    <div className="space-y-6 font-sans">
      {/* En-tête de navigation et contexte événement */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-brand-white/10 pb-5">
        <div className="space-y-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-heading font-bold uppercase tracking-wider text-brand-blue hover:text-brand-white transition-colors"
          >
            <ArrowLeft size={14} /> Retour à la liste des événements
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-heading font-black uppercase tracking-wider text-brand-white">
              {overview?.event.title || event.title}
            </h1>
            <span
              className={`px-2.5 py-0.5 rounded text-[11px] font-bold uppercase border ${statusBadge.className}`}
            >
              {statusBadge.label}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-brand-white/65">
            <span className="inline-flex items-center gap-1.5">
              <Calendar size={13} className="text-brand-blue" />
              {overview?.event.date_display || event.date}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock size={13} className="text-brand-blue" />
              {overview?.event.time_display || event.time}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin size={13} className="text-brand-blue" />
              {overview?.event.location || event.location}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 self-start md:self-auto flex-wrap">
          <button
            type="button"
            disabled={Boolean(manualAddDisabledReason)}
            onClick={() => setIsManualModalOpen(true)}
            title={
              manualAddDisabledReason ||
              "Ajouter manuellement de 1 à 20 participants à cet événement"
            }
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-brand-blue hover:bg-brand-white text-brand-black text-xs font-heading font-bold uppercase tracking-wider transition-colors shadow-lg shadow-brand-blue/20 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <UserPlus size={14} />
            Ajouter des participants
          </button>

          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={isLoading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-brand-white/5 hover:bg-brand-white/10 text-brand-white text-xs font-heading font-bold uppercase tracking-wider border border-brand-white/10 transition-colors disabled:opacity-50"
          >
            <RefreshCw size={14} className={isLoading ? "animate-spin" : ""} />
            Actualiser
          </button>

          {overview && !isEventCancelled && (
            <button
              type="button"
              onClick={handleRequestCancelEvent}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300 text-xs font-heading font-bold uppercase tracking-wider border border-red-500/35 transition-colors"
            >
              <Ban size={14} />
              Annuler définitivement cet événement
            </button>
          )}
        </div>
      </div>

      {/* Erreur de chargement */}
      {errorMessage && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs">
          <div className="flex items-center gap-2.5">
            <AlertCircle size={16} className="shrink-0 text-red-400" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-100 text-[11px] font-heading font-bold uppercase tracking-wider border border-red-500/30 self-start sm:self-auto"
          >
            Réessayer
          </button>
        </div>
      )}

      {/* État de chargement initial */}
      {isLoading && !overview ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-32 rounded-xl bg-[#0f172a]/50 border border-brand-white/10 animate-pulse"
            />
          ))}
        </div>
      ) : overview && summary && indicators ? (
        <>
          {/* ─────────────────────────────────────────────────────────────────
              TABLEAU DE BORD KPI — DISTINCTION STRICTE DOSSIERS vs PARTICIPANTS
              ───────────────────────────────────────────────────────────────── */}
          <div className="space-y-4">
            {/* 1. Dossiers de réservation (event_registration_groups) */}
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/55">
                <FolderKanban size={13} className="text-purple-400" />
                <span>Dossiers de réservation (distincts du nombre de participants)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="bg-[#0f172a]/60 border border-brand-white/10 rounded-xl p-4">
                  <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/50">
                    Total dossiers
                  </p>
                  <p className="text-2xl font-heading font-black text-brand-white mt-1">
                    {indicators.totalGroupsCount}
                  </p>
                  <p className="text-[10px] text-brand-white/45 mt-1">
                    {indicators.activeGroupsCount} dossier{indicators.activeGroupsCount > 1 ? "s" : ""}{" "}
                    actif{indicators.activeGroupsCount > 1 ? "s" : ""}
                  </p>
                </div>

                <div className="bg-[#0f172a]/60 border border-brand-white/10 rounded-xl p-4">
                  <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/50">
                    Dossiers individuels
                  </p>
                  <p className="text-2xl font-heading font-black text-brand-white mt-1">
                    {indicators.individualGroupsCount}
                  </p>
                  <p className="text-[10px] text-brand-white/45 mt-1">1 participant par dossier</p>
                </div>

                <div className="bg-[#0f172a]/60 border border-purple-500/25 rounded-xl p-4">
                  <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-purple-300/80">
                    Dossiers de groupe
                  </p>
                  <p className="text-2xl font-heading font-black text-purple-300 mt-1">
                    {indicators.multiParticipantGroupsCount}
                  </p>
                  <p className="text-[10px] text-brand-white/45 mt-1">
                    2 participants ou plus par dossier
                  </p>
                </div>
              </div>
            </div>

            {/* 2. Participants réels & Capacité (1 participant confirmé = 1 place) */}
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/55">
                <Users size={13} className="text-brand-blue" />
                <span>Participants réels &amp; capacité (1 participant confirmé = 1 place)</span>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="bg-[#0f172a]/60 border border-[#22c55e]/25 rounded-xl p-4">
                  <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-[#22c55e]/80">
                    Participants confirmés
                  </p>
                  <p className="text-2xl font-heading font-black text-[#4ade80] mt-1">
                    {summary.confirmed_count}
                  </p>
                  <p className="text-[10px] text-brand-white/45 mt-1">
                    {summary.member_confirmed_count} membre(s) • {summary.external_confirmed_count}{" "}
                    externe(s)
                    {summary.free_confirmed_count > 0
                      ? ` • ${summary.free_confirmed_count} gratuit(s)`
                      : ""}
                  </p>
                </div>

                <div className="bg-[#0f172a]/60 border border-red-500/20 rounded-xl p-4">
                  <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-red-300/75">
                    Participants annulés
                  </p>
                  <p className="text-2xl font-heading font-black text-red-300 mt-1">
                    {summary.cancelled_count}
                  </p>
                  <p className="text-[10px] text-brand-white/45 mt-1">
                    Total historique : {summary.total_registrations} participant
                    {summary.total_registrations > 1 ? "s" : ""}
                  </p>
                </div>

                <div className="bg-[#0f172a]/60 border border-brand-blue/20 rounded-xl p-4">
                  <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-brand-blue/80">
                    Capacité totale
                  </p>
                  <p className="text-2xl font-heading font-black text-brand-white mt-1">
                    {capacityDisplay}
                  </p>
                  <p className="text-[10px] text-brand-white/45 mt-1">
                    {settings?.registrationEnabled
                      ? "Inscriptions en ligne ouvertes"
                      : "Inscriptions en ligne fermées"}
                  </p>
                </div>

                <div className="bg-[#0f172a]/60 border border-brand-blue/20 rounded-xl p-4">
                  <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-brand-blue/80">
                    Places restantes
                  </p>
                  <p className="text-2xl font-heading font-black text-brand-blue mt-1">
                    {remainingDisplay}
                  </p>
                  <p className="text-[10px] text-brand-white/45 mt-1">
                    Présents émargés : {summary.present_count} / {summary.confirmed_count}
                  </p>
                </div>
              </div>
            </div>

            {/* 3. Suivi financier (exclusivement issu de summary PostgreSQL) */}
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/55">
                <Wallet size={13} className="text-[#4ade80]" />
                <span>Suivi financier (valeurs officielles Supabase)</span>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="bg-[#0f172a]/60 border border-[#22c55e]/25 rounded-xl p-4">
                  <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-[#22c55e]/80">
                    Montant encaissé
                  </p>
                  <p className="text-2xl font-heading font-black text-[#4ade80] mt-1">
                    {formatCentsToEuros(summary.collected_cents)}
                  </p>
                  <p className="text-[10px] text-brand-white/45 mt-1">
                    {indicators.cashPaidCount} paiement{indicators.cashPaidCount > 1 ? "s" : ""} espèces
                    {indicators.onlinePaidCount > 0
                      ? ` • ${indicators.onlinePaidCount} en ligne`
                      : ""}
                  </p>
                </div>

                <div className="bg-[#0f172a]/60 border border-amber-500/25 rounded-xl p-4">
                  <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-amber-300/80">
                    Montant en attente
                  </p>
                  <p className="text-2xl font-heading font-black text-amber-300 mt-1">
                    {formatCentsToEuros(summary.pending_confirmed_cents)}
                  </p>
                  <p className="text-[10px] text-brand-white/45 mt-1">
                    {indicators.pendingPaymentCount} règlement
                    {indicators.pendingPaymentCount > 1 ? "s" : ""} à encaisser sur place
                  </p>
                </div>

                <div className="bg-[#0f172a]/60 border border-orange-500/25 rounded-xl p-4">
                  <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-orange-300/80">
                    Montant à rembourser
                  </p>
                  <p className="text-2xl font-heading font-black text-orange-300 mt-1">
                    {formatCentsToEuros(summary.to_refund_cents)}
                  </p>
                  <p className="text-[10px] text-brand-white/45 mt-1">
                    {summary.to_refund_count} remboursement{summary.to_refund_count > 1 ? "s" : ""} en
                    attente
                  </p>
                </div>

                <div className="bg-[#0f172a]/60 border border-brand-blue/25 rounded-xl p-4">
                  <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-brand-blue/80">
                    Montant remboursé
                  </p>
                  <p className="text-2xl font-heading font-black text-brand-blue mt-1">
                    {formatCentsToEuros(summary.refunded_cents)}
                  </p>
                  <p className="text-[10px] text-brand-white/45 mt-1">
                    {summary.refunded_count} remboursement{summary.refunded_count > 1 ? "s" : ""}{" "}
                    effectué{summary.refunded_count > 1 ? "s" : ""}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Retour de succès après une opération financière ou d'annulation */}
          {feedbackBanner && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#22c55e]/10 border border-[#22c55e]/30 text-[#4ade80] text-xs">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={15} className="shrink-0" />
                <span>{feedbackBanner.message}</span>
              </div>
              <div className="flex items-center gap-2.5 self-start sm:self-auto">
                {feedbackBanner.showRefundsShortcut && activeTab !== "refunds" && (
                  <button
                    type="button"
                    onClick={() => setActiveTab("refunds")}
                    className="px-2.5 py-1 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 text-orange-200 text-[11px] font-heading font-bold uppercase tracking-wider border border-orange-500/35 transition-colors"
                  >
                    Traiter les remboursements
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFeedbackBanner(null)}
                  className="text-[11px] text-brand-white/60 hover:text-brand-white"
                >
                  Fermer
                </button>
              </div>
            </div>
          )}

          {/* Bandeau de protection irréversible pour événement annulé */}
          {isEventCancelled && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-red-500/10 border border-red-500/35 text-red-200 text-xs">
              <div className="flex items-start gap-2.5">
                <ShieldAlert size={17} className="shrink-0 mt-0.5 text-red-400" />
                <div className="space-y-1">
                  <p className="font-heading font-bold uppercase tracking-wider text-red-300">
                    Événement définitivement annulé (irréversible)
                  </p>
                  <p className="text-[11px] text-red-100/85 leading-relaxed">
                    {settings?.cancelledAt
                      ? `Annulé le ${formatParisDateTime(settings.cancelledAt)}. `
                      : ""}
                    {settings?.cancellationReason
                      ? `Motif : « ${settings.cancellationReason} ». `
                      : ""}
                    Les ajouts manuels, nouveaux paiements, corrections et republications sont
                    verrouillés. La consultation des participants, l&apos;historique financier et
                    les remboursements espèces en attente restent pleinement accessibles.
                  </p>
                </div>
              </div>
              {summary.to_refund_count > 0 && activeTab !== "refunds" && (
                <button
                  type="button"
                  onClick={() => setActiveTab("refunds")}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 text-orange-200 text-[11px] font-heading font-bold uppercase tracking-wider border border-orange-500/40 transition-colors self-start sm:self-auto"
                >
                  <Banknote size={13} />
                  Voir {summary.to_refund_count} remboursement
                  {summary.to_refund_count > 1 ? "s" : ""} à traiter
                </button>
              )}
            </div>
          )}

          {/* Barre d'onglets : Participants / Paiements & historique / Remboursements */}
          <div
            role="tablist"
            aria-label="Sections de gestion des inscriptions"
            className="flex flex-wrap items-center gap-2 border-b border-brand-white/10 pb-3"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "participants"}
              onClick={() => setActiveTab("participants")}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-heading font-bold uppercase tracking-wider transition-colors border ${
                activeTab === "participants"
                  ? "bg-brand-blue text-brand-black border-brand-blue"
                  : "bg-[#0b1220] text-brand-white/75 hover:text-brand-white border-brand-white/10"
              }`}
            >
              <Users size={13} />
              Participants &amp; dossiers ({summary.total_registrations})
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "payments"}
              onClick={() => setActiveTab("payments")}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-heading font-bold uppercase tracking-wider transition-colors border ${
                activeTab === "payments"
                  ? "bg-brand-blue text-brand-black border-brand-blue"
                  : "bg-[#0b1220] text-brand-white/75 hover:text-brand-white border-brand-white/10"
              }`}
            >
              <History size={13} />
              Paiements &amp; historique ({overview.paymentHistory.length})
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "refunds"}
              onClick={() => setActiveTab("refunds")}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-heading font-bold uppercase tracking-wider transition-colors border ${
                activeTab === "refunds"
                  ? "bg-brand-blue text-brand-black border-brand-blue"
                  : "bg-[#0b1220] text-brand-white/75 hover:text-brand-white border-brand-white/10"
              }`}
            >
              <Banknote size={13} />
              Remboursements
              {summary.to_refund_count > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                    activeTab === "refunds"
                      ? "bg-brand-black/20 text-brand-black"
                      : "bg-orange-500/20 text-orange-300 border border-orange-500/35"
                  }`}
                >
                  {summary.to_refund_count} à traiter
                </span>
              )}
            </button>
          </div>

          {/* Contenu de l'onglet actif */}
          {activeTab === "participants" ? (
            <EventParticipantsTable
              registrations={overview.registrations}
              groups={overview.groups}
              indicators={overview.indicators}
              isEventCancelled={isEventCancelled}
              onSelectRegistration={(reg) => setSelectedRegistrationId(reg.id)}
              onFinancialAction={handleOpenFinancialAction}
              onRequestCancelRegistration={handleRequestCancelRegistration}
              onRequestCancelGroup={handleRequestCancelGroup}
            />
          ) : (
            <EventFinancialPanels
              mode={activeTab}
              registrations={overview.registrations}
              paymentHistory={overview.paymentHistory}
              cashRefunds={overview.cashRefunds}
              isEventCancelled={isEventCancelled}
              onFinancialAction={handleOpenFinancialAction}
              onSelectRegistration={(reg) => setSelectedRegistrationId(reg.id)}
            />
          )}

          {/* Modale de détail, édition autorisée, rattachement membre & actions (Phases 2.2.3–2.2.5) */}
          {selectedRegistration && (
            <EventRegistrationDetailModal
              key={selectedRegistration.id}
              event={overview.event}
              registration={selectedRegistration}
              group={selectedRegistrationGroup}
              groupStats={
                overview.indicators.groupStatsById[selectedRegistration.registration_group_id] ??
                null
              }
              groupMembers={selectedRegistrationGroupMembers}
              paymentHistory={overview.paymentHistory}
              cashRefunds={overview.cashRefunds}
              isEventCancelled={isEventCancelled}
              onClose={() => setSelectedRegistrationId(null)}
              onRefreshOverview={loadOverview}
              onFinancialAction={handleOpenFinancialAction}
              onRequestCancelRegistration={handleRequestCancelRegistration}
            />
          )}

          {/* Modale d'ajout manuel de 1 à 20 participants (Phase 2.2.3) */}
          {isManualModalOpen && !isEventCancelled && (
            <EventManualRegistrationModal
              event={overview.event}
              settings={overview.settings}
              remainingSpots={overview.summary.remaining_spots}
              onClose={() => setIsManualModalOpen(false)}
              onCreated={loadOverview}
            />
          )}

          {/* Modale de confirmation d'opération financière (Phase 2.2.4) */}
          {pendingFinancialAction && financialTargetRegistration && (
            <EventFinancialActionModal
              key={`${financialTargetRegistration.id}-${pendingFinancialAction.action}`}
              registration={financialTargetRegistration}
              action={pendingFinancialAction.action}
              isEventCancelled={isEventCancelled}
              onClose={() => setPendingFinancialAction(null)}
              onSuccess={handleFinancialActionSuccess}
            />
          )}

          {/* Modale unifiée de confirmation d'annulation (Phase 2.2.5 : individuelle / dossier / événement) */}
          {pendingCancelTarget && (
            <EventCancelConfirmModal
              key={
                pendingCancelTarget.kind === "registration"
                  ? `reg-${pendingCancelTarget.registration.id}`
                  : pendingCancelTarget.kind === "group"
                    ? `grp-${pendingCancelTarget.group.id}`
                    : `evt-${pendingCancelTarget.event.id}`
              }
              target={pendingCancelTarget}
              onClose={() => setPendingCancelTarget(null)}
              onCompleted={handleCancelCompleted}
            />
          )}
        </>
      ) : null}
    </div>
  );
}
