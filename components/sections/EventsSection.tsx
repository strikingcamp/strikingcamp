"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Calendar,
  Clock,
  MapPin,
  User,
  CheckCircle2,
  ArrowRight,
  History,
  AlertTriangle,
  Lock,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { clubEvents, type EventCategory, type ClubEvent } from "@/data/events";
import { cn } from "@/lib/utils";
import { formatCentsToEuros } from "@/lib/supabase/event-registrations-admin";
import type {
  PublicEventAvailability,
  PublicEventMemberPrefill,
} from "@/lib/supabase/event-registrations-public";
import { refreshPublicEventsAvailabilityAction } from "@/app/evenements/actions";
import EventRegistrationModal from "@/components/events/EventRegistrationModal";

type FilterTab = "all" | "featured" | "stage" | "camp" | "special" | "passe";

const filterTabs: { id: FilterTab; label: string }[] = [
  { id: "all", label: "Tous les événements" },
  { id: "stage", label: "Stages" },
  { id: "camp", label: "Camps" },
  { id: "special", label: "Événements spéciaux" },
  { id: "passe", label: "Événements passés" },
];

interface EventsSectionProps {
  initialEvents?: ClubEvent[];
  initialAvailability?: Record<string, PublicEventAvailability>;
  memberPrefill?: PublicEventMemberPrefill;
}

const DEFAULT_PREFILL: PublicEventMemberPrefill = {
  isAuthenticated: false,
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
};

function getAvailabilityBadge(avail?: PublicEventAvailability | null) {
  if (!avail) return null;
  switch (avail.availabilityStatus) {
    case "available":
      return {
        label: "Disponible",
        className: "bg-[#22c55e]/15 text-[#4ade80] border-[#22c55e]/35",
      };
    case "last_spots":
      return {
        label: "Dernières places",
        className: "bg-amber-500/15 text-amber-300 border-amber-500/35",
      };
    case "full":
      return {
        label: "Complet",
        className: "bg-red-500/15 text-red-300 border-red-500/35",
      };
    default:
      return {
        label: "Inscriptions fermées",
        className: "bg-brand-white/10 text-brand-white/60 border-brand-white/15",
      };
  }
}

function formatServerPriceLabel(
  event: ClubEvent,
  avail?: PublicEventAvailability | null
): string {
  if (!avail || avail.memberPriceCents === null) {
    return event.price;
  }
  const m =
    avail.memberPriceCents === 0
      ? "Gratuit"
      : formatCentsToEuros(avail.memberPriceCents);
  if (!avail.allowExternalRegistration) {
    return `${m} (Membres)`;
  }
  if (avail.externalPriceCents === null) {
    return `${m} (Membres)`;
  }
  const e =
    avail.externalPriceCents === 0
      ? "Gratuit"
      : formatCentsToEuros(avail.externalPriceCents);
  if (avail.memberPriceCents === avail.externalPriceCents) {
    return m;
  }
  return `${m} (Membres) / ${e} (Externes)`;
}

function formatParisDeadline(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
}

export default function EventsSection({
  initialEvents,
  initialAvailability = {},
  memberPrefill = DEFAULT_PREFILL,
}: EventsSectionProps) {
  const events = initialEvents && initialEvents.length > 0 ? initialEvents : clubEvents;
  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [availabilityMap, setAvailabilityMap] =
    useState<Record<string, PublicEventAvailability>>(initialAvailability);
  const [registeringEvent, setRegisteringEvent] = useState<ClubEvent | null>(null);

  const handleRefreshAvailability = async () => {
    const res = await refreshPublicEventsAvailabilityAction(events.map((e) => e.id));
    if (res.success && res.data) {
      setAvailabilityMap(res.data);
    }
  };

  const featuredEvent = events.find((e) => e.isFeatured) || events[0];
  const featuredAvail = featuredEvent ? availabilityMap[featuredEvent.id] : undefined;
  const featuredBadge = getAvailabilityBadge(featuredAvail);
  const featuredDeadline = formatParisDeadline(featuredAvail?.registrationDeadline);

  const filteredEvents = events.filter((event) => {
    if (activeTab === "all") return true;
    if (activeTab === "featured") return event.isFeatured;
    return event.category === activeTab;
  });

  const getCategoryBadge = (category: EventCategory) => {
    switch (category) {
      case "stage":
        return "bg-brand-blue/20 text-brand-blue border-brand-blue/30";
      case "camp":
        return "bg-amber-500/20 text-amber-400 border-amber-500/30";
      case "special":
        return "bg-purple-500/20 text-purple-400 border-purple-500/30";
      case "passe":
        return "bg-brand-white/10 text-brand-white/50 border-brand-white/15";
    }
  };

  return (
    <section className="py-12 sm:py-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto font-sans">
      
      {/* Header */}
      <div className="text-center max-w-3xl mx-auto mb-12 sm:mb-16">
        <div className="inline-flex items-center px-3 py-1 bg-brand-blue/10 border border-brand-blue/20 rounded-full text-brand-blue text-xs font-semibold uppercase tracking-widest mb-4">
          Stages & Masterclasses
        </div>
        <h1 className="text-4xl sm:text-5xl md:text-6xl font-heading font-black uppercase tracking-tight text-brand-white">
          ÉVÉNEMENTS
        </h1>
        <p className="mt-4 text-brand-white/70 text-sm sm:text-base leading-relaxed">
          Découvrez nos prochains stages techniques de boxe anglaise, kickboxing, muay thaï et immersions au Striking Camp.
        </p>
        <div className="mt-5 flex items-center justify-center gap-3 flex-wrap">
          {memberPrefill.isAuthenticated ? (
            <Link
              href="/membre/evenements"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-brand-blue/15 hover:bg-brand-blue/25 text-brand-blue text-xs font-heading font-bold uppercase tracking-wider border border-brand-blue/35 transition-colors"
            >
              <ShieldCheck size={14} /> Mes inscriptions événements
            </Link>
          ) : (
            <Link
              href="/evenements/suivi"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/80 text-xs font-semibold border border-brand-white/15 transition-colors"
            >
              <ShieldCheck size={13} className="text-brand-blue" /> Suivre mon dossier
            </Link>
          )}
        </div>
      </div>

      {/* ━━━━━━━━━━━━━━━━━━━━
          PROCHAIN ÉVÉNEMENT (FEATURED HIGHLIGHT)
          ━━━━━━━━━━━━━━━━━━━━ */}
      {featuredEvent && (
        <div className="mb-16">
          <div className="relative rounded-2xl bg-gradient-to-br from-[#0c1626] via-[#101e35] to-[#070c16] border border-brand-blue/40 p-6 sm:p-10 shadow-[0_0_50px_rgba(47,174,224,0.15)] overflow-hidden">
            <div className="absolute top-0 right-0 w-80 h-80 bg-brand-blue/10 rounded-full blur-3xl pointer-events-none" />
            
            <div className="relative z-10 grid grid-cols-1 lg:grid-cols-3 gap-8 items-center">
              {/* Left Details */}
              <div className="lg:col-span-2 space-y-4">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="px-3 py-1 rounded-full bg-brand-blue text-brand-black font-heading font-bold text-xs uppercase tracking-wider">
                    PROCHAIN ÉVÉNEMENT
                  </span>
                  <span className={cn("px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase border", getCategoryBadge(featuredEvent.category))}>
                    {featuredEvent.categoryLabel}
                  </span>
                  {featuredBadge ? (
                    <span className={cn("px-2.5 py-0.5 rounded-full text-xs font-bold uppercase border", featuredBadge.className)}>
                      {featuredBadge.label}
                    </span>
                  ) : featuredEvent.spots ? (
                    <span className="text-xs text-[#22c55e] font-bold">
                      • {featuredEvent.spots}
                    </span>
                  ) : null}
                </div>

                {featuredEvent.imageUrl && (
                  <div className="rounded-xl overflow-hidden border border-brand-white/10 max-h-60">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={featuredEvent.imageUrl}
                      alt={featuredEvent.title}
                      className="w-full h-56 object-cover"
                    />
                  </div>
                )}

                <h2 className="text-2xl sm:text-3xl md:text-4xl font-heading font-bold uppercase tracking-wider text-brand-white">
                  {featuredEvent.title}
                </h2>

                <p className="text-sm text-brand-white/70 leading-relaxed">
                  {featuredEvent.description}
                </p>

                {/* Key metadata */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  <div className="flex items-center gap-2.5 text-xs sm:text-sm text-brand-white">
                    <Calendar size={16} className="text-brand-blue shrink-0" />
                    <span>{featuredEvent.date}</span>
                  </div>
                  <div className="flex items-center gap-2.5 text-xs sm:text-sm text-brand-white">
                    <Clock size={16} className="text-brand-blue shrink-0" />
                    <span>{featuredEvent.time}</span>
                  </div>
                  <div className="flex items-center gap-2.5 text-xs sm:text-sm text-brand-white">
                    <MapPin size={16} className="text-brand-blue shrink-0" />
                    <span className="truncate">{featuredEvent.location}</span>
                  </div>
                  <div className="flex items-center gap-2.5 text-xs sm:text-sm text-brand-white">
                    <User size={16} className="text-brand-blue shrink-0" />
                    <span>Coach : {featuredEvent.coach}</span>
                  </div>
                </div>

                {/* Highlights */}
                <div className="space-y-1.5 pt-2">
                  <p className="text-xs font-heading font-bold uppercase tracking-wider text-brand-blue">
                    Au programme :
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-brand-white/80">
                    {featuredEvent.highlights.map((hl, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <CheckCircle2 size={14} className="text-[#22c55e] shrink-0" />
                        <span>{hl}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Right CTA Card */}
              <div className="bg-[#070c16]/80 border border-brand-white/10 rounded-xl p-6 text-center space-y-4">
                <div>
                  <p className="text-xs uppercase tracking-wider text-brand-white/50">Tarif de participation</p>
                  <p className="text-xl sm:text-2xl font-heading font-bold text-brand-blue mt-1">
                    {formatServerPriceLabel(featuredEvent, featuredAvail)}
                  </p>
                  {featuredAvail && !featuredAvail.allowExternalRegistration && featuredAvail.registrationOpen && (
                    <p className="text-[11px] text-amber-300 mt-1">
                      Réservé aux membres du club
                    </p>
                  )}
                  {featuredDeadline && featuredAvail?.registrationOpen && (
                    <p className="text-[11px] text-brand-white/55 mt-1">
                      Clôture des inscriptions : {featuredDeadline}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  {featuredAvail?.registrationOpen ? (
                    <button
                      type="button"
                      onClick={() => setRegisteringEvent(featuredEvent)}
                      className="w-full py-3.5 px-6 bg-brand-blue hover:bg-brand-white text-brand-black font-heading font-bold text-sm uppercase tracking-wider rounded-sm transition-all flex items-center justify-center gap-2 shadow-lg shadow-brand-blue/30 cursor-pointer"
                    >
                      RÉSERVER MA PLACE
                      <ArrowRight size={16} />
                    </button>
                  ) : featuredAvail?.isFull ? (
                    <div className="w-full py-3 px-4 bg-red-500/15 text-red-300 font-heading font-bold text-xs uppercase tracking-wider rounded-sm border border-red-500/30 flex items-center justify-center gap-2">
                      <AlertTriangle size={14} /> Événement complet
                    </div>
                  ) : featuredAvail ? (
                    <div className="w-full py-3 px-4 bg-brand-white/5 text-brand-white/55 font-heading font-bold text-xs uppercase tracking-wider rounded-sm border border-brand-white/10 flex items-center justify-center gap-2">
                      <Lock size={14} /> Inscriptions fermées
                    </div>
                  ) : (
                    <Link
                      href={featuredEvent.registrationUrl || "/connexion"}
                      className="w-full py-3.5 px-6 bg-brand-blue hover:bg-brand-white text-brand-black font-heading font-bold text-sm uppercase tracking-wider rounded-sm transition-all flex items-center justify-center gap-2 shadow-lg shadow-brand-blue/30"
                    >
                      RÉSERVER MA PLACE
                      <ArrowRight size={16} />
                    </Link>
                  )}
                  <Link
                    href="/contact"
                    className="block w-full py-2.5 px-4 bg-brand-white/5 hover:bg-brand-white/10 text-brand-white/80 text-xs font-semibold uppercase tracking-wider rounded-sm transition-colors"
                  >
                    Poser une question
                  </Link>
                </div>

                <p className="text-[11px] text-brand-white/40">
                  {featuredAvail?.registrationOpen
                    ? "Règlement en espèces sur place • Confirmation par e-mail."
                    : "Réservation recommandée • Places limitées pour garantir la qualité pédagogique."}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━
          FILTRE PAR CATÉGORIES
          ━━━━━━━━━━━━━━━━━━━━ */}
      <div role="tablist" aria-label="Filtrer les événements" className="flex flex-wrap items-center justify-center gap-2 mb-10">
        {filterTabs.map((tab) => (
          <button
            key={tab.id}
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              "px-5 py-2.5 rounded-full text-xs font-heading font-bold uppercase tracking-wider transition-all duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue",
              activeTab === tab.id
                ? "bg-brand-blue text-brand-black shadow-lg shadow-brand-blue/20"
                : "bg-brand-white/5 text-brand-white/80 hover:bg-brand-white/10 hover:text-brand-white border border-brand-white/10"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ━━━━━━━━━━━━━━━━━━━━
          GRILLE DES ÉVÉNEMENTS (CARTES ALLÉGÉES & VISUELLES)
          ━━━━━━━━━━━━━━━━━━━━ */}
      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -15 }}
          transition={{ duration: 0.3 }}
          className="grid grid-cols-1 md:grid-cols-2 gap-6"
        >
          {filteredEvents.map((event) => {
            const isPast = event.category === "passe" || event.status === "completed";
            const avail = availabilityMap[event.id];
            const availBadge = isPast ? null : getAvailabilityBadge(avail);
            const cardPrice = formatServerPriceLabel(event, avail);

            return (
              <div
                key={event.id}
                className={cn(
                  "rounded-2xl p-6 border flex flex-col justify-between transition-all duration-200 group hover:translate-y-[-2px]",
                  isPast
                    ? "bg-[#0a0f1d]/50 border-brand-white/5 opacity-80"
                    : "bg-[#0c1322] border-brand-white/10 hover:border-brand-blue/40 shadow-xl hover:shadow-brand-blue/5"
                )}
              >
                <div className="space-y-4">
                  {event.imageUrl && (
                    <div className="rounded-xl overflow-hidden border border-brand-white/10 -mx-1">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={event.imageUrl}
                        alt={event.title}
                        className="w-full h-44 object-cover"
                      />
                    </div>
                  )}

                  {/* Badge & Price */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={cn("px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase border", getCategoryBadge(event.category))}>
                        {event.categoryLabel}
                      </span>
                      {availBadge && (
                        <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border", availBadge.className)}>
                          {availBadge.label}
                        </span>
                      )}
                    </div>
                    <span className={cn(
                      "text-xs font-bold uppercase",
                      isPast ? "text-brand-white/40" : "text-brand-blue"
                    )}>
                      {cardPrice}
                    </span>
                  </div>

                  {/* Title */}
                  <h3 className="text-xl font-heading font-bold uppercase tracking-wider text-brand-white group-hover:text-brand-blue transition-colors">
                    {event.title}
                  </h3>

                  {/* Concise Description */}
                  <p className="text-xs sm:text-sm text-brand-white/70 leading-relaxed line-clamp-2">
                    {event.description}
                  </p>

                  {/* Concise Key Metadata */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-3 border-t border-brand-white/5 text-xs text-brand-white/75">
                    <div className="flex items-center gap-2">
                      <Calendar size={14} className="text-brand-blue shrink-0" />
                      <span>{event.date}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Clock size={14} className="text-brand-blue shrink-0" />
                      <span>{event.time}</span>
                    </div>
                    <div className="flex items-center gap-2 sm:col-span-2">
                      <MapPin size={14} className="text-brand-blue shrink-0" />
                      <span className="truncate">{event.location}</span>
                    </div>
                  </div>
                </div>

                {/* Bottom Action */}
                <div className="pt-5 mt-4 border-t border-brand-white/5">
                  {isPast ? (
                    <div className="flex items-center gap-1.5 text-xs text-brand-white/40 font-medium">
                      <History size={14} />
                      Édition terminée
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      {avail ? (
                        <span className="text-[11px] text-brand-white/60">
                          {avail.registrationOpen
                            ? avail.allowExternalRegistration
                              ? "Membres & externes • Espèces sur place"
                              : "Réservé aux membres • Espèces sur place"
                            : avail.isFull
                              ? "Capacité maximale atteinte"
                              : "Inscriptions actuellement fermées"}
                        </span>
                      ) : event.spots ? (
                        <span className="text-xs text-[#22c55e] font-semibold">
                          {event.spots}
                        </span>
                      ) : null}

                      {avail?.registrationOpen ? (
                        <button
                          type="button"
                          onClick={() => setRegisteringEvent(event)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-blue hover:bg-brand-white text-brand-black font-heading font-bold text-xs uppercase tracking-wider rounded-sm transition-colors ml-auto shadow-md shadow-brand-blue/10 cursor-pointer"
                        >
                          S&apos;INSCRIRE
                          <ArrowRight size={13} />
                        </button>
                      ) : avail?.isFull ? (
                        <span className="inline-flex items-center gap-1 px-3 py-1.5 bg-red-500/15 text-red-300 font-heading font-bold text-[11px] uppercase tracking-wider rounded-sm border border-red-500/30 ml-auto">
                          Complet
                        </span>
                      ) : avail ? (
                        <span className="inline-flex items-center gap-1 px-3 py-1.5 bg-brand-white/5 text-brand-white/50 font-heading font-bold text-[11px] uppercase tracking-wider rounded-sm border border-brand-white/10 ml-auto">
                          Fermé
                        </span>
                      ) : (
                        <Link
                          href={event.registrationUrl || "/connexion"}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-blue hover:bg-brand-white text-brand-black font-heading font-bold text-xs uppercase tracking-wider rounded-sm transition-colors ml-auto shadow-md shadow-brand-blue/10"
                        >
                          S&apos;INSCRIRE
                          <ArrowRight size={13} />
                        </Link>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </motion.div>
      </AnimatePresence>

      {/* Club notice at bottom */}
      <div className="mt-16 text-center p-8 bg-[#0c1322] border border-brand-white/10 rounded-2xl max-w-2xl mx-auto space-y-3">
        <h4 className="text-lg font-heading font-bold uppercase tracking-wider text-brand-white">
          Vous souhaitez organiser un stage ou une masterclass ?
        </h4>
        <p className="text-xs text-brand-white/60 leading-relaxed">
          Le Striking Camp propose également des interventions sur-mesure pour les clubs, comités d’entreprises et groupes privés.
        </p>
        <div className="pt-2">
          <Link
            href="/contact"
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-brand-white/10 hover:bg-brand-white/20 text-brand-white font-heading font-bold text-xs uppercase tracking-wider rounded-sm transition-colors"
          >
            CONTACTER LE COACH
          </Link>
        </div>
      </div>

      {/* Modale publique d'inscription en ligne (Phase 3) */}
      {registeringEvent && availabilityMap[registeringEvent.id] && (
        <EventRegistrationModal
          key={registeringEvent.id}
          event={registeringEvent}
          availability={availabilityMap[registeringEvent.id]}
          memberPrefill={memberPrefill}
          onClose={() => setRegisteringEvent(null)}
          onRegistrationCompleted={handleRefreshAvailability}
        />
      )}

    </section>
  );
}
