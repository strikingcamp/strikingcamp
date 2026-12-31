"use client";

import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Loader2,
  Save,
  SlidersHorizontal,
} from "lucide-react";
import { adminUpdateKidBoxingSettingsAction } from "@/app/(admin)/admin/kid-boxing/actions";
import type { KidBoxingAgeSettings } from "@/lib/kid-boxing/types";

interface KidBoxingSettingsPanelProps {
  initialSettings: KidBoxingAgeSettings;
}

export default function KidBoxingSettingsPanel({
  initialSettings,
}: KidBoxingSettingsPanelProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [settings, setSettings] = useState<KidBoxingAgeSettings>(initialSettings);
  const [minChildAge, setMinChildAge] = useState<number>(initialSettings.minChildAge);
  const [maxChildAge, setMaxChildAge] = useState<number>(initialSettings.maxChildAge);
  const [ageRestrictionEnabled, setAgeRestrictionEnabled] = useState<boolean>(
    initialSettings.ageRestrictionEnabled
  );
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const isInvalidRange =
    !Number.isInteger(minChildAge) ||
    !Number.isInteger(maxChildAge) ||
    minChildAge < 1 ||
    minChildAge > 17 ||
    maxChildAge < 1 ||
    maxChildAge > 17 ||
    minChildAge > maxChildAge;

  const hasChanges =
    minChildAge !== settings.minChildAge ||
    maxChildAge !== settings.maxChildAge ||
    ageRestrictionEnabled !== settings.ageRestrictionEnabled;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || isInvalidRange) return;
    setFeedback(null);
    setSaving(true);

    const res = await adminUpdateKidBoxingSettingsAction({
      minChildAge,
      maxChildAge,
      ageRestrictionEnabled,
    });

    setSaving(false);

    if (!res.success || !res.settings) {
      setFeedback({
        type: "err",
        text: res.error || "Impossible d'enregistrer les paramètres d'inscription.",
      });
      return;
    }

    setSettings(res.settings);
    setMinChildAge(res.settings.minChildAge);
    setMaxChildAge(res.settings.maxChildAge);
    setAgeRestrictionEnabled(res.settings.ageRestrictionEnabled);
    setFeedback({
      type: "ok",
      text: res.settings.ageRestrictionEnabled
        ? `Paramètres enregistrés : enfants acceptés de ${res.settings.minChildAge} à ${res.settings.maxChildAge} ans inclus.`
        : "Paramètres enregistrés : le contrôle d'âge enfant est désactivé pour les nouvelles inscriptions.",
    });
  };

  return (
    <section className="rounded-2xl bg-[#0c1322] border border-white/10 overflow-hidden">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="w-full px-5 py-4 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-white/[0.02] transition-colors"
      >
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-brand-blue/15 border border-brand-blue/30 flex items-center justify-center shrink-0">
            <SlidersHorizontal className="w-4 h-4 text-brand-blue" />
          </div>
          <div>
            <h2 className="text-sm font-heading font-black uppercase tracking-wider text-white">
              Paramètres d&apos;inscription
            </h2>
            <p className="text-xs text-slate-400">
              {settings.ageRestrictionEnabled
                ? `Contrôle d'âge enfant activé : ${settings.minChildAge} à ${settings.maxChildAge} ans inclus`
                : "Contrôle d'âge enfant désactivé (aucune limite d'âge appliquée)"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {settings.source === "fallback" && (
            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/30">
              Valeurs par défaut (migration 20261227 en attente)
            </span>
          )}
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-blue">
            {isOpen ? "Masquer" : "Configurer"}
            {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </div>
      </button>

      {isOpen && (
        <form
          onSubmit={handleSave}
          className="px-5 pb-5 pt-2 border-t border-white/10 space-y-4 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[#070c16] border border-white/10 p-4">
            <div className="space-y-0.5">
              <p className="font-bold text-white">Activer le contrôle d&apos;âge enfant</p>
              <p className="text-slate-400">
                Lorsqu&apos;il est désactivé, aucune limite d&apos;âge enfant n&apos;est appliquée
                aux nouvelles inscriptions (une date de naissance valide reste exigée).
              </p>
            </div>
            <label className="inline-flex items-center gap-2.5 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={ageRestrictionEnabled}
                onChange={(e) => {
                  setAgeRestrictionEnabled(e.target.checked);
                  setFeedback(null);
                }}
                className="w-4 h-4 rounded border-white/20 bg-[#0c1322] text-brand-blue focus:ring-brand-blue"
              />
              <span className="font-bold uppercase tracking-wider text-slate-200">
                {ageRestrictionEnabled ? "Activé" : "Désactivé"}
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-slate-300 font-semibold mb-1.5">
                Âge minimum enfant (ans) *
              </label>
              <input
                type="number"
                min={1}
                max={17}
                step={1}
                disabled={!ageRestrictionEnabled}
                value={Number.isNaN(minChildAge) ? "" : minChildAge}
                onChange={(e) => {
                  setMinChildAge(Number.parseInt(e.target.value, 10));
                  setFeedback(null);
                }}
                className="w-full rounded-lg bg-[#070c16] border border-white/15 px-3.5 py-2.5 text-sm text-white disabled:opacity-50 focus:border-brand-blue focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-semibold mb-1.5">
                Âge maximum enfant (ans) *
              </label>
              <input
                type="number"
                min={1}
                max={17}
                step={1}
                disabled={!ageRestrictionEnabled}
                value={Number.isNaN(maxChildAge) ? "" : maxChildAge}
                onChange={(e) => {
                  setMaxChildAge(Number.parseInt(e.target.value, 10));
                  setFeedback(null);
                }}
                className="w-full rounded-lg bg-[#070c16] border border-white/15 px-3.5 py-2.5 text-sm text-white disabled:opacity-50 focus:border-brand-blue focus:outline-none"
              />
            </div>
          </div>

          {isInvalidRange && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-red-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
              <span>
                L&apos;âge minimum doit être inférieur ou égal à l&apos;âge maximum (bornes
                autorisées : 1 à 17 ans).
              </span>
            </div>
          )}

          {feedback && (
            <div
              className={`rounded-xl p-3 flex items-center gap-2 border ${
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

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-brand-blue shrink-0" />
              S&apos;applique uniquement aux nouvelles inscriptions (les dossiers existants et
              approuvés restent intacts).
              {settings.updatedAt && (
                <span className="text-slate-500 ml-1">
                  · Modifié le {new Date(settings.updatedAt).toLocaleString("fr-FR")}
                </span>
              )}
            </p>

            <button
              type="submit"
              disabled={saving || isInvalidRange || !hasChanges}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-blue text-brand-black font-heading font-bold text-xs uppercase tracking-wider hover:bg-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Enregistrer les paramètres
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
