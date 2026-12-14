"use client";

import { useEffect, useState } from "react";
import { toDayString } from "@/lib/day";

/**
 * Under a meal's header: has he eaten it yet? Food logged into a meal is only
 * planned until he taps "Ate it" (now) or picks a time; the digestion clock
 * (lib/digest.ts) starts there. Once eaten, the time stays editable; clearing
 * it in the picker puts the meal back to not eaten.
 *
 * "Ate it" only shows on today: on another day "now" would be the wrong date,
 * so there he picks a time, which lands on the day being shown. Times are the
 * phone's own clock — the server is UTC.
 */
export function EatenControl({ day, eatenAt, onChange }: {
  day: string;
  eatenAt: string | null;
  onChange: (at: string | null) => void;
}) {
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => setToday(toDayString(new Date())), []);

  const pick = (v: string) => onChange(v ? new Date(`${day}T${v}`).toISOString() : null);
  // 16px on the input so iOS doesn't zoom the page when it opens.
  const input = "tnum min-h-9 min-w-[6.5rem] rounded-lg bg-sunken px-2 text-base font-semibold text-ink";

  if (eatenAt) {
    return (
      <label className="flex items-center gap-2 px-5 pb-3 text-[0.8125rem] text-ink-dim">
        Eaten at
        <input type="time" className={input} value={hhmm(eatenAt)} onChange={(e) => pick(e.target.value)} />
      </label>
    );
  }
  return (
    <div className="flex items-center gap-3 px-5 pb-3 text-[0.8125rem] text-ink-dim">
      {today === day && (
        <button type="button" onClick={() => onChange(new Date().toISOString())}
                className="press min-h-9 rounded-full bg-accent px-4 text-sm font-semibold text-white">
          Ate it
        </button>
      )}
      <label className="flex items-center gap-2">
        {today === day ? "or at" : "Eaten at"}
        <input type="time" className={input} value="" onChange={(e) => pick(e.target.value)} />
      </label>
    </div>
  );
}

/** "13:05" from an ISO time, in the phone's clock — what <input type="time"> wants. */
function hhmm(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
