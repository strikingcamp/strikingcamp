"use client";

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Phone,
  Plus,
  Shield,
  Trash2,
  User,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import type { ClubEvent } from "@/data/events";
import { cn } from "@/lib/utils";
import {
  formatCentsToEuros,
  isValidEmailBasic,
} from "@/lib/supabase/event-registrations-admin";
import {
  MAX_PUBLIC_PARTICIPANTS_HARD_LIMIT,
  validatePublicEventRegistrationInput,
  type CreatePublicEventRegistrationInput,
  type PublicCreateRegistrationResult,
  type PublicEventAvailability,
  type PublicEventMemberPrefill,
} from "@/lib/supabase/event-registrations-public";
import { createPublicEventRegistrationAction } from "@/app/evenements/actions";

interface CompanionDraft {
  clientKey: string;
  firstName: string;
  lastName: string;
}

interface EventRegistrationModalProps {
  event: ClubEvent;
  availability: PublicEventAvailability;
  memberPrefill: PublicEventMemberPrefill;
  onClose: () => void;
  onRegistrationCompleted?: () => Promise<void>;
}

type ModalStep = 1 | 2 | 3;

function createCompanionDraft(index: number, firstName = "", lastName = ""): CompanionDraft {
  return {
    clientKey: `part-${index}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    firstName,
    lastName,
  };
}

export default function EventRegistrationModal({
  event,
  availability,
  memberPrefill,
  onClose,
  onRegistrationCompleted,
}: EventRegistrationModalProps) {
  const isMember = memberPrefill.isAuthenticated;
  const allowExternal = availability.allowExternalRegistration;
  const memberOnlyEvent = !allowExternal;
  const maxAllowed = memberOnlyEvent
    ? 1
    : Math.min(
        Math.max(1, availability.maxParticipantsPerBooking || 10),
        MAX_PUBLIC_PARTICIPANTS_HARD_LIMIT
      );
  const canBookGroup = !memberOnlyEvent && maxAllowed > 1;
  const mustLoginFirst = memberOnlyEvent && !isMember;

  // ── Étapes : 1 (Formulaire) → 2 (Récapitulatif) → 3 (Confirmation) ──
  const [step, setStep] = useState<ModalStep>(1);
  const [bookingMode, setBookingMode] = useState<"individual" | "group">("individual");

  // ── Coordonnées uniques (individuel) ou coordonnées de contact (groupé) ──
  const [firstName, setFirstName] = useState(memberPrefill.firstName || "");
  const [lastName, setLastName] = useState(memberPrefill.lastName || "");
  const [email, setEmail] = useState(memberPrefill.email || "");
  const [phone, setPhone] = useState(memberPrefill.phone || "");
  const [consentContact, setConsentContact] = useState(false);

  // ── Option membre connecté uniquement (`is_self` strictement réservé aux membres) ──
  const [memberParticipatesSelf, setMemberParticipatesSelf] = useState<boolean>(isMember);

  // ── Liste des participants en mode groupé ──
  // Si membre connecté + `memberParticipatesSelf === true`, le membre est automatiquement
  // le participant #1 (zéro double saisie) et `groupEntries` contient les autres participants.
  // Sinon, `groupEntries` contient l'ensemble des participants du dossier.
  const [groupEntries, setGroupEntries] = useState<CompanionDraft[]>(() => [
    createCompanionDraft(1),
  ]);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<PublicCreateRegistrationResult | null>(null);
  const submitLockRef = useRef(false);

  // Montage portail DOM (identique à TrialBookingModal)
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  // Bloquer le scroll arrière-plan + touche Échap (identique à TrialBookingModal)
  useEffect(() => {
    document.body.style.overflow = "hidden";
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isSubmitting, onClose]);

  const includeSelfAsFirstInGroup = isMember && bookingMode === "group" && memberParticipatesSelf;
  const totalParticipantsCount =
    bookingMode === "individual"
      ? 1
      : (includeSelfAsFirstInGroup ? 1 : 0) + groupEntries.length;

  const canAddMoreParticipants = totalParticipantsCount < maxAllowed;

  const pricingSummary = useMemo(() => {
    const m = availability.memberPriceCents;
    const e = availability.externalPriceCents;
    const memberLabel = m === null ? "—" : m === 0 ? "Gratuit" : formatCentsToEuros(m);
    const externalLabel =
      !allowExternal || e === null ? null : e === 0 ? "Gratuit" : formatCentsToEuros(e);
    const compactPrice =
      externalLabel && externalLabel !== memberLabel
        ? `${memberLabel} (Membre) · ${externalLabel} (Ext.)`
        : externalLabel
          ? externalLabel
          : `${memberLabel} (Membre)`;
    return { memberLabel, externalLabel, compactPrice };
  }, [availability, allowExternal]);

  // ── Construction du payload exact attendu par `createPublicEventRegistrationAction` ──
  const buildSubmissionPayload = (): CreatePublicEventRegistrationInput => {
    const cleanFirst = firstName.trim();
    const cleanLast = lastName.trim();
    const cleanEmail = email.trim();
    const cleanPhone = phone.trim();

    if (bookingMode === "individual") {
      return {
        eventId: event.id,
        booker: {
          firstName: cleanFirst,
          lastName: cleanLast,
          email: cleanEmail,
          phone: cleanPhone,
          consentContact,
        },
        participants: [
          {
            firstName: cleanFirst,
            lastName: cleanLast,
            email: cleanEmail,
            phone: cleanPhone,
            isSelf: isMember ? (memberOnlyEvent ? true : memberParticipatesSelf) : false,
          },
        ],
      };
    }

    const participantsList: CreatePublicEventRegistrationInput["participants"] = [];
    if (includeSelfAsFirstInGroup) {
      participantsList.push({
        firstName: cleanFirst,
        lastName: cleanLast,
        email: cleanEmail,
        phone: cleanPhone,
        isSelf: true,
      });
    }

    for (const entry of groupEntries) {
      participantsList.push({
        firstName: entry.firstName.trim(),
        lastName: entry.lastName.trim(),
        email: null,
        phone: null,
        isSelf: false,
      });
    }

    return {
      eventId: event.id,
      booker: {
        firstName: cleanFirst,
        lastName: cleanLast,
        email: cleanEmail,
        phone: cleanPhone,
        consentContact,
      },
      participants: participantsList,
    };
  };

  // Bascule Individuel / Plusieurs participants sans perte de coordonnées
  const handleSwitchMode = (nextMode: "individual" | "group") => {
    if (nextMode === bookingMode) return;
    setErrorMessage(null);
    setBookingMode(nextMode);

    if (nextMode === "group") {
      if (isMember && memberParticipatesSelf) {
        // Membre #1 déjà inclus automatiquement : 1 ligne accompagnant prête = 2 participants
        setGroupEntries((prev) => (prev.length > 0 ? prev : [createCompanionDraft(1)]));
      } else {
        // Visiteur ou membre non-participant : 2 lignes prêtes, dont la #1 pré-remplie avec le contact si vide
        setGroupEntries((prev) => {
          if (prev.length >= 2) return prev;
          const firstRow =
            prev[0] && (prev[0].firstName.trim() || prev[0].lastName.trim())
              ? prev[0]
              : createCompanionDraft(1, firstName.trim(), lastName.trim());
          return [firstRow, createCompanionDraft(2)];
        });
      }
    }
  };

  const handleToggleMemberParticipatesInGroup = (checked: boolean) => {
    setErrorMessage(null);
    setMemberParticipatesSelf(checked);
    if (checked) {
      const selfF = firstName.trim().toLowerCase();
      const selfL = lastName.trim().toLowerCase();
      // Retirer une éventuelle ligne identique au membre et respecter maxAllowed
      setGroupEntries((prev) => {
        const withoutSelfDup = prev.filter(
          (row) =>
            !(
              selfF &&
              selfL &&
              row.firstName.trim().toLowerCase() === selfF &&
              row.lastName.trim().toLowerCase() === selfL
            )
        );
        const trimmed = withoutSelfDup.slice(0, Math.max(1, maxAllowed - 1));
        return trimmed.length > 0 ? trimmed : [createCompanionDraft(1)];
      });
    } else {
      setGroupEntries((prev) => (prev.length > 0 ? prev : [createCompanionDraft(1)]));
    }
  };

  const handleAddGroupEntry = () => {
    if (!canAddMoreParticipants) return;
    setErrorMessage(null);
    setGroupEntries((prev) => [...prev, createCompanionDraft(prev.length + 1)]);
  };

  const handleRemoveGroupEntry = (idx: number) => {
    const minEntries = includeSelfAsFirstInGroup ? 0 : 1;
    if (groupEntries.length <= minEntries) return;
    setErrorMessage(null);
    setGroupEntries((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleUpdateGroupEntry = (
    idx: number,
    field: "firstName" | "lastName",
    val: string
  ) => {
    setGroupEntries((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, [field]: val } : item))
    );
  };

  // Validation Étape 1 ➔ Étape 2 (Récapitulatif)
  const handleContinueToRecap = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!firstName.trim() || !lastName.trim()) {
      setErrorMessage("Veuillez renseigner votre prénom et votre nom.");
      return;
    }

    if (!isValidEmailBasic(email)) {
      setErrorMessage("Veuillez renseigner une adresse e-mail valide.");
      return;
    }

    if (phone.trim().length < 6) {
      setErrorMessage("Veuillez renseigner un numéro de téléphone valide.");
      return;
    }

    if (!consentContact) {
      setErrorMessage("Veuillez accepter d'être contacté concernant votre inscription.");
      return;
    }

    const payload = buildSubmissionPayload();
    const validation = validatePublicEventRegistrationInput(payload, {
      isAuthenticatedMember: isMember,
      maxParticipants: maxAllowed,
    });

    if (!validation.ok) {
      setErrorMessage(validation.error);
      return;
    }

    if (memberOnlyEvent && (!isMember || !payload.participants[0]?.isSelf)) {
      setErrorMessage(
        "Cet événement est réservé aux membres connectés disposant d'un abonnement éligible."
      );
      return;
    }

    setStep(2);
  };

  // Soumission finale Étape 2 ➔ Étape 3 (Confirmation)
  const handleConfirmRegistration = async () => {
    if (submitLockRef.current || confirmation) return;
    setErrorMessage(null);

    const payload = buildSubmissionPayload();
    const validation = validatePublicEventRegistrationInput(payload, {
      isAuthenticatedMember: isMember,
      maxParticipants: maxAllowed,
    });

    if (!validation.ok) {
      setErrorMessage(validation.error);
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);

    try {
      const res = await createPublicEventRegistrationAction(payload);

      if (!res.success || !res.data) {
        setErrorMessage(res.error || "Impossible de finaliser votre inscription.");
        submitLockRef.current = false;
        setIsSubmitting(false);

        if (
          res.code === "EVENT_FULL" ||
          res.code === "INSUFFICIENT_CAPACITY" ||
          res.code === "REGISTRATION_CLOSED" ||
          res.code === "EVENT_CANCELLED" ||
          res.code === "REGISTRATION_DEADLINE_PASSED"
        ) {
          void onRegistrationCompleted?.();
        }
        return;
      }

      setConfirmation(res.data);
      setStep(3);
      setIsSubmitting(false);
      await onRegistrationCompleted?.();
    } catch (err) {
      setErrorMessage(
        (err as Error)?.message || "Une erreur de communication est survenue. Veuillez réessayer."
      );
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  if (!mounted) return null;

  const recapPayload = step === 2 ? buildSubmissionPayload() : null;

  return createPortal(
    <AnimatePresence>
      <div
        className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 overflow-y-auto font-sans"
        role="dialog"
        aria-modal="true"
        aria-labelledby="event-reg-modal-title"
      >
        {/* Backdrop sombre flouté (identique à TrialBookingModal) */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => !isSubmitting && onClose()}
          className="fixed inset-0 bg-[#020817]/90 backdrop-blur-md"
        />

        {/* Conteneur principal */}
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 15 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="relative w-full max-w-xl bg-[#080e1a] border border-brand-blue/30 rounded-3xl shadow-2xl shadow-brand-blue/10 overflow-hidden my-auto z-10 max-h-[92vh] flex flex-col"
        >
          {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
              EN-TÊTE ÉPURÉ (IDENTIQUE À TRIALBOOKINGMODAL)
              ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
          <div className="relative p-5 sm:p-6 border-b border-brand-white/10 bg-gradient-to-b from-[#0c1626] to-transparent shrink-0">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                {step === 2 && !mustLoginFirst && (
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setStep(1);
                    }}
                    disabled={isSubmitting}
                    className="p-1.5 rounded-full bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/70 hover:text-brand-white transition-colors cursor-pointer shrink-0"
                    aria-label="Retour au formulaire"
                  >
                    <ChevronLeft size={18} />
                  </button>
                )}
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand-blue/15 border border-brand-blue/30 text-brand-blue text-[11px] font-heading font-black uppercase tracking-wider truncate">
                  <Calendar size={12} className="shrink-0" />
                  <span className="truncate">{event.categoryLabel || "Événement"}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => !isSubmitting && onClose()}
                disabled={isSubmitting}
                className="p-2 rounded-full bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/60 hover:text-brand-white transition-colors cursor-pointer shrink-0"
                aria-label="Fermer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-3">
              <h2
                id="event-reg-modal-title"
                className="text-xl sm:text-2xl font-heading font-black uppercase tracking-wider text-brand-white leading-tight"
              >
                {mustLoginFirst
                  ? "Accès réservé aux membres"
                  : step === 1
                    ? "Réserver votre place"
                    : step === 2
                      ? "Vérification & Confirmation"
                      : "Inscription confirmée !"}
              </h2>
              <p className="text-xs sm:text-sm text-brand-white/60 mt-0.5 truncate">
                {mustLoginFirst
                  ? event.title
                  : step === 1
                    ? event.title
                    : step === 2
                      ? "Vérifiez les détails de votre dossier avant de valider."
                      : "Votre inscription a bien été enregistrée au Striking Camp."}
              </p>
            </div>

            {/* Barre de progression légère à 2 segments */}
            {!mustLoginFirst && step < 3 && (
              <div className="flex items-center gap-1.5 mt-4 pt-3 border-t border-brand-white/5">
                {[1, 2].map((i) => (
                  <div
                    key={i}
                    className={cn(
                      "h-1.5 flex-1 rounded-full transition-all duration-300",
                      step === i
                        ? "bg-brand-blue shadow-[0_0_8px_rgba(47,174,224,0.6)]"
                        : step > i
                          ? "bg-brand-blue/60"
                          : "bg-brand-white/10"
                    )}
                  />
                ))}
              </div>
            )}
          </div>

          {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
              CORPS SCROLLABLE
              ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
          <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4">
            {/* ── CAS 0 : ÉVÉNEMENT RÉSERVÉ AUX MEMBRES (VISITEUR NON CONNECTÉ) ── */}
            {mustLoginFirst && (
              <div className="py-6 text-center space-y-5">
                <div className="w-14 h-14 rounded-full bg-brand-blue/15 border border-brand-blue/30 text-brand-blue flex items-center justify-center mx-auto">
                  <Lock size={24} />
                </div>
                <div className="space-y-2 max-w-sm mx-auto">
                  <p className="text-sm text-brand-white/80 leading-relaxed">
                    Cet événement est réservé aux membres disposant d&apos;un abonnement Striking
                    Camp éligible. Connectez-vous pour réserver votre place.
                  </p>
                  <p className="text-xs text-brand-blue font-semibold">
                    Tarif membre : {pricingSummary.memberLabel}
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                  <Link
                    href="/connexion?next=/evenements"
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-brand-blue hover:bg-brand-white text-brand-black font-heading font-black text-xs uppercase tracking-wider transition-colors shadow-lg shadow-brand-blue/20"
                  >
                    <span>Se connecter</span>
                    <ArrowRight size={15} />
                  </Link>
                  <button
                    type="button"
                    onClick={onClose}
                    className="w-full sm:w-auto px-5 py-3 rounded-xl bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/70 hover:text-brand-white font-heading font-bold text-xs uppercase transition-colors cursor-pointer"
                  >
                    Fermer
                  </button>
                </div>
              </div>
            )}

            {/* ─────────────────────────────────────────────────────────────────
                ÉTAPE 1 : FORMULAIRE UNIQUE & ÉPURÉ (INDIVIDUEL OU PLUSIEURS)
                ───────────────────────────────────────────────────────────────── */}
            {!mustLoginFirst && step === 1 && (
              <form onSubmit={handleContinueToRecap} className="space-y-4">
                {/* Rappel compact de l'événement et des tarifs (style TrialBookingModal) */}
                <div className="p-3.5 rounded-2xl bg-[#0c1626] border border-brand-blue/30 flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-brand-blue/15 border border-brand-blue/30 text-brand-blue flex items-center justify-center shrink-0 mt-0.5">
                    <Calendar size={18} />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-heading font-black uppercase text-brand-white truncate">
                        {event.date} • {event.time}
                      </span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-heading font-black uppercase bg-brand-blue/20 text-brand-blue border border-brand-blue/30 shrink-0">
                        {pricingSummary.compactPrice}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-brand-white/60">
                      <span className="inline-flex items-center gap-1 truncate">
                        <MapPin size={11} className="text-brand-blue shrink-0" />
                        {event.location}
                      </span>
                      <span>• Espèces sur place</span>
                      <span>• Annulation jusqu&apos;à {availability.cancellationDeadlineHours}h avant</span>
                    </div>
                  </div>
                </div>

                {/* Sélecteur segmenté léger : Individuel vs Plusieurs participants */}
                {canBookGroup && (
                  <div className="grid grid-cols-2 p-1 rounded-xl bg-[#0b1322] border border-brand-white/10 gap-1">
                    <button
                      type="button"
                      onClick={() => handleSwitchMode("individual")}
                      className={cn(
                        "py-2 px-3 rounded-lg text-xs font-heading font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all cursor-pointer",
                        bookingMode === "individual"
                          ? "bg-brand-blue text-brand-black shadow-sm"
                          : "text-brand-white/65 hover:text-brand-white"
                      )}
                    >
                      <User size={13} />
                      <span>1 participant</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchMode("group")}
                      className={cn(
                        "py-2 px-3 rounded-lg text-xs font-heading font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all cursor-pointer",
                        bookingMode === "group"
                          ? "bg-brand-blue text-brand-black shadow-sm"
                          : "text-brand-white/65 hover:text-brand-white"
                      )}
                    >
                      <Users size={13} />
                      <span>Plusieurs ({maxAllowed} max)</span>
                    </button>
                  </div>
                )}

                {errorMessage && (
                  <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs flex items-center gap-2">
                    <AlertCircle size={14} className="shrink-0 text-red-400" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                {/* Titre de section uniquement en mode groupé (en individuel, 0 répétition) */}
                {bookingMode === "group" && (
                  <p className="text-[11px] font-heading font-black uppercase tracking-wider text-brand-blue pt-1">
                    Coordonnées de contact
                  </p>
                )}

                {/* Champs principaux (design exact TrialBookingModal) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="evt-first-name"
                      className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/70 mb-1.5"
                    >
                      Prénom <span className="text-red-400">*</span>
                    </label>
                    <div className="relative">
                      <User
                        size={15}
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-white/40"
                      />
                      <input
                        id="evt-first-name"
                        type="text"
                        required
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        placeholder="Jean"
                        className="w-full bg-[#0b1322] border border-brand-white/10 rounded-xl py-2.5 pl-10 pr-3.5 text-sm text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="evt-last-name"
                      className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/70 mb-1.5"
                    >
                      Nom <span className="text-red-400">*</span>
                    </label>
                    <div className="relative">
                      <User
                        size={15}
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-white/40"
                      />
                      <input
                        id="evt-last-name"
                        type="text"
                        required
                        value={lastName}
                        onChange={(e) => setLastName(e.target.value)}
                        placeholder="Dupont"
                        className="w-full bg-[#0b1322] border border-brand-white/10 rounded-xl py-2.5 pl-10 pr-3.5 text-sm text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue transition-colors"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="evt-email"
                      className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/70 mb-1.5"
                    >
                      Email <span className="text-red-400">*</span>
                    </label>
                    <div className="relative">
                      <Mail
                        size={15}
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-white/40"
                      />
                      <input
                        id="evt-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="jean.dupont@email.com"
                        className="w-full bg-[#0b1322] border border-brand-white/10 rounded-xl py-2.5 pl-10 pr-3.5 text-sm text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="evt-phone"
                      className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/70 mb-1.5"
                    >
                      Téléphone <span className="text-red-400">*</span>
                    </label>
                    <div className="relative">
                      <Phone
                        size={15}
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-white/40"
                      />
                      <input
                        id="evt-phone"
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="06 12 34 56 78"
                        className="w-full bg-[#0b1322] border border-brand-white/10 rounded-xl py-2.5 pl-10 pr-3.5 text-sm text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue transition-colors"
                      />
                    </div>
                  </div>
                </div>

                {/* Option membre connecté (individuel) */}
                {isMember && bookingMode === "individual" && (
                  <label className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-brand-blue/[0.07] border border-brand-blue/20 text-xs text-brand-white/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={memberOnlyEvent ? true : memberParticipatesSelf}
                      disabled={memberOnlyEvent}
                      onChange={(e) => setMemberParticipatesSelf(e.target.checked)}
                      className="rounded border-brand-blue/40 bg-[#0b1322] text-brand-blue focus:ring-0"
                    />
                    <UserCheck size={14} className="text-brand-blue shrink-0" />
                    <span>
                      Je participe moi-même (tarif membre vérifié automatiquement)
                    </span>
                  </label>
                )}

                {/* Lien discret connexion membre pour visiteur non connecté */}
                {!isMember && allowExternal && (
                  <p className="text-[11px] text-brand-white/55">
                    Déjà membre du club ?{" "}
                    <Link
                      href="/connexion?next=/evenements"
                      className="text-brand-blue font-semibold hover:underline"
                    >
                      Connectez-vous
                    </Link>{" "}
                    pour bénéficier du tarif membre ({pricingSummary.memberLabel}).
                  </p>
                )}

                {/* ── SECTION PARTICIPANTS (MODE PLUSIEURS PARTICIPANTS UNIQUEMENT) ── */}
                {bookingMode === "group" && (
                  <div className="pt-3 border-t border-brand-white/10 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-heading font-black uppercase tracking-wider text-brand-blue">
                        Participants ({totalParticipantsCount} / {maxAllowed})
                      </span>
                      <button
                        type="button"
                        disabled={!canAddMoreParticipants}
                        onClick={handleAddGroupEntry}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-blue/15 hover:bg-brand-blue/25 text-brand-blue text-[11px] font-heading font-bold uppercase tracking-wider border border-brand-blue/30 transition-colors disabled:opacity-35 cursor-pointer"
                      >
                        <Plus size={12} /> Ajouter
                      </button>
                    </div>

                    {/* Option membre connecté : participe lui-même (`is_self: true`) */}
                    {isMember && (
                      <label className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-brand-blue/[0.07] border border-brand-blue/20 text-xs text-brand-white/85 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={memberParticipatesSelf}
                          onChange={(e) =>
                            handleToggleMemberParticipatesInGroup(e.target.checked)
                          }
                          className="rounded border-brand-blue/40 bg-[#0b1322] text-brand-blue focus:ring-0"
                        />
                        <UserCheck size={14} className="text-brand-blue shrink-0" />
                        <span>
                          Je participe moi-même à cet événement (tarif membre vérifié)
                        </span>
                      </label>
                    )}

                    {/* Participant #1 auto-synchronisé si membre connecté participe */}
                    {includeSelfAsFirstInGroup && (
                      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#0c1626] border border-brand-blue/25 text-xs">
                        <span className="text-brand-white font-semibold truncate">
                          #1 · {firstName.trim() || "Prénom"} {lastName.trim() || "Nom"}
                        </span>
                        <span className="text-[10px] font-heading font-bold uppercase px-2 py-0.5 rounded-full bg-brand-blue/15 text-brand-blue border border-brand-blue/30 shrink-0">
                          Compte membre
                        </span>
                      </div>
                    )}

                    {/* Lignes compactes Prénom + Nom pour les participants */}
                    <div className="space-y-2">
                      {groupEntries.map((entry, idx) => {
                        const displayIndex = includeSelfAsFirstInGroup ? idx + 2 : idx + 1;
                        const canRemove =
                          groupEntries.length > (includeSelfAsFirstInGroup ? 0 : 1);
                        return (
                          <div
                            key={entry.clientKey}
                            className="flex items-center gap-2"
                          >
                            <span className="text-[11px] font-heading font-bold text-brand-white/40 w-6 text-center shrink-0">
                              #{displayIndex}
                            </span>
                            <input
                              type="text"
                              required
                              value={entry.firstName}
                              onChange={(e) =>
                                handleUpdateGroupEntry(idx, "firstName", e.target.value)
                              }
                              placeholder="Prénom"
                              aria-label={`Prénom du participant ${displayIndex}`}
                              className="flex-1 min-w-0 bg-[#0b1322] border border-brand-white/10 rounded-xl py-2 px-3 text-sm text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue transition-colors"
                            />
                            <input
                              type="text"
                              required
                              value={entry.lastName}
                              onChange={(e) =>
                                handleUpdateGroupEntry(idx, "lastName", e.target.value)
                              }
                              placeholder="Nom"
                              aria-label={`Nom du participant ${displayIndex}`}
                              className="flex-1 min-w-0 bg-[#0b1322] border border-brand-white/10 rounded-xl py-2 px-3 text-sm text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue transition-colors"
                            />
                            {canRemove && (
                              <button
                                type="button"
                                onClick={() => handleRemoveGroupEntry(idx)}
                                aria-label={`Retirer le participant ${displayIndex}`}
                                className="p-2 rounded-lg text-brand-white/40 hover:text-red-400 hover:bg-red-500/10 transition-colors shrink-0 cursor-pointer"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Consentement RGPD sobre (identique à TrialBookingModal) */}
                <div className="pt-1">
                  <label className="flex items-start gap-2.5 cursor-pointer text-xs text-brand-white/70">
                    <input
                      type="checkbox"
                      checked={consentContact}
                      onChange={(e) => setConsentContact(e.target.checked)}
                      className="mt-0.5 rounded border-brand-white/20 bg-[#0b1322] text-brand-blue focus:ring-0 cursor-pointer"
                    />
                    <span>
                      J&apos;accepte d&apos;être contacté par le Striking Camp par email ou
                      téléphone concernant cette inscription.
                    </span>
                  </label>
                </div>

                {/* CTA principal (identique à TrialBookingModal) */}
                <div className="pt-2">
                  <button
                    type="submit"
                    className="w-full py-3.5 px-6 rounded-xl bg-brand-blue hover:bg-brand-white text-brand-black font-heading font-black text-sm uppercase tracking-wider shadow-lg shadow-brand-blue/20 transition-all duration-200 cursor-pointer flex items-center justify-center gap-2"
                  >
                    <span>
                      Continuer vers le récapitulatif
                      {totalParticipantsCount > 1
                        ? ` (${totalParticipantsCount} participants)`
                        : ""}
                    </span>
                    <ChevronRight size={16} />
                  </button>
                </div>
              </form>
            )}

            {/* ─────────────────────────────────────────────────────────────────
                ÉTAPE 2 : RÉCAPITULATIF ÉPURÉ AVANT VALIDATION (STYLE TRIAL)
                ───────────────────────────────────────────────────────────────── */}
            {!mustLoginFirst && step === 2 && recapPayload && (
              <div className="space-y-4">
                {errorMessage && (
                  <div className="p-3.5 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs flex items-center gap-2">
                    <AlertCircle size={16} className="shrink-0 text-red-400" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                {/* Carte Récapitulative Officielle */}
                <div className="bg-[#0c1626] border border-brand-blue/30 rounded-2xl p-5 shadow-[0_0_30px_rgba(47,174,224,0.1)] space-y-4">
                  <div className="flex items-center justify-between gap-2 border-b border-brand-white/10 pb-3 flex-wrap">
                    <span className="px-2.5 py-0.5 rounded-full bg-brand-blue/15 border border-brand-blue/30 text-brand-blue font-heading font-black text-xs uppercase tracking-wider">
                      {recapPayload.participants.length > 1
                        ? `Groupe · ${recapPayload.participants.length} participants`
                        : "Inscription individuelle"}
                    </span>
                    <span className="text-xs font-heading font-black uppercase text-brand-blue">
                      {pricingSummary.compactPrice}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                    <div className="space-y-0.5">
                      <span className="text-[10px] uppercase font-bold text-brand-white/40 block">
                        Événement
                      </span>
                      <span className="text-sm font-heading font-black uppercase text-brand-white block">
                        {event.title}
                      </span>
                    </div>

                    <div className="space-y-0.5">
                      <span className="text-[10px] uppercase font-bold text-brand-white/40 block">
                        Date &amp; Horaire
                      </span>
                      <span className="text-sm font-bold text-brand-white block">
                        {event.date}
                      </span>
                      <span className="text-xs font-semibold text-brand-blue block">
                        {event.time}
                      </span>
                    </div>

                    <div className="space-y-0.5 sm:col-span-2 pt-2 border-t border-brand-white/5">
                      <span className="text-[10px] uppercase font-bold text-brand-white/40 block">
                        Lieu
                      </span>
                      <span className="text-xs text-brand-white/80 font-medium block">
                        {event.location}
                      </span>
                    </div>

                    <div className="space-y-1.5 sm:col-span-2 pt-2 border-t border-brand-white/5">
                      <span className="text-[10px] uppercase font-bold text-brand-white/40 block">
                        {recapPayload.participants.length > 1
                          ? `Participants (${recapPayload.participants.length})`
                          : "Participant"}
                      </span>
                      {recapPayload.participants.length === 1 ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-brand-white/80">
                          <span className="font-bold text-brand-white">
                            {recapPayload.booker.firstName} {recapPayload.booker.lastName}
                          </span>
                          <span>{recapPayload.booker.phone}</span>
                          <span>{recapPayload.booker.email}</span>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <div className="text-[11px] text-brand-white/60">
                            Contact :{" "}
                            <strong className="text-brand-white">
                              {recapPayload.booker.firstName} {recapPayload.booker.lastName}
                            </strong>{" "}
                            ({recapPayload.booker.email} · {recapPayload.booker.phone})
                          </div>
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {recapPayload.participants.map((p, idx) => (
                              <span
                                key={`${p.firstName}-${p.lastName}-${idx}`}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#080e1a] border border-brand-white/10 text-xs text-brand-white"
                              >
                                <span className="font-semibold">
                                  {p.firstName} {p.lastName}
                                </span>
                                {p.isSelf && (
                                  <span className="text-[10px] text-brand-blue font-bold uppercase">
                                    Membre
                                  </span>
                                )}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Notice paiement & annulation (sobre, 1 seul bloc) */}
                <div className="p-3.5 rounded-xl bg-brand-white/5 border border-brand-white/10 text-xs text-brand-white/70 flex items-start gap-2.5">
                  <Shield size={16} className="shrink-0 text-brand-blue mt-0.5" />
                  <span className="leading-relaxed">
                    Tarif final calculé côté serveur selon votre éligibilité. Règlement
                    exclusivement <strong>en espèces sur place</strong> au club. Annulation en
                    ligne possible jusqu&apos;à{" "}
                    <strong>{availability.cancellationDeadlineHours}h</strong> avant le début.
                  </span>
                </div>

                {/* Actions finales (identiques à TrialBookingModal) */}
                <div className="flex flex-col sm:flex-row items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setStep(1);
                    }}
                    disabled={isSubmitting}
                    className="w-full sm:w-auto px-5 py-3 rounded-xl bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/70 hover:text-brand-white font-heading font-bold text-xs uppercase transition-colors cursor-pointer text-center"
                  >
                    Modifier
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleConfirmRegistration()}
                    disabled={isSubmitting}
                    className="flex-1 w-full py-3.5 px-6 rounded-xl bg-brand-blue hover:bg-brand-white text-brand-black font-heading font-black text-sm uppercase tracking-wider shadow-lg shadow-brand-blue/25 transition-all duration-200 cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 size={16} className="animate-spin text-brand-black" />
                        <span>Confirmation en cours...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 size={18} className="text-brand-black" />
                        <span>Confirmer mon inscription</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* ─────────────────────────────────────────────────────────────────
                ÉTAPE 3 : CONFIRMATION & SUCCÈS (DONNÉES SERVEUR, ZÉRO TOKEN)
                ───────────────────────────────────────────────────────────────── */}
            {!mustLoginFirst && step === 3 && confirmation && (
              <div className="py-4 text-center space-y-5">
                <div className="w-16 h-16 rounded-full bg-brand-blue/20 border border-brand-blue/40 text-brand-blue flex items-center justify-center mx-auto shadow-[0_0_20px_rgba(47,174,224,0.2)]">
                  <Check size={32} />
                </div>

                <div className="space-y-1.5">
                  <h3 className="text-2xl font-heading font-black uppercase tracking-wider text-brand-white">
                    Inscription confirmée !
                  </h3>
                  <p className="text-sm text-brand-white/70 max-w-md mx-auto">
                    Dossier{" "}
                    <span className="font-mono font-bold text-brand-blue">
                      {confirmation.group_reference}
                    </span>{" "}
                    enregistré pour {confirmation.participants_count} participant
                    {confirmation.participants_count > 1 ? "s" : ""}.
                  </p>
                </div>

                {/* Récapitulatif officiel serveur */}
                <div className="bg-[#0c1626] border border-brand-blue/30 rounded-2xl p-5 text-left space-y-3 shadow-[0_0_20px_rgba(47,174,224,0.1)]">
                  <div className="flex items-center justify-between gap-2 border-b border-brand-white/10 pb-2.5 flex-wrap">
                    <span className="font-heading font-black uppercase text-brand-white text-sm">
                      {confirmation.event_title}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-brand-blue text-brand-black text-xs font-heading font-black uppercase">
                      {confirmation.total_amount_cents === 0
                        ? "Gratuit"
                        : formatCentsToEuros(confirmation.total_amount_cents)}
                    </span>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    {confirmation.registrations.map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between gap-2 text-brand-white/80"
                      >
                        <span className="truncate">
                          <strong className="text-brand-white">
                            {r.participant_first_name} {r.participant_last_name}
                          </strong>{" "}
                          <span className="font-mono text-[11px] text-brand-blue">
                            ({r.booking_reference})
                          </span>
                        </span>
                        <span className="text-brand-white/70 shrink-0">
                          {r.amount_cents === 0 ? "Gratuit" : formatCentsToEuros(r.amount_cents)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2.5 border-t border-brand-white/10 text-xs text-amber-300 font-medium">
                    {confirmation.total_amount_cents === 0
                      ? "Inscription gratuite — aucun règlement requis."
                      : "Paiement en attente : règlement en espèces sur place à l'accueil du club."}
                  </div>
                </div>

                {/* Suivi du dossier (Membre connecté vs Visiteur sans compte) */}
                {confirmation.confirmation_email_sent ? (
                  <div className="p-4 rounded-2xl bg-brand-blue/10 border border-brand-blue/20 text-xs text-brand-white/80 text-left space-y-1.5">
                    <p className="font-bold text-brand-blue flex items-center gap-1.5">
                      <Mail size={14} className="shrink-0" />
                      {confirmation.is_authenticated_member
                        ? `Un e-mail de confirmation a été envoyé à ${email.trim()}.`
                        : `Un e-mail de confirmation avec votre lien de suivi sécurisé a été envoyé à ${email.trim()}.`}
                    </p>
                    <p className="text-[11px] text-brand-white/60">
                      {confirmation.is_authenticated_member
                        ? "Vous retrouvez également ce dossier dans votre espace membre (« Mes événements ») pour consulter vos participants et demander une annulation dans les délais prévus."
                        : "Pensez à vérifier vos courriers indésirables (spams). Ce lien sécurisé vous permet de consulter ou annuler votre dossier sans créer de compte."}
                    </p>
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-brand-white/85 text-left space-y-1.5">
                    <p className="font-bold text-amber-300 flex items-center gap-1.5">
                      <AlertCircle size={14} className="shrink-0" />
                      Votre inscription est bien enregistrée, mais l&apos;e-mail de confirmation
                      n&apos;a pas pu être envoyé.
                    </p>
                    <p className="text-[11px] text-brand-white/75 leading-relaxed">
                      Conservez précieusement votre référence de dossier{" "}
                      <span className="font-mono font-bold text-brand-white">
                        {confirmation.group_reference}
                      </span>
                      .{" "}
                      {confirmation.is_authenticated_member
                        ? "Vous pouvez retrouver ce dossier directement dans votre espace membre (« Mes événements ») ou contacter le club pour toute assistance."
                        : "Contactez le club pour récupérer votre accès de suivi ou effectuer toute demande concernant votre dossier."}
                    </p>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
                  {confirmation.is_authenticated_member && (
                    <Link
                      href="/membre/evenements"
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-brand-blue hover:bg-brand-white text-brand-black font-heading font-black text-xs uppercase tracking-wider transition-colors shadow-lg shadow-brand-blue/20"
                    >
                      <span>Mes événements</span>
                      <ArrowRight size={14} />
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    className={cn(
                      "w-full sm:w-auto px-7 py-3 rounded-xl font-heading font-black text-xs uppercase tracking-wider transition-colors cursor-pointer",
                      confirmation.is_authenticated_member
                        ? "bg-brand-white/10 hover:bg-brand-white/15 text-brand-white"
                        : "bg-brand-blue hover:bg-brand-white text-brand-black shadow-lg shadow-brand-blue/20"
                    )}
                  >
                    Fermer la fenêtre
                  </button>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body
  );
}
