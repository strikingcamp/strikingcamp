"use server";

import { createAdminClient, createClient } from "@/lib/supabase/server";
import {
  generateKidBoxingAccessToken,
  getClientIpHash,
  setKidBoxingAccessCookie,
} from "@/lib/kid-boxing/auth";
import { sendKidBoxingApplicationReceivedEmail } from "@/lib/kid-boxing/email";
import { getKidBoxingAgeSettingsServer } from "@/lib/kid-boxing/settings";
import { validateKidBoxingRegistrationInput } from "@/lib/kid-boxing/validation";
import {
  extractKidBoxingDynamicSlots,
  fetchActiveScheduleTemplates,
  formatKidBoxingSlotsSummary,
  resolveKidBoxingSlotLabel,
} from "@/lib/supabase/dynamic-schedule";
import {
  KID_BOXING_SEASON,
  type CreateKidBoxingRegistrationInput,
  type KidBoxingFormulaCode,
  type KidBoxingSlotCode,
} from "@/lib/kid-boxing/types";

export interface CreateKidBoxingRegistrationResult {
  success: boolean;
  code?: string;
  error?: string;
  data?: {
    id: string;
    reference: string;
    season: string;
    formula_code: KidBoxingFormulaCode;
    slot_code: KidBoxingSlotCode;
    parents_count: number;
    children_count: number;
    total_amount_cents: number;
    installments_count: number;
    registration_status: string;
    payment_status: string;
    installments: Array<{
      id: string;
      installment_number: number;
      amount_cents: number;
      due_date: string;
      status: string;
    }>;
    confirmationEmailSent: boolean;
  };
}

/**
 * Crée une demande d'inscription familiale KID BOXING côté serveur (sans Stripe) :
 * - Statut initial du dossier : `pending_review` (en attente de validation administrative).
 * - Statut initial des paiements : `pending` (1, 2 ou 3 échéances créées en attente).
 * - Aucun paiement Stripe n'est déclenché.
 * - Envoie un e-mail de confirmation de réception du dossier.
 */
export async function createKidBoxingRegistrationAction(
  input: CreateKidBoxingRegistrationInput
): Promise<CreateKidBoxingRegistrationResult> {
  try {
    // 1. Lecture serveur des paramètres d'âge actifs + validation métier stricte
    //    (aucune limite d'âge transmise par le navigateur n'est jamais acceptée)
    const ageSettings = await getKidBoxingAgeSettingsServer();
    const validation = validateKidBoxingRegistrationInput(input, ageSettings);
    if (!validation.ok) {
      return {
        success: false,
        code: validation.code,
        error: validation.error,
      };
    }

    const supabaseAdmin = createAdminClient();

    // 1b. Vérifier que le créneau choisi est bien actif dans le planning admin Supabase
    const templatesRes = await fetchActiveScheduleTemplates(supabaseAdmin, {
      type: "small_group",
    });
    if (!templatesRes.ok) {
      console.error("[KidBoxingAction] Impossible de vérifier les créneaux actifs :", templatesRes.error);
      return {
        success: false,
        code: "SCHEDULE_UNAVAILABLE",
        error:
          "Impossible de vérifier la disponibilité du créneau pour le moment. Merci de réessayer ou de contacter le club au 06 14 95 88 49.",
      };
    }

    const dynamicSlots = extractKidBoxingDynamicSlots(templatesRes.templates);
    const matchedActiveSlot = dynamicSlots.find((s) => {
      if (validation.validated.templateId) {
        return s.id === validation.validated.templateId;
      }
      return (
        s.legacySlotCode === validation.validated.slotCode ||
        s.dynamicSlotCode === validation.validated.slotCode
      );
    });
    if (!matchedActiveSlot) {
      return {
        success: false,
        code: "SLOT_INACTIVE",
        error:
          "Le créneau sélectionné n'est pas actif dans le planning du club. Veuillez actualiser la page et choisir un créneau disponible.",
      };
    }

    // 2. Rate limiting (clé isolée par scope)
    const ipHash = await getClientIpHash("kid_boxing_registration");
    try {
      const { data: rl } = await supabaseAdmin.rpc("check_event_api_rate_limit", {
        p_scope: "kid_boxing_registration",
        p_key_hash: ipHash,
        p_max_attempts: 10,
        p_window_seconds: 600,
        p_block_seconds: 900,
      });
      if (rl && typeof rl === "object" && (rl as { allowed?: boolean }).allowed === false) {
        return {
          success: false,
          code: "RATE_LIMITED",
          error:
            "Trop de tentatives d'inscription en peu de temps. Merci de patienter quelques minutes.",
        };
      }
    } catch (rlErr) {
      console.warn("[KidBoxingAction] Rate limit non bloquant :", rlErr);
    }

    // 3. Associer éventuellement l'utilisateur connecté sans jamais l'exiger
    let userId: string | null = null;
    try {
      const sessionClient = await createClient();
      const {
        data: { user },
      } = await sessionClient.auth.getUser();
      if (user?.id) {
        userId = user.id;
      }
    } catch {
      userId = null;
    }

    // 4. Jeton d'accès sécurisé (hash en base, valeur brute uniquement en cookie HttpOnly)
    const { rawToken, tokenHash } = generateKidBoxingAccessToken();

    // 5. Création atomique via RPC PostgreSQL (tarif & échéancier 1x/2x/3x figés côté serveur,
    //    statut dossier = 'pending_review', statut paiement = 'pending', sans Stripe).
    //    Transmet `p_template_id` (Migration #4 B3) avec repli rétrocompatible 9 paramètres
    //    si la migration SQL dynamique B3 n'est pas encore exécutée sur la base cible.
    const baseRpcPayload = {
      p_formula_code: validation.validated.formulaCode,
      p_slot_code: matchedActiveSlot.legacySlotCode ?? matchedActiveSlot.dynamicSlotCode,
      p_installments_count: validation.validated.installmentsCount,
      p_payment_method: "manual_pending",
      p_guardian: validation.validated.rpcGuardian,
      p_participants: validation.validated.rpcParticipants,
      p_access_token_hash: tokenHash,
      p_user_id: userId,
      p_season: KID_BOXING_SEASON,
    };

    let { data: rpcRaw, error: rpcErr } = await supabaseAdmin.rpc(
      "create_kid_boxing_registration",
      {
        ...baseRpcPayload,
        p_template_id: matchedActiveSlot.id,
      }
    );

    if (
      rpcErr &&
      (rpcErr.code === "PGRST202" || /could not find the function/i.test(rpcErr.message || "")) &&
      matchedActiveSlot.legacySlotCode
    ) {
      const legacyCall = await supabaseAdmin.rpc(
        "create_kid_boxing_registration",
        baseRpcPayload
      );
      rpcRaw = legacyCall.data;
      rpcErr = legacyCall.error;
    }

    if (rpcErr) {
      console.error("[KidBoxingAction] Erreur RPC create_kid_boxing_registration :", rpcErr.message);
      return {
        success: false,
        code: "RPC_ERROR",
        error:
          "Impossible d'enregistrer votre dossier pour le moment. Merci de réessayer ou de contacter le club au 06 14 95 88 49.",
      };
    }

    const rpcRes = rpcRaw as {
      success?: boolean;
      code?: string;
      message?: string;
      data?: Omit<NonNullable<CreateKidBoxingRegistrationResult["data"]>, "confirmationEmailSent">;
    } | null;

    if (!rpcRes?.success || !rpcRes.data) {
      return {
        success: false,
        code: rpcRes?.code || "CREATE_FAILED",
        error: rpcRes?.message || "Impossible de créer l'inscription Kid Boxing.",
      };
    }

    // 6. Poser le cookie HttpOnly pour autoriser la consultation du récapitulatif du dossier
    await setKidBoxingAccessCookie(rawToken);

    // 7. Envoyer l'e-mail confirmant la réception du dossier (en attente de validation)
    const weeklyScheduleLabel =
      formatKidBoxingSlotsSummary(dynamicSlots) ||
      resolveKidBoxingSlotLabel(rpcRes.data.slot_code, dynamicSlots);

    const emailRes = await sendKidBoxingApplicationReceivedEmail({
      guardianEmail: validation.validated.rpcGuardian.email,
      guardianName:
        `${validation.validated.rpcGuardian.first_name} ${validation.validated.rpcGuardian.last_name}`.trim(),
      reference: rpcRes.data.reference,
      formulaCode: rpcRes.data.formula_code,
      slotCode: rpcRes.data.slot_code,
      slotLabel: weeklyScheduleLabel,
      parentsCount: rpcRes.data.parents_count,
      childrenCount: rpcRes.data.children_count,
      totalAmountCents: rpcRes.data.total_amount_cents,
      installmentsCount: rpcRes.data.installments_count,
      installments: rpcRes.data.installments.map((inst) => ({
        installmentNumber: inst.installment_number,
        amountCents: inst.amount_cents,
        dueDate: inst.due_date,
      })),
    });

    return {
      success: true,
      code: "CREATED",
      data: {
        ...rpcRes.data,
        confirmationEmailSent: emailRes.sent,
      },
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Erreur serveur inattendue.";
    console.error("[KidBoxingAction] Exception :", message);
    return {
      success: false,
      code: "INTERNAL_ERROR",
      error: "Une erreur technique est survenue. Merci de réessayer.",
    };
  }
}
