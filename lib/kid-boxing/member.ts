import { createAdminClient } from "@/lib/supabase/server";
import { getTodayParisIso, KID_BOXING_FORMULAS } from "./pricing";
import {
  extractKidBoxingDynamicSlots,
  fetchActiveScheduleTemplates,
  resolveKidBoxingSlotLabel,
} from "@/lib/supabase/dynamic-schedule";
import type {
  KidBoxingInstallmentRow,
  KidBoxingParticipantRow,
  KidBoxingRegistrationRow,
} from "./types";

export interface MemberKidBoxingOverdueAlert {
  registrationId: string;
  reference: string;
  formulaName: string;
  installmentId: string;
  installmentNumber: number;
  installmentsCount: number;
  dueDate: string; // YYYY-MM-DD
  installmentAmountCents: number;
  remainingAmountCents: number;
}

export interface MemberKidBoxingDossier {
  id: string;
  reference: string;
  season: string;
  formulaName: string;
  slotLabel: string;
  registrationStatus: string;
  paymentStatus: string;
  totalAmountCents: number;
  paidAmountCents: number;
  remainingAmountCents: number;
  installmentsCount: number;
  participants: Array<{ id: string; role: string; firstName: string; lastName: string }>;
  installments: Array<{
    id: string;
    installmentNumber: number;
    amountCents: number;
    dueDate: string;
    paidAt: string | null;
    status: string;
    paymentMethod: string | null;
    paymentReference: string | null;
  }>;
}

export interface MemberKidBoxingOverview {
  registrations: MemberKidBoxingDossier[];
  overdueAlerts: MemberKidBoxingOverdueAlert[];
}

/**
 * Charge côté serveur uniquement les dossiers KID BOXING appartenant au membre authentifié
 * (`user_id = userId` ou `guardian_email` identique à `userEmail`).
 * - N'expose JAMAIS aucun document d'une autre famille ni d'URL Storage.
 * - Détecte les retards UNIQUEMENT sur les dossiers approuvés (`approved` / `confirmed`).
 * - Les retards disparaissent automatiquement dès que les échéances sont réglées (`paid`).
 */
export async function getMemberKidBoxingOverview(
  userId: string,
  userEmail: string | null | undefined
): Promise<MemberKidBoxingOverview> {
  try {
    const supabase = createAdminClient();
    const cleanEmail = (userEmail || "").trim().toLowerCase();

    const orFilters = [`user_id.eq.${userId}`];
    if (cleanEmail) {
      orFilters.push(`guardian_email.eq.${cleanEmail}`);
    }

    const { data: regsData, error: regsErr } = await supabase
      .from("kid_boxing_registrations")
      .select(
        "id, reference, season, formula_code, slot_code, registration_status, payment_status, total_amount_cents, paid_amount_cents, installments_count, created_at"
      )
      .or(orFilters.join(","))
      .order("created_at", { ascending: false });

    if (regsErr || !regsData || regsData.length === 0) {
      return { registrations: [], overdueAlerts: [] };
    }

    const regs = regsData as Array<
      Pick<
        KidBoxingRegistrationRow,
        | "id"
        | "reference"
        | "season"
        | "formula_code"
        | "slot_code"
        | "registration_status"
        | "payment_status"
        | "total_amount_cents"
        | "paid_amount_cents"
        | "installments_count"
      >
    >;

    const regIds = regs.map((r) => r.id);
    const [{ data: partsData }, { data: instsData }, templatesRes] = await Promise.all([
      supabase
        .from("kid_boxing_participants")
        .select("id, registration_id, role, first_name, last_name")
        .in("registration_id", regIds)
        .order("role", { ascending: true }),
      supabase
        .from("kid_boxing_installments")
        .select(
          "id, registration_id, installment_number, amount_cents, due_date, paid_at, status, payment_method, payment_reference"
        )
        .in("registration_id", regIds)
        .order("installment_number", { ascending: true }),
      fetchActiveScheduleTemplates(supabase, { type: "small_group" }),
    ]);

    const dynamicSlots = templatesRes.ok
      ? extractKidBoxingDynamicSlots(templatesRes.templates)
      : [];

    const todayParis = getTodayParisIso();

    const partsByReg = new Map<string, KidBoxingParticipantRow[]>();
    for (const p of (partsData as KidBoxingParticipantRow[] | null) ?? []) {
      const list = partsByReg.get(p.registration_id) || [];
      list.push(p);
      partsByReg.set(p.registration_id, list);
    }

    const instsByReg = new Map<string, KidBoxingInstallmentRow[]>();
    for (const i of (instsData as KidBoxingInstallmentRow[] | null) ?? []) {
      const list = instsByReg.get(i.registration_id) || [];
      list.push(i);
      instsByReg.set(i.registration_id, list);
    }

    const overdueAlerts: MemberKidBoxingOverdueAlert[] = [];
    const registrations: MemberKidBoxingDossier[] = regs.map((reg) => {
      const isApproved =
        reg.registration_status === "approved" || reg.registration_status === "confirmed";
      const remainingAmountCents = Math.max(0, reg.total_amount_cents - reg.paid_amount_cents);
      const formulaName = KID_BOXING_FORMULAS[reg.formula_code]?.name || reg.formula_code;
      const slotLabel = resolveKidBoxingSlotLabel(reg.slot_code, dynamicSlots);

      const rawInsts = instsByReg.get(reg.id) || [];
      const installments = rawInsts.map((inst) => {
        // RÈGLE STRICTE : seul un dossier APPROUVÉ peut présenter un retard de paiement
        const isOverdue =
          isApproved &&
          (inst.status === "overdue" ||
            (inst.status === "pending" && inst.due_date < todayParis));

        const effectiveStatus = isOverdue
          ? "overdue"
          : !isApproved && inst.status === "overdue"
            ? "pending"
            : inst.status;

        if (isOverdue) {
          overdueAlerts.push({
            registrationId: reg.id,
            reference: reg.reference,
            formulaName,
            installmentId: inst.id,
            installmentNumber: inst.installment_number,
            installmentsCount: reg.installments_count,
            dueDate: inst.due_date,
            installmentAmountCents: inst.amount_cents,
            remainingAmountCents,
          });
        }

        return {
          id: inst.id,
          installmentNumber: inst.installment_number,
          amountCents: inst.amount_cents,
          dueDate: inst.due_date,
          paidAt: inst.paid_at,
          status: effectiveStatus,
          paymentMethod: inst.payment_method,
          paymentReference: inst.payment_reference,
        };
      });

      const hasOverdue = installments.some((i) => i.status === "overdue");
      const effectivePaymentStatus =
        isApproved && hasOverdue && reg.payment_status !== "paid"
          ? "overdue"
          : !isApproved && reg.payment_status === "overdue"
            ? reg.paid_amount_cents > 0
              ? "partially_paid"
              : "pending"
            : reg.payment_status;

      return {
        id: reg.id,
        reference: reg.reference,
        season: reg.season,
        formulaName,
        slotLabel,
        registrationStatus: reg.registration_status,
        paymentStatus: effectivePaymentStatus,
        totalAmountCents: reg.total_amount_cents,
        paidAmountCents: reg.paid_amount_cents,
        remainingAmountCents,
        installmentsCount: reg.installments_count,
        participants: (partsByReg.get(reg.id) || []).map((p) => ({
          id: p.id,
          role: p.role,
          firstName: p.first_name,
          lastName: p.last_name,
        })),
        installments,
      };
    });

    return { registrations, overdueAlerts };
  } catch (err) {
    console.error("[MemberKidBoxing] Erreur chargement dossiers :", err);
    return { registrations: [], overdueAlerts: [] };
  }
}
