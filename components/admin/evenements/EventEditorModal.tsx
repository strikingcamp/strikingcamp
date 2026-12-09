"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Image as ImageIcon,
  Palette,
  Plus,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import type { ClubEvent, EventCategory, EventStatus } from "@/data/events";
import {
  EVENT_TIMEZONE,
  formatEventParisDateDisplay,
  formatEventParisTimeDisplay,
  formatTimestamptzToParisInput,
  parseParisInputToTimestamptz,
  validateEventScheduleDates,
} from "@/lib/supabase/events";
import {
  centsToEurosInput,
  createDefaultRegistrationSettingsInput,
  eurosInputToCents,
  formatPlanCodesInput,
  formatRegistrationDeadlineToParisInput,
  parsePlanCodesInput,
  registrationSettingsToInput,
  validateEventRegistrationSettingsInput,
  type EventRegistrationSettingsInput,
  type EventSaveOperationReport,
} from "@/lib/supabase/event-registration-settings";
import { formatCentsToEuros } from "@/lib/supabase/event-registrations-admin";
import EventRegistrationSettingsSection, {
  type RegistrationSettingsFormState,
} from "@/components/admin/EventRegistrationSettingsSection";
import {
  createEventServerAction,
  updateEventServerAction,
  type EventMutationPayload,
} from "@/app/(admin)/admin/evenements/actions";

export interface EventEditorModalProps {
  event: ClubEvent | null;
  onClose: () => void;
  onPartialSync: (
    syncedEvent: ClubEvent,
    wasNew: boolean,
    originalEventId?: string
  ) => void;
  onSuccess: (
    savedEvent: ClubEvent,
    isNew: boolean,
    originalEventId?: string,
    successMessage?: string
  ) => void;
}

const DEFAULT_LOCATION = "Striking Camp Marseille (268 avenue de la Capelette, 13010)";
const DEFAULT_COACH = "Mahfoud Mohamed";
const DEFAULT_REGISTRATION_URL = "/connexion";

const CATEGORY_DEFAULT_LABELS: Record<EventCategory, string> = {
  stage: "Stage Technique",
  camp: "Camp Intensif",
  special: "Événement Spécial",
  passe: "Événement Passé",
};

function initRegistrationFormState(event: ClubEvent | null): RegistrationSettingsFormState {
  const src = event?.registrationSettings
    ? registrationSettingsToInput(event.registrationSettings)
    : createDefaultRegistrationSettingsInput();

  return {
    registrationEnabled: src.registrationEnabled,
    capacityMode: src.capacityMode,
    maxCapacityStr:
      src.capacityMode === "limited" && src.maxCapacity !== null ? String(src.maxCapacity) : "",
    lowSpotsThresholdStr: String(src.lowSpotsThreshold),
    memberPriceEurosStr: centsToEurosInput(src.memberPriceCents),
    externalPriceEurosStr: centsToEurosInput(src.externalPriceCents),
    allowExternalRegistration: src.allowExternalRegistration,
    memberEligibleTiers: [...src.memberEligibleTiers],
    memberEligiblePlanCodesStr: formatPlanCodesInput(src.memberEligiblePlanCodes),
    registrationDeadlineInput: formatRegistrationDeadlineToParisInput(src.registrationDeadline),
    cancellationDeadlineHoursStr: String(src.cancellationDeadlineHours),
    maxParticipantsPerBookingStr: String(src.maxParticipantsPerBooking),
  };
}

function parseIntegerField(
  raw: string,
  fallback: number,
  label: string
): { ok: true; value: number } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: fallback };
  }
  if (!/^-?\d+$/.test(trimmed)) {
    return { ok: false, error: `${label} doit être un nombre entier.` };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed)) {
    return { ok: false, error: `${label} est invalide.` };
  }
  return { ok: true, value: parsed };
}

function buildRegistrationSettingsInputFromForm(
  form: RegistrationSettingsFormState
):
  | { ok: true; input: EventRegistrationSettingsInput }
  | { ok: false; field: string; error: string } {
  let maxCapacity: number | null = null;
  if (form.capacityMode === "limited") {
    const trimmedCap = form.maxCapacityStr.trim();
    if (!trimmedCap || !/^\d+$/.test(trimmedCap)) {
      return {
        ok: false,
        field: "maxCapacity",
        error: "Le nombre maximum de places doit être un entier strictement positif.",
      };
    }
    maxCapacity = Number.parseInt(trimmedCap, 10);
  }

  const lowSpotsRes = parseIntegerField(
    form.lowSpotsThresholdStr,
    5,
    "Le seuil « Dernières places »"
  );
  if (!lowSpotsRes.ok) return { ok: false, field: "lowSpotsThreshold", error: lowSpotsRes.error };

  const cancelHoursRes = parseIntegerField(
    form.cancellationDeadlineHoursStr,
    24,
    "Le délai d'annulation"
  );
  if (!cancelHoursRes.ok) {
    return { ok: false, field: "cancellationDeadlineHours", error: cancelHoursRes.error };
  }

  const maxPerBookingRes = parseIntegerField(
    form.maxParticipantsPerBookingStr,
    10,
    "Le maximum de participants par dossier"
  );
  if (!maxPerBookingRes.ok) {
    return { ok: false, field: "maxParticipantsPerBooking", error: maxPerBookingRes.error };
  }

  const memberPriceRes = eurosInputToCents(form.memberPriceEurosStr);
  if (!memberPriceRes.ok) {
    return { ok: false, field: "memberPrice", error: `Tarif membre : ${memberPriceRes.error}` };
  }

  const externalPriceRes = eurosInputToCents(form.externalPriceEurosStr);
  if (!externalPriceRes.ok) {
    return {
      ok: false,
      field: "externalPrice",
      error: `Tarif extérieur : ${externalPriceRes.error}`,
    };
  }

  const deadlineRes = parseParisInputToTimestamptz(
    form.registrationDeadlineInput.trim() || null,
    "La date limite d'inscription"
  );
  if (!deadlineRes.ok) {
    return {
      ok: false,
      field: "registrationDeadline",
      error: deadlineRes.error || "Date limite d'inscription invalide.",
    };
  }

  return {
    ok: true,
    input: {
      registrationEnabled: form.registrationEnabled,
      capacityMode: form.capacityMode,
      maxCapacity,
      lowSpotsThreshold: lowSpotsRes.value,
      memberPriceCents: memberPriceRes.cents,
      externalPriceCents: externalPriceRes.cents,
      allowExternalRegistration: form.allowExternalRegistration,
      memberEligibleTiers: form.memberEligibleTiers,
      memberEligiblePlanCodes: parsePlanCodesInput(form.memberEligiblePlanCodesStr),
      registrationDeadline: deadlineRes.iso,
      cancellationDeadlineHours: cancelHoursRes.value,
      maxParticipantsPerBooking: maxPerBookingRes.value,
    },
  };
}

function isSafeRelativeOrHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  try {
    const u = new URL(trimmed);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function deriveEditorialPriceFallback(
  reg?: EventRegistrationSettingsInput
): string {
  if (!reg || reg.memberPriceCents === null) return "Sur réservation";
  const m = reg.memberPriceCents === 0 ? "Gratuit" : formatCentsToEuros(reg.memberPriceCents);
  if (!reg.allowExternalRegistration || reg.externalPriceCents === null) {
    return `${m} (Membres)`;
  }
  const e = reg.externalPriceCents === 0 ? "Gratuit" : formatCentsToEuros(reg.externalPriceCents);
  if (reg.memberPriceCents === reg.externalPriceCents) {
    return m;
  }
  return `${m} (Membres) / ${e} (Externes)`;
}

function mapValidationCodeToField(code?: string): string | null {
  switch (code) {
    case "CAPACITY_REQUIRED":
    case "CAPACITY_BELOW_CONFIRMED":
    case "CAPACITY_MODE_LOCKED":
      return "maxCapacity";
    case "MEMBER_PRICE_REQUIRED":
    case "PRICE_NEGATIVE":
      return "memberPrice";
    case "EXTERNAL_PRICE_REQUIRED":
      return "externalPrice";
    case "INVALID_LOW_SPOTS_THRESHOLD":
      return "lowSpotsThreshold";
    case "INVALID_REGISTRATION_DEADLINE":
    case "DEADLINE_REQUIRES_TWO_STEP_SAVE":
      return "registrationDeadline";
    case "INVALID_CANCELLATION_HOURS":
      return "cancellationDeadlineHours";
    case "INVALID_MAX_PARTICIPANTS":
      return "maxParticipantsPerBooking";
    case "INVALID_ELIGIBLE_TIERS":
      return "eligibility";
    default:
      return null;
  }
}

export default function EventEditorModal({
  event,
  onClose,
  onPartialSync,
  onSuccess,
}: EventEditorModalProps) {
  // Suit l'identifiant réel en base (bascule automatiquement en mode édition en cas de sauvegarde partielle)
  const [persistedEventId, setPersistedEventId] = useState<string | null>(event?.id ?? null);
  const [persistedSlug, setPersistedSlug] = useState<string>(event?.slug || "");
  const [confirmedCount, setConfirmedCount] = useState<number>(
    event?.confirmedRegistrationsCount ?? 0
  );
  const [cancelledAt] = useState<string | null>(event?.registrationSettings?.cancelledAt ?? null);
  const [cancellationReason] = useState<string | null>(
    event?.registrationSettings?.cancellationReason ?? null
  );

  const isEditing = Boolean(persistedEventId);
  const isEventCancelled = event?.status === "cancelled" || Boolean(cancelledAt);

  // 1. Informations essentielles
  const [title, setTitle] = useState(event?.title || "");
  const [category, setCategory] = useState<EventCategory>(event?.category || "stage");
  const [status, setStatus] = useState<EventStatus>(event?.status || "published");
  const [startsAtInput, setStartsAtInput] = useState(() =>
    formatTimestamptzToParisInput(event?.startsAt)
  );
  const [endsAtInput, setEndsAtInput] = useState(() =>
    formatTimestamptzToParisInput(event?.endsAt)
  );
  const [location, setLocation] = useState(event?.location || DEFAULT_LOCATION);
  const [coach, setCoach] = useState(event?.coach || DEFAULT_COACH);

  // 2. Paramètres d'inscription (capacité manuelle & tarifs réels)
  const [registrationForm, setRegistrationForm] = useState<RegistrationSettingsFormState>(() =>
    initRegistrationFormState(event)
  );

  // 3. Contenu & mise en avant
  const [description, setDescription] = useState(event?.description || "");
  const [highlights, setHighlights] = useState<string[]>(() =>
    event?.highlights && event.highlights.length > 0 ? [...event.highlights] : []
  );
  const [isFeatured, setIsFeatured] = useState<boolean>(Boolean(event?.isFeatured));

  // 4. Personnalisation de l'affichage (repliable — 100 % rétrocompatible)
  const initialAutoDate = formatEventParisDateDisplay(event?.startsAt);
  const initialAutoTime = formatEventParisTimeDisplay(event?.startsAt, event?.endsAt);
  const hasInitialCustomDate = Boolean(
    event?.date &&
      event.date !== "Date à venir" &&
      (!initialAutoDate || event.date.trim().toLowerCase() !== initialAutoDate.trim().toLowerCase())
  );
  const hasInitialCustomTime = Boolean(
    event?.time &&
      event.time !== "Horaires à venir" &&
      (!initialAutoTime || event.time.trim().toLowerCase() !== initialAutoTime.trim().toLowerCase())
  );

  const [categoryLabel, setCategoryLabel] = useState(
    event?.categoryLabel || CATEGORY_DEFAULT_LABELS[event?.category || "stage"]
  );
  const [categoryLabelCustomized, setCategoryLabelCustomized] = useState<boolean>(() =>
    Boolean(
      event?.categoryLabel &&
        event.categoryLabel !== CATEGORY_DEFAULT_LABELS[event.category]
    )
  );
  const [dateDisplay, setDateDisplay] = useState(hasInitialCustomDate ? event?.date || "" : "");
  const [timeDisplay, setTimeDisplay] = useState(hasInitialCustomTime ? event?.time || "" : "");
  const [price, setPrice] = useState(event?.price || "");
  const [spots, setSpots] = useState(event?.spots || "");
  const [imageUrl, setImageUrl] = useState(event?.imageUrl || "");
  const [registrationUrl, setRegistrationUrl] = useState(
    event?.registrationUrl || DEFAULT_REGISTRATION_URL
  );
  const [displayOptionsOpen, setDisplayOptionsOpen] = useState<boolean>(() =>
    Boolean(event?.imageUrl)
  );

  // États UI & validation
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({});
  const [partialReport, setPartialReport] = useState<EventSaveOperationReport | null>(null);

  const formBodyRef = useRef<HTMLDivElement | null>(null);

  // Fermeture sur Échap et verrouillage du scroll de la page
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSaving) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isSaving, onClose]);

  // Aperçu temps réel du libellé date/horaires dérivé automatiquement des dates réelles
  const schedulePreview = useMemo(() => {
    if (!startsAtInput.trim()) return null;
    const check = validateEventScheduleDates(
      startsAtInput.trim() || null,
      endsAtInput.trim() || null
    );
    if (!check.ok) {
      return { ok: false as const, error: check.error };
    }
    if (!check.startsAt) {
      return null;
    }
    const derivedDate = formatEventParisDateDisplay(check.startsAt);
    const derivedTime = formatEventParisTimeDisplay(check.startsAt, check.endsAt);
    return {
      ok: true as const,
      dateText: derivedDate,
      timeText: derivedTime,
    };
  }, [startsAtInput, endsAtInput]);

  const hasCustomDisplayOverrides = Boolean(
    categoryLabelCustomized ||
      dateDisplay.trim() ||
      timeDisplay.trim() ||
      price.trim() ||
      spots.trim() ||
      imageUrl.trim() ||
      (registrationUrl.trim() && registrationUrl.trim() !== DEFAULT_REGISTRATION_URL)
  );

  const scrollToTop = () => {
    formBodyRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const clearFieldError = (field: string) => {
    if (!fieldErrors[field]) return;
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleCategoryChange = (cat: EventCategory) => {
    setCategory(cat);
    if (!categoryLabelCustomized) {
      setCategoryLabel(CATEGORY_DEFAULT_LABELS[cat]);
    }
  };

  const handleStatusChange = (nextStatus: EventStatus) => {
    if (isEventCancelled) return;
    setStatus(nextStatus);
    if (nextStatus !== "published" && registrationForm.registrationEnabled) {
      setRegistrationForm((prev) => ({ ...prev, registrationEnabled: false }));
    }
  };

  const handleHighlightChange = (index: number, val: string) => {
    setHighlights((prev) => prev.map((item, i) => (i === index ? val : item)));
  };

  const handleAddHighlight = () => {
    setHighlights((prev) => [...prev, ""]);
  };

  const handleRemoveHighlight = (index: number) => {
    setHighlights((prev) => prev.filter((_, i) => i !== index));
  };

  const handleFillDisplayFromSchedule = () => {
    const check = validateEventScheduleDates(startsAtInput || null, endsAtInput || null);
    if (!check.ok) {
      setFormError(check.error);
      setFieldErrors({ schedule: check.error });
      scrollToTop();
      return;
    }
    if (!check.startsAt) {
      const msg = "Renseignez d'abord la date et l'heure de début.";
      setFormError(msg);
      setFieldErrors({ schedule: msg });
      scrollToTop();
      return;
    }
    setFormError(null);
    clearFieldError("schedule");
    const derivedDate = formatEventParisDateDisplay(check.startsAt);
    const derivedTime = formatEventParisTimeDisplay(check.startsAt, check.endsAt);
    if (derivedDate) setDateDisplay(derivedDate);
    if (derivedTime) setTimeDisplay(derivedTime);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const nextFieldErrors: Partial<Record<string, string>> = {};

    if (!title.trim()) {
      nextFieldErrors.title = "Le titre de l'événement est obligatoire.";
      setFieldErrors(nextFieldErrors);
      setFormError(nextFieldErrors.title);
      scrollToTop();
      return;
    }

    const scheduleCheck = validateEventScheduleDates(
      startsAtInput.trim() || null,
      endsAtInput.trim() || null
    );
    if (!scheduleCheck.ok) {
      nextFieldErrors.schedule = scheduleCheck.error;
      setFieldErrors(nextFieldErrors);
      setFormError(scheduleCheck.error);
      scrollToTop();
      return;
    }

    if (imageUrl.trim() && !isSafeRelativeOrHttpUrl(imageUrl)) {
      const msg =
        "L'URL de l'image doit commencer par https://, http:// ou un chemin local (/...).";
      nextFieldErrors.imageUrl = msg;
      setDisplayOptionsOpen(true);
      setFieldErrors(nextFieldErrors);
      setFormError(msg);
      scrollToTop();
      return;
    }

    if (registrationUrl.trim() && !isSafeRelativeOrHttpUrl(registrationUrl)) {
      const msg =
        "Le lien de secours doit commencer par / (page interne) ou par https://.";
      nextFieldErrors.registrationUrl = msg;
      setDisplayOptionsOpen(true);
      setFieldErrors(nextFieldErrors);
      setFormError(msg);
      scrollToTop();
      return;
    }

    let registrationSettingsPayload: EventRegistrationSettingsInput | undefined = undefined;
    if (!isEventCancelled) {
      const parsedReg = buildRegistrationSettingsInputFromForm(registrationForm);
      if (!parsedReg.ok) {
        nextFieldErrors[parsedReg.field] = parsedReg.error;
        setFieldErrors(nextFieldErrors);
        setFormError(parsedReg.error);
        scrollToTop();
        return;
      }

      const clientValidation = validateEventRegistrationSettingsInput(parsedReg.input, {
        targetStatus: status,
        targetStartsAt: scheduleCheck.startsAt,
        confirmedCount,
        existingCancelledAt: cancelledAt,
      });
      if (!clientValidation.ok) {
        const mappedField = mapValidationCodeToField(clientValidation.code);
        if (mappedField) nextFieldErrors[mappedField] = clientValidation.error;
        setFieldErrors(nextFieldErrors);
        setFormError(clientValidation.error);
        scrollToTop();
        return;
      }

      registrationSettingsPayload = clientValidation.normalized;
    }

    setIsSaving(true);
    setFormError(null);
    setFieldErrors({});
    setPartialReport(null);

    const resolvedDateDisplay =
      dateDisplay.trim() ||
      formatEventParisDateDisplay(scheduleCheck.startsAt) ||
      "Date à venir";
    const resolvedTimeDisplay =
      timeDisplay.trim() ||
      formatEventParisTimeDisplay(scheduleCheck.startsAt, scheduleCheck.endsAt) ||
      "Horaires à venir";
    const resolvedPrice =
      price.trim() || deriveEditorialPriceFallback(registrationSettingsPayload);
    const resolvedCategoryLabel =
      categoryLabel.trim() || CATEGORY_DEFAULT_LABELS[category] || "Stage Technique";
    const resolvedImageUrl = imageUrl.trim() || null;

    const payload: EventMutationPayload = {
      title: title.trim(),
      slug: persistedSlug.trim() || undefined,
      category,
      categoryLabel: resolvedCategoryLabel,
      status,
      isFeatured: isEventCancelled ? false : isFeatured,
      dateDisplay: resolvedDateDisplay,
      timeDisplay: resolvedTimeDisplay,
      startsAt: scheduleCheck.startsAt,
      endsAt: scheduleCheck.endsAt,
      location: location.trim() || "Striking Camp Marseille",
      coach: coach.trim() || DEFAULT_COACH,
      price: resolvedPrice,
      spots: spots.trim() || null,
      description: description.trim() || "",
      highlights: highlights.map((h) => h.trim()).filter(Boolean),
      registrationUrl: registrationUrl.trim() || DEFAULT_REGISTRATION_URL,
      imageUrl: resolvedImageUrl,
      ...(registrationSettingsPayload ? { registrationSettings: registrationSettingsPayload } : {}),
    };

    try {
      if (isEditing && persistedEventId) {
        const res = await updateEventServerAction(persistedEventId, payload);
        const report = res.operationReport ?? null;

        if (!res.success) {
          if (res.data && report && (report.eventSaved || report.registrationSettingsSaved)) {
            const realId = res.data.id || persistedEventId;
            const synced: ClubEvent = {
              ...(event || {
                id: realId,
                title: payload.title,
                slug: res.data.slug,
                category: payload.category,
                categoryLabel: resolvedCategoryLabel,
                status: res.data.status,
                date: payload.dateDisplay,
                time: payload.timeDisplay,
                location: payload.location,
                coach: payload.coach,
                price: payload.price,
                description: payload.description,
                highlights: payload.highlights,
              }),
              id: realId,
              slug: res.data.slug || persistedSlug || event?.slug || "",
              status: report.eventSaved ? res.data.status : (event?.status ?? res.data.status),
              startsAt: report.eventSaved
                ? res.data.startsAt
                : (event?.startsAt ?? res.data.startsAt),
              endsAt: report.eventSaved ? res.data.endsAt : (event?.endsAt ?? res.data.endsAt),
              ...(report.eventSaved
                ? {
                    title: payload.title,
                    category: payload.category,
                    categoryLabel: resolvedCategoryLabel,
                    isFeatured: payload.isFeatured,
                    date: payload.dateDisplay,
                    time: payload.timeDisplay,
                    location: payload.location,
                    coach: payload.coach,
                    price: payload.price,
                    spots: payload.spots || undefined,
                    description: payload.description,
                    highlights: payload.highlights,
                    registrationUrl: payload.registrationUrl || undefined,
                    imageUrl: resolvedImageUrl || undefined,
                  }
                : {}),
              registrationSettings:
                res.data.registrationSettings !== undefined
                  ? res.data.registrationSettings
                  : event?.registrationSettings,
              confirmedRegistrationsCount:
                res.data.confirmedRegistrationsCount !== undefined
                  ? res.data.confirmedRegistrationsCount
                  : confirmedCount,
            };

            setPersistedEventId(realId);
            if (res.data.slug) setPersistedSlug(res.data.slug);
            if (res.data.confirmedRegistrationsCount !== undefined) {
              setConfirmedCount(res.data.confirmedRegistrationsCount);
            }
            onPartialSync(synced, false, persistedEventId);
            setPartialReport(report);
            setFormError(null);
            scrollToTop();
          } else {
            const mappedField = mapValidationCodeToField(res.code);
            if (mappedField && res.error) {
              setFieldErrors({ [mappedField]: res.error });
            }
            setFormError(res.error || "Erreur lors de la mise à jour.");
            scrollToTop();
          }
          setIsSaving(false);
          return;
        }

        const realId = res.data?.id || persistedEventId;
        const updated: ClubEvent = {
          ...(event || {
            id: realId,
            title: payload.title,
            slug: res.data?.slug || persistedSlug,
            category: payload.category,
            categoryLabel: resolvedCategoryLabel,
            status: res.data?.status || payload.status,
            date: payload.dateDisplay,
            time: payload.timeDisplay,
            location: payload.location,
            coach: payload.coach,
            price: payload.price,
            description: payload.description,
            highlights: payload.highlights,
          }),
          id: realId,
          title: payload.title,
          slug: res.data?.slug || payload.slug || persistedSlug || event?.slug || "",
          category: payload.category,
          categoryLabel: resolvedCategoryLabel,
          status: res.data?.status || payload.status,
          isFeatured: payload.isFeatured,
          date: payload.dateDisplay,
          time: payload.timeDisplay,
          startsAt: res.data ? res.data.startsAt : scheduleCheck.startsAt,
          endsAt: res.data ? res.data.endsAt : scheduleCheck.endsAt,
          location: payload.location,
          coach: payload.coach,
          price: payload.price,
          spots: payload.spots || undefined,
          description: payload.description,
          highlights: payload.highlights,
          registrationUrl: payload.registrationUrl || undefined,
          imageUrl: resolvedImageUrl || undefined,
          registrationSettings:
            res.data?.registrationSettings !== undefined
              ? res.data.registrationSettings
              : event?.registrationSettings,
          confirmedRegistrationsCount:
            res.data?.confirmedRegistrationsCount !== undefined
              ? res.data.confirmedRegistrationsCount
              : confirmedCount,
        };

        onSuccess(updated, false, persistedEventId, res.message);
      } else {
        const res = await createEventServerAction(payload);
        const report = res.operationReport ?? null;

        if (!res.success || !res.data) {
          if (res.data && report?.eventSaved) {
            const createdPartial: ClubEvent = {
              id: res.data.id,
              title: payload.title,
              slug: res.data.slug || payload.slug || `evt-${Date.now()}`,
              category: payload.category,
              categoryLabel: resolvedCategoryLabel,
              status: res.data.status || payload.status,
              isFeatured: payload.isFeatured,
              date: payload.dateDisplay,
              time: payload.timeDisplay,
              startsAt: res.data.startsAt,
              endsAt: res.data.endsAt,
              location: payload.location,
              coach: payload.coach,
              price: payload.price,
              spots: payload.spots || undefined,
              description: payload.description,
              highlights: payload.highlights,
              registrationUrl: payload.registrationUrl || undefined,
              imageUrl: resolvedImageUrl || undefined,
              registrationSettings: res.data.registrationSettings ?? null,
              confirmedRegistrationsCount: res.data.confirmedRegistrationsCount ?? 0,
            };

            setPersistedEventId(res.data.id);
            setPersistedSlug(createdPartial.slug);
            onPartialSync(createdPartial, true);
            setPartialReport(report);
            setFormError(null);
            scrollToTop();
          } else {
            const mappedField = mapValidationCodeToField(res.code);
            if (mappedField && res.error) {
              setFieldErrors({ [mappedField]: res.error });
            }
            setFormError(res.error || "Erreur lors de la création.");
            scrollToTop();
          }
          setIsSaving(false);
          return;
        }

        const created: ClubEvent = {
          id: res.data.id,
          title: payload.title,
          slug: res.data.slug || payload.slug || `evt-${Date.now()}`,
          category: payload.category,
          categoryLabel: resolvedCategoryLabel,
          status: res.data.status || payload.status,
          isFeatured: payload.isFeatured,
          date: payload.dateDisplay,
          time: payload.timeDisplay,
          startsAt: res.data.startsAt,
          endsAt: res.data.endsAt,
          location: payload.location,
          coach: payload.coach,
          price: payload.price,
          spots: payload.spots || undefined,
          description: payload.description,
          highlights: payload.highlights,
          registrationUrl: payload.registrationUrl || undefined,
          imageUrl: resolvedImageUrl || undefined,
          registrationSettings: res.data.registrationSettings ?? null,
          confirmedRegistrationsCount: res.data.confirmedRegistrationsCount ?? 0,
        };

        onSuccess(created, true, undefined, res.message);
      }
    } catch (err) {
      setFormError((err as Error)?.message || "Erreur inattendue lors de l'enregistrement.");
      scrollToTop();
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-brand-black/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-editor-modal-title"
    >
      <div className="bg-[#0c1322] border border-brand-white/15 rounded-2xl max-w-3xl w-full max-h-[92vh] shadow-2xl flex flex-col overflow-hidden">
        {/* En-tête fixe */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-brand-white/10 bg-[#070c16] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="p-2 rounded-lg bg-brand-blue/10 text-brand-blue border border-brand-blue/20 shrink-0">
              <Calendar size={18} />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3
                  id="event-editor-modal-title"
                  className="text-base sm:text-lg font-heading font-bold uppercase tracking-wider text-brand-white truncate"
                >
                  {isEditing ? "Modifier l'événement" : "Nouvel événement"}
                </h3>
                {isEditing && (
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                      status === "published"
                        ? "bg-[#22c55e]/15 text-[#4ade80] border-[#22c55e]/30"
                        : status === "draft"
                          ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                          : status === "cancelled"
                            ? "bg-red-500/15 text-red-300 border-red-500/30"
                            : "bg-brand-white/10 text-brand-white/60 border-brand-white/15"
                    }`}
                  >
                    {status === "published"
                      ? "En ligne"
                      : status === "draft"
                        ? "Brouillon"
                        : status === "cancelled"
                          ? "Annulé"
                          : "Terminé"}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-brand-white/50 truncate">
                {isEditing
                  ? confirmedCount > 0
                    ? `${confirmedCount} inscrit${confirmedCount > 1 ? "s" : ""} confirmé${confirmedCount > 1 ? "s" : ""}`
                    : "Modifiez les informations puis enregistrez vos changements."
                  : "Renseignez l'essentiel pour créer et publier votre événement rapidement."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Fermer la fenêtre"
            className="p-1.5 rounded-lg text-brand-white/60 hover:text-brand-white hover:bg-brand-white/10 transition-colors cursor-pointer disabled:opacity-40"
          >
            <X size={18} />
          </button>
        </div>

        {/* Formulaire avec corps scrollable + pied de modale fixe */}
        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0">
          <div ref={formBodyRef} className="p-5 sm:p-6 space-y-6 overflow-y-auto flex-1">
            {/* Bandeau de sauvegarde partielle (Phase 2.1 préservée intégralement) */}
            {partialReport && (
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs space-y-2">
                <p className="font-heading font-bold uppercase tracking-wider text-amber-300">
                  Sauvegarde incomplète — veuillez corriger puis réessayer
                </p>
                <div className="space-y-1.5">
                  {partialReport.eventSaved ? (
                    <div className="flex items-start gap-2 text-[#4ade80]">
                      <CheckCircle2 size={14} className="shrink-0 mt-0.5" />
                      <span>
                        <strong>Réussi :</strong> les informations de l&apos;événement ont bien été
                        enregistrées.
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2 text-red-300">
                      <AlertCircle size={14} className="shrink-0 mt-0.5" />
                      <span>
                        <strong>Échec événement :</strong>{" "}
                        {partialReport.eventError ||
                          "Les informations de l'événement n'ont pas pu être enregistrées."}
                      </span>
                    </div>
                  )}

                  {partialReport.registrationSettingsAttempted &&
                    (partialReport.registrationSettingsSaved ? (
                      <div className="flex items-start gap-2 text-[#4ade80]">
                        <CheckCircle2 size={14} className="shrink-0 mt-0.5" />
                        <span>
                          <strong>Réussi :</strong> les paramètres d&apos;inscription ont bien été
                          enregistrés.
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-start gap-2 text-red-300">
                        <AlertCircle size={14} className="shrink-0 mt-0.5" />
                        <span>
                          <strong>Échec paramètres d&apos;inscription :</strong>{" "}
                          {partialReport.registrationSettingsError ||
                            "Les paramètres d'inscription n'ont pas pu être enregistrés."}
                        </span>
                      </div>
                    ))}
                </div>
                <p className="text-[11px] text-brand-white/60">
                  Vos saisies sont conservées : corrigez le champ concerné puis cliquez sur
                  « Enregistrer les modifications ».
                </p>
              </div>
            )}

            {/* Bandeau d'erreur global */}
            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-500/10 border border-red-500/35 text-red-200 text-xs"
              >
                <AlertCircle size={15} className="shrink-0 mt-0.5 text-red-400" />
                <span>{formError}</span>
              </div>
            )}

            {/* ───────────────────────────────────────────────────────────────
                SECTION 1 : INFORMATIONS ESSENTIELLES
               ─────────────────────────────────────────────────────────────── */}
            <section className="rounded-xl bg-[#070c16]/45 border border-brand-white/10 p-4 sm:p-5 space-y-4">
              <div>
                <h4 className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue">
                  1. Informations essentielles
                </h4>
                <p className="text-[11px] text-brand-white/55 mt-0.5">
                  Titre, type, statut de publication, dates et lieu de l&apos;événement.
                </p>
              </div>

              {/* Titre */}
              <div>
                <label
                  htmlFor="event-title"
                  className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
                >
                  Titre de l&apos;événement <span className="text-brand-blue">*</span>
                </label>
                <input
                  id="event-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    clearFieldError("title");
                  }}
                  placeholder="Ex : Stage Technique Muay Thaï & Corps-à-Corps"
                  className={`w-full bg-[#070c16] border rounded-lg px-3.5 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue ${
                    fieldErrors.title ? "border-red-500/60" : "border-brand-white/10"
                  }`}
                />
                {fieldErrors.title && (
                  <p className="text-[11px] text-red-300 mt-1">{fieldErrors.title}</p>
                )}
              </div>

              {/* Catégorie + Statut */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="event-category"
                    className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
                  >
                    Catégorie
                  </label>
                  <select
                    id="event-category"
                    value={category}
                    onChange={(e) => handleCategoryChange(e.target.value as EventCategory)}
                    className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2.5 text-xs text-brand-white focus:outline-none focus:border-brand-blue"
                  >
                    <option value="stage">Stage</option>
                    <option value="camp">Camp Intensif</option>
                    <option value="special">Événement Spécial</option>
                    <option value="passe">Événement Passé</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="event-status"
                    className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
                  >
                    Statut de publication
                  </label>
                  <select
                    id="event-status"
                    value={status}
                    disabled={isEventCancelled}
                    onChange={(e) => handleStatusChange(e.target.value as EventStatus)}
                    className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2.5 text-xs text-brand-white focus:outline-none focus:border-brand-blue disabled:opacity-50"
                  >
                    <option value="published">Publié (visible sur le site)</option>
                    <option value="draft">Brouillon (masqué du public)</option>
                    <option value="completed">Terminé / Passé</option>
                    {isEventCancelled && (
                      <option value="cancelled">Annulé (verrouillé)</option>
                    )}
                  </select>
                </div>
              </div>

              {/* Dates & heures réelles (Europe/Paris) */}
              <div className="space-y-2.5 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="event-starts-at"
                        className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80"
                      >
                        Début (heure de Paris)
                      </label>
                      {startsAtInput && (
                        <button
                          type="button"
                          onClick={() => {
                            setStartsAtInput("");
                            setEndsAtInput("");
                            clearFieldError("schedule");
                          }}
                          className="text-[10px] text-brand-white/40 hover:text-red-300 uppercase font-semibold cursor-pointer"
                        >
                          Effacer
                        </button>
                      )}
                    </div>
                    <input
                      id="event-starts-at"
                      type="datetime-local"
                      value={startsAtInput}
                      onChange={(e) => {
                        setStartsAtInput(e.target.value);
                        clearFieldError("schedule");
                      }}
                      className={`w-full bg-[#070c16] border rounded-lg px-3 py-2.5 text-xs text-brand-white focus:outline-none focus:border-brand-blue [color-scheme:dark] ${
                        fieldErrors.schedule ? "border-red-500/60" : "border-brand-white/10"
                      }`}
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="event-ends-at"
                        className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80"
                      >
                        Fin (optionnel)
                      </label>
                      {endsAtInput && (
                        <button
                          type="button"
                          onClick={() => {
                            setEndsAtInput("");
                            clearFieldError("schedule");
                          }}
                          className="text-[10px] text-brand-white/40 hover:text-red-300 uppercase font-semibold cursor-pointer"
                        >
                          Effacer
                        </button>
                      )}
                    </div>
                    <input
                      id="event-ends-at"
                      type="datetime-local"
                      value={endsAtInput}
                      min={startsAtInput || undefined}
                      onChange={(e) => {
                        setEndsAtInput(e.target.value);
                        clearFieldError("schedule");
                      }}
                      className={`w-full bg-[#070c16] border rounded-lg px-3 py-2.5 text-xs text-brand-white focus:outline-none focus:border-brand-blue [color-scheme:dark] ${
                        fieldErrors.schedule ? "border-red-500/60" : "border-brand-white/10"
                      }`}
                    />
                  </div>
                </div>

                {fieldErrors.schedule ? (
                  <p className="text-[11px] text-red-300">{fieldErrors.schedule}</p>
                ) : schedulePreview && schedulePreview.ok && schedulePreview.dateText ? (
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-brand-blue/5 border border-brand-blue/20 text-[11px] text-brand-white/75">
                    <Clock size={12} className="text-brand-blue shrink-0" />
                    <span>
                      Affichage automatique ({EVENT_TIMEZONE}) :{" "}
                      <strong className="text-brand-white">{schedulePreview.dateText}</strong>
                      {schedulePreview.timeText ? ` • ${schedulePreview.timeText}` : ""}
                    </span>
                  </div>
                ) : schedulePreview && !schedulePreview.ok ? (
                  <p className="text-[11px] text-amber-300">{schedulePreview.error}</p>
                ) : (
                  <p className="text-[10px] text-brand-white/45">
                    Requise pour ouvrir les inscriptions en ligne. Le texte de date et d&apos;horaire affiché aux visiteurs est généré automatiquement.
                  </p>
                )}
              </div>

              {/* Lieu + Coach */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="event-location"
                    className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
                  >
                    Lieu
                  </label>
                  <input
                    id="event-location"
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder={DEFAULT_LOCATION}
                    className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                  />
                </div>

                <div>
                  <label
                    htmlFor="event-coach"
                    className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
                  >
                    Coach / Intervenant
                  </label>
                  <input
                    id="event-coach"
                    type="text"
                    value={coach}
                    onChange={(e) => setCoach(e.target.value)}
                    placeholder={DEFAULT_COACH}
                    className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                  />
                </div>
              </div>
            </section>

            {/* ───────────────────────────────────────────────────────────────
                SECTION 2 : INSCRIPTIONS, CAPACITÉ (MANUELLE) & TARIFS
               ─────────────────────────────────────────────────────────────── */}
            <section className="rounded-xl bg-[#070c16]/45 border border-brand-white/10 p-4 sm:p-5">
              <EventRegistrationSettingsSection
                value={registrationForm}
                onChange={(next) => {
                  setRegistrationForm(next);
                  setFieldErrors((prev) => {
                    const cleaned = { ...prev };
                    delete cleaned.maxCapacity;
                    delete cleaned.memberPrice;
                    delete cleaned.externalPrice;
                    delete cleaned.lowSpotsThreshold;
                    delete cleaned.registrationDeadline;
                    delete cleaned.cancellationDeadlineHours;
                    delete cleaned.maxParticipantsPerBooking;
                    delete cleaned.eligibility;
                    return cleaned;
                  });
                }}
                eventStatus={status}
                startsAtInput={startsAtInput}
                confirmedRegistrationsCount={confirmedCount}
                cancelledAt={cancelledAt}
                cancellationReason={cancellationReason}
                isEditing={isEditing}
                fieldErrors={fieldErrors}
              />
            </section>

            {/* ───────────────────────────────────────────────────────────────
                SECTION 3 : CONTENU & MISE EN AVANT
               ─────────────────────────────────────────────────────────────── */}
            <section className="rounded-xl bg-[#070c16]/45 border border-brand-white/10 p-4 sm:p-5 space-y-4">
              <div>
                <h4 className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue">
                  3. Contenu &amp; visibilité
                </h4>
                <p className="text-[11px] text-brand-white/55 mt-0.5">
                  Présentation affichée aux visiteurs sur la page Événements.
                </p>
              </div>

              <div>
                <label
                  htmlFor="event-description"
                  className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
                >
                  Description
                </label>
                <textarea
                  id="event-description"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Présentez les objectifs, le public visé et le déroulé de l'événement..."
                  className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg p-3 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue leading-relaxed"
                />
              </div>

              {/* Points clés au programme */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80">
                    Points clés au programme (optionnel)
                  </span>
                  <button
                    type="button"
                    onClick={handleAddHighlight}
                    className="text-[11px] font-heading font-bold uppercase text-brand-blue hover:text-brand-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus size={12} /> Ajouter un point
                  </button>
                </div>

                {highlights.length === 0 ? (
                  <p className="text-[11px] text-brand-white/45 bg-[#070c16]/60 border border-dashed border-brand-white/10 rounded-lg px-3 py-2.5">
                    Aucun point clé ajouté. Cliquez sur « Ajouter un point » pour lister le programme en puces.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {highlights.map((hl, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <span className="text-[10px] text-brand-blue font-bold shrink-0">•</span>
                        <input
                          type="text"
                          value={hl}
                          onChange={(e) => handleHighlightChange(idx, e.target.value)}
                          placeholder="Ex : Travail du timing, sorties d'axe et mises en situation"
                          className="flex-1 bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveHighlight(idx)}
                          aria-label="Supprimer ce point clé"
                          className="p-1.5 text-brand-white/40 hover:text-red-400 transition-colors cursor-pointer"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Mise en avant */}
              <label
                className={`flex items-start gap-3 p-3 rounded-xl bg-[#070c16] border border-brand-white/10 transition-colors ${
                  isEventCancelled
                    ? "opacity-50 cursor-not-allowed"
                    : "cursor-pointer hover:border-brand-blue/30"
                }`}
              >
                <input
                  type="checkbox"
                  disabled={isEventCancelled}
                  checked={isEventCancelled ? false : isFeatured}
                  onChange={(e) => setIsFeatured(e.target.checked)}
                  className="mt-0.5 rounded border-brand-white/20 text-brand-blue focus:ring-brand-blue"
                />
                <div className="text-xs">
                  <span className="font-heading font-bold uppercase text-brand-white inline-flex items-center gap-1.5">
                    <Sparkles size={13} className="text-amber-400" />
                    Mettre en avant sur la page Événements
                  </span>
                  <p className="text-[11px] text-brand-white/55 mt-0.5">
                    {isEventCancelled
                      ? "Indisponible sur un événement annulé."
                      : "Affiche cet événement dans l'encadré principal en haut de la page publique (un seul événement vedette à la fois)."}
                  </p>
                </div>
              </label>
            </section>

            {/* ───────────────────────────────────────────────────────────────
                SECTION 4 (REPLIABLE) : PERSONNALISATION DE L'AFFICHAGE
                Conserve tous les champs éditoriaux & imageUrl sans encombrer le flux principal
               ─────────────────────────────────────────────────────────────── */}
            <section className="rounded-xl bg-[#070c16]/45 border border-brand-white/10 overflow-hidden">
              <button
                type="button"
                onClick={() => setDisplayOptionsOpen((prev) => !prev)}
                className="w-full flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 text-left hover:bg-brand-white/5 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Palette size={15} className="text-brand-blue shrink-0" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-heading font-bold uppercase tracking-wider text-brand-white/85">
                        Personnalisation de la fiche (optionnel)
                      </span>
                      {hasCustomDisplayOverrides && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-brand-blue/15 text-brand-blue border border-brand-blue/30">
                          Personnalisé
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-brand-white/45 truncate">
                      Image, badge, textes de date/horaires/tarif personnalisés ou lien externe de secours.
                    </p>
                  </div>
                </div>
                {displayOptionsOpen ? (
                  <ChevronDown size={16} className="text-brand-white/60 shrink-0" />
                ) : (
                  <ChevronRight size={16} className="text-brand-white/60 shrink-0" />
                )}
              </button>

              {displayOptionsOpen && (
                <div className="px-4 sm:px-5 pb-5 pt-3 border-t border-brand-white/5 space-y-4">
                  {/* Image d'illustration (corrige la perte silencieuse d'image_url à l'édition) */}
                  <div className="space-y-2">
                    <label
                      htmlFor="event-image-url"
                      className="flex items-center gap-1.5 text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80"
                    >
                      <ImageIcon size={13} className="text-brand-blue" />
                      Image d&apos;illustration (URL)
                    </label>
                    <input
                      id="event-image-url"
                      type="text"
                      value={imageUrl}
                      onChange={(e) => {
                        setImageUrl(e.target.value);
                        clearFieldError("imageUrl");
                      }}
                      placeholder="Ex : https://... ou /images/stage.jpg (optionnel)"
                      className={`w-full bg-[#070c16] border rounded-lg px-3.5 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue ${
                        fieldErrors.imageUrl ? "border-red-500/60" : "border-brand-white/10"
                      }`}
                    />
                    {fieldErrors.imageUrl && (
                      <p className="text-[11px] text-red-300">{fieldErrors.imageUrl}</p>
                    )}
                    {imageUrl.trim() && isSafeRelativeOrHttpUrl(imageUrl) && (
                      <div className="rounded-lg overflow-hidden border border-brand-white/10 max-w-xs">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={imageUrl.trim()}
                          alt="Aperçu de l'affiche"
                          className="w-full h-28 object-cover"
                        />
                      </div>
                    )}
                  </div>

                  {/* Badge + Lien de secours */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="event-category-label"
                        className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
                      >
                        Libellé du badge affiché
                      </label>
                      <input
                        id="event-category-label"
                        type="text"
                        value={categoryLabel}
                        onChange={(e) => {
                          setCategoryLabel(e.target.value);
                          setCategoryLabelCustomized(true);
                        }}
                        placeholder={CATEGORY_DEFAULT_LABELS[category]}
                        className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="event-registration-url"
                        className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
                      >
                        Lien de secours (si inscriptions en ligne non configurées)
                      </label>
                      <input
                        id="event-registration-url"
                        type="text"
                        value={registrationUrl}
                        onChange={(e) => {
                          setRegistrationUrl(e.target.value);
                          clearFieldError("registrationUrl");
                        }}
                        placeholder={DEFAULT_REGISTRATION_URL}
                        className={`w-full bg-[#070c16] border rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue ${
                          fieldErrors.registrationUrl
                            ? "border-red-500/60"
                            : "border-brand-white/10"
                        }`}
                      />
                      {fieldErrors.registrationUrl && (
                        <p className="text-[11px] text-red-300 mt-1">
                          {fieldErrors.registrationUrl}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Date & Horaires affichés personnalisés */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] font-semibold text-brand-white/60">
                        Surcharge libre de la date / des horaires affichés (laisser vide pour utiliser les dates réelles)
                      </span>
                      {startsAtInput && (
                        <button
                          type="button"
                          onClick={handleFillDisplayFromSchedule}
                          className="text-[11px] font-heading font-bold uppercase tracking-wider px-2.5 py-1 rounded-md bg-brand-blue/10 hover:bg-brand-blue/20 text-brand-blue border border-brand-blue/30 transition-colors cursor-pointer"
                        >
                          Reprendre depuis les dates réelles
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="event-date-display"
                          className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
                        >
                          Date affichée (texte libre)
                        </label>
                        <input
                          id="event-date-display"
                          type="text"
                          value={dateDisplay}
                          onChange={(e) => setDateDisplay(e.target.value)}
                          placeholder="Auto depuis la date de début"
                          className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="event-time-display"
                          className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
                        >
                          Horaires affichés (texte libre)
                        </label>
                        <input
                          id="event-time-display"
                          type="text"
                          value={timeDisplay}
                          onChange={(e) => setTimeDisplay(e.target.value)}
                          placeholder="Auto depuis les heures réelles"
                          className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Texte tarif & Mention éditoriale des places (distincts des réglages d'inscription) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="event-editorial-price"
                        className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
                      >
                        Texte tarif libre (secours)
                      </label>
                      <input
                        id="event-editorial-price"
                        type="text"
                        value={price}
                        onChange={(e) => setPrice(e.target.value)}
                        placeholder="Auto depuis les tarifs en € si renseignés"
                        className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                      />
                      <p className="text-[10px] text-brand-white/45 mt-1">
                        Sur le site public, les tarifs numériques de la section 2 sont prioritaires dès qu&apos;ils sont configurés.
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="event-editorial-spots"
                        className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5"
                      >
                        Mention éditoriale des places (texte libre)
                      </label>
                      <input
                        id="event-editorial-spots"
                        type="text"
                        value={spots}
                        onChange={(e) => setSpots(e.target.value)}
                        placeholder="Ex : Groupe réduit (optionnel)"
                        className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                      />
                      <p className="text-[10px] text-brand-white/45 mt-1">
                        Texte purement indicatif, indépendant de la capacité réelle gérée en section 2.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Pied de modale fixe (toujours accessible sur mobile et desktop) */}
          <div className="px-5 py-3.5 border-t border-brand-white/10 bg-[#070c16] shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-[11px] text-brand-white/55 flex items-center gap-2 min-w-0">
              {formError ? (
                <span className="text-red-300 flex items-center gap-1.5 truncate">
                  <AlertCircle size={13} className="shrink-0 text-red-400" />
                  <span className="truncate">{formError}</span>
                </span>
              ) : (
                <span className="flex items-center gap-1.5">
                  <Users size={12} className="text-brand-blue shrink-0" />
                  <span>
                    {registrationForm.registrationEnabled && !isEventCancelled
                      ? "Inscriptions en ligne ouvertes à l'enregistrement"
                      : "Inscriptions en ligne fermées"}
                  </span>
                </span>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving}
                className="px-4 py-2 text-xs font-semibold uppercase tracking-wider text-brand-white/70 hover:text-brand-white bg-brand-white/5 hover:bg-brand-white/10 rounded-lg border border-brand-white/10 transition-colors cursor-pointer disabled:opacity-40"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 text-xs font-heading font-bold uppercase tracking-wider text-brand-black bg-brand-blue hover:bg-brand-white rounded-lg shadow-lg shadow-brand-blue/30 transition-colors cursor-pointer disabled:opacity-50"
              >
                {isSaving
                  ? "Enregistrement..."
                  : isEditing
                    ? "Enregistrer les modifications"
                    : "Créer l'événement"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
