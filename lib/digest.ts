/**
 * Rough time for the stomach to empty a meal — what people mean by
 * "digested" in everyday talk (full transit through the gut takes 1–3 days).
 *
 * Evidence, in short:
 * - The stomach releases energy at a fairly steady rate, close to 2 kcal/min,
 *   whatever the meal is made of; doubling the calorie density does not
 *   change that rate (isotope study, 480 kcal meal: pubmed 3803825).
 * - So bigger meals take longer. Same meal at 150 / 300 / 600 kcal: half-empty
 *   at 57 / 70 / 95 min (Velchik 1989, pubmed 2738691).
 * - Which macro the calories come from matters little: isocaloric fat, protein
 *   and carbs slow emptying about equally (PMC1330851; Calbet & MacLean 1997).
 * - Clinical "normal": under 10% of a standard solid meal left at 4 h.
 *
 * Model: 1 h for the stomach to start passing solids on, then about
 * 250 kcal per extra hour. 150 kcal ≈ 1.5 h, 600 ≈ 3.5 h, 1000 ≈ 5 h.
 * It is an estimate for a healthy adult; liquids alone go much faster.
 */
export function digestHours(kcal: number): number {
  const h = 1 + kcal / 250;
  return Math.min(8, Math.max(1, Math.round(h * 2) / 2));
}

export function hoursText(h: number): string {
  return Number.isInteger(h) ? `${h} h` : `${Math.floor(h)}½ h`;
}

/** kcal the stomach passes on per hour once it has started (the model above). */
const RATE = 250;

export type Eaten = { name: string; at: number; kcal: number };
/** done: when this meal's food has left. after: the earlier meals still in the
 *  stomach when this one was eaten ("Lunch + Snack"), or null if it was empty. */
export type Digested = { name: string; at: number; done: number; after: string | null };

/**
 * Meals that overlap. The stomach empties at a steady rate whatever is in it,
 * so a meal eaten before the last one has gone joins the queue: it gets no new
 * 1 h start, its calories leave after what is already there, at the same
 * 250 kcal/h. Food leaves in the order it was eaten, so an earlier meal keeps
 * its own time. No study measures stacked meals directly; this is the
 * steady-rate finding carried over. Times in ms.
 */
export function stomachQueue(meals: Eaten[]): Digested[] {
  const out: Digested[] = [];
  let free = -Infinity;
  for (const m of [...meals].sort((a, b) => a.at - b.at)) {
    if (m.kcal <= 0) continue;
    const stacked = m.at < free;
    const done = stacked ? free + (m.kcal / RATE) * 3600_000 : m.at + digestHours(m.kcal) * 3600_000;
    // Every earlier meal not yet gone when this one was eaten.
    // A later bite of the same meal (milk added to a snack) is not "with Snack".
    const still = [...new Set(out.filter((o) => o.done > m.at && o.name !== m.name).map((o) => o.name))];
    out.push({ name: m.name, at: m.at, done, after: stacked && still.length ? still.join(" + ") : null });
    free = done;
  }
  return out;
}

/** "1:05pm" in the phone's own clock. */
export function clockText(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(/\s/g, "").toLowerCase();
}
