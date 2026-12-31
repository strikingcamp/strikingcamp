export const KID_BOXING_SEASON = "2026/2027" as const;
export const KID_BOXING_TITLE = "KID BOXING" as const;
export const KID_BOXING_SUBTITLE = "Parent & Kid Boxing" as const;
/**
 * Feature flag : paiement en ligne Stripe temporairement désactivé pour KID BOXING.
 * Le code Stripe (`lib/kid-boxing/stripe.ts`) est conservé intact pour réactivation ultérieure.
 */
export const KID_BOXING_STRIPE_ENABLED = false as const;

export type KidBoxingFormulaCode = "parent_child" | "child_only" | "family_pack";
export type KidBoxingLegacySlotCode = "mercredi_16h00" | "samedi_15h00";
export type KidBoxingSlotCode = KidBoxingLegacySlotCode | (string & {});
export type KidBoxingInstallmentsCount = 1 | 2 | 3;
export type KidBoxingPaymentMethod =
  | "manual_pending"
  | "on_site_cash"
  | "bank_transfer"
  | "check"
  | "stripe_card";

export type KidBoxingManualPaymentMethod = "on_site_cash" | "bank_transfer" | "check";

export type KidBoxingRegistrationStatus =
  | "pending_review"
  | "approved"
  | "rejected"
  | "cancelled"
  | "pending_payment"
  | "confirmed";

export type KidBoxingPaymentStatus =
  | "pending"
  | "partially_paid"
  | "paid"
  | "failed"
  | "overdue"
  | "cancelled";

export type KidBoxingInstallmentStatus =
  | "pending"
  | "paid"
  | "failed"
  | "overdue"
  | "cancelled";

export type KidBoxingParticipantRole = "parent" | "child";

export interface KidBoxingSlotDefinition {
  code: KidBoxingSlotCode;
  dayLabel: string;
  timeLabel: string;
  fullLabel: string;
  note: string;
}

export interface KidBoxingFormulaDefinition {
  code: KidBoxingFormulaCode;
  name: string;
  shortLabel: string;
  description: string;
  basePriceCents: number;
  includedParents: number;
  includedChildren: number;
  allowExtraParents: boolean;
  allowExtraChildren: boolean;
  fixedComposition?: { parents: number; children: number };
  badge?: string;
}

export interface KidBoxingInstallmentPreview {
  installmentNumber: number;
  amountCents: number;
  dueDate: string; // YYYY-MM-DD
}

export interface KidBoxingPricingBreakdown {
  formulaCode: KidBoxingFormulaCode;
  parentsCount: number;
  childrenCount: number;
  baseAmountCents: number;
  extraParentsCount: number;
  extraParentsAmountCents: number;
  extraChildrenCount: number;
  extraChildrenAmountCents: number;
  totalAmountCents: number;
  installmentsCount: KidBoxingInstallmentsCount;
  installments: KidBoxingInstallmentPreview[];
}

export interface KidBoxingGuardianInput {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  consentRgpd: boolean;
  consentRules: boolean;
}

export interface KidBoxingParticipantInput {
  role: KidBoxingParticipantRole;
  firstName: string;
  lastName: string;
  birthDate: string; // YYYY-MM-DD
  medicalNotes?: string;
}

export interface CreateKidBoxingRegistrationInput {
  formulaCode: KidBoxingFormulaCode;
  slotCode: KidBoxingSlotCode;
  templateId?: string | null;
  installmentsCount: KidBoxingInstallmentsCount;
  paymentMethod?: KidBoxingPaymentMethod;
  guardian: KidBoxingGuardianInput;
  participants: KidBoxingParticipantInput[];
}

// ─────────────────────────────────────────────────────────────────────────────
// ENTITÉS PERSISTÉES & ADMIN
// ─────────────────────────────────────────────────────────────────────────────

export interface KidBoxingParticipantRow {
  id: string;
  registration_id: string;
  role: KidBoxingParticipantRole;
  first_name: string;
  last_name: string;
  birth_date: string;
  medical_notes: string | null;
  created_at: string;
}

export interface KidBoxingInstallmentRow {
  id: string;
  registration_id: string;
  installment_number: number;
  amount_cents: number;
  due_date: string;
  paid_at: string | null;
  status: KidBoxingInstallmentStatus;
  payment_method: KidBoxingPaymentMethod | null;
  payment_reference: string | null;
  payment_note: string | null;
  stripe_checkout_session_id: string | null;
  stripe_payment_intent_id: string | null;
  stripe_invoice_id: string | null;
  failure_reason: string | null;
  recorded_by: string | null;
  recorded_by_email: string | null;
  created_at: string;
  updated_at: string;
}

export interface KidBoxingHistoryRow {
  id: string;
  registration_id: string;
  installment_id: string | null;
  event_type: string;
  previous_status: string | null;
  new_status: string | null;
  actor_type: "system" | "stripe_webhook" | "admin" | "guardian";
  actor_id: string | null;
  note: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface KidBoxingRegistrationRow {
  id: string;
  reference: string;
  season: string;
  formula_code: KidBoxingFormulaCode;
  slot_code: KidBoxingSlotCode;
  template_id?: string | null;
  slot_label_snapshot?: string | null;
  user_id: string | null;
  guardian_first_name: string;
  guardian_last_name: string;
  guardian_email: string;
  guardian_phone: string;
  guardian_address: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  parents_count: number;
  children_count: number;
  base_amount_cents: number;
  extra_parents_amount_cents: number;
  extra_children_amount_cents: number;
  total_amount_cents: number;
  paid_amount_cents: number;
  payment_method: KidBoxingPaymentMethod;
  installments_count: KidBoxingInstallmentsCount;
  stripe_customer_id: string | null;
  stripe_schedule_id: string | null;
  registration_status: KidBoxingRegistrationStatus;
  payment_status: KidBoxingPaymentStatus;
  admin_notes: string | null;
  approved_at?: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface KidBoxingRegistrationWithDetails extends KidBoxingRegistrationRow {
  participants: KidBoxingParticipantRow[];
  installments: KidBoxingInstallmentRow[];
  history: KidBoxingHistoryRow[];
}

export interface KidBoxingAgeSettings {
  minChildAge: number;
  maxChildAge: number;
  ageRestrictionEnabled: boolean;
  updatedAt?: string | null;
  updatedBy?: string | null;
  source?: "database" | "fallback";
}

export interface AdminKidBoxingKpis {
  totalFamilies: number;
  activeFamilies: number;
  pendingReviewCount: number;
  approvedFamiliesCount: number;
  totalParticipants: number;
  totalParents: number;
  totalChildren: number;
  mercrediFamilies: number;
  samediFamilies: number;
  totalExpectedCents: number;
  totalPaidCents: number;
  totalRemainingCents: number;
  failedOrOverdueInstallmentsCount: number;
}
