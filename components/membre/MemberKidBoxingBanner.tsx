import { AlertTriangle, Calendar, CheckCircle2, Clock, CreditCard, Users } from "lucide-react";
import { formatKidBoxingEuros } from "@/lib/kid-boxing/pricing";
import type {
  MemberKidBoxingDossier,
  MemberKidBoxingOverdueAlert,
} from "@/lib/kid-boxing/member";

function formatDateFr(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const dt = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
  if (Number.isNaN(dt.getTime())) return isoDate;
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(dt);
}

/**
 * Alerte rouge globale affichée dans l'espace membre lorsqu'au moins une échéance
 * d'une inscription KID BOXING approuvée est en retard.
 * Disparaît automatiquement dès que le compte est à jour.
 */
export function MemberKidBoxingOverdueBanner({
  overdueAlerts,
}: {
  overdueAlerts: MemberKidBoxingOverdueAlert[];
}) {
  if (!overdueAlerts || overdueAlerts.length === 0) {
    return null;
  }

  return (
    <div
      role="alert"
      className="max-w-4xl mx-auto px-4 sm:px-6 mb-4"
    >
      <div className="rounded-2xl bg-red-600/15 border-2 border-red-500/70 p-4 sm:p-5 shadow-lg shadow-red-950/40 space-y-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-red-500/20 border border-red-400/40 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5 text-red-400" />
          </div>
          <div className="space-y-1 flex-1">
            <h2 className="text-sm sm:text-base font-heading font-black uppercase tracking-wider text-red-300">
              RETARD DE PAIEMENT
            </h2>
            <p className="text-xs text-red-100/90 leading-relaxed">
              Une ou plusieurs échéances de votre dossier KID BOXING ont dépassé leur date limite.
              Merci de régulariser auprès du club (espèces, virement ou chèque — 06 14 95 88 49).
            </p>
          </div>
        </div>

        <div className="space-y-2">
          {overdueAlerts.map((alert) => (
            <div
              key={alert.installmentId}
              className="rounded-xl bg-[#070c16]/80 border border-red-500/35 px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3"
            >
              <div className="space-y-0.5">
                <p className="font-bold text-white">
                  Échéance {alert.installmentNumber}/{alert.installmentsCount} —{" "}
                  <span className="font-mono text-red-300">{alert.reference}</span> (
                  {alert.formulaName})
                </p>
                <p className="text-red-200/90">
                  Date limite dépassée :{" "}
                  <strong className="text-white">{formatDateFr(alert.dueDate)}</strong>
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm font-heading font-black text-red-300">
                  Échéance : {formatKidBoxingEuros(alert.installmentAmountCents)}
                </p>
                <p className="text-[11px] text-red-100/80">
                  Montant restant à régler :{" "}
                  <strong className="text-white">
                    {formatKidBoxingEuros(alert.remainingAmountCents)}
                  </strong>
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const REG_STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  pending_review: {
    label: "En attente de validation",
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
    cls: "bg-slate-500/15 text-slate-300 border-slate-500/30",
  },
};

const INST_BADGE: Record<string, { label: string; cls: string }> = {
  paid: { label: "Payé", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  pending: { label: "En attente", cls: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  overdue: { label: "En retard", cls: "bg-red-500/15 text-red-300 border-red-500/40" },
  failed: { label: "Échec", cls: "bg-red-500/15 text-red-300 border-red-500/40" },
  cancelled: { label: "Annulé", cls: "bg-slate-500/15 text-slate-300 border-slate-500/30" },
};

/**
 * Récapitulatif des dossiers familiaux KID BOXING dans l'accueil membre (/membre).
 * Masqué automatiquement si le membre n'a aucun dossier Kid Boxing.
 */
export function MemberKidBoxingSummaryCard({
  registrations,
}: {
  registrations: MemberKidBoxingDossier[];
}) {
  if (!registrations || registrations.length === 0) {
    return null;
  }

  return (
    <section className="max-w-4xl mx-auto px-4 sm:px-6 pb-8 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-widest text-brand-blue">
            Inscription familiale
          </span>
          <h2 className="text-lg font-heading font-black uppercase text-white">
            KID BOXING — Parent &amp; Kid Boxing
          </h2>
        </div>
      </div>

      <div className="space-y-4">
        {registrations.map((reg) => {
          const statusUi =
            REG_STATUS_LABELS[reg.registrationStatus] || REG_STATUS_LABELS.pending_review;
          const isApproved =
            reg.registrationStatus === "approved" || reg.registrationStatus === "confirmed";

          return (
            <div
              key={reg.id}
              className="rounded-2xl bg-[#0c1322] border border-white/10 p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-brand-blue">
                      {reg.reference}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold uppercase ${statusUi.cls}`}
                    >
                      {statusUi.label}
                    </span>
                  </div>
                  <h3 className="text-base font-heading font-bold text-white uppercase">
                    {reg.formulaName} · Saison {reg.season}
                  </h3>
                  <p className="text-xs text-slate-400 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-brand-blue" />
                    {reg.slotLabel}
                  </p>
                </div>

                <div className="text-right text-xs">
                  <p className="text-slate-400">Réglé / Total</p>
                  <p className="text-base font-heading font-black text-white">
                    <span className="text-emerald-300">
                      {formatKidBoxingEuros(reg.paidAmountCents)}
                    </span>{" "}
                    / {formatKidBoxingEuros(reg.totalAmountCents)}
                  </p>
                  {reg.remainingAmountCents > 0 && (
                    <p className="text-[11px] text-amber-300">
                      Reste à régler : {formatKidBoxingEuros(reg.remainingAmountCents)}
                    </p>
                  )}
                </div>
              </div>

              {/* Participants */}
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                <Users className="w-3.5 h-3.5 text-brand-blue" />
                {reg.participants.map((p) => (
                  <span
                    key={p.id}
                    className="px-2.5 py-1 rounded-lg bg-[#070c16] border border-white/10"
                  >
                    {p.firstName} {p.lastName}{" "}
                    <span className="text-slate-400">
                      ({p.role === "parent" ? "Parent" : "Enfant"})
                    </span>
                  </span>
                ))}
              </div>

              {/* Échéancier */}
              <div className="space-y-2 border-t border-white/10 pt-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-brand-blue" />
                  Échéancier ({reg.installmentsCount}x)
                  {!isApproved && (
                    <span className="font-normal normal-case text-slate-500">
                      — dates définitives fixées à l&apos;approbation du dossier
                    </span>
                  )}
                </p>
                <div className="space-y-1.5">
                  {reg.installments.map((inst) => {
                    const badge = INST_BADGE[inst.status] || INST_BADGE.pending;
                    return (
                      <div
                        key={inst.id}
                        className="rounded-lg bg-[#070c16] border border-white/10 px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2">
                          {inst.status === "paid" ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : inst.status === "overdue" ? (
                            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                          ) : (
                            <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                          )}
                          <div>
                            <span className="font-semibold text-white">
                              Échéance {inst.installmentNumber}/{reg.installmentsCount}
                            </span>
                            <span className="text-slate-400 ml-2">
                              {isApproved
                                ? `Date limite : ${formatDateFr(inst.dueDate)}`
                                : inst.installmentNumber === 1
                                  ? "À l'approbation"
                                  : `+${inst.installmentNumber - 1} mois après approbation`}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <span className="font-bold text-white">
                            {formatKidBoxingEuros(inst.amountCents)}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
