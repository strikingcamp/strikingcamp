"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  CreditCard,
  Eye,
  RefreshCw,
  Search,
  Users,
} from "lucide-react";
import { getAdminKidBoxingOverviewAction } from "@/app/(admin)/admin/kid-boxing/actions";
import {
  formatKidBoxingEuros,
  KID_BOXING_FORMULAS,
} from "@/lib/kid-boxing/pricing";
import {
  resolveKidBoxingSlotLabel,
  type DynamicKidBoxingSlot,
} from "@/lib/supabase/dynamic-schedule";
import type {
  AdminKidBoxingKpis,
  KidBoxingAgeSettings,
  KidBoxingRegistrationWithDetails,
} from "@/lib/kid-boxing/types";
import KidBoxingDetailModal from "./KidBoxingDetailModal";
import KidBoxingSettingsPanel from "./KidBoxingSettingsPanel";

interface AdminKidBoxingViewProps {
  initialRegistrations: KidBoxingRegistrationWithDetails[];
  initialKpis: AdminKidBoxingKpis;
  initialAgeSettings: KidBoxingAgeSettings;
  dynamicSlots?: DynamicKidBoxingSlot[];
  migrationMissing?: boolean;
  initialError?: string;
}

const REG_STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  pending_review: {
    label: "À valider",
    cls: "bg-brand-blue/15 text-brand-blue border-brand-blue/30",
  },
  approved: {
    label: "Approuvée",
    cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  },
  confirmed: {
    label: "Confirmée",
    cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  },
  rejected: {
    label: "Refusée",
    cls: "bg-red-500/15 text-red-300 border-red-500/30",
  },
  cancelled: {
    label: "Annulée",
    cls: "bg-slate-500/15 text-slate-400 border-slate-500/30",
  },
  pending_payment: {
    label: "En attente",
    cls: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  },
};

const PAY_STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  pending: { label: "En attente", cls: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  partially_paid: {
    label: "Partiel",
    cls: "bg-brand-blue/15 text-brand-blue border-brand-blue/30",
  },
  paid: { label: "Payé", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  failed: { label: "Échec", cls: "bg-red-500/15 text-red-300 border-red-500/30" },
  overdue: { label: "En retard", cls: "bg-orange-500/15 text-orange-300 border-orange-500/30" },
  cancelled: { label: "Annulé", cls: "bg-slate-500/15 text-slate-400 border-slate-500/30" },
};

export default function AdminKidBoxingView({
  initialRegistrations,
  initialKpis,
  initialAgeSettings,
  dynamicSlots = [],
  migrationMissing,
  initialError,
}: AdminKidBoxingViewProps) {
  const mercrediActiveSlot = dynamicSlots.find((s) => s.legacySlotCode === "mercredi_16h00");
  const samediActiveSlot = dynamicSlots.find((s) => s.legacySlotCode === "samedi_15h00");
  const mercrediSlotLabel = resolveKidBoxingSlotLabel("mercredi_16h00", dynamicSlots);
  const samediSlotLabel = resolveKidBoxingSlotLabel("samedi_15h00", dynamicSlots);
  const [registrations, setRegistrations] =
    useState<KidBoxingRegistrationWithDetails[]>(initialRegistrations);
  const [kpis, setKpis] = useState<AdminKidBoxingKpis>(initialKpis);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialError || null);

  // Filtres
  const [search, setSearch] = useState("");
  const [slotFilter, setSlotFilter] = useState("all");
  const [formulaFilter, setFormulaFilter] = useState("all");
  const [regStatusFilter, setRegStatusFilter] = useState("all");
  const [paymentFilter, setPaymentFilter] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const refreshData = async () => {
    setLoading(true);
    setErrorMsg(null);
    const res = await getAdminKidBoxingOverviewAction();
    setLoading(false);
    if (!res.success) {
      setErrorMsg(res.error || "Erreur d'actualisation.");
      return;
    }
    setRegistrations(res.registrations);
    setKpis(res.kpis);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return registrations.filter((reg) => {
      if (slotFilter !== "all" && reg.slot_code !== slotFilter) return false;
      if (formulaFilter !== "all" && reg.formula_code !== formulaFilter) return false;
      if (regStatusFilter !== "all" && reg.registration_status !== regStatusFilter) return false;
      if (paymentFilter !== "all" && reg.payment_status !== paymentFilter) return false;
      if (!q) return true;

      const haystack = [
        reg.reference,
        reg.guardian_first_name,
        reg.guardian_last_name,
        reg.guardian_email,
        reg.guardian_phone,
        ...reg.participants.map((p) => `${p.first_name} ${p.last_name}`),
      ]
        .join(" ")
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [registrations, search, slotFilter, formulaFilter, regStatusFilter, paymentFilter]);

  const selectedRegistration = useMemo(
    () => registrations.find((r) => r.id === selectedId) || null,
    [registrations, selectedId]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-widest text-brand-blue">
            Parent &amp; Kid Boxing · Saison 2026/2027
          </span>
          <h1 className="text-2xl sm:text-3xl font-heading font-black text-white uppercase mt-0.5">
            Gestion KID BOXING
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Suivi des inscriptions familiales, participants, créneaux, validation administrative et
            échéanciers manuels 1x / 2x / 3x.
          </p>
        </div>

        <button
          type="button"
          onClick={refreshData}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold uppercase tracking-wider text-white transition-colors"
        >
          <RefreshCw className={`w-4 h-4 text-brand-blue ${loading ? "animate-spin" : ""}`} />
          Actualiser
        </button>
      </div>

      {migrationMissing && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-4 text-xs text-amber-200 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-amber-100">Migrations SQL Kid Boxing en attente</p>
            <p className="mt-1 leading-relaxed">
              Appliquez les deux fichiers{" "}
              <code className="font-mono">20261226_kid_boxing_family_schema.sql</code> et{" "}
              <code className="font-mono">20261226_kid_boxing_family_rpcs.sql</code> dans Supabase
              SQL Editor pour activer les dossiers Kid Boxing en production.
            </p>
          </div>
        </div>
      )}

      {errorMsg && !migrationMissing && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-4 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      {/* Paramètres d'inscription (limites d'âge enfant dynamiques) */}
      <KidBoxingSettingsPanel initialSettings={initialAgeSettings} />

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-[#0c1322] border border-white/10 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Familles actives</span>
            <Users className="w-4 h-4 text-brand-blue" />
          </div>
          <p className="text-2xl font-heading font-black text-white mt-2">
            {kpis.activeFamilies}{" "}
            <span className="text-xs font-normal text-slate-400">
              / {kpis.totalFamilies} dossiers
            </span>
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            {kpis.totalParticipants} participants ({kpis.totalParents} parents · {kpis.totalChildren}{" "}
            enfants)
          </p>
        </div>

        <div className="rounded-2xl bg-[#0c1322] border border-white/10 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Répartition créneaux</span>
            <Calendar className="w-4 h-4 text-brand-blue" />
          </div>
          <p className="text-xs font-bold text-white mt-2">
            {mercrediSlotLabel} : <span className="text-brand-blue">{kpis.mercrediFamilies}</span>{" "}
            famille(s)
            {!mercrediActiveSlot && (
              <span className="ml-1.5 text-[10px] font-normal text-amber-300">(inactif)</span>
            )}
          </p>
          <p className="text-xs font-bold text-white mt-1">
            {samediSlotLabel} : <span className="text-brand-blue">{kpis.samediFamilies}</span>{" "}
            famille(s)
            {!samediActiveSlot && (
              <span className="ml-1.5 text-[10px] font-normal text-amber-300">(inactif)</span>
            )}
          </p>
        </div>

        <div className="rounded-2xl bg-[#0c1322] border border-white/10 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Encaissements saison</span>
            <CreditCard className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="text-2xl font-heading font-black text-emerald-300 mt-2">
            {formatKidBoxingEuros(kpis.totalPaidCents)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Restant dû :{" "}
            <strong className="text-amber-300">
              {formatKidBoxingEuros(kpis.totalRemainingCents)}
            </strong>{" "}
            / {formatKidBoxingEuros(kpis.totalExpectedCents)}
          </p>
        </div>

        <div className="rounded-2xl bg-[#0c1322] border border-white/10 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Validation &amp; Retards</span>
            <CheckCircle2 className="w-4 h-4 text-brand-blue" />
          </div>
          <p className="text-sm font-bold text-white mt-2">
            Dossiers à valider :{" "}
            <span className="text-brand-blue">{kpis.pendingReviewCount}</span>{" "}
            <span className="text-[11px] font-normal text-slate-400">
              ({kpis.approvedFamiliesCount} approuvés)
            </span>
          </p>
          <p className="text-sm font-bold text-white mt-1">
            Échéances en retard :{" "}
            <span
              className={
                kpis.failedOrOverdueInstallmentsCount > 0 ? "text-red-400" : "text-emerald-400"
              }
            >
              {kpis.failedOrOverdueInstallmentsCount}
            </span>
          </p>
        </div>
      </div>

      {/* Barre de recherche et filtres (statut dossier & statut paiement séparés) */}
      <div className="rounded-2xl bg-[#0c1322] border border-white/10 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="lg:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher réf. KB26, nom parent/enfant, e-mail..."
            className="w-full rounded-lg bg-[#070c16] border border-white/10 pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-brand-blue focus:outline-none"
          />
        </div>
        <select
          value={slotFilter}
          onChange={(e) => setSlotFilter(e.target.value)}
          className="rounded-lg bg-[#070c16] border border-white/10 px-3 py-2 text-xs text-white"
        >
          <option value="all">Tous les créneaux</option>
          <option value="mercredi_16h00">
            {mercrediSlotLabel}
            {!mercrediActiveSlot ? " (inactif)" : ""}
          </option>
          <option value="samedi_15h00">
            {samediSlotLabel}
            {!samediActiveSlot ? " (inactif)" : ""}
          </option>
        </select>
        <select
          value={formulaFilter}
          onChange={(e) => setFormulaFilter(e.target.value)}
          className="rounded-lg bg-[#070c16] border border-white/10 px-3 py-2 text-xs text-white"
        >
          <option value="all">Toutes les formules</option>
          <option value="parent_child">Parent + 1 enfant</option>
          <option value="child_only">Enfant seul</option>
          <option value="family_pack">Pack Famille</option>
        </select>
        <select
          value={regStatusFilter}
          onChange={(e) => setRegStatusFilter(e.target.value)}
          className="rounded-lg bg-[#070c16] border border-white/10 px-3 py-2 text-xs text-white"
        >
          <option value="all">Statut inscription</option>
          <option value="pending_review">À valider</option>
          <option value="approved">Approuvée</option>
          <option value="rejected">Refusée</option>
          <option value="cancelled">Annulée</option>
        </select>
        <select
          value={paymentFilter}
          onChange={(e) => setPaymentFilter(e.target.value)}
          className="rounded-lg bg-[#070c16] border border-white/10 px-3 py-2 text-xs text-white"
        >
          <option value="all">Statut paiement</option>
          <option value="pending">En attente</option>
          <option value="partially_paid">Partiellement payé</option>
          <option value="paid">Soldé / Payé</option>
          <option value="overdue">En retard</option>
          <option value="cancelled">Annulé</option>
        </select>
      </div>

      {/* Tableau des dossiers */}
      <div className="rounded-2xl bg-[#0c1322] border border-white/10 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#080d1a] text-[10px] uppercase tracking-wider text-slate-400 border-b border-white/10">
              <tr>
                <th className="px-4 py-3">Dossier &amp; Famille</th>
                <th className="px-4 py-3">Formule &amp; Créneau</th>
                <th className="px-4 py-3">Participants</th>
                <th className="px-4 py-3">Financier</th>
                <th className="px-4 py-3">Statuts</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    Aucune inscription Kid Boxing ne correspond aux critères sélectionnés.
                  </td>
                </tr>
              ) : (
                filtered.map((reg) => {
                  const regBadge =
                    REG_STATUS_BADGE[reg.registration_status] || REG_STATUS_BADGE.pending_review;
                  const payBadge =
                    PAY_STATUS_BADGE[reg.payment_status] || PAY_STATUS_BADGE.pending;
                  const remaining = Math.max(0, reg.total_amount_cents - reg.paid_amount_cents);

                  return (
                    <tr key={reg.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="px-4 py-3.5">
                        <p className="font-mono font-bold text-brand-blue">{reg.reference}</p>
                        <p className="text-white font-semibold">
                          {reg.guardian_first_name} {reg.guardian_last_name}
                        </p>
                        <p className="text-[11px] text-slate-400">{reg.guardian_email}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="text-white font-medium">
                          {KID_BOXING_FORMULAS[reg.formula_code].shortLabel}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {resolveKidBoxingSlotLabel(
                            reg.slot_code,
                            dynamicSlots,
                            reg.slot_label_snapshot
                          )}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-slate-200">
                        <p className="font-semibold">
                          {reg.parents_count}P + {reg.children_count}E
                        </p>
                        <p className="text-[11px] text-slate-400 truncate max-w-[180px]">
                          {reg.participants.map((p) => p.first_name).join(", ")}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-bold text-white">
                          {formatKidBoxingEuros(reg.paid_amount_cents)}{" "}
                          <span className="font-normal text-slate-400">
                            / {formatKidBoxingEuros(reg.total_amount_cents)}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {reg.installments_count}x · Reste {formatKidBoxingEuros(remaining)}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 space-y-1">
                        <div>
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${regBadge.cls}`}
                          >
                            Dossier : {regBadge.label}
                          </span>
                        </div>
                        <div>
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${payBadge.cls}`}
                          >
                            Paiement : {payBadge.label}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedId(reg.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-blue/15 text-brand-blue hover:bg-brand-blue hover:text-brand-black font-bold transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Gérer
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedRegistration && (
        <KidBoxingDetailModal
          registration={selectedRegistration}
          dynamicSlots={dynamicSlots}
          onClose={() => setSelectedId(null)}
          onUpdated={refreshData}
        />
      )}
    </div>
  );
}
