"use client";

import { useState, useTransition } from "react";
import { addFavorite, removeFavorite } from "@/app/actions";
import { forGrams, kcal, sumMacros } from "@/lib/macros";
import { toDayString } from "@/lib/day";
import { portionText } from "@/lib/servings";
import { STANDARD_MEALS } from "@/lib/types";
import type { Favorite } from "@/lib/db";
import { MacroInline } from "./macro-bar";
import { List, SectionLabel } from "./ui";

/** The meal a favorite most likely goes into at this hour. */
function guessMeal(h: number): string {
  if (h < 11) return "Breakfast";
  if (h < 15) return "Lunch";
  if (h >= 17 && h < 22) return "Dinner";
  return "Snack";
}

/**
 * Favorites from the bottom nav. There is no meal in context here, so "Add"
 * opens a row of meals; picking one adds it to today (the phone's today) and
 * goes to the day screen.
 */
export function FavoritesScreen({ favorites }: { favorites: Favorite[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [gone, setGone] = useState<number[]>([]);
  const [, start] = useTransition();
  const list = favorites.filter((f) => !gone.includes(f.id));

  if (list.length === 0) {
    return (
      <p className="rounded-3xl bg-surface px-5 py-6 text-center text-sm leading-relaxed text-ink-dim shadow-card">
        No favorites yet. When you add food to a meal, save a food at your usual amount, tick a few foods
        and tap the star, or save a whole meal. They show up here, one tap from today.
      </p>
    );
  }

  return (
    <section>
      <SectionLabel right={
        <button type="button" onClick={() => { setEditing((v) => !v); setOpen(null); }}
                className="press min-h-9 rounded-full px-2 text-sm font-semibold text-accent-ink">
          {editing ? "Done" : "Edit"}
        </button>
      }>Add to today</SectionLabel>
      <List>
        {list.map((f) => {
          const total = sumMacros(f.items.map((e) => forGrams(e, e.grams)));
          const one = f.items.length === 1 ? f.items[0] : null;
          const isOpen = open === f.id;
          return (
            <li key={f.id} className="py-2.5 pl-5 pr-2">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[0.9375rem] font-medium">{f.name}</span>
                    <span className="tnum shrink-0 text-[0.9375rem] font-semibold">
                      {kcal(total.kcal)}<span className="ml-0.5 text-xs font-medium text-ink-faint">kcal</span>
                    </span>
                  </span>
                  <span className="line-clamp-2 text-[0.8125rem] text-ink-dim">
                    {one ? [portionText(one), one.brand].filter(Boolean).join(" · ") : f.items.map((e) => e.name).join(" · ")}
                  </span>
                  <MacroInline m={total} className="mt-0.5" />
                </span>
                {editing ? (
                  <button type="button" aria-label={`Remove ${f.name} from favorites`}
                          onClick={() => { setGone((g) => [...g, f.id]); start(() => removeFavorite(f.id)); }}
                          className="press min-h-11 shrink-0 rounded-full px-3.5 text-sm font-semibold text-bad">
                    Remove
                  </button>
                ) : (
                  <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : f.id)}
                          className={`press min-h-11 shrink-0 rounded-full px-3.5 text-sm font-semibold ${
                            isOpen ? "bg-sunken text-ink-dim" : "bg-accent-soft text-accent-ink"}`}>
                    {isOpen ? "Cancel" : "Add"}
                  </button>
                )}
              </div>
              {isOpen && !editing && <MealPicker favoriteId={f.id} />}
            </li>
          );
        })}
      </List>
    </section>
  );
}

function MealPicker({ favoriteId }: { favoriteId: number }) {
  const now = new Date();
  const day = toDayString(now);
  const likely = guessMeal(now.getHours());
  return (
    <div className="mt-2 pr-1">
      <p className="mb-1.5 text-[0.8125rem] text-ink-dim">Add to today’s…</p>
      <div className="grid grid-cols-4 gap-1.5">
        {STANDARD_MEALS.map((m) => (
          <form key={m} action={addFavorite}>
            <input type="hidden" name="day" value={day} />
            <input type="hidden" name="meal" value={m} />
            <input type="hidden" name="favoriteId" value={favoriteId} />
            <button type="submit"
                    className={`press min-h-11 w-full rounded-xl text-[0.8125rem] font-semibold ${
                      m === likely ? "bg-accent text-white" : "bg-sunken text-ink"}`}>
              {m}
            </button>
          </form>
        ))}
      </div>
    </div>
  );
}
