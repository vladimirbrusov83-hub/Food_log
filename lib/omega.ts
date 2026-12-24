/**
 * Omega-3 for packaged fish. Labels don't list it, so a store salmon would say
 * "not known" forever. This borrows USDA's number for the same fish (SR Legacy,
 * raw or canned as sold) and marks it as an estimate; the screen shows "~".
 *
 * Read-time, name + macro check, like lib/absorb.ts: nothing is stored, old
 * entries are covered, and a food that already has a number is never touched.
 * Plain fish only. Breaded, sauced or mixed dishes stay "not known".
 *
 * - Fatty fish scale with the label's own fat: a leaner salmon has less.
 * - Lean fish use USDA's grams per 100 g: labels round their ~1 g of fat too
 *   roughly to scale by.
 */
import type { Macros } from "./types";

type Fish = { from: string; any: RegExp } & (
  { perFat: [fish: number, plant: number] } | { per100: [fish: number, plant: number] });

const w = (s: string) => new RegExp(`\\b(?:${s})\\b`, "i");

/** First match wins, so the specific names come before plain "salmon". EPA+DHA, then ALA. */
const FISH: Fish[] = [
  { from: "smoked salmon", any: /\bsmoked\b.*\bsalmon\b|\bsalmon\b.*\bsmoked\b|\blox\b|\bgravlax\b/i, perFat: [0.104, 0] },
  { from: "pink salmon, raw", any: /\bpink salmon\b.*\bfillets?\b/i, perFat: [0.117, 0.01] },
  { from: "pink salmon, canned", any: w("pink salmon"), perFat: [0.215, 0.01] },
  { from: "sockeye salmon", any: w("sockeye"), perFat: [0.154, 0.01] },
  { from: "coho salmon", any: w("coho"), perFat: [0.157, 0.01] },
  { from: "farmed Atlantic salmon", any: w("(?:atlantic|norwegian),? salmon|norwegian,? atlantic salmon"), perFat: [0.146, 0.011] },
  { from: "rainbow trout", any: w("trout"), perFat: [0.119, 0.01] },
  { from: "Atlantic mackerel", any: w("mackerel"), perFat: [0.165, 0.011] },
  { from: "Atlantic herring", any: w("herring"), perFat: [0.174, 0.011] },
  { from: "canned sardines", any: w("sardines?"), perFat: [0.086, 0.044] },
  { from: "mussels", any: w("mussels?"), perFat: [0.197, 0.009] },
  { from: "tilapia", any: w("tilapia"), perFat: [0.054, 0.019] },
  { from: "farmed catfish", any: w("catfish"), perFat: [0.012, 0.009] },
  { from: "light tuna in oil", any: /\btuna\b.*\boil\b/i, per100: [0.128, 0.074] },
  { from: "white tuna in water", any: w("albacore|white tuna"), per100: [0.862, 0.071] },
  { from: "light tuna in water", any: w("light tuna"), per100: [0.224, 0.002] },
  { from: "yellowfin tuna", any: w("ahi|yellowfin"), per100: [0.1, 0.002] },
  { from: "cod", any: w("cod"), per100: [0.13, 0.001] },
  { from: "haddock", any: w("haddock"), per100: [0.131, 0.002] },
  { from: "pollock", any: w("pollock"), per100: [0.165, 0.001] },
  { from: "halibut", any: w("halibut"), per100: [0.194, 0.011] },
  { from: "flounder and sole", any: w("flounder|sole"), per100: [0.245, 0.017] },
  { from: "grouper", any: w("grouper"), per100: [0.247, 0.01] },
  { from: "snapper", any: w("snapper"), per100: [0.311, 0.004] },
  { from: "mahi mahi", any: /\bmahi/i, per100: [0.108, 0.005] },
  { from: "shrimp", any: w("shrimp|prawns?"), per100: [0.061, 0.002] },
  { from: "scallops", any: w("scallops?"), per100: [0.103, 0.003] },
];

/** The label says only "salmon": over 10% fat is farmed Atlantic, leaner is wild. */
const PLAIN_SALMON = w("salmon");

/** Something else on or around the fish, so its fat isn't (only) fish fat. */
const DISH = w("sticks?|breaded|battered|crispy|cakes?|wellington|kits?|bowls?|masala|soup|chowder|sauce|stuffed|crusted|wrapped|" +
  "kimbap|sushi|rolls?|spaghetti|pasta|gratin|rice|potato(?:es)?|beans?|butter|salad|crackers?|dip|spread|burgers?|" +
  "patt(?:y|ies)|jerky|sausages?|pizza|tacos?|dinner|meal|oil capsules?|treats?|goldfish");

const estimate = (f: { name: string } & Macros): { from: string; fish: number; plant: number } | null => {
  if (f.protein < 11 || f.carb > 3 || DISH.test(f.name)) return null;
  const hit = FISH.find((x) => x.any.test(f.name)) ??
    (PLAIN_SALMON.test(f.name) ? FISH.find((x) => x.from === (f.fat >= 10 ? "farmed Atlantic salmon" : "sockeye salmon")) : undefined);
  if (!hit) return null;
  const [fish, plant] = "perFat" in hit ? hit.perFat.map((r) => r * f.fat) : hit.per100;
  return { from: hit.from, fish, plant };
};

/** The food with its omega-3 filled in when it is a plain fish with none listed.
 *  `omega3From` names the USDA fish the estimate came from. */
export function withOmega<T extends Macros & { name: string }>(f: T): T & { omega3From?: string } {
  if (f.omega3Fish !== null || f.omega3Plant !== null) return f;
  const e = estimate(f);
  return e ? { ...f, omega3Fish: e.fish, omega3Plant: e.plant, omega3From: e.from } : f;
}
