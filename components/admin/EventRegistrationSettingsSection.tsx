"use client";

import React, { useState } from "react";
import { AlertCircle, ChevronDown, ChevronRight, Lock, SlidersHorizontal, Users } from "lucide-react";
import type { EventStatus } from "@/data/events";
import { EVENT_TIMEZONE, parseParisInputToTimestamptz } from "@/lib/supabase/events";
import {
  DEFAULT_MEMBER_ELIGIBLE_TIERS,
  eurosInputToCents,
  parsePlanCodesInput,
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
  isEditing?: boolean;
  fieldErrors?: Partial<Record<string, string>>;
}

const TIER_OPTIONS: { value: EligibleMemberTier; label: string; hint: string }[] = [
  {
    value: "premium_club",
    label: "Abonnements Club",
    hint: "All Access, Essentiel, Kid Boxing, Cours Individuels",
  },
  {
    value: "adult_monthly",
    label: "Adulte Mensuel sans engagement",
    hint: "Formule mensuelle club sans engagement",
  },
];

function hasCustomEligibility(tiers: string[], planCodesStr: string): boolean {
  const parsedCodes = parsePlanCodesInput(planCodesStr);
  if (parsedCodes && parsedCodes.length > 0) return true;
  const defaultSet = new Set<string>(DEFAULT_MEMBER_ELIGIBLE_TIERS);
  if (tiers.length !== defaultSet.size) return true;
  return tiers.some((t) => !defaultSet.has(t));
}

function hasCustomAdvancedSettings(value: RegistrationSettingsFormState): boolean {
  if (value.registrationDeadlineInput.trim() !== "") return true;
  if (value.cancellationDeadlineHoursStr.trim() !== "" && value.cancellationDeadlineHoursStr.trim() !== "24") {
    return true;
  }
  if (value.maxParticipantsPerBookingStr.trim() !== "" && value.maxParticipantsPerBookingStr.trim() !== "10") {
    return true;
  }
  if (
    value.capacityMode === "limited" &&
    value.lowSpotsThresholdStr.trim() !== "" &&
    value.lowSpotsThresholdStr.trim() !== "5"
  ) {
    return true;
  }
  return hasCustomEligibility(value.memberEligibleTiers, value.memberEligiblePlanCodesStr);
}

export default function EventRegistrationSettingsSection({
  value,
  onChange,
  eventStatus,
  startsAtInput,
  confirmedRegistrationsCount,
  cancelledAt,
  cancellationReason,
  isEditing = false,
  fieldErrors = {},
}: EventRegistrationSettingsSectionProps) {
  const [advancedRulesOpen, setAdvancedRulesOpen] = useState<boolean>(() =>
    hasCustomAdvancedSettings(value)
  );
  const [eligibilityOpen, setEligibilityOpen] = useState<boolean>(() =>
    hasCustomEligibility(value.memberEligibleTiers, value.memberEligiblePlanCodesStr)
  );
  const [referenceNowMs] = useState<number>(() => Date.now());

  const isLockedCancelled = eventStatus === "cancelled" || Boolean(cancelledAt);
  const hasConfirmed = confirmedRegistrationsCount > 0;
  const isConfigured = value.capacityMode !== "unconfigured";

  const parsedStartsAt = startsAtInput.trim()
    ? parseParisInputToTimestamptz(startsAtInput, "La date de début")
    : { ok: true as const, iso: null };
  const startsAtIso = parsedStartsAt.ok ? parsedStartsAt.iso : null;
  const isStartsAtInPast = Boolean(
    startsAtIso && new Date(startsAtIso).getTime() <= referenceNowMs
  );

  // Vérification temps réel des prérequis d'ouverture (règles métier strictement inchangées)
  const activationBlockers: string[] = [];
  if (isLockedCancelled) {
    activationBlockers.push("L'événement est annulé.");
  } else {
    if (eventStatus !== "published") {
      activationBlockers.push("Passez le statut sur « Publié ».");
    }
    if (!startsAtIso) {
      activationBlockers.push("Indiquez une date et heure de début.");
    } else if (isStartsAtInPast) {
      activationBlockers.push("La date de début est déjà passée.");
    }
    if (value.capacityMode === "unconfigured") {
      activationBlockers.push("Choisissez une capacité (limitée ou illimitée).");
    }
    if (value.capacityMode === "limited") {
      const cap = Number.parseInt(value.maxCapacityStr.trim(), 10);
      if (!Number.isInteger(cap) || cap <= 0) {
        activationBlockers.push("Indiquez un nombre maximum de places supérieur à 0.");
      } else if (cap < confirmedRegistrationsCount) {
        activationBlockers.push(
          `La capacité (${cap}) ne peut pas être inférieure aux ${confirmedRegistrationsCount} inscrits confirmés.`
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
          "Renseignez le tarif externe en euros (ou désactivez les participants externes)."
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

  // Résumé synthétique des règles avancées lorsque le bloc est replié
  const advancedSummaryParts: string[] = [];
  if (value.registrationDeadlineInput.trim()) {
    advancedSummaryParts.push("Clôture définie");
  }
  advancedSummaryParts.push(`Annulation ${value.cancellationDeadlineHoursStr.trim() || "24"}h`);
  advancedSummaryParts.push(`Max ${value.maxParticipantsPerBookingStr.trim() || "10"}/dossier`);
  if (value.capacityMode === "limited") {
    advancedSummaryParts.push(`Alerte à ${value.lowSpotsThresholdStr.trim() || "5"} pl.`);
  }
  if (hasCustomEligibility(value.memberEligibleTiers, value.memberEligiblePlanCodesStr)) {
    advancedSummaryParts.push("Éligibilité personnalisée");
  }

  const hasAdvancedError = Boolean(
    fieldErrors.registrationDeadline ||
      fieldErrors.cancellationDeadlineHours ||
      fieldErrors.maxParticipantsPerBooking ||
      fieldErrors.lowSpotsThreshold ||
      fieldErrors.eligibility
  );

  return (
    <div className="space-y-4">
      {/* En-tête de section */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue">
            2. Inscriptions, capacité &amp; tarifs
          </h4>
          <p className="text-[11px] text-brand-white/55 mt-0.5">
            Définissez manuellement la capacité, les tarifs en euros et l&apos;ouverture des inscriptions sur le site.
          </p>
        </div>

        {(isEditing || confirmedRegistrationsCount > 0) && (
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
        )}
      </div>

      {/* Verrouillage événement annulé */}
      {isLockedCancelled && (
        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs">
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

      {/* Capacité (gestion manuelle stricte, comportement existant préservé) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label
            htmlFor="event-reg-capacity-mode"
            className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
          >
            Gestion des places
          </label>
          <select
            id="event-reg-capacity-mode"
            value={value.capacityMode}
            disabled={isLockedCancelled}
            onChange={(e) => handleCapacityModeChange(e.target.value as EventCapacityMode)}
            className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2.5 text-xs text-brand-white focus:outline-none focus:border-brand-blue disabled:opacity-50"
          >
            <option value="unconfigured" disabled={hasConfirmed}>
              Inscriptions non configurées (fermé){hasConfirmed ? " — bloqué" : ""}
            </option>
            <option value="limited">Nombre de places limité</option>
            <option value="unlimited">Places illimitées</option>
          </select>
          {hasConfirmed && (
            <p className="text-[10px] text-amber-300/80 mt-1">
              Retour à « Non configuré » impossible ({confirmedRegistrationsCount} inscrit(s) confirmé(s)).
            </p>
          )}
        </div>

        {value.capacityMode === "limited" ? (
          <div>
            <label
              htmlFor="event-reg-max-capacity"
              className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
            >
              Nombre maximum de places <span className="text-brand-blue">*</span>
            </label>
            <input
              id="event-reg-max-capacity"
              type="number"
              step={1}
              min={Math.max(1, confirmedRegistrationsCount)}
              disabled={isLockedCancelled}
              value={value.maxCapacityStr}
              onChange={(e) => updateField("maxCapacityStr", e.target.value)}
              placeholder="Ex : 20"
              className={`w-full bg-[#070c16] border rounded-lg px-3 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue disabled:opacity-40 ${
                capBelowConfirmedWarning || fieldErrors.maxCapacity
                  ? "border-red-500/60"
                  : "border-brand-white/10"
              }`}
            />
            {capBelowConfirmedWarning ? (
              <p className="text-[10px] text-red-300 mt-1">
                Minimum autorisé : {confirmedRegistrationsCount} (inscriptions déjà confirmées).
              </p>
            ) : fieldErrors.maxCapacity ? (
              <p className="text-[10px] text-red-300 mt-1">{fieldErrors.maxCapacity}</p>
            ) : (
              <p className="text-[10px] text-brand-white/45 mt-1">
                Défini manuellement par l&apos;administrateur.
              </p>
            )}
          </div>
        ) : (
          <div className="flex items-center p-3 rounded-lg bg-[#070c16]/60 border border-brand-white/5 text-[11px] text-brand-white/55">
            {value.capacityMode === "unlimited"
              ? "Aucune limite de places ne sera appliquée aux inscriptions."
              : "Sélectionnez « Limité » ou « Illimité » pour activer les inscriptions en ligne."}
          </div>
        )}
      </div>

      {/* Tarifs & ouverture externes (affichés dès que le mode est configuré ou qu'un tarif existe) */}
      {(isConfigured ||
        value.memberPriceEurosStr.trim() !== "" ||
        value.externalPriceEurosStr.trim() !== "") && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-start">
            <div>
              <label
                htmlFor="event-reg-member-price"
                className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
              >
                Tarif membre (€) <span className="text-brand-blue">*</span>
              </label>
              <input
                id="event-reg-member-price"
                type="number"
                step="0.01"
                min="0"
                disabled={isLockedCancelled}
                value={value.memberPriceEurosStr}
                onChange={(e) => updateField("memberPriceEurosStr", e.target.value)}
                placeholder="Ex : 45 (0 = gratuit)"
                className={`w-full bg-[#070c16] border rounded-lg px-3 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue disabled:opacity-50 ${
                  fieldErrors.memberPrice ? "border-red-500/60" : "border-brand-white/10"
                }`}
              />
              {fieldErrors.memberPrice && (
                <p className="text-[10px] text-red-300 mt-1">{fieldErrors.memberPrice}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="event-reg-external-price"
                className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
              >
                Tarif extérieur (€)
                {value.allowExternalRegistration && <span className="text-brand-blue"> *</span>}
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
                  value.allowExternalRegistration ? "Ex : 60 (0 = gratuit)" : "Réservé aux membres"
                }
                className={`w-full bg-[#070c16] border rounded-lg px-3 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue disabled:opacity-40 ${
                  fieldErrors.externalPrice ? "border-red-500/60" : "border-brand-white/10"
                }`}
              />
              {fieldErrors.externalPrice && (
                <p className="text-[10px] text-red-300 mt-1">{fieldErrors.externalPrice}</p>
              )}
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
                  Ouvert aux non-membres
                </span>
              </label>
            </div>
          </div>

          {/* Interrupteur d'ouverture des inscriptions en ligne */}
          <div
            className={`p-3.5 rounded-xl border space-y-2 transition-colors ${
              value.registrationEnabled && !isLockedCancelled
                ? "bg-[#22c55e]/5 border-[#22c55e]/30"
                : "bg-[#070c16] border-brand-white/10"
            }`}
          >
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
                <p className="text-[11px] text-brand-white/55 mt-0.5">
                  Les visiteurs et membres pourront réserver leur place sur la page Événements (règlement sur place).
                </p>
              </div>
            </label>

            {!canEnableRegistration && !isLockedCancelled && (
              <div className="flex items-start gap-2 pt-2 border-t border-brand-white/5 text-[11px] text-amber-300/90">
                <AlertCircle size={13} className="shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Pour ouvrir les inscriptions : </span>
                  {activationBlockers.join(" ")}
                </div>
              </div>
            )}
          </div>

          {/* Bloc repliable : Règles d'inscription avancées (clôture, annulation, groupe, seuil, éligibilité) */}
          <div
            className={`rounded-xl bg-[#070c16]/70 border overflow-hidden ${
              hasAdvancedError ? "border-red-500/40" : "border-brand-white/10"
            }`}
          >
            <button
              type="button"
              onClick={() => setAdvancedRulesOpen((prev) => !prev)}
              className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-brand-white/5 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <SlidersHorizontal size={13} className="text-brand-blue shrink-0" />
                <span className="text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80">
                  Règles d&apos;inscription avancées
                </span>
                {!advancedRulesOpen && (
                  <span className="hidden sm:inline text-[10px] text-brand-white/45 truncate">
                    • {advancedSummaryParts.join(" • ")}
                  </span>
                )}
              </div>
              {advancedRulesOpen ? (
                <ChevronDown size={15} className="text-brand-white/60 shrink-0" />
              ) : (
                <ChevronRight size={15} className="text-brand-white/60 shrink-0" />
              )}
            </button>

            {advancedRulesOpen && (
              <div className="px-3.5 pb-4 pt-3 border-t border-brand-white/5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="event-reg-deadline"
                        className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80"
                      >
                        Date limite d&apos;inscription
                      </label>
                      {value.registrationDeadlineInput && !isLockedCancelled && (
                        <button
                          type="button"
                          onClick={() => updateField("registrationDeadlineInput", "")}
                          className="text-[10px] text-brand-white/40 hover:text-red-300 uppercase font-semibold cursor-pointer"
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
                      className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white focus:outline-none focus:border-brand-blue [color-scheme:dark] disabled:opacity-50"
                    />
                    <p className="text-[10px] text-brand-white/45 mt-1">
                      Optionnel ({EVENT_TIMEZONE}), avant le début de l&apos;événement.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="event-reg-cancel-hours"
                      className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
                    >
                      Délai d&apos;annulation (heures)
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
                      className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue disabled:opacity-50"
                    />
                    <p className="text-[10px] text-brand-white/45 mt-1">
                      Heures avant le début pendant lesquelles le participant peut annuler (défaut : 24h).
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="event-reg-max-per-booking"
                      className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
                    >
                      Max participants par dossier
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
                      className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue disabled:opacity-50"
                    />
                    <p className="text-[10px] text-brand-white/45 mt-1">
                      Entre 1 et 20 participants par commande (défaut : 10).
                    </p>
                  </div>

                  {value.capacityMode === "limited" && (
                    <div>
                      <label
                        htmlFor="event-reg-low-spots"
                        className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
                      >
                        Seuil « Dernières places »
                      </label>
                      <input
                        id="event-reg-low-spots"
                        type="number"
                        step={1}
                        min={1}
                        max={50}
                        disabled={isLockedCancelled}
                        value={value.lowSpotsThresholdStr}
                        onChange={(e) => updateField("lowSpotsThresholdStr", e.target.value)}
                        placeholder="5"
                        className="w-full bg-[#0c1322] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue disabled:opacity-50"
                      />
                      <p className="text-[10px] text-brand-white/45 mt-1">
                        Affiche le badge « Dernières places » sous ce seuil (défaut : 5).
                      </p>
                    </div>
                  )}
                </div>

                {/* Sous-bloc repliable : Options avancées d'éligibilité tarif membre */}
                <div className="rounded-lg bg-[#0c1322]/70 border border-brand-white/10 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setEligibilityOpen((prev) => !prev)}
                    className="w-full flex items-center justify-between px-3 py-2 text-left text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/70 hover:text-brand-white hover:bg-brand-white/5 transition-colors cursor-pointer"
                  >
                    <span>Options avancées : éligibilité au tarif membre</span>
                    {eligibilityOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>

                  {eligibilityOpen && (
                    <div className="px-3 pb-3 pt-2 border-t border-brand-white/5 space-y-3">
                      <div>
                        <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/75 mb-2">
                          Abonnements bénéficiant du tarif membre
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {TIER_OPTIONS.map((tier) => (
                            <label
                              key={tier.value}
                              className="flex items-start gap-2.5 p-2.5 rounded-lg bg-[#070c16] border border-brand-white/10 cursor-pointer hover:border-brand-blue/30 transition-colors"
                            >
                              <input
                                type="checkbox"
                                disabled={isLockedCancelled}
                                checked={value.memberEligibleTiers.includes(tier.value)}
                                onChange={() => handleToggleTier(tier.value)}
                                className="mt-0.5 rounded border-brand-white/20 text-brand-blue focus:ring-brand-blue"
                              />
                              <div className="text-xs">
                                <span className="font-semibold text-brand-white block">
                                  {tier.label}
                                </span>
                                <span className="text-[10px] text-brand-white/50">
                                  {tier.hint}
                                </span>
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
                          Codes de formules spécifiques (optionnel)
                        </label>
                        <input
                          id="event-reg-plan-codes"
                          type="text"
                          disabled={isLockedCancelled}
                          value={value.memberEligiblePlanCodesStr}
                          onChange={(e) =>
                            updateField("memberEligiblePlanCodesStr", e.target.value)
                          }
                          placeholder="Laisser vide pour utiliser les abonnements cochés ci-dessus"
                          className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue disabled:opacity-50"
                        />
                        <p className="text-[10px] text-brand-white/45 mt-1">
                          Codes séparés par des virgules (ex : adult_all_access, priv_annual_12). Si renseigné, cette liste remplace les cases ci-dessus.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
