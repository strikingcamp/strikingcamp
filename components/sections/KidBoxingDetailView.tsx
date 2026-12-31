"use client";

import { useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  ArrowRight,
  ChevronRight,
  Heart,
  Shield,
  MessageCircle,
  Sparkles,
  Users,
  Clock,
  MapPin,
  CalendarOff,
  CheckCircle2,
} from "lucide-react";
import {
  DisciplineDetail,
  mainDisciplinesList,
  specificProgramsList,
} from "@/data/disciplines";
import { siteData } from "@/data/content";
import { trackDisciplineView, trackBookingClick } from "@/lib/analytics";
import type { DynamicKidBoxingSlot } from "@/lib/supabase/dynamic-schedule";

interface KidBoxingDetailViewProps {
  discipline: DisciplineDetail;
  dynamicSlots?: DynamicKidBoxingSlot[];
  scheduleError?: boolean;
}

const BENEFITS = [
  {
    number: "01",
    title: "COMPLICITÉ",
    icon: Heart,
    description:
      "Partager des expériences, rire, jouer et renforcer les liens familiaux.",
  },
  {
    number: "02",
    title: "CONFIANCE",
    icon: Shield,
    description:
      "Permettre à l'enfant de se sentir soutenu, encouragé et en sécurité auprès de son parent.",
  },
  {
    number: "03",
    title: "COMMUNICATION",
    icon: MessageCircle,
    description:
      "Apprendre à écouter, comprendre, encourager et coopérer.",
  },
  {
    number: "04",
    title: "ÉPANOUISSEMENT",
    icon: Sparkles,
    description:
      "Développer la motricité, la coordination, la confiance en soi et le plaisir de progresser ensemble.",
  },
];

const SHARED_EXPERIENCES = [
  {
    title: "Exercices de Kick Boxing adaptés",
    description:
      "Des mouvements accessibles et sécurisés, pensés pour être découverts et pratiqués à deux, quel que soit le niveau sportif.",
  },
  {
    title: "Jeux sportifs en binôme",
    description:
      "Des ateliers ludiques qui transforment l'effort en plaisir partagé, où le rire et l'énergie positive occupent toute la place.",
  },
  {
    title: "Défis de coopération",
    description:
      "Des objectifs communs à relever main dans la main pour apprendre à s'entraider, s'ajuster et célébrer chaque réussite ensemble.",
  },
  {
    title: "Exercices de coordination",
    description:
      "Des parcours et enchaînements dynamiques pour stimuler l'équilibre, l'agilité et la synchronisation entre parent et enfant.",
  },
  {
    title: "Activités de confiance et d'entraide",
    description:
      "Des mises en situation bienveillantes dans lesquelles l'enfant s'appuie sur son parent et apprend à son tour à l'encourager.",
  },
  {
    title: "Moments de partage et de progression",
    description:
      "Un rendez-vous régulier qui crée des souvenirs durables et valorise chaque petit pas accompli ensemble séance après séance.",
  },
];

const PEDAGOGICAL_AXES = [
  {
    step: "01",
    title: "DÉCOUVERTE DU KICK BOXING",
    tagline: "Apprentissage progressif à deux",
    description:
      "Découvrir ensemble les bases du Kick Boxing à travers des exercices adaptés et progressifs.",
  },
  {
    step: "02",
    title: "MOTRICITÉ ET COORDINATION",
    tagline: "Équilibre & aisance corporelle",
    description:
      "Développer l'équilibre, la coordination et les capacités motrices à travers des activités ludiques.",
  },
  {
    step: "03",
    title: "CONFIANCE ET GESTION DE L'ESPACE",
    tagline: "Maîtrise & respect du partenaire",
    description:
      "Apprendre à évoluer dans un environnement collectif, à maîtriser ses mouvements et à respecter son partenaire.",
  },
  {
    step: "04",
    title: "COOPÉRATION ET ENTRAIDE",
    tagline: "Avancer ensemble en binôme",
    description:
      "Réaliser des exercices à deux, s'encourager et apprendre à avancer ensemble.",
  },
  {
    step: "05",
    title: "JEUX ÉDUCATIFS ET DÉFIS EN BINÔME",
    tagline: "Complicité, plaisir & progression commune",
    description:
      "Intégrer les apprentissages sportifs dans des jeux qui favorisent la complicité, le plaisir et la progression commune.",
  },
];

export default function KidBoxingDetailView({
  discipline,
  dynamicSlots = [],
  scheduleError = false,
}: KidBoxingDetailViewProps) {
  useEffect(() => {
    trackDisciplineView("kid-boxing");
  }, []);

  const otherItems = [
    ...mainDisciplinesList,
    ...specificProgramsList,
  ].filter((d) => d.slug !== "kid-boxing");

  return (
    <div className="min-h-screen bg-transparent text-brand-white font-sans">
      {/* Fil d'Ariane */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-24 pb-4">
        <nav
          aria-label="Fil d'ariane"
          className="flex items-center gap-2 text-xs text-brand-white/75 font-medium"
        >
          <Link href="/" className="hover:text-brand-blue transition-colors">
            Accueil
          </Link>
          <ChevronRight
            size={13}
            className="text-brand-white/50"
            aria-hidden="true"
          />
          <Link
            href="/#programmes"
            className="hover:text-brand-blue transition-colors"
          >
            Programmes
          </Link>
          <ChevronRight
            size={13}
            className="text-brand-white/50"
            aria-hidden="true"
          />
          <span className="text-brand-blue font-semibold">Kid Boxing</span>
        </nav>
      </div>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          SECTION 1 — HERO
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <section className="relative py-12 sm:py-20 overflow-hidden">
        <div className="absolute inset-0 z-0 opacity-25">
          <Image
            src={discipline.image || "/kickboxing.jpg"}
            alt={discipline.alt}
            fill
            priority
            className="object-cover object-center filter grayscale contrast-125"
            sizes="100vw"
          />
        </div>
        <div className="absolute inset-0 z-10 bg-gradient-to-b from-[#020817] via-[#020817]/85 to-[#020817]" />
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-96 h-96 bg-brand-blue/15 rounded-full blur-3xl pointer-events-none z-10" />

        <div className="relative z-20 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-brand-blue/10 border border-brand-blue/30 rounded-full text-brand-blue text-xs font-semibold uppercase tracking-widest mb-6 shadow-lg shadow-brand-blue/10"
          >
            <Users size={13} aria-hidden="true" />
            <span>PROGRAMME PARENT &amp; ENFANT</span>
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.08 }}
            className="font-heading text-4xl sm:text-6xl md:text-7xl font-black uppercase tracking-tight text-brand-white leading-[0.95]"
          >
            KID <span className="text-brand-blue">BOXING</span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.16 }}
            className="mt-3 sm:mt-4 font-heading text-xl sm:text-2xl md:text-3xl font-bold uppercase tracking-wider text-brand-blue"
          >
            Parent &amp; Kid Boxing
          </motion.p>

          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.55, delay: 0.24 }}
            className="mt-5 text-base sm:text-xl text-brand-white font-medium italic max-w-2xl mx-auto"
          >
            « Plus qu&apos;une activité sportive, un moment de complicité à
            partager. »
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.3 }}
            className="mt-5 text-sm sm:text-base text-brand-white/80 font-light max-w-2xl mx-auto leading-relaxed space-y-3"
          >
            <p>
              Découvrez une activité où parents et enfants apprennent, jouent et
              progressent ensemble.
            </p>
            <p className="text-brand-white/75">
              À travers le Kick Boxing et des exercices ludiques en binôme,
              partagez une expérience unique pour renforcer votre complicité,
              développer la confiance et créer des souvenirs ensemble.
            </p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.38 }}
            className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4 mt-8 sm:mt-10"
          >
            <a
              href="#philosophie"
              className="w-full sm:w-auto px-7 sm:px-8 py-3.5 sm:py-4 bg-brand-white/5 border border-brand-white/15 text-brand-white hover:bg-brand-white/10 font-heading font-bold text-xs sm:text-sm uppercase tracking-wider transition-colors duration-300 rounded-md text-center flex items-center justify-center gap-2"
            >
              DÉCOUVRIR LE PROGRAMME
              <ArrowRight size={15} aria-hidden="true" />
            </a>

            <Link
              href="/kid-boxing"
              onClick={() =>
                trackBookingClick("membership", "kid_boxing_hero")
              }
              className="w-full sm:w-auto px-7 sm:px-8 py-3.5 sm:py-4 bg-brand-blue text-brand-black font-heading font-bold text-xs sm:text-sm uppercase tracking-wider hover:bg-brand-white transition-all duration-300 rounded-md text-center shadow-lg shadow-brand-blue/25 hover:shadow-brand-blue/40 flex items-center justify-center gap-2"
            >
              INSCRIPTION FAMILIALE
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </motion.div>
        </div>
      </section>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          SECTION 2 — NOTRE PHILOSOPHIE
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <section
        id="philosophie"
        className="scroll-mt-24 py-14 sm:py-20 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8"
      >
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-40px" }}
          transition={{ duration: 0.5 }}
          className="relative rounded-3xl bg-gradient-to-br from-[#0c1626] via-[#0e192c] to-[#070c16] border border-brand-blue/30 p-7 sm:p-12 shadow-2xl overflow-hidden space-y-6"
        >
          <div className="absolute top-0 right-0 w-72 h-72 bg-brand-blue/10 rounded-full blur-3xl pointer-events-none" />

          <div className="relative z-10 space-y-3">
            <span className="inline-flex items-center px-3.5 py-1 bg-brand-blue/10 border border-brand-blue/25 rounded-full text-brand-blue text-xs font-semibold uppercase tracking-widest">
              Notre Philosophie
            </span>
            <h2 className="font-heading text-3xl sm:text-4xl md:text-5xl font-black text-brand-white uppercase tracking-tight">
              « Grandir ensemble,{" "}
              <span className="text-brand-blue">apprendre ensemble.</span> »
            </h2>
          </div>

          <div className="relative z-10 space-y-4 text-sm sm:text-base text-brand-white/80 font-light leading-relaxed">
            <p>
              Dans un quotidien souvent rythmé par le travail, l&apos;école et
              les obligations, il devient précieux de s&apos;offrir un vrai
              temps de qualité à deux.{" "}
              <strong className="text-brand-white font-medium">
                KID BOXING — Parent &amp; Kid Boxing
              </strong>{" "}
              est né de cette conviction : la boxe est notre support
              pédagogique, mais la relation parent-enfant est au cœur de
              l&apos;expérience.
            </p>
            <p>
              Ici,{" "}
              <strong className="text-brand-white font-medium">
                le parent ne regarde pas simplement son enfant pratiquer : il
                participe avec lui
              </strong>
              . Ensemble, vous sortez du cadre habituel pour vous retrouver
              autour d&apos;un objectif commun, dans lequel chacun apprend,
              encourage, écoute et progresse aux côtés de l&apos;autre.
            </p>
            <p className="text-brand-white/75">
              Dans un environnement bienveillant et sécurisant, cette activité
              familiale à part entière permet de renforcer la confiance,
              d&apos;apprendre à coopérer, de partager des réussites et de
              construire des souvenirs positifs dont l&apos;enfant se souviendra
              longtemps.
            </p>
          </div>

          <div className="relative z-10 pt-5 border-t border-brand-white/10 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-brand-white/5 border border-brand-white/10 space-y-1">
              <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-brand-blue">
                Un temps dédié
              </p>
              <p className="text-xs sm:text-sm text-brand-white/85">
                Une parenthèse privilégiée loin des écrans et du rythme
                quotidien.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-brand-white/5 border border-brand-white/10 space-y-1">
              <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-brand-blue">
                Participation active
              </p>
              <p className="text-xs sm:text-sm text-brand-white/85">
                Parent et enfant avancent ensemble comme véritables partenaires.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-brand-white/5 border border-brand-white/10 space-y-1">
              <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-brand-blue">
                Cadre bienveillant
              </p>
              <p className="text-xs sm:text-sm text-brand-white/85">
                Un espace sécurisant où l&apos;enfant évolue en confiance auprès
                de son parent.
              </p>
            </div>
          </div>
        </motion.div>
      </section>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          SECTION 3 — LES BÉNÉFICES DU PARENT & KID BOXING
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <section className="py-14 sm:py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-3xl mx-auto mb-10 sm:mb-14">
          <span className="inline-flex items-center px-3.5 py-1.5 bg-brand-blue/10 border border-brand-blue/20 rounded-full text-brand-blue text-xs font-semibold uppercase tracking-widest mb-3">
            Quatre Piliers Essentiels
          </span>
          <h2 className="font-heading text-3xl sm:text-4xl md:text-5xl font-black text-brand-white uppercase tracking-tight">
            LES BÉNÉFICES DU{" "}
            <span className="text-brand-blue">PARENT &amp; KID BOXING</span>
          </h2>
          <p className="mt-3 text-xs sm:text-sm text-brand-white/70 font-light max-w-2xl mx-auto leading-relaxed">
            Au-delà du mouvement, chaque séance nourrit les liens qui unissent
            le parent et son enfant.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-6">
          {BENEFITS.map((pillar, idx) => {
            const Icon = pillar.icon;
            return (
              <motion.div
                key={pillar.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-40px" }}
                transition={{ duration: 0.4, delay: idx * 0.08 }}
                className="group p-6 sm:p-7 rounded-2xl bg-[#0c1322] border border-brand-white/10 hover:border-brand-blue/40 transition-all duration-300 shadow-xl flex flex-col justify-between space-y-4"
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="w-11 h-11 rounded-xl bg-brand-blue/10 border border-brand-blue/30 flex items-center justify-center text-brand-blue">
                      <Icon size={20} aria-hidden="true" />
                    </div>
                    <span className="font-heading text-xs font-bold tracking-widest text-brand-white/40">
                      {pillar.number}
                    </span>
                  </div>
                  <h3 className="font-heading text-xl sm:text-2xl font-black uppercase tracking-wider text-brand-white group-hover:text-brand-blue transition-colors">
                    {pillar.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-brand-white/75 font-light leading-relaxed">
                    {pillar.description}
                  </p>
                </div>
                <div className="h-0.5 w-full bg-brand-white/5 rounded-full overflow-hidden">
                  <div className="h-full bg-brand-blue/40 w-1/3 group-hover:w-full transition-all duration-500" />
                </div>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          SECTION 4 — UNE ACTIVITÉ À DEUX
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <section className="py-14 sm:py-20 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-3xl mx-auto mb-10 sm:mb-14">
          <span className="inline-flex items-center px-3.5 py-1.5 bg-brand-blue/10 border border-brand-blue/20 rounded-full text-brand-blue text-xs font-semibold uppercase tracking-widest mb-3">
            Une Activité à Deux
          </span>
          <h2 className="font-heading text-3xl sm:text-4xl md:text-5xl font-black text-brand-white uppercase tracking-tight">
            « Bien plus qu&apos;un entraînement,{" "}
            <span className="text-brand-blue">une expérience à partager.</span>{" "}
            »
          </h2>
          <p className="mt-3 text-xs sm:text-sm text-brand-white/75 font-light max-w-2xl mx-auto leading-relaxed">
            Chaque séance alterne découverte sportive, jeux en binôme et défis
            coopératifs pour permettre aux familles de vivre un moment vivant,
            dynamique et accessible à tous.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          {SHARED_EXPERIENCES.map((item, idx) => (
            <motion.div
              key={item.title}
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-30px" }}
              transition={{ duration: 0.35, delay: idx * 0.06 }}
              className="p-6 rounded-2xl bg-[#0c1322] border border-brand-white/10 hover:border-brand-blue/35 transition-colors shadow-lg space-y-2.5"
            >
              <div className="flex items-start gap-2.5">
                <CheckCircle2
                  size={18}
                  className="text-brand-blue shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <h3 className="font-heading text-base sm:text-lg font-bold uppercase tracking-wide text-brand-white">
                  {item.title}
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-brand-white/75 font-light leading-relaxed pl-7">
                {item.description}
              </p>
            </motion.div>
          ))}
        </div>

        <motion.div
          initial={{ opacity: 0, y: 15 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.45 }}
          className="mt-8 p-6 sm:p-8 rounded-2xl bg-[#0c1322] border border-brand-blue/30 shadow-xl space-y-2.5"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="font-heading text-base sm:text-lg font-bold uppercase tracking-wider text-brand-white">
              La participation active du parent au cœur de chaque séance
            </h3>
            <span className="px-2.5 py-0.5 text-[11px] rounded bg-brand-blue/15 text-brand-blue border border-brand-blue/30 font-semibold uppercase tracking-wider">
              Esprit familial
            </span>
          </div>
          <p className="text-xs sm:text-sm text-brand-white/80 font-light leading-relaxed">
            L&apos;objectif n&apos;est pas de former des combattants, mais de
            permettre aux familles de vivre une expérience sportive, éducative
            et enrichissante ensemble. En participant activement aux côtés de
            son enfant, le parent devient son premier repère, son partenaire de
            jeu et son meilleur soutien.
          </p>
        </motion.div>
      </section>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          SECTION 5 — NOTRE APPROCHE PÉDAGOGIQUE
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <section className="py-14 sm:py-20 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-14">
          <span className="inline-flex items-center px-3.5 py-1.5 bg-brand-blue/10 border border-brand-blue/20 rounded-full text-brand-blue text-xs font-semibold uppercase tracking-widest mb-3">
            Approche Pédagogique
          </span>
          <h2 className="font-heading text-3xl sm:text-4xl md:text-5xl font-black text-brand-white uppercase tracking-tight">
            CINQ AXES AU SERVICE{" "}
            <span className="text-brand-blue">DE L&apos;EXPÉRIENCE FAMILIALE</span>
          </h2>
          <p className="mt-3 text-xs sm:text-sm text-brand-white/70 font-light leading-relaxed">
            La technique sportive reste toujours au service de la relation
            parent-enfant, du plaisir d&apos;apprendre et de la progression
            commune.
          </p>
        </div>

        <div className="space-y-4">
          {PEDAGOGICAL_AXES.map((axe, idx) => (
            <motion.div
              key={axe.step}
              initial={{ opacity: 0, x: -15 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true, margin: "-30px" }}
              transition={{ duration: 0.4, delay: idx * 0.07 }}
              className="group p-6 sm:p-7 rounded-2xl bg-[#0c1322] border border-brand-white/10 hover:border-brand-blue/40 transition-all duration-300 shadow-xl"
            >
              <div className="flex items-center gap-3.5 mb-2.5">
                <div className="w-10 h-10 rounded-xl bg-brand-blue/10 border border-brand-blue/30 flex items-center justify-center font-heading font-black text-sm text-brand-blue shrink-0">
                  {axe.step}
                </div>
                <div>
                  <h3 className="font-heading text-lg sm:text-xl font-bold uppercase tracking-wider text-brand-white group-hover:text-brand-blue transition-colors">
                    {axe.title}
                  </h3>
                  <p className="text-[11px] font-heading font-medium text-brand-white/50 uppercase tracking-wide">
                    {axe.tagline}
                  </p>
                </div>
              </div>
              <p className="text-xs sm:text-sm text-brand-white/80 font-light leading-relaxed sm:pl-13.5">
                {axe.description}
              </p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          SECTION 6 — INFORMATIONS PRATIQUES
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <section className="py-14 sm:py-20 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto mb-10">
          <span className="inline-flex items-center px-3.5 py-1.5 bg-brand-blue/10 border border-brand-blue/20 rounded-full text-brand-blue text-xs font-semibold uppercase tracking-widest mb-3">
            Informations Pratiques
          </span>
          <h2 className="font-heading text-3xl sm:text-4xl font-black text-brand-white uppercase tracking-tight">
            HORAIRES &amp; <span className="text-brand-blue">LIEU DES SÉANCES</span>
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* Horaires hebdomadaires */}
          <div className="md:col-span-2 p-6 sm:p-8 rounded-2xl bg-[#0c1322] border border-brand-blue/25 shadow-xl space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-brand-blue/10 border border-brand-blue/30 flex items-center justify-center text-brand-blue shrink-0">
                <Clock size={18} aria-hidden="true" />
              </div>
              <div>
                <h3 className="font-heading text-lg sm:text-xl font-bold uppercase tracking-wider text-brand-white">
                  Créneaux hebdomadaires
                </h3>
                <p className="text-xs text-brand-white/65 flex items-center gap-1.5 mt-0.5">
                  <CalendarOff size={12} className="text-brand-blue" aria-hidden="true" />
                  <span>Séances organisées hors vacances scolaires</span>
                </p>
              </div>
            </div>

            {scheduleError ? (
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs sm:text-sm text-amber-200 leading-relaxed">
                Les horaires sont temporairement indisponibles. Consultez la{" "}
                <Link href="/planning" className="underline font-semibold text-white">
                  page Planning
                </Link>{" "}
                ou contactez le club au{" "}
                <a href={`tel:${siteData.contact.phone}`} className="underline font-semibold text-white">
                  {siteData.contact.phone}
                </a>
                .
              </div>
            ) : dynamicSlots.length === 0 ? (
              <div className="p-4 rounded-xl bg-brand-white/5 border border-brand-white/10 text-xs sm:text-sm text-brand-white/75 leading-relaxed">
                Aucun créneau Kid Boxing n&apos;est programmé pour le moment. Les prochains
                horaires seront publiés automatiquement sur la{" "}
                <Link href="/planning" className="text-brand-blue underline font-semibold">
                  page Planning
                </Link>
                .
              </div>
            ) : (
              <div
                className={`grid grid-cols-1 ${
                  dynamicSlots.length > 1 ? "sm:grid-cols-2" : ""
                } gap-4`}
              >
                {dynamicSlots.map((slot) => (
                  <div
                    key={slot.id}
                    className="p-4 rounded-xl bg-brand-white/5 border border-brand-white/10"
                  >
                    <p className="text-xs font-heading font-bold uppercase tracking-widest text-brand-blue">
                      {slot.dayLabel}
                    </p>
                    <p className="mt-1 font-heading text-xl sm:text-2xl font-black text-brand-white tracking-wide">
                      {slot.timeLabel}
                    </p>
                    {slot.level && (
                      <p className="mt-1 text-[11px] text-brand-white/60">{slot.level}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Lieu */}
          <div className="p-6 sm:p-8 rounded-2xl bg-[#0c1322] border border-brand-white/10 shadow-xl flex flex-col justify-between space-y-5">
            <div className="space-y-3">
              <div className="w-10 h-10 rounded-xl bg-brand-blue/10 border border-brand-blue/30 flex items-center justify-center text-brand-blue">
                <MapPin size={18} aria-hidden="true" />
              </div>
              <h3 className="font-heading text-lg sm:text-xl font-bold uppercase tracking-wider text-brand-white">
                Lieu des séances
              </h3>
              <p className="text-sm text-brand-white/85 font-medium leading-relaxed">
                268 avenue de la Capelette, 13010 Marseille
              </p>
            </div>

            <a
              href={siteData.contact.mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-heading font-bold uppercase tracking-wider text-brand-blue hover:text-brand-white transition-colors"
            >
              <span>Voir sur Google Maps</span>
              <ArrowRight size={13} aria-hidden="true" />
            </a>
          </div>
        </div>

        <div className="mt-6 text-center">
          <Link
            href="/tarifs"
            className="inline-flex items-center gap-1.5 text-xs font-heading font-semibold uppercase tracking-wider text-brand-white/70 hover:text-brand-blue transition-colors"
          >
            <span>Consulter la rubrique Tarifs</span>
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          SECTION 7 — APPEL À L'ACTION FINAL
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <section className="py-14 sm:py-24 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="relative rounded-3xl bg-gradient-to-br from-[#0c1626] via-[#101e35] to-[#070c16] border border-brand-blue/30 p-8 sm:p-14 text-center shadow-[0_0_50px_rgba(47,174,224,0.15)] overflow-hidden space-y-6">
          <div className="inline-flex items-center px-3.5 py-1.5 bg-brand-blue/10 border border-brand-blue/20 rounded-full text-brand-blue text-xs font-semibold uppercase tracking-widest">
            Parent &amp; Kid Boxing
          </div>

          <h2 className="font-heading text-3xl sm:text-4xl md:text-5xl font-black text-brand-white uppercase tracking-tight">
            « Offrez-vous un moment pour{" "}
            <span className="text-brand-blue">grandir ensemble.</span> »
          </h2>

          <div className="text-brand-white/80 font-light text-sm sm:text-base leading-relaxed max-w-xl mx-auto space-y-3">
            <p>
              Et si vous preniez le temps de partager une nouvelle expérience
              avec votre enfant ?
            </p>
            <p>
              Venez découvrir une activité où le sport devient un moyen de se
              rapprocher, de se faire confiance et de construire de beaux
              souvenirs ensemble.
            </p>
          </div>

          <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4">
            <Link
              href="/kid-boxing"
              onClick={() =>
                trackBookingClick("membership", "kid_boxing_bottom")
              }
              className="w-full sm:w-auto px-8 py-4 bg-brand-blue text-brand-black font-heading font-bold text-xs sm:text-sm uppercase tracking-wider rounded-md hover:bg-brand-white transition-all shadow-lg shadow-brand-blue/30 flex items-center justify-center gap-2"
            >
              INSCRIPTION FAMILIALE
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <Link
              href="/tarifs"
              className="w-full sm:w-auto px-7 py-4 bg-brand-white/5 text-brand-white font-heading font-bold text-xs sm:text-sm uppercase tracking-wider rounded-md border border-brand-white/10 hover:bg-brand-white/10 transition-colors"
            >
              VOIR LES TARIFS
            </Link>
          </div>
        </div>
      </section>

      {/* Navigation vers les autres disciplines et programmes */}
      <section className="py-12 sm:py-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 border-t border-brand-white/10">
        <div className="text-center max-w-2xl mx-auto mb-10">
          <h2 className="font-heading text-2xl sm:text-3xl font-black text-brand-white uppercase tracking-wider">
            DÉCOUVREZ AUSSI <span className="text-brand-blue">NOS ACTIVITÉS</span>
          </h2>
          <p className="mt-2 text-xs sm:text-sm text-brand-white/60 font-light">
            Retrouvez nos disciplines principales et notre programme 100 %
            femmes au Striking Camp Marseille.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
          {otherItems.map((item) => (
            <Link
              key={item.slug}
              href={`/disciplines/${item.slug}`}
              className="group p-5 rounded-xl bg-[#0c1322] border border-brand-white/10 hover:border-brand-blue/40 shadow-lg transition-all duration-300 hover:-translate-y-0.5 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-brand-blue/10 text-brand-blue border border-brand-blue/20">
                    {item.category}
                  </span>
                </div>
                <h3 className="font-heading text-lg font-bold uppercase tracking-wider text-brand-white group-hover:text-brand-blue transition-colors">
                  {item.title}
                </h3>
                <p className="mt-2 text-xs text-brand-white/60 font-light line-clamp-2 leading-relaxed">
                  {item.shortDescription}
                </p>
              </div>

              <div className="mt-4 pt-3 border-t border-brand-white/5 flex items-center justify-between text-xs font-bold text-brand-blue group-hover:text-brand-white transition-colors">
                <span>En savoir plus</span>
                <ArrowRight
                  size={13}
                  className="transition-transform duration-200 group-hover:translate-x-1"
                  aria-hidden="true"
                />
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
