"use client";

import { useEffect, useState } from "react";
import { digestHours } from "@/lib/digest";
import { forGrams, sumMacros } from "@/lib/macros";
import { toDayString } from "@/lib/day";
import type { Meal } from "@/lib/types";

/**
 * Under the day's ring: when the meal he logged last should be digested —
 * the same estimate and clock time the meal card shows, for the newest meal.
 * Only when that food was logged on the day being shown (a breakfast typed in
 * that evening has no real eating time), and only in the phone's own clock.
 */
export function LastDigest({ meals, day }: { meals: Meal[]; day: string }) {
  const [text, setText] = useState<string | null>(null);

  // The meal holding the most recently logged food.
  let last: { meal: Meal; at: string } | null = null;
  for (const m of meals) {
    for (const e of m.entries) {
      if (e.loggedAt && (!last || e.loggedAt > last.at)) last = { meal: m, at: e.loggedAt };
    }
  }
  const name = last?.meal.name;
  const at = last?.at;
  const kcal = last ? sumMacros(last.meal.entries.map((e) => forGrams(e, e.grams))).kcal : 0;

  useEffect(() => {
    if (!name || !at || !kcal) return setText(null);
    const t = new Date(at);
    if (toDayString(t) !== day) return setText(null);
    const update = () => {
      const done = new Date(t.getTime() + digestHours(kcal) * 3600_000);
      const clock = done.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(/\s/g, "").toLowerCase();
      setText(done.getTime() > Date.now() ? `${name} digested by about ${clock}` : `${name} digested since about ${clock}`);
    };
    update();
    const id = setInterval(update, 60_000);
    return () => clearInterval(id);
  }, [name, at, kcal, day]);

  if (!text) return null;
  return <p className="mt-4 border-t border-line pt-3 text-[0.8125rem] text-ink-dim">{text}</p>;
}
