"use client";

import { useEffect, useState } from "react";
import { stomachQueue, type Digested } from "@/lib/digest";
import { toDayString } from "@/lib/day";
import { forGrams, sumMacros } from "@/lib/macros";
import type { Entry, Meal } from "@/lib/types";

/**
 * The day's eaten food runs through the stomach queue (lib/digest.ts). Each
 * food's time is when he said he ate it ("Ate it" or a picked time); food not
 * eaten yet is left out. It only counts when that time falls on the day being
 * shown. Worked out after mount, in the phone's own timezone (the server is UTC).
 */
export function useStomach(meals: Meal[], day: string): Digested[] | null {
  // One item per time a meal's foods were eaten: food added to a meal after
  // he ate it has its own time (or none yet).
  const input = meals.flatMap((m) => eatenBatches(m.entries).map((b) => ({
    name: m.name,
    at: b.at,
    kcal: sumMacros(b.entries.map((e) => forGrams(e, e.grams))).kcal,
  })));
  const key = JSON.stringify(input);
  const [q, setQ] = useState<Digested[] | null>(null);
  useEffect(() => {
    const eaten = (JSON.parse(key) as typeof input)
      .filter((m) => m.at && m.kcal > 0 && toDayString(new Date(m.at)) === day)
      .map((m) => ({ name: m.name, at: new Date(m.at).getTime(), kcal: m.kcal }));
    setQ(stomachQueue(eaten));
  }, [key, day]);
  return q;
}

/** A meal's eaten foods grouped by when they were eaten, earliest first. */
export function eatenBatches(entries: Entry[]): { at: string; entries: Entry[] }[] {
  const by = new Map<string, Entry[]>();
  for (const e of entries) if (e.eatenAt) by.set(e.eatenAt, [...(by.get(e.eatenAt) ?? []), e]);
  return [...by].sort(([a], [b]) => Date.parse(a) - Date.parse(b)).map(([at, entries]) => ({ at, entries }));
}
