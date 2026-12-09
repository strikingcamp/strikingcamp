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
} from "@/lib/supabase/events";
import EventEditorModal from "@/components/admin/evenements/EventEditorModal";
import {
  deleteEventServerAction,
  togglePublishEventServerAction,
  toggleFeaturedEventServerAction,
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

