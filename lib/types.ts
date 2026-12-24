/** Per-100g macros. `fiber` is null when the source didn't say — never 0. */
export type Macros = {
  kcal: number;
  protein: number;
  carb: number;
  fat: number;
  fiber: number | null;
  /** What the fat and carbs are made of. Same rule as fiber: null = not known. */
  satFat: number | null;
  sugar: number | null;
  /** Omega-3 from fish (EPA + DHA) and from plants (ALA). Labels never list it. */
  omega3Fish: number | null;
  omega3Plant: number | null;
};

export type Food = Macros & {
  id: number;
  name: string;
  brand: string | null;
  barcode: string | null;
  source: "usda" | "off" | "manual" | "store";
  /** "Aldi", "Walmart" or "Schnucks" for the bundled store-brand products. */
  store: string | null;
  servings: Serving[];
};

export type Serving = { id: number; label: string; grams: number };

/** One logged food. Carries its own macro snapshot; see db/schema.sql. */
export type Entry = Macros & {
  id: number;
  foodId: number | null;
  name: string;
  brand: string | null;
  grams: number;
  /** "1 slice" and 2 when logged as servings; both null when logged in grams. */
  servingLabel: string | null;
  servingQty: number | null;
  /** When it was logged (ISO). Only the day screen loads it. */
  loggedAt?: string;
  /** When it was eaten (ISO), or null: logged but not eaten yet. The
   *  digestion clock starts here. Only the day screen loads it. */
  eatenAt?: string | null;
};

/** How much of a food: grams always, plus the serving it was picked as, if any. */
export type Portion = { grams: number; servingLabel: string | null; servingQty: number | null };

/** A food on the add screen, with how he logged it last time. */
export type RecentFood = Food & { last: Portion };

export type Meal = {
  /** null until something is logged into it — the four standards are virtual. */
  id: number | null;
  name: string;
  sortIndex: number;
  entries: Entry[];
};

/** The four every day starts with. "+ Add meal" adds more, for that day only. */
export const STANDARD_MEALS = ["Breakfast", "Lunch", "Dinner", "Snack"] as const;

/** The shops whose own brands ship with the app. */
export const STORES = ["Aldi", "Walmart", "Schnucks"] as const;
