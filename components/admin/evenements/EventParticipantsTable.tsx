"use client";

import React, { useMemo, useState } from "react";
import {
  Ban,
  Banknote,
  CheckCircle2,
  Clock,
  Eye,
  Filter,
  Layers,
  List,
  Mail,
  Phone,
  RotateCcw,
  Search,
  User,
  UserCheck,
  Users,
} from "lucide-react";
import {
  formatCentsToEuros,
  getRegistrationRemainingCents,
  type AdminEventGroupComputedStats,
  type AdminEventOverviewIndicators,
  type AdminEventRegistrationGroup,
  type AdminEventRegistrationItem,
  type EventAppliedTariffTier,
  type EventAttendanceStatus,
  type EventBookingStatus,
  type EventPaymentStatus,
  type EventRefundStatus,
} from "@/lib/supabase/event-registrations-admin";
import {
  getAllowedFinancialActions,
  type FinancialActionKind,
} from "@/components/admin/evenements/EventFinancialPanels";
import {
  canCancelIndividualRegistration,
  canCancelRegistrationGroup,
} from "@/components/admin/evenements/EventCancelConfirmModal";

export type BookingScopeFilter = "all" | "individual" | "group";

export interface EventParticipantsFilters {
  searchQuery: string;
  bookingStatus: "all" | EventBookingStatus;
  paymentStatus: "all" | EventPaymentStatus;
  refundStatus: "all" | EventRefundStatus;
  tariffTier: "all" | EventAppliedTariffTier;
  attendanceStatus: "all" | EventAttendanceStatus;
  bookingScope: BookingScopeFilter;
}

export const INITIAL_EVENT_PARTICIPANTS_FILTERS: EventParticipantsFilters = {
  searchQuery: "",
  bookingStatus: "all",
  paymentStatus: "all",
  refundStatus: "all",
  tariffTier: "all",
  attendanceStatus: "all",
  bookingScope: "all",
};

/**
 * Filtre combinable et recherche instantanée côté client sur les participants déjà chargés
 * depuis `admin_get_event_registrations_overview` (aucun rechargement de page).
 */
export function filterEventRegistrations(
  registrations: AdminEventRegistrationItem[],
  groupsById: Record<string, AdminEventRegistrationGroup>,
  indicators: AdminEventOverviewIndicators,
  filters: EventParticipantsFilters
): AdminEventRegistrationItem[] {
  const q = filters.searchQuery.trim().toLowerCase();

  return registrations.filter((reg) => {
    if (filters.bookingStatus !== "all" && reg.booking_status !== filters.bookingStatus) {
      return false;
    }
    if (filters.paymentStatus !== "all" && reg.payment_status !== filters.paymentStatus) {
      return false;
    }
    if (filters.refundStatus !== "all" && reg.refund_status !== filters.refundStatus) {
      return false;
    }
    if (filters.tariffTier !== "all" && reg.applied_tariff_tier !== filters.tariffTier) {
      return false;
    }
    if (
      filters.attendanceStatus !== "all" &&
      reg.attendance_status !== filters.attendanceStatus
    ) {
      return false;
    }

    const groupStats = indicators.groupStatsById[reg.registration_group_id];
    const isGroup = Boolean(groupStats?.isGroupBooking);
    if (filters.bookingScope === "group" && !isGroup) {
      return false;
    }
    if (filters.bookingScope === "individual" && isGroup) {
      return false;
    }

    if (q) {
      const group = groupsById[reg.registration_group_id];
      const fullName = `${reg.participant_first_name} ${reg.participant_last_name}`.toLowerCase();
      const reverseName = `${reg.participant_last_name} ${reg.participant_first_name}`.toLowerCase();
      const haystacks = [
        reg.participant_first_name.toLowerCase(),
        reg.participant_last_name.toLowerCase(),
        fullName,
        reverseName,
        reg.effective_contact_email.toLowerCase(),
        (reg.participant_email || "").toLowerCase(),
        reg.effective_contact_phone.toLowerCase(),
        (reg.participant_phone || "").toLowerCase(),
        reg.booking_reference.toLowerCase(),
        reg.group_reference.toLowerCase(),
        group ? `${group.booker_first_name} ${group.booker_last_name}`.toLowerCase() : "",
        group ? group.booker_email.toLowerCase() : "",
        group ? group.booker_phone.toLowerCase() : "",
      ];

      if (!haystacks.some((h) => h.includes(q))) {
        return false;
      }
    }

    return true;
  });
}

export function getGroupGlobalStatus(stats: AdminEventGroupComputedStats): {
  label: string;
  tone: "confirmed" | "partial" | "cancelled";
} {
  if (stats.confirmedParticipantsCount === 0) {
    return { label: "Annulé", tone: "cancelled" };
  }
  if (stats.cancelledParticipantsCount > 0) {
    return {
      label: `Partiellement annulé (${stats.confirmedParticipantsCount}/${stats.totalParticipantsCount} actifs)`,
      tone: "partial",
    };
  }
  return { label: "Confirmé", tone: "confirmed" };
}

function formatRegistrationDate(iso?: string | null): string {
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

function getSourceLabel(source: AdminEventRegistrationItem["source"]): string {
  switch (source) {
    case "admin_manual":
      return "Ajout admin";
    case "member_portal":
      return "Espace membre";
    default:
      return "Site public";
  }
}

export interface EventParticipantsTableProps {
  registrations: AdminEventRegistrationItem[];
  groups: AdminEventRegistrationGroup[];
  indicators: AdminEventOverviewIndicators;
  isEventCancelled?: boolean;
  onSelectRegistration?: (registration: AdminEventRegistrationItem) => void;
  onFinancialAction?: (
    registration: AdminEventRegistrationItem,
    action: FinancialActionKind
  ) => void;
  onRequestCancelRegistration?: (registration: AdminEventRegistrationItem) => void;
  onRequestCancelGroup?: (group: AdminEventRegistrationGroup) => void;
}

export default function EventParticipantsTable({
  registrations,
  groups,
  indicators,
  isEventCancelled = false,
  onSelectRegistration,
  onFinancialAction,
  onRequestCancelRegistration,
  onRequestCancelGroup,
}: EventParticipantsTableProps) {
  const [filters, setFilters] = useState<EventParticipantsFilters>(
    INITIAL_EVENT_PARTICIPANTS_FILTERS
  );
  const [viewMode, setViewMode] = useState<"grouped" | "flat">("grouped");

  const groupsById = useMemo(() => {
    const map: Record<string, AdminEventRegistrationGroup> = {};
    for (const g of groups) {
      map[g.id] = g;
    }
    return map;
  }, [groups]);

  const filteredRegistrations = useMemo(
    () => filterEventRegistrations(registrations, groupsById, indicators, filters),
    [registrations, groupsById, indicators, filters]
  );

  // Regroupement par dossier tout en préservant chaque participant individuellement
  const groupedSections = useMemo(() => {
    const order: string[] = [];
    const byGroup: Record<string, AdminEventRegistrationItem[]> = {};

    for (const reg of filteredRegistrations) {
      if (!byGroup[reg.registration_group_id]) {
        byGroup[reg.registration_group_id] = [];
        order.push(reg.registration_group_id);
      }
      byGroup[reg.registration_group_id].push(reg);
    }

    return order.map((groupId) => ({
      groupId,
      group: groupsById[groupId] ?? null,
      stats: indicators.groupStatsById[groupId] ?? null,
      items: byGroup[groupId],
    }));
  }, [filteredRegistrations, groupsById, indicators]);

  const hasActiveFilters =
    filters.searchQuery.trim() !== "" ||
    filters.bookingStatus !== "all" ||
    filters.paymentStatus !== "all" ||
    filters.refundStatus !== "all" ||
    filters.tariffTier !== "all" ||
    filters.attendanceStatus !== "all" ||
    filters.bookingScope !== "all";

  const updateFilter = <K extends keyof EventParticipantsFilters>(
    key: K,
    val: EventParticipantsFilters[K]
  ) => {
    setFilters((prev) => ({ ...prev, [key]: val }));
  };

  const renderParticipantRow = (reg: AdminEventRegistrationItem) => {
    const groupStats = indicators.groupStatsById[reg.registration_group_id];
    const isGroup = Boolean(groupStats?.isGroupBooking);
    const remainingCents = getRegistrationRemainingCents(reg);
    const allowedFinance = getAllowedFinancialActions(reg, isEventCancelled);
    const canCancelRow = canCancelIndividualRegistration(reg, isEventCancelled);

    return (
      <tr
        key={reg.id}
        onClick={onSelectRegistration ? () => onSelectRegistration(reg) : undefined}
        className={`border-t border-brand-white/5 text-xs transition-colors ${
          reg.booking_status === "cancelled"
            ? "bg-red-500/[0.03] text-brand-white/60"
            : "hover:bg-brand-white/[0.03] text-brand-white"
        } ${onSelectRegistration ? "cursor-pointer" : ""}`}
      >
        {/* Participant (Nom, prénom, date inscription) */}
        <td className="px-3.5 py-3 align-top whitespace-nowrap">
          <div className="font-semibold text-brand-white">
            {reg.participant_first_name} {reg.participant_last_name}
          </div>
          <div className="text-[10px] text-brand-white/45 mt-0.5">
            Inscrit le {formatRegistrationDate(reg.created_at)}
          </div>
        </td>

        {/* Contact (E-mail & Téléphone) */}
        <td className="px-3.5 py-3 align-top">
          <div className="flex items-center gap-1.5 text-brand-white/80">
            <Mail size={11} className="text-brand-blue shrink-0" />
            <span className="truncate max-w-[180px]" title={reg.effective_contact_email}>
              {reg.effective_contact_email}
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-brand-white/65 mt-0.5">
            <Phone size={11} className="text-brand-blue/80 shrink-0" />
            <span>{reg.effective_contact_phone}</span>
          </div>
          {reg.uses_booker_contact && !reg.participant_email && (
            <span className="inline-block mt-1 text-[10px] text-brand-white/40">
              Contact du responsable
            </span>
          )}
        </td>

        {/* Références EVT- et DOS- */}
        <td className="px-3.5 py-3 align-top whitespace-nowrap">
          <div className="font-mono text-[11px] font-semibold text-brand-blue">
            {reg.booking_reference}
          </div>
          <div className="flex items-center gap-1.5 mt-0.5">
            <span className="font-mono text-[10px] text-brand-white/55">
              {reg.group_reference}
            </span>
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                isGroup
                  ? "bg-purple-500/15 text-purple-300 border border-purple-500/30"
                  : "bg-brand-white/5 text-brand-white/55 border border-brand-white/10"
              }`}
            >
              {isGroup
                ? `Groupe (${groupStats?.totalParticipantsCount ?? 2})`
                : "Individuel"}
            </span>
          </div>
        </td>

        {/* Type de participant & Tarif appliqué */}
        <td className="px-3.5 py-3 align-top whitespace-nowrap">
          <div className="flex items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                reg.participant_type === "member"
                  ? "bg-brand-blue/15 text-brand-blue border-brand-blue/30"
                  : "bg-brand-white/5 text-brand-white/75 border-brand-white/15"
              }`}
            >
              {reg.participant_type === "member" ? (
                <>
                  <UserCheck size={10} /> Membre
                </>
              ) : (
                <>
                  <User size={10} /> Externe
                </>
              )}
            </span>
          </div>
          <div className="text-[11px] text-brand-white/70 mt-1">
            {reg.applied_tariff_tier === "member"
              ? "Tarif membre"
              : reg.applied_tariff_tier === "free"
                ? "Gratuit"
                : "Tarif externe"}
            {reg.applied_plan_code && (
              <span className="block text-[10px] text-brand-white/45 font-mono">
                {reg.applied_plan_code}
              </span>
            )}
          </div>
        </td>

        {/* Montant */}
        <td className="px-3.5 py-3 align-top whitespace-nowrap">
          <div className="font-heading font-bold text-sm text-brand-white">
            {formatCentsToEuros(reg.amount_cents)}
          </div>
          {reg.payment_status === "paid" ? (
            <div className="text-[10px] text-[#4ade80] mt-0.5">
              Payé : {formatCentsToEuros(reg.paid_amount_cents)}
            </div>
          ) : remainingCents > 0 ? (
            <div className="text-[10px] text-amber-300 mt-0.5">
              Reste : {formatCentsToEuros(remainingCents)}
            </div>
          ) : (
            <div className="text-[10px] text-brand-white/40 mt-0.5">
              {reg.amount_cents === 0 ? "Aucun règlement" : "Annulé"}
            </div>
          )}
        </td>

        {/* Statut réservation */}
        <td className="px-3.5 py-3 align-top whitespace-nowrap">
          {reg.booking_status === "confirmed" ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-[#22c55e]/15 text-[#4ade80] border border-[#22c55e]/30">
              <CheckCircle2 size={10} /> Confirmée
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-red-500/15 text-red-300 border border-red-500/30">
              <Ban size={10} /> Annulée
            </span>
          )}
        </td>

        {/* Statut paiement */}
        <td className="px-3.5 py-3 align-top whitespace-nowrap">
          <div className="space-y-1.5">
            {reg.payment_status === "paid" ? (
              <div>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-[#22c55e]/15 text-[#4ade80] border border-[#22c55e]/30">
                  Payé
                </span>
                <span className="block text-[10px] text-brand-white/50 mt-0.5">
                  {reg.payment_method === "cash" ? "Espèces" : "En ligne"}
                </span>
              </div>
            ) : reg.payment_status === "pending" ? (
              <div>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  <Clock size={10} /> En attente
                </span>
                <span className="block text-[10px] text-brand-white/45 mt-0.5">
                  Espèces sur place
                </span>
              </div>
            ) : (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold uppercase bg-brand-white/5 text-brand-white/55 border border-brand-white/10">
                Non applicable
              </span>
            )}

            {onFinancialAction && allowedFinance.canRecordCashPayment && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFinancialAction(reg, "record_cash_payment");
                }}
                title="Enregistrer le paiement intégral en espèces"
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#22c55e]/15 hover:bg-[#22c55e]/25 text-[#4ade80] text-[10px] font-heading font-bold uppercase tracking-wider border border-[#22c55e]/35 transition-colors"
              >
                <Banknote size={10} /> Encaisser
              </button>
            )}

            {onFinancialAction && allowedFinance.canRevertToPending && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFinancialAction(reg, "revert_to_pending");
                }}
                title="Corriger le statut de paiement vers En attente"
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 text-[10px] font-heading font-bold uppercase tracking-wider border border-amber-500/30 transition-colors"
              >
                <RotateCcw size={10} /> Corriger
              </button>
            )}
          </div>
        </td>

        {/* Statut remboursement */}
        <td className="px-3.5 py-3 align-top whitespace-nowrap">
          <div className="space-y-1.5">
            {reg.refund_status === "to_refund" ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-orange-500/15 text-orange-300 border border-orange-500/30">
                À rembourser
              </span>
            ) : reg.refund_status === "refunded" ? (
              <div>
                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-brand-blue/15 text-brand-blue border border-brand-blue/30">
                  Remboursé
                </span>
                <span className="block text-[10px] text-brand-white/50 mt-0.5">
                  {formatCentsToEuros(reg.refunded_amount_cents)}
                </span>
              </div>
            ) : (
              <span className="text-[11px] text-brand-white/40">Aucun</span>
            )}

            {onFinancialAction && allowedFinance.canRecordCashRefund && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFinancialAction(reg, "record_cash_refund");
                }}
                title="Enregistrer le remboursement intégral en espèces"
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-brand-blue/15 hover:bg-brand-blue/25 text-brand-blue text-[10px] font-heading font-bold uppercase tracking-wider border border-brand-blue/35 transition-colors"
              >
                <Banknote size={10} /> Rembourser
              </button>
            )}
          </div>
        </td>

        {/* Statut présence */}
        <td className="px-3.5 py-3 align-top whitespace-nowrap">
          <div className="flex items-center justify-between gap-2">
            {reg.attendance_status === "present" ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-[#22c55e]/15 text-[#4ade80] border border-[#22c55e]/30">
                Présent
              </span>
            ) : reg.attendance_status === "absent" ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-red-500/15 text-red-300 border border-red-500/30">
                Absent
              </span>
            ) : (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold uppercase bg-brand-white/5 text-brand-white/55 border border-brand-white/10">
                En attente
              </span>
            )}

            <div className="flex items-center gap-1.5">
              {onSelectRegistration && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectRegistration(reg);
                  }}
                  title="Consulter et gérer le détail de cette inscription"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-brand-blue/10 hover:bg-brand-blue/20 text-brand-blue text-[10px] font-heading font-bold uppercase tracking-wider border border-brand-blue/30 transition-colors"
                >
                  <Eye size={11} /> Détail
                </button>
              )}

              {onRequestCancelRegistration && canCancelRow && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRequestCancelRegistration(reg);
                  }}
                  title="Annuler cette inscription individuelle"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-500/10 hover:bg-red-500/20 text-red-300 text-[10px] font-heading font-bold uppercase tracking-wider border border-red-500/30 transition-colors"
                >
                  <Ban size={10} /> Annuler
                </button>
              )}
            </div>
          </div>
        </td>
      </tr>
    );
  };

  const renderTableHeader = () => (
    <thead className="bg-[#070c16] text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/55">
      <tr>
        <th className="px-3.5 py-2.5 text-left">Participant</th>
        <th className="px-3.5 py-2.5 text-left">Contact</th>
        <th className="px-3.5 py-2.5 text-left">Références</th>
        <th className="px-3.5 py-2.5 text-left">Type &amp; Tarif</th>
        <th className="px-3.5 py-2.5 text-left">Montant</th>
        <th className="px-3.5 py-2.5 text-left">Réservation</th>
        <th className="px-3.5 py-2.5 text-left">Paiement</th>
        <th className="px-3.5 py-2.5 text-left">Remboursement</th>
        <th className="px-3.5 py-2.5 text-left">Présence</th>
      </tr>
    </thead>
  );

  return (
    <div className="space-y-4">
      {/* Barre de recherche & filtres combinables */}
      <div className="bg-[#0b1220] border border-brand-white/10 rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Champ de recherche multi-critères */}
          <div className="relative flex-1 max-w-xl">
            <Search
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-white/40"
            />
            <input
              type="text"
              value={filters.searchQuery}
              onChange={(e) => updateFilter("searchQuery", e.target.value)}
              placeholder="Rechercher par nom, prénom, e-mail, téléphone, EVT-... ou DOS-..."
              className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg pl-9 pr-3 py-2 text-xs text-brand-white placeholder:text-brand-white/40 focus:outline-none focus:border-brand-blue/60"
            />
          </div>

          {/* Bascule vue dossiers / vue tableau à plat + réinitialisation */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex rounded-lg bg-[#070c16] border border-brand-white/10 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("grouped")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-heading font-bold uppercase tracking-wider transition-colors ${
                  viewMode === "grouped"
                    ? "bg-brand-blue text-brand-black"
                    : "text-brand-white/60 hover:text-brand-white"
                }`}
              >
                <Layers size={12} /> Par dossier
              </button>
              <button
                type="button"
                onClick={() => setViewMode("flat")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-heading font-bold uppercase tracking-wider transition-colors ${
                  viewMode === "flat"
                    ? "bg-brand-blue text-brand-black"
                    : "text-brand-white/60 hover:text-brand-white"
                }`}
              >
                <List size={12} /> Liste complète
              </button>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => setFilters(INITIAL_EVENT_PARTICIPANTS_FILTERS)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/75 text-[11px] font-semibold border border-brand-white/10 transition-colors"
              >
                <RotateCcw size={12} /> Réinitialiser
              </button>
            )}
          </div>
        </div>

        {/* Filtres combinables */}
        <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-brand-white/5">
          <span className="inline-flex items-center gap-1 text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/45 mr-1">
            <Filter size={11} /> Filtres :
          </span>

          <select
            aria-label="Filtrer par statut de réservation"
            value={filters.bookingStatus}
            onChange={(e) =>
              updateFilter("bookingStatus", e.target.value as EventParticipantsFilters["bookingStatus"])
            }
            className="bg-[#070c16] border border-brand-white/10 text-[11px] text-brand-white rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-brand-blue/50"
          >
            <option value="all">Réservation : Tous</option>
            <option value="confirmed">Confirmée</option>
            <option value="cancelled">Annulée</option>
          </select>

          <select
            aria-label="Filtrer par statut de paiement"
            value={filters.paymentStatus}
            onChange={(e) =>
              updateFilter("paymentStatus", e.target.value as EventParticipantsFilters["paymentStatus"])
            }
            className="bg-[#070c16] border border-brand-white/10 text-[11px] text-brand-white rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-brand-blue/50"
          >
            <option value="all">Paiement : Tous</option>
            <option value="paid">Payé</option>
            <option value="pending">En attente</option>
            <option value="not_applicable">Gratuit / N/A</option>
          </select>

          <select
            aria-label="Filtrer par statut de remboursement"
            value={filters.refundStatus}
            onChange={(e) =>
              updateFilter("refundStatus", e.target.value as EventParticipantsFilters["refundStatus"])
            }
            className="bg-[#070c16] border border-brand-white/10 text-[11px] text-brand-white rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-brand-blue/50"
          >
            <option value="all">Remboursement : Tous</option>
            <option value="none">Aucun</option>
            <option value="to_refund">À rembourser</option>
            <option value="refunded">Remboursé</option>
          </select>

          <select
            aria-label="Filtrer par type de tarif"
            value={filters.tariffTier}
            onChange={(e) =>
              updateFilter("tariffTier", e.target.value as EventParticipantsFilters["tariffTier"])
            }
            className="bg-[#070c16] border border-brand-white/10 text-[11px] text-brand-white rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-brand-blue/50"
          >
            <option value="all">Tarif : Tous</option>
            <option value="member">Tarif membre</option>
            <option value="external">Tarif externe</option>
            <option value="free">Gratuit</option>
          </select>

          <select
            aria-label="Filtrer par présence"
            value={filters.attendanceStatus}
            onChange={(e) =>
              updateFilter(
                "attendanceStatus",
                e.target.value as EventParticipantsFilters["attendanceStatus"]
              )
            }
            className="bg-[#070c16] border border-brand-white/10 text-[11px] text-brand-white rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-brand-blue/50"
          >
            <option value="all">Présence : Tous</option>
            <option value="pending">En attente</option>
            <option value="present">Présent</option>
            <option value="absent">Absent</option>
          </select>

          <select
            aria-label="Filtrer par réservation individuelle ou groupe"
            value={filters.bookingScope}
            onChange={(e) => updateFilter("bookingScope", e.target.value as BookingScopeFilter)}
            className="bg-[#070c16] border border-brand-white/10 text-[11px] text-brand-white rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-brand-blue/50"
          >
            <option value="all">Dossier : Individuel &amp; Groupe</option>
            <option value="individual">Individuel uniquement</option>
            <option value="group">Groupe uniquement</option>
          </select>

          <span className="ml-auto text-[11px] text-brand-white/55">
            <strong className="text-brand-white">{filteredRegistrations.length}</strong>{" "}
            participant{filteredRegistrations.length > 1 ? "s" : ""} •{" "}
            <strong className="text-brand-white">{groupedSections.length}</strong> dossier
            {groupedSections.length > 1 ? "s" : ""}
          </span>
        </div>
      </div>

      {/* Résultats vides */}
      {filteredRegistrations.length === 0 ? (
        <div className="bg-[#0c1322] border border-brand-white/10 border-dashed rounded-xl p-10 text-center space-y-2">
          <Users size={28} className="mx-auto text-brand-white/30" />
          <p className="text-sm font-heading font-bold uppercase tracking-wider text-brand-white">
            {registrations.length === 0
              ? "Aucune inscription enregistrée pour cet événement"
              : "Aucun participant ne correspond aux filtres sélectionnés"}
          </p>
          <p className="text-xs text-brand-white/50">
            {registrations.length === 0
              ? "Les dossiers et participants apparaîtront ici dès les premières inscriptions."
              : "Modifiez ou réinitialisez vos critères de recherche et de filtrage."}
          </p>
        </div>
      ) : viewMode === "flat" ? (
        /* Vue tableau à plat */
        <div className="bg-[#0c1322] border border-brand-white/10 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse">
              {renderTableHeader()}
              <tbody>{filteredRegistrations.map(renderParticipantRow)}</tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Vue regroupée par dossiers (dossiers de groupe clairement mis en évidence) */
        <div className="space-y-4">
          {groupedSections.map(({ groupId, group, stats, items }) => {
            const isGroup = Boolean(stats?.isGroupBooking);
            const globalStatus = stats ? getGroupGlobalStatus(stats) : null;
            const firstItem = items[0];

            return (
              <div
                key={groupId}
                className={`bg-[#0c1322] border rounded-xl overflow-hidden ${
                  isGroup ? "border-purple-500/30" : "border-brand-white/10"
                }`}
              >
                {/* En-tête de dossier (individuel ou groupe) */}
                <div
                  className={`px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 border-b ${
                    isGroup
                      ? "bg-purple-500/[0.06] border-purple-500/20"
                      : "bg-[#090f1d] border-brand-white/10"
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-brand-blue">
                      {group?.group_reference || firstItem.group_reference}
                    </span>

                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                        isGroup
                          ? "bg-purple-500/20 text-purple-200 border-purple-500/40"
                          : "bg-brand-white/5 text-brand-white/70 border-brand-white/15"
                      }`}
                    >
                      {isGroup ? (
                        <>
                          <Users size={11} /> Groupe de {stats?.totalParticipantsCount ?? items.length}{" "}
                          participants
                        </>
                      ) : (
                        <>
                          <User size={11} /> Dossier individuel (1 participant)
                        </>
                      )}
                    </span>

                    {globalStatus && (
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                          globalStatus.tone === "confirmed"
                            ? "bg-[#22c55e]/15 text-[#4ade80] border-[#22c55e]/30"
                            : globalStatus.tone === "partial"
                              ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                              : "bg-red-500/15 text-red-300 border-red-500/30"
                        }`}
                      >
                        {globalStatus.label}
                      </span>
                    )}

                    <span className="text-[11px] text-brand-white/50">
                      • {getSourceLabel(group?.source || firstItem.source)}
                    </span>

                    {group && (
                      <span className="text-[11px] text-brand-white/65">
                        • Responsable :{" "}
                        <strong className="text-brand-white font-medium">
                          {group.booker_first_name} {group.booker_last_name}
                        </strong>{" "}
                        ({group.booker_email})
                      </span>
                    )}
                  </div>

                  {/* Total financier du dossier + point d'accroche futur annulation globale */}
                  <div className="flex flex-wrap items-center gap-3 text-[11px]">
                    {stats && (
                      <div className="flex items-center gap-2 bg-[#070c16] border border-brand-white/10 rounded-lg px-2.5 py-1">
                        <span className="text-brand-white/55">Total dossier :</span>
                        <strong className="text-brand-white font-heading font-bold">
                          {formatCentsToEuros(stats.expectedConfirmedCents)}
                        </strong>
                        <span className="text-brand-white/30">|</span>
                        <span className="text-[#4ade80]">
                          Encaissé : {formatCentsToEuros(stats.paidCents)}
                        </span>
                        {stats.remainingConfirmedCents > 0 && (
                          <>
                            <span className="text-brand-white/30">|</span>
                            <span className="text-amber-300">
                              Reste : {formatCentsToEuros(stats.remainingConfirmedCents)}
                            </span>
                          </>
                        )}
                      </div>
                    )}

                    {canCancelRegistrationGroup(stats, isEventCancelled) &&
                      onRequestCancelGroup &&
                      group && (
                        <button
                          type="button"
                          onClick={() => onRequestCancelGroup(group)}
                          title="Annuler tous les participants encore actifs de ce dossier"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-heading font-bold uppercase tracking-wider border border-red-500/35 bg-red-500/10 hover:bg-red-500/20 text-red-300 transition-colors"
                        >
                          <Ban size={11} /> Annuler tout le dossier
                        </button>
                      )}
                  </div>
                </div>

                {/* Liste des participants du dossier (chacun accessible individuellement) */}
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[980px] border-collapse">
                    {renderTableHeader()}
                    <tbody>{items.map(renderParticipantRow)}</tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
