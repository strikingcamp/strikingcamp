"use client";

import React, { useCallback, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import {
  Calendar,
  Clock,
  MapPin,
  Plus,
  Edit2,
  Trash2,
  Eye,
  CheckCircle2,
  AlertCircle,
  X,
  ExternalLink,
  Search,
  Check,
  User,
  Users,
} from "lucide-react";
import type { ClubEvent, EventCategory, EventStatus } from "@/data/events";
import {
  buildAdminEventScheduleSummary,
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
import EventRegistrationSettingsSection, {
  type RegistrationSettingsFormState,
} from "@/components/admin/EventRegistrationSettingsSection";
import {
  createEventServerAction,
  updateEventServerAction,
  deleteEventServerAction,
  togglePublishEventServerAction,
  toggleFeaturedEventServerAction,
  type EventMutationPayload,
} from "@/app/(admin)/admin/evenements/actions";
import {
  isValidUuid,
  type AdminEventRegistrationCounts,
  type AdminEventRegistrationsOverview,
} from "@/lib/supabase/event-registrations-admin";
import { getEventsRegistrationTotalCountsServerAction } from "@/app/(admin)/admin/evenements/registrations-actions";
import EventRegistrationsWorkspace from "@/components/admin/evenements/EventRegistrationsWorkspace";

interface AdminEvenementsViewProps {
  initialEvents: ClubEvent[];
  registrationLoadWarning?: string | null;
}

export default function AdminEvenementsView({
  initialEvents,
  registrationLoadWarning = null,
}: AdminEvenementsViewProps) {
  const [events, setEvents] = useState<ClubEvent[]>(initialEvents);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | EventStatus>("all");
  const [categoryFilter, setCategoryFilter] = useState<"all" | EventCategory>("all");

  // État de transition pour les Server Actions
  const [isPending, startTransition] = useTransition();

  // États des modales et de l'espace Participants & paiements (Phase 2.2)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<ClubEvent | null>(null);
  const [deleteModalEvent, setDeleteModalEvent] = useState<ClubEvent | null>(null);
  const [managedEventId, setManagedEventId] = useState<string | null>(null);
  const [registrationCountsByEventId, setRegistrationCountsByEventId] = useState<
    Record<string, AdminEventRegistrationCounts>
  >({});
  const [countsLoaded, setCountsLoaded] = useState(false);
  const [countsLoadFailed, setCountsLoadFailed] = useState(false);

  const refreshRegistrationCounts = useCallback(async (eventIds: string[]) => {
    const uuidIds = eventIds.filter((id) => isValidUuid(id));
    if (uuidIds.length === 0) {
      setCountsLoaded(true);
      setCountsLoadFailed(false);
      return;
    }

    const res = await getEventsRegistrationTotalCountsServerAction(uuidIds);
    if (res.success && res.data) {
      const countsMap = res.data;
      setRegistrationCountsByEventId(countsMap);
      setCountsLoaded(true);
      setCountsLoadFailed(false);
      setEvents((prev) =>
        prev.map((evt) => {
          const info = countsMap[evt.id];
          if (!info) return evt;
          return {
            ...evt,
            confirmedRegistrationsCount: info.confirmedCount,
          };
        })
      );
    } else {
      setCountsLoaded(true);
      setCountsLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    const initialIds = initialEvents.map((e) => e.id);
    const timer = setTimeout(() => {
      void refreshRegistrationCounts(initialIds);
    }, 0);
    return () => clearTimeout(timer);
  }, [initialEvents, refreshRegistrationCounts]);

  const handleOverviewLoaded = useCallback((overview: AdminEventRegistrationsOverview) => {
    const evtId = overview.event.id;
    setRegistrationCountsByEventId((prev) => ({
      ...prev,
      [evtId]: {
        totalCount: overview.indicators.totalParticipantsCount,
        confirmedCount: overview.indicators.confirmedParticipantsCount,
        cancelledCount: overview.indicators.cancelledParticipantsCount,
        hasAnyRegistrations: overview.indicators.hasAnyRegistrations,
      },
    }));
    setEvents((prev) =>
      prev.map((evt) =>
        evt.id === evtId
          ? {
              ...evt,
              status: overview.event.status,
              registrationSettings: overview.settings,
              confirmedRegistrationsCount: overview.indicators.confirmedParticipantsCount,
            }
          : evt
      )
    );
  }, []);

  const handleCloseRegistrationsWorkspace = useCallback(() => {
    setManagedEventId(null);
    void refreshRegistrationCounts(events.map((e) => e.id));
  }, [events, refreshRegistrationCounts]);

  // Vérifie si un événement peut être supprimé définitivement :
  // bloque dès qu'il est annulé OU possède au moins 1 inscription (confirmée OU annulée).
  const getEventDeleteProtection = (evt: ClubEvent) => {
    const isUuidEvent = isValidUuid(evt.id);
    const isCancelledEvt =
      evt.status === "cancelled" || Boolean(evt.registrationSettings?.cancelledAt);
    if (isCancelledEvt) {
      return {
        canDelete: false,
        reason: "Un événement annulé ne peut pas être supprimé définitivement.",
      };
    }

    const countsInfo = registrationCountsByEventId[evt.id];
    if (countsInfo?.hasAnyRegistrations || (evt.confirmedRegistrationsCount ?? 0) > 0) {
      return {
        canDelete: false,
        reason:
          "Suppression définitive bloquée : cet événement possède déjà des inscriptions (confirmées ou annulées). Conservez son historique.",
      };
    }

    if (isUuidEvent && (!countsLoaded || countsLoadFailed)) {
      return {
        canDelete: false,
        reason: countsLoadFailed
          ? "Suppression temporairement bloquée : impossible de vérifier l'absence d'inscriptions."
          : "Vérification des inscriptions existantes en cours...",
      };
    }

    return { canDelete: true, reason: "Supprimer cet événement" };
  };

  // Notification Toast
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  const showToast = (message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  // Filtrage des événements
  const filteredEvents = events.filter((evt) => {
    if (statusFilter !== "all" && evt.status !== statusFilter) return false;
    if (categoryFilter !== "all" && evt.category !== categoryFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchTitle = evt.title.toLowerCase().includes(q);
      const matchCoach = evt.coach.toLowerCase().includes(q);
      const matchLoc = evt.location.toLowerCase().includes(q);
      const matchCat = evt.categoryLabel.toLowerCase().includes(q);
      if (!matchTitle && !matchCoach && !matchLoc && !matchCat) return false;
    }
    return true;
  });

  // Métriques
  const totalCount = events.length;
  const publishedCount = events.filter((e) => e.status === "published").length;
  const draftCount = events.filter((e) => e.status === "draft").length;
  const featuredCount = events.filter((e) => e.isFeatured).length;

  // Ouvrir modal création
  const handleOpenCreate = () => {
    setEditingEvent(null);
    setIsModalOpen(true);
  };

  // Ouvrir modal modification
  const handleOpenEdit = (evt: ClubEvent) => {
    setEditingEvent(evt);
    setIsModalOpen(true);
  };

  // Bascule de publication rapide
  const handleTogglePublish = (evt: ClubEvent) => {
    if (evt.status === "cancelled") return;
    const nextStatus: "published" | "draft" = evt.status === "published" ? "draft" : "published";
    startTransition(async () => {
      const res = await togglePublishEventServerAction(evt.id, nextStatus);
      if (res.success) {
        const realId = res.data?.id || evt.id;
        setEvents((prev) =>
          prev.map((e) =>
            e.id === evt.id
              ? {
                  ...e,
                  id: realId,
                  status: res.data?.status || nextStatus,
                  registrationSettings:
                    res.data?.registrationSettings !== undefined
                      ? res.data.registrationSettings
                      : e.registrationSettings,
                  confirmedRegistrationsCount:
                    res.data?.confirmedRegistrationsCount !== undefined
                      ? res.data.confirmedRegistrationsCount
                      : e.confirmedRegistrationsCount,
                }
              : e
          )
        );
        showToast(res.message || "Statut mis à jour !");
      } else {
        showToast(res.error || "Erreur lors de la modification du statut.", "error");
      }
    });
  };

  // Bascule "Mis en avant"
  const handleToggleFeatured = (evt: ClubEvent) => {
    const nextFeatured = !evt.isFeatured;
    startTransition(async () => {
      const res = await toggleFeaturedEventServerAction(evt.id, nextFeatured);
      if (res.success) {
        const realId = res.data?.id || evt.id;
        setEvents((prev) =>
          prev.map((e) => {
            if (e.id === evt.id) return { ...e, id: realId, isFeatured: nextFeatured };
            if (nextFeatured) return { ...e, isFeatured: false }; // 1 seul featured à la fois
            return e;
          })
        );
        showToast(res.message || "Mise en avant mise à jour !");
      } else {
        showToast(res.error || "Erreur lors de la mise en avant.", "error");
      }
    });
  };

  // Confirmer suppression (double garde anti-suppression si inscriptions existantes)
  const handleConfirmDelete = () => {
    if (!deleteModalEvent) return;
    const protection = getEventDeleteProtection(deleteModalEvent);
    if (!protection.canDelete) {
      showToast(protection.reason, "error");
      setDeleteModalEvent(null);
      return;
    }
    startTransition(async () => {
      const res = await deleteEventServerAction(deleteModalEvent.id);
      if (res.success) {
        setEvents((prev) => prev.filter((e) => e.id !== deleteModalEvent.id));
        showToast("Événement supprimé avec succès.");
        setDeleteModalEvent(null);
      } else {
        showToast(res.error || "Erreur lors de la suppression.", "error");
      }
    });
  };

  // Vue dédiée « Participants & paiements » de l'événement sélectionné (Phase 2.2)
  const managedEvent = managedEventId
    ? events.find((e) => e.id === managedEventId) ?? null
    : null;

  if (managedEvent) {
    return (
      <EventRegistrationsWorkspace
        event={managedEvent}
        onBack={handleCloseRegistrationsWorkspace}
        onOverviewLoaded={handleOverviewLoaded}
      />
    );
  }

  return (
    <div className="space-y-8 font-sans">
      {/* Toast de confirmation */}
      {toast && (
        <div
          className={`fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-4 py-3 rounded-lg shadow-2xl border text-sm font-medium transition-all ${
            toast.type === "success"
              ? "bg-[#062419] border-[#22c55e]/40 text-[#4ade80]"
              : "bg-[#290d12] border-red-500/40 text-red-300"
          }`}
        >
          {toast.type === "success" ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* En-tête principal */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-brand-white/10 pb-6">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-lg bg-brand-blue/10 text-brand-blue border border-brand-blue/20">
              <Calendar size={20} />
            </span>
            <h1 className="text-3xl font-heading font-black uppercase tracking-wider text-brand-white">
              Gestion des <span className="text-brand-blue">Événements</span>
            </h1>
          </div>
          <p className="text-xs text-brand-white/60 mt-1.5 ml-11">
            Gérez les stages techniques, masterclasses et camps d'entraînement affichés en temps réel sur le site.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href="/evenements"
            target="_blank"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-brand-white/5 hover:bg-brand-white/10 text-brand-white text-xs font-semibold rounded-lg uppercase tracking-wider border border-brand-white/10 transition-colors"
          >
            <Eye size={14} /> Voir le site public
            <ExternalLink size={12} className="text-brand-white/40" />
          </Link>
          <button
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-2 px-4 py-2 bg-brand-blue hover:bg-brand-white text-brand-black text-xs font-heading font-bold rounded-lg uppercase tracking-wider transition-colors shadow-lg shadow-brand-blue/20"
          >
            <Plus size={16} /> Nouvel Événement
          </button>
        </div>
      </div>

      {/* Avertissement éventuel sur le chargement des paramètres d'inscription */}
      {registrationLoadWarning && (
        <div className="flex items-center gap-2.5 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
          <AlertCircle size={15} className="shrink-0 text-amber-300" />
          <span>{registrationLoadWarning}</span>
        </div>
      )}

      {/* Cartes de statistiques */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#0f172a]/60 border border-brand-white/10 rounded-xl p-4">
          <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-brand-white/50">
            Total Événements
          </p>
          <p className="text-2xl font-heading font-black text-brand-white mt-1">{totalCount}</p>
        </div>

        <div className="bg-[#0f172a]/60 border border-[#22c55e]/20 rounded-xl p-4">
          <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-[#22c55e]/70">
            Publiés en Ligne
          </p>
          <p className="text-2xl font-heading font-black text-[#4ade80] mt-1">{publishedCount}</p>
        </div>

        <div className="bg-[#0f172a]/60 border border-amber-500/20 rounded-xl p-4">
          <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-amber-400/70">
            Brouillons
          </p>
          <p className="text-2xl font-heading font-black text-amber-300 mt-1">{draftCount}</p>
        </div>

        <div className="bg-[#0f172a]/60 border border-brand-blue/20 rounded-xl p-4">
          <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-brand-blue/70">
            Vedette / En Avant
          </p>
          <p className="text-2xl font-heading font-black text-brand-blue mt-1">{featuredCount}</p>
        </div>
      </div>

      {/* Barre de filtres et recherche */}
      <div className="bg-[#0b1220] border border-brand-white/10 rounded-xl p-4 flex flex-col md:flex-row items-center justify-between gap-3">
        {/* Recherche */}
        <div className="relative w-full md:w-80">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-white/40" />
          <input
            type="text"
            placeholder="Rechercher par titre, coach..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg pl-9 pr-3 py-2 text-xs text-brand-white placeholder:text-brand-white/40 focus:outline-none focus:border-brand-blue/50"
          />
        </div>

        {/* Filtres statuts et catégories */}
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          {/* Statut */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "all" | EventStatus)}
            className="bg-[#070c16] border border-brand-white/10 text-xs text-brand-white rounded-lg px-3 py-2 focus:outline-none focus:border-brand-blue/50"
          >
            <option value="all">Tous les statuts</option>
            <option value="published">Publiés</option>
            <option value="draft">Brouillons</option>
            <option value="completed">Terminés / Passés</option>
            <option value="cancelled">Annulés</option>
          </select>

          {/* Catégorie */}
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as any)}
            className="bg-[#070c16] border border-brand-white/10 text-xs text-brand-white rounded-lg px-3 py-2 focus:outline-none focus:border-brand-blue/50"
          >
            <option value="all">Toutes les catégories</option>
            <option value="stage">Stages</option>
            <option value="camp">Camps</option>
            <option value="special">Événements spéciaux</option>
            <option value="passe">Passés</option>
          </select>
        </div>
      </div>

      {/* Grille des événements */}
      {filteredEvents.length === 0 ? (
        <div className="bg-[#0f172a]/40 border border-brand-white/10 border-dashed rounded-xl p-12 text-center space-y-3">
          <Calendar size={32} className="mx-auto text-brand-white/30" />
          <h3 className="text-sm font-heading font-bold uppercase text-brand-white">
            Aucun événement correspondant
          </h3>
          <p className="text-xs text-brand-white/50 max-w-sm mx-auto">
            Modifiez vos filtres ou créez votre premier événement en cliquant sur le bouton ci-dessus.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filteredEvents.map((evt) => {
            const isPublished = evt.status === "published";
            const isDraft = evt.status === "draft";
            const isCompleted = evt.status === "completed";
            const isCancelled = evt.status === "cancelled";
            const scheduleSummary = buildAdminEventScheduleSummary(evt.startsAt, evt.endsAt);
            const regSettings = evt.registrationSettings ?? null;
            const confirmedCount = evt.confirmedRegistrationsCount ?? 0;

            return (
              <div
                key={evt.id}
                className={`bg-[#0c1322] border rounded-2xl p-5 flex flex-col justify-between transition-all duration-200 hover:border-brand-blue/30 ${
                  evt.isFeatured
                    ? "border-brand-blue/50 shadow-[0_0_30px_rgba(47,174,224,0.1)]"
                    : "border-brand-white/10"
                }`}
              >
                <div className="space-y-3.5">
                  {/* Badges d'en-tête */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-wider bg-brand-blue/15 text-brand-blue border border-brand-blue/30">
                        {evt.categoryLabel}
                      </span>

                      {evt.isFeatured && (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-amber-500/20 text-amber-400 border border-amber-500/30">
                          En vedette
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {isPublished && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase text-[#4ade80] px-2 py-0.5 rounded bg-[#22c55e]/15 border border-[#22c55e]/30">
                          <Check size={12} />
                          En ligne
                        </span>
                      )}
                      {isDraft && (
                        <span className="text-[11px] font-bold uppercase text-amber-300 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30">
                          Brouillon
                        </span>
                      )}
                      {isCompleted && (
                        <span className="text-[11px] font-bold uppercase text-brand-white/50 px-2 py-0.5 rounded bg-brand-white/10 border border-brand-white/15">
                          Terminé
                        </span>
                      )}
                      {isCancelled && (
                        <span className="text-[11px] font-bold uppercase text-red-300 px-2 py-0.5 rounded bg-red-500/15 border border-red-500/30">
                          Annulé
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Titre */}
                  <h3 className="text-lg font-heading font-bold uppercase tracking-wider text-brand-white leading-snug">
                    {evt.title}
                  </h3>

                  {/* Description courte */}
                  <p className="text-xs text-brand-white/60 line-clamp-2 leading-relaxed">
                    {evt.description}
                  </p>

                  {/* Métadonnées essentielles */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-brand-white/5 text-xs text-brand-white/70">
                    <div className="flex items-center gap-2">
                      <Calendar size={13} className="text-brand-blue shrink-0" />
                      <span>{evt.date}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Clock size={13} className="text-brand-blue shrink-0" />
                      <span>{evt.time}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <MapPin size={13} className="text-brand-blue shrink-0" />
                      <span className="truncate">{evt.location}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <User size={13} className="text-brand-blue shrink-0" />
                      <span className="truncate">{evt.coach}</span>
                    </div>
                  </div>

                  {/* Tarif et places */}
                  <div className="flex items-center justify-between pt-2 text-xs">
                    <span className="font-heading font-bold uppercase text-brand-blue">
                      {evt.price}
                    </span>
                    {evt.spots && (
                      <span className="text-[#22c55e] font-semibold text-[11px]">
                        {evt.spots}
                      </span>
                    )}
                  </div>

                  {/* Indicateur date réelle TIMESTAMPTZ (Europe/Paris) + état inscriptions */}
                  <div className="pt-2 border-t border-brand-white/5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    {scheduleSummary.hasRealStartDate ? (
                      <span className="inline-flex items-center gap-1.5 text-brand-white/70">
                        <Clock size={12} className="text-brand-blue shrink-0" />
                        <span>
                          Planifié ({EVENT_TIMEZONE}) :{" "}
                          <strong className="text-brand-white font-semibold">
                            {scheduleSummary.startsAtParisFormatted}
                          </strong>
                          {scheduleSummary.endsAtParisFormatted
                            ? ` → ${scheduleSummary.endsAtParisFormatted}`
                            : ""}
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-amber-300/90">
                        <AlertCircle size={12} className="shrink-0" />
                        <span>Date réelle non définie (starts_at vide)</span>
                      </span>
                    )}

                    {regSettings && regSettings.capacityMode !== "unconfigured" ? (
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[10px] font-semibold ${
                          regSettings.registrationEnabled && !isCancelled
                            ? "bg-[#22c55e]/10 text-[#4ade80] border-[#22c55e]/30"
                            : "bg-brand-white/5 text-brand-white/60 border-brand-white/10"
                        }`}
                      >
                        <span>
                          {regSettings.registrationEnabled && !isCancelled
                            ? "Inscriptions ouvertes"
                            : "Inscriptions fermées"}
                        </span>
                        <span>•</span>
                        <span>
                          {regSettings.capacityMode === "limited" && regSettings.maxCapacity
                            ? `${confirmedCount}/${regSettings.maxCapacity} confirmés`
                            : `${confirmedCount} confirmé${confirmedCount > 1 ? "s" : ""}`}
                        </span>
                      </span>
                    ) : (
                      <span className="text-[10px] text-brand-white/40">
                        Inscriptions non configurées
                      </span>
                    )}
                  </div>
                </div>

                {/* Actions en pied de carte */}
                <div className="pt-4 mt-4 border-t border-brand-white/10 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    {/* Bascule Publication (masquée si l'événement est annulé) */}
                    {!isCancelled && (
                      <button
                        onClick={() => handleTogglePublish(evt)}
                        disabled={isPending}
                        className={`text-xs px-2.5 py-1.5 rounded font-heading font-bold uppercase tracking-wider transition-colors ${
                          isPublished
                            ? "bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30"
                            : "bg-[#22c55e]/10 hover:bg-[#22c55e]/20 text-[#4ade80] border border-[#22c55e]/30"
                        }`}
                        title={isPublished ? "Dépublier cet événement" : "Publier cet événement"}
                      >
                        {isPublished ? "Dépublier" : "Publier"}
                      </button>
                    )}

                    {/* Bascule Vedette (masquée sur événement annulé sauf pour retirer une vedette existante) */}
                    {(!isCancelled || evt.isFeatured) && (
                      <button
                        onClick={() => handleToggleFeatured(evt)}
                        disabled={isPending}
                        className={`text-xs px-2.5 py-1.5 rounded font-heading font-bold uppercase tracking-wider transition-colors ${
                          evt.isFeatured
                            ? "bg-brand-blue/20 text-brand-blue border border-brand-blue/40"
                            : "bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/60 border border-brand-white/10"
                        }`}
                        title={evt.isFeatured ? "Retirer de la vedette" : "Mettre en vedette"}
                      >
                        {evt.isFeatured ? "En vedette ★" : "Mettre en vedette"}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {/* Accès espace Participants & paiements (Phase 2.2) */}
                    <button
                      type="button"
                      onClick={() => setManagedEventId(evt.id)}
                      disabled={!isValidUuid(evt.id)}
                      title={
                        isValidUuid(evt.id)
                          ? "Consulter et gérer les participants et paiements de cet événement"
                          : "Enregistrez d'abord cet événement en base pour consulter ses inscriptions"
                      }
                      className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded font-heading font-bold uppercase tracking-wider bg-brand-blue/15 hover:bg-brand-blue/25 text-brand-blue border border-brand-blue/35 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Users size={13} />
                      <span>Participants &amp; paiements</span>
                    </button>

                    {/* Modifier */}
                    <button
                      onClick={() => handleOpenEdit(evt)}
                      className="p-1.5 rounded bg-brand-white/5 hover:bg-brand-white/10 text-brand-white border border-brand-white/10 transition-colors"
                      title="Modifier cet événement"
                    >
                      <Edit2 size={14} />
                    </button>

                    {/* Supprimer (protégé si l'événement est annulé ou possède des inscriptions confirmées ou annulées) */}
                    {(() => {
                      const delGuard = getEventDeleteProtection(evt);
                      return (
                        <button
                          type="button"
                          disabled={!delGuard.canDelete}
                          onClick={() => {
                            if (delGuard.canDelete) {
                              setDeleteModalEvent(evt);
                            }
                          }}
                          className="p-1.5 rounded bg-red-500/10 hover:enabled:bg-red-500/20 text-red-400 border border-red-500/20 transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
                          title={delGuard.reason}
                        >
                          <Trash2 size={14} />
                        </button>
                      );
                    })()}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODALE DE CRÉATION / MODIFICATION */}
      {isModalOpen && (
        <EventEditorModal
          key={editingEvent?.id ?? "new"}
          event={editingEvent}
          onClose={() => setIsModalOpen(false)}
          onPartialSync={(syncedEvent, wasNew, originalEventId) => {
            if (wasNew) {
              setEvents((prev) =>
                prev.some((e) => e.id === syncedEvent.id)
                  ? prev.map((e) => (e.id === syncedEvent.id ? syncedEvent : e))
                  : [syncedEvent, ...prev]
              );
            } else {
              setEvents((prev) =>
                prev.map((e) =>
                  e.id === syncedEvent.id || (originalEventId && e.id === originalEventId)
                    ? syncedEvent
                    : e
                )
              );
            }
          }}
          onSuccess={(savedEvent, isNew, originalEventId, successMessage) => {
            if (isNew) {
              setEvents((prev) =>
                prev.some((e) => e.id === savedEvent.id)
                  ? prev.map((e) => (e.id === savedEvent.id ? savedEvent : e))
                  : [savedEvent, ...prev]
              );
            } else {
              setEvents((prev) =>
                prev.map((e) =>
                  e.id === savedEvent.id || (originalEventId && e.id === originalEventId)
                    ? savedEvent
                    : e
                )
              );
            }
            setIsModalOpen(false);
            showToast(
              successMessage ||
                (isNew ? "Événement créé avec succès !" : "Événement mis à jour !"),
              "success"
            );
          }}
        />
      )}

      {/* MODALE DE CONFIRMATION DE SUPPRESSION */}
      {deleteModalEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-brand-black/80 backdrop-blur-sm">
          <div className="bg-[#0c1322] border border-red-500/30 rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <span className="p-2.5 rounded-full bg-red-500/10 text-red-400 border border-red-500/20">
                <AlertCircle size={22} />
              </span>
              <div>
                <h3 className="text-base font-heading font-bold uppercase tracking-wider text-brand-white">
                  Confirmer la suppression
                </h3>
                <p className="text-xs text-brand-white/60 mt-0.5">
                  Cette action est irréversible.
                </p>
              </div>
            </div>

            <p className="text-xs text-brand-white/80 leading-relaxed bg-[#070c16] p-3 rounded-lg border border-brand-white/5">
              Êtes-vous sûr de vouloir supprimer l'événement{" "}
              <strong className="text-brand-white uppercase">« {deleteModalEvent.title} »</strong> ?
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteModalEvent(null)}
                className="px-4 py-2 text-xs font-semibold uppercase tracking-wider text-brand-white/70 hover:text-brand-white bg-brand-white/5 rounded-lg border border-brand-white/10"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isPending}
                className="px-4 py-2 text-xs font-heading font-bold uppercase tracking-wider text-white bg-red-600 hover:bg-red-500 rounded-lg shadow-lg shadow-red-600/30 transition-colors"
              >
                {isPending ? "Suppression..." : "Supprimer définitivement"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPOSANT MODALE D'ÉDITION / CRÉATION
// ─────────────────────────────────────────────────────────────────────────────
interface EventEditorModalProps {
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

function initRegistrationFormState(event: ClubEvent | null): RegistrationSettingsFormState {
  const src = event?.registrationSettings
    ? registrationSettingsToInput(event.registrationSettings)
    : createDefaultRegistrationSettingsInput();

  return {
    registrationEnabled: src.registrationEnabled,
    capacityMode: src.capacityMode,
    maxCapacityStr: src.capacityMode === "limited" && src.maxCapacity !== null ? String(src.maxCapacity) : "",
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
): { ok: true; input: EventRegistrationSettingsInput } | { ok: false; error: string } {
  let maxCapacity: number | null = null;
  if (form.capacityMode === "limited") {
    const trimmedCap = form.maxCapacityStr.trim();
    if (!trimmedCap || !/^\d+$/.test(trimmedCap)) {
      return {
        ok: false,
        error: "La capacité numérique maximale doit être un entier strictement positif.",
      };
    }
    maxCapacity = Number.parseInt(trimmedCap, 10);
  }

  const lowSpotsRes = parseIntegerField(
    form.lowSpotsThresholdStr,
    5,
    "Le seuil d'alerte dernières places"
  );
  if (!lowSpotsRes.ok) return lowSpotsRes;

  const cancelHoursRes = parseIntegerField(
    form.cancellationDeadlineHoursStr,
    24,
    "Le délai limite d'annulation"
  );
  if (!cancelHoursRes.ok) return cancelHoursRes;

  const maxPerBookingRes = parseIntegerField(
    form.maxParticipantsPerBookingStr,
    10,
    "Le maximum de participants par dossier"
  );
  if (!maxPerBookingRes.ok) return maxPerBookingRes;

  const memberPriceRes = eurosInputToCents(form.memberPriceEurosStr);
  if (!memberPriceRes.ok) {
    return { ok: false, error: `Tarif membre : ${memberPriceRes.error}` };
  }

  const externalPriceRes = eurosInputToCents(form.externalPriceEurosStr);
  if (!externalPriceRes.ok) {
    return { ok: false, error: `Tarif externe : ${externalPriceRes.error}` };
  }

  const deadlineRes = parseParisInputToTimestamptz(
    form.registrationDeadlineInput.trim() || null,
    "La date limite d'inscription"
  );
  if (!deadlineRes.ok) {
    return { ok: false, error: deadlineRes.error || "Date limite d'inscription invalide." };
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

function EventEditorModal({
  event,
  onClose,
  onPartialSync,
  onSuccess,
}: EventEditorModalProps) {
  // Suit l'identifiant réel en base (bascule automatiquement en mode édition si une création
  // réussit sur public.events mais échoue sur les paramètres d'inscription, évitant tout doublon)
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

  const [title, setTitle] = useState(event?.title || "");
  const [category, setCategory] = useState<EventCategory>(event?.category || "stage");
  const [categoryLabel, setCategoryLabel] = useState(
    event?.categoryLabel || "Stage Technique"
  );
  const [status, setStatus] = useState<EventStatus>(event?.status || "published");
  const [isFeatured, setIsFeatured] = useState<boolean>(Boolean(event?.isFeatured));
  const [dateDisplay, setDateDisplay] = useState(event?.date || "");
  const [timeDisplay, setTimeDisplay] = useState(event?.time || "");
  const [startsAtInput, setStartsAtInput] = useState(() =>
    formatTimestamptzToParisInput(event?.startsAt)
  );
  const [endsAtInput, setEndsAtInput] = useState(() =>
    formatTimestamptzToParisInput(event?.endsAt)
  );
  const [location, setLocation] = useState(
    event?.location || "Striking Camp Marseille (268 avenue de la Capelette, 13010)"
  );
  const [coach, setCoach] = useState(event?.coach || "Mahfoud Mohamed");
  const [price, setPrice] = useState(event?.price || "45€ (Membres) / 60€ (Externes)");
  const [spots, setSpots] = useState(event?.spots || "20 places max");
  const [description, setDescription] = useState(event?.description || "");
  const [registrationUrl, setRegistrationUrl] = useState(
    event?.registrationUrl || "/connexion"
  );
  const [highlights, setHighlights] = useState<string[]>(
    event?.highlights && event.highlights.length > 0
      ? event.highlights
      : [
          "Perfectionnement technique et stratégique",
          "Mises en situation pratiques et dirigées",
        ]
  );
  const [registrationForm, setRegistrationForm] = useState<RegistrationSettingsFormState>(() =>
    initRegistrationFormState(event)
  );

  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [partialReport, setPartialReport] = useState<EventSaveOperationReport | null>(null);

  // Synchronisation du label selon la catégorie sélectionnée
  const handleCategoryChange = (cat: EventCategory) => {
    setCategory(cat);
    if (cat === "stage") setCategoryLabel("Stage Technique");
    else if (cat === "camp") setCategoryLabel("Camp Intensif");
    else if (cat === "special") setCategoryLabel("Événement Spécial");
    else if (cat === "passe") setCategoryLabel("Événement Passé");
  };

  const handleStatusChange = (nextStatus: EventStatus) => {
    if (isEventCancelled) return;
    setStatus(nextStatus);
    if (nextStatus !== "published" && registrationForm.registrationEnabled) {
      setRegistrationForm((prev) => ({ ...prev, registrationEnabled: false }));
    }
  };

  const handleHighlightChange = (index: number, val: string) => {
    const next = [...highlights];
    next[index] = val;
    setHighlights(next);
  };

  const handleAddHighlight = () => {
    setHighlights([...highlights, ""]);
  };

  const handleRemoveHighlight = (index: number) => {
    setHighlights(highlights.filter((_, i) => i !== index));
  };

  // Remplissage optionnel et manuel des libellés éditoriaux à partir des dates réelles (Europe/Paris)
  const handleFillDisplayFromSchedule = () => {
    const check = validateEventScheduleDates(startsAtInput || null, endsAtInput || null);
    if (!check.ok) {
      setFormError(check.error);
      return;
    }
    if (!check.startsAt) {
      setFormError("Renseignez d'abord la date et l'heure de début réelles.");
      return;
    }
    setFormError(null);
    const derivedDate = formatEventParisDateDisplay(check.startsAt);
    const derivedTime = formatEventParisTimeDisplay(check.startsAt, check.endsAt);
    if (derivedDate) setDateDisplay(derivedDate);
    if (derivedTime) setTimeDisplay(derivedTime);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFormError("Le titre de l'événement est obligatoire.");
      return;
    }

    const scheduleCheck = validateEventScheduleDates(
      startsAtInput.trim() || null,
      endsAtInput.trim() || null
    );
    if (!scheduleCheck.ok) {
      setFormError(scheduleCheck.error);
      return;
    }

    let registrationSettingsPayload: EventRegistrationSettingsInput | undefined = undefined;
    if (!isEventCancelled) {
      const parsedReg = buildRegistrationSettingsInputFromForm(registrationForm);
      if (!parsedReg.ok) {
        setFormError(parsedReg.error);
        return;
      }

      const clientValidation = validateEventRegistrationSettingsInput(parsedReg.input, {
        targetStatus: status,
        targetStartsAt: scheduleCheck.startsAt,
        confirmedCount,
        existingCancelledAt: cancelledAt,
      });
      if (!clientValidation.ok) {
        setFormError(clientValidation.error);
        return;
      }

      registrationSettingsPayload = clientValidation.normalized;
    }

    setIsSaving(true);
    setFormError(null);
    setPartialReport(null);

    const resolvedDateDisplay =
      dateDisplay.trim() ||
      formatEventParisDateDisplay(scheduleCheck.startsAt) ||
      "Date à venir";
    const resolvedTimeDisplay =
      timeDisplay.trim() ||
      formatEventParisTimeDisplay(scheduleCheck.startsAt, scheduleCheck.endsAt) ||
      "Horaires à venir";

    const payload: EventMutationPayload = {
      title: title.trim(),
      slug: persistedSlug.trim() || undefined,
      category,
      categoryLabel: categoryLabel.trim() || "Stage Technique",
      status,
      isFeatured: isEventCancelled ? false : isFeatured,
      dateDisplay: resolvedDateDisplay,
      timeDisplay: resolvedTimeDisplay,
      startsAt: scheduleCheck.startsAt,
      endsAt: scheduleCheck.endsAt,
      location: location.trim() || "Striking Camp Marseille",
      coach: coach.trim() || "Mahfoud Mohamed",
      price: price.trim() || "Sur réservation",
      spots: spots.trim() || null,
      description: description.trim() || "",
      highlights: highlights.filter((h) => h.trim()),
      registrationUrl: registrationUrl.trim() || "/connexion",
      ...(registrationSettingsPayload ? { registrationSettings: registrationSettingsPayload } : {}),
    };

    try {
      if (isEditing && persistedEventId) {
        const res = await updateEventServerAction(persistedEventId, payload);
        const report = res.operationReport ?? null;

        if (!res.success) {
          // Cas sauvegarde partielle : synchroniser uniquement l'opération réussie et garder la modale ouverte
          if (res.data && report && (report.eventSaved || report.registrationSettingsSaved)) {
            const realId = res.data.id || persistedEventId;
            const synced: ClubEvent = {
              ...(event || {
                id: realId,
                title: payload.title,
                slug: res.data.slug,
                category: payload.category,
                categoryLabel: payload.categoryLabel || "Stage Technique",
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
              startsAt: report.eventSaved ? res.data.startsAt : (event?.startsAt ?? res.data.startsAt),
              endsAt: report.eventSaved ? res.data.endsAt : (event?.endsAt ?? res.data.endsAt),
              ...(report.eventSaved
                ? {
                    title: payload.title,
                    category: payload.category,
                    categoryLabel: payload.categoryLabel || "Stage Technique",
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
          } else {
            setFormError(res.error || "Erreur lors de la mise à jour.");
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
            categoryLabel: payload.categoryLabel || "Stage Technique",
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
          categoryLabel: payload.categoryLabel || "Stage Technique",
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
          // Cas sauvegarde partielle en création : public.events créé, RPC paramètres en échec
          // -> Basculer la modale sur l'ID créé pour qu'une nouvelle tentative fasse un UPDATE sans doublon
          if (res.data && report?.eventSaved) {
            const createdPartial: ClubEvent = {
              id: res.data.id,
              title: payload.title,
              slug: res.data.slug || payload.slug || `evt-${Date.now()}`,
              category: payload.category,
              categoryLabel: payload.categoryLabel || "Stage Technique",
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
              registrationSettings: res.data.registrationSettings ?? null,
              confirmedRegistrationsCount: res.data.confirmedRegistrationsCount ?? 0,
            };

            setPersistedEventId(res.data.id);
            setPersistedSlug(createdPartial.slug);
            onPartialSync(createdPartial, true);
            setPartialReport(report);
            setFormError(null);
          } else {
            setFormError(res.error || "Erreur lors de la création.");
          }
          setIsSaving(false);
          return;
        }

        const created: ClubEvent = {
          id: res.data.id,
          title: payload.title,
          slug: res.data.slug || payload.slug || `evt-${Date.now()}`,
          category: payload.category,
          categoryLabel: payload.categoryLabel || "Stage Technique",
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
          registrationSettings: res.data.registrationSettings ?? null,
          confirmedRegistrationsCount: res.data.confirmedRegistrationsCount ?? 0,
        };

        onSuccess(created, true, undefined, res.message);
      }
    } catch (err) {
      setFormError((err as Error)?.message || "Erreur inattendue.");
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-brand-black/80 backdrop-blur-sm overflow-y-auto">
      <div className="bg-[#0c1322] border border-brand-white/15 rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden my-8">
        {/* En-tête modale */}
        <div className="flex items-center justify-between p-5 border-b border-brand-white/10 bg-[#070c16]">
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-lg bg-brand-blue/10 text-brand-blue border border-brand-blue/20">
              <Calendar size={18} />
            </span>
            <h3 className="text-lg font-heading font-bold uppercase tracking-wider text-brand-white">
              {isEditing ? "Modifier l'événement" : "Créer un nouvel événement"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-brand-white/60 hover:text-brand-white hover:bg-brand-white/10 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Formulaire */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Bandeau de sauvegarde partielle (distingue opération réussie vs échec) */}
          {partialReport && (
            <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-xs space-y-2">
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
                Vos saisies sont conservées ci-dessous : corrigez le champ concerné puis cliquez sur
                « Mettre à jour ».
              </p>
            </div>
          )}

          {formError && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-xs">
              <AlertCircle size={15} className="shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Section 1 : Titre et catégorie */}
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5">
                Titre de l'événement <span className="text-brand-blue">*</span>
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex: Stage Technique Muay Thaï & Corps-à-Corps"
                className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5">
                  Catégorie
                </label>
                <select
                  value={category}
                  onChange={(e) => handleCategoryChange(e.target.value as EventCategory)}
                  className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white focus:outline-none focus:border-brand-blue"
                >
                  <option value="stage">Stage</option>
                  <option value="camp">Camp Intensif</option>
                  <option value="special">Événement Spécial</option>
                  <option value="passe">Événement Passé</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5">
                  Libellé du badge affiché
                </label>
                <input
                  type="text"
                  value={categoryLabel}
                  onChange={(e) => setCategoryLabel(e.target.value)}
                  placeholder="Ex: Stage Technique, 100% Féminin..."
                  className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                />
              </div>
            </div>
          </div>

          {/* Section 2 : Dates réelles (TIMESTAMPTZ Europe/Paris) */}
          <div className="pt-3 border-t border-brand-white/5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue">
                  Dates &amp; heures réelles ({EVENT_TIMEZONE})
                </h4>
                <p className="text-[11px] text-brand-white/50 mt-0.5">
                  Enregistrées en base (TIMESTAMPTZ) pour le calendrier et les futures règles d&apos;inscription.
                </p>
              </div>
              {startsAtInput && (
                <button
                  type="button"
                  onClick={handleFillDisplayFromSchedule}
                  className="self-start sm:self-auto text-[11px] font-heading font-bold uppercase tracking-wider px-2.5 py-1.5 rounded-lg bg-brand-blue/10 hover:bg-brand-blue/20 text-brand-blue border border-brand-blue/30 transition-colors"
                >
                  Remplir l&apos;affichage éditorial
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="event-starts-at"
                    className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80"
                  >
                    Début réel (heure de Paris)
                  </label>
                  {startsAtInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setStartsAtInput("");
                        setEndsAtInput("");
                      }}
                      className="text-[10px] text-brand-white/40 hover:text-red-300 uppercase font-semibold"
                    >
                      Effacer
                    </button>
                  )}
                </div>
                <input
                  id="event-starts-at"
                  type="datetime-local"
                  value={startsAtInput}
                  onChange={(e) => setStartsAtInput(e.target.value)}
                  className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white focus:outline-none focus:border-brand-blue [color-scheme:dark]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="event-ends-at"
                    className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80"
                  >
                    Fin réelle (optionnel)
                  </label>
                  {endsAtInput && (
                    <button
                      type="button"
                      onClick={() => setEndsAtInput("")}
                      className="text-[10px] text-brand-white/40 hover:text-red-300 uppercase font-semibold"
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
                  onChange={(e) => setEndsAtInput(e.target.value)}
                  className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white focus:outline-none focus:border-brand-blue [color-scheme:dark]"
                />
              </div>
            </div>
          </div>

          {/* Section 2 bis : Affichage éditorial (Date, Heure, Lieu, Coach) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-brand-white/5">
            <div>
              <label className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5">
                Date affichée
              </label>
              <input
                type="text"
                value={dateDisplay}
                onChange={(e) => setDateDisplay(e.target.value)}
                placeholder="Ex: Samedi 18 Avril 2026"
                className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
              />
            </div>

            <div>
              <label className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5">
                Horaires affichés
              </label>
              <input
                type="text"
                value={timeDisplay}
                onChange={(e) => setTimeDisplay(e.target.value)}
                placeholder="Ex: 14:00 – 17:30"
                className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
              />
            </div>

            <div>
              <label className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5">
                Lieu
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Striking Camp Marseille"
                className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
              />
            </div>

            <div>
              <label className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5">
                Coach / Intervenant
              </label>
              <input
                type="text"
                value={coach}
                onChange={(e) => setCoach(e.target.value)}
                placeholder="Mahfoud Mohamed"
                className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
              />
            </div>
          </div>

          {/* Section 3 : Tarif, Places, Inscription */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-brand-white/5">
            <div>
              <label className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5">
                Tarif
              </label>
              <input
                type="text"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="Ex: 45€ (Membres) / 60€"
                className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
              />
            </div>

            <div>
              <label className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5">
                Nombre de places
              </label>
              <input
                type="text"
                value={spots}
                onChange={(e) => setSpots(e.target.value)}
                placeholder="Ex: 20 places max"
                className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
              />
            </div>

            <div>
              <label className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5">
                Lien d'inscription
              </label>
              <input
                type="text"
                value={registrationUrl}
                onChange={(e) => setRegistrationUrl(e.target.value)}
                placeholder="/connexion ou lien externe"
                className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
              />
            </div>
          </div>

          {/* Section 3 bis : Paramètres d'inscription en ligne */}
          <EventRegistrationSettingsSection
            value={registrationForm}
            onChange={setRegistrationForm}
            eventStatus={status}
            startsAtInput={startsAtInput}
            confirmedRegistrationsCount={confirmedCount}
            cancelledAt={cancelledAt}
            cancellationReason={cancellationReason}
          />

          {/* Section 4 : Description */}
          <div className="pt-3 border-t border-brand-white/5">
            <label className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5">
              Description complète de l'événement
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Présentez les objectifs, le contenu et l'ambiance de cette masterclass..."
              className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg p-3 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue leading-relaxed"
            />
          </div>

          {/* Section 5 : Points forts / Au programme */}
          <div className="pt-3 border-t border-brand-white/5 space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80">
                Points clés au programme (liste à puces)
              </label>
              <button
                type="button"
                onClick={handleAddHighlight}
                className="text-[11px] font-heading font-bold uppercase text-brand-blue hover:text-brand-white inline-flex items-center gap-1"
              >
                <Plus size={12} /> Ajouter un point
              </button>
            </div>

            <div className="space-y-2">
              {highlights.map((hl, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="text-[10px] text-brand-blue font-bold shrink-0">•</span>
                  <input
                    type="text"
                    value={hl}
                    onChange={(e) => handleHighlightChange(idx, e.target.value)}
                    placeholder="Ex: Travail du timing et des sorties d'axe"
                    className="flex-1 bg-[#070c16] border border-brand-white/10 rounded-lg px-3 py-2 text-xs text-brand-white placeholder:text-brand-white/30 focus:outline-none focus:border-brand-blue"
                  />
                  {highlights.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveHighlight(idx)}
                      className="p-1.5 text-brand-white/40 hover:text-red-400 transition-colors"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Section 6 : Statut et Mise en avant */}
          <div className="pt-3 border-t border-brand-white/5 grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div>
              <label className="block text-xs font-heading font-bold uppercase tracking-wider text-brand-white/80 mb-1.5">
                Statut de publication
              </label>
              <select
                value={status}
                disabled={isEventCancelled}
                onChange={(e) => handleStatusChange(e.target.value as EventStatus)}
                className="w-full bg-[#070c16] border border-brand-white/10 rounded-lg px-3.5 py-2.5 text-xs text-brand-white focus:outline-none focus:border-brand-blue disabled:opacity-50"
              >
                <option value="published">Publié (visible sur le site public)</option>
                <option value="draft">Brouillon (invisible du public)</option>
                <option value="completed">Terminé / Passé</option>
                {isEventCancelled && (
                  <option value="cancelled">Annulé (verrouillé)</option>
                )}
              </select>
            </div>

            <div className="pt-4">
              <label
                className={`flex items-center gap-3 p-3 rounded-lg bg-[#070c16] border border-brand-white/10 transition-colors ${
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
                  className="rounded border-brand-white/20 text-brand-blue focus:ring-brand-blue"
                />
                <div className="text-xs">
                  <span className="font-heading font-bold uppercase text-brand-white block">
                    Mettre en avant
                  </span>
                  <p className="text-[10px] text-brand-white/50">
                    {isEventCancelled
                      ? "Indisponible sur un événement annulé."
                      : "Affiche cet événement dans le grand encadré héroïque de /evenements."}
                  </p>
                </div>
              </label>
            </div>
          </div>

          {/* Boutons d'action */}
          <div className="flex items-center justify-end gap-3 pt-5 border-t border-brand-white/10">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-brand-white/70 hover:text-brand-white bg-brand-white/5 rounded-lg border border-brand-white/10"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2.5 text-xs font-heading font-bold uppercase tracking-wider text-brand-black bg-brand-blue hover:bg-brand-white rounded-lg shadow-lg shadow-brand-blue/30 transition-colors"
            >
              {isSaving ? "Enregistrement..." : isEditing ? "Mettre à jour" : "Créer l'événement"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
