"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Info,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { trackBookingClick } from "@/lib/analytics";
import { createClient } from "@/lib/supabase/client";
import {
  getMemberPacksEligibilityMap,
  submitPackRequest,
  type PackEligibilityResult,
} from "@/lib/supabase/membership-requests";
import {
  formatPlanPriceEuros,
  getPlanCommitmentLabel,
  getPlanDisplayBadge,
  getPlanDisplayDescription,
  getPlanDisplayFeatures,
  getPlanMembershipHref,
  getPlanPeriodSuffix,
  getPlanSlug,
  type PublicPlan,
  type ResolvedSessionPack,
} from "@/lib/plans-public";
import type { PlanEditorialContent } from "@/data/plan-details";
import {
  KID_BOXING_PRICES_CENTS,
  formatKidBoxingEuros,
} from "@/lib/kid-boxing/pricing";

interface PlanDetailViewProps {
  plan: PublicPlan;
  resolvedPack: ResolvedSessionPack | null;
  editorial: PlanEditorialContent;
  otherPlans: PublicPlan[];
}

export default function PlanDetailView({
  plan,
  resolvedPack,
  editorial,
  otherPlans,
}: PlanDetailViewProps) {
  const slug = getPlanSlug(plan);
  const badge = getPlanDisplayBadge(plan);
  const commitmentLabel = getPlanCommitmentLabel(plan);
  const description = getPlanDisplayDescription(plan);
  const features = getPlanDisplayFeatures(plan);
  const priceLabel = formatPlanPriceEuros(plan.price_cents);
  const periodSuffix = getPlanPeriodSuffix(plan);
  const membershipHref = getPlanMembershipHref(plan);
  const isPrivate = plan.type === "private";
  const privateSessions = plan.private_sessions_per_period ?? 8;

  // FAQ accordéon
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  // Flux demande de pack (uniquement lorsque la formule est un pack de crédits)
  const [packEligibility, setPackEligibility] =
    useState<PackEligibilityResult | null>(null);
  const [isPackModalOpen, setIsPackModalOpen] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [packNotes, setPackNotes] = useState("");
  const [isSubmittingPack, setIsSubmittingPack] = useState(false);
  const [packError, setPackError] = useState<string | null>(null);
  const [packSuccess, setPackSuccess] = useState<string | null>(null);

  const loadPackEligibility = useCallback(async () => {
    if (!resolvedPack) return;
    try {
      const supabase = createClient();
      const map = await getMemberPacksEligibilityMap(supabase);
      if (map[resolvedPack.id]) {
        setPackEligibility(map[resolvedPack.id]);
      }
    } catch (err) {
      console.warn("[PlanDetailView] Erreur chargement éligibilité pack :", err);
    }
  }, [resolvedPack]);

  useEffect(() => {
    if (!resolvedPack) return;
    let active = true;
    const supabase = createClient();
    getMemberPacksEligibilityMap(supabase)
      .then((map) => {
        if (active && map[resolvedPack.id]) {
          setPackEligibility(map[resolvedPack.id]);
        }
      })
      .catch((err) => {
        console.warn("[PlanDetailView] Erreur chargement éligibilité pack :", err);
      });
    return () => {
      active = false;
    };
  }, [resolvedPack]);

  const handleChoosePack = async () => {
    if (!resolvedPack) return;
    setPackError(null);
    setPackSuccess(null);
    trackBookingClick("membership", `plan_detail_pack_${resolvedPack.id}`);

    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        setShowAuthModal(true);
        return;
      }

      const currentMap = await getMemberPacksEligibilityMap(supabase);
      const el = currentMap[resolvedPack.id];
      if (el) setPackEligibility(el);

      if (el && !el.isEligible) {
        if (el.alreadyUsed) {
          setPackError(
            `Offre découverte déjà utilisée : vous avez déjà souscrit ou demandé le ${resolvedPack.name}. Cette offre est strictement limitée à 1 fois par membre à vie.`
          );
          return;
        }
        if (el.hasPending) {
          setPackError(
            `Une demande pour le ${resolvedPack.name} est déjà en cours de validation.`
          );
          return;
        }
      }

      setPackNotes("");
      setIsPackModalOpen(true);
    } catch (err) {
      console.error("[PlanDetailView] handleChoosePack erreur :", err);
      setIsPackModalOpen(true);
    }
  };

  const handleConfirmPackRequest = async () => {
    if (!resolvedPack) return;
    setIsSubmittingPack(true);
    setPackError(null);

    try {
      const supabase = createClient();
      const res = await submitPackRequest(supabase, {
        planCode: resolvedPack.planCode,
        memberNotes: packNotes.trim() || undefined,
      });

      if (res.success) {
        setPackSuccess(
          res.message ||
            `Votre demande pour le ${resolvedPack.name} a été transmise avec succès.`
        );
        await loadPackEligibility();
      } else {
        setPackError(res.error || "Impossible de transmettre la demande.");
        await loadPackEligibility();
      }
    } catch (err) {
      setPackError(
        (err as Error).message ||
          "Une erreur est survenue lors de l'envoi de la demande."
      );
    } finally {
      setIsSubmittingPack(false);
    }
  };

  const renderPrimaryCta = (fullWidth = true) => {
    const baseClasses = cn(
      "py-3.5 px-6 rounded-xl bg-brand-blue hover:bg-brand-white text-brand-black font-heading font-black text-xs sm:text-sm uppercase tracking-wider transition-all shadow-lg shadow-brand-blue/25 flex items-center justify-center gap-2 cursor-pointer",
      fullWidth ? "w-full" : "w-full sm:w-auto"
    );

    if (resolvedPack) {
      if (packEligibility?.alreadyUsed) {
        return (
          <button
            type="button"
            disabled
            className={cn(
              "py-3.5 px-6 rounded-xl bg-brand-white/5 border border-brand-white/10 text-brand-white/40 font-heading font-bold text-xs uppercase tracking-wider cursor-not-allowed flex items-center justify-center gap-2",
              fullWidth ? "w-full" : "w-full sm:w-auto"
            )}
          >
            <span>Offre découverte déjà utilisée</span>
          </button>
        );
      }
      if (packEligibility?.hasPending) {
        return (
          <button
            type="button"
            disabled
            className={cn(
              "py-3.5 px-6 rounded-xl bg-brand-blue/10 border border-brand-blue/25 text-brand-blue/80 font-heading font-bold text-xs uppercase tracking-wider cursor-not-allowed flex items-center justify-center gap-2",
              fullWidth ? "w-full" : "w-full sm:w-auto"
            )}
          >
            <span>Demande en attente de validation</span>
          </button>
        );
      }
      return (
        <button
          type="button"
          onClick={handleChoosePack}
          className={baseClasses}
        >
          <span>Choisir cette formule</span>
          <ArrowRight size={15} />
        </button>
      );
    }

    return (
      <Link
        href={membershipHref || "/membre/adhesion"}
        onClick={() =>
          trackBookingClick("membership", `plan_detail_${plan.code || slug}`)
        }
        className={baseClasses}
      >
        <span>Choisir cette formule</span>
        <ArrowRight size={15} />
      </Link>
    );
  };

  return (
    <div className="min-h-screen bg-transparent text-brand-white font-sans pt-24 pb-20">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-14 sm:space-y-20">
        {/* 1. FIL D'ARIANE & RETOUR */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav
            aria-label="Fil d'ariane"
            className="flex items-center gap-2 text-xs text-brand-white/65 font-medium"
          >
            <Link href="/" className="hover:text-brand-blue transition-colors">
              Accueil
            </Link>
            <ChevronRight
              size={13}
              className="text-brand-white/40"
              aria-hidden="true"
            />
            <Link
              href="/tarifs"
              className="hover:text-brand-blue transition-colors"
            >
              Tarifs
            </Link>
            <ChevronRight
              size={13}
              className="text-brand-white/40"
              aria-hidden="true"
            />
            <span className="text-brand-blue font-semibold">{plan.name}</span>
          </nav>

          <Link
            href="/tarifs"
            className="inline-flex items-center gap-1.5 text-xs font-heading font-bold uppercase tracking-wider text-brand-white/70 hover:text-brand-blue transition-colors"
          >
            <ArrowLeft size={14} />
            <span>Tous les tarifs</span>
          </Link>
        </div>

        {/* 2. HERO + CARTE TARIFAIRE SYNTHÉTIQUE */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          {/* Colonne gauche : présentation */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="lg:col-span-7 space-y-6"
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="px-3.5 py-1 rounded-full bg-brand-blue/15 border border-brand-blue/30 text-brand-blue text-xs font-heading font-bold uppercase tracking-wider">
                {badge}
              </span>
              <span className="px-3 py-1 rounded-full bg-brand-white/5 border border-brand-white/15 text-brand-white/80 text-xs font-heading font-semibold uppercase tracking-wider">
                {commitmentLabel}
              </span>
              {isPrivate && (
                <span className="px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-heading font-bold uppercase tracking-wider">
                  {privateSessions} séances / mois · 4 à 6 pratiquants
                </span>
              )}
              {resolvedPack && (
                <span className="px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-xs font-heading font-bold uppercase tracking-wider">
                  {resolvedPack.totalCredits} séance
                  {resolvedPack.totalCredits > 1 ? "s" : ""} ·{" "}
                  {resolvedPack.validityMonths
                    ? `Valable ${resolvedPack.validityMonths} mois`
                    : `Valable ${resolvedPack.validityDays || 30} jours`}
                </span>
              )}
            </div>

            <div className="space-y-4">
              <h1 className="text-4xl sm:text-5xl font-heading font-black uppercase tracking-tight text-brand-white leading-tight">
                {plan.name}
              </h1>
              <p className="text-base sm:text-lg text-brand-white/85 leading-relaxed">
                {editorial.subtitle}
              </p>
            </div>

            <div className="rounded-2xl bg-[#0b1322] border border-brand-white/10 p-5 sm:p-6 space-y-3">
              <h2 className="text-xs font-heading font-black uppercase tracking-widest text-brand-blue">
                Présentation de la formule
              </h2>
              <p className="text-sm text-brand-white/80 leading-relaxed">
                {description}
              </p>
              <p className="text-xs sm:text-sm text-brand-white/65 leading-relaxed">
                {editorial.audience}
              </p>
            </div>
          </motion.div>

          {/* Colonne droite : carte tarif + CTA principal */}
          <motion.aside
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.08 }}
            className="lg:col-span-5 rounded-3xl bg-gradient-to-b from-[#101d36] to-[#080f1d] border-2 border-brand-blue/50 p-6 sm:p-8 shadow-[0_0_40px_rgba(47,174,224,0.14)] space-y-6 lg:sticky lg:top-28"
          >
            <div className="space-y-1 pb-5 border-b border-brand-white/10">
              <span className="text-[11px] font-heading font-bold uppercase tracking-widest text-brand-blue">
                Tarif officiel Striking Camp
              </span>
              <div className="flex items-baseline gap-2 pt-1">
                <span className="text-4xl sm:text-5xl font-heading font-black text-brand-white">
                  {priceLabel} €
                </span>
                <span className="text-xs font-heading font-bold uppercase text-brand-white/65">
                  {periodSuffix}
                </span>
              </div>
              {resolvedPack?.pricePerSessionEuros !== null &&
                resolvedPack?.pricePerSessionEuros !== undefined &&
                resolvedPack.totalCredits > 1 && (
                  <p className="text-xs text-brand-blue font-semibold">
                    Soit{" "}
                    {resolvedPack.pricePerSessionEuros.toLocaleString("fr-FR", {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 2,
                    })}{" "}
                    € / séance
                  </p>
                )}
            </div>

            <dl className="space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-brand-white/55">Engagement</dt>
                <dd className="font-semibold text-brand-white text-right">
                  {commitmentLabel}
                </dd>
              </div>
              {isPrivate && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-brand-white/55">Cours Individuels</dt>
                  <dd className="font-semibold text-amber-300 text-right">
                    {privateSessions} séances / mois (4 à 6 pratiquants)
                  </dd>
                </div>
              )}
              {resolvedPack && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-brand-white/55">Validité</dt>
                  <dd className="font-semibold text-brand-white text-right">
                    {resolvedPack.validityMonths
                      ? `${resolvedPack.validityMonths} mois`
                      : `${resolvedPack.validityDays || 30} jours`}
                  </dd>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <dt className="text-brand-white/55">Frais annexes</dt>
                <dd className="font-semibold text-brand-white text-right">
                  {editorial.additionalFeesTitle}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-brand-white/55">Club</dt>
                <dd className="font-medium text-brand-white/85 text-right">
                  268 av. de la Capelette, Marseille 13010
                </dd>
              </div>
            </dl>

            {packError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs">
                {packError}
              </div>
            )}

            <div className="space-y-3 pt-2">
              {renderPrimaryCta(true)}
              <p className="text-[11px] text-center text-brand-white/55 leading-relaxed">
                Aucun prélèvement immédiat en ligne : votre dossier est vérifié
                et activé par l&apos;équipe Striking Camp.
              </p>
            </div>
          </motion.aside>
        </section>

        {/* 3. AVANTAGES INCLUS */}
        <section className="space-y-6">
          <div className="space-y-1.5">
            <span className="text-xs font-heading font-bold uppercase tracking-widest text-brand-blue inline-flex items-center gap-1.5">
              <Sparkles size={13} /> Inclus dans la formule
            </span>
            <h2 className="text-2xl sm:text-3xl font-heading font-black uppercase tracking-tight text-brand-white">
              Avantages <span className="text-brand-blue">inclus</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {features.map((feat, idx) => (
              <div
                key={`detail-feat-${idx}`}
                className="flex items-start gap-3 p-4 rounded-2xl bg-[#0b1322] border border-brand-white/10"
              >
                <CheckCircle2
                  size={18}
                  className="text-brand-blue shrink-0 mt-0.5"
                />
                <span className="text-sm text-brand-white/90 leading-snug">
                  {feat}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* 4. DISCIPLINES ACCESSIBLES */}
        <section className="rounded-3xl bg-[#0b1322] border border-brand-white/10 p-6 sm:p-8 space-y-5">
          <div className="space-y-1.5">
            <span className="text-xs font-heading font-bold uppercase tracking-widest text-brand-blue">
              Pratique au club
            </span>
            <h2 className="text-2xl sm:text-3xl font-heading font-black uppercase tracking-tight text-brand-white">
              {editorial.accessibleDisciplinesTitle}
            </h2>
            <p className="text-xs sm:text-sm text-brand-white/70 max-w-2xl leading-relaxed">
              {editorial.accessibleDisciplinesNote}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-1">
            {editorial.accessibleDisciplines.map((disc) => (
              <Link
                key={disc.slug}
                href={`/disciplines/${disc.slug}`}
                className="group p-4 rounded-xl bg-[#060b14] border border-brand-white/10 hover:border-brand-blue/50 transition-all flex items-center justify-between gap-2"
              >
                <div>
                  <span className="text-sm font-heading font-bold uppercase text-brand-white group-hover:text-brand-blue transition-colors block">
                    {disc.name}
                  </span>
                  {disc.note && (
                    <span className="text-[11px] text-brand-white/50">
                      {disc.note}
                    </span>
                  )}
                </div>
                <ArrowRight
                  size={14}
                  className="text-brand-blue/70 group-hover:translate-x-0.5 transition-transform shrink-0"
                />
              </Link>
            ))}
          </div>
        </section>

        {/* 5. CONDITIONS, RESTRICTIONS & FRAIS SUPPLÉMENTAIRES */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="rounded-2xl bg-[#0b1322] border border-brand-white/10 p-6 sm:p-7 space-y-4">
            <div className="flex items-center gap-2 text-brand-blue">
              <ShieldCheck size={18} />
              <h2 className="text-base font-heading font-black uppercase tracking-wider text-brand-white">
                Conditions &amp; restrictions
              </h2>
            </div>
            <ul className="space-y-2.5 text-xs sm:text-sm text-brand-white/80 leading-relaxed">
              {editorial.conditions.map((cond, idx) => (
                <li key={`cond-${idx}`} className="flex items-start gap-2.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-brand-blue mt-2 shrink-0" />
                  <span>{cond}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-2xl bg-[#0b1322] border border-brand-white/10 p-6 sm:p-7 flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-brand-blue">
                <Info size={18} />
                <h2 className="text-base font-heading font-black uppercase tracking-wider text-brand-white">
                  Frais supplémentaires &amp; activation
                </h2>
              </div>
              <p className="text-sm font-bold text-brand-white">
                {editorial.additionalFeesTitle}
              </p>
              <p className="text-xs sm:text-sm text-brand-white/75 leading-relaxed">
                {editorial.additionalFeesDescription}
              </p>
            </div>

            <div className="pt-4 border-t border-brand-white/10 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <Link
                href="/planning"
                className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue hover:text-brand-white transition-colors inline-flex items-center gap-1.5"
              >
                <span>Consulter le planning</span>
                <ArrowRight size={13} />
              </Link>
              <Link
                href="/contact"
                className="text-xs font-heading font-bold uppercase tracking-wider text-brand-white/70 hover:text-brand-white transition-colors"
              >
                Poser une question au coach
              </Link>
            </div>
          </div>
        </section>

        {/* 6. FAQ ADAPTÉE À LA FORMULE */}
        {editorial.faq.length > 0 && (
          <section className="space-y-6">
            <div className="space-y-1.5">
              <span className="text-xs font-heading font-bold uppercase tracking-widest text-brand-blue">
                Questions fréquentes
              </span>
              <h2 className="text-2xl sm:text-3xl font-heading font-black uppercase tracking-tight text-brand-white">
                FAQ — <span className="text-brand-blue">{plan.name}</span>
              </h2>
            </div>

            <div className="space-y-3">
              {editorial.faq.map((item, idx) => {
                const isOpen = openFaqIdx === idx;
                return (
                  <div
                    key={`plan-faq-${idx}`}
                    className="rounded-2xl bg-[#0b1322] border border-brand-white/10 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                      aria-expanded={isOpen}
                      className="w-full px-5 sm:px-6 py-4 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-brand-white/[0.02] transition-colors"
                    >
                      <span className="text-sm font-semibold text-brand-white">
                        {item.question}
                      </span>
                      <ChevronDown
                        size={16}
                        className={cn(
                          "text-brand-blue shrink-0 transition-transform duration-200",
                          isOpen && "rotate-180"
                        )}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-5 sm:px-6 pb-5 pt-0 text-xs sm:text-sm text-brand-white/75 leading-relaxed border-t border-brand-white/5">
                        <p className="pt-3">{item.answer}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* 7. CTA DE CONCLUSION */}
        <section className="rounded-3xl bg-gradient-to-r from-[#101d36] to-[#080f1d] border border-brand-blue/35 p-7 sm:p-10 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="space-y-1.5 text-center md:text-left">
            <h2 className="text-xl sm:text-2xl font-heading font-black uppercase text-brand-white">
              Prêt à démarrer avec{" "}
              <span className="text-brand-blue">{plan.name}</span> ?
            </h2>
            <p className="text-xs sm:text-sm text-brand-white/75">
              {priceLabel} € {periodSuffix} · {commitmentLabel} · 268 avenue de
              la Capelette, 13010 Marseille.
            </p>
          </div>
          <div className="w-full md:w-auto shrink-0">
            {renderPrimaryCta(false)}
          </div>
        </section>

        {/* 8. DÉCOUVRIR LES AUTRES FORMULES */}
        <section className="space-y-6 pt-4 border-t border-brand-white/10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <span className="text-xs font-heading font-bold uppercase tracking-widest text-brand-blue">
                Comparer nos offres
              </span>
              <h2 className="text-2xl sm:text-3xl font-heading font-black uppercase tracking-tight text-brand-white mt-1">
                Découvrir les{" "}
                <span className="text-brand-blue">autres formules</span>
              </h2>
            </div>
            <Link
              href="/tarifs"
              className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue hover:text-brand-white transition-colors inline-flex items-center gap-1.5"
            >
              <span>Voir tout le catalogue</span>
              <ArrowRight size={13} />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {otherPlans.slice(0, 5).map((other) => {
              const otherSlug = getPlanSlug(other);
              return (
                <Link
                  key={other.id}
                  href={`/tarifs/${otherSlug}`}
                  className="group rounded-2xl bg-[#0b1322] border border-brand-white/10 hover:border-brand-blue/45 p-5 flex flex-col justify-between gap-4 transition-all"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-heading font-bold uppercase tracking-wider text-brand-blue">
                        {getPlanDisplayBadge(other)}
                      </span>
                      <span className="text-[10px] font-semibold uppercase text-brand-white/45">
                        {getPlanCommitmentLabel(other)}
                      </span>
                    </div>
                    <h3 className="text-base font-heading font-black uppercase text-brand-white group-hover:text-brand-blue transition-colors">
                      {other.name}
                    </h3>
                  </div>

                  <div className="pt-3 border-t border-brand-white/10 flex items-center justify-between gap-2">
                    <div className="flex items-baseline gap-1">
                      <span className="text-xl font-heading font-black text-brand-white">
                        {formatPlanPriceEuros(other.price_cents)} €
                      </span>
                      <span className="text-[11px] text-brand-white/55 font-semibold uppercase">
                        {getPlanPeriodSuffix(other)}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-heading font-bold uppercase text-brand-blue group-hover:text-brand-white transition-colors">
                      <span>Découvrir</span>
                      <ArrowRight size={13} />
                    </span>
                  </div>
                </Link>
              );
            })}

            {/* Carte Kid Boxing officielle vers /kid-boxing */}
            <Link
              href="/kid-boxing"
              className="group rounded-2xl bg-[#0b1322] border border-brand-white/10 hover:border-brand-blue/45 p-5 flex flex-col justify-between gap-4 transition-all"
            >
              <div className="space-y-2">
                <span className="text-[10px] font-heading font-bold uppercase tracking-wider text-brand-blue block">
                  Parent &amp; Kid Boxing
                </span>
                <h3 className="text-base font-heading font-black uppercase text-brand-white group-hover:text-brand-blue transition-colors">
                  Kid Boxing
                </h3>
              </div>

              <div className="pt-3 border-t border-brand-white/10 flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-1">
                  <span className="text-xl font-heading font-black text-brand-white">
                    {formatKidBoxingEuros(KID_BOXING_PRICES_CENTS.CHILD_ONLY_BASE)}
                  </span>
                  <span className="text-[11px] text-brand-white/55 font-semibold uppercase">
                    / saison
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-heading font-bold uppercase text-brand-blue group-hover:text-brand-white transition-colors">
                  <span>Découvrir</span>
                  <ArrowRight size={13} />
                </span>
              </div>
            </Link>
          </div>
        </section>
      </div>

      {/* MODALE DEMANDE DE PACK (POUR LES FORMULES PACKS DE CRÉDITS) */}
      <AnimatePresence>
        {isPackModalOpen && resolvedPack && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                if (!isSubmittingPack) {
                  setIsPackModalOpen(false);
                  setPackSuccess(null);
                }
              }}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            />

            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="relative w-full max-w-lg bg-[#0f172a] border border-brand-blue/40 rounded-3xl p-6 sm:p-8 shadow-2xl z-10 space-y-6"
            >
              <div className="flex items-center justify-between pb-3 border-b border-brand-white/10">
                <div>
                  <h3 className="text-xl font-heading font-black uppercase tracking-wider text-brand-white">
                    Demande de Pack
                  </h3>
                  <p className="text-[11px] text-brand-white/60">
                    Validation et activation de vos crédits
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsPackModalOpen(false);
                    setPackSuccess(null);
                  }}
                  disabled={isSubmittingPack}
                  className="p-1.5 rounded-lg text-brand-white/50 hover:text-brand-white hover:bg-brand-white/10 transition-colors cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              {packSuccess ? (
                <div className="space-y-5 text-center py-4">
                  <div className="w-14 h-14 mx-auto rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
                    <CheckCircle2 size={32} />
                  </div>
                  <div className="space-y-2">
                    <h4 className="text-lg font-heading font-black uppercase tracking-wider text-brand-white">
                      Demande enregistrée !
                    </h4>
                    <p className="text-xs text-brand-white/80 max-w-sm mx-auto leading-relaxed">
                      {packSuccess}
                    </p>
                  </div>
                  <div className="pt-2 flex flex-col sm:flex-row gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setIsPackModalOpen(false);
                        setPackSuccess(null);
                      }}
                      className="flex-1 py-3 bg-brand-white/10 hover:bg-brand-white/20 text-brand-white font-heading font-bold text-xs uppercase rounded-xl transition-all cursor-pointer"
                    >
                      Fermer
                    </button>
                    <Link
                      href="/membre/planning"
                      className="flex-1 py-3 bg-brand-blue hover:bg-brand-white text-brand-black font-heading font-black text-xs uppercase tracking-wider rounded-xl transition-all text-center flex items-center justify-center gap-2"
                    >
                      <span>Voir le Planning</span>
                      <ArrowRight size={14} />
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="space-y-4 text-xs text-brand-white/80">
                  {packError && (
                    <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-red-300 text-xs">
                      {packError}
                    </div>
                  )}

                  <div className="bg-[#0a1120] border border-brand-white/10 rounded-2xl p-4 space-y-2.5">
                    <div className="flex justify-between items-center">
                      <span className="text-brand-white/50">Offre :</span>
                      <strong className="text-brand-blue font-heading text-sm">
                        {resolvedPack.name}
                      </strong>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-brand-white/50">Crédits :</span>
                      <strong className="text-brand-white font-bold">
                        {resolvedPack.totalCredits} séance(s)
                      </strong>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-brand-white/50">Validité :</span>
                      <span className="text-brand-white font-medium flex items-center gap-1">
                        <Clock size={12} className="text-brand-blue" />
                        {resolvedPack.validityMonths
                          ? `${resolvedPack.validityMonths} mois`
                          : `${resolvedPack.validityDays || 30} jours`}
                      </span>
                    </div>
                    <div className="flex justify-between items-center pt-1 border-t border-brand-white/5">
                      <span className="text-brand-white/50">Tarif :</span>
                      <strong className="text-lg font-heading font-black text-brand-white">
                        {formatPlanPriceEuros(resolvedPack.priceCents)} €
                      </strong>
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/60 block mb-1.5">
                      Message / Note pour le coach (optionnel)
                    </label>
                    <textarea
                      rows={2}
                      value={packNotes}
                      onChange={(e) => setPackNotes(e.target.value)}
                      placeholder="Ex: Je souhaite démarrer cette semaine..."
                      className="w-full bg-[#0a1120] border border-brand-white/10 rounded-xl p-3 text-xs text-brand-white placeholder:text-brand-white/30 focus:border-brand-blue outline-none"
                    />
                  </div>

                  <div className="flex gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setIsPackModalOpen(false)}
                      disabled={isSubmittingPack}
                      className="flex-1 py-3 bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/70 font-heading font-bold text-xs uppercase rounded-xl transition-all cursor-pointer"
                    >
                      Annuler
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmPackRequest}
                      disabled={isSubmittingPack}
                      className="flex-1 py-3 bg-brand-blue hover:bg-brand-white text-brand-black font-heading font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-lg shadow-brand-blue/20 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {isSubmittingPack ? (
                        <>
                          <Loader2 size={15} className="animate-spin" />
                          <span>Envoi...</span>
                        </>
                      ) : (
                        <>
                          <span>Confirmer la demande</span>
                          <ArrowRight size={14} />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODALE CONNEXION REQUISE (POUR DEMANDE DE PACK) */}
      <AnimatePresence>
        {showAuthModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowAuthModal(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="relative w-full max-w-md bg-[#0f172a] border border-brand-blue/30 rounded-3xl p-6 sm:p-8 shadow-2xl z-10 space-y-6 text-center"
            >
              <div className="space-y-2">
                <h3 className="text-xl font-heading font-black uppercase tracking-wider text-brand-white">
                  Connexion requise
                </h3>
                <p className="text-xs text-brand-white/70 leading-relaxed">
                  Pour demander ce pack et activer vos crédits, veuillez vous
                  connecter ou créer un compte membre.
                </p>
              </div>
              <div className="flex flex-col gap-2.5 pt-2">
                <Link
                  href={`/connexion?redirect=${encodeURIComponent(
                    `/tarifs/${slug}`
                  )}`}
                  className="w-full py-3.5 bg-brand-blue hover:bg-brand-white text-brand-black font-heading font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-lg shadow-brand-blue/20 flex items-center justify-center gap-2"
                >
                  <span>Se connecter</span>
                  <ArrowRight size={14} />
                </Link>
                <Link
                  href={`/inscription?redirect=${encodeURIComponent(
                    `/tarifs/${slug}`
                  )}`}
                  className="w-full py-3 bg-brand-white/10 hover:bg-brand-white/20 text-brand-white font-heading font-bold text-xs uppercase rounded-xl transition-all"
                >
                  Créer un compte
                </Link>
                <button
                  type="button"
                  onClick={() => setShowAuthModal(false)}
                  className="text-xs text-brand-white/50 hover:text-brand-white py-1 cursor-pointer"
                >
                  Continuer la visite
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
