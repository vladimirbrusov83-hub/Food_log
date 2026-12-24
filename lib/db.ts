import { neon } from "@neondatabase/serverless";
import { STANDARD_MEALS, type Entry, type Food, type Meal, type Portion, type RecentFood, type Serving } from "./types";
import { usableServings } from "./servings";
import { parseQuery, rankFoods } from "./search";

type Neon = ReturnType<typeof neon>;
let client: Neon | undefined;

/**
 * Built on first query, not at import time. `next build` loads every route
 * module even though they are all dynamic, so connecting at import would make
 * the build fail on a machine that has no DATABASE_URL.
 */
function connect(): Neon {
  if (!client) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set — see .env.example");
    client = neon(url);
  }
  return client;
}

export const sql = new Proxy((() => {}) as unknown as Neon, {
  apply: (_t, _this, args) => Reflect.apply(connect() as never, undefined, args),
  get: (_t, prop) => Reflect.get(connect() as never, prop),
});

type FoodRow = {
  id: number; name: string; brand: string | null; barcode: string | null;
  kcal_100g: number; protein_100g: number; carb_100g: number; fat_100g: number;
  fiber_100g: number | null; satfat_100g: number | null; sugar_100g: number | null;
    omega3_fish_100g: number | null; omega3_plant_100g: number | null; source: Food["source"]; store: string | null;
};

/** The four "what kind of fat and carbs" numbers, null when the source didn't say. */
const quality = (r: Pick<FoodRow, "satfat_100g" | "sugar_100g" | "omega3_fish_100g" | "omega3_plant_100g">) => ({
  satFat: r.satfat_100g, sugar: r.sugar_100g, omega3Fish: r.omega3_fish_100g, omega3Plant: r.omega3_plant_100g,
});

const toFood = (r: FoodRow, servings: Serving[] = []): Food => ({
  id: Number(r.id), name: r.name, brand: r.brand, barcode: r.barcode,
  kcal: r.kcal_100g, protein: r.protein_100g, carb: r.carb_100g,
  fat: r.fat_100g, fiber: r.fiber_100g, ...quality(r), source: r.source, store: r.store ?? null, servings,
});

async function withServings(rows: FoodRow[]): Promise<Food[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => Number(r.id));
  const servings = (await sql`
    SELECT id, food_id, label, grams FROM food_servings
     WHERE food_id = ANY(${ids}) ORDER BY position, id`) as
    { id: number; food_id: number; label: string; grams: number }[];
  const byFood = new Map<number, Serving[]>();
  for (const s of servings) {
    const list = byFood.get(Number(s.food_id)) ?? [];
    list.push({ id: Number(s.id), label: s.label, grams: s.grams });
    byFood.set(Number(s.food_id), list);
  }
  // No cups, spoons or ounces reach the app: see lib/servings.ts.
  return rows.map((r) => toFood(r, usableServings(byFood.get(Number(r.id)) ?? [])));
}

/* ------------------------------------------------------------------- day */

/**
 * One day's meals, in order: the four standards first — drawn whether or not a
 * row exists for them — then anything added on that day. `day` is the phone's
 * own local date; nothing here asks Postgres what today is.
 */
export async function getDay(day: string): Promise<Meal[]> {
  const rows = (await sql`
    SELECT m.id, m.name, m.sort_index,
           e.id AS entry_id, e.food_id, e.name AS entry_name, e.brand, e.grams,
           e.serving_label, e.serving_qty,
           e.kcal_100g, e.protein_100g, e.carb_100g, e.fat_100g, e.fiber_100g,
           e.satfat_100g, e.sugar_100g, e.omega3_fish_100g, e.omega3_plant_100g,
           e.created_at, e.eaten_at
      FROM day_meals m
      LEFT JOIN entries e ON e.day_meal_id = m.id
     WHERE m.day = ${day}
     ORDER BY m.sort_index, m.id, e.created_at, e.id`) as Record<string, never>[];

  const meals = new Map<string, Meal>();
  for (const name of STANDARD_MEALS) {
    meals.set(name, { id: null, name, sortIndex: STANDARD_MEALS.indexOf(name), entries: [] });
  }
  for (const r of rows as unknown as {
    id: number; name: string; sort_index: number; entry_id: number | null; eaten_at: Date | string | null;
    food_id: number | null; entry_name: string; brand: string | null; grams: number;
    serving_label: string | null; serving_qty: number | null;
    kcal_100g: number; protein_100g: number; carb_100g: number;
    fat_100g: number; fiber_100g: number | null; satfat_100g: number | null; sugar_100g: number | null;
    omega3_fish_100g: number | null; omega3_plant_100g: number | null; created_at: Date | string | null;
  }[]) {
    const meal: Meal = meals.get(r.name) ?? { id: null, name: r.name, sortIndex: r.sort_index, entries: [] };
    meal.id = Number(r.id);
    meal.sortIndex = r.sort_index;
    if (r.entry_id !== null) {
      meal.entries.push({
        id: Number(r.entry_id), foodId: r.food_id === null ? null : Number(r.food_id),
        name: r.entry_name, brand: r.brand, grams: r.grams,
        servingLabel: r.serving_label, servingQty: r.serving_qty,
        kcal: r.kcal_100g, protein: r.protein_100g, carb: r.carb_100g,
        fat: r.fat_100g, fiber: r.fiber_100g, ...quality(r),
        loggedAt: r.created_at ? new Date(r.created_at).toISOString() : undefined,
        eatenAt: r.eaten_at ? new Date(r.eaten_at).toISOString() : null,
      });
    }
    meals.set(r.name, meal);
  }
  return [...meals.values()].sort((a, b) => a.sortIndex - b.sortIndex || a.name.localeCompare(b.name));
}

/** When these foods were eaten (an ISO time the phone worked out), or null: not yet. */
export async function setEntriesEaten(entryIds: number[], at: string | null) {
  if (!entryIds.length) return;
  await sql`UPDATE entries SET eaten_at = ${at} WHERE id = ANY(${entryIds}::bigint[])`;
}

/** The meal row for (day, name), created only now that something goes in it. */
export async function findOrCreateMeal(day: string, name: string): Promise<number> {
  const sortIndex = STANDARD_MEALS.indexOf(name as (typeof STANDARD_MEALS)[number]);
  const [row] = (await sql`
    INSERT INTO day_meals (day, name, sort_index)
    VALUES (${day}, ${name}, ${sortIndex === -1 ? 100 : sortIndex})
    ON CONFLICT (day, name) DO UPDATE SET name = EXCLUDED.name
    RETURNING id`) as { id: number }[];
  return Number(row.id);
}

export async function addEntry(
  day: string, mealName: string, food: Omit<Entry, "id">,
): Promise<number> {
  const mealId = await findOrCreateMeal(day, mealName);
  const [row] = (await sql`
    INSERT INTO entries
      (day_meal_id, food_id, name, brand, grams, serving_label, serving_qty,
       kcal_100g, protein_100g, carb_100g, fat_100g, fiber_100g,
       satfat_100g, sugar_100g, omega3_fish_100g, omega3_plant_100g)
    VALUES (${mealId}, ${food.foodId}, ${food.name}, ${food.brand}, ${food.grams},
            ${food.servingLabel}, ${food.servingQty},
            ${food.kcal}, ${food.protein}, ${food.carb}, ${food.fat}, ${food.fiber},
            ${food.satFat}, ${food.sugar}, ${food.omega3Fish}, ${food.omega3Plant})
    RETURNING id`) as { id: number }[];
  return Number(row.id);
}

export async function updateEntryPortion(entryId: number, p: Portion): Promise<void> {
  await sql`
    UPDATE entries SET grams = ${p.grams}, serving_label = ${p.servingLabel},
                       serving_qty = ${p.servingQty}
     WHERE id = ${entryId}`;
}

/** One entry, with the day and meal it sits in — the edit screen. */
export async function getEntry(entryId: number): Promise<(Entry & { day: string; meal: string }) | null> {
  const rows = (await sql`
    SELECT e.*, to_char(m.day, 'YYYY-MM-DD') AS day, m.name AS meal
      FROM entries e JOIN day_meals m ON m.id = e.day_meal_id
     WHERE e.id = ${entryId}`) as Record<string, never>[];
  const r = rows[0] as unknown as {
    id: number; food_id: number | null; name: string; brand: string | null; grams: number;
    serving_label: string | null; serving_qty: number | null; day: string; meal: string;
    kcal_100g: number; protein_100g: number; carb_100g: number; fat_100g: number; fiber_100g: number | null; satfat_100g: number | null; sugar_100g: number | null;
    omega3_fish_100g: number | null; omega3_plant_100g: number | null;
  } | undefined;
  if (!r) return null;
  return {
    id: Number(r.id), foodId: r.food_id === null ? null : Number(r.food_id),
    name: r.name, brand: r.brand, grams: r.grams,
    servingLabel: r.serving_label, servingQty: r.serving_qty,
    kcal: r.kcal_100g, protein: r.protein_100g, carb: r.carb_100g,
    fat: r.fat_100g, fiber: r.fiber_100g, ...quality(r), day: r.day, meal: r.meal,
  };
}

/** How he portioned this food the last time he logged it, if ever. */
export async function getLastPortion(foodId: number): Promise<Portion | null> {
  const rows = (await sql`
    SELECT grams, serving_label, serving_qty FROM entries
     WHERE food_id = ${foodId} ORDER BY created_at DESC, id DESC LIMIT 1`) as
    { grams: number; serving_label: string | null; serving_qty: number | null }[];
  const r = rows[0];
  return r ? { grams: r.grams, servingLabel: r.serving_label, servingQty: r.serving_qty } : null;
}

/** Which of these days have anything logged — the dots on the week strip. */
export async function getLoggedDaysBetween(from: string, to: string): Promise<string[]> {
  const rows = (await sql`
    SELECT DISTINCT to_char(m.day, 'YYYY-MM-DD') AS day
      FROM day_meals m JOIN entries e ON e.day_meal_id = m.id
     WHERE m.day BETWEEN ${from} AND ${to}`) as { day: string }[];
  return rows.map((r) => r.day);
}

export async function deleteEntry(entryId: number): Promise<void> {
  await sql`DELETE FROM entries WHERE id = ${entryId}`;
}

/** Into another meal on the same day. The entry keeps its own macro snapshot. */
export async function moveEntry(entryId: number, day: string, mealName: string): Promise<void> {
  const mealId = await findOrCreateMeal(day, mealName);
  await sql`UPDATE entries SET day_meal_id = ${mealId} WHERE id = ${entryId}`;
}

/** A meal already logged, and the day it was on — the add screen's "Past meals". */
export type PastMeal = Meal & { id: number; day: string };

/**
 * The last two weeks of meals that have food in them, newest day first, up to
 * and including `day` — copying lunch into dinner works too. The meal being
 * filled is left out. Same name first within a day, so yesterday's Breakfast
 * leads when filling today's.
 */
export async function getPastMeals(day: string, meal: string, limit = 24): Promise<PastMeal[]> {
  const rows = (await sql`
    SELECT m.id, m.name, m.sort_index, to_char(m.day, 'YYYY-MM-DD') AS day,
           e.id AS entry_id, e.food_id, e.name AS entry_name, e.brand, e.grams,
           e.serving_label, e.serving_qty,
           e.kcal_100g, e.protein_100g, e.carb_100g, e.fat_100g, e.fiber_100g,
           e.satfat_100g, e.sugar_100g, e.omega3_fish_100g, e.omega3_plant_100g
      FROM day_meals m JOIN entries e ON e.day_meal_id = m.id
     WHERE m.day BETWEEN ${shiftDayIso(day, -14)} AND ${day}
       AND NOT (m.day = ${day} AND m.name = ${meal})
     ORDER BY m.day DESC, (m.name = ${meal}) DESC, m.sort_index, m.id, e.created_at, e.id`) as Record<string, never>[];
  const out = new Map<number, PastMeal>();
  for (const r of rows as unknown as {
    id: number; name: string; sort_index: number; day: string; entry_id: number;
    food_id: number | null; entry_name: string; brand: string | null; grams: number;
    serving_label: string | null; serving_qty: number | null;
    kcal_100g: number; protein_100g: number; carb_100g: number; fat_100g: number; fiber_100g: number | null; satfat_100g: number | null; sugar_100g: number | null;
    omega3_fish_100g: number | null; omega3_plant_100g: number | null;
  }[]) {
    const id = Number(r.id);
    if (!out.has(id)) {
      if (out.size >= limit) break;
      out.set(id, { id, name: r.name, sortIndex: r.sort_index, day: r.day, entries: [] });
    }
    out.get(id)!.entries.push({
      id: Number(r.entry_id), foodId: r.food_id === null ? null : Number(r.food_id),
      name: r.entry_name, brand: r.brand, grams: r.grams,
      servingLabel: r.serving_label, servingQty: r.serving_qty,
      kcal: r.kcal_100g, protein: r.protein_100g, carb: r.carb_100g,
      fat: r.fat_100g, fiber: r.fiber_100g, ...quality(r),
    });
  }
  return [...out.values()];
}

/** The 14-days-back bound, worked out from the phone's day string, not the server clock. */
function shiftDayIso(day: string, days: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * Every food of one meal, copied into (day, meal) in the same order. The copies
 * take the original entries' snapshots as they are: what he ate then is what he
 * is logging again, whatever the food says now.
 */
export async function copyMealEntries(fromMealId: number, day: string, mealName: string): Promise<void> {
  const mealId = await findOrCreateMeal(day, mealName);
  await sql`
    INSERT INTO entries
      (day_meal_id, food_id, name, brand, grams, serving_label, serving_qty,
       kcal_100g, protein_100g, carb_100g, fat_100g, fiber_100g,
       satfat_100g, sugar_100g, omega3_fish_100g, omega3_plant_100g)
    SELECT ${mealId}, food_id, name, brand, grams, serving_label, serving_qty,
           kcal_100g, protein_100g, carb_100g, fat_100g, fiber_100g,
       satfat_100g, sugar_100g, omega3_fish_100g, omega3_plant_100g
      FROM entries WHERE day_meal_id = ${fromMealId}
     ORDER BY created_at, id`;
}

/** Logged foods picked one by one from a past day: the snapshot as it is, at the amount on screen. */
export async function copyEntry(entryId: number, day: string, mealName: string, p: Portion): Promise<void> {
  const mealId = await findOrCreateMeal(day, mealName);
  await sql`
    INSERT INTO entries
      (day_meal_id, food_id, name, brand, grams, serving_label, serving_qty,
       kcal_100g, protein_100g, carb_100g, fat_100g, fiber_100g,
       satfat_100g, sugar_100g, omega3_fish_100g, omega3_plant_100g)
    SELECT ${mealId}, food_id, name, brand, ${p.grams}, ${p.servingLabel}, ${p.servingQty},
           kcal_100g, protein_100g, carb_100g, fat_100g, fiber_100g,
           satfat_100g, sugar_100g, omega3_fish_100g, omega3_plant_100g
      FROM entries WHERE id = ${entryId}`;
}

export async function deleteMeal(mealId: number): Promise<void> {
  await sql`DELETE FROM day_meals WHERE id = ${mealId}`;
}

/** Days that have anything logged, newest first — the History screen. */
export type DaySummary = { day: string; kcal: number; protein: number; carb: number; fat: number };

export async function getLoggedDays(limit = 60): Promise<DaySummary[]> {
  const rows = (await sql`
    SELECT to_char(m.day, 'YYYY-MM-DD') AS day,
           sum(e.grams * e.kcal_100g / 100)    AS kcal,
           sum(e.grams * e.protein_100g / 100) AS protein,
           sum(e.grams * e.carb_100g / 100)    AS carb,
           sum(e.grams * e.fat_100g / 100)     AS fat
      FROM day_meals m JOIN entries e ON e.day_meal_id = m.id
     GROUP BY m.day ORDER BY m.day DESC LIMIT ${limit}`) as Record<string, string>[];
  return rows.map((r) => ({
    day: r.day, kcal: Number(r.kcal), protein: Number(r.protein),
    carb: Number(r.carb), fat: Number(r.fat),
  }));
}

/** One day's four totals and nothing else, for the open widget route. */
export async function getDayTotals(day: string): Promise<Omit<DaySummary, "day">> {
  const [r] = (await sql`
    SELECT sum(e.grams * e.kcal_100g / 100)    AS kcal,
           sum(e.grams * e.fat_100g / 100)     AS fat,
           sum(e.grams * e.carb_100g / 100)    AS carb,
           sum(e.grams * e.protein_100g / 100) AS protein
      FROM day_meals m JOIN entries e ON e.day_meal_id = m.id
     WHERE m.day = ${day}`) as Record<string, string | null>[];
  // sum() over no rows is null: nothing logged that day, so a true zero.
  const n = (v: string | null) => Math.round(Number(v ?? 0) * 10) / 10;
  return { kcal: Math.round(Number(r.kcal ?? 0)), fat: n(r.fat), carb: n(r.carb), protein: n(r.protein) };
}

/* ----------------------------------------------------------------- foods */

/** Most-logged first, then most recent — what the add screen opens on. */
export async function getRecentFoods(limit = 20): Promise<RecentFood[]> {
  const rows = (await sql`
    SELECT f.*, last.grams AS last_grams, last.serving_label AS last_label,
           last.serving_qty AS last_qty
      FROM (SELECT food_id, count(*) AS uses, max(created_at) AS last_used
              FROM entries
             WHERE food_id IS NOT NULL AND created_at > now() - interval '60 days'
             GROUP BY food_id) u
      JOIN foods f ON f.id = u.food_id
      CROSS JOIN LATERAL (
        SELECT grams, serving_label, serving_qty FROM entries
         WHERE food_id = u.food_id ORDER BY created_at DESC, id DESC LIMIT 1) last
     ORDER BY u.uses DESC, u.last_used DESC
     LIMIT ${limit}`) as (FoodRow & { last_grams: number; last_label: string | null; last_qty: number | null })[];
  const foods = await withServings(rows);
  return foods.map((f, i) => ({
    ...f,
    last: { grams: rows[i].last_grams, servingLabel: rows[i].last_label, servingQty: rows[i].last_qty },
  }));
}

/**
 * Every food word has to start a word in the name or brand, so "aldi greek
 * yogurt" finds Friendly Farms and "apple" skips Pineapple. A shop named in the
 * query only moves its products up (lib/search.ts). `store` narrows to one
 * shop. If nothing has every word, one may miss and `loose` says so.
 */
export async function searchFoods(query: string, limit = 40, store: string | null = null): Promise<{ foods: Food[]; loose: boolean }> {
  const q = parseQuery(query);
  if (!q.words.length) {
    // Only a shop name typed: that shop's products.
    return { foods: q.store ? await getStoreFoods(q.store, limit) : [], loose: false };
  }
  let rows = await searchRows(q.patterns, store, q.words.length);
  let loose = false;
  // One extra word the product doesn't carry ("organic", "lean") used to empty
  // the list. Nothing found → allow one word to miss, best matches first.
  if (!rows.length && q.words.length > 1) {
    rows = await searchRows(q.patterns, store, q.words.length - 1, q.patterns[q.patterns.length - 1]);
    loose = rows.length > 0;
  }
  return { foods: await withServings(rankFoods(rows, q, loose).slice(0, limit)), loose };
}

async function searchRows(patterns: string[], store: string | null, need: number, orLast: string | null = null): Promise<(FoodRow & { hits: number })[]> {
  const rows = (await sql`
    SELECT * FROM (
      SELECT *, (SELECT count(*) FROM unnest(${patterns}::text[]) AS p
                  WHERE lower(name || ' ' || coalesce(brand, '')) ~ p) AS hits
        FROM foods
       WHERE (${store}::text IS NULL OR store = ${store})
    ) f
     WHERE hits >= ${need}
        OR (${orLast}::text IS NOT NULL AND lower(name || ' ' || coalesce(brand, '')) ~ ${orLast})
     ORDER BY hits DESC, length(name)
     LIMIT 600`) as (FoodRow & { hits: number | string })[];
  return rows.map((r) => ({ ...r, hits: Number(r.hits) }));
}

/** Which stores have products loaded — the add screen only shows those tabs. */
export async function getLoadedStores(): Promise<string[]> {
  const rows = (await sql`SELECT DISTINCT store FROM foods WHERE store IS NOT NULL`) as { store: string }[];
  return rows.map((r) => r.store);
}

/** One store's products in the order they were seeded: most-scanned first. */
export async function getStoreFoods(store: string, limit = 60): Promise<Food[]> {
  const rows = (await sql`
    SELECT * FROM foods WHERE store = ${store} ORDER BY id LIMIT ${limit}`) as FoodRow[];
  return withServings(rows);
}

export async function getFood(id: number): Promise<Food | null> {
  const rows = (await sql`SELECT * FROM foods WHERE id = ${id}`) as FoodRow[];
  if (!rows.length) return null;
  return (await withServings(rows))[0];
}

export async function getFoodByBarcode(barcode: string): Promise<Food | null> {
  const rows = (await sql`SELECT * FROM foods WHERE barcode = ${barcode}`) as FoodRow[];
  if (!rows.length) return null;
  return (await withServings(rows))[0];
}

/** Foods he made or scanned in — the library screen, USDA rows excluded. */
export async function getMyFoods(): Promise<Food[]> {
  const rows = (await sql`
    SELECT * FROM foods WHERE source IN ('off', 'manual') ORDER BY created_at DESC`) as FoodRow[];
  return withServings(rows);
}

export async function createFood(f: {
  name: string; brand: string | null; barcode: string | null;
  kcal: number; protein: number; carb: number; fat: number; fiber: number | null;
  satFat: number | null; sugar: number | null;
  source: Food["source"]; servings?: { label: string; grams: number }[];
}): Promise<number> {
  const [row] = (await sql`
    INSERT INTO foods (name, brand, barcode, kcal_100g, protein_100g, carb_100g,
                       fat_100g, fiber_100g,
       satfat_100g, sugar_100g, source)
    VALUES (${f.name}, ${f.brand}, ${f.barcode}, ${f.kcal}, ${f.protein},
            ${f.carb}, ${f.fat}, ${f.fiber}, ${f.satFat}, ${f.sugar}, ${f.source})
    ON CONFLICT (barcode) WHERE barcode IS NOT NULL
      DO UPDATE SET name = EXCLUDED.name
    RETURNING id`) as { id: number }[];
  const id = Number(row.id);
  for (const [i, s] of (f.servings ?? []).entries()) {
    await sql`
      INSERT INTO food_servings (food_id, label, grams, position)
      VALUES (${id}, ${s.label}, ${s.grams}, ${i})`;
  }
  return id;
}

export async function updateFood(id: number, f: {
  name: string; brand: string | null;
  kcal: number; protein: number; carb: number; fat: number; fiber: number | null;
  satFat: number | null; sugar: number | null;
  servings: { label: string; grams: number }[];
}): Promise<void> {
  // Entries keep their own serving label, so replacing the list rewrites nothing logged.
  await sql`DELETE FROM food_servings WHERE food_id = ${id}`;
  for (const [i, s] of f.servings.entries()) {
    await sql`
      INSERT INTO food_servings (food_id, label, grams, position)
      VALUES (${id}, ${s.label}, ${s.grams}, ${i})`;
  }
  // Entries carry their own snapshot, so this never rewrites what was logged.
  await sql`
    UPDATE foods
       SET name = ${f.name}, brand = ${f.brand}, kcal_100g = ${f.kcal},
           protein_100g = ${f.protein}, carb_100g = ${f.carb},
           fat_100g = ${f.fat}, fiber_100g = ${f.fiber},
           satfat_100g = ${f.satFat}, sugar_100g = ${f.sugar}
     WHERE id = ${id}`;
}

/** How many logged entries still point at this food — the edit screen's "also fix" count. */
export async function countEntriesForFood(id: number): Promise<number> {
  const [r] = (await sql`SELECT count(*)::int AS n FROM entries WHERE food_id = ${id}`) as { n: number }[];
  return r?.n ?? 0;
}

/**
 * The one deliberate exception to the snapshot rule: he ticked "also fix what's
 * already logged", because the numbers were wrong rather than changed. Grams and
 * serving stay; only the per-100 g numbers and the name are re-copied.
 */
export async function resnapshotEntries(foodId: number): Promise<void> {
  await sql`
    UPDATE entries e
       SET name = f.name, brand = f.brand, kcal_100g = f.kcal_100g,
           protein_100g = f.protein_100g, carb_100g = f.carb_100g,
           fat_100g = f.fat_100g, fiber_100g = f.fiber_100g,
           satfat_100g = f.satfat_100g, sugar_100g = f.sugar_100g,
           omega3_fish_100g = f.omega3_fish_100g, omega3_plant_100g = f.omega3_plant_100g
      FROM foods f
     WHERE f.id = ${foodId} AND e.food_id = f.id`;
}

export async function deleteFood(id: number): Promise<void> {
  await sql`DELETE FROM foods WHERE id = ${id}`;
}

export type Targets = { protein: number | null; carb: number | null; fat: number | null };

export async function getTargets(): Promise<Targets> {
  const rows = (await sql`SELECT protein, carb, fat FROM targets WHERE id = 1`) as Targets[];
  return rows[0] ?? { protein: null, carb: null, fat: null };
}

export async function saveTargets(t: Targets): Promise<void> {
  await sql`
    INSERT INTO targets (id, protein, carb, fat) VALUES (1, ${t.protein}, ${t.carb}, ${t.fat})
    ON CONFLICT (id) DO UPDATE SET protein = excluded.protein, carb = excluded.carb, fat = excluded.fat`;
}

/* ── Favorites ─────────────────────────────────────────────────────────────
   A saved food at a portion, or a whole meal. See db/schema.sql. */

export type FavoriteItem = Omit<Entry, "id" | "loggedAt">;
export type Favorite = { id: number; name: string; items: FavoriteItem[] };

/** Newest first. Items show the food's current numbers when it still exists —
 *  the same numbers adding it would log. */
export async function getFavorites(): Promise<Favorite[]> {
  const rows = (await sql`
    SELECT fv.id, fv.name, fi.food_id, fi.grams, fi.serving_label, fi.serving_qty,
           coalesce(f.name, fi.name) AS item_name,
           CASE WHEN f.id IS NULL THEN fi.brand        ELSE f.brand        END AS brand,
           CASE WHEN f.id IS NULL THEN fi.kcal_100g    ELSE f.kcal_100g    END AS kcal,
           CASE WHEN f.id IS NULL THEN fi.protein_100g ELSE f.protein_100g END AS protein,
           CASE WHEN f.id IS NULL THEN fi.carb_100g    ELSE f.carb_100g    END AS carb,
           CASE WHEN f.id IS NULL THEN fi.fat_100g     ELSE f.fat_100g     END AS fat,
           CASE WHEN f.id IS NULL THEN fi.fiber_100g   ELSE f.fiber_100g   END AS fiber,
           CASE WHEN f.id IS NULL THEN fi.satfat_100g ELSE f.satfat_100g END AS satfat_100g,
           CASE WHEN f.id IS NULL THEN fi.sugar_100g ELSE f.sugar_100g END AS sugar_100g,
           CASE WHEN f.id IS NULL THEN fi.omega3_fish_100g ELSE f.omega3_fish_100g END AS omega3_fish_100g,
           CASE WHEN f.id IS NULL THEN fi.omega3_plant_100g ELSE f.omega3_plant_100g END AS omega3_plant_100g
      FROM favorites fv
      JOIN favorite_items fi ON fi.favorite_id = fv.id
      LEFT JOIN foods f ON f.id = fi.food_id
     ORDER BY fv.created_at DESC, fv.id DESC, fi.position, fi.id`) as Record<string, never>[];
  const out = new Map<number, Favorite>();
  for (const r of rows as unknown as {
    id: number; name: string; food_id: number | null; grams: number; serving_label: string | null;
    serving_qty: number | null; item_name: string; brand: string | null;
    kcal: number; protein: number; carb: number; fat: number; fiber: number | null;
    satfat_100g: number | null; sugar_100g: number | null; omega3_fish_100g: number | null; omega3_plant_100g: number | null;
  }[]) {
    const id = Number(r.id);
    if (!out.has(id)) out.set(id, { id, name: r.name, items: [] });
    out.get(id)!.items.push({
      foodId: r.food_id === null ? null : Number(r.food_id), name: r.item_name, brand: r.brand,
      grams: r.grams, servingLabel: r.serving_label, servingQty: r.serving_qty,
      kcal: r.kcal, protein: r.protein, carb: r.carb, fat: r.fat, fiber: r.fiber, ...quality(r),
    });
  }
  return [...out.values()];
}

async function newFavorite(name: string): Promise<number> {
  const [row] = (await sql`INSERT INTO favorites (name) VALUES (${name}) RETURNING id`) as { id: number }[];
  return Number(row.id);
}

/** A ticked food on the add screen: from the library, or (entryId) a logged one from a past day. */
export type PickedItem = { foodId: number | null; entryId?: number } & Portion;

/** Foods at portions (one food, or several ticked on the add screen). */
export async function saveFoodsFavorite(name: string, items: PickedItem[]): Promise<number | null> {
  if (!items.length) return null;
  const favId = await newFavorite(name);
  let pos = 0;
  for (const it of items) {
    if (it.entryId) {
    await sql`
      INSERT INTO favorite_items (favorite_id, food_id, name, brand, grams, serving_label, serving_qty,
                                  kcal_100g, protein_100g, carb_100g, fat_100g, fiber_100g,
       satfat_100g, sugar_100g, omega3_fish_100g, omega3_plant_100g, position)
      SELECT ${favId}, food_id, name, brand, ${it.grams}, ${it.servingLabel}, ${it.servingQty},
             kcal_100g, protein_100g, carb_100g, fat_100g, fiber_100g,
       satfat_100g, sugar_100g, omega3_fish_100g, omega3_plant_100g, ${pos++}
        FROM entries WHERE id = ${it.entryId}`;
      continue;
    }
    await sql`
      INSERT INTO favorite_items (favorite_id, food_id, name, brand, grams, serving_label, serving_qty,
                                  kcal_100g, protein_100g, carb_100g, fat_100g, fiber_100g,
       satfat_100g, sugar_100g, omega3_fish_100g, omega3_plant_100g, position)
      SELECT ${favId}, id, name, brand, ${it.grams}, ${it.servingLabel}, ${it.servingQty},
             kcal_100g, protein_100g, carb_100g, fat_100g, fiber_100g,
       satfat_100g, sugar_100g, omega3_fish_100g, omega3_plant_100g, ${pos++}
        FROM foods WHERE id = ${it.foodId}`;
  }
  return favId;
}

/** One logged entry at the amount on screen, from its own snapshot (works with no food behind it). */
export async function saveEntryFavorite(entryId: number, p: Portion): Promise<number | null> {
  const [e] = (await sql`SELECT name FROM entries WHERE id = ${entryId}`) as { name: string }[];
  if (!e) return null;
  const favId = await newFavorite(e.name);
  await sql`
    INSERT INTO favorite_items (favorite_id, food_id, name, brand, grams, serving_label, serving_qty,
                                kcal_100g, protein_100g, carb_100g, fat_100g, fiber_100g,
       satfat_100g, sugar_100g, omega3_fish_100g, omega3_plant_100g, position)
    SELECT ${favId}, food_id, name, brand, ${p.grams}, ${p.servingLabel}, ${p.servingQty},
           kcal_100g, protein_100g, carb_100g, fat_100g, fiber_100g,
       satfat_100g, sugar_100g, omega3_fish_100g, omega3_plant_100g, 0
      FROM entries WHERE id = ${entryId}`;
  return favId;
}

/** Everything in a logged meal, as it was logged. */
export async function saveMealFavorite(name: string, mealId: number): Promise<number> {
  const favId = await newFavorite(name);
  await sql`
    INSERT INTO favorite_items (favorite_id, food_id, name, brand, grams, serving_label, serving_qty,
                                kcal_100g, protein_100g, carb_100g, fat_100g, fiber_100g,
       satfat_100g, sugar_100g, omega3_fish_100g, omega3_plant_100g, position)
    SELECT ${favId}, food_id, name, brand, grams, serving_label, serving_qty,
           kcal_100g, protein_100g, carb_100g, fat_100g, fiber_100g,
       satfat_100g, sugar_100g, omega3_fish_100g, omega3_plant_100g,
           (row_number() OVER (ORDER BY created_at, id))::int
      FROM entries WHERE day_meal_id = ${mealId}`;
  return favId;
}

/** A favorite into a day's meal: new entries, each a fresh snapshot. */
export async function addFavoriteToDay(favoriteId: number, day: string, mealName: string): Promise<void> {
  const mealId = await findOrCreateMeal(day, mealName);
  await sql`
    INSERT INTO entries
      (day_meal_id, food_id, name, brand, grams, serving_label, serving_qty,
       kcal_100g, protein_100g, carb_100g, fat_100g, fiber_100g,
       satfat_100g, sugar_100g, omega3_fish_100g, omega3_plant_100g)
    SELECT ${mealId}, fi.food_id, coalesce(f.name, fi.name),
           CASE WHEN f.id IS NULL THEN fi.brand ELSE f.brand END,
           fi.grams, fi.serving_label, fi.serving_qty,
           CASE WHEN f.id IS NULL THEN fi.kcal_100g    ELSE f.kcal_100g    END,
           CASE WHEN f.id IS NULL THEN fi.protein_100g ELSE f.protein_100g END,
           CASE WHEN f.id IS NULL THEN fi.carb_100g    ELSE f.carb_100g    END,
           CASE WHEN f.id IS NULL THEN fi.fat_100g     ELSE f.fat_100g     END,
           CASE WHEN f.id IS NULL THEN fi.fiber_100g   ELSE f.fiber_100g   END,
           CASE WHEN f.id IS NULL THEN fi.satfat_100g ELSE f.satfat_100g END,
           CASE WHEN f.id IS NULL THEN fi.sugar_100g ELSE f.sugar_100g END,
           CASE WHEN f.id IS NULL THEN fi.omega3_fish_100g ELSE f.omega3_fish_100g END,
           CASE WHEN f.id IS NULL THEN fi.omega3_plant_100g ELSE f.omega3_plant_100g END
      FROM favorite_items fi LEFT JOIN foods f ON f.id = fi.food_id
     WHERE fi.favorite_id = ${favoriteId}
     ORDER BY fi.position, fi.id`;
}

export async function deleteFavorite(id: number): Promise<void> {
  await sql`DELETE FROM favorites WHERE id = ${id}`;
}
