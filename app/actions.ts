"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as db from "@/lib/db";
import { lookupBarcode } from "@/lib/off";
import { QUICK_GRAMS, QUICK_LABEL } from "@/lib/servings";
import type { Food, Portion } from "@/lib/types";

/* Every action takes the day as a string the phone worked out for itself.
   Nothing here asks Postgres what today is — Vercel runs UTC. */

/** The portion a form sent: grams always, the serving it came from when there was one. */
function readPortion(formData: FormData): Portion | null {
  const grams = Number(String(formData.get("grams") ?? "").replace(",", "."));
  if (!Number.isFinite(grams) || grams <= 0) return null;
  const label = String(formData.get("servingLabel") ?? "").trim();
  const qty = Number(formData.get("servingQty"));
  return label && Number.isFinite(qty) && qty > 0
    ? { grams, servingLabel: label, servingQty: qty }
    : { grams, servingLabel: null, servingQty: null };
}

async function logPortion(day: string, meal: string, foodId: number, portion: Portion) {
  const food = await db.getFood(foodId);
  if (!food) return null;
  // The entry takes a copy of the macros. Editing the food later must not
  // rewrite what he ate — see db/schema.sql.
  return db.addEntry(day, meal, {
    foodId: food.id, name: food.name, brand: food.brand, ...portion,
    kcal: food.kcal, protein: food.protein, carb: food.carb,
    fat: food.fat, fiber: food.fiber, satFat: food.satFat, sugar: food.sugar,
    omega3Fish: food.omega3Fish, omega3Plant: food.omega3Plant,
  });
}

export async function logFood(formData: FormData) {
  const day = String(formData.get("day"));
  const meal = String(formData.get("meal"));
  const portion = readPortion(formData);
  if (!day || !meal || !portion) return;
  await logPortion(day, meal, Number(formData.get("foodId")), portion);
  revalidatePath("/");
  redirect(`/?d=${day}`);
}

/**
 * Several foods ticked on the add screen, each at the portion its row showed:
 * last time's for a recent food, else its first serving, else 100 g.
 */
export async function addMany(formData: FormData) {
  const day = String(formData.get("day"));
  const meal = String(formData.get("meal"));
  const items = JSON.parse(String(formData.get("items") ?? "[]")) as db.PickedItem[];
  if (!day || !meal) return;
  // In order, so they list in the order he ticked them.
  for (const it of items) {
    if (!(it.grams > 0)) continue;
    // Ticked on a past day: the same snapshot again, quick adds included.
    if (it.entryId) { 
      await db.copyEntry(Number(it.entryId), day, meal, {
        grams: it.grams, servingLabel: it.servingLabel ?? null, servingQty: it.servingQty ?? null,
      });
      continue;
    }
    await logPortion(day, meal, Number(it.foodId), {
      grams: it.grams, servingLabel: it.servingLabel ?? null, servingQty: it.servingQty ?? null,
    });
  }
  revalidatePath("/");
  redirect(`/?d=${day}`);
}

export async function updateEntry(formData: FormData) {
  const portion = readPortion(formData);
  if (portion) await db.updateEntryPortion(Number(formData.get("entryId")), portion);
  revalidatePath("/");
  redirect(`/?d=${String(formData.get("day"))}`);
}

export async function removeEntry(formData: FormData) {
  await db.deleteEntry(Number(formData.get("entryId")));
  revalidatePath("/");
  const day = String(formData.get("day") ?? "");
  if (day) redirect(`/?d=${day}`);
}

/** The swipe on the day screen: gone, and the page stays where it is. */
export async function deleteEntryInPlace(entryId: number) {
  await db.deleteEntry(entryId);
  revalidatePath("/");
}

/** "Ate it" on a meal card, or a time picked, for the foods it covers; null puts them back to not eaten. */
export async function setEntriesEaten(entryIds: number[], at: string | null) {
  if (at !== null && Number.isNaN(Date.parse(at))) return;
  const ids = entryIds.map(Number).filter((n) => n > 0);
  await db.setEntriesEaten(ids, at);
  revalidatePath("/");
}

/** A food dragged onto another meal on the day screen. */
export async function moveEntryToMeal(entryId: number, day: string, meal: string) {
  await db.moveEntry(entryId, day, meal);
  revalidatePath("/");
}

/* ── Favorites (add screen) ── */

const favName = (v: FormDataEntryValue | null, fallback: string) =>
  (String(v ?? "").trim() || fallback).slice(0, 80);

/** "Save as favorite" on the portion screen: this food at this amount. */
export async function saveFoodFavorite(formData: FormData) {
  const day = String(formData.get("day"));
  const meal = String(formData.get("meal"));
  const portion = readPortion(formData);
  const foodId = Number(formData.get("foodId"));
  const food = await db.getFood(foodId);
  if (!food || !portion) return;
  await db.saveFoodsFavorite(food.name, [{ foodId, ...portion }]);
  revalidatePath("/add");
  revalidatePath("/favorites");
  redirect(`/add?d=${day}&meal=${encodeURIComponent(meal)}&tab=fav`);
}

/** From a logged entry's screen: the amount shown, saved as a favorite. Stays on the screen. */
export async function saveEntryFavorite(formData: FormData) {
  const entryId = Number(formData.get("entryId"));
  const portion = readPortion(formData);
  if (!(entryId > 0) || !portion) return;
  await db.saveEntryFavorite(entryId, portion);
  revalidatePath("/add");
  revalidatePath("/favorites");
  redirect(`/entry/${entryId}?fav=1`);
}

/** Ticked foods saved together, or a logged meal, under a name he typed. */
export async function saveFavorite(
  name: string,
  from: { foods: db.PickedItem[] } | { mealId: number },
) {
  if ("mealId" in from) await db.saveMealFavorite(favName(name, "Favorite meal"), Number(from.mealId));
  else await db.saveFoodsFavorite(favName(name, "Favorite"), from.foods.filter((f) => f.grams > 0));
  revalidatePath("/add");
  revalidatePath("/favorites");
}

export async function addFavorite(formData: FormData) {
  const day = String(formData.get("day"));
  const meal = String(formData.get("meal"));
  const id = Number(formData.get("favoriteId"));
  if (!day || !meal || !(id > 0)) return;
  await db.addFavoriteToDay(id, day, meal);
  revalidatePath("/");
  redirect(`/?d=${day}`);
}

export async function removeFavorite(id: number) {
  await db.deleteFavorite(id);
  revalidatePath("/add");
  revalidatePath("/favorites");
}

/** "Past meals" on the add screen: everything in that meal, again, into this one. */
export async function copyMeal(formData: FormData) {
  const day = String(formData.get("day"));
  const meal = String(formData.get("meal"));
  const from = Number(formData.get("fromMealId"));
  if (!day || !meal || !(from > 0)) return;
  await db.copyMealEntries(from, day, meal);
  revalidatePath("/");
  redirect(`/?d=${day}`);
}

/**
 * A meal typed in as fat / carbs / protein, with no food behind it — a
 * restaurant plate. Stored like any entry: one "quick add" portion is 100 g of
 * a food whose per-100 g numbers are what he typed, so every total still works.
 */
export async function quickAdd(formData: FormData) {
  const day = String(formData.get("day"));
  const meal = String(formData.get("meal"));
  const num = (k: string) => {
    const n = Number(String(formData.get(k) ?? "").trim().replace(",", "."));
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const fat = num("fat"), carb = num("carb"), protein = num("protein");
  const kcal = num("kcal") || fat * 9 + carb * 4 + protein * 4;
  if (!day || !meal || !(kcal > 0)) return;
  await db.addEntry(day, meal, {
    foodId: null, name: String(formData.get("name") ?? "").trim() || "Quick add", brand: null,
    grams: QUICK_GRAMS, servingLabel: QUICK_LABEL, servingQty: 1,
    kcal, protein, carb, fat, fiber: null, satFat: null, sugar: null, omega3Fish: null, omega3Plant: null,
  });
  revalidatePath("/");
  redirect(`/?d=${day}`);
}

export async function addMeal(formData: FormData) {
  const day = String(formData.get("day"));
  const name = String(formData.get("name") ?? "").trim();
  if (!day || !name) return;
  await db.findOrCreateMeal(day, name);
  revalidatePath("/");
}

export async function removeMeal(formData: FormData) {
  await db.deleteMeal(Number(formData.get("mealId")));
  revalidatePath("/");
}

/**
 * The food form, read once for create, edit and the scanner. Labels are
 * usually printed per serving, so the numbers can come in either way; they
 * are stored per 100 g regardless.
 */
function readFoodForm(formData: FormData) {
  const num = (v: FormDataEntryValue | null) => Number(String(v ?? "").trim().replace(",", "."));
  const labels = formData.getAll("servingLabel").map((v) => String(v).trim());
  const grams = formData.getAll("servingGrams").map(num);
  const servings = labels
    .map((label, i) => ({ label: label || "1 serving", grams: grams[i] }))
    .filter((s) => Number.isFinite(s.grams) && s.grams > 0);

  // "serving" means the numbers are for the first serving in the list.
  const basisGrams = formData.get("basis") === "serving" && servings[0] ? servings[0].grams : 100;
  const per100 = (k: string) => {
    const v = num(formData.get(k));
    return Number.isFinite(v) && v >= 0 ? (v * 100) / basisGrams : 0;
  };
  // Left blank means "I don't know", which is not the same as zero.
  const maybe = (k: string) => (String(formData.get(k) ?? "").trim() === "" ? null : per100(k));
  return {
    name: String(formData.get("name") ?? "").trim() || "Unnamed food",
    brand: String(formData.get("brand") ?? "").trim() || null,
    kcal: per100("kcal"), protein: per100("protein"), carb: per100("carb"), fat: per100("fat"),
    fiber: maybe("fiber"), satFat: maybe("satFat"), sugar: maybe("sugar"),
    servings,
  };
}

/** Saves a food typed in by hand, or one the scanner could not find anywhere. */
export async function saveFood(formData: FormData) {
  const barcode = String(formData.get("barcode") ?? "").trim() || null;
  const id = await db.createFood({
    ...readFoodForm(formData), barcode, source: barcode ? "off" : "manual",
  });

  const day = String(formData.get("day") ?? "");
  const meal = String(formData.get("meal") ?? "");
  revalidatePath("/foods");
  if (day && meal) redirect(`/add/${id}?d=${day}&meal=${encodeURIComponent(meal)}`);
  redirect("/foods");
}

/** Where an edit came from — the day, or the add screen — so Save goes back there. Paths in this app only. */
function safeBack(v: FormDataEntryValue | null): string | null {
  const s = String(v ?? "");
  return s.startsWith("/") && !s.startsWith("//") ? s : null;
}

export async function editFood(formData: FormData) {
  const id = Number(formData.get("foodId"));
  await db.updateFood(id, readFoodForm(formData));
  // Only when he ticked it: a wrong label is fixed everywhere, a recipe change is not.
  if (formData.get("fixLogged") === "on") await db.resnapshotEntries(id);
  revalidatePath("/");
  revalidatePath("/foods");
  redirect(safeBack(formData.get("back")) ?? "/foods");
}

export async function removeFood(formData: FormData) {
  await db.deleteFood(Number(formData.get("foodId")));
  revalidatePath("/foods");
  redirect("/foods");
}

/**
 * What the scanner calls. Checks his own library first — a barcode he has
 * scanned before never leaves the server — then Open Food Facts.
 */
export async function resolveBarcode(barcode: string): Promise<
  { status: "known"; food: Food } |
  { status: "found"; product: NonNullable<Awaited<ReturnType<typeof lookupBarcode>>> } |
  { status: "unknown" }
> {
  const known = await db.getFoodByBarcode(barcode);
  if (known) return { status: "known", food: known };

  const product = await lookupBarcode(barcode);
  if (!product) return { status: "unknown" };
  return { status: "found", product };
}

/**
 * Takes an Open Food Facts hit into his own library, then goes straight to the
 * portion step. From here on that barcode resolves locally — OFF is asked once.
 */
export async function adoptOffProduct(formData: FormData) {
  const barcode = String(formData.get("barcode") ?? "").trim();
  const day = String(formData.get("day") ?? "");
  const meal = String(formData.get("meal") ?? "");
  const num = (k: string) => Number(formData.get(k)) || 0;
  const maybe = (k: string) => (String(formData.get(k) ?? "").trim() === "" ? null : Number(formData.get(k)));
  let servingGrams = Number(formData.get("servingGrams"));
  let servingLabel = String(formData.get("servingLabel") ?? "").trim();
  let satFat = maybe("satFat"), sugar = maybe("sugar");
  // Search results carry no serving size; the product itself does. One call, once.
  if (barcode && !(servingGrams > 0)) {
    const full = await lookupBarcode(barcode);
    if (full?.servingGrams) { servingGrams = full.servingGrams; servingLabel = full.servingLabel; }
    satFat ??= full?.satFat ?? null;
    sugar ??= full?.sugar ?? null;
  }

  const existing = barcode ? await db.getFoodByBarcode(barcode) : null;
  const id = existing?.id ?? await db.createFood({
    name: String(formData.get("name") ?? "").trim() || "Unnamed food",
    brand: String(formData.get("brand") ?? "").trim() || null,
    barcode: barcode || null,
    kcal: num("kcal"), protein: num("protein"), carb: num("carb"), fat: num("fat"),
    fiber: maybe("fiber"), satFat, sugar,
    source: "off",
    servings: Number.isFinite(servingGrams) && servingGrams > 0
      ? [{ label: servingLabel || "1 serving", grams: servingGrams }]
      : [],
  });

  redirect(`/add/${id}?d=${day}&meal=${encodeURIComponent(meal)}`);
}

/** The add screen's search box: the library first, then Open Food Facts. A store narrows both to that shop. */
export async function searchEverything(query: string, store: string | null = null) {
  const { searchProducts } = await import("@/lib/off");
  const [mine, off] = await Promise.all([
    db.searchFoods(query, 40, store),
    !store && query.trim().length >= 3 ? searchProducts(query) : Promise.resolve([]),
  ]);
  const seen = new Set(mine.foods.map((f) => f.barcode).filter(Boolean));
  return {
    mine: mine.foods,
    // Nothing had every word typed; these are the closest, one word short.
    loose: mine.loose,
    // A crowd-typed product whose numbers don't add up is left out of search;
    // scanning it still works, and lands on the form with the reason shown.
    off: off.filter((p) => !seen.has(p.barcode) && !p.problem).slice(0, 10),
  };
}

/** Blank means no target for that macro, not a target of zero. */
export async function saveTargets(formData: FormData) {
  const target = (k: string) => {
    const n = Number(String(formData.get(k) ?? "").trim().replace(",", "."));
    return String(formData.get(k) ?? "").trim() && Number.isFinite(n) && n > 0 ? n : null;
  };
  await db.saveTargets({ protein: target("protein"), carb: target("carb"), fat: target("fat") });
  revalidatePath("/");
  const day = String(formData.get("day") ?? "");
  redirect(day ? `/?d=${day}` : "/");
}

/** A store's most-scanned products, for browsing that store on the add screen. */
export async function browseStore(store: string) {
  return db.getStoreFoods(store, 80);
}
