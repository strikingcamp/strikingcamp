"use client";

import { useMemo } from "react";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { trackBookingClick } from "@/lib/analytics";
import {
  LEGACY_GENERIC_PLAN_DESCRIPTION,
  classifyPublicPlans,
  formatPlanPriceEuros,
  getPlanDisplayBadge,
  getPlanDisplayDescription,
  getPlanPeriodSuffix,
  getPlanSlug,
  type PublicPlan,
} from "@/lib/plans-public";
import {
  KID_BOXING_FORMULAS,
  formatKidBoxingEuros,
} from "@/lib/kid-boxing/pricing";

export type { PublicPlan };

interface PricingSectionProps {
  isSmallGroupActive?: boolean;
  isPrivateActive?: boolean;
  initialPlans?: PublicPlan[];
}

const OFFICIAL_CARD_DESCRIPTIONS: Record<string, string> = {
  adult_essential:
    "La formule idéale pour s’entraîner régulièrement dans sa discipline de prédilection avec un encadrement technique rigoureux.",
  adult_all_access:
    "L’accès complet et illimité à l’ensemble des disciplines adultes pour progresser sur tous les aspects du combat.",
  discovery_monthly:
    "La liberté totale pour s’entraîner en accès illimité renouvelable chaque mois sans engagement de durée.",
  priv_monthly_12:
    "Un accompagnement personnalisé pour travailler votre technique, progresser à votre rythme et atteindre vos objectifs.",
  priv_annual_12:
    "Un suivi individuel sur la durée pour construire une progression solide et développer pleinement votre potentiel.",
};

function getCardDescriptionWithFallback(plan: PublicPlan): string {
  // Priorité absolue à la description personnalisée depuis l'administration (`public.plans.description`).
  // Les descriptions officielles ci-dessus ne servent que de fallback lorsque la base est vide ou non personnalisée.
  const adminDescription = plan.description?.trim() || "";
  if (adminDescription !== "" && adminDescription !== LEGACY_GENERIC_PLAN_DESCRIPTION) {
    return adminDescription;
  }
  const code = (plan.code || "").trim();
  if (code && OFFICIAL_CARD_DESCRIPTIONS[code]) {
    return OFFICIAL_CARD_DESCRIPTIONS[code];
  }
  if (plan.type === "private") {
    return plan.commitment === "annual"
      ? OFFICIAL_CARD_DESCRIPTIONS.priv_annual_12
      : OFFICIAL_CARD_DESCRIPTIONS.priv_monthly_12;
  }
  if (plan.commitment === "monthly" || plan.tier === "adult_monthly") {
    return OFFICIAL_CARD_DESCRIPTIONS.discovery_monthly;
  }
  return getPlanDisplayDescription(plan);
}

export default function PricingSection({
  isSmallGroupActive = true,
  isPrivateActive = true,
  initialPlans = [],
}: PricingSectionProps = {}) {
  const catalog = useMemo(
    () => classifyPublicPlans(initialPlans),
    [initialPlans]
  );

  const { adultPlans, privatePlans, pack10 } = catalog;

  // Deux formules publiques uniquement (les formules historiques restent préservées en base et en admin)
  const visibleKidFormulas = [
    {
      code: KID_BOXING_FORMULAS.child_only.code,
      badge: "Enfant",
      periodLabel: "Annuel",
      name: "Enfant seul",
      description:
        "Une initiation au Kick Boxing pour développer la coordination, la confiance en soi et le goût de l'effort.",
      priceCents: KID_BOXING_FORMULAS.child_only.basePriceCents,
      highlighted: false,
    },
    {
      code: KID_BOXING_FORMULAS.parent_child.code,
      badge: "Parent & Enfants",
      periodLabel: "Annuel",
      name: "Parent + Enfants",
      description:
        "Une activité sportive à partager pour renforcer les liens familiaux, créer des moments de complicité et grandir ensemble.",
      priceCents: KID_BOXING_FORMULAS.parent_child.basePriceCents,
      highlighted: true,
    },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-20 sm:space-y-28 font-sans">
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          1. SECTION HERO
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <section className="text-center max-w-3xl mx-auto space-y-6 pt-4">
        <div className="inline-flex items-center px-4 py-1.5 bg-brand-blue/10 border border-brand-blue/25 rounded-full text-brand-blue text-xs font-heading font-bold uppercase tracking-widest">
          <span>Formules &amp; Abonnements • Marseille (13010)</span>
        </div>

        <h1 className="text-4xl sm:text-5xl md:text-6xl font-heading font-black uppercase tracking-tight text-brand-white leading-tight">
          UNE FORMULE. <br className="hidden sm:inline" />
          <span className="text-brand-blue">PLUSIEURS DISCIPLINES.</span>
        </h1>

        <p className="text-brand-white/75 text-sm sm:text-base leading-relaxed max-w-2xl mx-auto">
          Cours adultes (Kick Boxing, Boxe Thaï, Boxe Anglaise), Kid Boxing ou
          coaching individuel sur-mesure avec le coach Mahfoud.
        </p>

        {/* Navigation rapide par ancres */}
        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
          {isSmallGroupActive && adultPlans.length > 0 && (
            <a
              href="#cours-adultes"
              className="px-4 py-2 rounded-full bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/80 hover:text-brand-white text-xs font-heading font-bold uppercase tracking-wider border border-brand-white/10 transition-colors"
            >
              Cours Adultes
            </a>
          )}
          {isSmallGroupActive && pack10 && (
            <a
              href="#pack-10"
              className="px-4 py-2 rounded-full bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/80 hover:text-brand-white text-xs font-heading font-bold uppercase tracking-wider border border-brand-white/10 transition-colors"
            >
              Pack 10 Séances
            </a>
          )}
          <a
            href="#kid-boxing"
            className="px-4 py-2 rounded-full bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/80 hover:text-brand-white text-xs font-heading font-bold uppercase tracking-wider border border-brand-white/10 transition-colors"
          >
            Kid Boxing
          </a>
          {isPrivateActive && privatePlans.length > 0 && (
            <a
              href="#cours-prives"
              className="px-4 py-2 rounded-full bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/80 hover:text-brand-white text-xs font-heading font-bold uppercase tracking-wider border border-brand-white/10 transition-colors"
            >
              Cours Individuels
            </a>
          )}
        </div>
      </section>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          2. SECTION 1 — COURS ADULTES (CONNECTÉ À public.plans)
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {isSmallGroupActive && adultPlans.length > 0 && (
        <section id="cours-adultes" className="scroll-mt-28 space-y-10">
          <div className="text-center max-w-2xl mx-auto space-y-3">
            <div className="inline-flex items-center px-3 py-1 bg-brand-blue/10 border border-brand-blue/20 rounded-full text-brand-blue text-xs font-heading font-bold uppercase tracking-wider">
              <span>COURS ADULTES</span>
            </div>
            <h2 className="text-3xl sm:text-4xl font-heading font-black uppercase tracking-tight text-brand-white">
              COURS <span className="text-brand-blue">ADULTES</span>
            </h2>
            <p className="text-brand-white/70 text-xs sm:text-sm">
              Kick Boxing, Boxe Thaï et Boxe Anglaise — formules à la saison ou
              au mois encadrées par le coach Mahfoud.
            </p>
          </div>

          <div
            className={cn(
              "grid grid-cols-1 gap-6 items-stretch max-w-6xl mx-auto",
              adultPlans.length === 1
                ? "md:grid-cols-1 max-w-md"
                : adultPlans.length === 2
                ? "md:grid-cols-2 max-w-4xl"
                : "md:grid-cols-2 lg:grid-cols-3"
            )}
          >
            {adultPlans.map((plan) => {
              const isAllAccess = plan.code === "adult_all_access";
              const isMonthly =
                plan.commitment === "monthly" ||
                plan.code === "discovery_monthly" ||
                plan.tier === "adult_monthly";
              const slug = getPlanSlug(plan);
              const badge = getPlanDisplayBadge(plan);
              const periodicityLabel = isMonthly ? "AU MOIS" : "À LA SAISON";
              const adultPeriodSuffix = getPlanPeriodSuffix(plan);
              const description = getCardDescriptionWithFallback(plan);
              const priceLabel = formatPlanPriceEuros(plan.price_cents);
              const detailHref = `/tarifs/${slug}`;

              return (
                <article
                  key={plan.id}
                  data-plan-code={plan.code || plan.id}
                  data-plan-slug={slug}
                  className={cn(
                    "relative rounded-2xl p-6 sm:p-7 flex flex-col justify-between transition-all duration-200",
                    isAllAccess
                      ? "bg-gradient-to-b from-[#101d36] to-[#070d18] border-2 border-brand-blue shadow-[0_0_40px_rgba(47,174,224,0.18)]"
                      : isMonthly
                      ? "bg-gradient-to-b from-[#0e172a] to-[#080f1d] border border-brand-blue/35 hover:border-brand-blue/65 shadow-[0_0_25px_rgba(47,174,224,0.08)]"
                      : "bg-gradient-to-b from-[#0d1628] to-[#080e1b] border border-brand-white/10 hover:border-brand-blue/40 shadow-xl"
                  )}
                >
                  {isAllAccess && (
                    <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 px-3.5 py-0.5 rounded-full bg-brand-blue text-brand-black text-[10px] font-heading font-black uppercase tracking-wider shadow-md whitespace-nowrap">
                      <span>Formule recommandée</span>
                    </div>
                  )}

                  <div className={cn("flex-1 flex flex-col space-y-5", isAllAccess && "pt-1")}>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span
                        className={cn(
                          "px-3 py-1 rounded-full text-xs font-heading font-bold uppercase tracking-wider",
                          isAllAccess
                            ? "bg-brand-blue/20 text-brand-blue border border-brand-blue/30 font-black"
                            : isMonthly
                            ? "bg-brand-blue/15 text-brand-blue border border-brand-blue/30"
                            : "bg-brand-white/10 text-brand-white/90 border border-brand-white/10"
                        )}
                      >
                        {badge}
                      </span>
                      <span
                        className={cn(
                          "text-xs font-heading font-bold uppercase tracking-wider",
                          isAllAccess || isMonthly
                            ? "text-brand-blue"
                            : "text-brand-white/70"
                        )}
                      >
                        {periodicityLabel}
                      </span>
                    </div>

                    <div className="flex-1">
                      <h3 className="text-2xl font-heading font-black uppercase tracking-wide text-brand-white">
                        {plan.name}
                      </h3>
                      <p className="text-xs sm:text-sm text-brand-white/75 mt-2.5 leading-relaxed">
                        {description}
                      </p>
                    </div>

                    <div className="pt-5 border-t border-brand-white/10 mt-auto space-y-3">
                      <div className="flex items-baseline gap-1.5">
                        <span
                          className={cn(
                            "text-4xl sm:text-5xl font-heading font-black",
                            isAllAccess ? "text-brand-blue" : "text-brand-white"
                          )}
                        >
                          {priceLabel} €
                        </span>
                        <span className="text-xs text-brand-white/60 font-bold uppercase tracking-wider">
                          {adultPeriodSuffix}
                        </span>
                      </div>
                      {isMonthly ? (
                        <div className="inline-flex items-center px-2.5 py-1 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-[11px] font-heading font-bold uppercase tracking-wider text-emerald-300">
                          Aucun frais de dossier
                        </div>
                      ) : (
                        <div className="inline-flex items-center px-2.5 py-1 rounded-md bg-brand-white/5 border border-brand-white/15 text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/75">
                          60 € DE FRAIS DE DOSSIER
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="pt-7">
                    <Link
                      href={detailHref}
                      onClick={() =>
                        trackBookingClick("membership", `discover_${slug}`)
                      }
                      className={cn(
                        "w-full py-3.5 px-4 rounded-xl font-heading text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2",
                        isAllAccess
                          ? "bg-brand-blue hover:bg-brand-white text-brand-black font-black shadow-lg shadow-brand-blue/25"
                          : "bg-brand-white/10 hover:bg-brand-blue hover:text-brand-black text-brand-white font-bold"
                      )}
                    >
                      <span>Découvrir la formule</span>
                      <ArrowRight size={14} />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          3. SECTION 2 — PACK 10 SÉANCES (UNIQUEMENT SI ACTIF DANS public.plans)
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {isSmallGroupActive && pack10 && (
        <section id="pack-10" className="scroll-mt-28 space-y-10">
          <div className="text-center max-w-2xl mx-auto space-y-3">
            <div className="inline-flex items-center px-3.5 py-1 bg-brand-blue/10 border border-brand-blue/20 rounded-full text-brand-blue text-xs font-heading font-bold uppercase tracking-wider">
              <span>Packs de séances • Sans engagement</span>
            </div>
            <h2 className="text-3xl sm:text-4xl font-heading font-black uppercase tracking-tight text-brand-white">
              PRATIQUEZ À <span className="text-brand-blue">VOTRE RYTHME</span>
            </h2>
          </div>

          <div className="max-w-3xl mx-auto">
            <article
              data-plan-code={pack10.planCode}
              data-plan-slug={pack10.slug}
              className="relative rounded-2xl bg-gradient-to-b from-[#101c34] to-[#080e1b] border border-brand-blue/40 p-7 sm:p-9 shadow-[0_0_35px_rgba(47,174,224,0.12)]"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-8 items-center">
                <div className="md:col-span-2 space-y-4">
                  <div className="flex items-center gap-3 flex-wrap">
                    <span className="px-3 py-1 rounded-full bg-brand-blue/20 text-brand-blue text-xs font-heading font-bold uppercase tracking-wider border border-brand-blue/30">
                      {pack10.badgeText}
                    </span>
                    <span className="text-xs text-brand-white/60 font-semibold uppercase">
                      Achat unique
                    </span>
                  </div>

                  <div>
                    <h3 className="text-2xl font-heading font-black uppercase tracking-wide text-brand-white">
                      {pack10.name}
                    </h3>
                    <p className="text-xs sm:text-sm text-brand-white/75 mt-2 leading-relaxed">
                      {pack10.description}
                    </p>
                  </div>
                </div>

                <div className="bg-[#050912]/80 border border-brand-white/10 rounded-xl p-6 text-center space-y-5">
                  <div className="flex items-baseline justify-center gap-1.5">
                    <span className="text-4xl font-heading font-black text-brand-white">
                      {formatPlanPriceEuros(pack10.priceCents)} €
                    </span>
                    <span className="text-xs text-brand-white/60 font-bold uppercase">
                      / pack
                    </span>
                  </div>

                  <Link
                    href={`/tarifs/${pack10.slug}`}
                    onClick={() =>
                      trackBookingClick("membership", `discover_${pack10.slug}`)
                    }
                    className="w-full py-3.5 px-4 rounded-xl bg-brand-blue hover:bg-brand-white text-brand-black font-heading font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 shadow-lg shadow-brand-blue/20"
                  >
                    <span>Découvrir la formule</span>
                    <ArrowRight size={14} />
                  </Link>
                </div>
              </div>
            </article>
          </div>
        </section>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          4. SECTION 3 — KID BOXING (2 FORMULES PUBLIQUES UNIQUEMENT)
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <section id="kid-boxing" className="scroll-mt-28 space-y-10">
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <div className="inline-flex items-center px-3 py-1 bg-brand-blue/10 border border-brand-blue/20 rounded-full text-brand-blue text-xs font-heading font-bold uppercase tracking-wider">
            <span>Parent &amp; Kid Boxing</span>
          </div>
          <h2 className="text-3xl sm:text-4xl font-heading font-black uppercase tracking-tight text-brand-white">
            KID <span className="text-brand-blue">BOXING</span>
          </h2>
          <p className="text-brand-white/70 text-xs sm:text-sm">
            Deux formules claires pour pratiquer le Kick Boxing seul ou en
            complicité parent-enfant.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8 items-stretch max-w-4xl mx-auto">
          {visibleKidFormulas.map((formula) => (
            <article
              key={formula.code}
              className={cn(
                "relative rounded-2xl p-6 sm:p-8 flex flex-col justify-between transition-all duration-200",
                formula.highlighted
                  ? "bg-gradient-to-b from-[#101d36] to-[#070d18] border-2 border-brand-blue shadow-[0_0_40px_rgba(47,174,224,0.18)]"
                  : "bg-gradient-to-b from-[#0d1628] to-[#080e1b] border border-brand-white/10 hover:border-brand-blue/40 shadow-xl"
              )}
            >
              {formula.highlighted && (
                <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 px-3.5 py-0.5 rounded-full bg-brand-blue text-brand-black text-[10px] font-heading font-black uppercase tracking-wider shadow-md whitespace-nowrap">
                  <span>Formule recommandée</span>
                </div>
              )}

              <div className={cn("flex-1 flex flex-col space-y-5", formula.highlighted && "pt-1")}>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span
                    className={cn(
                      "px-3 py-1 rounded-full text-xs font-heading font-bold uppercase tracking-wider",
                      formula.highlighted
                        ? "bg-brand-blue/20 text-brand-blue border border-brand-blue/30 font-black"
                        : "bg-brand-white/10 text-brand-white/90 border border-brand-white/10"
                    )}
                  >
                    {formula.badge}
                  </span>
                  <span
                    className={cn(
                      "text-xs font-semibold uppercase",
                      formula.highlighted
                        ? "text-brand-blue"
                        : "text-brand-white/55"
                    )}
                  >
                    {formula.periodLabel}
                  </span>
                </div>

                <div className="flex-1">
                  <h3 className="text-2xl font-heading font-black uppercase tracking-wide text-brand-white">
                    {formula.name}
                  </h3>
                  <p className="text-xs sm:text-sm text-brand-white/75 mt-2.5 leading-relaxed">
                    {formula.description}
                  </p>
                </div>

                <div className="pt-5 border-t border-brand-white/10 mt-auto">
                  <div className="flex items-baseline gap-1.5">
                    <span
                      className={cn(
                        "text-4xl sm:text-5xl font-heading font-black",
                        formula.highlighted
                          ? "text-brand-blue"
                          : "text-brand-white"
                      )}
                    >
                      {formatKidBoxingEuros(formula.priceCents)}
                    </span>
                    <span className="text-xs text-brand-white/60 font-bold uppercase tracking-wider">
                      / saison
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-7">
                <Link
                  href="/kid-boxing"
                  onClick={() =>
                    trackBookingClick("membership", `kid_boxing_${formula.code}`)
                  }
                  className={cn(
                    "w-full py-3.5 px-4 rounded-xl font-heading text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2",
                    formula.highlighted
                      ? "bg-brand-blue hover:bg-brand-white text-brand-black font-black shadow-lg shadow-brand-blue/25"
                      : "bg-brand-white/10 hover:bg-brand-blue hover:text-brand-black text-brand-white font-bold"
                  )}
                >
                  <span>Découvrir la formule</span>
                  <ArrowRight size={14} />
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          5. SECTION 4 — COURS INDIVIDUELS (CONNECTÉ À public.plans)
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {isPrivateActive && privatePlans.length > 0 && (
        <section id="cours-prives" className="scroll-mt-28 space-y-10">
          <div className="text-center max-w-2xl mx-auto space-y-3">
            <div className="inline-flex items-center px-3 py-1 bg-brand-blue/10 border border-brand-blue/20 rounded-full text-brand-blue text-xs font-heading font-bold uppercase tracking-wider">
              <span>Petit effectif · 4 à 6 pratiquants</span>
            </div>
            <h2 className="text-3xl sm:text-4xl font-heading font-black uppercase tracking-tight text-brand-white">
              COURS <span className="text-brand-blue">INDIVIDUELS</span>
            </h2>
            <p className="text-brand-white/70 text-xs sm:text-sm">
              Des séances en petit effectif de 4 à 6 pratiquants, avec un
              accompagnement technique individualisé par le coach Mahfoud
              Mohamed pour progresser à votre rythme.
            </p>
          </div>

          <div
            className={cn(
              "grid grid-cols-1 gap-6 sm:gap-8 max-w-4xl mx-auto items-stretch",
              privatePlans.length > 1
                ? "md:grid-cols-2"
                : "md:grid-cols-1 max-w-lg"
            )}
          >
            {privatePlans.map((plan) => {
              const isAnnual = plan.commitment === "annual";
              const slug = getPlanSlug(plan);
              const badge =
                plan.badge_text && plan.badge_text.trim() !== ""
                  ? plan.badge_text.trim()
                  : isAnnual
                  ? "ENGAGEMENT ANNUEL"
                  : "SANS ENGAGEMENT";
              const engagementCondition = isAnnual
                ? "Engagement 12 mois"
                : "Sans engagement";
              const description = getCardDescriptionWithFallback(plan);
              const priceLabel = formatPlanPriceEuros(plan.price_cents);
              const periodSuffix = getPlanPeriodSuffix(plan);
              const detailHref = `/tarifs/${slug}`;

              return (
                <article
                  key={plan.id}
                  data-plan-code={plan.code || plan.id}
                  data-plan-slug={slug}
                  className={cn(
                    "relative rounded-2xl p-6 sm:p-8 flex flex-col justify-between transition-all duration-200",
                    isAnnual
                      ? "bg-gradient-to-b from-[#101d36] to-[#070d18] border-2 border-brand-blue shadow-[0_0_35px_rgba(47,174,224,0.16)]"
                      : "bg-gradient-to-b from-[#0d1628] to-[#080e1b] border border-brand-white/10 hover:border-brand-blue/40 shadow-xl"
                  )}
                >
                  {isAnnual && (
                    <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 px-3.5 py-0.5 rounded-full bg-brand-blue text-brand-black text-[10px] font-heading font-black uppercase tracking-wider shadow-md whitespace-nowrap">
                      <span>Tarif préférentiel</span>
                    </div>
                  )}

                  <div className={cn("flex-1 flex flex-col space-y-5", isAnnual && "pt-1")}>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span
                        className={cn(
                          "px-3 py-1 rounded-full text-xs font-heading font-bold uppercase tracking-wider",
                          isAnnual
                            ? "bg-brand-blue/20 text-brand-blue border border-brand-blue/30 font-black"
                            : "bg-brand-white/10 text-brand-white/90 border border-brand-white/10"
                        )}
                      >
                        {badge}
                      </span>
                    </div>

                    <div className="flex-1">
                      <h3 className="text-2xl font-heading font-black uppercase tracking-wide text-brand-white">
                        {plan.name || "COURS INDIVIDUELS"}
                      </h3>
                      <p className="text-xs sm:text-sm text-brand-white/75 mt-2.5 leading-relaxed">
                        {description}
                      </p>
                    </div>

                    <div className="pt-5 border-t border-brand-white/10 mt-auto space-y-3">
                      <div className="space-y-1.5">
                        <div className="flex items-baseline gap-1.5">
                          <span
                            className={cn(
                              "text-4xl sm:text-5xl font-heading font-black",
                              isAnnual ? "text-brand-blue" : "text-brand-white"
                            )}
                          >
                            {priceLabel} €
                          </span>
                          <span className="text-xs text-brand-white/60 font-bold uppercase tracking-wider">
                            {periodSuffix}
                          </span>
                        </div>
                        <p
                          className={cn(
                            "text-xs sm:text-sm font-semibold",
                            isAnnual ? "text-brand-blue" : "text-brand-white/80"
                          )}
                        >
                          {engagementCondition}
                        </p>
                      </div>
                      {isAnnual ? (
                        <div className="inline-flex items-center px-2.5 py-1 rounded-md bg-brand-white/5 border border-brand-white/15 text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/75">
                          60 € DE FRAIS DE DOSSIER
                        </div>
                      ) : (
                        <div className="inline-flex items-center px-2.5 py-1 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-[11px] font-heading font-bold uppercase tracking-wider text-emerald-300">
                          Aucun frais de dossier
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="pt-7">
                    <Link
                      href={detailHref}
                      onClick={() =>
                        trackBookingClick("membership", `discover_${slug}`)
                      }
                      className={cn(
                        "w-full py-3.5 px-4 rounded-xl font-heading text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2",
                        isAnnual
                          ? "bg-brand-blue hover:bg-brand-white text-brand-black font-black shadow-lg shadow-brand-blue/20"
                          : "bg-brand-white/10 hover:bg-brand-blue hover:text-brand-black text-brand-white font-bold"
                      )}
                    >
                      <span>Découvrir la formule</span>
                      <ArrowRight size={14} />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          6. SECTION INFORMATIONS & CONTACT
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <section className="text-center p-8 bg-[#0b1322] border border-brand-white/10 rounded-2xl max-w-3xl mx-auto space-y-4">
        <h3 className="text-lg font-heading font-bold uppercase tracking-wider text-brand-white">
          Besoin d&apos;un conseil sur la formule la plus adaptée ?
        </h3>
        <p className="text-xs sm:text-sm text-brand-white/75 leading-relaxed max-w-xl mx-auto">
          Contactez directement le coach Mahfoud pour échanger sur vos objectifs
          ou ceux de vos enfants et trouver le programme optimal.
        </p>
        <div className="pt-2">
          <Link
            href="/contact"
            className="inline-flex items-center gap-2 px-6 py-3 bg-brand-white/10 hover:bg-brand-white/20 text-brand-white font-heading font-bold text-xs uppercase tracking-wider rounded-xl transition-colors"
          >
            <span>Contacter le Club</span>
            <ArrowRight size={14} />
          </Link>
        </div>
      </section>
    </div>
  );
}
