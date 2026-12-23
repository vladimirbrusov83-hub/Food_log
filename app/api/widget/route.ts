import { NextResponse } from "next/server";
import { isDayString } from "@/lib/day";
import { getDayTotals } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * GET /api/widget?d=YYYY-MM-DD → { day, kcal, fat, carb, protein }
 *
 * The one route outside the passcode gate: the iPhone widget cannot keep a
 * secret, so anyone with the address can read this. That is why it returns
 * four totals only (no foods, no meals), reads only, and answers only for days
 * around now, never the whole history.
 *
 * `d` is still the phone's own date. The server clock is used only as that
 * outer limit: one day either side of UTC covers every time zone.
 */
export async function GET(req: Request) {
  const d = new URL(req.url).searchParams.get("d") ?? undefined;
  const at = isDayString(d) ? Date.parse(`${d}T00:00:00Z`) : NaN;
  const todayUtc = Math.floor(Date.now() / 86_400_000) * 86_400_000;
  // The round trip refuses dates like 2026-02-31, which would roll over.
  const real = Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === d;
  if (!d || !real || Math.abs(at - todayUtc) > 86_400_000) {
    return NextResponse.json({ error: "d must be today's date, YYYY-MM-DD" }, { status: 400 });
  }
  return NextResponse.json({ day: d, ...(await getDayTotals(d)) }, { headers: { "Cache-Control": "no-store" } });
}
