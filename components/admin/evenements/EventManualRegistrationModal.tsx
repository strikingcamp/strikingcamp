"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  CheckCircle2,
  Plus,
  Search,
  Trash2,
  User,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import type { EventRegistrationSettings } from "@/lib/supabase/event-registration-settings";
import {
  formatCentsToEuros,
  isValidEmailBasic,
  isValidIsoDateOnly,
  MAX_ADMIN_MANUAL_PARTICIPANTS,
  MIN_ADMIN_REASON_LENGTH,
  validateAdminCreateRegistrationsInput,
  type AdminCreateEventRegistrationsResultData,
  type AdminEventOverviewEvent,
  type AdminMemberLookupOption,
} from "@/lib/supabase/event-registrations-admin";
import {
  adminCreateEventRegistrationsServerAction,
  searchMembersForEventLinkServerAction,
} from "@/app/(admin)/admin/evenements/registrations-actions";

export interface ManualParticipantDraft {
  clientKey: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  birthDate: string;
  participantUserId: string | null;
  linkedMemberLabel: string | null;
  isFree: boolean;
  notes: string;
  adminNotes: string;
}

interface EventManualRegistrationModalProps {
  event: AdminEventOverviewEvent;
  settings: EventRegistrationSettings | null;
  remainingSpots: number | null;
  onClose: () => void;
  onCreated: () => Promise<void>;
}

type WizardStep = 1 | 2 | 3 | 4;

function createEmptyParticipant(index: number): ManualParticipantDraft {
  return {
    clientKey: `part-${index}-${Date.now()}`,
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    birthDate: "",
    participantUserId: null,
    linkedMemberLabel: null,
    isFree: false,
    notes: "",
    adminNotes: "",
  };
}

/**
 * Calcule uniquement un aperçu indicatif (jamais envoyé au serveur) basé sur
 * les tarifs officiels de `event_registration_settings`.
 * La tarification définitive et l'éligibilité membre sont toujours calculées par PostgreSQL.
 */
export function buildIndicativePricePreview(
  participants: ManualParticipantDraft[],
  settings: EventRegistrationSettings | null
): {
  minTotalCents: number;
  maxTotalCents: number;
  hasServerVerifiedMemberEligibility: boolean;
  perParticipantLabels: string[];
} {
  const memberCents = settings?.memberPriceCents ?? null;
  const externalCents = settings?.externalPriceCents ?? null;
  const allowExternal = settings?.allowExternalRegistration ?? true;

  let minTotalCents = 0;
  let maxTotalCents = 0;
  let hasServerVerifiedMemberEligibility = false;
  const perParticipantLabels: string[] = [];

  for (const p of participants) {
    if (p.isFree) {
      perParticipantLabels.push("Gratuit (0 € — gratuité individuelle)");
      continue;
    }

    if (p.participantUserId) {
      hasServerVerifiedMemberEligibility = true;
      const m = memberCents ?? 0;
      const e = allowExternal ? (externalCents ?? m) : m;
      minTotalCents += Math.min(m, e);
      maxTotalCents += Math.max(m, e);

      if (allowExternal && externalCents !== null && memberCents !== null && externalCents !== memberCents) {
        perParticipantLabels.push(
          `Vérifié par PostgreSQL : ${formatCentsToEuros(memberCents)} (si abonné éligible) ou ${formatCentsToEuros(externalCents)} (tarif externe)`
        );
      } else if (memberCents !== null) {
        perParticipantLabels.push(
          `Tarif membre vérifié par PostgreSQL (${formatCentsToEuros(memberCents)})`
        );
      } else {
        perParticipantLabels.push("Calculé côté serveur");
      }
    } else {
      if (!allowExternal) {
        perParticipantLabels.push("Externes désactivés (sera refusé côté serveur)");
      } else if (externalCents !== null) {
        minTotalCents += externalCents;
        maxTotalCents += externalCents;
        perParticipantLabels.push(`Tarif externe (${formatCentsToEuros(externalCents)})`);
      } else {
        perParticipantLabels.push("Tarif externe non configuré");
      }
    }
  }

  return {
    minTotalCents,
    maxTotalCents,
    hasServerVerifiedMemberEligibility,
    perParticipantLabels,
  };
}

export default function EventManualRegistrationModal({
  event,
  settings,
  remainingSpots,
  onClose,
  onCreated,
}: EventManualRegistrationModalProps) {
  const [step, setStep] = useState<WizardStep>(1);

  // ── Étape 1 : Responsable du dossier ──
  const [bookerFirstName, setBookerFirstName] = useState("");
  const [bookerLastName, setBookerLastName] = useState("");
  const [bookerEmail, setBookerEmail] = useState("");
  const [bookerPhone, setBookerPhone] = useState("");
  const [bookerUserId, setBookerUserId] = useState<string | null>(null);
  const [bookerLinkedLabel, setBookerLinkedLabel] = useState<string | null>(null);

  // Recherche membre réutilisable (pour responsable OU pour un participant ciblé)
  const [memberPickerTarget, setMemberPickerTarget] = useState<"booker" | number | null>(null);
  const [memberSearchQuery, setMemberSearchQuery] = useState("");
  const [memberSearchResults, setMemberSearchResults] = useState<AdminMemberLookupOption[]>([]);
  const [isSearchingMembers, setIsSearchingMembers] = useState(false);
  const [memberSearchError, setMemberSearchError] = useState<string | null>(null);
  const [hasSearchedMembers, setHasSearchedMembers] = useState(false);

  // ── Étape 2 : Participants (1 à 20) ──
  const [participants, setParticipants] = useState<ManualParticipantDraft[]>(() => [
    createEmptyParticipant(1),
  ]);

  // ── Étape 3 : Paiement espèces immédiat optionnel ──
  const [markPaidImmediately, setMarkPaidImmediately] = useState(false);
  const [paymentReason, setPaymentReason] = useState(
    "Encaissement espèces immédiat à l'accueil"
  );

  // ── Soumission & anti-doublon ──
  const [stepError, setStepError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdResult, setCreatedResult] =
    useState<AdminCreateEventRegistrationsResultData | null>(null);
  const submitLockRef = useRef(false);

  const isLimitedCapacity = settings?.capacityMode === "limited";
  const maxAllowedByCapacity =
    isLimitedCapacity && remainingSpots !== null
      ? Math.min(MAX_ADMIN_MANUAL_PARTICIPANTS, Math.max(remainingSpots, 0))
      : MAX_ADMIN_MANUAL_PARTICIPANTS;
  const exceedsRemainingCapacity =
    isLimitedCapacity && remainingSpots !== null && participants.length > remainingSpots;

  const pricePreview = useMemo(
    () => buildIndicativePricePreview(participants, settings),
    [participants, settings]
  );

  const allFree = useMemo(
    () => participants.every((p) => p.isFree),
    [participants]
  );

  const handleOpenMemberPicker = (target: "booker" | number) => {
    setMemberPickerTarget(target);
    setMemberSearchQuery("");
    setMemberSearchResults([]);
    setMemberSearchError(null);
    setHasSearchedMembers(false);
  };

  const handleRunMemberSearch = async () => {
    setIsSearchingMembers(true);
    setMemberSearchError(null);
    try {
      const res = await searchMembersForEventLinkServerAction(memberSearchQuery);
      if (!res.success || !res.data) {
        setMemberSearchError(res.error || "Impossible de rechercher les membres.");
        setMemberSearchResults([]);
      } else {
        setMemberSearchResults(res.data);
      }
      setHasSearchedMembers(true);
    } catch (err) {
      setMemberSearchError((err as Error)?.message || "Erreur inattendue.");
      setMemberSearchResults([]);
    } finally {
      setIsSearchingMembers(false);
    }
  };

  const handleSelectMember = (member: AdminMemberLookupOption) => {
    if (memberPickerTarget === "booker") {
      setBookerUserId(member.userId);
      setBookerLinkedLabel(`${member.fullName} (${member.email})`);
      if (!bookerFirstName.trim()) setBookerFirstName(member.firstName);
      if (!bookerLastName.trim()) setBookerLastName(member.lastName);
      if (!bookerEmail.trim()) setBookerEmail(member.email);
      if (!bookerPhone.trim() && member.phone) setBookerPhone(member.phone);
      setMemberPickerTarget(null);
      return;
    }

    if (typeof memberPickerTarget === "number") {
      const targetIdx = memberPickerTarget;
      setParticipants((prev) =>
        prev.map((item, idx) =>
          idx === targetIdx
            ? {
                ...item,
                participantUserId: member.userId,
                linkedMemberLabel: `${member.fullName} (${member.email})`,
                firstName: item.firstName.trim() ? item.firstName : member.firstName,
                lastName: item.lastName.trim() ? item.lastName : member.lastName,
                email: item.email.trim() ? item.email : member.email,
                phone: item.phone.trim() ? item.phone : (member.phone || ""),
              }
            : item
        )
      );
      setMemberPickerTarget(null);
    }
  };

  const updateParticipant = <K extends keyof ManualParticipantDraft>(
    index: number,
    key: K,
    value: ManualParticipantDraft[K]
  ) => {
    setParticipants((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [key]: value } : item))
    );
  };

  const handleAddParticipant = () => {
    if (participants.length >= MAX_ADMIN_MANUAL_PARTICIPANTS) return;
    setStepError(null);
    setParticipants((prev) => [...prev, createEmptyParticipant(prev.length + 1)]);
  };

  const handleRemoveParticipant = (index: number) => {
    if (participants.length <= 1) return;
    if (memberPickerTarget === index) setMemberPickerTarget(null);
    setParticipants((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleCopyBookerToFirstParticipant = () => {
    setParticipants((prev) =>
      prev.map((item, idx) =>
        idx === 0
          ? {
              ...item,
              firstName: bookerFirstName.trim(),
              lastName: bookerLastName.trim(),
              email: bookerEmail.trim(),
              phone: bookerPhone.trim(),
              participantUserId: bookerUserId,
              linkedMemberLabel: bookerLinkedLabel,
            }
          : item
      )
    );
  };

  const validateStep1 = (): string | null => {
    if (!bookerFirstName.trim() || !bookerLastName.trim()) {
      return "Le prénom et le nom du responsable sont obligatoires.";
    }
    if (!isValidEmailBasic(bookerEmail)) {
      return "L'adresse e-mail du responsable est invalide.";
    }
    if (bookerPhone.trim().length < 6) {
      return "Le numéro de téléphone du responsable doit contenir au moins 6 caractères.";
    }
    return null;
  };

  const validateStep2 = (): string | null => {
    if (
      participants.length < 1 ||
      participants.length > MAX_ADMIN_MANUAL_PARTICIPANTS
    ) {
      return `Le nombre de participants doit être compris entre 1 et ${MAX_ADMIN_MANUAL_PARTICIPANTS}.`;
    }
    if (exceedsRemainingCapacity) {
      return `Capacité insuffisante : il reste ${remainingSpots} place(s) disponible(s) pour ${participants.length} participant(s) saisi(s).`;
    }

    const seenUsers = new Set<string>();
    for (let i = 0; i < participants.length; i++) {
      const p = participants[i];
      const label = `#${i + 1}`;
      if (!p.firstName.trim() || !p.lastName.trim()) {
        return `Le prénom et le nom sont obligatoires pour le participant ${label}.`;
      }
      if (p.email.trim() && !isValidEmailBasic(p.email)) {
        return `L'adresse e-mail du participant ${label} est invalide.`;
      }
      if (p.birthDate.trim() && !isValidIsoDateOnly(p.birthDate)) {
        return `La date de naissance du participant ${label} est invalide (format AAAA-MM-JJ).`;
      }
      if (p.participantUserId) {
        if (seenUsers.has(p.participantUserId)) {
          return `Le même compte membre est sélectionné plusieurs fois dans ce dossier (participant ${label}).`;
        }
        seenUsers.add(p.participantUserId);
      }
      if (settings && !settings.allowExternalRegistration && !p.participantUserId) {
        return `Les inscriptions externes sont désactivées pour cet événement (participant ${label} sans compte membre).`;
      }
    }
    return null;
  };

  const validateStep3 = (): string | null => {
    if (markPaidImmediately && !allFree) {
      if (paymentReason.trim().length < MIN_ADMIN_REASON_LENGTH) {
        return `Un motif d'encaissement d'au moins ${MIN_ADMIN_REASON_LENGTH} caractères est obligatoire.`;
      }
    }
    return null;
  };

  const handleNextStep = () => {
    setStepError(null);
    setMemberPickerTarget(null);

    if (step === 1) {
      const err = validateStep1();
      if (err) {
        setStepError(err);
        return;
      }
      setStep(2);
      return;
    }

    if (step === 2) {
      const err = validateStep2();
      if (err) {
        setStepError(err);
        return;
      }
      setStep(3);
      return;
    }

    if (step === 3) {
      const err = validateStep3();
      if (err) {
        setStepError(err);
        return;
      }
      setStep(4);
    }
  };

  const handleConfirmSubmit = async () => {
    // Verrou synchrone anti-double-clic / anti-doublon
    if (submitLockRef.current || createdResult) return;

    setStepError(null);
    const inputPayload = {
      eventId: event.id,
      booker: {
        firstName: bookerFirstName.trim(),
        lastName: bookerLastName.trim(),
        email: bookerEmail.trim(),
        phone: bookerPhone.trim(),
        userId: bookerUserId,
      },
      participants: participants.map((p) => ({
        firstName: p.firstName.trim(),
        lastName: p.lastName.trim(),
        email: p.email.trim() || null,
        phone: p.phone.trim() || null,
        birthDate: p.birthDate.trim() || null,
        participantUserId: p.participantUserId,
        isFree: p.isFree,
        notes: p.notes.trim() || null,
        adminNotes: p.adminNotes.trim() || null,
      })),
      markPaidImmediately: markPaidImmediately && !allFree,
      paymentReason: markPaidImmediately && !allFree ? paymentReason.trim() : null,
    };

    const fullValidation = validateAdminCreateRegistrationsInput(inputPayload);
    if (!fullValidation.ok) {
      setStepError(fullValidation.error);
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);

    try {
      const res = await adminCreateEventRegistrationsServerAction(inputPayload);
      if (!res.success || !res.data) {
        setStepError(res.error || "Impossible d'enregistrer ces inscriptions.");
        submitLockRef.current = false;
        setIsSubmitting(false);
        return;
      }

      setCreatedResult(res.data);
      await onCreated();
    } catch (err) {
      setStepError((err as Error)?.message || "Erreur inattendue lors de l'enregistrement.");
      submitLockRef.current = false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const stepsMeta: Array<{ num: WizardStep; label: string }> = [
    { num: 1, label: "1. Responsable" },
    { num: 2, label: `2. Participants (${participants.length})` },
    { num: 3, label: "3. Paiement" },
    { num: 4, label: "4. Confirmation" },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-brand-black/80 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-manual-reg-title"
    >
      <div className="bg-[#0c1322] border border-brand-white/15 rounded-2xl max-w-3xl w-full shadow-2xl overflow-hidden my-6">
        {/* En-tête */}
        <div className="flex items-center justify-between gap-4 p-5 border-b border-brand-white/10 bg-[#070c16]">
          <div className="min-w-0">
            <h3
              id="event-manual-reg-title"
              className="text-lg font-heading font-bold uppercase tracking-wider text-brand-white"
            >
              Ajouter des participants manuellement
            </h3>
            <p className="text-xs text-brand-white/55 mt-0.5 truncate">
              {event.title}
              {isLimitedCapacity && remainingSpots !== null
                ? ` • ${remainingSpots} place${remainingSpots > 1 ? "s" : ""} restante${remainingSpots > 1 ? "s" : ""}`
                : " • Capacité illimitée"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la modale d'ajout manuel"
            className="p-1.5 rounded-lg text-brand-white/60 hover:text-brand-white hover:bg-brand-white/10 transition-colors shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Écran de succès définitif après création (montants officiels PostgreSQL, double soumission impossible) */}
        {createdResult ? (
          <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
            <div className="p-4 rounded-xl bg-[#22c55e]/10 border border-[#22c55e]/30 text-[#4ade80] space-y-1">
              <div className="flex items-center gap-2 text-sm font-heading font-bold uppercase tracking-wider">
                <CheckCircle2 size={18} /> Inscription manuelle enregistrée avec succès
              </div>
              <p className="text-xs text-brand-white/80">
                Dossier créé :{" "}
                <strong className="font-mono text-brand-white">
                  {createdResult.group_reference}
                </strong>{" "}
                ({createdResult.registrations.length} participant
                {createdResult.registrations.length > 1 ? "s" : ""}). Tarifs et montants officiels
                calculés par PostgreSQL :
              </p>
            </div>

            <div className="space-y-2">
              {createdResult.registrations.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-lg bg-[#070c16] border border-brand-white/10 text-xs"
                >
                  <div>
                    <div className="font-semibold text-brand-white">
                      {r.participant_first_name} {r.participant_last_name}{" "}
                      <span className="font-mono text-brand-blue ml-1">{r.booking_reference}</span>
                    </div>
                    <div className="text-[11px] text-brand-white/55 mt-0.5">
                      Type : {r.participant_type === "member" ? "Membre" : "Externe"} • Tarif :{" "}
                      {r.applied_tariff_tier}
                      {r.applied_plan_code ? ` (${r.applied_plan_code})` : ""}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-heading font-bold text-sm text-brand-white">
                      {formatCentsToEuros(r.amount_cents)}
                    </div>
                    <div className="text-[10px] text-brand-white/60">
                      {r.payment_status === "paid"
                        ? `Payé espèces (${formatCentsToEuros(r.paid_amount_cents)})`
                        : r.payment_status === "not_applicable"
                          ? "Gratuit"
                          : "En attente (espèces)"}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end pt-3 border-t border-brand-white/10">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-lg bg-brand-blue hover:bg-brand-white text-brand-black text-xs font-heading font-bold uppercase tracking-wider transition-colors"
              >
                Fermer et voir le tableau
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Barre d'étapes */}
            <div className="grid grid-cols-2 sm:grid-cols-4 border-b border-brand-white/10 bg-[#090f1d]">
              {stepsMeta.map((s) => (
                <div
                  key={s.num}
                  className={`px-3 py-2.5 text-center text-[11px] font-heading font-bold uppercase tracking-wider border-b-2 transition-colors ${
                    step === s.num
                      ? "border-brand-blue text-brand-blue bg-brand-blue/5"
                      : step > s.num
                        ? "border-[#22c55e]/60 text-[#4ade80]"
                        : "border-transparent text-brand-white/40"
                  }`}
                >
                  {s.label}
                </div>
              ))}
            </div>

            {/* Contenu de l'étape */}
            <div className="p-6 space-y-5 max-h-[68vh] overflow-y-auto">
              {stepError && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-xs">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{stepError}</span>
                </div>
              )}

              {/* Sélecteur de compte membre existant (inline, aucune création automatique) */}
              {memberPickerTarget !== null && (
                <div className="p-4 rounded-xl bg-[#070c16] border border-brand-blue/40 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue">
                      {memberPickerTarget === "booker"
                        ? "Associer un compte membre au responsable"
                        : `Associer un compte membre au participant #${memberPickerTarget + 1}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setMemberPickerTarget(null)}
                      className="text-xs text-brand-white/50 hover:text-brand-white"
                    >
                      Fermer
                    </button>
                  </div>

                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Search
                        size={14}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-white/40"
                      />
                      <input
                        type="text"
                        value={memberSearchQuery}
                        onChange={(e) => setMemberSearchQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void handleRunMemberSearch();
                          }
                        }}
                        placeholder="Nom, prénom ou e-mail d'un membre actif..."
                        className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg pl-8 pr-3 py-2 text-xs text-brand-white placeholder:text-brand-white/35 focus:outline-none focus:border-brand-blue"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={isSearchingMembers}
                      onClick={() => void handleRunMemberSearch()}
                      className="px-3 py-2 rounded-lg bg-brand-blue/15 hover:bg-brand-blue/25 text-brand-blue text-xs font-heading font-bold uppercase tracking-wider border border-brand-blue/35 disabled:opacity-50"
                    >
                      {isSearchingMembers ? "..." : "Rechercher"}
                    </button>
                  </div>

                  {memberSearchError && (
                    <p className="text-xs text-red-300">{memberSearchError}</p>
                  )}

                  {hasSearchedMembers && !memberSearchError && (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {memberSearchResults.length === 0 ? (
                        <p className="text-xs text-brand-white/50">
                          Aucun compte membre actif trouvé.
                        </p>
                      ) : (
                        memberSearchResults.map((m) => (
                          <div
                            key={m.userId}
                            className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#0c1322] border border-brand-white/10 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-brand-white truncate">
                                {m.fullName}
                              </div>
                              <div className="text-[11px] text-brand-white/55 truncate">
                                {m.email}
                                {m.phone ? ` • ${m.phone}` : ""}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleSelectMember(m)}
                              className="px-2.5 py-1 rounded bg-brand-blue text-brand-black text-[11px] font-heading font-bold uppercase tracking-wider shrink-0"
                            >
                              Choisir
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ── ÉTAPE 1 : RESPONSABLE DE RÉSERVATION ── */}
              {step === 1 && (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue">
                        Responsable du dossier de réservation
                      </h4>
                      <p className="text-[11px] text-brand-white/50 mt-0.5">
                        Coordonnées principales du dossier (`DOS-...`). Sert de contact par défaut pour les participants sans e-mail ou téléphone propre.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleOpenMemberPicker("booker")}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-brand-white/5 hover:bg-brand-white/10 text-brand-white text-[11px] font-semibold border border-brand-white/15 self-start sm:self-auto"
                    >
                      <UserCheck size={12} className="text-brand-blue" />
                      Associer un compte membre
                    </button>
                  </div>

                  {bookerUserId && (
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-brand-blue/10 border border-brand-blue/30 text-xs">
                      <span className="text-brand-blue font-medium">
                        Compte responsable lié : {bookerLinkedLabel || bookerUserId}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setBookerUserId(null);
                          setBookerLinkedLabel(null);
                        }}
                        className="text-[11px] text-brand-white/60 hover:text-red-300"
                      >
                        Retirer
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5">
                        Prénom <span className="text-brand-blue">*</span>
                      </label>
                      <input
                        type="text"
                        value={bookerFirstName}
                        onChange={(e) => setBookerFirstName(e.target.value)}
                        placeholder="Ex: Karim"
                        className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5">
                        Nom <span className="text-brand-blue">*</span>
                      </label>
                      <input
                        type="text"
                        value={bookerLastName}
                        onChange={(e) => setBookerLastName(e.target.value)}
                        placeholder="Ex: Mansour"
                        className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5">
                        Adresse e-mail <span className="text-brand-blue">*</span>
                      </label>
                      <input
                        type="email"
                        value={bookerEmail}
                        onChange={(e) => setBookerEmail(e.target.value)}
                        placeholder="Ex: karim@email.fr"
                        className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5">
                        Téléphone <span className="text-brand-blue">*</span>
                      </label>
                      <input
                        type="tel"
                        value={bookerPhone}
                        onChange={(e) => setBookerPhone(e.target.value)}
                        placeholder="Ex: 06 12 34 56 78"
                        className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* ── ÉTAPE 2 : PARTICIPANTS (1 À 20) ── */}
              {step === 2 && (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue flex items-center gap-1.5">
                        <Users size={13} /> Participants du dossier ({participants.length} /{" "}
                        {MAX_ADMIN_MANUAL_PARTICIPANTS})
                      </h4>
                      <p className="text-[11px] text-brand-white/50 mt-0.5">
                        1 participant = 1 place. Limite stricte de 20 participants par opération.
                        {isLimitedCapacity && remainingSpots !== null
                          ? ` Capacité restante : ${remainingSpots} place(s).`
                          : ""}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={handleCopyBookerToFirstParticipant}
                        className="px-2.5 py-1.5 rounded-lg bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/80 text-[11px] font-semibold border border-brand-white/10"
                      >
                        Reprendre le responsable (#1)
                      </button>

                      <button
                        type="button"
                        disabled={
                          participants.length >= MAX_ADMIN_MANUAL_PARTICIPANTS ||
                          (isLimitedCapacity &&
                            remainingSpots !== null &&
                            participants.length >= maxAllowedByCapacity)
                        }
                        onClick={handleAddParticipant}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-blue hover:bg-brand-white text-brand-black text-[11px] font-heading font-bold uppercase tracking-wider transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Plus size={13} /> Ajouter un participant
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {participants.map((p, idx) => (
                      <div
                        key={p.clientKey}
                        className="p-4 rounded-xl bg-[#070c16] border border-brand-white/10 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand-white/5 pb-2">
                          <span className="text-xs font-heading font-bold uppercase tracking-wider text-brand-white flex items-center gap-1.5">
                            <User size={12} className="text-brand-blue" /> Participant #{idx + 1}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleOpenMemberPicker(idx)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-brand-blue/10 hover:bg-brand-blue/20 text-brand-blue text-[10px] font-heading font-bold uppercase tracking-wider border border-brand-blue/30"
                            >
                              <UserCheck size={11} />
                              {p.participantUserId ? "Changer compte membre" : "Lier compte membre"}
                            </button>
                            {participants.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveParticipant(idx)}
                                aria-label={`Supprimer le participant #${idx + 1}`}
                                className="p-1 rounded text-brand-white/45 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </div>

                        {p.participantUserId && (
                          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-brand-blue/10 border border-brand-blue/25 text-[11px]">
                            <span className="text-brand-blue">
                              Compte membre lié : {p.linkedMemberLabel || p.participantUserId} (éligibilité tarif membre vérifiée par PostgreSQL)
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                updateParticipant(idx, "participantUserId", null);
                                updateParticipant(idx, "linkedMemberLabel", null);
                              }}
                              className="text-[10px] text-brand-white/60 hover:text-red-300"
                            >
                              Retirer
                            </button>
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div>
                            <label className="block text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/70 mb-1">
                              Prénom <span className="text-brand-blue">*</span>
                            </label>
                            <input
                              type="text"
                              value={p.firstName}
                              onChange={(e) => updateParticipant(idx, "firstName", e.target.value)}
                              placeholder="Prénom"
                              className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/70 mb-1">
                              Nom <span className="text-brand-blue">*</span>
                            </label>
                            <input
                              type="text"
                              value={p.lastName}
                              onChange={(e) => updateParticipant(idx, "lastName", e.target.value)}
                              placeholder="Nom"
                              className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/70 mb-1">
                              E-mail (optionnel)
                            </label>
                            <input
                              type="email"
                              value={p.email}
                              onChange={(e) => updateParticipant(idx, "email", e.target.value)}
                              placeholder="Défaut : responsable"
                              className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/70 mb-1">
                              Téléphone (optionnel)
                            </label>
                            <input
                              type="tel"
                              value={p.phone}
                              onChange={(e) => updateParticipant(idx, "phone", e.target.value)}
                              placeholder="Défaut : responsable"
                              className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                          <div>
                            <label className="block text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/70 mb-1">
                              Date de naissance
                            </label>
                            <input
                              type="date"
                              value={p.birthDate}
                              onChange={(e) => updateParticipant(idx, "birthDate", e.target.value)}
                              className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white focus:outline-none focus:border-brand-blue [color-scheme:dark]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/70 mb-1">
                              Notes internes admin
                            </label>
                            <input
                              type="text"
                              value={p.adminNotes}
                              onChange={(e) => updateParticipant(idx, "adminNotes", e.target.value)}
                              placeholder="Optionnel"
                              className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                            />
                          </div>
                          <label className="flex items-center gap-2 p-2 rounded-lg bg-[#0c1322] border border-brand-white/10 cursor-pointer hover:border-brand-blue/30 text-xs">
                            <input
                              type="checkbox"
                              checked={p.isFree}
                              onChange={(e) => updateParticipant(idx, "isFree", e.target.checked)}
                              className="rounded border-brand-white/20 text-brand-blue focus:ring-brand-blue"
                            />
                            <span className="text-brand-white/85">Gratuité individuelle (0 €)</span>
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ── ÉTAPE 3 : PAIEMENT ESPÈCES UNIQUEMENT ── */}
              {step === 3 && (
                <div className="space-y-4">
                  <div>
                    <h4 className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue flex items-center gap-1.5">
                      <Banknote size={14} /> Traitement du paiement (espèces uniquement)
                    </h4>
                    <p className="text-[11px] text-brand-white/55 mt-0.5">
                      Aucun paiement en ligne n&apos;est proposé. Vous pouvez laisser les inscriptions en attente de règlement sur place ou enregistrer immédiatement un encaissement intégral en espèces.
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-[#070c16] border border-brand-white/10 space-y-3">
                    <label
                      className={`flex items-start gap-3 ${
                        allFree ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={allFree}
                        checked={markPaidImmediately && !allFree}
                        onChange={(e) => setMarkPaidImmediately(e.target.checked)}
                        className="mt-0.5 rounded border-brand-white/20 text-brand-blue focus:ring-brand-blue"
                      />
                      <div className="text-xs">
                        <span className="font-heading font-bold uppercase tracking-wider text-brand-white block">
                          Déclarer les inscriptions payées immédiatement en espèces
                        </span>
                        <p className="text-[11px] text-brand-white/55 mt-0.5">
                          {allFree
                            ? "Tous les participants sélectionnés sont en gratuité (0 €) : aucun encaissement requis."
                            : "Enregistre l'encaissement espèces intégral et crée automatiquement les écritures immuables dans l'historique financier."}
                        </p>
                      </div>
                    </label>

                    {markPaidImmediately && !allFree && (
                      <div className="pt-2 border-t border-brand-white/5">
                        <label
                          htmlFor="manual-payment-reason"
                          className="block text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
                        >
                          Motif d&apos;encaissement espèces (traçabilité financière){" "}
                          <span className="text-brand-blue">*</span>
                        </label>
                        <input
                          id="manual-payment-reason"
                          type="text"
                          value={paymentReason}
                          onChange={(e) => setPaymentReason(e.target.value)}
                          placeholder="Ex: Encaissement espèces immédiat à l'accueil"
                          className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                        />
                        <p className="text-[10px] text-brand-white/45 mt-1">
                          Minimum {MIN_ADMIN_REASON_LENGTH} caractères requis pour le journal `event_payment_history`.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ── ÉTAPE 4 : CONFIRMATION & RÉCAPITULATIF ── */}
              {step === 4 && (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-[#070c16] border border-brand-white/10 space-y-3 text-xs">
                    <h4 className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue">
                      Récapitulatif avant enregistrement
                    </h4>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-3 border-b border-brand-white/5">
                      <div>
                        <span className="block text-[10px] uppercase text-brand-white/45">
                          Événement
                        </span>
                        <strong className="text-brand-white">{event.title}</strong>
                      </div>
                      <div>
                        <span className="block text-[10px] uppercase text-brand-white/45">
                          Responsable du dossier
                        </span>
                        <strong className="text-brand-white">
                          {bookerFirstName.trim()} {bookerLastName.trim()}
                        </strong>
                        <span className="block text-[11px] text-brand-white/60">
                          {bookerEmail.trim()} • {bookerPhone.trim()}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] uppercase text-brand-white/45">
                          Nombre de participants
                        </span>
                        <strong className="text-brand-white">
                          {participants.length} participant{participants.length > 1 ? "s" : ""} (
                          {participants.length > 1 ? "Dossier de groupe" : "Dossier individuel"})
                        </strong>
                      </div>
                      <div>
                        <span className="block text-[10px] uppercase text-brand-white/45">
                          Mode de traitement du paiement
                        </span>
                        <strong className="text-brand-white">
                          {allFree
                            ? "Gratuit (aucun règlement)"
                            : markPaidImmediately
                              ? `Payé immédiatement en espèces — « ${paymentReason.trim()} »`
                              : "En attente de règlement espèces sur place"}
                        </strong>
                      </div>
                    </div>

                    {/* Liste des participants + tarif indicatif */}
                    <div className="space-y-2">
                      <span className="block text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/55">
                        Participants ({participants.length})
                      </span>
                      {participants.map((p, idx) => (
                        <div
                          key={p.clientKey}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 p-2.5 rounded-lg bg-[#0c1322] border border-brand-white/10"
                        >
                          <div>
                            <strong className="text-brand-white">
                              #{idx + 1} — {p.firstName.trim()} {p.lastName.trim()}
                            </strong>
                            <span className="block text-[11px] text-brand-white/55">
                              {p.email.trim() || bookerEmail.trim()} •{" "}
                              {p.phone.trim() || bookerPhone.trim()}
                              {p.participantUserId ? " • Compte membre lié" : " • Externe"}
                            </span>
                          </div>
                          <span className="text-[11px] text-brand-blue font-medium">
                            {pricePreview.perParticipantLabels[idx]}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* Total attendu indicatif (rappel source de vérité PostgreSQL) */}
                    <div className="pt-3 border-t border-brand-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <span className="text-[11px] text-brand-white/60">
                        Total attendu (indicatif — calcul définitif effectué exclusivement par PostgreSQL) :
                      </span>
                      <strong className="text-base font-heading font-black text-brand-blue">
                        {pricePreview.minTotalCents === pricePreview.maxTotalCents
                          ? formatCentsToEuros(pricePreview.minTotalCents)
                          : `${formatCentsToEuros(pricePreview.minTotalCents)} – ${formatCentsToEuros(pricePreview.maxTotalCents)}`}
                      </strong>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Pied de navigation */}
            <div className="flex items-center justify-between gap-3 p-4 border-t border-brand-white/10 bg-[#070c16]">
              <div>
                {step > 1 ? (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => {
                      setStepError(null);
                      setStep((prev) => (prev - 1) as WizardStep);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/80 text-xs font-semibold border border-brand-white/10 disabled:opacity-40"
                  >
                    <ArrowLeft size={13} /> Précédent
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3.5 py-2 rounded-lg bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/75 text-xs font-semibold border border-brand-white/10"
                  >
                    Annuler
                  </button>
                )}
              </div>

              <div>
                {step < 4 ? (
                  <button
                    type="button"
                    onClick={handleNextStep}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand-blue hover:bg-brand-white text-brand-black text-xs font-heading font-bold uppercase tracking-wider transition-colors"
                  >
                    Suivant <ArrowRight size={13} />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void handleConfirmSubmit()}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-brand-blue hover:bg-brand-white text-brand-black text-xs font-heading font-bold uppercase tracking-wider shadow-lg shadow-brand-blue/25 transition-colors disabled:opacity-50"
                  >
                    {isSubmitting
                      ? "Enregistrement..."
                      : `Confirmer (${participants.length} participant${participants.length > 1 ? "s" : ""})`}
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
