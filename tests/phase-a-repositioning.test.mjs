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
const formatsMod = loadTsModule("data/formats.ts");
const contentMod = loadTsModule("data/content.ts");

test("1. Disciplines principales : Kick Boxing, Boxe Thaï et Boxe Anglaise", () => {
  assert.equal(disciplinesMod.mainDisciplinesList.length, 3);
  assert.deepEqual(
    disciplinesMod.mainDisciplinesList.map((d) => d.slug),
    ["kick-boxing", "boxe-thai", "boxe-anglaise"]
  );
  assert.deepEqual(
    disciplinesMod.mainDisciplinesList.map((d) => d.kind),
    ["main_discipline", "main_discipline", "main_discipline"]
  );
  assert.deepEqual(
    disciplinesMod.publicDisciplineList.map((d) => d.slug),
    ["kick-boxing", "boxe-thai", "boxe-anglaise"]
  );
});

test("2. Programmes spécifiques : Kid Boxing et Lady Striking séparés des disciplines principales", () => {
  assert.equal(disciplinesMod.specificProgramsList.length, 2);
  assert.deepEqual(
    disciplinesMod.specificProgramsList.map((d) => d.slug),
    ["kid-boxing", "lady-striking"]
  );
  assert.deepEqual(
    disciplinesMod.specificProgramsList.map((d) => d.kind),
    ["specific_program", "specific_program"]
  );
  // Vérifier qu'ils sont rattachés à l'offre Kick Boxing
  for (const prog of disciplinesMod.specificProgramsList) {
    const blob = JSON.stringify(prog);
    assert.ok(blob.includes("Kick Boxing"), `${prog.slug} doit mentionner le rattachement au Kick Boxing`);
  }
});

test("3. Boxe Anglaise réintégrée en discipline principale adulte + conservée en Coaching Individuel", () => {
  const boxe = disciplinesMod.getDisciplineBySlug("boxe-anglaise");
  assert.ok(boxe, "boxe-anglaise doit exister");
  assert.equal(boxe.kind, "main_discipline");
  assert.equal(
    disciplinesMod.mainDisciplinesList.some((d) => d.slug === "boxe-anglaise"),
    true,
    "boxe-anglaise doit figurer parmi les disciplines principales adultes"
  );
  const priv = formatsMod.getFormatBySlug("coaching-prive");
  assert.ok(
    priv.prestations.some((p) => /Boxe anglaise/i.test(p.title)),
    "Boxe anglaise doit rester conservée dans le coaching individuel"
  );
});

test("4. Suppression commerciale de /disciplines/striking + redirection permanente vers /disciplines/kick-boxing", () => {
  assert.equal(disciplinesMod.getDisciplineBySlug("striking"), undefined);
  assert.equal(disciplinesMod.getAllDisciplineSlugs().includes("striking"), false);

  const nextConfigSrc = fs.readFileSync(path.join(ROOT, "next.config.ts"), "utf8");
  assert.ok(nextConfigSrc.includes('source: "/disciplines/striking"'));
  assert.ok(nextConfigSrc.includes('destination: "/disciplines/kick-boxing"'));
  assert.ok(nextConfigSrc.includes("permanent: true"));

  const pageSrc = fs.readFileSync(path.join(ROOT, "app/disciplines/[slug]/page.tsx"), "utf8");
  assert.ok(pageSrc.includes('slug === "striking"'));
  assert.ok(pageSrc.includes('permanentRedirect("/disciplines/kick-boxing")'));
});

test("5. Formats commerciaux : Cours collectifs (/cours/small-group) et Coaching individuel (/cours/coaching-prive)", () => {
  assert.equal(formatsMod.publicFormatList.length, 2);
  assert.deepEqual(
    formatsMod.publicFormatList.map((f) => f.slug),
    ["small-group", "coaching-prive"]
  );

  // Format collectif : slug technique conservé, wording Cours adultes
  const collective = formatsMod.getFormatBySlug("small-group");
  assert.ok(collective);
  assert.equal(collective.title, "COURS ADULTES");
  assert.equal(collective.h1, "Cours adultes");
  assert.equal(collective.preselectedType, "small_group");

  const collectiveBlob = JSON.stringify(collective);
  const forbiddenCollectiveTerms = [
    /petits?\s+groupes?/i,
    /groupes?\s+r[eé]duits?/i,
    /small\s+group/i,
    /semi[- ]?collectifs?/i,
  ];
  for (const re of forbiddenCollectiveTerms) {
    assert.equal(
      re.test(collectiveBlob),
      false,
      `formatsData['small-group'] ne doit plus contenir de wording interdit (${re})`
    );
  }

  // Format individuel : les 4 prestations attendues
  const priv = formatsMod.getFormatBySlug("coaching-prive");
  assert.ok(priv);
  assert.equal(priv.preselectedType, "private");
  assert.equal(priv.prestations?.length, 4);
  const prestationTitles = priv.prestations.map((p) => p.title);
  assert.ok(prestationTitles.some((t) => /Boxe anglaise/i.test(t)));
  assert.ok(prestationTitles.some((t) => /Kick Boxing/i.test(t)));
  assert.ok(prestationTitles.some((t) => /Boxe Thaï/i.test(t)));
  assert.ok(prestationTitles.some((t) => /Boxing Shred/i.test(t)));
});

test("6. Nettoyage commercial des sections Phase A (Accueil, Club, Détails)", () => {
  assert.equal(contentMod.siteData.global.disciplines, "Kick Boxing, Boxe Thaï & Boxe Anglaise");

  const phaseAFiles = [
    "data/content.ts",
    "data/disciplines.ts",
    "data/formats.ts",
    "components/sections/HeroSection.tsx",
    "components/sections/CardsSection.tsx",
    "components/sections/FormatsSection.tsx",
    "components/sections/MethodSection.tsx",
    "components/sections/ClubSection.tsx",
    "components/sections/DisciplineDetailView.tsx",
    "components/sections/KickBoxingDetailView.tsx",
    "components/sections/FormatDetailView.tsx",
  ];

  const forbiddenCommercial = [
    /Striking\s+MMA/i,
    /Boxing\s+Bag/i,
    /KB\s+Shred/i,
    /groupes?\s+r[eé]duits?/i,
    /petits?\s+groupes?/i,
    /semi[- ]?collectifs?/i,
  ];

  for (const rel of phaseAFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    for (const re of forbiddenCommercial) {
      assert.equal(
        re.test(src),
        false,
        `Le fichier Phase A ${rel} ne doit plus contenir la référence commerciale obsolète ${re}`
      );
    }
  }

  // Vérification de la séparation visuelle Disciplines Principales vs Programmes Spécifiques
  const cardsSrc = fs.readFileSync(path.join(ROOT, "components/sections/CardsSection.tsx"), "utf8");
  assert.ok(cardsSrc.includes("NOS DISCIPLINES"));
  assert.ok(cardsSrc.includes("PRINCIPALES"));
  assert.ok(cardsSrc.includes("NOS PROGRAMMES"));
  assert.ok(cardsSrc.includes("SPÉCIFIQUES"));
  assert.ok(cardsSrc.includes('id="programmes"'));
});
