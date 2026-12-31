"use client";

import Image from "next/image";
import { motion } from "framer-motion";
import { ArrowRight, Users, Sparkles } from "lucide-react";
import Link from "next/link";
import {
  mainDisciplinesList,
  specificProgramsList,
} from "@/data/disciplines";

export default function CardsSection() {
  return (
    <section
      id="disciplines"
      className="bg-transparent py-20 sm:py-28 relative z-10 font-sans"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-20 sm:space-y-24">
        {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
            1. NOS DISCIPLINES PRINCIPALES (KICK BOXING & BOXE THAÏ)
            ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
        <div>
          <div className="text-center max-w-3xl mx-auto mb-12 sm:mb-14">
            <div className="inline-flex items-center px-3.5 py-1.5 bg-brand-blue/10 border border-brand-blue/20 rounded-full text-brand-blue text-xs font-semibold uppercase tracking-widest mb-4">
              Cours collectifs adultes &amp; Coaching individuel
            </div>
            <h2 className="font-heading text-4xl sm:text-5xl md:text-6xl font-black text-brand-white uppercase tracking-tight">
              NOS <span className="text-brand-blue">DISCIPLINES PRINCIPALES</span>
            </h2>
            <p className="mt-4 text-brand-white/75 text-sm sm:text-base font-light max-w-2xl mx-auto leading-relaxed">
              Striking Camp propose trois disciplines accessibles aux adultes —
              Kick Boxing, Boxe Thaï et Boxe Anglaise — enseignées en cours
              collectifs adultes ainsi qu&apos;en coaching individuel.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-7 max-w-7xl mx-auto items-stretch">
            {mainDisciplinesList.map((card, index) => (
              <motion.article
                key={card.slug}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-50px" }}
                transition={{ duration: 0.35, delay: index * 0.08 }}
                className="group relative overflow-hidden min-h-[400px] sm:min-h-[430px] rounded-3xl flex flex-col justify-end p-7 sm:p-9 border border-brand-blue/25 bg-[#0c1322] transition-all duration-300 hover:border-brand-blue/60 shadow-2xl hover:shadow-brand-blue/10 hover:-translate-y-1"
              >
                <div className="absolute inset-0 opacity-35 group-hover:opacity-55 transition-opacity duration-500 overflow-hidden">
                  <Image
                    src={card.image}
                    alt={card.alt}
                    fill
                    className="object-cover transition-transform duration-700 group-hover:scale-105"
                    sizes="(max-width: 768px) 100vw, 50vw"
                  />
                </div>

                <div className="absolute inset-0 bg-gradient-to-t from-[#020817] via-[#020817]/80 to-[#020817]/25 opacity-95" />

                <div className="relative z-10 flex flex-col justify-end h-full space-y-3">
                  <div className="flex items-center flex-wrap gap-2">
                    <span className="px-3 py-1 rounded-full text-[10px] font-heading font-bold uppercase tracking-wider bg-brand-blue/20 text-brand-blue border border-brand-blue/40">
                      {card.category}
                    </span>
                    {card.audienceTag && (
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-medium uppercase tracking-wider bg-brand-white/10 text-brand-white/85 border border-brand-white/15">
                        {card.audienceTag}
                      </span>
                    )}
                  </div>

                  <h3 className="font-heading text-3xl sm:text-4xl font-black text-brand-white tracking-wider uppercase group-hover:text-brand-blue transition-colors duration-300">
                    {card.title}
                  </h3>

                  <p className="text-brand-white/80 font-light text-xs sm:text-sm leading-relaxed line-clamp-3">
                    {card.shortDescription}
                  </p>

                  <div className="pt-4 border-t border-brand-white/10 flex items-center justify-between gap-3 mt-auto">
                    <Link
                      href={`/disciplines/${card.slug}`}
                      aria-label={`Découvrir le cours de ${card.title}`}
                      className="inline-flex items-center gap-1.5 text-xs font-heading font-bold text-brand-blue hover:text-brand-white uppercase tracking-wider transition-colors duration-200"
                    >
                      <span>DÉCOUVRIR LA DISCIPLINE</span>
                      <ArrowRight
                        size={14}
                        className="transition-transform duration-200 group-hover:translate-x-1"
                        aria-hidden="true"
                      />
                    </Link>

                    <Link
                      href="/planning"
                      aria-label={`Consulter le planning des cours de ${card.title}`}
                      className="inline-flex items-center gap-1 text-[11px] font-heading font-medium text-brand-white/75 hover:text-brand-white uppercase tracking-wider transition-colors"
                    >
                      <span>Planning</span>
                      <ArrowRight size={11} aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </motion.article>
            ))}
          </div>
        </div>

        {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
            2. NOS PROGRAMMES SPÉCIFIQUES (KID BOXING & LADY STRIKING)
            ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
        <div
          id="programmes"
          className="scroll-mt-24 pt-16 border-t border-brand-white/10"
        >
          <div className="text-center max-w-3xl mx-auto mb-10 sm:mb-12">
            <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-brand-white/5 border border-brand-white/15 rounded-full text-brand-white/85 text-xs font-semibold uppercase tracking-widest mb-4">
              <Sparkles size={12} className="text-brand-blue" />
              <span>Programmes dédiés · Familles &amp; Femmes</span>
            </div>
            <h2 className="font-heading text-3xl sm:text-4xl md:text-5xl font-black text-brand-white uppercase tracking-tight">
              NOS <span className="text-brand-blue">PROGRAMMES SPÉCIFIQUES</span>
            </h2>
            <p className="mt-3 text-brand-white/70 text-sm sm:text-base font-light max-w-2xl mx-auto leading-relaxed">
              Deux programmes pensés pour les familles et pour les femmes, dans
              un cadre bienveillant et adapté à chaque rythme.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-5xl mx-auto items-stretch">
            {specificProgramsList.map((program, index) => {
              const isKid = program.slug === "kid-boxing";
              const accentBadge = isKid
                ? "bg-brand-blue/15 text-brand-blue border-brand-blue/35"
                : "bg-pink-500/15 text-pink-300 border-pink-500/35";
              const accentBorder = isKid
                ? "border-brand-white/10 hover:border-brand-blue/45"
                : "border-brand-white/10 hover:border-pink-400/45";

              return (
                <motion.article
                  key={program.slug}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "-50px" }}
                  transition={{ duration: 0.35, delay: index * 0.08 }}
                  className={`group rounded-2xl bg-[#0b1322] border ${accentBorder} overflow-hidden shadow-xl transition-all duration-300 flex flex-col justify-between`}
                >
                  <div className="relative h-48 w-full overflow-hidden">
                    <Image
                      src={program.image}
                      alt={program.alt}
                      fill
                      className="object-cover transition-transform duration-700 group-hover:scale-105 opacity-70"
                      sizes="(max-width: 768px) 100vw, 50vw"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0b1322] via-[#0b1322]/45 to-transparent" />
                    <div className="absolute top-4 left-4 flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-heading font-bold uppercase tracking-wider border backdrop-blur-sm ${accentBadge}`}
                      >
                        <Users size={11} />
                        {isKid
                          ? "PROGRAMME PARENT & ENFANT"
                          : "Programme 100 % Femmes"}
                      </span>
                    </div>
                  </div>

                  <div className="p-6 sm:p-7 flex-1 flex flex-col justify-between space-y-5">
                    <div className="space-y-2.5">
                      {!isKid && (
                        <span className="text-[11px] font-heading font-semibold uppercase tracking-widest text-brand-white/50 block">
                          Associé à l&apos;offre Kick Boxing
                        </span>
                      )}
                      {isKid && (
                        <span className="text-[11px] font-heading font-semibold uppercase tracking-widest text-brand-blue/80 block">
                          Parent &amp; Kid Boxing
                        </span>
                      )}
                      <h3 className="font-heading text-2xl sm:text-3xl font-black text-brand-white uppercase tracking-wider group-hover:text-brand-blue transition-colors">
                        {program.title}
                      </h3>
                      <p className="text-xs sm:text-sm text-brand-white/75 font-light leading-relaxed">
                        {program.shortDescription}
                      </p>
                    </div>

                    <div className="pt-4 border-t border-brand-white/10 flex flex-wrap items-center justify-between gap-3">
                      <Link
                        href={`/disciplines/${program.slug}`}
                        className="inline-flex items-center gap-1.5 text-xs font-heading font-bold text-brand-blue hover:text-brand-white uppercase tracking-wider transition-colors"
                      >
                        <span>
                          {isKid ? "EN SAVOIR PLUS" : "DÉCOUVRIR LE PROGRAMME"}
                        </span>
                        <ArrowRight size={13} />
                      </Link>

                      {!isKid && (
                        <Link
                          href="/planning"
                          className="inline-flex items-center gap-1 text-[11px] font-heading font-medium text-brand-white/70 hover:text-brand-white uppercase tracking-wider transition-colors"
                        >
                          <span>Voir les créneaux</span>
                          <ArrowRight size={11} />
                        </Link>
                      )}
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
