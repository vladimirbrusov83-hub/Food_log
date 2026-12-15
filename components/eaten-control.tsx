"use client";

import { useEffect, useState } from "react";
import { toDayString } from "@/lib/day";

/**
 * Under a meal's header: has he eaten it yet? Food logged into a meal is only
 * planned until he taps "Ate it" (now) or picks a time — per lot of food, so
 * something added after the meal was eaten gets its own control; the digestion clock
 * (lib/digest.ts) starts there. Once eaten, the time stays editable, and
 * "Not eaten" puts the meal back (clearing the picker does too, where it fires).
 *
 * "Ate it" only shows on today: on another day "now" would be the wrong date,
 * so there he picks a time, which lands on the day being shown. Times are the
 * phone's own clock — the server is UTC.
 */
export function EatenControl({ day, eatenAt, onChange, note }: {
  day: string;
  eatenAt: string | null;
  onChange: (at: string | null) => void;
  /** Which foods this covers, when a meal was eaten in more than one go. */
  note?: string;
}) {
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => setToday(toDayString(new Date())), []);

  const pick = (v: string) => onChange(v ? new Date(`${day}T${v}`).toISOString() : null);
  // 16px on the input so iOS doesn't zoom the page when it opens.
  const input = "tnum min-h-9 min-w-[6.5rem] rounded-lg bg-sunken px-2 text-base font-semibold text-ink";

  const what = note && <p className="truncate px-5 pb-1 text-[0.75rem] text-ink-faint">{note}</p>;
  if (eatenAt) {
    return (
      <>{what}
      <div className="flex items-center gap-2 px-5 pb-3 text-[0.8125rem] text-ink-dim">
        <label className="flex items-center gap-2">
          Eaten at
          <input type="time" className={input} value={hhmm(eatenAt)} onChange={(e) => pick(e.target.value)} />
        </label>
        {/* iOS's picker "Clear" doesn't reliably fire a change, so un-eating
            (an accidental "Ate it") gets its own button. */}
        <button type="button" onClick={() => onChange(null)}
                className="press ml-auto min-h-9 rounded-full px-3 text-sm font-medium text-ink-dim">
          Not eaten
        </button>
      </div>
      </>
    );
  }
  return (
    <>{what}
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
    </>
  );
}

/** "13:05" from an ISO time, in the phone's clock — what <input type="time"> wants. */
function hhmm(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
