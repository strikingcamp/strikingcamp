"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Info,
  Loader2,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  User,
  UserPlus,
} from "lucide-react";
import { createKidBoxingRegistrationAction } from "@/app/kid-boxing/actions";
import {
  computeKidBoxingPricing,
  formatKidBoxingEuros,
  KID_BOXING_FORMULAS,
} from "@/lib/kid-boxing/pricing";
import {
  buildKidBoxingSingleParentParticipants,
  validateKidBoxingChildrenStep,
  validateKidBoxingParentStep,
  validateKidBoxingSingleParentForm,
  type KidBoxingChildFormInput,
  type KidBoxingPublicFormulaCode,
  type KidBoxingSingleParentFieldErrors,
} from "@/lib/kid-boxing/validation";
import {
  KID_BOXING_SEASON,
  type KidBoxingInstallmentsCount,
  type KidBoxingSlotCode,
} from "@/lib/kid-boxing/types";
import type { DynamicKidBoxingSlot } from "@/lib/supabase/dynamic-schedule";

const MAX_CHILDREN = 8;

type WizardStep = 1 | 2 | 3 | 4;

const WIZARD_STEPS: Array<{ step: WizardStep; shortTitle: string; title: string }> = [
  { step: 1, shortTitle: "Formule", title: "Formule & paiement" },
  { step: 2, shortTitle: "Parent", title: "Parent responsable" },
  { step: 3, shortTitle: "Enfants", title: "Enfants" },
  { step: 4, shortTitle: "Récapitulatif", title: "Récapitulatif & confirmation" },
];

const PUBLIC_FORMULA_OPTIONS: Array<{
  code: KidBoxingPublicFormulaCode;
  displayName: string;
  subtitle: string;
}> = [
  {
    code: "child_only",
    displayName: "Enfant seul",
    subtitle: "Inscription d'un ou plusieurs enfants, encadrés sous la responsabilité d'un parent.",
  },
  {
    code: "parent_child",
    displayName: "Parent + Enfants",
    subtitle: "Le parent responsable pratique en binôme avec son ou ses enfants.",
  },
];

const INSTALLMENT_CHOICES: Array<{
  count: KidBoxingInstallmentsCount;
  label: string;
  caption: string;
}> = [
  { count: 1, label: "Paiement en 1 fois", caption: "Règlement unique au club" },
  { count: 2, label: "Paiement en 2 fois", caption: "Échelonné sans frais" },
  { count: 3, label: "Paiement en 3 fois", caption: "Échelonné sans frais" },
];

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

function makeEmptyChild(id: string): KidBoxingChildFormInput {
  return {
    id,
    firstName: "",
    lastName: "",
    birthDate: "",
  };
}

function formatBirthDateFr(isoDate: string): string {
  const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export default function KidBoxingRegistrationFlow({
  initialGuardian,
  ageSettings = { minChildAge: 5, maxChildAge: 13, ageRestrictionEnabled: true },
  dynamicSlots = [],
  scheduleLoadError = false,
}: KidBoxingRegistrationFlowProps) {
  const selectableSlots = useMemo(() => dynamicSlots, [dynamicSlots]);
  const nextChildIdRef = useRef(2);
  const topAnchorRef = useRef<HTMLDivElement | null>(null);

  // Association technique automatique au template Kid Boxing actif principal de Supabase
  // (organisation hebdomadaire unique regroupant les entraînements actifs sans sélection manuelle)
  const selectedSlot = selectableSlots[0] ?? null;
  const slotCode: KidBoxingSlotCode | null = selectedSlot
    ? selectedSlot.legacySlotCode ?? selectedSlot.dynamicSlotCode
    : null;

  // Navigation 4 étapes (une seule étape visible à la fois)
  const [currentStep, setCurrentStep] = useState<WizardStep>(1);

  // Étape 1 : Formule & modalité de paiement
  const [formulaCode, setFormulaCode] = useState<KidBoxingPublicFormulaCode>("parent_child");
  const [installmentsCount, setInstallmentsCount] = useState<KidBoxingInstallmentsCount>(1);

  // Étape 2 : Parent responsable (bloc unique)
  const [parentFirstName, setParentFirstName] = useState(initialGuardian?.firstName || "");
  const [parentLastName, setParentLastName] = useState(initialGuardian?.lastName || "");
  const [parentPhone, setParentPhone] = useState(initialGuardian?.phone || "");
  const [parentEmail, setParentEmail] = useState(initialGuardian?.email || "");
  const [parentBirthDate, setParentBirthDate] = useState("");

  // Étape 3 : Enfants (1 par défaut, ajout/suppression jusqu'à 8)
  const [children, setChildren] = useState<KidBoxingChildFormInput[]>(() => [
    makeEmptyChild("child-1"),
  ]);

  // Étape 4 : Consentements obligatoires
  const [consentRgpd, setConsentRgpd] = useState(false);
  const [consentRules, setConsentRules] = useState(false);

  // Validation & soumission
  const [fieldErrors, setFieldErrors] = useState<KidBoxingSingleParentFieldErrors | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitStepLabel, setSubmitStepLabel] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdFeedback, setCreatedFeedback] = useState<CreatedRegistrationFeedback | null>(null);

  const practicingParentsCount = formulaCode === "parent_child" ? 1 : 0;
  const formulaDef = KID_BOXING_FORMULAS[formulaCode];
  const formulaDisplayName =
    formulaCode === "child_only" ? "Enfant seul" : "Parent + Enfants";

  // Calcul tarifaire exact (affiché UNIQUEMENT à l'étape 4 — Récapitulatif final)
  const pricingSummary = useMemo(() => {
    const res = computeKidBoxingPricing({
      formulaCode,
      parentsCount: practicingParentsCount,
      childrenCount: children.length,
      installmentsCount,
    });
    return res.ok ? res.breakdown : null;
  }, [formulaCode, practicingParentsCount, children.length, installmentsCount]);

  const scrollToWizardTop = () => {
    if (topAnchorRef.current) {
      topAnchorRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const clearParentFieldError = (
    field: keyof KidBoxingSingleParentFieldErrors["parent"]
  ) => {
    if (!fieldErrors?.parent[field]) return;
    setFieldErrors((prev) => {
      if (!prev) return null;
      const nextParent = { ...prev.parent };
      delete nextParent[field];
      return { ...prev, parent: nextParent };
    });
  };

  const clearChildFieldError = (
    childId: string,
    field: "firstName" | "lastName" | "birthDate"
  ) => {
    if (!fieldErrors?.children[childId]?.[field]) return;
    setFieldErrors((prev) => {
      if (!prev) return null;
      const currentChildErrors = prev.children[childId];
      if (!currentChildErrors) return prev;
      const nextChildErrors = { ...currentChildErrors };
      delete nextChildErrors[field];
      const nextChildren = { ...prev.children };
      if (Object.keys(nextChildErrors).length === 0) {
        delete nextChildren[childId];
      } else {
        nextChildren[childId] = nextChildErrors;
      }
      return { ...prev, children: nextChildren };
    });
  };

  const handleFormulaChange = (nextFormula: KidBoxingPublicFormulaCode) => {
    setFormulaCode(nextFormula);
    setFormError(null);
    if (nextFormula === "child_only") {
      clearParentFieldError("birthDate");
    }
  };

  const updateChild = (
    childId: string,
    field: "firstName" | "lastName" | "birthDate",
    value: string
  ) => {
    setChildren((prev) =>
      prev.map((item) => (item.id === childId ? { ...item, [field]: value } : item))
    );
    clearChildFieldError(childId, field);
    setFormError(null);
  };

  const addChild = () => {
    if (children.length >= MAX_CHILDREN) return;
    const newId = `child-${nextChildIdRef.current++}`;
    setChildren((prev) => [...prev, makeEmptyChild(newId)]);
    setFormError(null);
  };

  const removeChild = (childId: string) => {
    if (children.length <= 1) return;
    setChildren((prev) => prev.filter((item) => item.id !== childId));
    setFieldErrors((prev) => {
      if (!prev || !prev.children[childId]) return prev;
      const nextChildren = { ...prev.children };
      delete nextChildren[childId];
      return { ...prev, children: nextChildren };
    });
    setFormError(null);
  };

  const goToStep = (target: WizardStep) => {
    setFormError(null);
    setCurrentStep(target);
    scrollToWizardTop();
  };

  const handleNextStep = () => {
    setFormError(null);

    if (currentStep === 1) {
      if (scheduleLoadError || !selectedSlot || !slotCode) {
        setFormError(
          "Aucun créneau Kid Boxing actif n'est disponible pour l'inscription. Contactez le club au 06 14 95 88 49."
        );
        return;
      }
      goToStep(2);
      return;
    }

    if (currentStep === 2) {
      const parentCheck = validateKidBoxingParentStep(formulaCode, {
        firstName: parentFirstName,
        lastName: parentLastName,
        phone: parentPhone,
        email: parentEmail,
        birthDate: parentBirthDate,
      });
      if (!parentCheck.ok) {
        setFieldErrors((prev) => ({
          parent: parentCheck.errors,
          children: prev?.children || {},
        }));
        setFormError("Veuillez compléter correctement les informations du parent responsable.");
        return;
      }
      setFieldErrors((prev) => (prev ? { ...prev, parent: {} } : null));
      goToStep(3);
      return;
    }

    if (currentStep === 3) {
      const childrenCheck = validateKidBoxingChildrenStep(children, ageSettings);
      if (!childrenCheck.ok) {
        setFieldErrors((prev) => ({
          parent: prev?.parent || {},
          children: childrenCheck.errors,
          summary: childrenCheck.summary,
        }));
        setFormError(
          childrenCheck.summary || "Veuillez vérifier les informations des enfants avant de continuer."
        );
        return;
      }
      setFieldErrors((prev) => (prev ? { ...prev, children: {}, summary: undefined } : null));
      goToStep(4);
    }
  };

  const handlePreviousStep = () => {
    setFormError(null);
    if (currentStep > 1) {
      goToStep((currentStep - 1) as WizardStep);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (currentStep !== 4) {
      handleNextStep();
      return;
    }

    setFormError(null);

    const fullValidation = validateKidBoxingSingleParentForm(
      {
        formulaCode,
        parent: {
          firstName: parentFirstName,
          lastName: parentLastName,
          phone: parentPhone,
          email: parentEmail,
          birthDate: parentBirthDate,
        },
        children,
        hasSelectedSlot: Boolean(slotCode && selectedSlot),
        consentRgpd,
        consentRules,
      },
      ageSettings
    );

    if (!fullValidation.ok) {
      setFieldErrors(fullValidation.errors);
      if (Object.keys(fullValidation.errors.parent).length > 0) {
        setCurrentStep(2);
        setFormError("Veuillez vérifier les informations du parent responsable.");
        scrollToWizardTop();
        return;
      }
      if (Object.keys(fullValidation.errors.children).length > 0) {
        setCurrentStep(3);
        setFormError("Veuillez vérifier les informations des enfants.");
        scrollToWizardTop();
        return;
      }
      setFormError(
        fullValidation.errors.slot ||
          fullValidation.errors.consents ||
          fullValidation.errors.summary ||
          "Veuillez vérifier les champs indiqués ci-dessus."
      );
      return;
    }

    setFieldErrors(null);

    if (!slotCode || !selectedSlot) {
      setFormError(
        "Aucun créneau Kid Boxing actif n'est disponible pour l'inscription. Contactez le club au 06 14 95 88 49."
      );
      return;
    }

    if (!pricingSummary) {
      setFormError("La composition familiale ne correspond pas à la formule sélectionnée.");
      return;
    }

    const participants = buildKidBoxingSingleParentParticipants(
      formulaCode,
      {
        firstName: parentFirstName,
        lastName: parentLastName,
        birthDate: parentBirthDate,
      },
      children
    );

    setSubmitting(true);
    setSubmitStepLabel("Enregistrement sécurisé de votre dossier familial…");

    try {
      const createRes = await createKidBoxingRegistrationAction({
        formulaCode,
        slotCode,
        templateId: selectedSlot.id,
        installmentsCount,
        paymentMethod: "manual_pending",
        guardian: {
          firstName: parentFirstName,
          lastName: parentLastName,
          email: parentEmail,
          phone: parentPhone,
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
      scrollToWizardTop();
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
      <div
        ref={topAnchorRef}
        className="max-w-3xl mx-auto bg-[#0c1322] border border-brand-blue/30 rounded-2xl p-6 sm:p-8 space-y-6"
      >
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
              <strong className="text-white">{parentEmail}</strong>.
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

  const progressPercent = (currentStep / 4) * 100;

  return (
    <div ref={topAnchorRef} className="max-w-3xl mx-auto space-y-6 scroll-mt-28">
      {/* ── BARRE DE PROGRESSION (4 ÉTAPES) ──────────────────────────────── */}
      <nav
        aria-label="Progression de l'inscription Kid Boxing"
        className="bg-[#0c1322] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] font-bold uppercase tracking-widest text-brand-blue">
            Étape {currentStep} sur 4
          </span>
          <span className="text-xs font-semibold text-slate-300">
            {WIZARD_STEPS[currentStep - 1].title}
          </span>
        </div>

        {/* Jauge visuelle */}
        <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
          <div
            className="h-full rounded-full bg-brand-blue transition-all duration-300 ease-out"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        {/* Indicateurs d'étapes (retour direct possible sur les étapes déjà complétées) */}
        <ol className="grid grid-cols-4 gap-2">
          {WIZARD_STEPS.map(({ step, shortTitle }) => {
            const isActive = currentStep === step;
            const isCompleted = currentStep > step;
            const canClick = isCompleted;
            return (
              <li key={step}>
                <button
                  type="button"
                  disabled={!canClick}
                  onClick={() => canClick && goToStep(step)}
                  className={`w-full flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-1.5 sm:gap-2 rounded-xl px-2 py-2 text-center sm:text-left transition-colors ${
                    isActive
                      ? "bg-brand-blue/15 border border-brand-blue/40 text-white"
                      : isCompleted
                        ? "bg-white/5 border border-white/10 text-slate-200 hover:bg-white/10 cursor-pointer"
                        : "bg-transparent border border-transparent text-slate-500 cursor-default"
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 ${
                      isActive
                        ? "bg-brand-blue text-brand-black"
                        : isCompleted
                          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                          : "bg-white/5 text-slate-500 border border-white/10"
                    }`}
                  >
                    {isCompleted ? <Check className="w-3.5 h-3.5" /> : step}
                  </span>
                  <span className="text-[11px] sm:text-xs font-semibold truncate">
                    {shortTitle}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Alerte disponibilité planning si aucun créneau actif côté Supabase */}
      {scheduleLoadError ? (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-4 text-xs text-amber-200 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>
            Impossible de charger le planning Kid Boxing du club pour le moment. Veuillez
            actualiser la page ou contacter le club au{" "}
            <a href="tel:0614958849" className="underline font-semibold text-white">
              06 14 95 88 49
            </a>
            .
          </span>
        </div>
      ) : selectableSlots.length === 0 ? (
        <div className="rounded-2xl bg-[#0c1322] border border-amber-500/30 p-5 text-xs text-slate-300 space-y-2">
          <p className="font-semibold text-white">
            Aucun créneau Kid Boxing n&apos;est actuellement ouvert à l&apos;inscription.
          </p>
          <p className="text-slate-400 leading-relaxed">
            Les horaires sont synchronisés en temps réel avec le planning du club. Consultez la{" "}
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
      ) : null}

      <form onSubmit={handleSubmit} noValidate>
        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* ÉTAPE 1 — CHOIX DE LA FORMULE ET DU PAIEMENT                      */}
        {/* (Aucun montant total ni récapitulatif financier anticipé ici)     */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        {currentStep === 1 && (
          <section className="bg-[#0c1322] border border-white/10 rounded-2xl p-5 sm:p-7 space-y-7">
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold uppercase tracking-widest text-brand-blue">
                Étape 1 · Formule et paiement
              </span>
              <h2 className="text-xl sm:text-2xl font-heading font-black text-white uppercase tracking-wide">
                Choisissez votre formule
              </h2>
              <p className="text-xs sm:text-sm text-slate-400">
                Sélectionnez la formule adaptée à votre famille et votre préférence de règlement.
              </p>
            </div>

            {/* Deux cartes de formules */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {PUBLIC_FORMULA_OPTIONS.map(({ code, displayName, subtitle }) => {
                const def = KID_BOXING_FORMULAS[code];
                const selected = formulaCode === code;
                return (
                  <button
                    key={code}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => handleFormulaChange(code)}
                    className={`text-left rounded-2xl p-5 border transition-all flex flex-col justify-between gap-5 ${
                      selected
                        ? "bg-brand-blue/12 border-brand-blue shadow-lg shadow-brand-blue/15"
                        : "bg-[#070c16] border-white/10 hover:border-white/25"
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-lg font-heading font-black text-white uppercase">
                          {displayName}
                        </span>
                        <span
                          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                            selected
                              ? "bg-brand-blue text-brand-black"
                              : "border border-white/20 bg-transparent"
                          }`}
                        >
                          {selected && <Check className="w-3.5 h-3.5" />}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">{subtitle}</p>
                    </div>
                    <div className="pt-3 border-t border-white/10 flex items-baseline gap-1.5">
                      <span className="text-3xl font-heading font-black text-white">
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

            {/* Choix de la modalité de paiement (1x, 2x ou 3x — sans montant calculé anticipé) */}
            <div className="space-y-3 pt-2 border-t border-white/10">
              <div className="space-y-1">
                <h3 className="text-sm font-heading font-bold text-white uppercase tracking-wide flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-brand-blue" />
                  Modalité de paiement souhaitée
                </h3>
                <p className="text-xs text-slate-400">
                  Aucun paiement en ligne immédiat. Le montant total et l&apos;échéancier exact
                  vous seront présentés au récapitulatif final.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {INSTALLMENT_CHOICES.map((choice) => {
                  const selected = installmentsCount === choice.count;
                  return (
                    <button
                      key={choice.count}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setInstallmentsCount(choice.count)}
                      className={`text-left rounded-xl p-4 border transition-all space-y-1 ${
                        selected
                          ? "bg-brand-blue/12 border-brand-blue"
                          : "bg-[#070c16] border-white/10 hover:border-white/25"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-heading font-bold text-white uppercase">
                          {choice.label}
                        </span>
                        {selected && <CheckCircle2 className="w-4 h-4 text-brand-blue shrink-0" />}
                      </div>
                      <p className="text-[11px] text-slate-400">{choice.caption}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {formError && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3.5 text-xs text-red-200 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <div className="flex items-center justify-end pt-2">
              <button
                type="button"
                disabled={!selectedSlot || scheduleLoadError}
                onClick={handleNextStep}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-brand-blue hover:bg-white text-brand-black font-heading font-black text-sm uppercase tracking-wider transition-all shadow-lg shadow-brand-blue/20 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <span>Continuer</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </section>
        )}

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* ÉTAPE 2 — INFORMATIONS DU PARENT RESPONSABLE                      */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        {currentStep === 2 && (
          <section className="bg-[#0c1322] border border-white/10 rounded-2xl p-5 sm:p-7 space-y-6">
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold uppercase tracking-widest text-brand-blue">
                Étape 2 · Parent responsable
              </span>
              <h2 className="text-xl sm:text-2xl font-heading font-black text-white uppercase tracking-wide flex items-center gap-2.5">
                <User className="w-5 h-5 text-brand-blue" />
                Parent responsable
              </h2>
              <p className="text-xs sm:text-sm text-slate-400">
                {formulaCode === "parent_child"
                  ? "Renseignez les coordonnées du parent responsable qui participe au cours avec son ou ses enfants."
                  : "Renseignez les coordonnées du parent responsable pour le suivi du dossier et les communications."}
              </p>
            </div>

            <div className="rounded-xl bg-[#070c16] border border-white/10 p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="kb-parent-firstname"
                    className="block text-xs font-semibold text-slate-300 mb-1.5"
                  >
                    Prénom *
                  </label>
                  <input
                    id="kb-parent-firstname"
                    type="text"
                    autoComplete="given-name"
                    value={parentFirstName}
                    onChange={(e) => {
                      setParentFirstName(e.target.value);
                      clearParentFieldError("firstName");
                      setFormError(null);
                    }}
                    placeholder="Ex. Karim"
                    className={`w-full rounded-xl bg-[#0c1322] border px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none ${
                      fieldErrors?.parent.firstName
                        ? "border-red-500/70 focus:border-red-400"
                        : "border-white/15 focus:border-brand-blue"
                    }`}
                  />
                  {fieldErrors?.parent.firstName && (
                    <p className="mt-1.5 text-xs text-red-400">{fieldErrors.parent.firstName}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="kb-parent-lastname"
                    className="block text-xs font-semibold text-slate-300 mb-1.5"
                  >
                    Nom *
                  </label>
                  <input
                    id="kb-parent-lastname"
                    type="text"
                    autoComplete="family-name"
                    value={parentLastName}
                    onChange={(e) => {
                      setParentLastName(e.target.value);
                      clearParentFieldError("lastName");
                      setFormError(null);
                    }}
                    placeholder="Ex. Benali"
                    className={`w-full rounded-xl bg-[#0c1322] border px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none ${
                      fieldErrors?.parent.lastName
                        ? "border-red-500/70 focus:border-red-400"
                        : "border-white/15 focus:border-brand-blue"
                    }`}
                  />
                  {fieldErrors?.parent.lastName && (
                    <p className="mt-1.5 text-xs text-red-400">{fieldErrors.parent.lastName}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="kb-parent-phone"
                    className="block text-xs font-semibold text-slate-300 mb-1.5"
                  >
                    Téléphone *
                  </label>
                  <input
                    id="kb-parent-phone"
                    type="tel"
                    autoComplete="tel"
                    value={parentPhone}
                    onChange={(e) => {
                      setParentPhone(e.target.value);
                      clearParentFieldError("phone");
                      setFormError(null);
                    }}
                    placeholder="06 00 00 00 00"
                    className={`w-full rounded-xl bg-[#0c1322] border px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none ${
                      fieldErrors?.parent.phone
                        ? "border-red-500/70 focus:border-red-400"
                        : "border-white/15 focus:border-brand-blue"
                    }`}
                  />
                  {fieldErrors?.parent.phone && (
                    <p className="mt-1.5 text-xs text-red-400">{fieldErrors.parent.phone}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="kb-parent-email"
                    className="block text-xs font-semibold text-slate-300 mb-1.5"
                  >
                    Adresse e-mail *
                  </label>
                  <input
                    id="kb-parent-email"
                    type="email"
                    autoComplete="email"
                    value={parentEmail}
                    onChange={(e) => {
                      setParentEmail(e.target.value);
                      clearParentFieldError("email");
                      setFormError(null);
                    }}
                    placeholder="prenom.nom@exemple.fr"
                    className={`w-full rounded-xl bg-[#0c1322] border px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none ${
                      fieldErrors?.parent.email
                        ? "border-red-500/70 focus:border-red-400"
                        : "border-white/15 focus:border-brand-blue"
                    }`}
                  />
                  {fieldErrors?.parent.email && (
                    <p className="mt-1.5 text-xs text-red-400">{fieldErrors.parent.email}</p>
                  )}
                </div>

                {formulaCode === "parent_child" && (
                  <div className="sm:col-span-2 pt-1">
                    <label
                      htmlFor="kb-parent-birthdate"
                      className="block text-xs font-semibold text-slate-300 mb-1.5"
                    >
                      Date de naissance *
                    </label>
                    <input
                      id="kb-parent-birthdate"
                      type="date"
                      autoComplete="bday"
                      value={parentBirthDate}
                      onChange={(e) => {
                        setParentBirthDate(e.target.value);
                        clearParentFieldError("birthDate");
                        setFormError(null);
                      }}
                      className={`w-full sm:max-w-xs rounded-xl bg-[#0c1322] border px-4 py-3 text-sm text-white focus:outline-none ${
                        fieldErrors?.parent.birthDate
                          ? "border-red-500/70 focus:border-red-400"
                          : "border-white/15 focus:border-brand-blue"
                      }`}
                    />
                    {fieldErrors?.parent.birthDate ? (
                      <p className="mt-1.5 text-xs text-red-400">{fieldErrors.parent.birthDate}</p>
                    ) : (
                      <p className="mt-1.5 text-[11px] text-slate-400">
                        Requise pour votre participation en formule Parent + Enfants (18 ans
                        minimum).
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>

            {formError && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3.5 text-xs text-red-200 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={handlePreviousStep}
                className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 font-heading font-bold text-xs uppercase tracking-wider transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Précédent</span>
              </button>
              <button
                type="button"
                onClick={handleNextStep}
                className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-brand-blue hover:bg-white text-brand-black font-heading font-black text-sm uppercase tracking-wider transition-all shadow-lg shadow-brand-blue/20"
              >
                <span>Continuer</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </section>
        )}

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* ÉTAPE 3 — INFORMATIONS DES ENFANTS                                */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        {currentStep === 3 && (
          <section className="bg-[#0c1322] border border-white/10 rounded-2xl p-5 sm:p-7 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold uppercase tracking-widest text-brand-blue">
                  Étape 3 · Enfants inscrits
                </span>
                <h2 className="text-xl sm:text-2xl font-heading font-black text-white uppercase tracking-wide flex items-center gap-2.5">
                  <UserPlus className="w-5 h-5 text-brand-blue" />
                  Enfants ({children.length})
                </h2>
                <p className="text-xs sm:text-sm text-slate-400">
                  {ageSettings.ageRestrictionEnabled
                    ? `Âge requis : ${ageSettings.minChildAge} à ${ageSettings.maxChildAge} ans inclus. Vous pouvez inscrire plusieurs enfants dans ce même dossier.`
                    : "Inscrivez un ou plusieurs enfants dans ce même dossier familial."}
                </p>
              </div>
            </div>

            <div className="space-y-4">
              {children.map((child, childIndex) => {
                const cErr = fieldErrors?.children[child.id];
                const hasCardError = Boolean(cErr?.firstName || cErr?.lastName || cErr?.birthDate);
                return (
                  <div
                    key={child.id}
                    className={`rounded-xl bg-[#070c16] border p-4 sm:p-5 space-y-4 transition-colors ${
                      hasCardError ? "border-red-500/45" : "border-white/10"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full bg-brand-blue/15 text-brand-blue border border-brand-blue/30 text-[10px] font-bold flex items-center justify-center">
                          {childIndex + 1}
                        </span>
                        Enfant #{childIndex + 1}
                      </span>
                      {children.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeChild(child.id)}
                          className="text-xs text-red-400 hover:text-red-300 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg hover:bg-red-500/10 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Retirer
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label
                          htmlFor={`kb-child-firstname-${child.id}`}
                          className="block text-xs font-semibold text-slate-300 mb-1.5"
                        >
                          Prénom *
                        </label>
                        <input
                          id={`kb-child-firstname-${child.id}`}
                          type="text"
                          placeholder="Prénom"
                          value={child.firstName}
                          onChange={(e) => updateChild(child.id, "firstName", e.target.value)}
                          className={`w-full rounded-xl bg-[#0c1322] border px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none ${
                            cErr?.firstName
                              ? "border-red-500/70 focus:border-red-400"
                              : "border-white/15 focus:border-brand-blue"
                          }`}
                        />
                        {cErr?.firstName && (
                          <p className="mt-1.5 text-xs text-red-400">{cErr.firstName}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor={`kb-child-lastname-${child.id}`}
                          className="block text-xs font-semibold text-slate-300 mb-1.5"
                        >
                          Nom *
                        </label>
                        <input
                          id={`kb-child-lastname-${child.id}`}
                          type="text"
                          placeholder="Nom"
                          value={child.lastName}
                          onChange={(e) => updateChild(child.id, "lastName", e.target.value)}
                          className={`w-full rounded-xl bg-[#0c1322] border px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none ${
                            cErr?.lastName
                              ? "border-red-500/70 focus:border-red-400"
                              : "border-white/15 focus:border-brand-blue"
                          }`}
                        />
                        {cErr?.lastName && (
                          <p className="mt-1.5 text-xs text-red-400">{cErr.lastName}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor={`kb-child-birthdate-${child.id}`}
                          className="block text-xs font-semibold text-slate-300 mb-1.5"
                        >
                          Date de naissance *
                        </label>
                        <input
                          id={`kb-child-birthdate-${child.id}`}
                          type="date"
                          aria-label={`Date de naissance Enfant ${childIndex + 1}`}
                          value={child.birthDate}
                          onChange={(e) => updateChild(child.id, "birthDate", e.target.value)}
                          className={`w-full rounded-xl bg-[#0c1322] border px-3.5 py-2.5 text-sm text-white focus:outline-none ${
                            cErr?.birthDate
                              ? "border-red-500/70 focus:border-red-400"
                              : "border-white/15 focus:border-brand-blue"
                          }`}
                        />
                        {cErr?.birthDate && (
                          <p className="mt-1.5 text-xs text-red-400">{cErr.birthDate}</p>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {children.length < MAX_CHILDREN && (
              <div>
                <button
                  type="button"
                  onClick={addChild}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 text-xs font-bold uppercase tracking-wider px-4 py-3 rounded-xl bg-white/5 hover:bg-white/10 text-white border border-dashed border-white/20 hover:border-brand-blue/60 transition-colors"
                >
                  <Plus className="w-4 h-4 text-brand-blue" />
                  Ajouter un enfant
                </button>
              </div>
            )}

            {formError && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3.5 text-xs text-red-200 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={handlePreviousStep}
                className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 font-heading font-bold text-xs uppercase tracking-wider transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Précédent</span>
              </button>
              <button
                type="button"
                onClick={handleNextStep}
                className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-brand-blue hover:bg-white text-brand-black font-heading font-black text-sm uppercase tracking-wider transition-all shadow-lg shadow-brand-blue/20"
              >
                <span>Continuer</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </section>
        )}

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* ÉTAPE 4 — RÉCAPITULATIF FINAL & CONFIRMATION                      */}
        {/* (Seule étape affichant le récapitulatif financier complet)        */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        {currentStep === 4 && (
          <section className="bg-[#0c1322] border border-white/10 rounded-2xl p-5 sm:p-7 space-y-6">
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold uppercase tracking-widest text-brand-blue">
                Étape 4 · Récapitulatif final
              </span>
              <h2 className="text-xl sm:text-2xl font-heading font-black text-white uppercase tracking-wide">
                Vérifiez et confirmez votre inscription
              </h2>
              <p className="text-xs sm:text-sm text-slate-400">
                Vérifiez l&apos;ensemble de vos informations avant de soumettre votre dossier
                familial.
              </p>
            </div>

            {/* A. Formule & modalité de paiement */}
            <div className="rounded-xl bg-[#070c16] border border-white/10 p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-widest text-brand-blue">
                  Formule &amp; paiement
                </h3>
                <button
                  type="button"
                  onClick={() => goToStep(1)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-brand-blue transition-colors"
                >
                  <Pencil className="w-3 h-3" />
                  Modifier
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-[11px] text-slate-400">Formule sélectionnée</p>
                  <p className="font-bold text-white mt-0.5">
                    {formulaDisplayName} · Saison {KID_BOXING_SEASON}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-400">Modalité de paiement</p>
                  <p className="font-bold text-white mt-0.5">
                    Paiement en {installmentsCount} fois (règlement au club)
                  </p>
                </div>
              </div>
            </div>

            {/* B. Parent responsable */}
            <div className="rounded-xl bg-[#070c16] border border-white/10 p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-widest text-brand-blue">
                  Parent responsable
                </h3>
                <button
                  type="button"
                  onClick={() => goToStep(2)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-brand-blue transition-colors"
                >
                  <Pencil className="w-3 h-3" />
                  Modifier
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
                <div>
                  <p className="text-[11px] text-slate-400">Prénom et nom</p>
                  <p className="font-semibold text-white mt-0.5">
                    {parentFirstName.trim()} {parentLastName.trim()}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-400">Téléphone</p>
                  <p className="font-semibold text-white mt-0.5">{parentPhone.trim()}</p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-400">Adresse e-mail</p>
                  <p className="font-semibold text-white mt-0.5 break-all">{parentEmail.trim()}</p>
                </div>
                {formulaCode === "parent_child" && parentBirthDate && (
                  <div>
                    <p className="text-[11px] text-slate-400">Date de naissance (pratiquant)</p>
                    <p className="font-semibold text-white mt-0.5">
                      {formatBirthDateFr(parentBirthDate)}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* C. Enfants inscrits */}
            <div className="rounded-xl bg-[#070c16] border border-white/10 p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-widest text-brand-blue">
                  Enfants inscrits ({children.length})
                </h3>
                <button
                  type="button"
                  onClick={() => goToStep(3)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-brand-blue transition-colors"
                >
                  <Pencil className="w-3 h-3" />
                  Modifier
                </button>
              </div>
              <div className="space-y-2">
                {children.map((child, idx) => (
                  <div
                    key={child.id}
                    className="rounded-lg bg-[#0c1322] border border-white/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm"
                  >
                    <span className="font-semibold text-white">
                      {idx + 1}. {child.firstName.trim()} {child.lastName.trim()}
                    </span>
                    <span className="text-xs text-slate-400">
                      Né(e) le {formatBirthDateFr(child.birthDate)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* D. Planning hebdomadaire (dynamique depuis Supabase, sans sélection manuelle) */}
            <div className="rounded-xl bg-[#070c16] border border-white/10 p-4 sm:p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-brand-blue" />
                <h3 className="text-xs font-bold uppercase tracking-widest text-brand-blue">
                  Planning hebdomadaire
                </h3>
              </div>

              {selectableSlots.length > 0 ? (
                <div className="space-y-2.5">
                  <p className="text-xs sm:text-sm font-semibold text-white">
                    {selectableSlots.length === 2
                      ? "Deux entraînements par semaine :"
                      : selectableSlots.length === 1
                        ? "Entraînement hebdomadaire :"
                        : `${selectableSlots.length} entraînements par semaine :`}
                  </p>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {selectableSlots.map((slot) => (
                      <li
                        key={slot.id}
                        className="rounded-lg bg-[#0c1322] border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="font-bold text-white uppercase">{slot.dayLabel}</span>
                        <span className="font-semibold text-brand-blue">{slot.timeLabel}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-[11px] text-slate-400">
                    Séances encadrées hors vacances scolaires · 268 avenue de la Capelette, 13010
                    Marseille.
                  </p>
                </div>
              ) : (
                <p className="text-xs text-amber-200">
                  Aucun créneau Kid Boxing n&apos;est actuellement ouvert à l&apos;inscription.
                </p>
              )}
            </div>

            {/* E. Récapitulatif financier complet (calculé via lib/kid-boxing/pricing.ts) */}
            {pricingSummary && (
              <div className="rounded-xl bg-[#070c16] border border-brand-blue/30 p-4 sm:p-5 space-y-4">
                <h3 className="text-xs font-bold uppercase tracking-widest text-brand-blue">
                  Récapitulatif financier
                </h3>

                <div className="space-y-2.5 text-xs sm:text-sm">
                  <div className="flex items-center justify-between text-slate-300">
                    <span>Formule de base ({formulaDisplayName})</span>
                    <span className="font-semibold text-white">
                      {formatKidBoxingEuros(pricingSummary.baseAmountCents)}
                    </span>
                  </div>

                  {pricingSummary.extraChildrenCount > 0 && (
                    <div className="flex items-center justify-between text-slate-300">
                      <span>
                        {pricingSummary.extraChildrenCount} enfant(s) supplémentaire(s)
                      </span>
                      <span className="font-semibold text-white">
                        +{formatKidBoxingEuros(pricingSummary.extraChildrenAmountCents)}
                      </span>
                    </div>
                  )}

                  {pricingSummary.extraParentsCount > 0 && (
                    <div className="flex items-center justify-between text-slate-300">
                      <span>
                        {pricingSummary.extraParentsCount} parent(s) supplémentaire(s)
                      </span>
                      <span className="font-semibold text-white">
                        +{formatKidBoxingEuros(pricingSummary.extraParentsAmountCents)}
                      </span>
                    </div>
                  )}

                  <div className="flex items-baseline justify-between border-t border-white/10 pt-3">
                    <span className="text-sm font-bold text-white uppercase">Montant total</span>
                    <span className="text-2xl sm:text-3xl font-heading font-black text-brand-blue">
                      {formatKidBoxingEuros(pricingSummary.totalAmountCents)}
                    </span>
                  </div>
                </div>

                <div className="rounded-lg bg-[#0c1322] border border-white/10 p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                    <span>Échéancier choisi</span>
                    <span className="text-white">
                      {pricingSummary.installmentsCount} échéance
                      {pricingSummary.installmentsCount > 1 ? "s" : ""} sans frais
                    </span>
                  </div>
                  {pricingSummary.installments.map((inst) => (
                    <div
                      key={inst.installmentNumber}
                      className="flex items-center justify-between text-xs text-slate-300"
                    >
                      <span>
                        Échéance {inst.installmentNumber}/{pricingSummary.installmentsCount} —{" "}
                        {inst.installmentNumber === 1
                          ? "À l'approbation du dossier"
                          : `+${inst.installmentNumber - 1} mois après approbation`}
                      </span>
                      <span className="font-bold text-white">
                        {formatKidBoxingEuros(inst.amountCents)}
                      </span>
                    </div>
                  ))}
                  <p className="pt-1.5 border-t border-white/10 text-[11px] text-slate-400">
                    Règlement manuel auprès du club (espèces, virement ou chèque) après validation
                    de votre dossier. Montant vérifié côté serveur.
                  </p>
                </div>
              </div>
            )}

            {/* F. Consentements obligatoires */}
            <div className="rounded-xl bg-[#070c16] border border-white/10 p-4 sm:p-5 space-y-3 text-xs text-slate-300">
              <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
                Consentements obligatoires
              </p>
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentRules}
                  onChange={(e) => {
                    setConsentRules(e.target.checked);
                    setFormError(null);
                    if (fieldErrors?.consents) {
                      setFieldErrors((prev) => (prev ? { ...prev, consents: undefined } : null));
                    }
                  }}
                  className="mt-0.5 rounded border-white/20 bg-[#0c1322] text-brand-blue focus:ring-brand-blue"
                />
                <span>
                  J&apos;accepte le règlement intérieur du club Striking Camp et j&apos;atteste être
                  le responsable légal des enfants inscrits dans ce dossier. *
                </span>
              </label>
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentRgpd}
                  onChange={(e) => {
                    setConsentRgpd(e.target.checked);
                    setFormError(null);
                    if (fieldErrors?.consents) {
                      setFieldErrors((prev) => (prev ? { ...prev, consents: undefined } : null));
                    }
                  }}
                  className="mt-0.5 rounded border-white/20 bg-[#0c1322] text-brand-blue focus:ring-brand-blue"
                />
                <span>
                  J&apos;accepte que mes données soient traitées par Striking Camp exclusivement
                  pour la gestion de cette inscription familiale (RGPD). *
                </span>
              </label>
              {fieldErrors?.consents && (
                <p className="text-xs text-red-400">{fieldErrors.consents}</p>
              )}
            </div>

            {formError && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3.5 text-xs text-red-200 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            {/* G. Boutons Précédent & Confirmer mon inscription */}
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={handlePreviousStep}
                className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 font-heading font-bold text-xs uppercase tracking-wider transition-colors disabled:opacity-50"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Précédent</span>
              </button>

              <button
                type="submit"
                disabled={submitting || !pricingSummary || !selectedSlot}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2.5 px-8 py-4 rounded-xl bg-brand-blue hover:bg-white text-brand-black font-heading font-black text-sm uppercase tracking-wider transition-all shadow-lg shadow-brand-blue/25 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{submitStepLabel || "Traitement en cours…"}</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Confirmer mon inscription</span>
                  </>
                )}
              </button>
            </div>

            <p className="text-[11px] text-slate-400 flex items-center justify-center gap-1.5 text-center pt-1">
              <ShieldCheck className="w-4 h-4 text-brand-blue shrink-0" />
              Aucun paiement en ligne immédiat · Tarif vérifié côté serveur · Dossier soumis à
              validation du club ({formulaDef.name}).
            </p>
          </section>
        )}
      </form>
    </div>
  );
}
