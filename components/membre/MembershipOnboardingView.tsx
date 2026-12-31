"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  CheckCircle2,
  AlertCircle,
  ChevronRight,
  Loader2,
  PhoneCall,
  Check,
  Pencil,
  X,
  ArrowRight,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  type MembershipRequestItem,
  type MembershipPlanOption,
  type CommitmentType,
  getMyLatestMembershipRequest,
  getAvailablePlansForMembership,
  submitMembershipRequest,
  updateMyPendingMembershipRequest,
  submitPackRequest,
} from "@/lib/supabase/membership-requests";
import {
  formatPlanPriceEuros,
  getPlanDisplayBadge,
  getPlanDisplayDescription,
  getPlanDisplayFeatures,
  isLegacyKidBoxingPlan,
  isPublicCreditPack,
  mergePackWithPublicPlan,
  normalizePublicPlanRow,
  type ResolvedSessionPack,
} from "@/lib/plans-public";
import {
  KID_BOXING_FORMULAS,
  formatKidBoxingEuros,
} from "@/lib/kid-boxing/pricing";
import {
  extractKidBoxingDynamicSlots,
  fetchActiveScheduleTemplates,
  type DynamicKidBoxingSlot,
} from "@/lib/supabase/dynamic-schedule";
import { useMember } from "@/components/membre/MemberContext";
import { cn } from "@/lib/utils";

export default function MembershipOnboardingView() {
  const supabase = createClient();
  const {
    hasActiveSubscription,
    planName,
    refreshMemberData,
    isSmallGroupEnabled,
    isPrivateEnabled,
  } = useMember();

  const [plans, setPlans] = useState<MembershipPlanOption[]>([]);
  const [activePack10, setActivePack10] = useState<ResolvedSessionPack | null>(null);
  const [latestRequest, setLatestRequest] = useState<MembershipRequestItem | null>(null);
  const [dynamicKidSlots, setDynamicKidSlots] = useState<DynamicKidBoxingSlot[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Formulaire de sélection
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [selectedDiscipline, setSelectedDiscipline] = useState<string>("Kick Boxing");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [memberNotes, setMemberNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Mode modification de la demande en cours
  const [isEditingPendingRequest, setIsEditingPendingRequest] = useState(false);

  const ADULT_DISCIPLINES = [
    "Kick Boxing",
    "Boxe Thaï",
    "Boxe anglaise",
    "Lady Striking",
  ];

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [plansList, req, templatesRes] = await Promise.all([
        getAvailablePlansForMembership(supabase),
        getMyLatestMembershipRequest(supabase),
        fetchActiveScheduleTemplates(supabase, { type: "small_group" }),
      ]);

      setDynamicKidSlots(
        templatesRes.ok ? extractKidBoxingDynamicSlots(templatesRes.templates) : []
      );

      const normalizedAll = plansList.map((p) =>
        normalizePublicPlanRow(p as unknown as Record<string, unknown>)
      );
      setActivePack10(mergePackWithPublicPlan("pack_10_small_group", normalizedAll));

      // Exclure les packs de crédits, les formules découverte ponctuelles,
      // les formules free/collective et l'ancienne ligne kid_boxing_season (gérée sur /kid-boxing)
      const classicPlans = plansList.filter(
        (p) =>
          !isPublicCreditPack(p) &&
          !isLegacyKidBoxingPlan(p) &&
          p.type !== "collective" &&
          p.tier !== "free" &&
          (p.tier !== "discovery_pass" || p.code === "discovery_monthly") &&
          !p.code?.startsWith("decouverte_")
      );
      setPlans(classicPlans);
      setLatestRequest(req);
      if (classicPlans.length > 0 && !selectedPlanId) {
        // Détecter un éventuel paramètre d'URL (ex: ?plan=discovery_monthly ou ?plan=adult_essential)
        let requestedPlanCode: string | null = null;
        if (typeof window !== "undefined") {
          const urlParams = new URLSearchParams(window.location.search);
          requestedPlanCode = urlParams.get("plan");
        }

        if (
          requestedPlanCode === "kid_boxing_season" ||
          requestedPlanCode === "kid_boxing"
        ) {
          setCategoryFilter("kid");
          setSelectedPlanId(null);
        } else if (
          requestedPlanCode === "lady_striking_annual" ||
          requestedPlanCode?.includes("lady")
        ) {
          const essentialPlan =
            classicPlans.find((p) => p.code === "adult_essential") ||
            classicPlans[0];
          setSelectedPlanId(essentialPlan.id);
          setSelectedDiscipline("Lady Striking");
        } else if (requestedPlanCode) {
          let target = classicPlans.find((p) => p.code === requestedPlanCode);
          // Rétrocompatibilité bidirectionnelle pour les formules de Cours Individuels (12 vs 8 séances)
          if (!target && requestedPlanCode === "priv_monthly_12") {
            target = classicPlans.find((p) => p.code === "priv_monthly_8");
          } else if (!target && requestedPlanCode === "priv_monthly_8") {
            target = classicPlans.find((p) => p.code === "priv_monthly_12");
          } else if (!target && requestedPlanCode === "priv_annual_12") {
            target = classicPlans.find((p) => p.code === "priv_annual_8");
          } else if (!target && requestedPlanCode === "priv_annual_8") {
            target = classicPlans.find((p) => p.code === "priv_annual_12");
          }

          if (target) {
            setSelectedPlanId(target.id);
          } else {
            // RÈGLE COMMERCIALE STRICTE : Si la formule demandée en URL est introuvable ou indisponible,
            // NE JAMAIS sélectionner automatiquement une autre formule (All Access ou formule plus chère).
            setSelectedPlanId(null);
            setErrorMessage(
              `La formule demandée (« ${requestedPlanCode} ») est actuellement indisponible ou introuvable. Veuillez choisir une formule parmi les options disponibles ci-dessous.`
            );
          }
        } else {
          // Aucun paramètre dans l'URL : ne pas présélectionner de formule automatiquement pour laisser le libre choix
          setSelectedPlanId(null);
        }
      }
    } catch (err) {
      console.error("[MembershipOnboardingView] Erreur chargement :", err);
    } finally {
      setIsLoading(false);
    }
  }, [supabase, selectedPlanId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleStartEditPendingRequest = () => {
    if (latestRequest) {
      setSelectedPlanId(latestRequest.plan_id);
      if (latestRequest.selected_discipline) {
        setSelectedDiscipline(latestRequest.selected_discipline);
      }
      setMemberNotes(latestRequest.member_notes || "");
      setIsEditingPendingRequest(true);
      setErrorMessage(null);
      setSuccessMessage(null);
    }
  };

  const handleCancelEditPendingRequest = () => {
    setIsEditingPendingRequest(false);
    setErrorMessage(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlanId) {
      setErrorMessage("Veuillez sélectionner une formule.");
      return;
    }

    const currentPlan = plans.find((p) => p.id === selectedPlanId);
    const commitment: CommitmentType = (currentPlan?.commitment as CommitmentType) || "annual";
    const isEssential = currentPlan?.code === "adult_essential" || currentPlan?.name?.toLowerCase().includes("essentiel");

    setIsSubmitting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    if (isEditingPendingRequest && latestRequest) {
      const res = await updateMyPendingMembershipRequest(supabase, {
        requestId: latestRequest.id,
        planId: selectedPlanId,
        commitmentType: commitment,
        selectedDiscipline: isEssential ? selectedDiscipline : undefined,
        memberNotes: memberNotes.trim() || undefined,
      });

      if (res.success) {
        setSuccessMessage(res.message || "Votre demande d'adhésion a été modifiée avec succès.");
        setIsEditingPendingRequest(false);
        await loadData();
        await refreshMemberData();
      } else {
        setErrorMessage(res.error || "Impossible de modifier votre demande.");
      }
    } else {
      const res = await submitMembershipRequest(supabase, {
        planId: selectedPlanId,
        commitmentType: commitment,
        selectedDiscipline: isEssential ? selectedDiscipline : undefined,
        memberNotes: memberNotes.trim() || undefined,
      });

      if (res.success) {
        setSuccessMessage(res.message || "Votre demande d'adhésion a été transmise avec succès.");
        await loadData();
        await refreshMemberData();
      } else {
        setErrorMessage(res.error || "Impossible de soumettre la demande.");
      }
    }
    setIsSubmitting(false);
  };

  const handleOrderPack10 = async () => {
    if (!activePack10) {
      setErrorMessage("Ce pack n'est pas disponible actuellement.");
      return;
    }
    setIsSubmitting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const res = await submitPackRequest(supabase, {
        planCode: activePack10.planCode,
        memberNotes: memberNotes.trim() || undefined,
      });

      if (res.success) {
        setSuccessMessage(
          res.message ||
            `Votre demande pour le ${activePack10.name} a été transmise avec succès.`
        );
        await loadData();
        await refreshMemberData();
      } else {
        setErrorMessage(res.error || "Impossible de commander le pack.");
      }
    } catch (err: unknown) {
      setErrorMessage((err as Error).message || "Erreur lors de la commande du pack.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const kidFormulas = useMemo(
    () => [
      {
        ...KID_BOXING_FORMULAS.child_only,
        publicName: "Enfant seul",
      },
      {
        ...KID_BOXING_FORMULAS.parent_child,
        publicName: "Parent + Enfants",
      },
    ],
    []
  );

  // Filtrer les formules selon les services actifs et la catégorie sélectionnée
  const filteredPlans = plans.filter((p) => {
    if (isPublicCreditPack(p) || isLegacyKidBoxingPlan(p)) return false;
    if (p.type === "private" && !isPrivateEnabled) return false;
    if (p.type === "small_group" && !isSmallGroupEnabled) return false;

    if (categoryFilter === "adult") {
      return (
        p.code === "adult_essential" ||
        p.code === "adult_all_access" ||
        p.code === "discovery_monthly" ||
        (p.type === "small_group" && !p.code?.includes("kid"))
      );
    }
    if (categoryFilter === "private") {
      return p.type === "private";
    }
    return true;
  });

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
        <Loader2 size={36} className="text-brand-blue animate-spin" />
        <p className="text-xs text-brand-white/50 font-heading uppercase tracking-wider">
          Chargement de votre dossier d&apos;adhésion...
        </p>
      </div>
    );
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // ÉTAT 1 : MEMBRE AVEC ABONNEMENT ACTIF
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (hasActiveSubscription) {
    return (
      <div className="max-w-3xl mx-auto space-y-6 pt-4 pb-12">
        <motion.div
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          className="bg-gradient-to-br from-[#0c1f38] to-[#0a1120] border border-brand-blue/30 rounded-3xl p-6 sm:p-10 shadow-2xl space-y-6 text-center"
        >
          <div className="space-y-2">
            <span className="text-[11px] font-heading font-black text-brand-blue uppercase tracking-widest px-3 py-1 bg-brand-blue/10 rounded-full border border-brand-blue/20 inline-block">
              Adhésion Validée & Active
            </span>
            <h1 className="text-2xl sm:text-3xl font-heading font-black uppercase tracking-wider text-brand-white">
              Votre formule <span className="text-brand-blue">{planName}</span> est opérationnelle
            </h1>
            <p className="text-xs sm:text-sm text-brand-white/70 max-w-lg mx-auto leading-relaxed">
              Votre compte est pleinement actif. Vous avez accès à l&apos;ensemble de vos créneaux et réservations selon votre formule.
            </p>
          </div>

          <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href="/membre/planning"
              className="w-full sm:w-auto px-6 py-3.5 bg-brand-blue hover:bg-brand-white text-brand-black font-heading font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-lg shadow-brand-blue/20 flex items-center justify-center cursor-pointer"
            >
              Accéder au planning & Réserver
            </Link>
            <Link
              href="/membre"
              className="w-full sm:w-auto px-6 py-3.5 bg-brand-white/5 hover:bg-brand-white/10 text-brand-white text-xs font-heading font-bold uppercase tracking-wider rounded-xl border border-brand-white/10 transition-colors flex items-center justify-center"
            >
              Retour à l&apos;accueil
            </Link>
          </div>
        </motion.div>
      </div>
    );
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // ÉTAT 2 : DEMANDE EN ATTENTE (PENDING) — AFFICHAGE RÉCAPITULATIF (HORS ÉDITION)
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (latestRequest && latestRequest.status === "pending" && !isEditingPendingRequest) {
    const isAnnual = latestRequest.commitment_type === "annual";
    return (
      <div className="max-w-3xl mx-auto space-y-6 pt-4 pb-12">
        {/* Messages d'erreur et de succès */}
        {errorMessage && (
          <div className="p-4 bg-red-950/80 border border-red-500/40 rounded-2xl text-red-300 text-xs flex items-center gap-3">
            <AlertCircle size={18} className="shrink-0 text-red-400" />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="p-4 bg-brand-blue/15 border border-brand-blue/30 rounded-2xl text-brand-blue text-xs flex items-center gap-3">
            <CheckCircle2 size={18} className="shrink-0 text-brand-blue" />
            <span>{successMessage}</span>
          </div>
        )}

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-[#0f172a] border border-brand-blue/30 rounded-3xl p-6 sm:p-10 shadow-2xl space-y-6"
        >
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b border-brand-white/10">
            <div>
              <span className="text-[10px] font-heading font-black uppercase tracking-widest text-brand-blue block mb-0.5">
                Dossier en cours d&apos;examen
              </span>
              <h1 className="text-xl sm:text-2xl font-heading font-black uppercase tracking-wider text-brand-white">
                Demande d&apos;adhésion en attente
              </h1>
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <div className="px-3.5 py-1.5 rounded-full bg-brand-blue/15 border border-brand-blue/30 text-brand-blue text-xs font-heading font-black uppercase tracking-wider">
                En cours de validation
              </div>
              <button
                type="button"
                onClick={handleStartEditPendingRequest}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-blue hover:bg-brand-white text-brand-black font-heading font-black text-xs uppercase tracking-wider transition-all shadow-md shadow-brand-blue/20 cursor-pointer"
              >
                <Pencil size={13} />
                <span>Modifier ma demande</span>
              </button>
            </div>
          </div>

          {/* Corps de l'explication */}
          <div className="space-y-4 text-xs text-brand-white/80 leading-relaxed">
            <p>
              Votre demande pour la formule <strong className="text-brand-white text-sm">{latestRequest.plan?.name || "Sélectionnée"}</strong> ({isAnnual ? "Engagement annuel" : "Formule mensuelle"}) a bien été reçue le <strong>{new Date(latestRequest.created_at).toLocaleDateString("fr-FR")}</strong>.
            </p>
            <div className="bg-[#0a1120] border border-brand-blue/20 rounded-2xl p-4 sm:p-5">
              <p className="text-brand-blue/90 text-xs leading-relaxed">
                <strong>Important :</strong> Les réservations de cours restent verrouillées jusqu&apos;à l&apos;activation de votre adhésion par le club. Vous recevrez une confirmation dès que votre dossier sera validé. Vous pouvez modifier votre formule ou vos options ci-dessus à tout moment avant sa validation.
              </p>
            </div>
          </div>

          {/* Détails du récapitulatif */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <div className="bg-[#0a1120] border border-brand-white/5 rounded-2xl p-4 space-y-1">
              <span className="text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/40 block">
                Formule choisie
              </span>
              <p className="text-sm font-heading font-bold text-brand-white">
                {latestRequest.plan?.name || "Formule Striking Camp"}
              </p>
            </div>
            <div className="bg-[#0a1120] border border-brand-white/5 rounded-2xl p-4 space-y-1">
              <span className="text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/40 block">
                Type d&apos;engagement
              </span>
              <p className="text-sm font-heading font-bold text-brand-white">
                {isAnnual ? "Annuel" : "Mensuel"}
              </p>
            </div>
            {latestRequest.selected_discipline && (
              <div className="bg-[#0a1120] border border-brand-white/5 rounded-2xl p-4 space-y-1">
                <span className="text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/40 block">
                  Discipline choisie
                </span>
                <p className="text-sm font-heading font-bold text-brand-blue">
                  {latestRequest.selected_discipline}
                </p>
              </div>
            )}
            {latestRequest.member_notes && (
              <div className="bg-[#0a1120] border border-brand-white/5 rounded-2xl p-4 space-y-1">
                <span className="text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/40 block">
                  Vos remarques
                </span>
                <p className="text-xs text-brand-white/80 italic">
                  &ldquo;{latestRequest.member_notes}&rdquo;
                </p>
              </div>
            )}
          </div>

          <div className="pt-4 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-brand-white/10">
            <Link
              href="/contact"
              className="inline-flex items-center gap-2 text-xs text-brand-white/60 hover:text-brand-blue transition-colors"
            >
              <PhoneCall size={14} />
              Une question ? Contacter le club
            </Link>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={handleStartEditPendingRequest}
                className="w-full sm:w-auto px-4 py-2 bg-brand-blue/15 hover:bg-brand-blue text-brand-blue hover:text-brand-black border border-brand-blue/30 text-xs font-heading font-bold uppercase tracking-wider rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Pencil size={12} />
                <span>Modifier</span>
              </button>
              <Link
                href="/membre"
                className="w-full sm:w-auto px-4 py-2 bg-brand-white/5 hover:bg-brand-white/10 text-brand-white text-xs font-heading font-bold uppercase tracking-wider rounded-lg border border-brand-white/10 transition-colors text-center"
              >
                Retour accueil
              </Link>
            </div>
          </div>
        </motion.div>
      </div>
    );
  }


  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // ÉTAT 3 : AUCUN ABONNEMENT ACTIF OU MODE MODIFICATION D'UNE DEMANDE
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  return (
    <div className="max-w-5xl mx-auto space-y-8 pt-4 pb-16">
      {/* En-tête */}
      <div className="text-center space-y-3 max-w-2xl mx-auto">
        <div className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-brand-blue/15 border border-brand-blue/30 text-brand-blue text-xs font-heading font-black uppercase tracking-widest">
          {isEditingPendingRequest ? "Modification de Demande" : "Adhésion Striking Camp"}
        </div>
        <h1 className="text-3xl sm:text-4xl font-heading font-black uppercase tracking-wider text-brand-white">
          {isEditingPendingRequest ? (
            <>
              Modifiez votre <span className="text-brand-blue">Demande</span>
            </>
          ) : (
            <>
              Choisissez votre <span className="text-brand-blue">Formule</span>
            </>
          )}
        </h1>
        <p className="text-xs sm:text-sm text-brand-white/60 leading-relaxed">
          {isEditingPendingRequest
            ? "Ajustez votre formule ou votre discipline. Vos nouvelles sélections mettront à jour votre demande en attente sans créer de doublon."
            : "Sélectionnez la formule d'entraînement adaptée à votre pratique."}
        </p>

        {isEditingPendingRequest && (
          <div className="pt-2">
            <button
              type="button"
              onClick={handleCancelEditPendingRequest}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-brand-white/10 hover:bg-brand-white/20 text-brand-white text-xs font-heading font-bold uppercase tracking-wider rounded-xl transition-colors cursor-pointer"
            >
              <X size={13} />
              <span>Annuler la modification</span>
            </button>
          </div>
        )}

        {/* Filtres par catégorie */}
        <div className="pt-4 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => setCategoryFilter("all")}
            className={cn(
              "px-4 py-2 rounded-xl text-xs font-heading font-black uppercase tracking-wider transition-all cursor-pointer",
              categoryFilter === "all"
                ? "bg-brand-blue text-brand-black shadow-md shadow-brand-blue/20"
                : "bg-brand-white/5 text-brand-white/60 hover:text-brand-white"
            )}
          >
            Toutes les formules
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter("adult")}
            className={cn(
              "px-4 py-2 rounded-xl text-xs font-heading font-black uppercase tracking-wider transition-all cursor-pointer",
              categoryFilter === "adult"
                ? "bg-brand-blue text-brand-black shadow-md shadow-brand-blue/20"
                : "bg-brand-white/5 text-brand-white/60 hover:text-brand-white"
            )}
          >
            Cours Adultes
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter("kid")}
            className={cn(
              "px-4 py-2 rounded-xl text-xs font-heading font-black uppercase tracking-wider transition-all cursor-pointer",
              categoryFilter === "kid"
                ? "bg-brand-blue text-brand-black font-black shadow-md shadow-brand-blue/20"
                : "bg-brand-white/5 text-brand-white/60 hover:text-brand-white"
            )}
          >
            Kid Boxing
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter("private")}
            className={cn(
              "px-4 py-2 rounded-xl text-xs font-heading font-black uppercase tracking-wider transition-all cursor-pointer",
              categoryFilter === "private"
                ? "bg-brand-blue text-brand-black font-black shadow-md shadow-brand-blue/20"
                : "bg-brand-white/5 text-brand-white/60 hover:text-brand-white"
            )}
          >
            Cours Individuels
          </button>
          {activePack10 && (
            <button
              type="button"
              onClick={() => setCategoryFilter("packs")}
              className={cn(
                "px-4 py-2 rounded-xl text-xs font-heading font-black uppercase tracking-wider transition-all cursor-pointer",
                categoryFilter === "packs"
                  ? "bg-brand-blue text-brand-black font-black shadow-md shadow-brand-blue/20"
                  : "bg-brand-white/5 text-brand-white/60 hover:text-brand-white"
              )}
            >
              Packs de Séances
            </button>
          )}
        </div>
      </div>

      {/* Messages d'erreur et de succès */}
      {errorMessage && (
        <div className="p-4 bg-red-950/80 border border-red-500/40 rounded-2xl text-red-300 text-xs flex items-center gap-3">
          <AlertCircle size={18} className="shrink-0 text-red-400" />
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div className="p-4 bg-brand-blue/15 border border-brand-blue/30 rounded-2xl text-brand-blue text-xs flex items-center gap-3">
          <CheckCircle2 size={18} className="shrink-0 text-brand-blue" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* VUE KID BOXING : REDIRECTION VERS LE PARCOURS OFFICIEL /kid-boxing */}
      {categoryFilter === "kid" ? (
        <div className="space-y-6">
          <div className="rounded-3xl bg-gradient-to-b from-[#101c34] to-[#080e1b] border border-brand-blue/40 p-6 sm:p-9 shadow-2xl space-y-6">
            <div className="space-y-2 border-b border-brand-white/10 pb-5">
              <span className="px-3 py-1 rounded-full bg-brand-blue/20 text-brand-blue text-xs font-heading font-bold uppercase tracking-wider border border-brand-blue/30 inline-block">
                Parent &amp; Kid Boxing • Saison 2026/2027
              </span>
              <h3 className="text-2xl font-heading font-black uppercase text-brand-white">
                Inscription familiale dédiée
              </h3>
              <p className="text-xs text-brand-white/75 max-w-2xl leading-relaxed">
                Les inscriptions Kid Boxing s&apos;effectuent depuis notre
                parcours familial simplifié (un seul dossier par famille,
                paiement en 1, 2 ou 3 fois sans frais).
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {kidFormulas.map((formula) => (
                <div
                  key={formula.code}
                  className="rounded-2xl bg-[#0a1120] border border-brand-white/10 p-5 space-y-2"
                >
                  <p className="text-xs font-heading font-black uppercase text-brand-blue">
                    {formula.publicName}
                  </p>
                  <p className="text-2xl font-heading font-black text-brand-white">
                    {formatKidBoxingEuros(formula.basePriceCents)}{" "}
                    <span className="text-xs font-normal text-brand-white/60">
                      / saison
                    </span>
                  </p>
                  <p className="text-[11px] text-brand-white/70 leading-relaxed">
                    {formula.description}
                  </p>
                </div>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pt-2 border-t border-brand-white/10">
              <div className="text-xs text-brand-white/70 space-y-1">
                {dynamicKidSlots.length > 0 ? (
                  dynamicKidSlots.map((slot) => (
                    <p key={slot.id}>• {slot.fullLabel}</p>
                  ))
                ) : (
                  <p>Créneaux synchronisés en temps réel sur la page Planning.</p>
                )}
              </div>
              <Link
                href="/kid-boxing"
                className="w-full sm:w-auto px-7 py-3.5 bg-brand-blue hover:bg-brand-white text-brand-black font-heading font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-lg shadow-brand-blue/20 flex items-center justify-center gap-2 shrink-0"
              >
                <span>Accéder à l&apos;inscription Kid Boxing</span>
                <ArrowRight size={15} />
              </Link>
            </div>
          </div>
        </div>
      ) : categoryFilter === "packs" && activePack10 ? (
        /* VUE PACKS DE SÉANCES (UNIQUEMENT SI ACTIF DANS public.plans) */
        <div className="space-y-6">
          <div className="rounded-3xl bg-gradient-to-b from-[#101c34] to-[#080e1b] border border-brand-blue/40 p-6 sm:p-9 shadow-2xl space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-brand-white/10 pb-6">
              <div>
                <div className="flex items-center gap-2 mb-1 flex-wrap">
                  <span className="px-3 py-1 rounded-full bg-brand-blue/20 text-brand-blue text-xs font-heading font-bold uppercase tracking-wider border border-brand-blue/30">
                    {activePack10.badgeText}
                  </span>
                  <span className="text-xs text-brand-white/60">
                    {activePack10.validityMonths
                      ? `Valable ${activePack10.validityMonths} mois`
                      : `Valable ${activePack10.validityDays || 30} jours`}
                  </span>
                </div>
                <h3 className="text-2xl font-heading font-black uppercase text-brand-white">
                  {activePack10.name}
                </h3>
                <p className="text-xs text-brand-white/70 mt-1 max-w-xl">
                  {activePack10.description}
                </p>
              </div>

              <div className="sm:text-right shrink-0">
                <span className="text-3xl sm:text-4xl font-heading font-black text-brand-white">
                  {formatPlanPriceEuros(activePack10.priceCents)} €
                </span>
                {activePack10.pricePerSessionEuros !== null && (
                  <p className="text-[11px] text-brand-blue font-bold uppercase">
                    soit{" "}
                    {activePack10.pricePerSessionEuros.toLocaleString("fr-FR", {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 2,
                    })}{" "}
                    € / séance
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-brand-white/85">
              {activePack10.features.map((feat, idx) => (
                <div key={`onboarding-pack10-${idx}`} className="flex items-center gap-2">
                  <Check size={14} className="text-brand-blue shrink-0" />
                  <span>{feat}</span>
                </div>
              ))}
            </div>

            <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-brand-white/10">
              <p className="text-[11px] text-brand-white/50">
                Les crédits sont activés dès validation par le club. Renouvelable librement à tout moment.
              </p>
              <button
                type="button"
                onClick={handleOrderPack10}
                disabled={isSubmitting}
                className="w-full sm:w-auto px-8 py-3.5 bg-brand-blue hover:bg-brand-white text-brand-black font-heading font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-lg shadow-brand-blue/20 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shrink-0"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Traitement en cours...</span>
                  </>
                ) : (
                  <>
                    <span>
                      Choisir cette formule ({formatPlanPriceEuros(activePack10.priceCents)} €)
                    </span>
                    <ChevronRight size={16} />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Grille des formules disponibles */
        <form onSubmit={handleSubmit} className="space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {filteredPlans.map((plan) => {
              const normalizedPlan = normalizePublicPlanRow(
                plan as unknown as Record<string, unknown>
              );
              const isSelected = selectedPlanId === plan.id;
              const isMonthlyNoCommitment =
                plan.code === "discovery_monthly" || plan.tier === "adult_monthly";
              const isPriv = plan.allows_private || plan.type === "private";
              const isLady =
                plan.code === "lady_striking_annual" ||
                plan.name.toLowerCase().includes("lady");

              let periodLabel = "/ AN";
              let commitmentLabel = "ENGAGEMENT ANNUEL";

              if (isMonthlyNoCommitment) {
                periodLabel = "/ MOIS";
                commitmentLabel = "SANS ENGAGEMENT (30 JOURS)";
              } else if (isPriv) {
                periodLabel = "/ MOIS";
                commitmentLabel =
                  plan.commitment === "annual"
                    ? "ENGAGEMENT ANNUEL"
                    : "ENGAGEMENT MENSUEL";
              } else if (plan.commitment === "monthly") {
                periodLabel = "/ MOIS";
                commitmentLabel = "ENGAGEMENT MENSUEL";
              }

              const badgeText = getPlanDisplayBadge(normalizedPlan);
              const description = getPlanDisplayDescription(normalizedPlan);
              const features = getPlanDisplayFeatures(normalizedPlan);

              return (
                <div
                  key={plan.id}
                  onClick={() => setSelectedPlanId(plan.id)}
                  className={cn(
                    "relative rounded-3xl p-6 sm:p-7 transition-all cursor-pointer border flex flex-col justify-between space-y-6",
                    isSelected
                      ? "bg-gradient-to-b from-[#11223f] to-[#0a1120] border-brand-blue shadow-2xl shadow-brand-blue/15 scale-[1.02]"
                      : "bg-[#0f172a] border-brand-white/10 hover:border-brand-white/20 hover:bg-[#121c33]"
                  )}
                >
                  {/* Badge sélectionné */}
                  <div className="absolute top-4 right-4 flex items-center gap-2">
                    {isSelected && (
                      <div className="w-6 h-6 rounded-full bg-brand-blue text-brand-black flex items-center justify-center font-bold shadow-md shadow-brand-blue/30">
                        <Check size={14} strokeWidth={3} />
                      </div>
                    )}
                  </div>

                  <div className="space-y-4">
                    {/* Catégorie & Nom */}
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap pr-8">
                        <span className="text-[10px] font-heading font-black uppercase tracking-wider text-brand-white/40">
                          {isPriv
                            ? "Cours Individuels"
                            : isLady
                            ? "Section 100% Féminine"
                            : isMonthlyNoCommitment
                            ? "Formule Mensuelle Sans Engagement"
                            : "Cours Adultes"}
                        </span>
                        {badgeText && (
                          <span className="px-2 py-0.5 rounded-full bg-brand-blue/15 border border-brand-blue/25 text-brand-blue text-[10px] font-heading font-bold uppercase tracking-wider">
                            {badgeText}
                          </span>
                        )}
                      </div>
                      <h3 className="text-lg font-heading font-black uppercase tracking-wider text-brand-white">
                        {plan.name}
                      </h3>
                      <p className="text-xs text-brand-white/70 leading-relaxed">
                        {description}
                      </p>
                    </div>

                    {/* Prix & Engagement */}
                    <div className="pt-2 space-y-2">
                      <div className="flex items-baseline gap-1.5 flex-wrap">
                        <span className="text-3xl font-heading font-black text-brand-white">
                          {formatPlanPriceEuros(plan.price_cents)} €
                        </span>
                        <span className="text-xs text-brand-white/75 font-heading uppercase font-bold">
                          {periodLabel}
                        </span>
                        <span className="text-[11px] text-brand-blue font-semibold ml-2 block sm:inline">
                          • {commitmentLabel}
                        </span>
                      </div>
                      {plan.commitment === "annual" && !isMonthlyNoCommitment ? (
                        <div className="inline-flex items-center px-2.5 py-1 rounded-md bg-brand-white/5 border border-brand-white/15 text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/75">
                          + 60 € de frais de dossier (hors abonnement)
                        </div>
                      ) : (
                        <div className="inline-flex items-center px-2.5 py-1 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-[11px] font-heading font-bold uppercase tracking-wider text-emerald-300">
                          Aucun frais de dossier
                        </div>
                      )}
                    </div>

                    {/* Inclusions issues de public.plans */}
                    <div className="space-y-2 pt-3 border-t border-brand-white/5 text-xs text-brand-white/85">
                      <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-brand-blue mb-1">
                        INCLUS DANS VOTRE FORMULE :
                      </p>

                      {features.map((feat, idx) => (
                        <div key={`${plan.id}-feat-${idx}`} className="flex items-center gap-2">
                          <Check size={14} className="text-brand-blue shrink-0" />
                          <span>{feat}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Bouton de sélection visuel */}
                  <div className="pt-4">
                    <div
                      className={cn(
                        "w-full py-2.5 rounded-xl text-center text-xs font-heading font-bold uppercase tracking-wider transition-all",
                        isSelected
                          ? "bg-brand-blue text-brand-black font-black shadow-md shadow-brand-blue/20"
                          : "bg-brand-white/5 text-brand-white/60 hover:text-brand-white hover:bg-brand-white/10"
                      )}
                    >
                      {isSelected ? "Formule Sélectionnée" : "Choisir cette formule"}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Options spécifiques selon la formule sélectionnée */}
          {(() => {
            const activeSelectedPlan = plans.find((p) => p.id === selectedPlanId);
            const isEssentialSelected =
              activeSelectedPlan?.code === "adult_essential" ||
              activeSelectedPlan?.name?.toLowerCase().includes("essentiel");

            if (isEssentialSelected) {
              return (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-gradient-to-r from-[#11223f] to-[#0a1120] border border-brand-blue/30 rounded-3xl p-6 sm:p-8 space-y-4 shadow-xl"
                >
                  <div className="flex items-center gap-2">
                    <div className="w-2.5 h-2.5 rounded-full bg-brand-blue animate-pulse" />
                    <h4 className="text-sm font-heading font-black uppercase tracking-wider text-brand-white">
                      Choisissez votre discipline autorisée (Formule Essentiel)
                    </h4>
                  </div>
                  <p className="text-xs text-brand-white/70 leading-relaxed">
                    Votre formule Essentiel vous donne accès à tous les créneaux de la discipline que vous choisissez ci-dessous, dans la limite de 3 séances par semaine.
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2">
                    {ADULT_DISCIPLINES.map((disc) => {
                      const isDiscActive = selectedDiscipline === disc;
                      return (
                        <button
                          key={disc}
                          type="button"
                          onClick={() => setSelectedDiscipline(disc)}
                          className={cn(
                            "py-3 px-4 rounded-xl text-xs font-heading font-bold uppercase tracking-wider transition-all border text-center cursor-pointer",
                            isDiscActive
                              ? "bg-brand-blue text-brand-black border-brand-blue font-black shadow-lg shadow-brand-blue/25"
                              : "bg-[#0a1120] text-brand-white/80 border-brand-white/10 hover:border-brand-white/30 hover:text-brand-white"
                          )}
                        >
                          {disc}
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              );
            }

            return null;
          })()}

          {/* Section Notes Optionnelles & Bouton de Validation */}
          <div className="bg-[#0f172a] border border-brand-white/10 rounded-3xl p-6 sm:p-8 space-y-5 shadow-xl">
            {(() => {
              const selectedPlan = plans.find((p) => p.id === selectedPlanId);
              if (!selectedPlan) return null;
              const isSelectedMonthlyNoCommit =
                selectedPlan.code === "discovery_monthly" ||
                selectedPlan.tier === "adult_monthly";
              const isSelectedAnnual =
                selectedPlan.commitment === "annual" && !isSelectedMonthlyNoCommit;
              const isSelectedPriv =
                selectedPlan.allows_private || selectedPlan.type === "private";
              const selectedSuffix =
                isSelectedMonthlyNoCommit || isSelectedPriv || selectedPlan.commitment === "monthly"
                  ? "/ mois"
                  : "/ saison";

              return (
                <div className="rounded-2xl bg-[#0a1120] border border-brand-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="text-[10px] font-heading font-bold uppercase tracking-wider text-brand-white/50">
                      Récapitulatif de votre demande
                    </p>
                    <p className="text-sm font-heading font-black uppercase text-brand-white mt-0.5">
                      {selectedPlan.name}
                    </p>
                  </div>
                  <div className="sm:text-right space-y-1">
                    <p className="text-base font-heading font-black text-brand-blue">
                      Abonnement : {formatPlanPriceEuros(selectedPlan.price_cents)} €{" "}
                      <span className="text-[11px] uppercase text-brand-white/60">
                        {selectedSuffix}
                      </span>
                    </p>
                    <p className="text-[11px] font-semibold text-brand-white/75">
                      {isSelectedAnnual
                        ? "Frais de dossier (engagement annuel) : 60 €"
                        : "Frais de dossier : 0 € (aucun frais de dossier)"}
                    </p>
                  </div>
                </div>
              );
            })()}

            <div>
              <label className="text-xs font-heading font-bold uppercase tracking-wider text-brand-white/70 block mb-2">
                Commentaire ou précision pour l&apos;équipe (optionnel)
              </label>
              <textarea
                rows={2}
                value={memberNotes}
                onChange={(e) => setMemberNotes(e.target.value)}
                placeholder="Ex: Disponibilités souhaitées, objectifs sportifs, antécédents médicaux..."
                className="w-full bg-[#0a1120] border border-brand-white/10 rounded-xl p-3.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:border-brand-blue outline-none resize-none transition-colors"
              />
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2">
              <p className="text-[11px] text-brand-white/40">
                En envoyant votre demande, vous ne serez pas débité immédiatement. L&apos;activation se fera après validation par le club.
              </p>

              <div className="flex items-center gap-3 w-full sm:w-auto shrink-0">
                {isEditingPendingRequest && (
                  <button
                    type="button"
                    onClick={handleCancelEditPendingRequest}
                    className="w-full sm:w-auto px-6 py-3.5 bg-brand-white/5 hover:bg-brand-white/10 text-brand-white font-heading font-bold text-xs uppercase tracking-wider rounded-xl border border-brand-white/10 transition-colors"
                  >
                    Annuler
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isSubmitting || !selectedPlanId}
                  className="w-full sm:w-auto px-8 py-3.5 bg-brand-blue hover:bg-brand-white text-brand-black font-heading font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-lg shadow-brand-blue/20 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      <span>{isEditingPendingRequest ? "Modification en cours..." : "Transmission en cours..."}</span>
                    </>
                  ) : (
                    <>
                      <span>{isEditingPendingRequest ? "Enregistrer les modifications" : "Confirmer ma demande d'adhésion"}</span>
                      <ChevronRight size={16} />
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}

