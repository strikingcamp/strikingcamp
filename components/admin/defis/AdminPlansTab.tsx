"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import {
  Edit2,
  CheckCircle,
  X,
  AlertCircle,
  RefreshCw,
  ExternalLink,
  Lock,
} from "lucide-react";
import {
  getAdminPlansAction,
  updateAdminPlanAction,
} from "@/app/(admin)/admin/defis/actions";
import { PlanConfig, PlanEntitlements } from "@/lib/supabase/defis-platform";
import {
  getPlanPeriodSuffix,
  isLegacyKidBoxingPlan,
  isPublicCreditPack,
} from "@/lib/plans-public";

function getTierDisplayLabel(plan: PlanConfig): string {
  const tier = String(plan.tier || "").toLowerCase();
  if (tier === "premium_digital") return "Digital";
  if (tier === "premium_club") return "Club Physique";
  if (tier === "adult_monthly") return "Adulte Mensuel";
  if (tier === "credit_pack" || isPublicCreditPack(plan)) return "Pack Crédits";
  if (tier === "free") return "Gratuit";
  return plan.tier || "Formule";
}

function getCardPeriodSuffix(plan: PlanConfig): string {
  if (isLegacyKidBoxingPlan(plan)) return "/ saison";
  return getPlanPeriodSuffix({
    type: plan.type,
    commitment: plan.commitment,
    code: plan.code,
    tier: plan.tier,
  });
}

export default function AdminPlansTab() {
  const [plans, setPlans] = useState<PlanConfig[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [editingPlan, setEditingPlan] = useState<PlanConfig | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Entitlements form (seuls les droits numériques sont modifiables depuis /admin/defis)
  const [entitlements, setEntitlements] = useState<PlanEntitlements>({
    nutrition: true,
    food_log: true,
    recipes_all: true,
    digital_programs: true,
    kb_shred_digital: true,
    advanced_stats: true,
  });

  // Notification
  const [notification, setNotification] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const showNotification = (
    text: string,
    type: "success" | "error" = "success"
  ) => {
    setNotification({ text, type });
    setTimeout(() => setNotification(null), 4000);
  };

  const fetchPlans = React.useCallback(async () => {
    setIsLoading(true);
    const res = await getAdminPlansAction();
    if (res.success && res.data) {
      setPlans(res.data);
    } else {
      showNotification(
        res.error || "Erreur de chargement des formules.",
        "error"
      );
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    getAdminPlansAction().then((res) => {
      if (!active) return;
      if (res.success && res.data) {
        setPlans(res.data);
      } else {
        showNotification(
          res.error || "Erreur de chargement des formules.",
          "error"
        );
      }
      setIsLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const openEditModal = (p: PlanConfig) => {
    setEditingPlan(p);
    setEntitlements(
      p.entitlements || {
        nutrition: false,
        food_log: false,
        recipes_all: false,
        digital_programs: false,
        kb_shred_digital: false,
        advanced_stats: false,
      }
    );
    setIsModalOpen(true);
  };

  const handleSaveEntitlements = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan) return;

    setIsSubmitting(true);

    const res = await updateAdminPlanAction(editingPlan.id, {
      entitlements,
    });

    if (res.success) {
      showNotification("Droits numériques mis à jour avec succès !");
      setIsModalOpen(false);
      fetchPlans();
    } else {
      showNotification(res.error || "Erreur de mise à jour.", "error");
    }
    setIsSubmitting(false);
  };

  return (
    <div className="space-y-6">
      {/* Toast */}
      <AnimatePresence>
        {notification && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className={`fixed top-6 right-6 z-50 px-4 py-3 rounded-xl border flex items-center gap-2 shadow-2xl text-xs font-bold ${
              notification.type === "success"
                ? "bg-black border-[#5E4075] text-[#F8F9ED]"
                : "bg-black border-rose-500/50 text-rose-300"
            }`}
          >
            {notification.type === "success" ? (
              <CheckCircle size={16} />
            ) : (
              <AlertCircle size={16} />
            )}
            <span>{notification.text}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-heading font-black uppercase text-white tracking-wider">
            Droits Numériques &amp; Accès Premium
          </h2>
          <p className="text-xs sm:text-sm text-white/60">
            Configurez ici les droits numériques (Défis, Nutrition, Programmes)
            associés à chaque formule.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Link
            href="/admin/formules"
            className="px-4 py-2 rounded-xl bg-[#5E4075]/20 hover:bg-[#5E4075]/35 border border-[#5E4075]/50 text-[#F8F9ED] text-xs font-bold uppercase tracking-wider flex items-center gap-2 transition-colors"
          >
            <span>Gérer les tarifs (/admin/formules)</span>
            <ExternalLink size={13} />
          </Link>
          <button
            onClick={fetchPlans}
            disabled={isLoading}
            className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white text-xs font-bold uppercase tracking-wider flex items-center gap-2 transition-colors cursor-pointer"
          >
            <RefreshCw size={14} className={isLoading ? "animate-spin" : ""} />
            <span>Actualiser</span>
          </button>
        </div>
      </div>

      {/* Bandeau centralisation */}
      <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 flex items-start gap-3 text-xs text-white/75">
        <Lock size={15} className="text-[#F8F9ED] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          Les tarifs, engagements, tiers et statuts commerciaux sont désormais
          centralisés exclusivement dans{" "}
          <Link
            href="/admin/formules"
            className="text-[#F8F9ED] underline font-bold hover:text-white"
          >
            Formules &amp; Tarifs (/admin/formules)
          </Link>{" "}
          (et dans{" "}
          <Link
            href="/admin/kid-boxing"
            className="text-[#F8F9ED] underline font-bold hover:text-white"
          >
            /admin/kid-boxing
          </Link>{" "}
          pour le programme Kid Boxing). Cet écran gère uniquement les droits
          d&apos;accès numériques (<code className="font-mono">entitlements</code>).
        </p>
      </div>

      {/* Grid des Cartes d'Offres */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {isLoading ? (
          <div className="col-span-full p-12 text-center text-white/40 bg-black rounded-2xl border border-white/10">
            <RefreshCw
              size={24}
              className="animate-spin mx-auto mb-3 text-[#F8F9ED]"
            />
            <span>Chargement des offres...</span>
          </div>
        ) : (
          plans.map((p) => {
            const price = (p.price_cents / 100).toLocaleString("fr-FR", {
              minimumFractionDigits: 0,
              maximumFractionDigits: 2,
            });
            const periodSuffix = getCardPeriodSuffix(p);
            const isLegacyKid = isLegacyKidBoxingPlan(p);

            return (
              <div
                key={p.id}
                className="p-6 rounded-2xl bg-black border border-white/10 flex flex-col justify-between space-y-5 hover:border-[#5E4075] transition-all relative overflow-hidden"
              >
                {/* Badge */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {p.badge_text && (
                      <span className="px-2 py-0.5 rounded bg-white/10 border border-white/20 text-[#F8F9ED] text-[10px] font-bold uppercase tracking-wider">
                        {p.badge_text}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-white/5 text-white/70">
                      {getTierDisplayLabel(p)}
                    </span>
                  </div>

                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      p.is_active
                        ? "bg-[#5E4075]/20 text-[#F8F9ED]"
                        : "bg-white/5 text-white/40"
                    }`}
                  >
                    {p.is_active ? "Actif" : "Inactif"}
                  </span>
                </div>

                {/* Nom & Prix (lecture seule) */}
                <div className="space-y-1">
                  <h3 className="text-base font-heading font-black uppercase text-white tracking-wide">
                    {p.name}
                  </h3>
                  {isLegacyKid ? (
                    <p className="text-[11px] text-amber-300/90 font-semibold">
                      Ligne historique · Tarifs publics : 350 € (Enfant seul) /
                      499 € (Parent + Enfants)
                    </p>
                  ) : (
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-2xl font-heading font-black text-white">
                        {price} €
                      </span>
                      <span className="text-xs text-white/50">
                        {periodSuffix}
                      </span>
                    </div>
                  )}
                  {p.description && (
                    <p className="text-xs text-white/60 line-clamp-2">
                      {p.description}
                    </p>
                  )}
                </div>

                {/* Entitlements preview */}
                <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/5 space-y-2 text-xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#F8F9ED] flex items-center gap-1">
                    <span>Droits Numériques (Entitlements)</span>
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px] text-white/70">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={
                          p.entitlements?.nutrition
                            ? "text-[#F8F9ED] font-bold"
                            : "text-white/20"
                        }
                      >
                        {p.entitlements?.nutrition ? "✓" : "✗"}
                      </span>
                      <span>Nutrition</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={
                          p.entitlements?.food_log
                            ? "text-[#F8F9ED] font-bold"
                            : "text-white/20"
                        }
                      >
                        {p.entitlements?.food_log ? "✓" : "✗"}
                      </span>
                      <span>Journal Repas</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={
                          p.entitlements?.recipes_all
                            ? "text-[#F8F9ED] font-bold"
                            : "text-white/20"
                        }
                      >
                        {p.entitlements?.recipes_all ? "✓" : "✗"}
                      </span>
                      <span>Recettes All</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={
                          p.entitlements?.digital_programs
                            ? "text-[#F8F9ED] font-bold"
                            : "text-white/20"
                        }
                      >
                        {p.entitlements?.digital_programs ? "✓" : "✗"}
                      </span>
                      <span>Programmes</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={
                          p.entitlements?.kb_shred_digital
                            ? "text-[#F8F9ED] font-bold"
                            : "text-white/20"
                        }
                      >
                        {p.entitlements?.kb_shred_digital ? "✓" : "✗"}
                      </span>
                      <span>KB SHRED</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={
                          p.entitlements?.advanced_stats
                            ? "text-[#F8F9ED] font-bold"
                            : "text-white/20"
                        }
                      >
                        {p.entitlements?.advanced_stats ? "✓" : "✗"}
                      </span>
                      <span>Statistiques</span>
                    </div>
                  </div>
                </div>

                {/* Action button */}
                <button
                  type="button"
                  onClick={() => openEditModal(p)}
                  className="w-full py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Edit2 size={13} className="text-[#5E4075]" />
                  <span>Configurer les droits numériques</span>
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Modal Édition Droits Numériques uniquement */}
      <AnimatePresence>
        {isModalOpen && editingPlan && (
          <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-black border border-white/15 rounded-2xl w-full max-w-xl p-6 space-y-5 shadow-2xl text-xs text-white my-auto max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <div>
                  <h3 className="text-base font-heading font-black uppercase text-white">
                    Droits numériques : {editingPlan.name}
                  </h3>
                  <p className="text-[11px] text-white/50">
                    Code interne : {editingPlan.code || "N/A"} · Tarif géré dans
                    /admin/formules
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="text-white/60 hover:text-white cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSaveEntitlements} className="space-y-5">
                {/* Synthèse commerciale en lecture seule */}
                {isLegacyKidBoxingPlan(editingPlan) ? (
                  <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2 text-[11px] text-amber-100">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold uppercase tracking-wider text-amber-300 inline-flex items-center gap-1.5">
                        <Lock size={12} />
                        Ligne historique protégée ({editingPlan.code})
                      </span>
                      <Link
                        href="/admin/kid-boxing"
                        className="text-amber-200 hover:underline font-bold inline-flex items-center gap-1"
                      >
                        <span>Module Kid Boxing</span>
                        <ExternalLink size={11} />
                      </Link>
                    </div>
                    <p className="text-amber-100/85 leading-relaxed">
                      Cette ligne historique n&apos;est pas utilisée comme tarif
                      commercial public. Tarifs officiels Kid Boxing en vigueur :{" "}
                      <strong className="text-white">
                        Enfant seul : 350 € / saison
                      </strong>{" "}
                      et{" "}
                      <strong className="text-white">
                        Parent + Enfants : 499 € / saison
                      </strong>
                      .
                    </p>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/70">
                    <div>
                      <span className="text-white/45 uppercase font-bold block">
                        Tarif &amp; Tier (lecture seule)
                      </span>
                      <span className="text-white font-bold">
                        {(editingPlan.price_cents / 100).toLocaleString("fr-FR", {
                          minimumFractionDigits: 0,
                          maximumFractionDigits: 2,
                        })}{" "}
                        € {getCardPeriodSuffix(editingPlan)} ·{" "}
                        {getTierDisplayLabel(editingPlan)}
                      </span>
                    </div>
                    <Link
                      href="/admin/formules"
                      className="text-[#F8F9ED] hover:underline font-bold inline-flex items-center gap-1"
                    >
                      <span>Modifier le tarif</span>
                      <ExternalLink size={11} />
                    </Link>
                  </div>
                )}

                {/* Entitlements (Droits numériques) */}
                <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-3">
                  <div className="font-bold uppercase tracking-wider text-[#F8F9ED]">
                    Droits d&apos;accès Numériques (Entitlements)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={entitlements.nutrition}
                        onChange={(e) =>
                          setEntitlements({
                            ...entitlements,
                            nutrition: e.target.checked,
                          })
                        }
                        className="w-4 h-4 rounded text-[#5E4075]"
                      />
                      <span className="font-semibold text-white">
                        Moteur Nutrition
                      </span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={entitlements.food_log}
                        onChange={(e) =>
                          setEntitlements({
                            ...entitlements,
                            food_log: e.target.checked,
                          })
                        }
                        className="w-4 h-4 rounded text-[#5E4075]"
                      />
                      <span className="font-semibold text-white">
                        Journal Repas
                      </span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={entitlements.recipes_all}
                        onChange={(e) =>
                          setEntitlements({
                            ...entitlements,
                            recipes_all: e.target.checked,
                          })
                        }
                        className="w-4 h-4 rounded text-[#5E4075]"
                      />
                      <span className="font-semibold text-white">
                        Toutes Recettes
                      </span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={entitlements.digital_programs}
                        onChange={(e) =>
                          setEntitlements({
                            ...entitlements,
                            digital_programs: e.target.checked,
                          })
                        }
                        className="w-4 h-4 rounded text-[#5E4075]"
                      />
                      <span className="font-semibold text-white">
                        Programmes Maison/Salle
                      </span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={entitlements.kb_shred_digital}
                        onChange={(e) =>
                          setEntitlements({
                            ...entitlements,
                            kb_shred_digital: e.target.checked,
                          })
                        }
                        className="w-4 h-4 rounded text-[#5E4075]"
                      />
                      <span className="font-semibold text-white">
                        KB SHRED Digital
                      </span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={entitlements.advanced_stats}
                        onChange={(e) =>
                          setEntitlements({
                            ...entitlements,
                            advanced_stats: e.target.checked,
                          })
                        }
                        className="w-4 h-4 rounded text-[#5E4075]"
                      />
                      <span className="font-semibold text-white">
                        Stats &amp; Courbes
                      </span>
                    </label>
                  </div>
                </div>

                {/* Buttons */}
                <div className="flex items-center justify-end gap-3 pt-3 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-white font-bold cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-6 py-2 rounded-xl bg-[#5E4075] hover:bg-[#6f4d8b] text-white font-heading font-black uppercase tracking-wider cursor-pointer disabled:opacity-50"
                  >
                    {isSubmitting
                      ? "Sauvegarde..."
                      : "Enregistrer les droits"}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
