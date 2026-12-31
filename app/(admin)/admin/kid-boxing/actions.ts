"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { addCalendarMonthsIso, getTodayParisIso } from "@/lib/kid-boxing/pricing";
import { getKidBoxingAgeSettingsServer } from "@/lib/kid-boxing/settings";
import {
  sendKidBoxingPaymentConfirmedEmail,
  sendKidBoxingStatusUpdateEmail,
} from "@/lib/kid-boxing/email";
import { isValidUuid } from "@/lib/kid-boxing/validation";
import type {
  AdminKidBoxingKpis,
  KidBoxingAgeSettings,
  KidBoxingHistoryRow,
  KidBoxingInstallmentRow,
  KidBoxingManualPaymentMethod,
  KidBoxingParticipantRow,
  KidBoxingRegistrationRow,
  KidBoxingRegistrationStatus,
  KidBoxingRegistrationWithDetails,
} from "@/lib/kid-boxing/types";

interface VerifiedAdmin {
  id: string;
  email: string;
}

async function requireVerifiedAdmin(): Promise<VerifiedAdmin> {
  const sessionClient = await createClient();
  const {
    data: { user },
  } = await sessionClient.auth.getUser();

  if (!user) {
    throw new Error("UNAUTHORIZED: Authentification administrateur requise.");
  }

  const role = (user.app_metadata?.role || "").toUpperCase();
  if (role !== "ADMIN") {
    throw new Error("FORBIDDEN: Droits administrateur requis.");
  }

  return {
    id: user.id,
    email: user.email || "admin",
  };
}

export interface AdminKidBoxingOverviewResult {
  success: boolean;
  migrationMissing?: boolean;
  error?: string;
  registrations: KidBoxingRegistrationWithDetails[];
  kpis: AdminKidBoxingKpis;
}

const EMPTY_KPIS: AdminKidBoxingKpis = {
  totalFamilies: 0,
  activeFamilies: 0,
  pendingReviewCount: 0,
  approvedFamiliesCount: 0,
  totalParticipants: 0,
  totalParents: 0,
  totalChildren: 0,
  mercrediFamilies: 0,
  samediFamilies: 0,
  totalExpectedCents: 0,
  totalPaidCents: 0,
  totalRemainingCents: 0,
  failedOrOverdueInstallmentsCount: 0,
};

const STATUS_EMAIL_LABELS: Record<KidBoxingRegistrationStatus, string> = {
  pending_review: "Dossier en attente de validation",
  approved: "Inscription approuvée",
  confirmed: "Inscription confirmée",
  rejected: "Demande d'inscription non retenue",
  cancelled: "Dossier annulé",
  pending_payment: "Dossier en attente",
};

export async function getAdminKidBoxingOverviewAction(): Promise<AdminKidBoxingOverviewResult> {
  try {
    await requireVerifiedAdmin();
    const supabase = createAdminClient();

    const { data: regsData, error: regsErr } = await supabase
      .from("kid_boxing_registrations")
      .select("*")
      .order("created_at", { ascending: false });

    if (regsErr) {
      const msg = regsErr.message || "";
      if (msg.includes("does not exist") || regsErr.code === "42P01" || regsErr.code === "PGRST205") {
        return {
          success: false,
          migrationMissing: true,
          error:
            "Les tables Kid Boxing (20261226_kid_boxing_family_schema.sql et 20261226_kid_boxing_family_rpcs.sql) ne sont pas encore appliquées sur Supabase.",
          registrations: [],
          kpis: EMPTY_KPIS,
        };
      }
      console.error("[KidBoxingAdmin] Erreur lecture registrations :", regsErr.message);
      return {
        success: false,
        error: "Impossible de charger les inscriptions Kid Boxing pour le moment.",
        registrations: [],
        kpis: EMPTY_KPIS,
      };
    }

    const regs = (regsData as KidBoxingRegistrationRow[] | null) ?? [];
    if (regs.length === 0) {
      return {
        success: true,
        registrations: [],
        kpis: EMPTY_KPIS,
      };
    }

    const regIds = regs.map((r) => r.id);

    const [partsRes, instsRes, histRes] = await Promise.all([
      supabase
        .from("kid_boxing_participants")
        .select("*")
        .in("registration_id", regIds)
        .order("role", { ascending: true }),
      supabase
        .from("kid_boxing_installments")
        .select("*")
        .in("registration_id", regIds)
        .order("installment_number", { ascending: true }),
      supabase
        .from("kid_boxing_status_history")
        .select("*")
        .in("registration_id", regIds)
        .order("created_at", { ascending: false }),
    ]);

    const todayParis = getTodayParisIso();

    const partsByReg = new Map<string, KidBoxingParticipantRow[]>();
    for (const p of (partsRes.data as KidBoxingParticipantRow[] | null) ?? []) {
      const list = partsByReg.get(p.registration_id) || [];
      list.push(p);
      partsByReg.set(p.registration_id, list);
    }

    const approvedRegIds = new Set<string>(
      regs
        .filter((r) => r.registration_status === "approved" || r.registration_status === "confirmed")
        .map((r) => r.id)
    );

    const instsByReg = new Map<string, KidBoxingInstallmentRow[]>();
    for (const i of (instsRes.data as KidBoxingInstallmentRow[] | null) ?? []) {
      // RÈGLE STRICTE : seules les inscriptions APPROUVÉES peuvent être considérées en retard.
      // Un dossier en attente de validation (`pending_review`) ne génère JAMAIS `overdue`.
      const isApproved = approvedRegIds.has(i.registration_id);
      const effectiveStatus =
        isApproved && i.status === "pending" && i.due_date < todayParis
          ? "overdue"
          : !isApproved && i.status === "overdue"
            ? "pending"
            : i.status;
      const list = instsByReg.get(i.registration_id) || [];
      list.push({ ...i, status: effectiveStatus });
      instsByReg.set(i.registration_id, list);
    }

    const histByReg = new Map<string, KidBoxingHistoryRow[]>();
    for (const h of (histRes.data as KidBoxingHistoryRow[] | null) ?? []) {
      const list = histByReg.get(h.registration_id) || [];
      list.push(h);
      histByReg.set(h.registration_id, list);
    }

    const kpis: AdminKidBoxingKpis = { ...EMPTY_KPIS, totalFamilies: regs.length };

    const registrations: KidBoxingRegistrationWithDetails[] = regs.map((reg) => {
      const participants = partsByReg.get(reg.id) || [];
      const installments = instsByReg.get(reg.id) || [];
      const history = histByReg.get(reg.id) || [];

      const isClosed =
        reg.registration_status === "cancelled" || reg.registration_status === "rejected";

      if (reg.registration_status === "pending_review") {
        kpis.pendingReviewCount += 1;
      }
      if (
        reg.registration_status === "approved" ||
        reg.registration_status === "confirmed"
      ) {
        kpis.approvedFamiliesCount += 1;
      }

      if (!isClosed) {
        kpis.activeFamilies += 1;
        kpis.totalParents += reg.parents_count;
        kpis.totalChildren += reg.children_count;
        kpis.totalParticipants += reg.parents_count + reg.children_count;
        if (reg.slot_code === "mercredi_16h00") kpis.mercrediFamilies += 1;
        if (reg.slot_code === "samedi_15h00") kpis.samediFamilies += 1;
        kpis.totalExpectedCents += reg.total_amount_cents;
        kpis.totalPaidCents += reg.paid_amount_cents;
        kpis.totalRemainingCents += Math.max(0, reg.total_amount_cents - reg.paid_amount_cents);
      }

      for (const inst of installments) {
        if (!isClosed && (inst.status === "failed" || inst.status === "overdue")) {
          kpis.failedOrOverdueInstallmentsCount += 1;
        }
      }

      const isApproved = approvedRegIds.has(reg.id);
      const hasOverdueInst = isApproved && installments.some((i) => i.status === "overdue");
      const effectivePaymentStatus =
        !isClosed &&
        hasOverdueInst &&
        reg.payment_status !== "failed" &&
        reg.payment_status !== "paid"
          ? "overdue"
          : !isApproved && reg.payment_status === "overdue"
            ? reg.paid_amount_cents > 0
              ? "partially_paid"
              : "pending"
            : reg.payment_status;

      return {
        ...reg,
        payment_status: effectivePaymentStatus,
        participants,
        installments,
        history,
      };
    });

    return {
      success: true,
      registrations,
      kpis,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Erreur chargement administration Kid Boxing.",
      registrations: [],
      kpis: EMPTY_KPIS,
    };
  }
}

/**
 * Met à jour le statut d'inscription (validation administrative) sans jamais altérer
 * les paiements déjà encaissés :
 * - Accepter (`approved`) : cale les échéances sur la date d'approbation (J0, +1m, +2m)
 *   même si les paiements restent `pending`.
 * - Refuser (`rejected`) ou Annuler (`cancelled`) : annule uniquement les échéances non payées.
 */
export async function adminUpdateKidBoxingRegistrationStatusAction(params: {
  registrationId: string;
  nextStatus: KidBoxingRegistrationStatus;
  note: string;
  adminNotes?: string;
  notifyGuardian?: boolean;
}): Promise<{ success: boolean; emailSent?: boolean; error?: string }> {
  try {
    const admin = await requireVerifiedAdmin();
    if (!isValidUuid(params.registrationId)) {
      return { success: false, error: "Identifiant de dossier invalide." };
    }

    const allowedStatuses: KidBoxingRegistrationStatus[] = [
      "pending_review",
      "approved",
      "rejected",
      "cancelled",
      "pending_payment",
      "confirmed",
    ];
    if (!allowedStatuses.includes(params.nextStatus)) {
      return { success: false, error: "Statut de dossier invalide." };
    }

    const cleanNote = (params.note || "").trim();
    if (cleanNote.length < 3) {
      return {
        success: false,
        error: "Veuillez renseigner un motif ou une note d'au moins 3 caractères.",
      };
    }

    const supabase = createAdminClient();
    const { data: existing, error: fetchErr } = await supabase
      .from("kid_boxing_registrations")
      .select(
        "id, reference, registration_status, payment_status, paid_amount_cents, guardian_first_name, guardian_last_name, guardian_email"
      )
      .eq("id", params.registrationId)
      .maybeSingle();

    if (fetchErr || !existing) {
      return { success: false, error: "Dossier Kid Boxing introuvable." };
    }

    let alreadyApprovedNoOp = false;

    // Cas spécifique APPROBATION : machine à états stricte, idempotence & calage J0/+1m/+2m
    if (params.nextStatus === "approved") {
      const { data: approveRaw, error: approveErr } = await supabase.rpc(
        "approve_kid_boxing_registration",
        {
          p_registration_id: params.registrationId,
          p_actor_admin_id: admin.id,
          p_note: cleanNote,
          p_admin_notes: typeof params.adminNotes === "string" ? params.adminNotes : null,
        }
      );

      if (approveErr) {
        // Fallback sécurisé si la migration 20261227 n'est pas encore appliquée sur Supabase
        const isMissingRpc =
          approveErr.code === "PGRST202" ||
          (approveErr.message || "").includes("approve_kid_boxing_registration");
        if (!isMissingRpc) {
          console.error("[KidBoxingAdmin] Erreur RPC approve_kid_boxing_registration :", approveErr.message);
          return { success: false, error: "Impossible d'approuver ce dossier pour le moment." };
        }

        const currentStatus = String(existing.registration_status || "");
        if (currentStatus === "approved") {
          alreadyApprovedNoOp = true;
        } else if (currentStatus === "confirmed") {
          return {
            success: false,
            error: "Transition interdite : un dossier déjà confirmé ne peut pas repasser au statut approuvé.",
          };
        } else if (currentStatus === "rejected" || currentStatus === "cancelled") {
          return {
            success: false,
            error: "Transition interdite : impossible d'approuver un dossier refusé ou annulé.",
          };
        } else if (currentStatus !== "pending_review") {
          return {
            success: false,
            error: `Transition interdite : seul un dossier en attente de validation peut être approuvé (statut actuel : ${currentStatus}).`,
          };
        } else {
          const todayParis = getTodayParisIso();
          const updFallback: Record<string, unknown> = { registration_status: "approved" };
          if (typeof params.adminNotes === "string") {
            updFallback.admin_notes = params.adminNotes.trim() || null;
          }
          const { error: fbErr } = await supabase
            .from("kid_boxing_registrations")
            .update(updFallback)
            .eq("id", params.registrationId)
            .eq("registration_status", "pending_review");

          if (fbErr) {
            console.error("[KidBoxingAdmin] Erreur fallback approbation :", fbErr.message);
            return { success: false, error: "Impossible d'approuver ce dossier." };
          }

          // Recaler les échéances provisoires non payées sur J0, +1 mois, +2 mois depuis aujourd'hui
          const { data: unpaidInsts } = await supabase
            .from("kid_boxing_installments")
            .select("id, installment_number, status")
            .eq("registration_id", params.registrationId)
            .in("status", ["pending", "overdue"]);

          for (const inst of (unpaidInsts as Array<{ id: string; installment_number: number }> | null) ?? []) {
            const nextDue = addCalendarMonthsIso(todayParis, inst.installment_number - 1);
            await supabase
              .from("kid_boxing_installments")
              .update({ due_date: nextDue, status: "pending" })
              .eq("id", inst.id);
          }

          await supabase.from("kid_boxing_status_history").insert({
            registration_id: params.registrationId,
            event_type: "registration_approved",
            previous_status: "pending_review",
            new_status: "approved",
            actor_type: "admin",
            actor_id: admin.id,
            note: cleanNote,
            metadata: { admin_email: admin.email, approval_date: todayParis },
          });
        }
      } else {
        const approveRes = approveRaw as {
          success?: boolean;
          code?: string;
          already_approved?: boolean;
          message?: string;
        } | null;
        if (!approveRes?.success) {
          return {
            success: false,
            error: approveRes?.message || "Impossible d'approuver ce dossier.",
          };
        }
        if (approveRes.already_approved === true || approveRes.code === "ALREADY_APPROVED") {
          alreadyApprovedNoOp = true;
        }
      }

      // Idempotence stricte : un dossier déjà approuvé ne crée aucun doublon d'audit ni d'e-mail
      if (alreadyApprovedNoOp) {
        revalidatePath("/admin/kid-boxing");
        return { success: true, emailSent: false };
      }
    } else {
      const updatePayload: Record<string, unknown> = {
        registration_status: params.nextStatus,
      };
      if (typeof params.adminNotes === "string") {
        updatePayload.admin_notes = params.adminNotes.trim() || null;
      }

      const isClosing = params.nextStatus === "cancelled" || params.nextStatus === "rejected";
      if (isClosing) {
        updatePayload.cancelled_at = new Date().toISOString();
        updatePayload.cancellation_reason = cleanNote;
        // Ne passer payment_status à 'cancelled' que si aucun encaissement n'a été enregistré
        if (Number(existing.paid_amount_cents || 0) === 0) {
          updatePayload.payment_status = "cancelled";
        }
      }

      const { error: updErr } = await supabase
        .from("kid_boxing_registrations")
        .update(updatePayload)
        .eq("id", params.registrationId);

      if (updErr) {
        console.error("[KidBoxingAdmin] Erreur mise à jour statut :", updErr.message);
        return { success: false, error: "Impossible de mettre à jour le statut du dossier." };
      }

      if (isClosing) {
        await supabase
          .from("kid_boxing_installments")
          .update({ status: "cancelled" })
          .eq("registration_id", params.registrationId)
          .neq("status", "paid");
      }

      await supabase.from("kid_boxing_status_history").insert({
        registration_id: params.registrationId,
        event_type: "admin_status_updated",
        previous_status: existing.registration_status as string,
        new_status: params.nextStatus,
        actor_type: "admin",
        actor_id: admin.id,
        note: cleanNote,
        metadata: { admin_email: admin.email },
      });
    }

    await supabase.from("admin_audit_logs").insert({
      admin_id: admin.id,
      admin_email: admin.email,
      action: "kid_boxing_status_updated",
      category: "KID_BOXING",
      details: {
        target_table: "kid_boxing_registrations",
        target_id: params.registrationId,
        reference: existing.reference,
        previous_status: existing.registration_status,
        new_status: params.nextStatus,
        note: cleanNote,
      },
    });

    let emailSent = false;
    if (params.notifyGuardian) {
      const mailRes = await sendKidBoxingStatusUpdateEmail({
        guardianEmail: existing.guardian_email as string,
        guardianName:
          `${existing.guardian_first_name || ""} ${existing.guardian_last_name || ""}`.trim(),
        reference: existing.reference as string,
        statusLabel: STATUS_EMAIL_LABELS[params.nextStatus] || params.nextStatus,
        message: cleanNote,
      });
      emailSent = mailRes.sent;
    }

    revalidatePath("/admin/kid-boxing");
    return { success: true, emailSent };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Erreur mise à jour statut.",
    };
  }
}

/**
 * Enregistre manuellement un paiement d'échéance (espèces, virement ou chèque) :
 * - Montant figé sur l'échéance PostgreSQL (aucun montant libre modifiable depuis le navigateur).
 * - Date d'encaissement (`paidDate`), moyen de paiement, référence éventuelle, note et administrateur.
 * - Ne modifie JAMAIS `registration_status` (séparation stricte statut inscription / paiement).
 */
export async function adminRecordManualKidBoxingInstallmentAction(params: {
  registrationId: string;
  installmentNumber: number;
  paymentMethod: KidBoxingManualPaymentMethod;
  paidDate?: string; // YYYY-MM-DD
  paymentReference?: string;
  note?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const admin = await requireVerifiedAdmin();
    if (!isValidUuid(params.registrationId)) {
      return { success: false, error: "Identifiant de dossier invalide." };
    }
    if (![1, 2, 3].includes(params.installmentNumber)) {
      return { success: false, error: "Numéro d'échéance invalide." };
    }
    if (!["on_site_cash", "bank_transfer", "check"].includes(params.paymentMethod)) {
      return {
        success: false,
        error: "Moyen de paiement non autorisé (espèces, virement ou chèque attendus).",
      };
    }

    let paidAtIso = new Date().toISOString();
    const rawDate = (params.paidDate || "").trim();
    if (rawDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
        return { success: false, error: "Format de date d'encaissement invalide (AAAA-MM-JJ)." };
      }
      const parsed = new Date(`${rawDate}T12:00:00Z`);
      if (Number.isNaN(parsed.getTime())) {
        return { success: false, error: "Date d'encaissement invalide." };
      }
      paidAtIso = parsed.toISOString();
    }

    const cleanRef = (params.paymentReference || "").trim().slice(0, 100) || null;
    const cleanNote = (params.note || "").trim().slice(0, 300) || null;

    const supabase = createAdminClient();
    const { data: rpcRaw, error: rpcErr } = await supabase.rpc(
      "record_kid_boxing_installment_payment",
      {
        p_registration_id: params.registrationId,
        p_installment_number: params.installmentNumber,
        p_actor_type: "admin",
        p_payment_method: params.paymentMethod,
        p_actor_admin_id: admin.id,
        p_note:
          cleanNote ||
          `Encaissement manuel (${params.paymentMethod}${cleanRef ? ` · réf. ${cleanRef}` : ""}).`,
        p_paid_at: paidAtIso,
        p_payment_reference: cleanRef,
        p_actor_admin_email: admin.email,
      }
    );

    if (rpcErr) {
      console.error("[KidBoxingAdmin] Erreur RPC record_kid_boxing_installment_payment :", rpcErr.message);
      return { success: false, error: "Impossible d'enregistrer le paiement pour le moment." };
    }

    const rpcRes = rpcRaw as { success?: boolean; message?: string; already_paid?: boolean } | null;
    if (!rpcRes?.success) {
      return { success: false, error: rpcRes?.message || "Impossible d'enregistrer le paiement." };
    }

    await supabase.from("admin_audit_logs").insert({
      admin_id: admin.id,
      admin_email: admin.email,
      action: "kid_boxing_manual_installment_paid",
      category: "KID_BOXING",
      details: {
        target_table: "kid_boxing_installments",
        target_id: params.registrationId,
        installment_number: params.installmentNumber,
        payment_method: params.paymentMethod,
        paid_at: paidAtIso,
        payment_reference: cleanRef,
        note: cleanNote,
      },
    });

    if (!rpcRes.already_paid) {
      const [{ data: reg }, { data: insts }] = await Promise.all([
        supabase
          .from("kid_boxing_registrations")
          .select("*")
          .eq("id", params.registrationId)
          .maybeSingle(),
        supabase
          .from("kid_boxing_installments")
          .select("*")
          .eq("registration_id", params.registrationId)
          .order("installment_number", { ascending: true }),
      ]);

      const regRow = reg as KidBoxingRegistrationRow | null;
      const instRows = (insts as KidBoxingInstallmentRow[] | null) ?? [];
      const paidInst = instRows.find((i) => i.installment_number === params.installmentNumber);

      if (regRow && paidInst) {
        await sendKidBoxingPaymentConfirmedEmail({
          guardianEmail: regRow.guardian_email,
          guardianName: `${regRow.guardian_first_name} ${regRow.guardian_last_name}`.trim(),
          reference: regRow.reference,
          formulaCode: regRow.formula_code,
          slotCode: regRow.slot_code,
          installmentNumber: paidInst.installment_number,
          installmentsCount: regRow.installments_count,
          paidInstallmentCents: paidInst.amount_cents,
          totalAmountCents: regRow.total_amount_cents,
          totalPaidCents: regRow.paid_amount_cents,
          installments: instRows.map((i) => ({
            installmentNumber: i.installment_number,
            amountCents: i.amount_cents,
            dueDate: i.due_date,
          })),
        });
      }
    }

    revalidatePath("/admin/kid-boxing");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Erreur encaissement manuel.",
    };
  }
}

/**
 * Lit les paramètres d'âge KID BOXING côté serveur (réservé aux administrateurs).
 */
export async function getAdminKidBoxingSettingsAction(): Promise<{
  success: boolean;
  settings?: KidBoxingAgeSettings;
  error?: string;
}> {
  try {
    await requireVerifiedAdmin();
    const settings = await getKidBoxingAgeSettingsServer();
    return { success: true, settings };
  } catch (err: unknown) {
    console.error("[KidBoxingAdmin] Erreur lecture paramètres :", err);
    return { success: false, error: "Accès administrateur requis." };
  }
}

/**
 * Met à jour les paramètres dynamiques d'âge enfant KID BOXING :
 * - Vérification stricte du rôle ADMIN côté serveur ET dans la RPC PostgreSQL.
 * - Refuse min > max ou valeurs hors bornes (1..17).
 * - Non-rétroactif : s'applique uniquement aux nouvelles inscriptions.
 */
export async function adminUpdateKidBoxingSettingsAction(params: {
  minChildAge: number;
  maxChildAge: number;
  ageRestrictionEnabled: boolean;
}): Promise<{
  success: boolean;
  settings?: KidBoxingAgeSettings;
  error?: string;
}> {
  try {
    const admin = await requireVerifiedAdmin();

    const minAge = Number.isFinite(params.minChildAge) ? Math.trunc(params.minChildAge) : Number.NaN;
    const maxAge = Number.isFinite(params.maxChildAge) ? Math.trunc(params.maxChildAge) : Number.NaN;
    const enabled = Boolean(params.ageRestrictionEnabled);

    if (!Number.isInteger(minAge) || !Number.isInteger(maxAge)) {
      return { success: false, error: "Veuillez saisir des âges entiers valides." };
    }
    if (minAge < 1 || minAge > 17 || maxAge < 1 || maxAge > 17) {
      return {
        success: false,
        error: "Les âges minimum et maximum enfant doivent être compris entre 1 et 17 ans.",
      };
    }
    if (minAge > maxAge) {
      return {
        success: false,
        error: "L'âge minimum ne peut pas être supérieur à l'âge maximum.",
      };
    }

    const supabase = createAdminClient();
    const { data: rpcRaw, error: rpcErr } = await supabase.rpc(
      "admin_update_kid_boxing_settings",
      {
        p_actor_admin_id: admin.id,
        p_min_child_age: minAge,
        p_max_child_age: maxAge,
        p_age_restriction_enabled: enabled,
      }
    );

    if (rpcErr) {
      const isMissingRpc =
        rpcErr.code === "PGRST202" ||
        (rpcErr.message || "").includes("admin_update_kid_boxing_settings");
      console.error("[KidBoxingAdmin] Erreur RPC admin_update_kid_boxing_settings :", rpcErr.message);
      return {
        success: false,
        error: isMissingRpc
          ? "La migration SQL 20261227_kid_boxing_approval_schedule_and_age.sql doit être appliquée dans Supabase avant de modifier ces paramètres."
          : "Impossible d'enregistrer les paramètres d'âge pour le moment.",
      };
    }

    const rpcRes = rpcRaw as {
      success?: boolean;
      message?: string;
      data?: {
        min_child_age: number;
        max_child_age: number;
        age_restriction_enabled: boolean;
        updated_at: string;
        updated_by: string | null;
      };
    } | null;

    if (!rpcRes?.success || !rpcRes.data) {
      return {
        success: false,
        error: rpcRes?.message || "Impossible d'enregistrer les paramètres d'âge.",
      };
    }

    await supabase.from("admin_audit_logs").insert({
      admin_id: admin.id,
      admin_email: admin.email,
      action: "kid_boxing_settings_updated",
      category: "KID_BOXING",
      details: {
        target_table: "kid_boxing_settings",
        target_id: "1",
        min_child_age: rpcRes.data.min_child_age,
        max_child_age: rpcRes.data.max_child_age,
        age_restriction_enabled: rpcRes.data.age_restriction_enabled,
      },
    });

    revalidatePath("/kid-boxing");
    revalidatePath("/admin/kid-boxing");

    return {
      success: true,
      settings: {
        minChildAge: rpcRes.data.min_child_age,
        maxChildAge: rpcRes.data.max_child_age,
        ageRestrictionEnabled: rpcRes.data.age_restriction_enabled,
        updatedAt: rpcRes.data.updated_at,
        updatedBy: rpcRes.data.updated_by,
        source: "database",
      },
    };
  } catch (err: unknown) {
    console.error("[KidBoxingAdmin] Exception mise à jour paramètres :", err);
    return {
      success: false,
      error: "Une erreur est survenue lors de l'enregistrement des paramètres.",
    };
  }
}
