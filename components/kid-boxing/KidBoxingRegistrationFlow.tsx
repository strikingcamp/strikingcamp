"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Info,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { createKidBoxingRegistrationAction } from "@/app/kid-boxing/actions";
import {
  computeKidBoxingPricing,
  formatKidBoxingEuros,
  KID_BOXING_FORMULAS,
} from "@/lib/kid-boxing/pricing";
import {
  KID_BOXING_SEASON,
  type KidBoxingFormulaCode,
  type KidBoxingInstallmentsCount,
  type KidBoxingParticipantInput,
  type KidBoxingSlotCode,
} from "@/lib/kid-boxing/types";
import type { DynamicKidBoxingSlot } from "@/lib/supabase/dynamic-schedule";

interface CreatedRegistrationFeedback {
  id: string;
  reference: string;
  totalAmountCents: number;
  installmentsCount: number;
  installments: Array<{
    installment_number: number;
    amount_cents: number;
    due_date: string;
    status: string;
  }>;
  confirmationEmailSent: boolean;
}

interface KidBoxingRegistrationFlowProps {
  initialGuardian?: {
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
  };
  ageSettings?: {
    minChildAge: number;
    maxChildAge: number;
    ageRestrictionEnabled: boolean;
  };
  dynamicSlots?: DynamicKidBoxingSlot[];
  scheduleLoadError?: boolean;
}

function makeEmptyParticipant(role: "parent" | "child"): KidBoxingParticipantInput {
  return {
    role,
    firstName: "",
    lastName: "",
    birthDate: "",
    medicalNotes: "",
  };
}

function buildParticipantsForFormula(
  formula: KidBoxingFormulaCode,
  current: KidBoxingParticipantInput[]
): KidBoxingParticipantInput[] {
  const existingParents = current.filter((p) => p.role === "parent");
  const existingChildren = current.filter((p) => p.role === "child");

  if (formula === "child_only") {
    const children =
      existingChildren.length > 0 ? existingChildren : [makeEmptyParticipant("child")];
    return children;
  }

  if (formula === "family_pack") {
    const parents = [
      existingParents[0] ?? makeEmptyParticipant("parent"),
      existingParents[1] ?? makeEmptyParticipant("parent"),
    ];
    const children = [
      existingChildren[0] ?? makeEmptyParticipant("child"),
      existingChildren[1] ?? makeEmptyParticipant("child"),
      existingChildren[2] ?? makeEmptyParticipant("child"),
    ];
    return [...parents, ...children];
  }

  // parent_child
  const parents =
    existingParents.length > 0 ? existingParents : [makeEmptyParticipant("parent")];
  const children =
    existingChildren.length > 0 ? existingChildren : [makeEmptyParticipant("child")];
  return [...parents, ...children];
}

export default function KidBoxingRegistrationFlow({
  initialGuardian,
  ageSettings = { minChildAge: 5, maxChildAge: 13, ageRestrictionEnabled: true },
  dynamicSlots = [],
  scheduleLoadError = false,
}: KidBoxingRegistrationFlowProps) {
  const selectableSlots = useMemo(() => dynamicSlots, [dynamicSlots]);

  const [formulaCode, setFormulaCode] = useState<KidBoxingFormulaCode>("parent_child");
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(
    () => selectableSlots[0]?.id ?? null
  );
  const [installmentsCount, setInstallmentsCount] = useState<KidBoxingInstallmentsCount>(1);

  const selectedSlot = useMemo(
    () => selectableSlots.find((s) => s.id === selectedTemplateId) || null,
    [selectableSlots, selectedTemplateId]
  );
  const slotCode: KidBoxingSlotCode | null = selectedSlot
    ? selectedSlot.legacySlotCode ?? selectedSlot.dynamicSlotCode
    : null;

  // Responsable légal
  const [guardianFirstName, setGuardianFirstName] = useState(initialGuardian?.firstName || "");
  const [guardianLastName, setGuardianLastName] = useState(initialGuardian?.lastName || "");
  const [guardianEmail, setGuardianEmail] = useState(initialGuardian?.email || "");
  const [guardianPhone, setGuardianPhone] = useState(initialGuardian?.phone || "");
  const [guardianAddress, setGuardianAddress] = useState("");
  const [emergencyContactName, setEmergencyContactName] = useState("");
  const [emergencyContactPhone, setEmergencyContactPhone] = useState("");
  const [consentRgpd, setConsentRgpd] = useState(false);
  const [consentRules, setConsentRules] = useState(false);

  // Participants (parents + enfants)
  const [participants, setParticipants] = useState<KidBoxingParticipantInput[]>(() =>
    buildParticipantsForFormula("parent_child", [])
  );

  // États d'envoi
  const [submitting, setSubmitting] = useState(false);
  const [submitStepLabel, setSubmitStepLabel] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdFeedback, setCreatedFeedback] = useState<CreatedRegistrationFeedback | null>(null);

  const parentsList = useMemo(
    () => participants.map((p, idx) => ({ p, idx })).filter((item) => item.p.role === "parent"),
    [participants]
  );
  const childrenList = useMemo(
    () => participants.map((p, idx) => ({ p, idx })).filter((item) => item.p.role === "child"),
    [participants]
  );

  const formulaDef = KID_BOXING_FORMULAS[formulaCode];

  const pricingPreview = useMemo(() => {
    const res = computeKidBoxingPricing({
      formulaCode,
      parentsCount: parentsList.length,
      childrenCount: childrenList.length,
      installmentsCount,
    });
    return res.ok ? res.breakdown : null;
  }, [formulaCode, parentsList.length, childrenList.length, installmentsCount]);

  const installmentOptions = useMemo(() => {
    const options: Array<{ count: KidBoxingInstallmentsCount; amounts: number[] }> = [];
    for (const count of [1, 2, 3] as KidBoxingInstallmentsCount[]) {
      const res = computeKidBoxingPricing({
        formulaCode,
        parentsCount: parentsList.length,
        childrenCount: childrenList.length,
        installmentsCount: count,
      });
      if (res.ok) {
        options.push({
          count,
          amounts: res.breakdown.installments.map((i) => i.amountCents),
        });
      }
    }
    return options;
  }, [formulaCode, parentsList.length, childrenList.length]);

  const handleFormulaChange = (nextFormula: KidBoxingFormulaCode) => {
    setFormulaCode(nextFormula);
    setParticipants((prev) => buildParticipantsForFormula(nextFormula, prev));
    setFormError(null);
  };

  const updateParticipant = (
    index: number,
    field: keyof KidBoxingParticipantInput,
    value: string
  ) => {
    setParticipants((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: value } : item))
    );
  };

  const addParticipant = (role: "parent" | "child") => {
    if (formulaCode === "family_pack") return;
    if (role === "parent" && (!formulaDef.allowExtraParents || parentsList.length >= 4)) return;
    if (role === "child" && (!formulaDef.allowExtraChildren || childrenList.length >= 8)) return;
    setParticipants((prev) => [...prev, makeEmptyParticipant(role)]);
  };

  const removeParticipant = (index: number) => {
    if (formulaCode === "family_pack") return;
    const target = participants[index];
    if (!target) return;
    if (target.role === "parent" && formulaCode === "parent_child" && parentsList.length <= 1) {
      return;
    }
    if (target.role === "child" && childrenList.length <= 1) {
      return;
    }
    setParticipants((prev) => prev.filter((_, i) => i !== index));
  };

  const copyGuardianToFirstParent = () => {
    const firstParent = parentsList[0];
    if (!firstParent) return;
    setParticipants((prev) =>
      prev.map((item, i) =>
        i === firstParent.idx
          ? {
              ...item,
              firstName: guardianFirstName.trim() || item.firstName,
              lastName: guardianLastName.trim() || item.lastName,
            }
          : item
      )
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);

    if (!slotCode || !selectedSlot) {
      setFormError(
        "Aucun créneau Kid Boxing actif n'est disponible pour l'inscription. Contactez le club au 06 14 95 88 49."
      );
      return;
    }

    if (!pricingPreview) {
      setFormError("La composition familiale ne correspond pas à la formule sélectionnée.");
      return;
    }

    setSubmitting(true);
    setSubmitStepLabel("Enregistrement sécurisé de votre demande d'inscription…");

    try {
      const createRes = await createKidBoxingRegistrationAction({
        formulaCode,
        slotCode,
        templateId: selectedSlot.id,
        installmentsCount,
        paymentMethod: "manual_pending",
        guardian: {
          firstName: guardianFirstName,
          lastName: guardianLastName,
          email: guardianEmail,
          phone: guardianPhone,
          address: guardianAddress,
          emergencyContactName,
          emergencyContactPhone,
          consentRgpd,
          consentRules,
        },
        participants,
      });

      if (!createRes.success || !createRes.data) {
        setFormError(createRes.error || "Impossible d'enregistrer votre inscription.");
        setSubmitting(false);
        setSubmitStepLabel(null);
        return;
      }

      const created = createRes.data;

      // Parcours sans Stripe et sans document : confirmation directe en attente de validation
      setCreatedFeedback({
        id: created.id,
        reference: created.reference,
        totalAmountCents: created.total_amount_cents,
        installmentsCount: created.installments_count,
        installments: created.installments,
        confirmationEmailSent: created.confirmationEmailSent,
      });
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : "Une erreur technique inattendue est survenue."
      );
    } finally {
      setSubmitting(false);
      setSubmitStepLabel(null);
    }
  };

  // Écran de confirmation post-envoi : dossier enregistré en attente de validation administrative
  if (createdFeedback) {
    return (
      <div className="bg-[#0c1322] border border-brand-blue/30 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl bg-brand-blue/15 border border-brand-blue/30 flex items-center justify-center shrink-0">
            <Clock className="w-6 h-6 text-brand-blue" />
          </div>
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-brand-blue">
              Demande reçue — En attente de validation
            </span>
            <h2 className="text-2xl font-heading font-bold text-white uppercase">
              Référence dossier :{" "}
              <span className="text-brand-blue font-mono">{createdFeedback.reference}</span>
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Votre demande d&apos;inscription familiale KID BOXING {KID_BOXING_SEASON} a bien été
              enregistrée et transmise à l&apos;administration du club.{" "}
              <strong className="text-white">
                Votre inscription est en attente de validation.
              </strong>
            </p>
          </div>
        </div>

        {createdFeedback.confirmationEmailSent ? (
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-4 text-xs text-emerald-200 flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Un e-mail confirmant la réception de votre dossier a été envoyé à{" "}
              <strong className="text-white">{guardianEmail}</strong>.
            </p>
          </div>
        ) : (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-4 text-xs text-amber-200 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Votre dossier est bien enregistré, mais l&apos;e-mail de confirmation n&apos;a pas pu
              être envoyé. Conservez précieusement votre référence{" "}
              <strong className="font-mono text-white">{createdFeedback.reference}</strong> ou
              contactez le club au{" "}
              <a href="tel:0614958849" className="underline text-amber-100">
                06 14 95 88 49
              </a>
              .
            </p>
          </div>
        )}

        <div className="rounded-xl bg-brand-blue/10 border border-brand-blue/30 p-4 text-sm text-slate-200 flex items-start gap-3">
          <Info className="w-5 h-5 text-brand-blue shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-white">Prochaines étapes</p>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">
              Notre équipe va examiner votre demande d&apos;inscription. Aucun paiement en ligne
              n&apos;a été prélevé : après validation de votre dossier, le règlement selon votre
              échéancier choisi ({createdFeedback.installmentsCount}x) s&apos;effectuera directement
              auprès du club par <strong>espèces, virement ou chèque</strong>.
            </p>
          </div>
        </div>

        <div className="bg-[#070c16] border border-white/10 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-400">Montant total prévu</span>
            <span className="text-lg font-heading font-bold text-white">
              {formatKidBoxingEuros(createdFeedback.totalAmountCents)}
            </span>
          </div>
          <div className="border-t border-white/10 pt-3 space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Échéancier prévisionnel ({createdFeedback.installmentsCount}x — en attente d&apos;encaissement)
            </p>
            {createdFeedback.installments.map((inst) => (
              <div
                key={inst.installment_number}
                className="flex items-center justify-between text-xs text-slate-200"
              >
                <span>
                  Échéance {inst.installment_number}/{createdFeedback.installmentsCount} —{" "}
                  {inst.installment_number === 1
                    ? "À la date d'approbation"
                    : `+${inst.installment_number - 1} mois après approbation`}
                </span>
                <span className="font-semibold text-white">
                  {formatKidBoxingEuros(inst.amount_cents)} · En attente
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Link
            href={`/kid-boxing/confirmation?ref=${encodeURIComponent(createdFeedback.reference)}`}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-brand-blue text-brand-black font-heading font-bold text-xs uppercase tracking-wider hover:bg-white transition-colors"
          >
            Consulter le récapitulatif du dossier
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-white/10 text-white font-heading font-bold text-xs uppercase tracking-wider hover:bg-white/15 transition-colors"
          >
            Retour à l&apos;accueil
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Colonne principale : Formulaire unique en 8 sections claires */}
      <div className="lg:col-span-8 space-y-6">
        {/* ── 1. CHOIX DE LA FORMULE ─────────────────────────────────────── */}
        <section className="bg-[#0c1322] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-3">
            <span className="w-7 h-7 rounded-full bg-brand-blue/15 text-brand-blue border border-brand-blue/30 text-xs font-bold flex items-center justify-center">
              1
            </span>
            <div>
              <h2 className="text-lg font-heading font-bold text-white uppercase tracking-wide">
                Choisissez votre formule
              </h2>
              <p className="text-xs text-slate-400">
                1 parent = 1 inscription = 1 famille. Aucune création de compte requise.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(
              [
                { code: "child_only" as KidBoxingFormulaCode, displayName: "Enfant seul" },
                { code: "parent_child" as KidBoxingFormulaCode, displayName: "Parent + Enfants" },
              ]
            ).map(({ code, displayName }) => {
              const def = KID_BOXING_FORMULAS[code];
              const selected = formulaCode === code;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => handleFormulaChange(code)}
                  className={`text-left rounded-xl p-5 border transition-all flex flex-col justify-between gap-4 ${
                    selected
                      ? "bg-brand-blue/12 border-brand-blue shadow-lg shadow-brand-blue/10"
                      : "bg-[#070c16] border-white/10 hover:border-white/25"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-base font-heading font-bold text-white uppercase">
                      {displayName}
                    </span>
                    {selected && (
                      <span className="w-5 h-5 rounded-full bg-brand-blue text-brand-black flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>
                  <div className="pt-2 border-t border-white/10 flex items-baseline gap-1.5">
                    <span className="text-2xl font-heading font-black text-white">
                      {formatKidBoxingEuros(def.basePriceCents)}
                    </span>
                    <span className="text-xs text-slate-400 font-semibold uppercase">
                      / saison
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* ── 2. RESPONSABLE LÉGAL ───────────────────────────────────────── */}
        <section className="bg-[#0c1322] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-3">
            <span className="w-7 h-7 rounded-full bg-brand-blue/15 text-brand-blue border border-brand-blue/30 text-xs font-bold flex items-center justify-center">
              2
            </span>
            <div>
              <h2 className="text-lg font-heading font-bold text-white uppercase tracking-wide">
                Responsable légal
              </h2>
              <p className="text-xs text-slate-400">
                Coordonnées de référence pour le suivi du dossier et les confirmations de paiement.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Prénom *
              </label>
              <input
                type="text"
                required
                value={guardianFirstName}
                onChange={(e) => setGuardianFirstName(e.target.value)}
                placeholder="Ex. Karim"
                className="w-full rounded-lg bg-[#070c16] border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-brand-blue focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Nom *</label>
              <input
                type="text"
                required
                value={guardianLastName}
                onChange={(e) => setGuardianLastName(e.target.value)}
                placeholder="Ex. Benali"
                className="w-full rounded-lg bg-[#070c16] border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-brand-blue focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Adresse e-mail *
              </label>
              <input
                type="email"
                required
                value={guardianEmail}
                onChange={(e) => setGuardianEmail(e.target.value)}
                placeholder="prenom.nom@exemple.fr"
                className="w-full rounded-lg bg-[#070c16] border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-brand-blue focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Téléphone *
              </label>
              <input
                type="tel"
                required
                value={guardianPhone}
                onChange={(e) => setGuardianPhone(e.target.value)}
                placeholder="06 00 00 00 00"
                className="w-full rounded-lg bg-[#070c16] border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-brand-blue focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Adresse postale (facultatif)
              </label>
              <input
                type="text"
                value={guardianAddress}
                onChange={(e) => setGuardianAddress(e.target.value)}
                placeholder="Rue, code postal, Marseille"
                className="w-full rounded-lg bg-[#070c16] border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-brand-blue focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Contact d&apos;urgence — Nom (facultatif)
              </label>
              <input
                type="text"
                value={emergencyContactName}
                onChange={(e) => setEmergencyContactName(e.target.value)}
                placeholder="Nom et prénom"
                className="w-full rounded-lg bg-[#070c16] border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-brand-blue focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Contact d&apos;urgence — Téléphone (facultatif)
              </label>
              <input
                type="tel"
                value={emergencyContactPhone}
                onChange={(e) => setEmergencyContactPhone(e.target.value)}
                placeholder="06 00 00 00 00"
                className="w-full rounded-lg bg-[#070c16] border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-brand-blue focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* ── 3. PARENTS & ENFANTS PARTICIPANTS ──────────────────────────── */}
        <section className="bg-[#0c1322] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="w-7 h-7 rounded-full bg-brand-blue/15 text-brand-blue border border-brand-blue/30 text-xs font-bold flex items-center justify-center">
                3
              </span>
              <div>
                <h2 className="text-lg font-heading font-bold text-white uppercase tracking-wide">
                  Participants de la famille
                </h2>
                <p className="text-xs text-slate-400">
                  {formulaCode === "family_pack"
                    ? "Pack Famille : composition exacte de 2 parents et 3 enfants."
                    : `${parentsList.length} parent(s) · ${childrenList.length} enfant(s)`}
                </p>
              </div>
            </div>

            {formulaCode !== "child_only" && parentsList.length > 0 && (
              <button
                type="button"
                onClick={copyGuardianToFirstParent}
                className="text-xs text-brand-blue hover:text-white underline underline-offset-4 transition-colors"
              >
                Utiliser le responsable légal comme Parent #1
              </button>
            )}
          </div>

          {/* Bloc Parents pratiquants */}
          {formulaCode !== "child_only" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-widest text-brand-blue flex items-center gap-1.5">
                  <Users className="w-4 h-4" />
                  Parents pratiquants ({parentsList.length})
                </h3>
                {formulaDef.allowExtraParents && parentsList.length < 4 && (
                  <button
                    type="button"
                    onClick={() => addParticipant("parent")}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-white border border-white/15 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5 text-brand-blue" />
                    Ajouter un parent (+150 €)
                  </button>
                )}
              </div>

              <div className="space-y-3">
                {parentsList.map(({ p, idx }, parentOrder) => (
                  <div
                    key={`parent-${idx}`}
                    className="rounded-xl bg-[#070c16] border border-white/10 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                        Parent #{parentOrder + 1}
                        {formulaCode === "parent_child" && parentOrder > 0 && (
                          <span className="ml-2 text-brand-blue">(+150 €)</span>
                        )}
                      </span>
                      {formulaCode === "parent_child" && parentsList.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeParticipant(idx)}
                          className="text-xs text-red-400 hover:text-red-300 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Retirer
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <input
                        type="text"
                        required
                        placeholder="Prénom *"
                        value={p.firstName}
                        onChange={(e) => updateParticipant(idx, "firstName", e.target.value)}
                        className="rounded-lg bg-[#0c1322] border border-white/15 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-brand-blue focus:outline-none"
                      />
                      <input
                        type="text"
                        required
                        placeholder="Nom *"
                        value={p.lastName}
                        onChange={(e) => updateParticipant(idx, "lastName", e.target.value)}
                        className="rounded-lg bg-[#0c1322] border border-white/15 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-brand-blue focus:outline-none"
                      />
                      <input
                        type="date"
                        required
                        aria-label={`Date de naissance Parent ${parentOrder + 1}`}
                        value={p.birthDate}
                        onChange={(e) => updateParticipant(idx, "birthDate", e.target.value)}
                        className="rounded-lg bg-[#0c1322] border border-white/15 px-3 py-2 text-sm text-white focus:border-brand-blue focus:outline-none"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Bloc Enfants pratiquants */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-widest text-brand-blue flex items-center gap-1.5">
                <UserPlus className="w-4 h-4" />
                {ageSettings.ageRestrictionEnabled
                  ? `Enfants inscrits — ${ageSettings.minChildAge} à ${ageSettings.maxChildAge} ans inclus (${childrenList.length})`
                  : `Enfants inscrits (${childrenList.length})`}
              </h3>
              {formulaDef.allowExtraChildren && childrenList.length < 8 && (
                <button
                  type="button"
                  onClick={() => addParticipant("child")}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-white border border-white/15 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 text-brand-blue" />
                  Ajouter un enfant (+250 €)
                </button>
              )}
            </div>

            <div className="space-y-3">
              {childrenList.map(({ p, idx }, childOrder) => (
                <div
                  key={`child-${idx}`}
                  className="rounded-xl bg-[#070c16] border border-white/10 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                      Enfant #{childOrder + 1}
                      {formulaCode !== "family_pack" && childOrder > 0 && (
                        <span className="ml-2 text-brand-blue">(+250 €)</span>
                      )}
                    </span>
                    {formulaCode !== "family_pack" && childrenList.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeParticipant(idx)}
                        className="text-xs text-red-400 hover:text-red-300 inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Retirer
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      required
                      placeholder="Prénom *"
                      value={p.firstName}
                      onChange={(e) => updateParticipant(idx, "firstName", e.target.value)}
                      className="rounded-lg bg-[#0c1322] border border-white/15 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-brand-blue focus:outline-none"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Nom *"
                      value={p.lastName}
                      onChange={(e) => updateParticipant(idx, "lastName", e.target.value)}
                      className="rounded-lg bg-[#0c1322] border border-white/15 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-brand-blue focus:outline-none"
                    />
                    <input
                      type="date"
                      required
                      aria-label={`Date de naissance Enfant ${childOrder + 1}`}
                      value={p.birthDate}
                      onChange={(e) => updateParticipant(idx, "birthDate", e.target.value)}
                      className="rounded-lg bg-[#0c1322] border border-white/15 px-3 py-2 text-sm text-white focus:border-brand-blue focus:outline-none"
                    />
                  </div>
                  <input
                    type="text"
                    placeholder="Précisions médicales ou allergies (facultatif)"
                    value={p.medicalNotes || ""}
                    onChange={(e) => updateParticipant(idx, "medicalNotes", e.target.value)}
                    className="w-full rounded-lg bg-[#0c1322] border border-white/10 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:border-brand-blue focus:outline-none"
                  />
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── 4. CHOIX DU CRÉNEAU ────────────────────────────────────────── */}
        <section className="bg-[#0c1322] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-3">
            <span className="w-7 h-7 rounded-full bg-brand-blue/15 text-brand-blue border border-brand-blue/30 text-xs font-bold flex items-center justify-center">
              4
            </span>
            <div>
              <h2 className="text-lg font-heading font-bold text-white uppercase tracking-wide">
                Choix du créneau
              </h2>
              <p className="text-xs text-slate-400">
                Séances encadrées hors vacances scolaires — Saison {KID_BOXING_SEASON}.
              </p>
            </div>
          </div>

          {scheduleLoadError ? (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-4 text-xs text-amber-200 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                Impossible de charger les créneaux Kid Boxing depuis le planning du club. Veuillez
                actualiser la page ou contacter le club au{" "}
                <a href="tel:0614958849" className="underline font-semibold text-white">
                  06 14 95 88 49
                </a>
                .
              </span>
            </div>
          ) : selectableSlots.length === 0 ? (
            <div className="rounded-xl bg-[#070c16] border border-white/10 p-5 text-xs text-slate-300 space-y-2">
              <p className="font-semibold text-white">
                Aucun créneau Kid Boxing n&apos;est actuellement ouvert à l&apos;inscription.
              </p>
              <p className="text-slate-400 leading-relaxed">
                Les créneaux sont synchronisés en temps réel avec le planning du club. Consultez la{" "}
                <Link href="/planning" className="text-brand-blue underline">
                  page Planning
                </Link>{" "}
                ou contactez le club au{" "}
                <a href="tel:0614958849" className="text-brand-blue underline">
                  06 14 95 88 49
                </a>
                .
              </p>
            </div>
          ) : (
            <div
              className={`grid grid-cols-1 ${
                selectableSlots.length > 1 ? "sm:grid-cols-2" : ""
              } gap-3`}
            >
              {selectableSlots.map((slot) => {
                const selected = selectedTemplateId === slot.id;
                return (
                  <button
                    key={slot.id}
                    type="button"
                    onClick={() => setSelectedTemplateId(slot.id)}
                    className={`text-left rounded-xl p-4 border transition-all ${
                      selected
                        ? "bg-brand-blue/12 border-brand-blue"
                        : "bg-[#070c16] border-white/10 hover:border-white/25"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-2 text-base font-heading font-bold text-white uppercase">
                        <Calendar className="w-4 h-4 text-brand-blue" />
                        {slot.dayLabel}
                      </span>
                      {selected && <CheckCircle2 className="w-5 h-5 text-brand-blue" />}
                    </div>
                    <p className="text-sm font-semibold text-brand-blue mt-1">{slot.timeLabel}</p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Hors vacances scolaires{slot.level ? ` · ${slot.level}` : ""}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* ── 5. PAIEMENT EN 1, 2 OU 3 FOIS ──────────────────────────────── */}
        <section className="bg-[#0c1322] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-3">
            <span className="w-7 h-7 rounded-full bg-brand-blue/15 text-brand-blue border border-brand-blue/30 text-xs font-bold flex items-center justify-center">
              5
            </span>
            <div>
              <h2 className="text-lg font-heading font-bold text-white uppercase tracking-wide">
                Modalité de paiement (1x, 2x ou 3x)
              </h2>
              <p className="text-xs text-slate-400">
                Choisissez votre préférence d&apos;échelonnement sans frais. Le règlement
                s&apos;effectuera auprès du club (espèces, virement ou chèque) après validation du
                dossier.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {installmentOptions.map((opt) => {
              const selected = installmentsCount === opt.count;
              return (
                <button
                  key={opt.count}
                  type="button"
                  onClick={() => setInstallmentsCount(opt.count)}
                  className={`text-left rounded-xl p-4 border transition-all space-y-1.5 ${
                    selected
                      ? "bg-brand-blue/12 border-brand-blue"
                      : "bg-[#070c16] border-white/10 hover:border-white/25"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-heading font-bold text-white uppercase">
                      Paiement en {opt.count} fois
                    </span>
                    {selected && <CheckCircle2 className="w-4 h-4 text-brand-blue" />}
                  </div>
                  <p className="text-lg font-heading font-black text-brand-blue">
                    {opt.count === 1
                      ? formatKidBoxingEuros(opt.amounts[0])
                      : `${formatKidBoxingEuros(opt.amounts[0])} / échéance 1`}
                  </p>
                  <p className="text-[11px] text-slate-400 leading-snug">
                    {opt.amounts.map((a) => formatKidBoxingEuros(a)).join(" + ")}
                  </p>
                </button>
              );
            })}
          </div>

          {pricingPreview && (
            <div className="rounded-xl bg-[#070c16] border border-white/10 p-4 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
                Détail exact de votre échéancier (calculé à partir de la date d&apos;approbation)
              </p>
              {pricingPreview.installments.map((inst) => (
                <div
                  key={inst.installmentNumber}
                  className="flex items-center justify-between text-xs text-slate-200"
                >
                  <span>
                    Échéance {inst.installmentNumber}/{pricingPreview.installmentsCount} —{" "}
                    {inst.installmentNumber === 1
                      ? "À la date d'approbation administrative"
                      : `+${inst.installmentNumber - 1} mois après approbation`}
                  </span>
                  <span className="font-bold text-white">
                    {formatKidBoxingEuros(inst.amountCents)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* ── 6. CONSENTEMENTS & VALIDATION ──────────────────────────────── */}
        <section className="bg-[#0c1322] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-3">
            <span className="w-7 h-7 rounded-full bg-brand-blue/15 text-brand-blue border border-brand-blue/30 text-xs font-bold flex items-center justify-center">
              6
            </span>
            <h2 className="text-lg font-heading font-bold text-white uppercase tracking-wide">
              Consentements & validation
            </h2>
          </div>

          <div className="space-y-3 text-xs text-slate-300">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={consentRules}
                onChange={(e) => setConsentRules(e.target.checked)}
                className="mt-0.5 rounded border-white/20 bg-[#070c16] text-brand-blue focus:ring-brand-blue"
              />
              <span>
                J&apos;accepte le règlement intérieur du club Striking Camp et j&apos;atteste être le
                responsable légal des enfants inscrits dans ce dossier. *
              </span>
            </label>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={consentRgpd}
                onChange={(e) => setConsentRgpd(e.target.checked)}
                className="mt-0.5 rounded border-white/20 bg-[#070c16] text-brand-blue focus:ring-brand-blue"
              />
              <span>
                J&apos;accepte que mes données soient traitées par Striking Camp exclusivement pour
                la gestion de cette inscription familiale (RGPD). *
              </span>
            </label>
          </div>

          {formError && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3.5 text-xs text-red-200 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !pricingPreview || !selectedSlot}
            className="w-full py-4 px-6 rounded-xl bg-brand-blue hover:bg-white text-brand-black font-heading font-black text-sm uppercase tracking-wider transition-all shadow-lg shadow-brand-blue/25 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2.5"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{submitStepLabel || "Traitement en cours…"}</span>
              </>
            ) : (
              <>
                <CreditCard className="w-4 h-4" />
                <span>Valider ma demande d&apos;inscription</span>
              </>
            )}
          </button>

          <p className="text-[11px] text-slate-400 flex items-center justify-center gap-1.5 text-center">
            <ShieldCheck className="w-4 h-4 text-brand-blue shrink-0" />
            Aucun paiement en ligne immédiat · Tarif vérifié côté serveur · Dossier soumis à
            validation du club.
          </p>
        </section>
      </div>

      {/* Colonne droite sticky : Récapitulatif temps réel */}
      <aside className="lg:col-span-4 lg:sticky lg:top-28 bg-[#0c1322] border border-brand-blue/25 rounded-2xl p-5 sm:p-6 space-y-5">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-widest text-brand-blue">
            Récapitulatif familial
          </span>
          <h3 className="text-xl font-heading font-black text-white uppercase mt-0.5">
            {formulaDef.name}
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            {selectedSlot
              ? `${selectedSlot.fullLabel} · Hors vacances scolaires`
              : "Aucun créneau actif disponible"}
          </p>
        </div>

        {pricingPreview && (
          <div className="space-y-2.5 border-t border-white/10 pt-4 text-xs">
            <div className="flex justify-between text-slate-300">
              <span>Formule de base ({formulaDef.shortLabel})</span>
              <span className="font-semibold text-white">
                {formatKidBoxingEuros(pricingPreview.baseAmountCents)}
              </span>
            </div>
            {pricingPreview.extraChildrenCount > 0 && (
              <div className="flex justify-between text-slate-300">
                <span>
                  {pricingPreview.extraChildrenCount} enfant(s) supplémentaire(s)
                </span>
                <span className="font-semibold text-white">
                  +{formatKidBoxingEuros(pricingPreview.extraChildrenAmountCents)}
                </span>
              </div>
            )}
            {pricingPreview.extraParentsCount > 0 && (
              <div className="flex justify-between text-slate-300">
                <span>
                  {pricingPreview.extraParentsCount} parent(s) supplémentaire(s)
                </span>
                <span className="font-semibold text-white">
                  +{formatKidBoxingEuros(pricingPreview.extraParentsAmountCents)}
                </span>
              </div>
            )}
            <div className="flex justify-between items-baseline border-t border-white/10 pt-3">
              <span className="text-sm font-bold text-white uppercase">Total saison</span>
              <span className="text-2xl font-heading font-black text-brand-blue">
                {formatKidBoxingEuros(pricingPreview.totalAmountCents)}
              </span>
            </div>
            <div className="rounded-lg bg-[#070c16] border border-white/10 p-3 space-y-1.5 mt-2">
              <div className="flex justify-between text-[11px] font-semibold text-slate-300">
                <span>Mode choisi</span>
                <span className="text-white">Paiement en {installmentsCount}x</span>
              </div>
              {pricingPreview.installments.map((inst) => (
                <div
                  key={inst.installmentNumber}
                  className="flex justify-between text-[11px] text-slate-400"
                >
                  <span>Échéance {inst.installmentNumber}</span>
                  <span className="text-slate-200 font-medium">
                    {formatKidBoxingEuros(inst.amountCents)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="border-t border-white/10 pt-4 space-y-2 text-[11px] text-slate-400">
          <p className="flex justify-between">
            <span>Composition</span>
            <span className="text-slate-200 font-medium">
              {parentsList.length} parent(s) · {childrenList.length} enfant(s)
            </span>
          </p>
          <p className="pt-2 text-[11px] leading-relaxed text-slate-400">
            Lieu : <strong className="text-slate-200">268 avenue de la Capelette, 13010 Marseille</strong>
            <br />
            Infos club :{" "}
            <a href="tel:0614958849" className="text-brand-blue hover:underline">
              06 14 95 88 49
            </a>
          </p>
        </div>
      </aside>
    </form>
  );
}
