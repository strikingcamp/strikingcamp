import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);

function loadTsModule(relPath) {
  const fullPath = path.join(ROOT, relPath);
  const src = fs.readFileSync(fullPath, "utf8");
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: fullPath,
  });

  const mod = { exports: {} };
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", transpiled.outputText);
  fn(mod.exports, require, mod, fullPath, path.dirname(fullPath));
  return mod.exports;
}

const disciplinesMod = loadTsModule("data/disciplines.ts");
const kbPricingMod = loadTsModule("lib/kid-boxing/pricing.ts");

const kidViewSrc = fs.readFileSync(
  path.join(ROOT, "components/sections/KidBoxingDetailView.tsx"),
  "utf8"
);
const pageSrc = fs.readFileSync(
  path.join(ROOT, "app/disciplines/[slug]/page.tsx"),
  "utf8"
);
const cardsSrc = fs.readFileSync(
  path.join(ROOT, "components/sections/CardsSection.tsx"),
  "utf8"
);

test("1. Routage dédié de /disciplines/kid-boxing vers KidBoxingDetailView", () => {
  assert.ok(pageSrc.includes('discipline.slug === "kid-boxing"'));
  assert.ok(pageSrc.includes("<KidBoxingDetailView"));
  assert.ok(pageSrc.includes("dynamicSlots={kidBoxingDynamicSlots}"));
});

test("2. Contenu éditorial des 7 sections de /disciplines/kid-boxing", () => {
  // Section 1 — Hero
  assert.ok(kidViewSrc.includes("Parent &amp; Kid Boxing"));
  assert.ok(kidViewSrc.includes("Plus qu&apos;une activité sportive, un moment de complicité à"));
  assert.ok(kidViewSrc.includes("DÉCOUVRIR LE PROGRAMME"));
  assert.ok(kidViewSrc.includes("INSCRIPTION FAMILIALE"));

  // Section 2 — Philosophie
  assert.ok(kidViewSrc.includes("Grandir ensemble,"));
  assert.ok(kidViewSrc.includes("apprendre ensemble."));
  assert.ok(kidViewSrc.includes("le parent ne regarde pas simplement son enfant pratiquer"));

  // Section 3 — 4 Piliers
  for (const pillar of ["COMPLICITÉ", "CONFIANCE", "COMMUNICATION", "ÉPANOUISSEMENT"]) {
    assert.ok(kidViewSrc.includes(pillar), `Pilier manquant: ${pillar}`);
  }

  // Section 4 — Une activité à deux
  assert.ok(kidViewSrc.includes("Bien plus qu&apos;un entraînement,"));
  assert.ok(kidViewSrc.includes("une expérience à partager."));
  assert.ok(kidViewSrc.includes("L&apos;objectif n&apos;est pas de former des combattants"));

  // Section 5 — 5 axes pédagogiques
  for (const axe of [
    "DÉCOUVERTE DU KICK BOXING",
    "MOTRICITÉ ET COORDINATION",
    "CONFIANCE ET GESTION DE L'ESPACE",
    "COOPÉRATION ET ENTRAIDE",
    "JEUX ÉDUCATIFS ET DÉFIS EN BINÔME",
  ]) {
    assert.ok(kidViewSrc.includes(axe), `Axe pédagogique manquant: ${axe}`);
  }

  // Section 6 — Informations pratiques (créneaux dynamiques depuis Supabase & lieu)
  assert.ok(kidViewSrc.includes("Séances organisées hors vacances scolaires"));
  assert.ok(kidViewSrc.includes("dynamicSlots.map"));
  assert.equal(kidViewSrc.includes("11h00 – 12h30"), false);
  assert.equal(kidViewSrc.includes("15h00 – 16h30"), false);
  assert.ok(kidViewSrc.includes("268 avenue de la Capelette, 13010 Marseille"));

  // Section 7 — CTA final & liens
  assert.ok(kidViewSrc.includes("Offrez-vous un moment pour"));
  assert.ok(kidViewSrc.includes("grandir ensemble."));
  assert.ok(kidViewSrc.includes('href="/kid-boxing"'));
  assert.ok(kidViewSrc.includes('href="/tarifs"'));
});

test("3. Aucun prix, formule commerciale, paiement en plusieurs fois ou saison sur /disciplines/kid-boxing et data/disciplines.ts", () => {
  const kid = disciplinesMod.getDisciplineBySlug("kid-boxing");
  assert.ok(kid);
  const combined = kidViewSrc + "\n" + JSON.stringify(kid);

  const forbidden = [
    /350\s*€/,
    /499\s*€/,
    /999\s*€/,
    /250\s*€/,
    /150\s*€/,
    /€/,
    /1,\s*2\s*ou\s*3\s*fois/i,
    /Pack\s+Famille/i,
    /Enfant\s+seul/i,
    /Parent\s*\+\s*1\s*enfant/i,
    /Saison\s+2026/i,
    /2026\/2027/,
    /16h00/,
    /16h–17h30/,
  ];

  for (const re of forbidden) {
    assert.equal(
      re.test(combined),
      false,
      `La présentation Kid Boxing ne doit plus contenir ${re}`
    );
  }
});

test("4. Carte KID BOXING sur la page d'accueil (CardsSection.tsx)", () => {
  const kid = disciplinesMod.getDisciplineBySlug("kid-boxing");
  assert.ok(cardsSrc.includes("PROGRAMME PARENT & ENFANT"));
  assert.equal(
    kid.shortDescription,
    "Un programme de Kick Boxing dédié aux enfants et aux parents pour développer la motricité, la coordination, la confiance en soi et le plaisir de pratiquer ensemble."
  );
  assert.ok(cardsSrc.includes("EN SAVOIR PLUS"));
  assert.ok(cardsSrc.includes('href={`/disciplines/${program.slug}`}'));
  // Le bouton "Inscription familiale" ne doit plus apparaître sur la carte Kid Boxing de l'accueil
  assert.equal(cardsSrc.includes("Inscription familiale"), false);
  // Le libellé "Associé à l'offre Kick Boxing" ne doit plus s'afficher sur la carte Kid Boxing
  assert.ok(cardsSrc.includes("{!isKid && ("));
});

test("5. Préservation intacte du module tarifs/réservation Kid Boxing (lib/kid-boxing/pricing.ts)", () => {
  assert.equal(kbPricingMod.KID_BOXING_PRICES_CENTS.CHILD_ONLY_BASE, 35000);
  assert.equal(kbPricingMod.KID_BOXING_PRICES_CENTS.PARENT_CHILD_BASE, 49900);
  assert.equal(kbPricingMod.KID_BOXING_PRICES_CENTS.FAMILY_PACK, 99900);
  // Créneaux techniques de réservation non modifiés sans audit préalable
  assert.equal(kbPricingMod.KID_BOXING_SLOTS.mercredi_16h00.code, "mercredi_16h00");
  assert.equal(kbPricingMod.KID_BOXING_SLOTS.samedi_15h00.code, "samedi_15h00");
});
