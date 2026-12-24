/**
 * Portion math, in one place. Everything logged is grams; every stored macro is
 * per 100 g. Rounding happens once, at display, so a total is never the sum of
 * already-rounded parts.
 */
import type { Macros } from "./types";

/** What `grams` of a food is worth. Fiber stays null if the food's fiber is. */
export function forGrams(per100g: Macros, grams: number): Macros {
  const f = grams / 100;
  const part = (v: number | null) => (v === null ? null : v * f);
  return {
    kcal: per100g.kcal * f,
    protein: per100g.protein * f,
    carb: per100g.carb * f,
    fat: per100g.fat * f,
    fiber: part(per100g.fiber),
    satFat: part(per100g.satFat), sugar: part(per100g.sugar),
    omega3Fish: part(per100g.omega3Fish), omega3Plant: part(per100g.omega3Plant),
  };
}

/**
 * Adds portions up. Fiber is the awkward one: a single unknown makes the total
 * a floor, not a value, so the sum is reported alongside `fiberComplete`.
 * Do not "fix" the nulls to zero — that quietly invents fiber nobody ate.
 */
export type MacroTotal = Omit<Macros, "fiber" | Quality> & Record<"fiber" | Quality, number> & {
  fiberComplete: boolean; satFatComplete: boolean; sugarComplete: boolean; omega3Complete: boolean;
  /** Some of the omega-3 is borrowed from USDA (lib/omega.ts): shown with "~". */
  omega3Estimated: boolean;
};
type Quality = "satFat" | "sugar" | "omega3Fish" | "omega3Plant";

/**
 * Saturated fat and omega-3 can't be more than the food's fat, nor sugar more
 * than its carbs. So an unknown only makes the total a "+" when the foods that
 * don't say bring at least a gram of fat (or carbs) between them: spinach with
 * no saturated fat listed doesn't spoil the day.
 */
export function sumMacros(parts: (Macros & { omega3From?: string })[]): MacroTotal {
  const total = {
    kcal: 0, protein: 0, carb: 0, fat: 0, fiber: 0, fiberComplete: true,
    satFat: 0, sugar: 0, omega3Fish: 0, omega3Plant: 0,
  };
  let noSat = 0, noSugar = 0, noOmega = 0, guessed = false;
  for (const p of parts) {
    total.kcal += p.kcal;
    total.protein += p.protein;
    total.carb += p.carb;
    total.fat += p.fat;
    if (p.fiber === null) total.fiberComplete = false;
    else total.fiber += p.fiber;
    if (p.satFat === null) noSat += p.fat;
    if (p.sugar === null) noSugar += p.carb;
    if (p.omega3Fish === null || p.omega3Plant === null) noOmega += p.fat;
    if (p.omega3From) guessed = true;
    for (const k of ["satFat", "sugar", "omega3Fish", "omega3Plant"] as const) total[k] += p[k] ?? 0;
  }
  return { ...total, satFatComplete: noSat < 1, sugarComplete: noSugar < 1, omega3Complete: noOmega < 1, omega3Estimated: guessed };
}

export const kcal = (n: number) => Math.round(n);
/** Macros to one decimal, but a whole number when it is one. */
export const g = (n: number) => (Math.round(n * 10) / 10).toString();

/** "12g" when every part knew its fiber, "12g+" when one didn't. */
export function fiberLabel(total: number, complete: boolean): string {
  return `${g(total)}g${complete ? "" : "+"}`;
}
