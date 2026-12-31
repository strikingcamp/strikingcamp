import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const ROOT = process.cwd();

function loadTsModule(relPath, extraRequires = {}) {
  const fullPath = path.join(ROOT, relPath);
  const source = fs.readFileSync(fullPath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  const mod = { exports: {} };
  const customRequire = (id) => {
    if (id in extraRequires) return extraRequires[id];
    throw new Error(`Module inattendu requis par ${relPath}: ${id}`);
  };
  const fn = new Function("exports", "require", "module", transpiled);
  fn(mod.exports, customRequire, mod);
  return mod.exports;
}

const typesMod = loadTsModule("lib/kid-boxing/types.ts");
const pricingMod = loadTsModule("lib/kid-boxing/pricing.ts", {
  "./types": typesMod,
});

const {
  computeKidBoxingPricing,
  splitInstallmentAmountsCents,
  addCalendarMonthsIso,
  formatKidBoxingEuros,
  KID_BOXING_PRICES_CENTS,
} = pricingMod;

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✔ ${name}`);
  } catch (err) {
    console.error(`  ✘ ${name}`);
    throw err;
  }
}

console.log("\n[Tests KID BOXING] Tarifs, compositions familiales, arrondis & échéanciers 1x/2x/3x\n");

test("Parent + 1 enfant = 499 € (49 900 c) en 1x, 2x et 3x avec arrondis exacts", () => {
  const r1 = computeKidBoxingPricing({
    formulaCode: "parent_child",
    parentsCount: 1,
    childrenCount: 1,
    installmentsCount: 1,
    referenceDateIso: "2026-09-01",
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.breakdown.totalAmountCents, 49900);
  assert.deepEqual(
    r1.breakdown.installments.map((i) => i.amountCents),
    [49900]
  );

  const r2 = computeKidBoxingPricing({
    formulaCode: "parent_child",
    parentsCount: 1,
    childrenCount: 1,
    installmentsCount: 2,
    referenceDateIso: "2026-09-01",
  });
  assert.equal(r2.ok, true);
  assert.deepEqual(
    r2.breakdown.installments.map((i) => i.amountCents),
    [24950, 24950]
  );

  const r3 = computeKidBoxingPricing({
    formulaCode: "parent_child",
    parentsCount: 1,
    childrenCount: 1,
    installmentsCount: 3,
    referenceDateIso: "2026-09-01",
  });
  assert.equal(r3.ok, true);
  assert.deepEqual(
    r3.breakdown.installments.map((i) => i.amountCents),
    [16634, 16633, 16633]
  );
  assert.equal(
    r3.breakdown.installments.reduce((acc, i) => acc + i.amountCents, 0),
    49900
  );
});

test("Pack Famille = 999 € (exactement 2 parents + 3 enfants) en 1x, 2x et 3x", () => {
  const r1 = computeKidBoxingPricing({
    formulaCode: "family_pack",
    parentsCount: 2,
    childrenCount: 3,
    installmentsCount: 1,
    referenceDateIso: "2026-09-01",
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.breakdown.totalAmountCents, 99900);

  const r2 = computeKidBoxingPricing({
    formulaCode: "family_pack",
    parentsCount: 2,
    childrenCount: 3,
    installmentsCount: 2,
    referenceDateIso: "2026-09-01",
  });
  assert.equal(r2.ok, true);
  assert.deepEqual(
    r2.breakdown.installments.map((i) => i.amountCents),
    [49950, 49950]
  );

  const r3 = computeKidBoxingPricing({
    formulaCode: "family_pack",
    parentsCount: 2,
    childrenCount: 3,
    installmentsCount: 3,
    referenceDateIso: "2026-09-01",
  });
  assert.equal(r3.ok, true);
  assert.deepEqual(
    r3.breakdown.installments.map((i) => i.amountCents),
    [33300, 33300, 33300]
  );
});

test("Pack Famille rejette strictement toute autre composition que 2P + 3E", () => {
  const invalidCases = [
    [2, 2],
    [1, 3],
    [2, 4],
    [3, 3],
    [0, 3],
    [1, 1],
  ];
  for (const [parentsCount, childrenCount] of invalidCases) {
    const res = computeKidBoxingPricing({
      formulaCode: "family_pack",
      parentsCount,
      childrenCount,
      installmentsCount: 1,
    });
    assert.equal(res.ok, false, `Pack Famille aurait dû rejeter ${parentsCount}P+${childrenCount}E`);
    assert.equal(res.code, "INVALID_FAMILY_PACK_COMPOSITION");
  }
});

test("Enfant seul = 350 €, +250 € par enfant supplémentaire, rejette tout parent pratiquant", () => {
  const solo1 = computeKidBoxingPricing({
    formulaCode: "child_only",
    parentsCount: 0,
    childrenCount: 1,
    installmentsCount: 3,
  });
  assert.equal(solo1.ok, true);
  assert.equal(solo1.breakdown.totalAmountCents, 35000);
  assert.deepEqual(
    solo1.breakdown.installments.map((i) => i.amountCents),
    [11667, 11667, 11666]
  );

  const solo2 = computeKidBoxingPricing({
    formulaCode: "child_only",
    parentsCount: 0,
    childrenCount: 2,
    installmentsCount: 1,
  });
  assert.equal(solo2.ok, true);
  assert.equal(solo2.breakdown.totalAmountCents, 60000); // 350 + 250

  const soloWithParent = computeKidBoxingPricing({
    formulaCode: "child_only",
    parentsCount: 1,
    childrenCount: 1,
    installmentsCount: 1,
  });
  assert.equal(soloWithParent.ok, false);
  assert.equal(soloWithParent.code, "INVALID_COMPOSITION");
});

test("Parent + 1 enfant avec extras : +250 € / enfant supp. et +150 € / parent supp.", () => {
  const res = computeKidBoxingPricing({
    formulaCode: "parent_child",
    parentsCount: 2,
    childrenCount: 2,
    installmentsCount: 1,
  });
  assert.equal(res.ok, true);
  assert.equal(res.breakdown.baseAmountCents, KID_BOXING_PRICES_CENTS.PARENT_CHILD_BASE);
  assert.equal(res.breakdown.extraParentsCount, 1);
  assert.equal(res.breakdown.extraParentsAmountCents, 15000);
  assert.equal(res.breakdown.extraChildrenCount, 1);
  assert.equal(res.breakdown.extraChildrenAmountCents, 25000);
  assert.equal(res.breakdown.totalAmountCents, 89900); // 499 + 150 + 250
});

test("Propriété invariante : somme des échéances === montant total exact sur 50 combinaisons", () => {
  const formulas = [
    { code: "parent_child", p: 1, c: 1 },
    { code: "parent_child", p: 1, c: 2 },
    { code: "parent_child", p: 1, c: 3 },
    { code: "parent_child", p: 2, c: 1 },
    { code: "parent_child", p: 2, c: 2 },
    { code: "child_only", p: 0, c: 1 },
    { code: "child_only", p: 0, c: 2 },
    { code: "child_only", p: 0, c: 3 },
    { code: "family_pack", p: 2, c: 3 },
  ];
  for (const f of formulas) {
    for (const n of [1, 2, 3]) {
      const r = computeKidBoxingPricing({
        formulaCode: f.code,
        parentsCount: f.p,
        childrenCount: f.c,
        installmentsCount: n,
        referenceDateIso: "2026-09-15",
      });
      assert.equal(r.ok, true);
      const sum = r.breakdown.installments.reduce((acc, item) => acc + item.amountCents, 0);
      assert.equal(sum, r.breakdown.totalAmountCents);
      assert.equal(r.breakdown.installments.length, n);
    }
  }
  // Vérifie également splitInstallmentAmountsCents sur des nombres premiers de centimes
  for (const amount of [100, 101, 102, 35000, 49900, 74900, 89900, 99900, 114900]) {
    for (const n of [1, 2, 3]) {
      const arr = splitInstallmentAmountsCents(amount, n);
      assert.equal(
        arr.reduce((a, b) => a + b, 0),
        amount
      );
    }
  }
});

test("Progression mensuelle des dates d'échéances sans dérive (fin de mois clampée)", () => {
  assert.equal(addCalendarMonthsIso("2026-01-31", 0), "2026-01-31");
  assert.equal(addCalendarMonthsIso("2026-01-31", 1), "2026-02-28");
  assert.equal(addCalendarMonthsIso("2026-01-31", 2), "2026-03-31");
  assert.equal(addCalendarMonthsIso("2026-11-15", 2), "2027-01-15");
});

test("Formatage monétaire euros propre", () => {
  assert.match(formatKidBoxingEuros(49900), /499\s*€/);
  assert.match(formatKidBoxingEuros(16634), /166,34\s*€/);
  assert.match(formatKidBoxingEuros(99900), /999\s*€/);
});

console.log(`\n✅ ${passed} tests tarifs & échéanciers réussis.\n`);
