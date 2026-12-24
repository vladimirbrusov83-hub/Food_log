/**
 * How fast a food reaches the blood — separate from lib/digest.ts, which is how
 * long the stomach takes to empty (that depends on calories, not food type).
 *
 * The app stores no sugar number and no "this is casein" flag, so a food is
 * sorted by its NAME, and every name match must also pass a check on its own
 * per-100g macros. "Diet Coke" matches "cola" but has no carbs, so it gets
 * nothing. Anything that fits no group gets no tag — never a guessed number.
 * Runs at read time on the entry's own snapshot (name + macros), so nothing is
 * stored and old entries are covered too. Never join entries to foods for it.
 *
 * Groups and the evidence behind them:
 * - fast sugar  — drinks with sugar, juice, sweets, honey, syrup, jam. Glucose
 *   shows up in blood within ~15 min and peaks at ~30–45 min. Fat-free only:
 *   chocolate and candy bars are slower (GI tables, Atkinson et al. 2008/2021).
 * - fast carbs  — high-GI starch (GI ≥ 70 in the 2021 tables): white bread,
 *   bagels, white/jasmine rice, rice cakes, cornflakes, potato, pretzels.
 * - slow carbs  — low-GI starch (GI ≤ 55): beans, lentils, chickpeas, pasta,
 *   barley. Blood sugar rises less and more gently. Since 2026-12-23 also milk
 *   (GI 27–37), yogurt (33, mean of 72 studies) and whole fruit with a GI of 55
 *   or less (same 2021 tables). Lavash is fast: GI 72 (Kazemi et al. 2020).
 * - fast protein — whey. Blood amino acids peak ~1 h, back to baseline by
 *   ~3–4 h (Boirie et al. 1997, PNAS 94:14930).
 * - slow protein — casein, and the casein-rich dairy: cottage cheese, Greek
 *   yogurt, skyr, quark. Casein clots in the stomach; amino acids stay up for
 *   ~6–7 h (same study). Cottage cheese before sleep behaves like casein.
 *
 * Eating with fat or fiber slows sugar down (e.g. Collier & O'Dea 1983), which
 * is why mealNotes() softens the sugar note in a mixed meal.
 */
import { forGrams } from "./macros";
import type { Macros } from "./types";

export type Speed = "fast-sugar" | "fast-carbs" | "slow-carbs" | "fast-protein" | "slow-protein";

export const SPEED_LABEL: Record<Speed, string> = {
  "fast-sugar": "fast sugar",
  "fast-carbs": "fast carbs",
  "slow-carbs": "slow carbs",
  "fast-protein": "fast protein",
  "slow-protein": "slow protein",
};

type Rule = {
  speed: Speed;
  /** Whole-word patterns; any one matching is enough. */
  any: RegExp[];
  /** Any of these in the name rules it out. */
  not: RegExp[];
  /** The food's own per-100g numbers must agree. */
  ok: (m: Macros) => boolean;
};

const w = (s: string) => new RegExp(`\\b(?:${s})\\b`, "i");

/** Words that mean the sugar was taken out. */
// Not "no sugar added" or "unsweetened": 100% juice is still all sugar, and the
// carb check below catches anything that really has none.
const NO_SUGAR = w("diet|zero|sugar[- ]?free|keto|stevia|monk ?fruit");

const RULES: Rule[] = [
  {
    speed: "slow-protein",
    any: [w("casein|micellar|cottage cheese|greek|skyr|quark")],
    not: [w("whey|blend|vinaigrette|feta|salad|chicken|beef|pork|lamb|gyro|pita|olives?|seasoning|bar|bars|cookie|chips|crisps|dip|covered|coated|frozen|pretzels?|raisins?|cereal|granola|dressing")],
    // Powders ~70–80 g/100g; cottage cheese ~11; plain Greek yogurt ~9–10.
    // A casein powder (≥ 50 g/100g), or dairy that looks like strained yogurt or
    // cottage cheese: high-protein and light — "Greek" alone has to earn it.
    ok: (m) => m.protein >= 50 ||
      (m.protein >= 7 && m.kcal <= 150 && m.fat <= 10 && m.protein / Math.max(m.kcal, 1) * 4 >= 0.3),
  },
  {
    speed: "fast-protein",
    any: [w("whey|isolate")],
    // "Whey Protein Blend" is a whey blend; with casein in it, it is neither.
    not: [w("casein|micellar|bar|bars|cookie|chips|crisps|cereal|soy|pea|rice|pancake|waffle")],
    // Only a real whey source — not a snack with "whey" on the ingredient list.
    ok: (m) => m.protein >= 50,
  },
  {
    speed: "fast-sugar",
    any: [w(
      "soda|cola|soft drink|pop|juice|juice drink|lemonade|limeade|fruit punch|punch|" +
      "sports drink|gatorade|powerade|energy drink|sweet tea|iced tea|slush(?:ie|y)?|" +
      "candy|candies|gumm(?:y|ies)|gummi|jelly beans?|licorice|marshmallows?|lollipops?|" +
      "skittles|starburst|sour patch|swedish fish|hard candy|cotton candy|" +
      "honey|syrup|molasses|jam|jelly|preserves|marmalade|frosting|icing|" +
      "sugar|dextrose|glucose|energy gel|dates|raisins",
    )],
    not: [
      NO_SUGAR,
      w("baking soda|club soda|soda water|soda crackers?|crackers?|honeydew|honey[- ]?(?:roasted|mustard|ham|turkey|wheat|nut|bbq|garlic)|" +
        "agave|sugar snap|snap peas|popcorn|pop[- ]?tarts?|lollipop lettuce|juicy|candied|brown rice syrup|cones?|salsa|cornbread|" +
        "oats?|oatmeal|crunch|halves|slices|sliced|chunks|cups?|peaches|pears?|pineapple|mandarins?|" +
        "lemon juice|lime juice|pickle juice|tomato juice|vegetable juice|clam juice|" +
        "peanut butter|pb ?& ?j|sandwich|cereal|granola|yog(?:h)?urt|cookies?|cake|muffins?|bread|bar|bars|mix|" +
        "ham|chicken|pork|beef|salmon|bacon|sausage|sauce|dressing|marinade|glazed?"),
    ],
    // Real sugar, almost no fat (that rules out chocolate and candy bars), not
    // much protein (gelatin gummies run up to ~7 g), and little fiber — dates
    // and raisins have GIs that vary from low to medium, so they stay untagged.
    // Agave is left out on purpose: mostly fructose, low GI.
    ok: (m) => m.carb >= 8 && m.fat <= 3 && m.protein <= 8 && (m.fiber === null || m.fiber <= 3),
  },
  {
    speed: "fast-carbs",
    any: [
      /\bwhite\b.*\bbread\b|\bbread\b.*\bwhite\b/i,
      /\bwhite\b.*\brice\b|\brice\b.*\bwhite\b/i,
      w("jasmine rice|sticky rice|glutinous rice|instant rice|minute rice|rice cakes?|puffed rice|rice krispies|" +
        "lavash|corn ?flakes|bagels?|baguettes?|french bread|italian bread|english muffins?|pretzels?|saltines?|waffles?|" +
        "instant oat(?:meal|s)?|cream of wheat|grits"),
      /\bpotato(?:es)?\b.*\b(?:baked|boiled|mashed|russet|flesh)\b|\b(?:baked|boiled|mashed|russet)\b.*\bpotato(?:es)?\b/i,
    ],
    not: [w("whole wheat|whole[- ]?grain|wholemeal|multi[- ]?grain|sprouted|rye|sourdough|brown rice|wild rice|" +
             "basmati|parboiled|converted|sweet potato(?:es)?|chips|crisps|fries|french fried|hash browns?|salad|soup|pudding|chocolate|" +
             "keto|protein|bran|flax|pumpernickel|pizza|noodles?|ramen|filled|stuffed|twice baked|loaded")],
    ok: (m) => m.carb >= 15 && m.fat <= 12 && (m.fiber === null || m.fiber <= 4),
  },
  {
    speed: "slow-carbs",
    any: [w("lentils?|chickpeas?|garbanzos?|split peas|black beans?|kidney beans?|pinto beans?|navy beans?|" +
            "cannellini|great northern beans?|lima beans?|white beans?|mung beans?|adzuki|black[- ]eyed peas|" +
            "refried beans|baked beans|beans|hummus|pasta|spaghetti|penne|fettuccine|linguine|rigatoni|" +
            "macaroni|fusilli|rotini|orzo|barley|bulgur|steel[- ]cut")],
    not: [w("green beans?|string beans?|wax beans?|snap beans?|jelly beans?|coffee beans?|cocoa|vanilla|bean sprouts|" +
            "edamame|sauce|salad|soup|chips|crisps|macaroni (?:&|and) cheese|mac (?:&|and|n) cheese|mac ?n cheese|" +
            "instant|cup|bowl|meal|dinner|lasagna|ravioli|tortellini|chili|salsa|burgers?|patty|patties|" +
            "chicken|alfredo|skillet|masala|tikka|curry|gluten[- ]free|brown rice|corn|rice ?&")],
    ok: (m) => m.carb >= 10 && m.protein / Math.max(m.kcal, 1) * 4 < 0.5,
  },
];

/** Milk and yogurt: lactose is a slow sugar. Not lactose-free (it's already split
 *  into glucose), not kefir (GI ~60), not oat, rice or nut milks. */
function slowDairy(n: string, m: Macros): boolean {
  if (w("almond|oat|oats|rice|coconut|cashew|hemp|pea|flax|macadamia|lactose[- ]?free|lactaid|fairlife|condensed|evaporated|" +
        "powder|powdered|dry|dried|milk chocolate|bars?|shakes?|cereal|granola|cookies?|crackers?|pretzels?|raisins?|covered|coated|" +
        "frozen|ice cream|dips?|dressing|sauce|creamer|crunch|parfait|pudding|bread|rolls?|butter|cheese|kefir|melts|bites|flips?").test(n)) return false;
  if (w("yogh?urts?|skyr").test(n)) return m.carb >= 2.5 && m.carb <= 20 && m.kcal <= 150 && m.protein >= 3;
  return w("milk").test(n) && m.carb >= 3 && m.carb <= 13 && m.protein >= 2.5 && m.fat <= 5 && m.kcal <= 110;
}

const FRUIT = w("apples?|bananas?|oranges?|mandarins?|clementines?|grapefruits?|peach(?:es)?|nectarines?|pears?|plums?|apricots?|cherries|mangos?|mangoes|" +
  "strawberr(?:y|ies)|blueberr(?:y|ies)|raspberr(?:y|ies)|blackberr(?:y|ies)|berries");
/** Words that can sit beside a fruit's name without making it another food. */
const FRUIT_WORDS = w("raw|fresh|frozen|organic|whole|sliced|mixed|unsweetened|red|green|sweet|dark|navel|gala|fuji|honeycrisp|granny smith|" +
  "pink lady|cosmic crisp|bartlett|bosc|anjou|triple berry|blend|and|chunks");
/** Whole fruit and nothing else. Grapes, pineapple, kiwi and melon stay out: their GIs straddle the line. */
function slowFruit(n: string, m: Macros): boolean {
  if (!FRUIT.test(n) || m.carb < 5 || m.carb > 25 || m.fat > 1 || m.protein > 2.5) return false;
  const rest = n.replace(new RegExp(FRUIT.source, "gi"), " ").replace(new RegExp(FRUIT_WORDS.source, "gi"), " ");
  return !/[a-z]/i.test(rest);
}

/** What the food's carbs do, whatever its protein does: Greek yogurt is slow protein AND slow carbs. */
export function carbSpeedOf(name: string, per100g: Macros): "fast-sugar" | "fast-carbs" | "slow-carbs" | null {
  const s = speedOf(name, per100g);
  if (s === "fast-sugar" || s === "fast-carbs" || s === "slow-carbs") return s;
  return slowDairy(name.replace(/[,_/()]+/g, " "), per100g) ? "slow-carbs" : null;
}

/** The speed group a food belongs to, or null when nothing fits for sure. */
export function speedOf(name: string, per100g: Macros): Speed | null {
  // "No sugar added" names the sugar it lacks; it must not trigger the sugar rule.
  const n = name.replace(/[,_/()]+/g, " ").replace(/\bno (?:added )?sugars?(?: added)?\b/gi, " ");
  for (const r of RULES) {
    if (r.any.some((re) => re.test(n)) && !r.not.some((re) => re.test(n)) && r.ok(per100g)) return r.speed;
  }
  return slowDairy(n, per100g) || slowFruit(n, per100g) ? "slow-carbs" : null;
}

/** Grams of carbs from fast foods, slow foods, and "other": foods with no speed tag. They add up to the total. */
export function carbSplit(entries: (Macros & { name: string; grams: number })[]): { fast: number; slow: number; other: number } {
  let fast = 0, slow = 0, other = 0;
  for (const e of entries) {
    const c = forGrams(e, e.grams).carb;
    const s = carbSpeedOf(e.name, e);
    if (s === "fast-sugar" || s === "fast-carbs") fast += c;
    else if (s === "slow-carbs") slow += c;
    else other += c;
  }
  return { fast, slow, other };
}

/**
 * One or two short lines for the meal card. Only when the grouped foods add up
 * to an amount that matters — a teaspoon of honey in tea says nothing.
 * Kept under ~35 characters so each fits one line on a 375 px phone.
 */
export function mealNotes(entries: (Macros & { name: string; grams: number })[]): string[] {
  let fastCarb = 0, fastSugar = 0, slowCarb = 0, wheyP = 0, caseinP = 0, fat = 0, fiber = 0;
  for (const e of entries) {
    const m = forGrams(e, e.grams);
    fat += m.fat;
    if (m.fiber !== null) fiber += m.fiber;
    const s = speedOf(e.name, e);
    if (s === "fast-sugar") { fastCarb += m.carb; fastSugar += m.carb; }
    else if (s === "fast-carbs") fastCarb += m.carb;
    else if (carbSpeedOf(e.name, e) === "slow-carbs") slowCarb += m.carb;
    if (s === "fast-protein") wheyP += m.protein;
    else if (s === "slow-protein") caseinP += m.protein;
  }

  const notes: string[] = [];
  if (fastCarb >= 15) {
    const slowedBy = [fat >= 15 && "fat", fiber >= 8 && "fiber"].filter(Boolean).join(" and ");
    const what = fastSugar * 2 > fastCarb ? "Fast sugar" : "Fast carbs";
    notes.push(slowedBy
      ? `${what}, slowed by ${slowedBy.replace(" and ", " & ")}`
      : `${what}: in blood in ~15–30\u00a0min`);
  } else if (slowCarb >= 20) {
    notes.push("Slow carbs: blood sugar rises gently");
  }
  // The 6–7 h figure is from a ~30 g casein dose; a yogurt cup is smaller.
  if (caseinP >= 25) notes.push("Slow protein: keeps coming ~6–7\u00a0h");
  else if (caseinP >= 15) notes.push("Slow protein: keeps coming for hours");
  else if (wheyP >= 15) notes.push("Fast protein: done in ~3–4\u00a0h");
  return notes;
}
