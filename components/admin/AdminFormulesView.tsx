"use client";

import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Search,
  CheckCircle2,
  Edit2,
  X,
  Loader2,
  ArrowLeft,
  Euro,
  AlertCircle,
  ToggleLeft,
  ToggleRight,
  Clock,
  Calendar,
  Tag,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Lock,
  Info,
  ListChecks,
  Hash,
} from "lucide-react";
import {
  ALLOWED_PRIVATE_SESSIONS_PER_PERIOD,
  isCreditPackPlan,
  type AdminPlanItem,
  type UpdatePlanPayload,
} from "@/lib/supabase/admin";
import {
  updatePlanServerAction,
  togglePlanStatusServerAction,
} from "@/app/(admin)/admin/formules/actions";
import { cn } from "@/lib/utils";

interface AdminFormulesViewProps {
  initialPlans: AdminPlanItem[];
}

type CategoryFilter = "all" | "small_group" | "credit_pack" | "private" | "digital";

function sortPlansForDisplay(list: AdminPlanItem[]): AdminPlanItem[] {
  return [...list].sort((a, b) => {
    const orderDiff = (a.display_order ?? 0) - (b.display_order ?? 0);
    if (orderDiff !== 0) return orderDiff;
    return a.name.localeCompare(b.name, "fr");
  });
}

function getPlanCategory(plan: AdminPlanItem): Exclude<CategoryFilter, "all"> {
  if (isCreditPackPlan(plan)) return "credit_pack";
  if (plan.is_digital_plan && plan.tier === "premium_digital") return "digital";
  if (plan.type === "private") return "private";
  return "small_group";
}

function isProtectedLegacyKidBoxing(plan: Pick<AdminPlanItem, "code">): boolean {
  const code = (plan.code || "").trim().toLowerCase();
  return code === "kid_boxing_season" || code === "kid_boxing";
}

export default function AdminFormulesView({
  initialPlans,
}: AdminFormulesViewProps) {
  const router = useRouter();

  const [plans, setPlans] = useState<AdminPlanItem[]>(() =>
    sortPlansForDisplay(initialPlans)
  );
  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "active" | "inactive"
  >("active");

  // Feedback global (toggle rapide)
  const [togglingPlanId, setTogglingPlanId] = useState<string | null>(null);
  const [pageBanner, setPageBanner] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // État Modale Édition
  const [editingPlan, setEditingPlan] = useState<AdminPlanItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editPriceEuros, setEditPriceEuros] = useState<string>("");
  const [editCommitment, setEditCommitment] = useState<
    "monthly" | "annual" | "once"
  >("annual");
  const [editPrivateSessions, setEditPrivateSessions] = useState<number | null>(
    null
  );
  const [editDescription, setEditDescription] = useState("");
  const [editBadgeText, setEditBadgeText] = useState("");
  const [editDisplayOrder, setEditDisplayOrder] = useState<string>("0");
  const [editFeatures, setEditFeatures] = useState<string[]>([]);
  const [newFeatureText, setNewFeatureText] = useState("");
  const [editIsActive, setEditIsActive] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalSuccess, setModalSuccess] = useState<string | null>(null);

  // KPIs
  const stats = useMemo(() => {
    const total = plans.length;
    const active = plans.filter((p) => p.is_active).length;
    const inactive = plans.filter((p) => !p.is_active).length;
    const activeSmallGroup = plans.filter(
      (p) => p.is_active && getPlanCategory(p) === "small_group"
    ).length;
    const activeCreditPacks = plans.filter(
      (p) => p.is_active && getPlanCategory(p) === "credit_pack"
    ).length;
    const activePrivate = plans.filter(
      (p) => p.is_active && getPlanCategory(p) === "private"
    ).length;
    const hasDigital = plans.some((p) => getPlanCategory(p) === "digital");

    return {
      total,
      active,
      inactive,
      activeSmallGroup,
      activeCreditPacks,
      activePrivate,
      hasDigital,
    };
  }, [plans]);

  // Filtrage
  const filteredPlans = useMemo(() => {
    return plans.filter((p) => {
      // Catégorie
      if (categoryFilter !== "all" && getPlanCategory(p) !== categoryFilter) {
        return false;
      }

      // Statut
      if (statusFilter === "active" && !p.is_active) return false;
      if (statusFilter === "inactive" && p.is_active) return false;

      // Recherche
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchesName = p.name.toLowerCase().includes(q);
        const matchesCode = (p.code || "").toLowerCase().includes(q);
        const matchesType = p.type.toLowerCase().includes(q);
        const matchesDesc = (p.description || "").toLowerCase().includes(q);
        const matchesBadge = (p.badge_text || "").toLowerCase().includes(q);
        if (
          !matchesName &&
          !matchesCode &&
          !matchesType &&
          !matchesDesc &&
          !matchesBadge
        ) {
          return false;
        }
      }

      return true;
    });
  }, [plans, categoryFilter, statusFilter, searchTerm]);

  // Ouvrir la modale d'édition
  const openEditModal = (plan: AdminPlanItem) => {
    if (isProtectedLegacyKidBoxing(plan)) {
      setPageBanner({
        type: "error",
        message:
          "La ligne historique Kid Boxing (kid_boxing_season) est protégée. Les tarifs officiels (350 € Enfant seul / 499 € Parent + Enfants) sont gérés par le module dédié /admin/kid-boxing.",
      });
      return;
    }
    const isPack = isCreditPackPlan(plan);
    setEditingPlan(plan);
    setEditName(plan.name);
    setEditPriceEuros((plan.price_cents / 100).toString());
    if (isPack) {
      setEditCommitment("once");
    } else {
      setEditCommitment(plan.commitment === "monthly" ? "monthly" : "annual");
    }
    setEditPrivateSessions(
      plan.type === "private" ? (plan.private_sessions_per_period ?? 12) : null
    );
    setEditDescription(plan.description || "");
    setEditBadgeText(plan.badge_text || "");
    setEditDisplayOrder(String(plan.display_order ?? 0));
    setEditFeatures([...(plan.features || [])]);
    setNewFeatureText("");
    setEditIsActive(plan.is_active);
    setModalError(null);
    setModalSuccess(null);
  };

  // Gestion des avantages (features JSONB string[])
  const handleAddFeature = () => {
    const trimmed = newFeatureText.trim();
    if (!trimmed) return;
    if (editFeatures.length >= 25) {
      setModalError("Une formule ne peut pas contenir plus de 25 avantages.");
      return;
    }
    setEditFeatures((prev) => [...prev, trimmed]);
    setNewFeatureText("");
    setModalError(null);
  };

  const handleUpdateFeature = (index: number, value: string) => {
    setEditFeatures((prev) => prev.map((item, i) => (i === index ? value : item)));
  };

  const handleMoveFeature = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= editFeatures.length) return;
    setEditFeatures((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return next;
    });
  };

  const handleRemoveFeature = (index: number) => {
    setEditFeatures((prev) => prev.filter((_, i) => i !== index));
  };

  // Bascule rapide Actif <-> Inactif
  const handleToggleStatus = async (plan: AdminPlanItem) => {
    if (togglingPlanId) return;
    if (isProtectedLegacyKidBoxing(plan)) {
      setPageBanner({
        type: "error",
        message:
          "La ligne historique Kid Boxing (kid_boxing_season) est protégée et ne peut pas être modifiée depuis /admin/formules.",
      });
      return;
    }
    const targetStatus = !plan.is_active;
    setTogglingPlanId(plan.id);
    setPageBanner(null);

    const res = await togglePlanStatusServerAction(plan.id, targetStatus);
    setTogglingPlanId(null);

    if (res.success) {
      setPlans((prev) =>
        prev.map((item) =>
          item.id === plan.id ? { ...item, is_active: targetStatus } : item
        )
      );
      setPageBanner({
        type: "success",
        message: `La formule « ${plan.name} » est désormais ${
          targetStatus ? "active" : "inactive"
        }.`,
      });
      router.refresh();
    } else {
      setPageBanner({
        type: "error",
        message:
          res.error || "Erreur lors du changement de statut de la formule.",
      });
    }
  };

  // Soumission Modification
  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan) return;

    setIsSubmitting(true);
    setModalError(null);
    setModalSuccess(null);

    const trimmedName = editName.trim();
    if (trimmedName.length < 2) {
      setModalError("Le nom de la formule doit contenir au moins 2 caractères.");
      setIsSubmitting(false);
      return;
    }

    const priceNum = Number.parseFloat(editPriceEuros.replace(",", "."));
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      setModalError(
        "Veuillez renseigner un tarif valide (supérieur ou égal à 0)."
      );
      setIsSubmitting(false);
      return;
    }

    const priceCents = Math.round(priceNum * 100);

    const parsedOrder = Number(editDisplayOrder);
    if (
      !Number.isInteger(parsedOrder) ||
      parsedOrder < 0 ||
      parsedOrder > 9999
    ) {
      setModalError(
        "L'ordre d'affichage doit être un nombre entier compris entre 0 et 9999."
      );
      setIsSubmitting(false);
      return;
    }

    let privateSessions: number | null = null;
    if (editingPlan.type === "private") {
      if (
        editPrivateSessions === null ||
        !(ALLOWED_PRIVATE_SESSIONS_PER_PERIOD as readonly number[]).includes(
          editPrivateSessions
        )
      ) {
        setModalError(
          "Pour une formule de cours individuel, le nombre de séances doit être de 8 ou 12."
        );
        setIsSubmitting(false);
        return;
      }
      privateSessions = editPrivateSessions;
    }

    const isPack = isCreditPackPlan(editingPlan);
    const effectiveCommitment: "monthly" | "annual" | null = isPack
      ? ((editingPlan.commitment as "monthly" | "annual" | null) ?? null)
      : editCommitment === "monthly"
      ? "monthly"
      : "annual";

    const pendingDraft = newFeatureText.trim();
    const cleanedFeatures = [
      ...editFeatures.map((f) => f.trim()).filter((f) => f.length > 0),
      ...(pendingDraft ? [pendingDraft] : []),
    ];

    const normalizedDescription = editDescription.trim() || null;
    const normalizedBadge = editBadgeText.trim() || null;

    const payload: UpdatePlanPayload = {
      name: trimmedName,
      price_cents: priceCents,
      ...(isPack ? {} : { commitment: effectiveCommitment ?? "annual" }),
      private_sessions_per_period: privateSessions,
      description: normalizedDescription,
      badge_text: normalizedBadge,
      display_order: parsedOrder,
      features: cleanedFeatures,
      is_active: editIsActive,
    };

    const res = await updatePlanServerAction(editingPlan.id, payload);

    if (!res.success) {
      setModalError(
        res.error || "Erreur lors de la modification de la formule."
      );
      setIsSubmitting(false);
      return;
    }

    // Mise à jour de l'état local (trié selon display_order)
    setPlans((prev) =>
      sortPlansForDisplay(
        prev.map((p) =>
          p.id === editingPlan.id
            ? {
                ...p,
                name: trimmedName,
                price_cents: priceCents,
                commitment: effectiveCommitment,
                private_sessions_per_period: privateSessions,
                description: normalizedDescription,
                badge_text: normalizedBadge,
                display_order: parsedOrder,
                features: cleanedFeatures,
                is_active: editIsActive,
              }
            : p
        )
      )
    );

    setModalSuccess("Formule mise à jour avec succès !");
    setPageBanner({
      type: "success",
      message: `La formule « ${trimmedName} » a bien été enregistrée.`,
    });
    setIsSubmitting(false);

    setTimeout(() => {
      setEditingPlan(null);
      router.refresh();
    }, 600);
  };

  // Helpers de rendu (sans horaires codés en dur : les créneaux proviennent du planning admin)
  const getSlotDetails = (plan: AdminPlanItem) => {
    switch (plan.code) {
      case "adult_essential":
        return {
          badge: "3 séances / semaine",
          slots: [
            "1 discipline au choix — créneaux gérés dynamiquement dans /admin/planning",
          ],
          configurable: true,
        };
      case "adult_all_access":
        return {
          badge: "Accès illimité",
          slots: [
            "Tous les cours adultes actifs du planning administrateur",
          ],
          configurable: false,
        };
      case "lady_striking_annual":
        return {
          badge: "100% Féminin · 3 séances / sem.",
          slots: [
            "Créneaux Lady Striking gérés dynamiquement dans /admin/planning",
          ],
          configurable: true,
        };
      case "kid_boxing_season":
        return {
          badge: "Saison Kid Boxing",
          slots: [
            "Créneaux Kid Boxing gérés dynamiquement dans /admin/planning",
          ],
          configurable: true,
        };
      case "priv_monthly_12":
      case "priv_annual_12":
      case "priv_monthly_8":
      case "priv_annual_8":
        return {
          badge: `${plan.private_sessions_per_period ?? 12} séances / mois (50 min)`,
          slots: [
            "Séances en petit effectif (4 à 6 pratiquants) avec suivi individualisé + Accès complet Cours Adultes",
          ],
          configurable: false,
        };
      default:
        return null;
    }
  };

  const renderTypeBadge = (plan: AdminPlanItem) => {
    if (isCreditPackPlan(plan)) {
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
          Pack de crédits
        </span>
      );
    }
    if (plan.is_digital_plan && plan.tier === "premium_digital") {
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
          Offre Digitale
        </span>
      );
    }
    if (plan.code === "lady_striking_annual") {
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-pink-500/15 text-pink-300 border border-pink-500/30">
          100% Féminin
        </span>
      );
    }
    if (plan.code === "kid_boxing_season") {
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/30">
          Enfants
        </span>
      );
    }
    switch (plan.type) {
      case "small_group":
        return (
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-brand-blue/15 text-brand-blue border border-brand-blue/30">
            Cours Adulte
          </span>
        );
      case "private":
        return (
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-400 border border-amber-500/30">
            Cours Individuel
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-brand-white/10 text-brand-white/70">
            {plan.type}
          </span>
        );
    }
  };

  const renderCommitmentBadge = (plan: AdminPlanItem) => {
    if (isCreditPackPlan(plan) || plan.commitment === "once") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider bg-teal-500/15 text-teal-300 border border-teal-500/30">
          <Lock size={10} /> Achat unique
        </span>
      );
    }
    if (plan.code === "kid_boxing_season") {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
          Saison scolaire
        </span>
      );
    }
    if (plan.commitment === "annual") {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider bg-purple-500/15 text-purple-300 border border-purple-500/30">
          Annuel
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider bg-sky-500/15 text-sky-300 border border-sky-500/30">
        Mensuel
      </span>
    );
  };

  const getPriceSuffix = (plan: AdminPlanItem): string => {
    if (isCreditPackPlan(plan) || plan.commitment === "once") return "/ pack";
    if (plan.code === "kid_boxing_season") return "/ saison";
    if (plan.type === "private" || plan.commitment === "monthly") return "/ mois";
    return "/ saison";
  };

  const editingIsCreditPack = editingPlan ? isCreditPackPlan(editingPlan) : false;

  return (
    <div className="space-y-6 sm:space-y-8 font-sans">
      {/* HEADER */}
      <div className="border-b border-brand-white/10 pb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-heading font-black uppercase tracking-wider text-brand-white">
            Catalogue des <span className="text-brand-blue">Formules</span>
          </h1>
          <p className="text-xs text-brand-white/60 mt-1">
            Gestion des tarifs, descriptions, badges, avantages, ordres
            d&apos;affichage et statuts de Striking Camp
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-brand-white/5 hover:bg-brand-white/10 text-brand-white text-xs font-semibold rounded-xl uppercase tracking-wider border border-brand-white/10 transition-colors"
          >
            <ArrowLeft size={14} /> Dashboard
          </Link>
          <Link
            href="/admin/planning"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-brand-white/5 hover:bg-brand-white/10 text-brand-white text-xs font-semibold rounded-xl uppercase tracking-wider border border-brand-white/10 transition-colors"
          >
            <Calendar size={14} /> Planning Hebdo
          </Link>
          <Link
            href="/admin/abonnements"
            className="inline-flex items-center px-3.5 py-2 bg-brand-blue/15 hover:bg-brand-blue/25 text-brand-blue text-xs font-semibold rounded-xl uppercase tracking-wider border border-brand-blue/30 transition-colors"
          >
            Abonnements membres
          </Link>
        </div>
      </div>

      {/* BANNIÈRE FEEDBACK GLOBAL */}
      {pageBanner && (
        <div
          className={cn(
            "p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3",
            pageBanner.type === "success"
              ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-300"
              : "bg-red-500/10 border-red-500/25 text-red-300"
          )}
        >
          <div className="flex items-center gap-2">
            {pageBanner.type === "success" ? (
              <CheckCircle2 size={15} className="shrink-0" />
            ) : (
              <AlertCircle size={15} className="shrink-0" />
            )}
            <span>{pageBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setPageBanner(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
            aria-label="Fermer le message"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* KPI STATS CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        {/* Formules Actives */}
        <button
          type="button"
          onClick={() => setStatusFilter("active")}
          className={cn(
            "text-left bg-[#0f172a]/90 border rounded-2xl p-4 sm:p-5 flex flex-col justify-between relative overflow-hidden shadow-lg shadow-black/20 cursor-pointer transition-all",
            statusFilter === "active"
              ? "border-emerald-500/50 ring-1 ring-emerald-500/30"
              : "border-emerald-500/20 hover:border-emerald-500/40"
          )}
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400/80">
            Catalogue Actif
          </span>
          <div className="mt-3">
            <span className="text-2xl sm:text-3xl font-heading font-black text-emerald-400">
              {stats.active}
            </span>
            <span className="text-[11px] text-brand-white/50 block mt-0.5">
              Sur {stats.total} formule{stats.total > 1 ? "s" : ""} au total
            </span>
          </div>
        </button>

        {/* Formules Inactives */}
        <button
          type="button"
          onClick={() => setStatusFilter("inactive")}
          className={cn(
            "text-left bg-[#0f172a]/90 border rounded-2xl p-4 sm:p-5 flex flex-col justify-between relative overflow-hidden shadow-lg shadow-black/20 cursor-pointer transition-all",
            statusFilter === "inactive"
              ? "border-brand-white/40 ring-1 ring-brand-white/20"
              : "border-brand-white/10 hover:border-brand-white/20"
          )}
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-brand-white/50">
            Formules Archivées
          </span>
          <div className="mt-3">
            <span className="text-2xl sm:text-3xl font-heading font-black text-brand-white/70">
              {stats.inactive}
            </span>
            <span className="text-[11px] text-brand-white/50 block mt-0.5">
              Historique préservé
            </span>
          </div>
        </button>

        {/* Cours Adultes & Packs */}
        <div className="bg-[#0f172a]/90 border border-brand-blue/20 rounded-2xl p-4 sm:p-5 flex flex-col justify-between relative overflow-hidden shadow-lg shadow-black/20">
          <span className="text-[11px] font-bold uppercase tracking-wider text-brand-blue">
            Adultes &amp; Packs Actifs
          </span>
          <div className="mt-3">
            <span className="text-2xl sm:text-3xl font-heading font-black text-brand-blue">
              {stats.activeSmallGroup + stats.activeCreditPacks}
            </span>
            <span className="text-[11px] text-brand-white/50 block mt-0.5">
              {stats.activeSmallGroup} abonnement
              {stats.activeSmallGroup > 1 ? "s" : ""} · {stats.activeCreditPacks}{" "}
              pack{stats.activeCreditPacks > 1 ? "s" : ""}
            </span>
          </div>
        </div>

        {/* Cours Individuels */}
        <div className="bg-[#0f172a]/90 border border-amber-500/20 rounded-2xl p-4 sm:p-5 flex flex-col justify-between relative overflow-hidden shadow-lg shadow-black/20">
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
            Cours Individuels
          </span>
          <div className="mt-3">
            <span className="text-2xl sm:text-3xl font-heading font-black text-amber-400">
              {stats.activePrivate}
            </span>
            <span className="text-[11px] text-brand-white/50 block mt-0.5">
              8 ou 12 séances / mois
            </span>
          </div>
        </div>
      </div>

      {/* NOTE PÉRIMÈTRE COMMERCIAL */}
      <div className="bg-[#0f172a]/70 border border-brand-blue/20 rounded-2xl px-4 py-3 flex items-start gap-3">
        <Info size={16} className="text-brand-blue shrink-0 mt-0.5" />
        <p className="text-xs text-brand-white/70 leading-relaxed">
          Les modifications enregistrées ici mettent directement à jour le
          catalogue <code className="text-brand-white/90">public.plans</code> et
          actualisent automatiquement <code className="text-brand-white/90">/tarifs</code>,{" "}
          <code className="text-brand-white/90">/cours-decouverte</code> et{" "}
          <code className="text-brand-white/90">/membre/adhesion</code>. Les
          éléments hors catalogue (inscriptions{" "}
          <Link
            href="/admin/kid-boxing"
            className="text-brand-blue hover:underline font-semibold"
          >
            Kid Boxing
          </Link>
          , frais de dossier 60 € (formules annuelles uniquement, aucun frais sur
          les formules mensuelles sans engagement), tarifs des séances d&apos;essai et
          quotas de crédits des packs) restent protégés par leurs modules dédiés.
        </p>
      </div>

      {/* FILTRES ET RECHERCHE */}
      <div className="bg-[#0f172a]/80 border border-brand-white/10 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Onglets Statut */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setStatusFilter("active")}
              className={cn(
                "px-3.5 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer",
                statusFilter === "active"
                  ? "bg-emerald-500 text-brand-black shadow-md shadow-emerald-500/20 font-black"
                  : "bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
              )}
            >
              Catalogue Actif ({stats.active})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("inactive")}
              className={cn(
                "px-3.5 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer",
                statusFilter === "inactive"
                  ? "bg-brand-white/30 text-brand-white shadow-md font-black"
                  : "bg-brand-white/5 text-brand-white/60 hover:text-brand-white hover:bg-brand-white/10"
              )}
            >
              Archivées ({stats.inactive})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("all")}
              className={cn(
                "px-3.5 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer",
                statusFilter === "all"
                  ? "bg-brand-white text-brand-black shadow-md shadow-brand-white/10 font-black"
                  : "bg-brand-white/5 text-brand-white/40 hover:text-brand-white hover:bg-brand-white/10"
              )}
            >
              Toutes ({stats.total})
            </button>
          </div>

          {/* Filtres Catégorie */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCategoryFilter("all")}
              className={cn(
                "px-2.5 py-1 rounded-lg text-[11px] font-semibold uppercase tracking-wider transition-all cursor-pointer",
                categoryFilter === "all"
                  ? "bg-brand-white/20 text-brand-white"
                  : "text-brand-white/40 hover:text-brand-white"
              )}
            >
              Tous types
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter("small_group")}
              className={cn(
                "px-2.5 py-1 rounded-lg text-[11px] font-semibold uppercase tracking-wider transition-all cursor-pointer",
                categoryFilter === "small_group"
                  ? "bg-brand-blue/20 text-brand-blue"
                  : "text-brand-white/40 hover:text-brand-blue"
              )}
            >
              Adultes &amp; Spécifiques
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter("credit_pack")}
              className={cn(
                "px-2.5 py-1 rounded-lg text-[11px] font-semibold uppercase tracking-wider transition-all cursor-pointer",
                categoryFilter === "credit_pack"
                  ? "bg-cyan-500/20 text-cyan-300"
                  : "text-brand-white/40 hover:text-cyan-300"
              )}
            >
              Packs de crédits
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter("private")}
              className={cn(
                "px-2.5 py-1 rounded-lg text-[11px] font-semibold uppercase tracking-wider transition-all cursor-pointer",
                categoryFilter === "private"
                  ? "bg-amber-500/20 text-amber-400"
                  : "text-brand-white/40 hover:text-amber-400"
              )}
            >
              Privés
            </button>
            {stats.hasDigital && (
              <button
                type="button"
                onClick={() => setCategoryFilter("digital")}
                className={cn(
                  "px-2.5 py-1 rounded-lg text-[11px] font-semibold uppercase tracking-wider transition-all cursor-pointer",
                  categoryFilter === "digital"
                    ? "bg-indigo-500/20 text-indigo-300"
                    : "text-brand-white/40 hover:text-indigo-300"
                )}
              >
                Digital
              </button>
            )}
          </div>
        </div>

        {/* Barre de recherche */}
        <div className="pt-2 border-t border-brand-white/5">
          <div className="relative">
            <Search
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-white/40"
            />
            <input
              type="text"
              placeholder="Rechercher par nom, code, badge ou description..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-[#020617] border border-brand-white/10 rounded-xl pl-10 pr-9 py-2 text-xs font-medium text-brand-white placeholder:text-brand-white/30 focus:border-brand-blue outline-none transition-colors"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-brand-white/40 hover:text-brand-white cursor-pointer"
                aria-label="Effacer la recherche"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* LISTE DES FORMULES */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-bold uppercase tracking-wider text-brand-white/50">
            {filteredPlans.length} formule{filteredPlans.length > 1 ? "s" : ""}{" "}
            affichée{filteredPlans.length > 1 ? "s" : ""}
          </span>
          <span className="text-[11px] text-brand-white/40">
            Triées par ordre d&apos;affichage croissant
          </span>
        </div>

        {filteredPlans.length === 0 ? (
          <div className="bg-[#0f172a]/60 border border-brand-white/10 border-dashed rounded-2xl p-12 text-center space-y-3">
            <p className="text-sm font-semibold text-brand-white/70">
              Aucune formule ne correspond à vos critères de recherche.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchTerm("");
                setCategoryFilter("all");
                setStatusFilter("all");
              }}
              className="text-xs font-bold text-brand-blue hover:underline uppercase tracking-wider cursor-pointer"
            >
              Réinitialiser les filtres
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredPlans.map((plan) => {
              const priceEuros = (plan.price_cents / 100).toLocaleString(
                "fr-FR",
                {
                  minimumFractionDigits: 0,
                  maximumFractionDigits: 2,
                }
              );

              const periodSuffix = getPriceSuffix(plan);
              const slotInfo = getSlotDetails(plan);
              const features = plan.features || [];
              const isToggling = togglingPlanId === plan.id;
              const isProtectedKid = isProtectedLegacyKidBoxing(plan);

              return (
                <div
                  key={plan.id}
                  className={cn(
                    "bg-[#0f172a] border rounded-2xl p-5 sm:p-6 transition-all relative overflow-hidden flex flex-col justify-between gap-4 shadow-lg shadow-black/20",
                    isProtectedKid
                      ? "border-amber-500/35 bg-[#0f172a]/90"
                      : plan.is_active
                      ? "border-brand-white/10 hover:border-brand-blue/40"
                      : "border-brand-white/5 opacity-65 bg-[#0f172a]/50"
                  )}
                >
                  {/* Top Section */}
                  <div>
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-heading font-black text-lg text-brand-white uppercase tracking-wider">
                            {plan.name}
                          </h3>
                          {isProtectedKid && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/35">
                              <Lock size={10} />
                              Ligne historique protégée
                            </span>
                          )}
                          {plan.badge_text && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-brand-blue/20 text-brand-blue border border-brand-blue/35">
                              <Tag size={10} />
                              {plan.badge_text}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2.5 flex-wrap text-[11px] font-mono text-brand-white/40">
                          {plan.code && <span>Code : {plan.code}</span>}
                          <span className="inline-flex items-center gap-0.5 text-brand-white/50">
                            <Hash size={10} />
                            Ordre {plan.display_order ?? 0}
                          </span>
                          {plan.tier && (
                            <span className="text-brand-white/35">
                              Tier : {plan.tier}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Statut Toggle Switch (verrouillé pour la ligne historique Kid Boxing) */}
                      {isProtectedKid ? (
                        <div
                          title="Ligne historique protégée — statut non modifiable ici"
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0"
                        >
                          <Lock size={11} />
                          <span>Protégée</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(plan)}
                          disabled={isToggling}
                          title={
                            plan.is_active
                              ? "Désactiver la formule"
                              : "Activer la formule"
                          }
                          className="cursor-pointer transition-transform hover:scale-105 shrink-0 disabled:opacity-50"
                        >
                          {isToggling ? (
                            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-brand-white/10 text-brand-white/60 border border-brand-white/15">
                              <Loader2 size={12} className="animate-spin" />
                              <span>Maj...</span>
                            </div>
                          ) : plan.is_active ? (
                            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                              <ToggleRight size={14} className="text-emerald-400" />
                              <span>Active</span>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-brand-white/10 text-brand-white/40 border border-brand-white/10">
                              <ToggleLeft size={14} className="text-brand-white/40" />
                              <span>Inactive</span>
                            </div>
                          )}
                        </button>
                      )}
                    </div>

                    {/* Avertissement explicite pour la ligne historique kid_boxing_season */}
                    {isProtectedKid && (
                      <div className="mt-3 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1.5 text-xs text-amber-100">
                        <p className="font-bold flex items-center gap-1.5 text-amber-300">
                          <AlertCircle size={14} className="shrink-0" />
                          Tarifs officiels gérés par le module Kid Boxing
                        </p>
                        <p className="text-[11px] text-amber-100/85 leading-relaxed">
                          Cette ligne historique (<code className="font-mono">kid_boxing_season</code>) est conservée pour la compatibilité base de données et n&apos;est pas affichée au public. Tarifs publics en vigueur :{" "}
                          <strong className="text-white">350 € / saison (Enfant seul)</strong> et{" "}
                          <strong className="text-white">499 € / saison (Parent + Enfants)</strong>.
                        </p>
                      </div>
                    )}

                    {/* Badges Type & Engagement */}
                    <div className="flex items-center gap-2 flex-wrap mt-3">
                      {renderTypeBadge(plan)}
                      {renderCommitmentBadge(plan)}
                      {plan.type === "private" && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          {plan.private_sessions_per_period ?? 12} séances privées
                        </span>
                      )}
                    </div>

                    {/* Description commerciale */}
                    {plan.description && (
                      <p className="mt-3 text-xs text-brand-white/70 leading-relaxed line-clamp-3">
                        {plan.description}
                      </p>
                    )}

                    {/* Avantages / Features */}
                    {features.length > 0 && (
                      <div className="mt-3.5 p-3 bg-[#020617]/80 border border-brand-white/10 rounded-xl space-y-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-brand-white/50 flex items-center gap-1.5">
                          <ListChecks size={12} className="text-brand-blue" />
                          Avantages inclus ({features.length})
                        </span>
                        <ul className="space-y-1">
                          {features.slice(0, 4).map((feat, idx) => (
                            <li
                              key={`${plan.id}-feat-${idx}`}
                              className="text-xs text-brand-white/75 flex items-start gap-1.5"
                            >
                              <span className="text-brand-blue mt-0.5">•</span>
                              <span className="line-clamp-1">{feat}</span>
                            </li>
                          ))}
                        </ul>
                        {features.length > 4 && (
                          <span className="text-[11px] text-brand-white/45 block pt-0.5">
                            + {features.length - 4} autre
                            {features.length - 4 > 1 ? "s" : ""} avantage
                            {features.length - 4 > 1 ? "s" : ""}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Créneaux autorisés & configuration */}
                    {slotInfo && (
                      <div className="mt-3.5 p-3 bg-[#020617] border border-brand-white/10 rounded-xl space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-brand-blue flex items-center gap-1.5">
                            <Clock size={12} /> {slotInfo.badge}
                          </span>
                          {slotInfo.configurable && (
                            <Link
                              href="/admin/planning"
                              className="text-[10px] text-brand-white/50 hover:text-brand-blue underline transition-colors"
                            >
                              Gérer au planning
                            </Link>
                          )}
                        </div>
                        <div className="space-y-0.5">
                          {slotInfo.slots.map((s, idx) => (
                            <p
                              key={idx}
                              className="text-xs text-brand-white/70 font-medium"
                            >
                              • {s}
                            </p>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Bottom: Price + Actions */}
                  <div className="pt-4 border-t border-brand-white/10 flex items-center justify-between gap-3">
                    <div>
                      <span className="text-[10px] uppercase font-bold text-brand-white/40 block">
                        {isProtectedKid ? "Tarif historique (non public)" : "Tarif officiel"}
                      </span>
                      <div className="flex items-baseline gap-1">
                        <span
                          className={cn(
                            "text-2xl sm:text-3xl font-heading font-black",
                            isProtectedKid ? "text-brand-white/50 line-through" : "text-brand-white"
                          )}
                        >
                          {priceEuros} €
                        </span>
                        <span className="text-xs font-semibold text-brand-white/50">
                          {periodSuffix}
                        </span>
                      </div>
                    </div>

                    {isProtectedKid ? (
                      <Link
                        href="/admin/kid-boxing"
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 text-xs font-bold rounded-xl uppercase tracking-wider transition-colors"
                      >
                        <Lock size={13} /> Module Kid Boxing
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openEditModal(plan)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-blue hover:bg-brand-blue-hover text-brand-black text-xs font-bold rounded-xl uppercase tracking-wider transition-colors cursor-pointer shadow-md shadow-brand-blue/20"
                      >
                        <Edit2 size={13} /> Modifier
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* MODALE DE MODIFICATION D'UNE FORMULE */}
      {editingPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-brand-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-[#0f172a] border border-brand-white/15 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl shadow-black/80">
            {/* Header Modale */}
            <div className="px-5 sm:px-6 py-4 border-b border-brand-white/10 flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-heading font-black text-lg uppercase tracking-wider text-brand-white">
                  Modifier la formule
                </h3>
                <div className="flex items-center gap-2 flex-wrap text-xs text-brand-white/50 mt-0.5 font-mono">
                  <span>Code : {editingPlan.code || editingPlan.id}</span>
                  {editingPlan.tier && <span>· Tier : {editingPlan.tier}</span>}
                  <span>· Type : {editingPlan.type}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                disabled={isSubmitting}
                className="text-brand-white/40 hover:text-brand-white transition-colors cursor-pointer"
                aria-label="Fermer la modale"
              >
                <X size={20} />
              </button>
            </div>

            {/* Formulaire scrollable */}
            <form
              onSubmit={handleEditSubmit}
              className="flex flex-col flex-1 min-h-0"
            >
              <div className="p-5 sm:p-6 space-y-6 overflow-y-auto flex-1">
                {modalError && (
                  <div className="p-3.5 bg-red-500/10 border border-red-500/25 rounded-xl text-red-300 text-xs font-semibold flex items-center gap-2">
                    <AlertCircle size={15} className="shrink-0" />
                    <span>{modalError}</span>
                  </div>
                )}

                {modalSuccess && (
                  <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/25 rounded-xl text-emerald-300 text-xs font-semibold flex items-center gap-2">
                    <CheckCircle2 size={15} className="shrink-0" />
                    <span>{modalSuccess}</span>
                  </div>
                )}

                {/* SECTION 1 : IDENTITÉ COMMERCIALE */}
                <div className="space-y-4">
                  <h4 className="text-[11px] font-black uppercase tracking-widest text-brand-blue">
                    1. Identité &amp; présentation commerciale
                  </h4>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-brand-white/70">
                      Nom affiché de la formule{" "}
                      <span className="text-brand-blue">*</span>
                    </label>
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      required
                      maxLength={120}
                      placeholder="Ex: Essentiel"
                      className="w-full bg-[#020617] border border-brand-white/15 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-semibold text-brand-white focus:border-brand-blue outline-none transition-colors"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-brand-white/70">
                        Badge commercial (optionnel)
                      </label>
                      <div className="relative">
                        <Tag
                          size={14}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-white/40"
                        />
                        <input
                          type="text"
                          value={editBadgeText}
                          onChange={(e) => setEditBadgeText(e.target.value)}
                          maxLength={80}
                          placeholder="Ex: Populaire, Meilleure offre..."
                          className="w-full bg-[#020617] border border-brand-white/15 rounded-xl pl-9 pr-4 py-2.5 text-xs sm:text-sm font-medium text-brand-white placeholder:text-brand-white/30 focus:border-brand-blue outline-none transition-colors"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-brand-white/70">
                        Ordre d&apos;affichage{" "}
                        <span className="text-brand-blue">*</span>
                      </label>
                      <div className="relative">
                        <Hash
                          size={14}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-white/40"
                        />
                        <input
                          type="number"
                          step="1"
                          min="0"
                          max="9999"
                          value={editDisplayOrder}
                          onChange={(e) => setEditDisplayOrder(e.target.value)}
                          required
                          className="w-full bg-[#020617] border border-brand-white/15 rounded-xl pl-9 pr-4 py-2.5 text-xs sm:text-sm font-semibold text-brand-white focus:border-brand-blue outline-none transition-colors"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-brand-white/70">
                      Description de la formule (optionnel)
                    </label>
                    <textarea
                      rows={3}
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      maxLength={1000}
                      placeholder="Décrivez brièvement le contenu et le public visé par cette formule..."
                      className="w-full bg-[#020617] border border-brand-white/15 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-medium text-brand-white placeholder:text-brand-white/30 focus:border-brand-blue outline-none transition-colors resize-y"
                    />
                  </div>
                </div>

                {/* SECTION 2 : TARIFICATION & ENGAGEMENT */}
                <div className="space-y-4 pt-4 border-t border-brand-white/10">
                  <h4 className="text-[11px] font-black uppercase tracking-widest text-brand-blue">
                    2. Tarification &amp; paramètres
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Tarif */}
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-brand-white/70">
                        Tarif (€) <span className="text-brand-blue">*</span>
                      </label>
                      <div className="relative">
                        <Euro
                          size={15}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-white/40"
                        />
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={editPriceEuros}
                          onChange={(e) => setEditPriceEuros(e.target.value)}
                          required
                          placeholder="Ex: 499"
                          className="w-full bg-[#020617] border border-brand-white/15 rounded-xl pl-9 pr-4 py-2.5 text-xs sm:text-sm font-semibold text-brand-white focus:border-brand-blue outline-none transition-colors"
                        />
                      </div>
                    </div>

                    {/* Engagement */}
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-brand-white/70">
                        Type d&apos;engagement{" "}
                        <span className="text-brand-blue">*</span>
                      </label>
                      {editingIsCreditPack ? (
                        <div className="w-full bg-[#020617]/80 border border-teal-500/30 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-teal-300 flex items-center gap-2">
                          <Lock size={14} className="shrink-0" />
                          <span>Achat unique — protégé</span>
                        </div>
                      ) : (
                        <select
                          value={editCommitment}
                          onChange={(e) =>
                            setEditCommitment(
                              e.target.value as "monthly" | "annual"
                            )
                          }
                          className="w-full bg-[#020617] border border-brand-white/15 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-brand-white focus:border-brand-blue outline-none cursor-pointer"
                        >
                          <option value="annual">Annuel / Saison</option>
                          <option value="monthly">
                            Mensuel (Sans engagement)
                          </option>
                        </select>
                      )}
                    </div>
                  </div>

                  {editingIsCreditPack && (
                    <p className="text-[11px] text-teal-300/80 bg-teal-500/10 border border-teal-500/20 rounded-xl px-3.5 py-2">
                      Ce pack de crédits conserve automatiquement son code (
                      <code>{editingPlan.code}</code>), son tier (
                      <code>{editingPlan.tier || "credit_pack"}</code>) et son
                      statut d&apos;achat unique tel qu&apos;enregistré en base.
                    </p>
                  )}

                  {/* Séances privées (uniquement si type === 'private') */}
                  {editingPlan.type === "private" && (
                    <div className="space-y-1.5 bg-amber-500/10 border border-amber-500/20 rounded-xl p-3.5">
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-amber-400">
                        Séances individuelles par période{" "}
                        <span className="text-brand-blue">*</span>
                      </label>
                      <select
                        value={editPrivateSessions ?? 12}
                        onChange={(e) =>
                          setEditPrivateSessions(
                            Number.parseInt(e.target.value, 10)
                          )
                        }
                        className="w-full bg-[#020617] border border-amber-500/30 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-brand-white focus:border-amber-400 outline-none cursor-pointer"
                      >
                        <option value={12}>
                          12 séances individuelles / mois
                        </option>
                        <option value={8}>
                          8 séances individuelles / mois
                        </option>
                      </select>
                      <span className="text-[11px] text-amber-300/75 block mt-1">
                        Valeurs autorisées par le règlement du club : 8 ou 12
                        séances par période.
                      </span>
                    </div>
                  )}
                </div>

                {/* SECTION 3 : AVANTAGES & FONCTIONNALITÉS (FEATURES) */}
                <div className="space-y-3 pt-4 border-t border-brand-white/10">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[11px] font-black uppercase tracking-widest text-brand-blue">
                      3. Avantages &amp; fonctionnalités incluses
                    </h4>
                    <span className="text-[11px] text-brand-white/45">
                      {editFeatures.length} / 25
                    </span>
                  </div>

                  {editFeatures.length === 0 ? (
                    <div className="p-3 bg-[#020617]/70 border border-brand-white/10 border-dashed rounded-xl text-xs text-brand-white/45 text-center">
                      Aucun avantage renseigné pour cette formule.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {editFeatures.map((feat, idx) => (
                        <div
                          key={`edit-feat-${idx}`}
                          className="flex items-center gap-1.5"
                        >
                          <input
                            type="text"
                            value={feat}
                            onChange={(e) =>
                              handleUpdateFeature(idx, e.target.value)
                            }
                            maxLength={200}
                            placeholder="Texte de l'avantage"
                            className="flex-1 bg-[#020617] border border-brand-white/15 rounded-xl px-3 py-2 text-xs font-medium text-brand-white focus:border-brand-blue outline-none transition-colors"
                          />
                          <button
                            type="button"
                            onClick={() => handleMoveFeature(idx, -1)}
                            disabled={idx === 0}
                            title="Monter"
                            aria-label="Monter cet avantage"
                            className="p-2 rounded-lg bg-brand-white/5 hover:bg-brand-white/15 text-brand-white/70 hover:text-brand-white disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer transition-colors"
                          >
                            <ArrowUp size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveFeature(idx, 1)}
                            disabled={idx === editFeatures.length - 1}
                            title="Descendre"
                            aria-label="Descendre cet avantage"
                            className="p-2 rounded-lg bg-brand-white/5 hover:bg-brand-white/15 text-brand-white/70 hover:text-brand-white disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer transition-colors"
                          >
                            <ArrowDown size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveFeature(idx)}
                            title="Supprimer"
                            aria-label="Supprimer cet avantage"
                            className="p-2 rounded-lg bg-red-500/10 hover:bg-red-500/25 text-red-400 cursor-pointer transition-colors"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Ajouter un nouvel avantage */}
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={newFeatureText}
                      onChange={(e) => setNewFeatureText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddFeature();
                        }
                      }}
                      maxLength={200}
                      placeholder="Ajouter un avantage (ex: Accès illimité aux cours collectifs)..."
                      className="flex-1 bg-[#020617] border border-brand-white/15 rounded-xl px-3.5 py-2 text-xs font-medium text-brand-white placeholder:text-brand-white/30 focus:border-brand-blue outline-none transition-colors"
                    />
                    <button
                      type="button"
                      onClick={handleAddFeature}
                      disabled={!newFeatureText.trim()}
                      className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-brand-blue/20 hover:bg-brand-blue/30 text-brand-blue text-xs font-bold uppercase tracking-wider border border-brand-blue/35 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                    >
                      <Plus size={14} /> Ajouter
                    </button>
                  </div>
                </div>

                {/* SECTION 4 : STATUT */}
                <div className="pt-4 border-t border-brand-white/10">
                  <div className="flex items-center justify-between bg-[#020617] border border-brand-white/10 rounded-xl p-3.5">
                    <div>
                      <span className="text-xs font-bold text-brand-white block">
                        Statut de la formule
                      </span>
                      <span className="text-[11px] text-brand-white/50">
                        {editIsActive
                          ? "La formule est active et proposée aux membres."
                          : "La formule est masquée et archivée."}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setEditIsActive(!editIsActive)}
                      className="cursor-pointer transition-transform hover:scale-105"
                    >
                      {editIsActive ? (
                        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-400 border border-emerald-500/40">
                          <ToggleRight size={16} /> Active
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider bg-brand-white/10 text-brand-white/40 border border-brand-white/10">
                          <ToggleLeft size={16} /> Inactive
                        </div>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Footer Actions sticky */}
              <div className="px-5 sm:px-6 py-4 border-t border-brand-white/10 bg-[#0b1222] flex items-center justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditingPlan(null)}
                  disabled={isSubmitting}
                  className="px-4 py-2.5 rounded-xl border border-brand-white/10 text-brand-white/70 hover:text-brand-white text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-blue hover:bg-brand-blue-hover text-brand-black text-xs font-black uppercase tracking-wider transition-colors cursor-pointer shadow-lg shadow-brand-blue/20 disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      <span>Enregistrement...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={14} />
                      <span>Enregistrer</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
