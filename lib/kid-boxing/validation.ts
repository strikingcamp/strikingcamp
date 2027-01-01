import { computeKidBoxingPricing, getLegacyKidBoxingSlot, getTodayParisIso } from "./pricing";
import type {
  CreateKidBoxingRegistrationInput,
  KidBoxingAgeSettings,
  KidBoxingFormulaCode,
  KidBoxingInstallmentsCount,
  KidBoxingParticipantInput,
  KidBoxingPaymentMethod,
  KidBoxingPricingBreakdown,
  KidBoxingSlotCode,
} from "./types";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

export function isValidEmail(value: unknown): boolean {
  return typeof value === "string" && EMAIL_REGEX.test(value.trim());
}

export const KID_BOXING_CHILD_MIN_AGE = 5 as const;
export const KID_BOXING_CHILD_MAX_AGE = 13 as const;
export const KID_BOXING_PARENT_MIN_AGE = 18 as const;
export const KID_BOXING_PARENT_MAX_AGE = 100 as const;

/**
 * Calcule l'âge révolu en années entières à une date de référence ISO `YYYY-MM-DD`.
 */
export function computeAgeYears(
  birthDateIso: string,
  referenceDateIso: string = getTodayParisIso()
): number | null {
  const bMatch = birthDateIso.trim().match(ISO_DATE_REGEX);
  const rMatch = referenceDateIso.trim().match(ISO_DATE_REGEX);
  if (!bMatch || !rMatch) return null;

  const by = Number.parseInt(bMatch[1], 10);
  const bm = Number.parseInt(bMatch[2], 10);
  const bd = Number.parseInt(bMatch[3], 10);
  const ry = Number.parseInt(rMatch[1], 10);
  const rm = Number.parseInt(rMatch[2], 10);
  const rd = Number.parseInt(rMatch[3], 10);

  let age = ry - by;
  if (rm < bm || (rm === bm && rd < bd)) {
    age -= 1;
  }
  return age;
}

export function isValidBirthDate(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const match = value.trim().match(ISO_DATE_REGEX);
  if (!match) return false;
  const y = Number.parseInt(match[1], 10);
  const m = Number.parseInt(match[2], 10);
  const d = Number.parseInt(match[3], 10);
  if (y < 1920 || y > new Date().getFullYear()) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return false;
  }
  return dt.getTime() <= Date.now();
}

export interface ValidatedKidBoxingRegistration {
  formulaCode: KidBoxingFormulaCode;
  slotCode: KidBoxingSlotCode;
  templateId: string | null;
  installmentsCount: KidBoxingInstallmentsCount;
  paymentMethod: KidBoxingPaymentMethod;
  pricing: KidBoxingPricingBreakdown;
  rpcGuardian: {
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
    address: string | null;
    emergency_contact_name: string | null;
    emergency_contact_phone: string | null;
    consent_rgpd: true;
    consent_rules: true;
  };
  rpcParticipants: Array<{
    role: "parent" | "child";
    first_name: string;
    last_name: string;
    birth_date: string;
    medical_notes: string | null;
  }>;
}

export function validateKidBoxingRegistrationInput(
  input: CreateKidBoxingRegistrationInput,
  ageSettings?: Pick<KidBoxingAgeSettings, "minChildAge" | "maxChildAge" | "ageRestrictionEnabled">
):
  | { ok: true; validated: ValidatedKidBoxingRegistration }
  | { ok: false; code: string; error: string } {
  if (!input || typeof input !== "object") {
    return { ok: false, code: "INVALID_PAYLOAD", error: "Données d'inscription invalides." };
  }

  if (
    input.formulaCode !== "parent_child" &&
    input.formulaCode !== "child_only" &&
    input.formulaCode !== "family_pack"
  ) {
    return { ok: false, code: "INVALID_FORMULA", error: "Veuillez choisir une formule valide." };
  }

  const normalizedSlotCode = typeof input.slotCode === "string" ? input.slotCode.trim().toLowerCase() : "";
  const isLegacySlot = Boolean(getLegacyKidBoxingSlot(normalizedSlotCode));
  const isSafeDynamicSlot = /^[a-z0-9_:-]{3,64}$/.test(normalizedSlotCode);
  const validatedTemplateId =
    input.templateId && isValidUuid(input.templateId) ? input.templateId.trim() : null;

  if (!isLegacySlot && !isSafeDynamicSlot) {
    return { ok: false, code: "INVALID_SLOT", error: "Veuillez choisir un créneau valide." };
  }
  if (input.templateId !== undefined && input.templateId !== null && input.templateId !== "" && !validatedTemplateId) {
    return { ok: false, code: "INVALID_TEMPLATE_ID", error: "Identifiant de créneau invalide." };
  }

  if (
    input.installmentsCount !== 1 &&
    input.installmentsCount !== 2 &&
    input.installmentsCount !== 3
  ) {
    return {
      ok: false,
      code: "INVALID_INSTALLMENTS_COUNT",
      error: "Veuillez choisir un paiement en 1, 2 ou 3 fois.",
    };
  }

  const g = input.guardian;
  if (!g) {
    return {
      ok: false,
      code: "INVALID_GUARDIAN",
      error: "Les coordonnées du responsable légal sont requises.",
    };
  }

  const gFirst = (g.firstName || "").trim();
  const gLast = (g.lastName || "").trim();
  const gEmail = (g.email || "").trim().toLowerCase();
  const gPhone = (g.phone || "").trim();

  if (gFirst.length < 2 || gLast.length < 2) {
    return {
      ok: false,
      code: "INVALID_GUARDIAN_NAME",
      error: "Veuillez renseigner le prénom et le nom du responsable légal.",
    };
  }
  if (!isValidEmail(gEmail)) {
    return {
      ok: false,
      code: "INVALID_GUARDIAN_EMAIL",
      error: "Veuillez renseigner une adresse e-mail valide pour le responsable légal.",
    };
  }
  if (gPhone.replace(/[^0-9+]/g, "").length < 8) {
    return {
      ok: false,
      code: "INVALID_GUARDIAN_PHONE",
      error: "Veuillez renseigner un numéro de téléphone valide pour le responsable légal.",
    };
  }
  if (g.consentRgpd !== true || g.consentRules !== true) {
    return {
      ok: false,
      code: "CONSENT_REQUIRED",
      error:
        "Veuillez accepter la politique de confidentialité et le règlement intérieur du club.",
    };
  }

  if (!Array.isArray(input.participants) || input.participants.length === 0) {
    return {
      ok: false,
      code: "NO_PARTICIPANTS",
      error: "Veuillez renseigner au moins un participant.",
    };
  }

  const rpcParticipants: ValidatedKidBoxingRegistration["rpcParticipants"] = [];
  const dedupKeys = new Set<string>();
  let parentsCount = 0;
  let childrenCount = 0;

  for (let i = 0; i < input.participants.length; i++) {
    const p: KidBoxingParticipantInput = input.participants[i];
    if (p.role !== "parent" && p.role !== "child") {
      return {
        ok: false,
        code: "INVALID_PARTICIPANT_ROLE",
        error: `Rôle invalide pour le participant #${i + 1}.`,
      };
    }

    const pFirst = (p.firstName || "").trim();
    const pLast = (p.lastName || "").trim();
    const pBirth = (p.birthDate || "").trim();
    const roleLabel = p.role === "parent" ? "parent" : "enfant";

    if (pFirst.length < 2 || pLast.length < 2) {
      return {
        ok: false,
        code: "INVALID_PARTICIPANT_NAME",
        error: `Veuillez renseigner le prénom et le nom du participant (${roleLabel} #${i + 1}).`,
      };
    }
    if (!isValidBirthDate(pBirth)) {
      return {
        ok: false,
        code: "INVALID_PARTICIPANT_BIRTHDATE",
        error: `Veuillez renseigner une date de naissance valide pour ${pFirst} ${pLast}.`,
      };
    }

    const ageYears = computeAgeYears(pBirth);
    const hasValidDynamicRange =
      ageSettings &&
      Number.isInteger(ageSettings.minChildAge) &&
      Number.isInteger(ageSettings.maxChildAge) &&
      typeof ageSettings.ageRestrictionEnabled === "boolean" &&
      ageSettings.minChildAge >= 1 &&
      ageSettings.maxChildAge <= 17 &&
      ageSettings.minChildAge <= ageSettings.maxChildAge;

    const effectiveAgeEnabled = hasValidDynamicRange
      ? ageSettings.ageRestrictionEnabled
      : true;
    const effectiveMinChildAge = hasValidDynamicRange
      ? ageSettings.minChildAge
      : KID_BOXING_CHILD_MIN_AGE;
    const effectiveMaxChildAge = hasValidDynamicRange
      ? ageSettings.maxChildAge
      : KID_BOXING_CHILD_MAX_AGE;

    if (p.role === "child" && effectiveAgeEnabled) {
      if (
        ageYears === null ||
        ageYears < effectiveMinChildAge ||
        ageYears > effectiveMaxChildAge
      ) {
        return {
          ok: false,
          code: "INVALID_CHILD_AGE",
          error: `L'enfant ${pFirst} ${pLast} doit avoir entre ${effectiveMinChildAge} et ${effectiveMaxChildAge} ans inclus.`,
        };
      }
    }
    if (
      p.role === "parent" &&
      (ageYears === null ||
        ageYears < KID_BOXING_PARENT_MIN_AGE ||
        ageYears > KID_BOXING_PARENT_MAX_AGE)
    ) {
      return {
        ok: false,
        code: "INVALID_PARENT_AGE",
        error: `Le parent ${pFirst} ${pLast} doit être majeur (${KID_BOXING_PARENT_MIN_AGE} à ${KID_BOXING_PARENT_MAX_AGE} ans).`,
      };
    }

    const dupKey = `${p.role}|${pFirst.toLowerCase()}|${pLast.toLowerCase()}|${pBirth}`;
    if (dedupKeys.has(dupKey)) {
      return {
        ok: false,
        code: "DUPLICATE_PARTICIPANT",
        error: `Le participant ${pFirst} ${pLast} apparaît en double dans ce dossier.`,
      };
    }
    dedupKeys.add(dupKey);

    if (p.role === "parent") parentsCount++;
    else childrenCount++;

    rpcParticipants.push({
      role: p.role,
      first_name: pFirst,
      last_name: pLast,
      birth_date: pBirth,
      medical_notes: (p.medicalNotes || "").trim() || null,
    });
  }

  if (input.formulaCode === "parent_child" && parentsCount > 1) {
    return {
      ok: false,
      code: "TOO_MANY_PARENTS",
      error: "Un seul parent responsable est autorisé par dossier familial Kid Boxing.",
    };
  }

  const pricingRes = computeKidBoxingPricing({
    formulaCode: input.formulaCode,
    parentsCount,
    childrenCount,
    installmentsCount: input.installmentsCount,
  });

  if (!pricingRes.ok) {
    return pricingRes;
  }

  return {
    ok: true,
    validated: {
      formulaCode: input.formulaCode,
      slotCode: normalizedSlotCode,
      templateId: validatedTemplateId,
      installmentsCount: input.installmentsCount,
      paymentMethod: input.paymentMethod || "manual_pending",
      pricing: pricingRes.breakdown,
      rpcGuardian: {
        first_name: gFirst,
        last_name: gLast,
        email: gEmail,
        phone: gPhone,
        address: (g.address || "").trim() || null,
        emergency_contact_name: (g.emergencyContactName || "").trim() || null,
        emergency_contact_phone: (g.emergencyContactPhone || "").trim() || null,
        consent_rgpd: true,
        consent_rules: true,
      },
      rpcParticipants,
    },
  };
}

export type KidBoxingPublicFormulaCode = "child_only" | "parent_child";

export interface KidBoxingChildFormInput {
  id: string;
  firstName: string;
  lastName: string;
  birthDate: string;
}

export interface KidBoxingSingleParentFormInput {
  formulaCode: KidBoxingPublicFormulaCode;
  parent: {
    firstName: string;
    lastName: string;
    phone: string;
    email: string;
    birthDate?: string;
  };
  children: KidBoxingChildFormInput[];
  hasSelectedSlot: boolean;
  consentRgpd: boolean;
  consentRules: boolean;
}

export interface KidBoxingSingleParentFieldErrors {
  parent: {
    firstName?: string;
    lastName?: string;
    phone?: string;
    email?: string;
    birthDate?: string;
  };
  children: Record<
    string,
    {
      firstName?: string;
      lastName?: string;
      birthDate?: string;
    }
  >;
  slot?: string;
  consents?: string;
  summary?: string;
}

/**
 * Construit le tableau `participants` conforme au schéma Supabase existant
 * à partir d'un seul parent responsable et d'un ou plusieurs enfants :
 * - `child_only` : uniquement les enfants (`parents_count = 0`).
 * - `parent_child` : le parent responsable (pratiquant, `parents_count = 1`) + les enfants.
 */
export function buildKidBoxingSingleParentParticipants(
  formulaCode: KidBoxingPublicFormulaCode,
  parent: { firstName: string; lastName: string; birthDate?: string },
  children: Array<{ firstName: string; lastName: string; birthDate: string }>
): KidBoxingParticipantInput[] {
  const normalizedChildren: KidBoxingParticipantInput[] = children.map((child) => ({
    role: "child",
    firstName: child.firstName.trim(),
    lastName: child.lastName.trim(),
    birthDate: child.birthDate.trim(),
  }));

  if (formulaCode === "parent_child") {
    return [
      {
        role: "parent",
        firstName: parent.firstName.trim(),
        lastName: parent.lastName.trim(),
        birthDate: (parent.birthDate || "").trim(),
      },
      ...normalizedChildren,
    ];
  }

  return normalizedChildren;
}

export type KidBoxingParentStepErrors = KidBoxingSingleParentFieldErrors["parent"];
export type KidBoxingChildrenStepErrors = KidBoxingSingleParentFieldErrors["children"];

/**
 * Valide l'étape 2 (Parent responsable) avant passage à l'étape suivante.
 * - `Enfant seul` : Prénom, Nom, Téléphone, Adresse e-mail (sans date de naissance).
 * - `Parent + Enfants` : + Date de naissance majeure (18 à 100 ans).
 */
export function validateKidBoxingParentStep(
  formulaCode: KidBoxingPublicFormulaCode,
  parent: KidBoxingSingleParentFormInput["parent"]
): { ok: true } | { ok: false; errors: KidBoxingParentStepErrors } {
  const errors: KidBoxingParentStepErrors = {};

  const pFirst = (parent.firstName || "").trim();
  const pLast = (parent.lastName || "").trim();
  const pPhone = (parent.phone || "").trim();
  const pEmail = (parent.email || "").trim().toLowerCase();
  const pBirth = (parent.birthDate || "").trim();

  if (pFirst.length < 2) {
    errors.firstName = "Veuillez renseigner le prénom (min. 2 caractères).";
  }
  if (pLast.length < 2) {
    errors.lastName = "Veuillez renseigner le nom (min. 2 caractères).";
  }
  if (pPhone.replace(/[^0-9+]/g, "").length < 8) {
    errors.phone = "Veuillez renseigner un numéro de téléphone valide.";
  }
  if (!isValidEmail(pEmail)) {
    errors.email = "Veuillez renseigner une adresse e-mail valide.";
  }

  if (formulaCode === "parent_child") {
    if (!isValidBirthDate(pBirth)) {
      errors.birthDate = "Veuillez renseigner une date de naissance valide.";
    } else {
      const parentAge = computeAgeYears(pBirth);
      if (
        parentAge === null ||
        parentAge < KID_BOXING_PARENT_MIN_AGE ||
        parentAge > KID_BOXING_PARENT_MAX_AGE
      ) {
        errors.birthDate = `Le parent pratiquant doit être majeur (${KID_BOXING_PARENT_MIN_AGE} à ${KID_BOXING_PARENT_MAX_AGE} ans).`;
      }
    }
  }

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true };
}

/**
 * Valide l'étape 3 (Enfants : 1 à 8 cartes) avant passage au récapitulatif final.
 * Utilise les paramètres d'âge dynamiques issus de Supabase.
 */
export function validateKidBoxingChildrenStep(
  children: KidBoxingChildFormInput[],
  ageSettings?: Pick<KidBoxingAgeSettings, "minChildAge" | "maxChildAge" | "ageRestrictionEnabled">
): { ok: true } | { ok: false; errors: KidBoxingChildrenStepErrors; summary?: string } {
  const errors: KidBoxingChildrenStepErrors = {};

  const hasValidDynamicRange =
    ageSettings &&
    Number.isInteger(ageSettings.minChildAge) &&
    Number.isInteger(ageSettings.maxChildAge) &&
    typeof ageSettings.ageRestrictionEnabled === "boolean" &&
    ageSettings.minChildAge >= 1 &&
    ageSettings.maxChildAge <= 17 &&
    ageSettings.minChildAge <= ageSettings.maxChildAge;

  const effectiveAgeEnabled = hasValidDynamicRange
    ? ageSettings.ageRestrictionEnabled
    : true;
  const effectiveMinChildAge = hasValidDynamicRange
    ? ageSettings.minChildAge
    : KID_BOXING_CHILD_MIN_AGE;
  const effectiveMaxChildAge = hasValidDynamicRange
    ? ageSettings.maxChildAge
    : KID_BOXING_CHILD_MAX_AGE;

  if (!Array.isArray(children) || children.length === 0) {
    return { ok: false, errors, summary: "Veuillez renseigner au moins un enfant." };
  }

  if (children.length > 8) {
    return {
      ok: false,
      errors,
      summary: "Vous pouvez inscrire jusqu'à 8 enfants maximum par dossier familial.",
    };
  }

  const seenChildren = new Set<string>();
  for (const child of children) {
    const cErrors: { firstName?: string; lastName?: string; birthDate?: string } = {};
    const cFirst = (child.firstName || "").trim();
    const cLast = (child.lastName || "").trim();
    const cBirth = (child.birthDate || "").trim();

    if (cFirst.length < 2) {
      cErrors.firstName = "Prénom obligatoire (min. 2 caractères).";
    }
    if (cLast.length < 2) {
      cErrors.lastName = "Nom obligatoire (min. 2 caractères).";
    }
    if (!isValidBirthDate(cBirth)) {
      cErrors.birthDate = "Date de naissance valide obligatoire.";
    } else if (effectiveAgeEnabled) {
      const childAge = computeAgeYears(cBirth);
      if (
        childAge === null ||
        childAge < effectiveMinChildAge ||
        childAge > effectiveMaxChildAge
      ) {
        cErrors.birthDate = `L'enfant doit avoir entre ${effectiveMinChildAge} et ${effectiveMaxChildAge} ans inclus.`;
      }
    }

    if (cFirst.length >= 2 && cLast.length >= 2 && isValidBirthDate(cBirth)) {
      const key = `${cFirst.toLowerCase()}|${cLast.toLowerCase()}|${cBirth}`;
      if (seenChildren.has(key)) {
        cErrors.firstName = "Cet enfant est déjà présent dans ce dossier.";
      } else {
        seenChildren.add(key);
      }
    }

    if (cErrors.firstName || cErrors.lastName || cErrors.birthDate) {
      errors[child.id] = cErrors;
    }
  }

  if (Object.keys(errors).length > 0) {
    return {
      ok: false,
      errors,
      summary: "Veuillez corriger les informations des enfants indiqués ci-dessus.",
    };
  }

  return { ok: true };
}

/**
 * Valide l'ensemble du formulaire public simplifié (1 parent responsable + 1 à 8 enfants)
 * avec les mêmes règles métier que le serveur.
 */
export function validateKidBoxingSingleParentForm(
  form: KidBoxingSingleParentFormInput,
  ageSettings?: Pick<KidBoxingAgeSettings, "minChildAge" | "maxChildAge" | "ageRestrictionEnabled">
): { ok: true } | { ok: false; errors: KidBoxingSingleParentFieldErrors } {
  const parentValidation = validateKidBoxingParentStep(form.formulaCode, form.parent);
  const childrenValidation = validateKidBoxingChildrenStep(form.children, ageSettings);

  const errors: KidBoxingSingleParentFieldErrors = {
    parent: parentValidation.ok ? {} : parentValidation.errors,
    children: childrenValidation.ok ? {} : childrenValidation.errors,
    summary: childrenValidation.ok ? undefined : childrenValidation.summary,
  };

  if (!form.hasSelectedSlot) {
    errors.slot =
      "Aucun créneau Kid Boxing actif n'est disponible pour l'inscription. Contactez le club au 06 14 95 88 49.";
  }

  if (!form.consentRgpd || !form.consentRules) {
    errors.consents =
      "Veuillez accepter le règlement intérieur et la politique de confidentialité (RGPD).";
  }

  const hasParentError = Object.keys(errors.parent).length > 0;
  const hasChildError = Object.keys(errors.children).length > 0;
  const hasAnyError =
    hasParentError ||
    hasChildError ||
    Boolean(errors.slot) ||
    Boolean(errors.consents) ||
    Boolean(errors.summary);

  if (hasAnyError) {
    if (!errors.summary) {
      errors.summary = "Veuillez vérifier les champs indiqués ci-dessus avant de valider.";
    }
    return { ok: false, errors };
  }

  return { ok: true };
}
