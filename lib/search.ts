/* What a search box query means, and which matches come first. Pure, so the
   simulator in ~/Documents/FoodLogSim can run the same rules over a library
   snapshot. lib/db.ts does the filtering in SQL with these patterns and then
   ranks the rows with rankFoods. */

/** Shops whose products are loaded. Typed in a query they only move that
 *  shop's products up: "aldi apple" with no Aldi apple still finds an apple. */
const STORES: Record<string, string> = { aldi: "Aldi", aldis: "Aldi", walmart: "Walmart", schnucks: "Schnucks" };

/** Words a plain library name carries that say how it's served, not what it is.
 *  "Apple, raw" is still exactly "apple". */
const PREP = new Set([
  "raw", "cooked", "plain", "fresh", "boiled", "baked", "roasted", "steamed",
  "grilled", "prepared", "regular", "whole", "dry", "brewed", "frozen",
]);

export type ParsedQuery = {
  /** Food words, each as a Postgres/JS regex that matches at the start of a word. */
  patterns: string[];
  /** The same words, for ranking. */
  words: string[];
  /** A shop named in the query, e.g. "aldi". */
  store: string | null;
};

/** "pretzels" also finds "Pretzel Sticks"; "berry" also finds "Berries". */
function stem(w: string): string {
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "(y|ies)";
  if (w.length > 3 && w.endsWith("y") && !/[aeiou]y$/.test(w)) return w.slice(0, -1) + "(y|ies)";
  if (w.length > 4 && /(oes|ches|shes|xes|sses)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

export function parseQuery(query: string): ParsedQuery {
  let all = query.toLowerCase().replace(/['’]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
  // Walmart's house brand reads as the shop: "great value cherry tomatoes".
  let store: string | null = null;
  const gv = all.findIndex((w, i) => w === "great" && all[i + 1] === "value");
  if (gv >= 0) { all.splice(gv, 2); store = "Walmart"; }
  all = all.slice(0, 6);
  const storeWord = all.find((w) => STORES[w]);
  // A lone letter ("vitamin c") would match every word starting with it.
  const words = all.filter((w) => !STORES[w] && (w.length > 1 || all.length === 1));
  return {
    // A word, at the start of a word: "apple" isn't inside "pineapple", "milk" isn't in "oatmilk".
    patterns: words.map((w) => "(^|[^a-z0-9])" + stem(w)),
    words,
    store: storeWord ? STORES[storeWord] : store,
  };
}

export type Rankable = { name: string; brand: string | null; store: string | null; source: string; hits: number };

const nameWords = (s: string) => s.toLowerCase().replace(/['’]/g, "").split(/[^a-z0-9]+/).filter(Boolean);

/**
 * Best first. Strict: every row matched every food word. Loose (nothing did):
 * rows matched all words but one, or at least the last word typed.
 *  Loose only:
 *   a. The last word typed matched — it is the food itself ("white potato" →
 *      a potato, not white chocolate; "gold standard casein" → casein, not
 *      Gold Standard whey).
 *   b. More words matched. c. The plain generic library before products.
 *  Then:
 *   1. The plain food, nothing else in its name, unless it's another shop's
 *      product ("aldi apple" → Apple, raw before Aldi apple strudel).
 *   2. The shop he named ("aldi greek yogurt" → Aldi's, not Walmart's).
 *   3. Nothing else in the name, then a name that starts with what he typed.
 *   4. His own foods, then store products, then the generic library; shorter first.
 */
export function rankFoods<T extends Rankable>(rows: T[], q: ParsedQuery, loose: boolean): T[] {
  const last = q.patterns.length ? new RegExp(q.patterns[q.patterns.length - 1], "i") : null;
  const typed = q.words.map((w) => new RegExp("^" + stem(w) + "(s|es)?$"));
  const first = q.words.length ? new RegExp("^" + stem(q.words[0]), "i") : null;
  const score = (f: T) => {
    const exact = nameWords(f.name).every((n) => PREP.has(n) || typed.some((t) => t.test(n)));
    const named = !!q.store && f.store === q.store;
    const otherShop = !!f.store && !named;
    return [
      loose && last && !last.test(f.name + " " + (f.brand ?? "")) ? 1 : 0,
      loose ? -f.hits : 0,
      loose && f.source !== "usda" ? 1 : 0,
      exact && !(q.store && otherShop) ? 0 : named ? 1 : 2,
      exact ? 0 : 1,
      first && first.test(f.name) ? 0 : 1,
      f.source === "off" || f.source === "manual" ? 0 : f.source === "store" ? 1 : 2,
      f.name.length,
    ];
  };
  const keyed = rows.map((f) => ({ f, k: score(f) }));
  keyed.sort((a, b) => {
    for (let i = 0; i < a.k.length; i++) if (a.k[i] !== b.k[i]) return a.k[i] - b.k[i];
    return a.f.name.localeCompare(b.f.name);
  });
  return keyed.map((x) => x.f);
}
