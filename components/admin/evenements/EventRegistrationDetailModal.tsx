"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Ban,
  Banknote,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  History,
  Link2,
  Lock,
  Mail,
  Phone,
  RotateCcw,
  Save,
  Search,
  User,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import {
  formatCentsToEuros,
  getRegistrationRemainingCents,
  validateAdminUpdateRegistrationInput,
  type AdminEventCashRefundItem,
  type AdminEventGroupComputedStats,
  type AdminEventOverviewEvent,
  type AdminEventPaymentHistoryItem,
  type AdminEventRegistrationGroup,
  type AdminEventRegistrationItem,
  type AdminLinkMemberResultData,
  type AdminMemberLookupOption,
  type EventAttendanceStatus,
} from "@/lib/supabase/event-registrations-admin";
import {
  linkEventRegistrationMemberServerAction,
  searchMembersForEventLinkServerAction,
  updateEventRegistrationServerAction,
} from "@/app/(admin)/admin/evenements/registrations-actions";
import {
  getAllowedFinancialActions,
  getPaymentHistoryVisualMeta,
  type FinancialActionKind,
} from "@/components/admin/evenements/EventFinancialPanels";
import { canCancelIndividualRegistration } from "@/components/admin/evenements/EventCancelConfirmModal";

interface EventRegistrationDetailModalProps {
  event: AdminEventOverviewEvent;
  registration: AdminEventRegistrationItem;
  group: AdminEventRegistrationGroup | null;
  groupStats: AdminEventGroupComputedStats | null;
  groupMembers: AdminEventRegistrationItem[];
  paymentHistory: AdminEventPaymentHistoryItem[];
  cashRefunds: AdminEventCashRefundItem[];
  isEventCancelled?: boolean;
  onClose: () => void;
  onRefreshOverview: () => Promise<void>;
  onFinancialAction?: (
    registration: AdminEventRegistrationItem,
    action: FinancialActionKind
  ) => void;
  onRequestCancelRegistration?: (registration: AdminEventRegistrationItem) => void;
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

export default function EventRegistrationDetailModal({
  event,
  registration,
  group,
  groupStats,
  groupMembers,
  paymentHistory,
  cashRefunds,
  isEventCancelled = false,
  onClose,
  onRefreshOverview,
  onFinancialAction,
  onRequestCancelRegistration,
}: EventRegistrationDetailModalProps) {
  // ── Formulaire des champs autorisés (strictement la whitelist RPC) ──
  const [attendanceStatus, setAttendanceStatus] = useState<EventAttendanceStatus>(
    registration.attendance_status
  );
  const [participantEmail, setParticipantEmail] = useState<string>(
    registration.participant_email || ""
  );
  const [participantPhone, setParticipantPhone] = useState<string>(
    registration.participant_phone || ""
  );
  const [participantBirthDate, setParticipantBirthDate] = useState<string>(
    registration.participant_birth_date || ""
  );
  const [participantNotes, setParticipantNotes] = useState<string>(
    registration.participant_notes || ""
  );
  const [adminNotes, setAdminNotes] = useState<string>(registration.admin_notes || "");

  const [isUpdating, setIsUpdating] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [updateSuccess, setUpdateSuccess] = useState<string | null>(null);
  const updateLockRef = useRef(false);

  // ── Recherche & rattachement à un compte membre existant ──
  const [memberQuery, setMemberQuery] = useState("");
  const [isSearchingMembers, setIsSearchingMembers] = useState(false);
  const [memberResults, setMemberResults] = useState<AdminMemberLookupOption[]>([]);
  const [hasSearchedMembers, setHasSearchedMembers] = useState(false);
  const [memberSearchError, setMemberSearchError] = useState<string | null>(null);
  const [selectedMemberToLink, setSelectedMemberToLink] =
    useState<AdminMemberLookupOption | null>(null);
  const [isLinkingMember, setIsLinkingMember] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkSuccess, setLinkSuccess] = useState<{
    message: string;
    data: AdminLinkMemberResultData;
  } | null>(null);
  const linkLockRef = useRef(false);

  const remainingCents = getRegistrationRemainingCents(registration);
  const isGroupBooking = Boolean(groupStats?.isGroupBooking);
  const allowedFinance = getAllowedFinancialActions(registration, isEventCancelled);
  const canCancelThisRegistration = canCancelIndividualRegistration(
    registration,
    isEventCancelled
  );

  const registrationPayments = useMemo(
    () => paymentHistory.filter((item) => item.registration_id === registration.id),
    [paymentHistory, registration.id]
  );

  const registrationRefunds = useMemo(
    () => cashRefunds.filter((item) => item.registration_id === registration.id),
    [cashRefunds, registration.id]
  );

  // Aligne le blocage UI sur la règle RPC `REASSIGNMENT_FORBIDDEN`
  const isReassignmentLocked = Boolean(
    registration.participant_user_id &&
      (registration.applied_tariff_tier === "member" ||
        registration.payment_status === "paid" ||
        registration.booking_status === "cancelled" ||
        registration.refund_status !== "none")
  );

  const handleSaveAllowedFields = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isEventCancelled || updateLockRef.current) return;

    setUpdateError(null);
    setUpdateSuccess(null);

    const payload = {
      attendanceStatus,
      participantEmail: participantEmail.trim() || null,
      participantPhone: participantPhone.trim() || null,
      participantBirthDate: participantBirthDate.trim() || null,
      participantNotes: participantNotes.trim() || null,
      adminNotes: adminNotes.trim() || null,
    };

    const validation = validateAdminUpdateRegistrationInput(payload);
    if (!validation.ok) {
      setUpdateError(validation.error);
      return;
    }

    updateLockRef.current = true;
    setIsUpdating(true);
    try {
      const res = await updateEventRegistrationServerAction(registration.id, payload);
      if (!res.success) {
        setUpdateError(res.error || "Erreur lors de la mise à jour de l'inscription.");
        return;
      }
      setUpdateSuccess(res.message || "Informations du participant mises à jour.");
      await onRefreshOverview();
    } catch (err) {
      setUpdateError((err as Error)?.message || "Erreur inattendue lors de la mise à jour.");
    } finally {
      updateLockRef.current = false;
      setIsUpdating(false);
    }
  };

  const handleSearchMembers = async (e: React.FormEvent) => {
    e.preventDefault();
    setMemberSearchError(null);
    setLinkError(null);
    setSelectedMemberToLink(null);
    setIsSearchingMembers(true);

    try {
      const res = await searchMembersForEventLinkServerAction(memberQuery);
      if (!res.success || !res.data) {
        setMemberSearchError(res.error || "Impossible de rechercher les comptes membres.");
        setMemberResults([]);
      } else {
        setMemberResults(res.data);
      }
      setHasSearchedMembers(true);
    } catch (err) {
      setMemberSearchError((err as Error)?.message || "Erreur inattendue lors de la recherche.");
      setMemberResults([]);
    } finally {
      setIsSearchingMembers(false);
    }
  };

  const handleConfirmLinkMember = async () => {
    if (!selectedMemberToLink || linkLockRef.current) return;

    linkLockRef.current = true;
    setIsLinkingMember(true);
    setLinkError(null);
    setLinkSuccess(null);

    try {
      const res = await linkEventRegistrationMemberServerAction(
        registration.id,
        selectedMemberToLink.userId
      );
      if (!res.success || !res.data) {
        setLinkError(res.error || "Impossible de rattacher ce compte membre.");
        return;
      }

      setLinkSuccess({
        message:
          res.message ||
          "Compte membre rattaché avec succès. Le tarif initial a été conservé.",
        data: res.data,
      });
      setSelectedMemberToLink(null);
      await onRefreshOverview();
    } catch (err) {
      setLinkError((err as Error)?.message || "Erreur inattendue lors du rattachement.");
    } finally {
      linkLockRef.current = false;
      setIsLinkingMember(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-brand-black/80 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-reg-detail-title"
    >
      <div className="bg-[#0c1322] border border-brand-white/15 rounded-2xl max-w-4xl w-full shadow-2xl overflow-hidden my-6">
        {/* En-tête modale */}
        <div className="flex items-center justify-between gap-4 p-5 border-b border-brand-white/10 bg-[#070c16]">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3
                id="event-reg-detail-title"
                className="text-lg font-heading font-bold uppercase tracking-wider text-brand-white truncate"
              >
                {registration.participant_first_name} {registration.participant_last_name}
              </h3>
              <span className="font-mono text-xs font-bold text-brand-blue bg-brand-blue/10 border border-brand-blue/30 px-2 py-0.5 rounded">
                {registration.booking_reference}
              </span>
              {registration.booking_status === "confirmed" ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-[#22c55e]/15 text-[#4ade80] border border-[#22c55e]/30">
                  <CheckCircle2 size={10} /> Confirmée
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-red-500/15 text-red-300 border border-red-500/30">
                  <Ban size={10} /> Annulée
                </span>
              )}
            </div>
            <p className="text-xs text-brand-white/55 truncate">
              {event.title} • Dossier{" "}
              <span className="font-mono text-brand-white/80">
                {registration.group_reference}
              </span>{" "}
              ({isGroupBooking ? `Groupe de ${groupStats?.totalParticipantsCount ?? groupMembers.length} participants` : "Individuel"})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la modale de détail"
            className="p-1.5 rounded-lg text-brand-white/60 hover:text-brand-white hover:bg-brand-white/10 transition-colors shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Corps scrollable */}
        <div className="p-6 space-y-6 max-h-[82vh] overflow-y-auto">
          {/* 1. SYNTHÈSE LECTURE SEULE : PARTICIPANT + RÉSERVATION + FINANCES */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Carte Participant */}
            <div className="bg-[#070c16] border border-brand-white/10 rounded-xl p-4 space-y-3">
              <h4 className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue flex items-center gap-1.5">
                <User size={13} /> Informations du participant (lecture seule)
              </h4>

              <dl className="grid grid-cols-2 gap-y-2.5 gap-x-3 text-xs">
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-brand-white/45">Prénom</dt>
                  <dd className="font-semibold text-brand-white mt-0.5">
                    {registration.participant_first_name}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-brand-white/45">Nom</dt>
                  <dd className="font-semibold text-brand-white mt-0.5">
                    {registration.participant_last_name}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-brand-white/45">
                    Date de naissance
                  </dt>
                  <dd className="text-brand-white/85 mt-0.5">
                    {registration.participant_birth_date || "Non renseignée"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-brand-white/45">Type</dt>
                  <dd className="mt-0.5">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                        registration.participant_type === "member"
                          ? "bg-brand-blue/15 text-brand-blue border-brand-blue/30"
                          : "bg-brand-white/5 text-brand-white/75 border-brand-white/15"
                      }`}
                    >
                      {registration.participant_type === "member" ? (
                        <>
                          <UserCheck size={10} /> Membre
                        </>
                      ) : (
                        <>
                          <User size={10} /> Externe
                        </>
                      )}
                    </span>
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-[10px] uppercase tracking-wider text-brand-white/45">
                    Adresse e-mail effective
                  </dt>
                  <dd className="flex items-center gap-1.5 text-brand-white/90 mt-0.5">
                    <Mail size={12} className="text-brand-blue shrink-0" />
                    <span className="break-all">{registration.effective_contact_email}</span>
                    {registration.uses_booker_contact && !registration.participant_email && (
                      <span className="text-[10px] text-brand-white/45">(contact dossier)</span>
                    )}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-[10px] uppercase tracking-wider text-brand-white/45">
                    Téléphone effectif
                  </dt>
                  <dd className="flex items-center gap-1.5 text-brand-white/90 mt-0.5">
                    <Phone size={12} className="text-brand-blue shrink-0" />
                    <span>{registration.effective_contact_phone}</span>
                  </dd>
                </div>
                <div className="col-span-2 pt-2 border-t border-brand-white/5">
                  <dt className="text-[10px] uppercase tracking-wider text-brand-white/45">
                    Compte membre associé
                  </dt>
                  <dd className="mt-0.5 text-xs">
                    {registration.participant_user_id ? (
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#4ade80]">
                        <UserCheck size={12} /> {registration.participant_user_id}
                      </span>
                    ) : (
                      <span className="text-brand-white/50">Aucun compte membre rattaché</span>
                    )}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Carte Réservation & Finances (strictement lecture seule Supabase) */}
            <div className="bg-[#070c16] border border-brand-white/10 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue flex items-center gap-1.5">
                  <CreditCard size={13} /> Réservation &amp; finances (lecture seule)
                </h4>
                <span className="inline-flex items-center gap-1 text-[10px] text-brand-white/45">
                  <Lock size={10} /> Source Supabase
                </span>
              </div>

              <dl className="grid grid-cols-2 gap-y-2.5 gap-x-3 text-xs">
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-brand-white/45">
                    Référence EVT
                  </dt>
                  <dd className="font-mono font-semibold text-brand-blue mt-0.5">
                    {registration.booking_reference}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-brand-white/45">
                    Référence DOS
                  </dt>
                  <dd className="font-mono text-brand-white/85 mt-0.5">
                    {registration.group_reference}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-brand-white/45">
                    Date d&apos;inscription
                  </dt>
                  <dd className="text-brand-white/85 mt-0.5">
                    {formatParisDateTime(registration.created_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-brand-white/45">
                    Type de réservation
                  </dt>
                  <dd className="text-brand-white/85 mt-0.5">
                    {isGroupBooking
                      ? `Groupe (${groupStats?.totalParticipantsCount ?? groupMembers.length} pers.)`
                      : "Individuel (1 pers.)"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-brand-white/45">
                    Tarif appliqué
                  </dt>
                  <dd className="text-brand-white font-semibold mt-0.5">
                    {registration.applied_tariff_tier === "member"
                      ? "Tarif membre"
                      : registration.applied_tariff_tier === "free"
                        ? "Gratuit"
                        : "Tarif externe"}
                    {registration.applied_plan_code && (
                      <span className="block font-mono text-[10px] text-brand-white/50">
                        {registration.applied_plan_code}
                      </span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-brand-white/45">
                    Statut de présence
                  </dt>
                  <dd className="text-brand-white/90 mt-0.5 capitalize">
                    {registration.attendance_status === "present"
                      ? "Présent"
                      : registration.attendance_status === "absent"
                        ? "Absent"
                        : "En attente"}
                  </dd>
                </div>

                {/* Montants officiels en lecture seule */}
                <div className="col-span-2 grid grid-cols-3 gap-2 pt-2 border-t border-brand-white/5">
                  <div className="bg-[#0c1322] border border-brand-white/10 rounded-lg p-2">
                    <span className="block text-[9px] uppercase text-brand-white/45">Attendu</span>
                    <strong className="text-sm font-heading font-bold text-brand-white">
                      {formatCentsToEuros(registration.amount_cents)}
                    </strong>
                  </div>
                  <div className="bg-[#0c1322] border border-[#22c55e]/20 rounded-lg p-2">
                    <span className="block text-[9px] uppercase text-[#4ade80]/75">Payé</span>
                    <strong className="text-sm font-heading font-bold text-[#4ade80]">
                      {formatCentsToEuros(registration.paid_amount_cents)}
                    </strong>
                  </div>
                  <div className="bg-[#0c1322] border border-amber-500/20 rounded-lg p-2">
                    <span className="block text-[9px] uppercase text-amber-300/75">Restant dû</span>
                    <strong className="text-sm font-heading font-bold text-amber-300">
                      {formatCentsToEuros(remainingCents)}
                    </strong>
                  </div>
                </div>

                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-brand-white/45">
                    Statut de paiement
                  </dt>
                  <dd className="text-brand-white/90 mt-0.5">
                    {registration.payment_status === "paid"
                      ? `Payé (${registration.payment_method === "cash" ? "Espèces" : "En ligne"})`
                      : registration.payment_status === "pending"
                        ? "En attente (Espèces)"
                        : "Non applicable (Gratuit)"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-brand-white/45">
                    Remboursement
                  </dt>
                  <dd className="text-brand-white/90 mt-0.5">
                    {registration.refund_status === "to_refund"
                      ? "À rembourser"
                      : registration.refund_status === "refunded"
                        ? `Remboursé (${formatCentsToEuros(registration.refunded_amount_cents)})`
                        : "Aucun"}
                  </dd>
                </div>

                {registration.booking_status === "cancelled" && (
                  <div className="col-span-2 pt-2 border-t border-red-500/15 text-[11px] text-red-200/90">
                    Annulée le {formatParisDateTime(registration.cancelled_at)}
                    {registration.cancellation_reason
                      ? ` — Motif : ${registration.cancellation_reason}`
                      : ""}
                  </div>
                )}

                {/* Actions financières & annulation individuelle (espèces V1 + Phase 2.2.5) */}
                {((onFinancialAction &&
                  (allowedFinance.canRecordCashPayment ||
                    allowedFinance.canRevertToPending ||
                    allowedFinance.canRecordCashRefund)) ||
                  (onRequestCancelRegistration && canCancelThisRegistration)) && (
                  <div className="col-span-2 pt-3 border-t border-brand-white/10 flex flex-wrap items-center gap-2">
                    {onFinancialAction && allowedFinance.canRecordCashPayment && (
                      <button
                        type="button"
                        onClick={() => onFinancialAction(registration, "record_cash_payment")}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#22c55e] hover:bg-[#4ade80] text-brand-black text-[11px] font-heading font-bold uppercase tracking-wider transition-colors"
                      >
                        <Banknote size={13} /> Enregistrer paiement espèces
                      </button>
                    )}
                    {onFinancialAction && allowedFinance.canRevertToPending && (
                      <button
                        type="button"
                        onClick={() => onFinancialAction(registration, "revert_to_pending")}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-[11px] font-heading font-bold uppercase tracking-wider border border-amber-500/30 transition-colors"
                      >
                        <RotateCcw size={12} /> Corriger → En attente
                      </button>
                    )}
                    {onFinancialAction && allowedFinance.canRecordCashRefund && (
                      <button
                        type="button"
                        onClick={() => onFinancialAction(registration, "record_cash_refund")}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-blue hover:bg-brand-white text-brand-black text-[11px] font-heading font-bold uppercase tracking-wider transition-colors"
                      >
                        <Banknote size={13} /> Rembourser en espèces
                      </button>
                    )}
                    {onRequestCancelRegistration && canCancelThisRegistration && (
                      <button
                        type="button"
                        onClick={() => onRequestCancelRegistration(registration)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300 text-[11px] font-heading font-bold uppercase tracking-wider border border-red-500/35 transition-colors"
                      >
                        <Ban size={12} /> Annuler cette inscription
                      </button>
                    )}
                  </div>
                )}
              </dl>
            </div>
          </div>

          {/* Contexte dossier si groupe */}
          {group && isGroupBooking && (
            <div className="bg-purple-500/[0.06] border border-purple-500/25 rounded-xl p-4 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-heading font-bold uppercase tracking-wider text-purple-200 inline-flex items-center gap-1.5">
                  <Users size={13} /> Dossier de groupe {group.group_reference} (
                  {groupMembers.length} participants)
                </span>
                <span className="text-brand-white/70">
                  Responsable :{" "}
                  <strong className="text-brand-white">
                    {group.booker_first_name} {group.booker_last_name}
                  </strong>{" "}
                  ({group.booker_email} • {group.booker_phone})
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {groupMembers.map((m) => (
                  <span
                    key={m.id}
                    className={`px-2 py-0.5 rounded text-[11px] border ${
                      m.id === registration.id
                        ? "bg-brand-blue/20 text-brand-blue border-brand-blue/40 font-semibold"
                        : "bg-[#070c16] text-brand-white/70 border-brand-white/10"
                    }`}
                  >
                    {m.participant_first_name} {m.participant_last_name} ({m.booking_reference})
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* 2. FORMULAIRE DE MODIFICATION DES CHAMPS AUTORISÉS (WHITELIST RPC) */}
          <form
            onSubmit={handleSaveAllowedFields}
            className="bg-[#070c16] border border-brand-white/10 rounded-xl p-4 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue">
                  Modification des informations autorisées
                </h4>
                <p className="text-[11px] text-brand-white/50 mt-0.5">
                  Seuls la présence, les coordonnées, la date de naissance et les notes peuvent être modifiés (aucun impact financier).
                </p>
              </div>
            </div>

            {updateError && (
              <div className="flex items-center gap-2 p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-xs">
                <AlertCircle size={14} className="shrink-0" />
                <span>{updateError}</span>
              </div>
            )}

            {updateSuccess && (
              <div className="flex items-center gap-2 p-2.5 rounded-lg bg-[#22c55e]/10 border border-[#22c55e]/30 text-[#4ade80] text-xs">
                <CheckCircle2 size={14} className="shrink-0" />
                <span>{updateSuccess}</span>
              </div>
            )}

            {isEventCancelled && (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-200 text-xs">
                <Lock size={14} className="shrink-0 mt-0.5 text-red-300" />
                <span>
                  Événement annulé : la modification des informations du participant est verrouillée.
                  La consultation, l&apos;historique financier et les remboursements espèces restent
                  accessibles.
                </span>
              </div>
            )}

            <fieldset disabled={isEventCancelled} className="space-y-4 disabled:opacity-60">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label
                  htmlFor="detail-attendance"
                  className="block text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/75 mb-1"
                >
                  Présence
                </label>
                <select
                  id="detail-attendance"
                  value={attendanceStatus}
                  onChange={(e) => setAttendanceStatus(e.target.value as EventAttendanceStatus)}
                  className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white focus:outline-none focus:border-brand-blue"
                >
                  <option value="pending">En attente</option>
                  <option value="present">Présent</option>
                  <option value="absent">Absent</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="detail-email"
                  className="block text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/75 mb-1"
                >
                  E-mail participant
                </label>
                <input
                  id="detail-email"
                  type="email"
                  value={participantEmail}
                  onChange={(e) => setParticipantEmail(e.target.value)}
                  placeholder="Vide = contact responsable"
                  className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                />
              </div>

              <div>
                <label
                  htmlFor="detail-phone"
                  className="block text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/75 mb-1"
                >
                  Téléphone participant
                </label>
                <input
                  id="detail-phone"
                  type="tel"
                  value={participantPhone}
                  onChange={(e) => setParticipantPhone(e.target.value)}
                  placeholder="Vide = tél. responsable"
                  className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                />
              </div>

              <div>
                <label
                  htmlFor="detail-birthdate"
                  className="block text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/75 mb-1"
                >
                  Date de naissance
                </label>
                <input
                  id="detail-birthdate"
                  type="date"
                  value={participantBirthDate}
                  onChange={(e) => setParticipantBirthDate(e.target.value)}
                  className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white focus:outline-none focus:border-brand-blue [color-scheme:dark]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label
                  htmlFor="detail-participant-notes"
                  className="block text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/75 mb-1"
                >
                  Notes participant
                </label>
                <textarea
                  id="detail-participant-notes"
                  rows={2}
                  value={participantNotes}
                  onChange={(e) => setParticipantNotes(e.target.value)}
                  placeholder="Remarque du participant..."
                  className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg p-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                />
              </div>

              <div>
                <label
                  htmlFor="detail-admin-notes"
                  className="block text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/75 mb-1"
                >
                  Notes internes admin
                </label>
                <textarea
                  id="detail-admin-notes"
                  rows={2}
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  placeholder="Note interne réservée à l'administration..."
                  className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg p-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isUpdating || isEventCancelled}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand-blue hover:bg-brand-white text-brand-black text-xs font-heading font-bold uppercase tracking-wider transition-colors disabled:opacity-50"
              >
                <Save size={14} />
                {isUpdating ? "Enregistrement..." : "Enregistrer les modifications"}
              </button>
            </div>
            </fieldset>
          </form>

          {/* 3. RATTACHEMENT À UN COMPTE MEMBRE EXISTANT */}
          <div className="bg-[#070c16] border border-brand-white/10 rounded-xl p-4 space-y-3.5">
            <div>
              <h4 className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue flex items-center gap-1.5">
                <Link2 size={13} /> Rattachement à un compte membre existant
              </h4>
              <p className="text-[11px] text-brand-white/50 mt-0.5">
                Lie l&apos;inscription à un compte existant actif (aucune création de compte, aucune modification du tarif ni des montants initiaux).
              </p>
            </div>

            {linkError && (
              <div className="flex items-center gap-2 p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-xs">
                <AlertCircle size={14} className="shrink-0" />
                <span>{linkError}</span>
              </div>
            )}

            {linkSuccess && (
              <div className="p-3 rounded-lg bg-[#22c55e]/10 border border-[#22c55e]/30 text-[#4ade80] text-xs space-y-1">
                <div className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 size={14} className="shrink-0" />
                  <span>{linkSuccess.message}</span>
                </div>
                <p className="text-[11px] text-brand-white/75 pl-5">
                  Tarif conservé :{" "}
                  <strong className="text-brand-white">
                    {formatCentsToEuros(linkSuccess.data.amount_cents)}
                  </strong>{" "}
                  ({linkSuccess.data.applied_tariff_tier}) • Éligibilité club informative :{" "}
                  {linkSuccess.data.member_eligibility.is_eligible
                    ? `éligible (${linkSuccess.data.member_eligibility.eligible_plan_code || "abonnement actif"})`
                    : "non éligible au tarif membre"}
                  .
                </p>
              </div>
            )}

            {isEventCancelled ? (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-brand-white/5 border border-brand-white/10 text-xs text-brand-white/70">
                <Lock size={14} className="shrink-0 mt-0.5 text-red-300" />
                <span>
                  Événement annulé : le rattachement à un compte membre est désactivé.
                </span>
              </div>
            ) : isReassignmentLocked ? (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-brand-white/5 border border-brand-white/10 text-xs text-brand-white/70">
                <Lock size={14} className="shrink-0 mt-0.5 text-amber-300" />
                <span>
                  Cette inscription est déjà rattachée au compte{" "}
                  <span className="font-mono text-brand-white">
                    {registration.participant_user_id}
                  </span>{" "}
                  et ne peut plus être réassignée (tarif membre, payée, annulée ou remboursée).
                </span>
              </div>
            ) : (
              <>
                <form onSubmit={handleSearchMembers} className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search
                      size={14}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-white/40"
                    />
                    <input
                      type="text"
                      value={memberQuery}
                      onChange={(e) => setMemberQuery(e.target.value)}
                      placeholder="Rechercher un membre actif par nom, prénom ou e-mail..."
                      className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg pl-8 pr-3 py-2 text-xs text-brand-white placeholder:text-brand-white/35 focus:outline-none focus:border-brand-blue"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isSearchingMembers}
                    className="px-3.5 py-2 rounded-lg bg-brand-white/10 hover:bg-brand-white/15 text-brand-white text-xs font-heading font-bold uppercase tracking-wider border border-brand-white/15 transition-colors disabled:opacity-50"
                  >
                    {isSearchingMembers ? "Recherche..." : "Rechercher"}
                  </button>
                </form>

                {memberSearchError && (
                  <div className="flex items-center gap-2 p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-xs">
                    <AlertCircle size={14} className="shrink-0" />
                    <span>{memberSearchError}</span>
                  </div>
                )}

                {hasSearchedMembers && !memberSearchError && (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {memberResults.length === 0 ? (
                      <p className="text-xs text-brand-white/50 py-2">
                        Aucun compte membre actif trouvé pour cette recherche.
                      </p>
                    ) : (
                      memberResults.map((member) => {
                        const isCurrentlyLinked =
                          registration.participant_user_id === member.userId;
                        const isSelected = selectedMemberToLink?.userId === member.userId;
                        return (
                          <div
                            key={member.userId}
                            className={`flex items-center justify-between gap-3 p-2.5 rounded-lg border text-xs transition-colors ${
                              isSelected
                                ? "bg-brand-blue/15 border-brand-blue/50"
                                : "bg-[#0c1322] border-brand-white/10"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-brand-white truncate">
                                {member.fullName}
                              </div>
                              <div className="text-[11px] text-brand-white/60 truncate">
                                {member.email}
                                {member.phone ? ` • ${member.phone}` : ""}
                              </div>
                            </div>
                            {isCurrentlyLinked ? (
                              <span className="text-[10px] font-bold uppercase text-[#4ade80] shrink-0">
                                Déjà lié
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedMemberToLink(member);
                                  setLinkError(null);
                                }}
                                className="px-2.5 py-1 rounded bg-brand-blue/15 hover:bg-brand-blue/25 text-brand-blue text-[11px] font-heading font-bold uppercase tracking-wider border border-brand-blue/30 shrink-0"
                              >
                                {isSelected ? "Sélectionné" : "Sélectionner"}
                              </button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}

                {/* Étape de confirmation explicite avant rattachement */}
                {selectedMemberToLink && (
                  <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35 space-y-2.5 text-xs">
                    <p className="font-heading font-bold uppercase tracking-wider text-amber-300">
                      Confirmer le rattachement du compte membre
                    </p>
                    <p className="text-brand-white/85 leading-relaxed">
                      Vous allez rattacher{" "}
                      <strong className="text-brand-white">
                        {registration.participant_first_name} {registration.participant_last_name}
                      </strong>{" "}
                      ({registration.booking_reference}) au compte de{" "}
                      <strong className="text-brand-white">{selectedMemberToLink.fullName}</strong>{" "}
                      ({selectedMemberToLink.email}). Le tarif initial (
                      <strong className="text-brand-white">
                        {formatCentsToEuros(registration.amount_cents)}
                      </strong>
                      ) et les montants enregistrés resteront inchangés.
                    </p>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={isLinkingMember}
                        onClick={() => setSelectedMemberToLink(null)}
                        className="px-3 py-1.5 rounded-lg bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/75 text-xs font-semibold border border-brand-white/10"
                      >
                        Annuler
                      </button>
                      <button
                        type="button"
                        disabled={isLinkingMember}
                        onClick={() => void handleConfirmLinkMember()}
                        className="px-3.5 py-1.5 rounded-lg bg-brand-blue hover:bg-brand-white text-brand-black text-xs font-heading font-bold uppercase tracking-wider transition-colors disabled:opacity-50"
                      >
                        {isLinkingMember ? "Rattachement..." : "Confirmer le rattachement"}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* 4. HISTORIQUE PAIEMENTS & REMBOURSEMENTS (LECTURE SEULE SUPABASE) */}
          <div className="bg-[#070c16] border border-brand-white/10 rounded-xl p-4 space-y-3">
            <h4 className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue flex items-center gap-1.5">
              <History size={13} /> Historique des paiements &amp; remboursements (lecture seule)
            </h4>

            {registrationPayments.length === 0 && registrationRefunds.length === 0 ? (
              <p className="text-xs text-brand-white/50">
                Aucune écriture financière enregistrée pour cette inscription.
              </p>
            ) : (
              <div className="space-y-3">
                {registrationPayments.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/50">
                      Journal des paiements ({registrationPayments.length})
                    </p>
                    {registrationPayments.map((h) => {
                      const meta = getPaymentHistoryVisualMeta(h.action);
                      const displayedCents =
                        h.action === "reverted_pending"
                          ? h.previous_amount_cents
                          : h.new_amount_cents;
                      return (
                        <div
                          key={h.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg bg-[#0c1322] border border-brand-white/10 text-xs"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${meta.badgeClass}`}
                              >
                                {meta.label}
                              </span>
                              <span className="font-mono text-[10px] text-brand-white/65">
                                {h.previous_payment_status} → {h.new_payment_status}
                              </span>
                            </div>
                            <div className="text-[11px] text-brand-white/75">
                              Motif : {h.reason}
                            </div>
                            <div className="text-[10px] text-brand-white/45 font-mono">
                              Admin : {h.recorded_by}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-heading font-bold text-brand-blue">
                              {formatCentsToEuros(displayedCents)}
                            </div>
                            <div className="text-[10px] text-brand-white/45 inline-flex items-center gap-1">
                              <Clock size={10} /> {formatParisDateTime(h.created_at)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {registrationRefunds.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/50">
                      Remboursements espèces ({registrationRefunds.length})
                    </p>
                    {registrationRefunds.map((rf) => (
                      <div
                        key={rf.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg bg-brand-blue/5 border border-brand-blue/25 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="font-semibold text-brand-blue">
                            Remboursement espèces intégral
                          </div>
                          <div className="text-[11px] text-brand-white/75">
                            Motif : {rf.reason}
                          </div>
                          <div className="text-[10px] text-brand-white/45 font-mono">
                            Admin : {rf.recorded_by}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-heading font-bold text-brand-white">
                            {formatCentsToEuros(rf.refund_amount_cents)}
                          </div>
                          <div className="text-[10px] text-brand-white/45 inline-flex items-center gap-1">
                            <Calendar size={10} /> {formatParisDateTime(rf.refunded_at)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Pied de modale */}
        <div className="flex items-center justify-end p-4 border-t border-brand-white/10 bg-[#070c16]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-brand-white/5 hover:bg-brand-white/10 text-brand-white text-xs font-heading font-bold uppercase tracking-wider border border-brand-white/10 transition-colors"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
