"use client";

import { useEffect, useState } from "react";
import { clockText } from "@/lib/digest";
import type { Meal } from "@/lib/types";
import { useStomach } from "./use-stomach";

/**
 * Beside the day's ring: when the food eaten so far should be digested — the
 * end of the stomach queue (lib/digest.ts). If the last meal went into an
 * empty stomach it is named, as on its card; if it stacked on an earlier
 * meal, the line is about the whole stomach.
 */
export function LastDigest({ meals, day }: { meals: Meal[]; day: string }) {
  const q = useStomach(meals, day);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const last = q?.[q.length - 1];
  if (!last || now === null) return null;
  const who = last.after ? "Stomach empty" : `${last.name} digested`;
  return (
    <p className="text-[0.8125rem] text-ink-dim">
      {who}
      <span className="block text-[0.9375rem] font-semibold text-ink">
        {last.done > now ? "by" : "since"} about {clockText(last.done)}
      </span>
    </p>
  );
}
