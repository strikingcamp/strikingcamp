"use client";

import React, { useState } from "react";
import { AlertCircle, ChevronDown, ChevronRight, Lock, Users } from "lucide-react";
import type { EventStatus } from "@/data/events";
import { EVENT_TIMEZONE, parseParisInputToTimestamptz } from "@/lib/supabase/events";
import {
  eurosInputToCents,
  type EligibleMemberTier,
  type EventCapacityMode,
} from "@/lib/supabase/event-registration-settings";

export interface RegistrationSettingsFormState {
  registrationEnabled: boolean;
  capacityMode: EventCapacityMode;
  maxCapacityStr: string;
  lowSpotsThresholdStr: string;
  memberPriceEurosStr: string;
  externalPriceEurosStr: string;
  allowExternalRegistration: boolean;
  memberEligibleTiers: string[];
  memberEligiblePlanCodesStr: string;
  registrationDeadlineInput: string;
  cancellationDeadlineHoursStr: string;
  maxParticipantsPerBookingStr: string;
}

interface EventRegistrationSettingsSectionProps {
  value: RegistrationSettingsFormState;
  onChange: (next: RegistrationSettingsFormState) => void;
  eventStatus: EventStatus;
  startsAtInput: string;
  confirmedRegistrationsCount: number;
  cancelledAt: string | null;
  cancellationReason: string | null;
}

const TIER_OPTIONS: { value: EligibleMemberTier; label: string; hint: string }[] = [
  {
    value: "premium_club",
    label: "Abonnements Club (premium_club)",
    hint: "All Access, Essentiel, Kid Boxing, Cours Individuels",
  },
  {
    value: "adult_monthly",
    label: "Adulte Mensuel sans engagement (adult_monthly)",
    hint: "Formule mensuelle club sans engagement",
  },
];

export default function EventRegistrationSettingsSection({
  value,
  onChange,
  eventStatus,
  startsAtInput,
  confirmedRegistrationsCount,
  cancelledAt,
  cancellationReason,
}: EventRegistrationSettingsSectionProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [referenceNowMs] = useState<number>(() => Date.now());

  const isLockedCancelled = eventStatus === "cancelled" || Boolean(cancelledAt);
  const hasConfirmed = confirmedRegistrationsCount > 0;

  // Évaluer starts_at côté client pour refléter la règle #9 en temps réel
  const parsedStartsAt = startsAtInput.trim()
    ? parseParisInputToTimestamptz(startsAtInput, "La date de début")
    : { ok: true as const, iso: null };
  const startsAtIso = parsedStartsAt.ok ? parsedStartsAt.iso : null;
  const isStartsAtInPast = Boolean(
    startsAtIso && new Date(startsAtIso).getTime() <= referenceNowMs
  );

  // Vérification des prérequis pour autoriser l'interrupteur d'ouverture
  const activationBlockers: string[] = [];
  if (isLockedCancelled) {
    activationBlockers.push("L'événement est annulé.");
  } else {
    if (eventStatus !== "published") {
      activationBlockers.push("Le statut de l'événement doit être « Publié ».");
    }
    if (!startsAtIso) {
      activationBlockers.push("Renseignez une date et heure de début réelles (starts_at).");
    } else if (isStartsAtInPast) {
      activationBlockers.push("La date réelle de début est déjà passée.");
    }
    if (value.capacityMode === "unconfigured") {
      activationBlockers.push("Choisissez un mode de capacité (limitée ou illimitée).");
    }
    if (value.capacityMode === "limited") {
      const cap = Number.parseInt(value.maxCapacityStr.trim(), 10);
      if (!Number.isInteger(cap) || cap <= 0) {
        activationBlockers.push("Indiquez une capacité numérique maximale supérieure à 0.");
      } else if (cap < confirmedRegistrationsCount) {
        activationBlockers.push(
          `La capacité (${cap}) ne peut pas être inférieure aux ${confirmedRegistrationsCount} inscriptions confirmées.`
        );
      }
    }
    const memberPriceCheck = eurosInputToCents(value.memberPriceEurosStr);
    if (!memberPriceCheck.ok || memberPriceCheck.cents === null) {
      activationBlockers.push("Renseignez le tarif membre en euros (0 pour gratuit).");
    }
    if (value.allowExternalRegistration) {
      const extPriceCheck = eurosInputToCents(value.externalPriceEurosStr);
      if (!extPriceCheck.ok || extPriceCheck.cents === null) {
        activationBlockers.push(
          "Renseignez le tarif externe en euros (ou désactivez les externes)."
        );
      }
    }
  }

  const canEnableRegistration = activationBlockers.length === 0;

  const updateField = <K extends keyof RegistrationSettingsFormState>(
    key: K,
    fieldValue: RegistrationSettingsFormState[K]
  ) => {
    onChange({
      ...value,
      [key]: fieldValue,
    });
  };

  const handleCapacityModeChange = (nextMode: EventCapacityMode) => {
    if (nextMode === "unconfigured" && hasConfirmed) {
      return;
    }
    onChange({
      ...value,
      capacityMode: nextMode,
      maxCapacityStr: nextMode === "limited" ? value.maxCapacityStr : "",
      registrationEnabled:
        nextMode === "unconfigured" ? false : value.registrationEnabled,
    });
  };

  const handleToggleTier = (tier: EligibleMemberTier) => {
    const exists = value.memberEligibleTiers.includes(tier);
    const nextTiers = exists
      ? value.memberEligibleTiers.filter((t) => t !== tier)
      : [...value.memberEligibleTiers, tier];
    updateField("memberEligibleTiers", nextTiers);
  };

  const parsedCapPreview = Number.parseInt(value.maxCapacityStr.trim(), 10);
  const capBelowConfirmedWarning =
    value.capacityMode === "limited" &&
    hasConfirmed &&
    value.maxCapacityStr.trim() !== "" &&
    Number.isInteger(parsedCapPreview) &&
    parsedCapPreview < confirmedRegistrationsCount;

  return (
    <div className="pt-3 border-t border-brand-white/10 space-y-4">
      {/* En-tête section */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue">
            Paramètres d&apos;inscription en ligne
          </h4>
          <p className="text-[11px] text-brand-white/50 mt-0.5">
            Capacité numérique réelle, tarifs en euros et règles d&apos;ouverture (distincts du texte éditorial « Nombre de places »).
          </p>
        </div>

        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#070c16] border border-brand-white/10 text-[11px] text-brand-white/80 self-start sm:self-auto shrink-0">
          <Users size={12} className="text-brand-blue" />
          <span>
            <strong className="text-brand-white">{confirmedRegistrationsCount}</strong>{" "}
            {confirmedRegistrationsCount > 1 ? "inscrits confirmés" : "inscrit confirmé"}
            {value.capacityMode === "limited" &&
            Number.isInteger(parsedCapPreview) &&
            parsedCapPreview > 0
              ? ` / ${parsedCapPreview}`
              : ""}
          </span>
        </div>
      </div>

      {/* Verrouillage événement annulé */}
      {isLockedCancelled && (
        <div className="flex items-start gap-2.5 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-200 text-xs">
          <Lock size={15} className="shrink-0 mt-0.5 text-red-400" />
          <div className="space-y-0.5">
            <p className="font-semibold">
              Événement annulé : les paramètres d&apos;inscription sont définitivement verrouillés.
            </p>
            {cancellationReason && (
              <p className="text-[11px] text-red-200/80">Motif : {cancellationReason}</p>
            )}
          </div>
        </div>
      )}

      {/* Capacité numérique réelle & seuil */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <label
            htmlFor="event-reg-capacity-mode"
            className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
          >
            Mode de capacité
          </label>
          <select
            id="event-reg-capacity-mode"
            value={value.capacityMode}
            disabled={isLockedCancelled}
            onChange={(e) => handleCapacityModeChange(e.target.value as EventCapacityMode)}
            className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2.5 text-xs text-brand-white focus:outline-none focus:border-brand-blue disabled:opacity-50"
          >
            <option value="unconfigured" disabled={hasConfirmed}>
              Non configuré (fermé){hasConfirmed ? " — bloqué" : ""}
            </option>
            <option value="limited">Capacité limitée</option>
            <option value="unlimited">Capacité illimitée</option>
          </select>
          {hasConfirmed && (
            <p className="text-[10px] text-amber-300/80 mt-1">
              Retour à « Non configuré » bloqué ({confirmedRegistrationsCount} confirmé(s)).
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="event-reg-max-capacity"
            className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
          >
            Capacité numérique max
          </label>
          <input
            id="event-reg-max-capacity"
            type="number"
            step={1}
            min={Math.max(1, confirmedRegistrationsCount)}
            disabled={isLockedCancelled || value.capacityMode !== "limited"}
            value={value.capacityMode === "limited" ? value.maxCapacityStr : ""}
            onChange={(e) => updateField("maxCapacityStr", e.target.value)}
            placeholder={value.capacityMode === "limited" ? "Ex: 20" : "Non applicable"}
            className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue disabled:opacity-40"
          />
          {capBelowConfirmedWarning && (
            <p className="text-[10px] text-red-300 mt-1">
              Minimum autorisé : {confirmedRegistrationsCount} (inscriptions déjà confirmées).
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="event-reg-low-spots"
            className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
          >
            Seuil dernières places
          </label>
          <input
            id="event-reg-low-spots"
            type="number"
            step={1}
            min={1}
            max={50}
            disabled={isLockedCancelled || value.capacityMode !== "limited"}
            value={value.lowSpotsThresholdStr}
            onChange={(e) => updateField("lowSpotsThresholdStr", e.target.value)}
            placeholder="5"
            className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue disabled:opacity-40"
          />
          <p className="text-[10px] text-brand-white/40 mt-1">Entre 1 et 50 (défaut : 5).</p>
        </div>
      </div>

      {/* Tarifs réels (euros -> centimes) & ouverture externes */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-start">
        <div>
          <label
            htmlFor="event-reg-member-price"
            className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
          >
            Tarif membre (€)
          </label>
          <input
            id="event-reg-member-price"
            type="number"
            step="0.01"
            min="0"
            disabled={isLockedCancelled}
            value={value.memberPriceEurosStr}
            onChange={(e) => updateField("memberPriceEurosStr", e.target.value)}
            placeholder="Ex: 45 (0 = gratuit)"
            className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue disabled:opacity-50"
          />
        </div>

        <div>
          <label
            htmlFor="event-reg-external-price"
            className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
          >
            Tarif externe (€)
          </label>
          <input
            id="event-reg-external-price"
            type="number"
            step="0.01"
            min="0"
            disabled={isLockedCancelled || !value.allowExternalRegistration}
            value={value.externalPriceEurosStr}
            onChange={(e) => updateField("externalPriceEurosStr", e.target.value)}
            placeholder={
              value.allowExternalRegistration ? "Ex: 60 (0 = gratuit)" : "Externes désactivés"
            }
            className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue disabled:opacity-40"
          />
        </div>

        <div className="sm:pt-5">
          <label className="flex items-center gap-2.5 p-2.5 rounded-lg bg-[#070c16] border border-brand-white/10 cursor-pointer hover:border-brand-blue/30 transition-colors">
            <input
              type="checkbox"
              disabled={isLockedCancelled}
              checked={value.allowExternalRegistration}
              onChange={(e) => updateField("allowExternalRegistration", e.target.checked)}
              className="rounded border-brand-white/20 text-brand-blue focus:ring-brand-blue"
            />
            <span className="text-xs font-medium text-brand-white/90">
              Autoriser les externes
            </span>
          </label>
        </div>
      </div>

      {/* Date limite, délai d'annulation, max par dossier */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="event-reg-deadline"
              className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80"
            >
              Clôture inscriptions
            </label>
            {value.registrationDeadlineInput && !isLockedCancelled && (
              <button
                type="button"
                onClick={() => updateField("registrationDeadlineInput", "")}
                className="text-[10px] text-brand-white/40 hover:text-red-300 uppercase font-semibold"
              >
                Effacer
              </button>
            )}
          </div>
          <input
            id="event-reg-deadline"
            type="datetime-local"
            disabled={isLockedCancelled}
            value={value.registrationDeadlineInput}
            max={startsAtInput || undefined}
            onChange={(e) => updateField("registrationDeadlineInput", e.target.value)}
            className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2.5 text-xs text-brand-white focus:outline-none focus:border-brand-blue [color-scheme:dark] disabled:opacity-50"
          />
          <p className="text-[10px] text-brand-white/40 mt-1">
            Optionnel ({EVENT_TIMEZONE}), avant le début réel.
          </p>
        </div>

        <div>
          <label
            htmlFor="event-reg-cancel-hours"
            className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
          >
            Délai annulation (heures)
          </label>
          <input
            id="event-reg-cancel-hours"
            type="number"
            step={1}
            min={0}
            disabled={isLockedCancelled}
            value={value.cancellationDeadlineHoursStr}
            onChange={(e) => updateField("cancellationDeadlineHoursStr", e.target.value)}
            placeholder="24"
            className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue disabled:opacity-50"
          />
          <p className="text-[10px] text-brand-white/40 mt-1">Heures avant le début (défaut : 24).</p>
        </div>

        <div>
          <label
            htmlFor="event-reg-max-per-booking"
            className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
          >
            Max participants / dossier
          </label>
          <input
            id="event-reg-max-per-booking"
            type="number"
            step={1}
            min={1}
            max={20}
            disabled={isLockedCancelled}
            value={value.maxParticipantsPerBookingStr}
            onChange={(e) => updateField("maxParticipantsPerBookingStr", e.target.value)}
            placeholder="10"
            className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue disabled:opacity-50"
          />
          <p className="text-[10px] text-brand-white/40 mt-1">Entre 1 et 20 (défaut : 10).</p>
        </div>
      </div>

      {/* Interrupteur d'ouverture des inscriptions en ligne */}
      <div className="p-3.5 rounded-xl bg-[#070c16] border border-brand-white/10 space-y-2">
        <label
          className={`flex items-start gap-3 ${
            isLockedCancelled || (!canEnableRegistration && !value.registrationEnabled)
              ? "cursor-not-allowed opacity-70"
              : "cursor-pointer"
          }`}
        >
          <input
            id="event-reg-enabled"
            type="checkbox"
            disabled={
              isLockedCancelled || (!canEnableRegistration && !value.registrationEnabled)
            }
            checked={value.registrationEnabled}
            onChange={(e) => updateField("registrationEnabled", e.target.checked)}
            className="mt-0.5 rounded border-brand-white/20 text-brand-blue focus:ring-brand-blue"
          />
          <div className="text-xs">
            <span className="font-heading font-bold uppercase tracking-wider text-brand-white block">
              Ouvrir les inscriptions en ligne
            </span>
            <p className="text-[11px] text-brand-white/50 mt-0.5">
              Active la prise d&apos;inscription pour cet événement (paiement espèces sur place V1).
            </p>
          </div>
        </label>

        {!canEnableRegistration && !isLockedCancelled && (
          <div className="flex items-start gap-2 pt-2 border-t border-brand-white/5 text-[11px] text-amber-300/90">
            <AlertCircle size={13} className="shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Activation indisponible : </span>
              {activationBlockers.join(" ")}
            </div>
          </div>
        )}
      </div>

      {/* Bloc repliable : Options avancées (éligibilité tarif membre) */}
      <div className="rounded-xl bg-[#070c16]/70 border border-brand-white/10 overflow-hidden">
        <button
          type="button"
          onClick={() => setAdvancedOpen((prev) => !prev)}
          className="w-full flex items-center justify-between px-3.5 py-2.5 text-left text-xs font-heading font-bold uppercase tracking-wider text-brand-white/75 hover:text-brand-white hover:bg-brand-white/5 transition-colors"
        >
          <span>Options avancées (éligibilité tarif membre)</span>
          {advancedOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </button>

        {advancedOpen && (
          <div className="px-3.5 pb-3.5 pt-2 border-t border-brand-white/5 space-y-3">
            <div>
              <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/75 mb-2">
                Paliers d&apos;abonnement éligibles (`member_eligible_tiers`)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {TIER_OPTIONS.map((tier) => (
                  <label
                    key={tier.value}
                    className="flex items-start gap-2.5 p-2.5 rounded-lg bg-[#0c1322] border border-brand-white/10 cursor-pointer hover:border-brand-blue/30 transition-colors"
                  >
                    <input
                      type="checkbox"
                      disabled={isLockedCancelled}
                      checked={value.memberEligibleTiers.includes(tier.value)}
                      onChange={() => handleToggleTier(tier.value)}
                      className="mt-0.5 rounded border-brand-white/20 text-brand-blue focus:ring-brand-blue"
                    />
                    <div className="text-xs">
                      <span className="font-semibold text-brand-white block">{tier.label}</span>
                      <span className="text-[10px] text-brand-white/50">{tier.hint}</span>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="event-reg-plan-codes"
                className="block text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/75 mb-1.5"
              >
                Codes de formules spécifiques (optionnel — `member_eligible_plan_codes`)
              </label>
              <input
                id="event-reg-plan-codes"
                type="text"
                disabled={isLockedCancelled}
                value={value.memberEligiblePlanCodesStr}
                onChange={(e) => updateField("memberEligiblePlanCodesStr", e.target.value)}
                placeholder="Laisser vide pour utiliser les paliers ci-dessus (ex: adult_all_access, priv_annual_12)"
                className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue disabled:opacity-50"
              />
              <p className="text-[10px] text-brand-white/45 mt-1">
                Si renseigné (codes séparés par des virgules), cette liste est prioritaire sur les paliers cochés.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
