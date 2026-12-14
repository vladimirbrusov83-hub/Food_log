"use client";

import { useState } from "react";
import { g, kcal } from "@/lib/macros";
import { MACROS } from "./macro-bar";
import { Card, inputClass } from "./ui";

type Key = "fat" | "carb" | "protein";

/**
 * Quick add: a name if he wants one, then fat / carbs / protein. Calories are
 * worked out (9 / 4 / 4) unless he types the number from a menu. Fiber stays
 * unknown, never 0, so the day's fiber shows a "+".
 */
export function QuickForm({ action, day, meal }:
  { action: (fd: FormData) => void | Promise<void>; day: string; meal: string }) {
  const [vals, setVals] = useState<Record<Key, string>>({ fat: "", carb: "", protein: "" });
  const [cal, setCal] = useState("");
  const n = (v: string) => { const x = Number(v.replace(",", ".")); return Number.isFinite(x) && x > 0 ? x : 0; };
  const worked = n(vals.fat) * 9 + n(vals.carb) * 4 + n(vals.protein) * 4;
  const total = n(cal) || worked;
  const huge = total >= 1500;
  const [askedAt, setAskedAt] = useState<number | null>(null);
  const asking = huge && askedAt === total;

  return (
    <form action={action} className="space-y-4"
          onSubmit={(e) => { if (huge && askedAt !== total) { e.preventDefault(); setAskedAt(total); } }}>
      <input type="hidden" name="day" value={day} />
      <input type="hidden" name="meal" value={meal} />
      <Card className="space-y-4 p-5">
        <label className="block">
          <span className="mb-1.5 block px-1 text-[0.8125rem] font-medium text-ink-dim">
            Name<span className="text-ink-faint"> · optional</span>
          </span>
          <input name="name" placeholder="Quick add" autoComplete="off" className={inputClass} />
        </label>
        <div className="grid grid-cols-3 gap-2">
          {MACROS.map((x) => (
            <label key={x.key} className="block min-w-0">
              <span className="mb-1.5 flex items-center gap-1.5 px-1 text-[0.8125rem] font-medium text-ink-dim">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: x.color }} />{x.label}
              </span>
              <span className="relative block">
                <input name={x.key} type="number" inputMode="decimal" step="any" min="0" placeholder="0"
                       value={vals[x.key as Key]} onChange={(e) => setVals((v) => ({ ...v, [x.key]: e.target.value }))}
                       className={`${inputClass} tnum pr-7`} />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-ink-dim">g</span>
              </span>
            </label>
          ))}
        </div>
        <label className="block">
          <span className="mb-1.5 block px-1 text-[0.8125rem] font-medium text-ink-dim">
            Calories<span className="text-ink-faint"> · blank works it out from the grams</span>
          </span>
          <span className="relative block">
            <input name="kcal" type="number" inputMode="decimal" step="any" min="0"
                   placeholder={worked ? g(Math.round(worked)) : "0"}
                   value={cal} onChange={(e) => setCal(e.target.value)}
                   className={`${inputClass} tnum pr-12`} />
            <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm text-ink-dim">kcal</span>
          </span>
        </label>
      </Card>

      {asking && (
        <p role="alert" className="rounded-2xl bg-sunken px-4 py-3 text-center text-sm text-ink">
          That’s <span className="tnum font-semibold">{kcal(total).toLocaleString("en-US")} kcal</span> for one item.
          Tap again if that’s right.
        </p>
      )}

      <button type="submit" disabled={!(total > 0)}
              className="press flex min-h-14 w-full items-center justify-between rounded-2xl bg-accent px-5 text-base font-semibold text-white shadow-float disabled:opacity-40">
        <span>{asking ? "Yes, add it" : `Add to ${meal}`}</span>
        <span className="tnum text-white/80">{kcal(total)} kcal</span>
      </button>
    </form>
  );
}
