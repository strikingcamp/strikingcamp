import type { Metadata } from "next";
import { Calendar, MapPin, ShieldCheck, Users } from "lucide-react";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import KidBoxingRegistrationFlow from "@/components/kid-boxing/KidBoxingRegistrationFlow";
import { getKidBoxingAgeSettingsServer } from "@/lib/kid-boxing/settings";
import {
  extractKidBoxingDynamicSlots,
  fetchActiveScheduleTemplates,
  formatKidBoxingSlotsSummary,
  type DynamicKidBoxingSlot,
} from "@/lib/supabase/dynamic-schedule";
import { KID_BOXING_SEASON, KID_BOXING_SUBTITLE, KID_BOXING_TITLE } from "@/lib/kid-boxing/types";

export const metadata: Metadata = {
  title: "KID BOXING — Parent & Kid Boxing 2026/2027 | Striking Camp Marseille",
  description:
    "Inscription familiale simplifiée KID BOXING — Parent & Kid Boxing (Saison 2026/2027) au Striking Camp Marseille 13010. Horaires synchronisés avec le planning du club, paiement en 1, 2 ou 3 fois.",
  alternates: {
    canonical: "/kid-boxing",
  },
  openGraph: {
    title: "KID BOXING — Parent & Kid Boxing 2026/2027 | Striking Camp Marseille",
    description:
      "Inscrivez votre famille en un seul dossier : Enfant seul (350 € / saison) ou Parent + Enfants (499 € / saison).",
    url: "/kid-boxing",
    type: "website",
  },
};

export const dynamic = "force-dynamic";

export default async function KidBoxingPage() {
  // Pré-remplissage facultatif si un membre est déjà connecté — aucune connexion obligatoire
  let initialGuardian:
    | { firstName?: string; lastName?: string; email?: string; phone?: string }
    | undefined;

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("first_name, last_name, email, phone")
        .eq("id", user.id)
        .maybeSingle();

      initialGuardian = {
        firstName: (profile?.first_name as string) || (user.user_metadata?.first_name as string) || "",
        lastName: (profile?.last_name as string) || (user.user_metadata?.last_name as string) || "",
        email: (profile?.email as string) || user.email || "",
        phone: (profile?.phone as string) || "",
      };
    }
  } catch {
    initialGuardian = undefined;
  }

  const [ageSettings, templatesRes] = await Promise.all([
    getKidBoxingAgeSettingsServer(),
    fetchActiveScheduleTemplates(createAdminClient(), { type: "small_group" }),
  ]);

  const dynamicSlots: DynamicKidBoxingSlot[] = templatesRes.ok
    ? extractKidBoxingDynamicSlots(templatesRes.templates)
    : [];
  const scheduleLoadError = !templatesRes.ok;
  const slotsSummary = formatKidBoxingSlotsSummary(dynamicSlots);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SportsActivityLocation",
    name: "Striking Camp Marseille — KID BOXING",
    description:
      "Cours Parent & Kid Boxing saison 2026/2027 à Marseille 13010. Inscription familiale simplifiée avec paiement en 1, 2 ou 3 fois.",
    telephone: "+33614958849",
    address: {
      "@type": "PostalAddress",
      streetAddress: "268 avenue de la Capelette",
      addressLocality: "Marseille",
      postalCode: "13010",
      addressCountry: "FR",
    },
  };

  return (
    <main className="min-h-screen bg-[#070c16] text-white pt-28 pb-20 px-4 sm:px-6 lg:px-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <div className="max-w-6xl mx-auto space-y-10">
        {/* En-tête */}
        <header className="space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-brand-blue/15 border border-brand-blue/30 text-brand-blue text-xs font-bold uppercase tracking-widest">
            <span>{KID_BOXING_SUBTITLE}</span>
            <span>·</span>
            <span>Saison {KID_BOXING_SEASON}</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-heading font-black uppercase tracking-tight text-white">
            {KID_BOXING_TITLE}{" "}
            <span className="text-brand-blue">— Inscription Familiale</span>
          </h1>

          <p className="text-sm sm:text-base text-slate-300 max-w-3xl leading-relaxed">
            Un seul dossier pour toute la famille, sans création de compte obligatoire. Choisissez
            votre formule, ajoutez vos enfants et parents pratiquants, sélectionnez votre créneau et
            indiquez votre préférence d&apos;échelonnement en 1, 2 ou 3 fois sans frais.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
            <div className="rounded-xl bg-[#0c1322] border border-white/10 px-4 py-3 flex items-center gap-3">
              <Calendar className="w-5 h-5 text-brand-blue shrink-0" />
              <div className="text-xs">
                <p className="font-bold text-white">
                  {slotsSummary ||
                    (scheduleLoadError
                      ? "Horaires temporairement indisponibles"
                      : "Créneaux en cours de programmation")}
                </p>
                <p className="text-slate-400">Hors vacances scolaires</p>
              </div>
            </div>
            <div className="rounded-xl bg-[#0c1322] border border-white/10 px-4 py-3 flex items-center gap-3">
              <Users className="w-5 h-5 text-brand-blue shrink-0" />
              <div className="text-xs">
                <p className="font-bold text-white">1 dossier unique par famille</p>
                <p className="text-slate-400">Enfant seul ou Parent + Enfants</p>
              </div>
            </div>
            <div className="rounded-xl bg-[#0c1322] border border-white/10 px-4 py-3 flex items-center gap-3">
              <MapPin className="w-5 h-5 text-brand-blue shrink-0" />
              <div className="text-xs">
                <p className="font-bold text-white">268 avenue de la Capelette</p>
                <p className="text-slate-400">13010 Marseille · 06 14 95 88 49</p>
              </div>
            </div>
          </div>
        </header>

        {/* Formulaire simplifié */}
        <KidBoxingRegistrationFlow
          initialGuardian={initialGuardian}
          ageSettings={{
            minChildAge: ageSettings.minChildAge,
            maxChildAge: ageSettings.maxChildAge,
            ageRestrictionEnabled: ageSettings.ageRestrictionEnabled,
          }}
          dynamicSlots={dynamicSlots}
          scheduleLoadError={scheduleLoadError}
        />

        {/* Bloc réassurance bas de page */}
        <footer className="rounded-2xl bg-[#0c1322]/70 border border-white/10 p-5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-400">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-brand-blue shrink-0" />
            <span>
              Validation administrative de chaque dossier · Règlement en 1, 2 ou 3 fois auprès du
              club (espèces, virement ou chèque).
            </span>
          </div>
          <span>
            Besoin d&apos;aide ?{" "}
            <a href="tel:0614958849" className="text-brand-blue font-semibold hover:underline">
              06 14 95 88 49
            </a>
          </span>
        </footer>
      </div>
    </main>
  );
}
