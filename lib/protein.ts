/**
 * Complete or not complete protein — separate from lib/absorb.ts (how fast)
 * and lib/digest.ts (how long the stomach takes).
 *
 * "Complete" means every essential amino acid is there in the amount the body
 * needs, per gram of protein. Like the speed tags, a food is sorted by its NAME
 * and must pass a check on its own per-100g macros; anything unsure gets no tag.
 * Runs at read time on the entry's snapshot. Never join entries to foods for it.
 *
 * Groups, and what each runs short of (FAO 2013 scoring pattern; the short
 * amino acid matches Herreman et al. 2020, Food Sci Nutr 8:5379, DIAAS table,
 * and the medians of USDA SR Legacy amino acid data per group):
 * - complete      — meat, poultry, fish, seafood, eggs, dairy, whey, casein,
 *                   and soy (tofu, tempeh, edamame, soy milk, soy protein).
 * - low lysine    — grains (wheat, bread, pasta, rice, oats, corn), seitan,
 *                   nuts, peanuts, seeds, hemp, rice protein.
 * - low methionine— beans, lentils, chickpeas, peas, hummus, pea protein.
 * - no tryptophan — gelatin and collagen (DIAAS 2: it has none at all).
 * Left out on purpose: quinoa, chia, buckwheat (called "complete" online, weak
 * once digestibility counts), blends, protein bars, and mixed dishes.
 *
 * The body pools amino acids over the day, so plant proteins eaten at different
 * meals still add up (Academy of Nutrition and Dietetics, vegetarian diets).
 * The meal note states what the meal has; it never says what to add.
 */
import { forGrams } from "./macros";
import type { Macros } from "./types";

export type ProteinGroup = "complete" | "grain" | "nut" | "legume" | "gelatin";

/** Pill text for one food. */
export const PROTEIN_LABEL: Record<ProteinGroup, string> = {
  complete: "complete protein",
  grain: "low lysine",
  nut: "low lysine",
  legume: "low methionine",
  gelatin: "no tryptophan",
};

/**
 * Typical score of each group's protein for the three amino acids that ever
 * run short, after typical digestibility: 1.0 = exactly the FAO 2013 adult
 * need per gram of protein. Rounded from USDA SR Legacy group medians ×
 * ileal digestibility (~0.95 animal, ~0.92 soy, ~0.85 grains and nuts,
 * ~0.8 legumes). Soy is scored with animal protein; its DIAAS is ~0.9–1.0.
 */
const PROFILE: Record<ProteinGroup, { lys: number; saa: number; trp: number }> = {
  complete: { lys: 1.5, saa: 1.3, trp: 1.6 },
  grain: { lys: 0.5, saa: 1.45, trp: 1.5 },
  nut: { lys: 0.7, saa: 1.35, trp: 1.6 },
  legume: { lys: 1.2, saa: 0.8, trp: 1.4 },
  gelatin: { lys: 0.9, saa: 0.3, trp: 0 },
};

const w = (s: string) => new RegExp(`\\b(?:${s})\\b`, "i");

/** Mixed foods: the protein may come from anything in them. */
const MIXED = w(
  "pizza|sandwich(?:es)?|tostadas?|enchiladas?|empanadas?|tortellini|ravioli|gnocchi|buns?|popcorn|burritos?|tacos?|wraps?|quesadillas?|lasagna|casserole|pot ?pie|pies?|cakes?|cupcakes?|cookies?|" +
  "brownies?|muffins?|donuts?|doughnuts?|pastry|pastries|danish|croissants?|biscuits?|soups?|stews?|(?<!sweet )chili|ramen|noodles?|" +
  "dumplings?|potstickers?|egg ?rolls?|spring rolls?|sushi|fried rice|mac(?:aroni)? (?:&|and|n) cheese|mac ?n cheese|" +
  "meals?|dinners?|bowls?|kits?|salads?|bars?|shakes?|smoothies?|blend|cereal|granola|crackers?|chips|crisps|puffs|" +
  "sauces?|dressings?|gravy|dips?|spreads?|ice cream|frozen yogurt|pudding|custard|candy|" +
  "chocolate|fudge|creamer|whipped|frosting|nuggets? of|stuffing|broth|bouillon|stock|plant[- ]based|vegan|vegetarian|" +
  "meatless|beyond|impossible|veggie|imitation",
);

type Rule = { group: ProteinGroup; any: RegExp; not?: RegExp };

const RULES: Rule[] = [
  { group: "gelatin", any: w("gelatin|gelatine|collagen|jell-?o") },
  { group: "complete", any: w("tofu|tempeh|edamame|soy ?milk|soymilk|soy protein|soybeans?|natto|textured vegetable protein|tvp") },
  {
    group: "complete",
    any: w(
      "beef|steak|sirloin|ribeye|rib ?eye|brisket|tenderloin|pork|ham|bacon|prosciutto|sausages?|bratwurst|kielbasa|" +
      "chorizo|lamb|veal|venison|bison|chicken|turkey|duck|jerky|salami|pepperoni|hot ?dogs?|frankfurters?|meatballs?|" +
      "fish|salmon|tuna|cod|tilapia|trout|sardines?|mackerel|halibut|haddock|pollock|catfish|swai|anchov(?:y|ies)|flounder|sole|" +
      "mahi[- ]?mahi|snapper|sea bass|perch|whitefish|grouper|branzino|" +
      "shrimp|prawns?|crab|lobster|scallops?|mussels|clams|oysters|squid|calamari|" +
      "eggs?|egg whites?|omelets?|omelettes?|" +
      "milk|cheese|cheddar|mozzarella|parmesan|swiss|provolone|gouda|colby|monterey jack|feta|ricotta|cottage cheese|" +
      "yogh?urt|skyr|quark|kefir|whey|casein|milk protein|isolate",
    ),
    not: w("(?:almond|oat|rice|coconut|cashew|hemp|pea|flax|macadamia|hazelnut|pistachio)[- ]?(?:milk|beverage|yogh?urt|cheese|creamer)|" +
           "oatmilk|almondmilk|condensed|evaporated|milk chocolate|buttermilk|eggplant|egg ?nog|egg noodles?|" +
           "pea|rice protein|hemp|collagen"),
  },
  {
    group: "legume",
    any: w("beans?|lentils?|chickpeas?|garbanzos?|split peas|black[- ]eyed peas|hummus|falafel|fava|lupini?|pea protein"),
    not: w("green beans?|string beans?|wax beans?|snap beans?|jelly beans?|coffee beans?|cocoa|vanilla|bean sprouts|" +
           "soy|soybeans?|edamame|refried beans with|pork and beans|beans and franks|rice protein"),
  },
  { group: "nut", any: w("almonds?|walnuts?|pecans?|cashews?|pistachios?|hazelnuts?|macadamias?|brazil nuts?|peanuts?|" +
      "pine nuts|peanut butter|almond butter|cashew butter|sunflower (?:seeds?|kernels?)|pumpkin seeds?|pepitas|hemp (?:seeds?|hearts?|protein)|mixed nuts|trail mix") ,
    not: w("milk|almondmilk|beverage|oil|flour|extract|cookie|cup|cups|m&ms?") },
  { group: "grain", any: w("seitan|vital wheat gluten|wheat gluten|rice protein|oats|oatmeal|rolled oats|steel[- ]cut|" +
      "bread|bagels?|tortillas?|pasta|spaghetti|penne|macaroni|rice|bulgur|barley|couscous|farro|cornmeal|grits") ,
    not: w("rice cakes?|rice krispies|puffed|crispy|cauliflower|riced|rice milk|ricotta|licorice|brown rice syrup|rice vinegar|corn ?bread|banana bread|garlic bread|bread ?crumbs|breaded|soy|pea protein|quinoa|buckwheat") },
];

/**
 * Named products whose protein is known from the label's ingredient list, so
 * the name rules (which skip "cereal" as a mixed food) don't have to guess.
 * Matched on "brand name". Add one only after reading its ingredients.
 * - GHOST protein cereals (General Mills): milk protein concentrate, sodium
 *   caseinate, soy protein isolate, whey — all complete (label, Dec 2026).
 */
const KNOWN: { group: ProteinGroup; any: RegExp }[] = [
  { group: "complete", any: /\bghost\b.*\bprotein cereal\b/i },
];

/** The group, before any amount check. Used for the meal math too. Two
 *  different groups in one name ("chicken and rice") is a mixed food: null. */
export function proteinGroup(name: string, brand?: string | null): ProteinGroup | null {
  const known = KNOWN.find((k) => k.any.test(`${brand ?? ""} ${name}`));
  if (known) return known.group;
  const n = name.replace(/[,_/()]+/g, " ");
  if (MIXED.test(n) && !w("milk|whey|casein|tofu|seitan|cottage cheese|greek yogh?urt|skyr|protein powder").test(n.replace(new RegExp(MIXED.source, "gi"), " "))) return null;
  const hits = new Set(RULES.filter((r) => r.any.test(n) && !(r.not && r.not.test(n))).map((r) => r.group));
  // "Beef gelatin" is gelatin, not beef.
  if (hits.has("gelatin")) return "gelatin";
  return hits.size === 1 ? [...hits][0] : null;
}

/** Protein is a real part of this food: ≥2.5 g per 100 g and either ≥10 g or ≥20% of its calories. */
const realProtein = (m: Macros) => m.protein >= 2.5 && (m.protein >= 10 || (m.protein * 4) / Math.max(m.kcal, 1) >= 0.2);

/** The pill on a food row, or null. Only where the portion brings ≥5 g protein. */
export function proteinTag(name: string, per100g: Macros, grams: number, brand?: string | null): ProteinGroup | null {
  if (!realProtein(per100g) || (per100g.protein * grams) / 100 < 5) return null;
  return proteinGroup(name, brand);
}

const SHORT: Record<"lys" | "saa" | "trp", string> = { lys: "lysine", saa: "methionine", trp: "tryptophan" };

type Logged = Macros & { name: string; brand?: string | null; grams: number };

/**
 * Grams of protein from complete sources, from incomplete ones (low lysine,
 * low methionine, no tryptophan), and "other": foods it can't sort (protein
 * bars, mixed dishes, vegetables). The three always add up to the total.
 */
export function proteinSplit(entries: Logged[]): { complete: number; incomplete: number; other: number } {
  let complete = 0, incomplete = 0, other = 0;
  for (const e of entries) {
    const p = forGrams(e, e.grams).protein;
    const g = proteinGroup(e.name, e.brand);
    if (!g) other += p;
    else if (g === "complete") complete += p;
    else incomplete += p;
  }
  return { complete, incomplete, other };
}

const gr = (n: number) => `${Math.round(n)} g`;

/**
 * One line for the meal card, or null. Grams from complete and incomplete
 * sources; when it is all incomplete, also what it runs short of — or that
 * grains and beans cover each other (mixed by protein grams: beans bringing
 * roughly 60–85% of that protein). The verdict needs ≥10 g from foods it can
 * sort, and those must be most (≥70%) of the meal's protein.
 * Kept under ~35 characters to fit one line on a 375 px phone.
 */
export function proteinNotes(entries: Logged[]): string[] {
  const { other } = proteinSplit(entries);
  const main = proteinNote(entries);
  // Protein it can't sort still counts: its own line, so the grams add up.
  return [main, Math.round(other) >= 1 ? `Other protein ${gr(other)} (type unknown)` : null].filter((n): n is string => !!n);
}

function proteinNote(entries: Logged[]): string | null {
  let total = 0;
  const sum = { lys: 0, saa: 0, trp: 0 };
  const groups = new Set<ProteinGroup>();
  for (const e of entries) {
    const p = forGrams(e, e.grams).protein;
    total += p;
    const g = proteinGroup(e.name, e.brand);
    if (!g || p <= 0) continue;
    groups.add(g);
    for (const k of ["lys", "saa", "trp"] as const) sum[k] += PROFILE[g][k] * p;
  }
  const { complete, incomplete } = proteinSplit(entries);
  const known = complete + incomplete;
  if (known < 5) return null;
  if (Math.round(incomplete) === 0) return `Complete protein ${gr(complete)}`;
  if (Math.round(complete) > 0) return `Complete ${gr(complete)} · incomplete ${gr(incomplete)}`;
  // All of it incomplete: say what it runs short of, when there's enough to say.
  if (known < 10 || known < total * 0.7) return `Incomplete protein ${gr(incomplete)}`;
  const [low, value] = (Object.keys(sum) as (keyof typeof sum)[]).map((k) => [k, sum[k] / known] as const).sort((a, b) => a[1] - b[1])[0];
  if (value >= 0.9) return `Protein ${gr(incomplete)}: complete together`;
  return `Incomplete ${gr(incomplete)}: ${low === "trp" ? "no tryptophan" : `low ${SHORT[low]}`}`;
}
