"use client";

import { useEffect, useState } from "react";
import { stomachQueue, type Digested } from "@/lib/digest";
import { toDayString } from "@/lib/day";
import { forGrams, sumMacros } from "@/lib/macros";
import type { Meal } from "@/lib/types";

/**
 * The day's eaten meals run through the stomach queue (lib/digest.ts). A
 * meal's time is when he said he ate it ("Ate it" or a picked time); one not
 * eaten yet is left out. It only counts when that time falls on the day being
 * shown. Worked out after mount, in the phone's own timezone (the server is UTC).
 */
export function useStomach(meals: Meal[], day: string): Digested[] | null {
  const input = meals.map((m) => ({
    name: m.name,
    at: m.eatenAt ?? "",
    kcal: sumMacros(m.entries.map((e) => forGrams(e, e.grams))).kcal,
  }));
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
