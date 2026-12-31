"use client";

import Image from "next/image";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { publicFormatList } from "@/data/formats";

export default function FormatsSection() {
  return (
    <section
      id="cours"
      className="bg-transparent py-16 sm:py-24 relative z-10 font-sans border-t border-brand-white/5"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* En-tête de section */}
        <div className="text-center max-w-3xl mx-auto mb-12 sm:mb-16">
          <div className="inline-flex items-center px-3.5 py-1.5 bg-brand-blue/10 border border-brand-blue/20 rounded-full text-brand-blue text-xs font-semibold uppercase tracking-widest mb-4">
            2 Formats d&apos;Entraînement
          </div>
          <h2 className="font-heading text-4xl sm:text-5xl md:text-6xl font-black text-brand-white uppercase tracking-tight">
            NOS <span className="text-brand-blue">FORMATS</span>
          </h2>
          <p className="mt-4 text-brand-white/70 text-sm sm:text-base font-light max-w-2xl mx-auto leading-relaxed">
            Choisissez entre nos cours adultes (Kick Boxing, Boxe Thaï &amp;
            Boxe Anglaise) et notre coaching individuel personnalisé avec le
            coach Mahfoud.
          </p>
        </div>

        {/* Grille équilibrée des 2 formats */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 lg:gap-8 max-w-5xl mx-auto items-stretch">
          {publicFormatList.map((card, index) => (
            <motion.article
              key={card.slug}
              initial={{ opacity: 0, y: 25 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-50px" }}
              transition={{ duration: 0.35, delay: index * 0.08 }}
              className="group relative overflow-hidden min-h-[340px] sm:min-h-[360px] rounded-3xl flex flex-col justify-end p-7 sm:p-9 border border-brand-white/10 bg-[#0c1322] transition-all duration-300 hover:border-brand-blue/50 shadow-xl hover:shadow-brand-blue/10 hover:-translate-y-1"
            >
              <div className="absolute inset-0 opacity-30 group-hover:opacity-45 transition-opacity duration-500 overflow-hidden">
                <Image
                  src={card.image}
                  alt={card.alt}
                  fill
                  className="object-cover transition-transform duration-700 group-hover:scale-105"
                  sizes="(max-width: 768px) 100vw, 50vw"
                />
              </div>

              <div className="absolute inset-0 bg-gradient-to-t from-[#020817] via-[#020817]/85 to-[#020817]/30 opacity-95" />

              <div className="relative z-10 flex flex-col flex-1 justify-end space-y-5">
                <div className="space-y-4">
                  <div>
                    <span className="inline-flex items-center px-3 py-1 rounded-full text-[10px] font-heading font-bold uppercase tracking-wider bg-brand-blue/15 text-brand-blue border border-brand-blue/30">
                      {card.category}
                    </span>
                  </div>

                  <div>
                    <h3 className="font-heading text-2xl sm:text-3xl font-black text-brand-white tracking-wider uppercase mb-2.5 group-hover:text-brand-blue transition-colors duration-300">
                      {card.title}
                    </h3>
                    <p className="text-brand-white/80 font-light text-xs sm:text-sm leading-relaxed">
                      {card.shortDescription}
                    </p>
                  </div>
                </div>

                <div className="pt-5 border-t border-brand-white/10 flex items-center justify-between gap-2">
                  <Link
                    href={`/cours/${card.slug}`}
                    aria-label={`Découvrir le format ${card.title}`}
                    className="inline-flex items-center gap-1.5 text-xs font-heading font-bold text-brand-blue hover:text-brand-white uppercase tracking-wider transition-colors duration-200"
                  >
                    <span>DÉCOUVRIR CE FORMAT</span>
                    <ArrowRight
                      size={13}
                      className="transition-transform duration-200 group-hover:translate-x-1"
                      aria-hidden="true"
                    />
                  </Link>

                  <Link
                    href="/tarifs"
                    aria-label={`Consulter les tarifs et formules pour ${card.title}`}
                    className="inline-flex items-center gap-1 text-[11px] font-heading font-medium text-brand-white/75 hover:text-brand-white uppercase tracking-wider transition-colors"
                  >
                    <span>Tarifs</span>
                    <ArrowRight size={11} aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </motion.article>
          ))}
        </div>
      </div>
    </section>
  );
}
