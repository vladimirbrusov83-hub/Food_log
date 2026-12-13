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
