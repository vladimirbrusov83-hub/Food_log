// ONE-TIME (2026-12-15): copy each meal's eaten_at onto its foods, now that
// the eaten time lives on entries. Food logged into a meal after it was eaten
// stays not eaten — that was the bug (milk + whey added to a snack eaten at 9:19).
// Only for Dec 15 rows: older meals were all eaten in one go. Do not re-run.
//   node --env-file=.env.local scripts/backfill-entry-eaten.mjs
import { neon } from "@neondatabase/serverless";
const sql = neon(process.env.DATABASE_URL);
const done = await sql`
  UPDATE entries e SET eaten_at = m.eaten_at
    FROM day_meals m
   WHERE e.day_meal_id = m.id AND m.eaten_at IS NOT NULL AND e.eaten_at IS NULL
     AND NOT (m.day = '2026-12-15' AND e.created_at > m.eaten_at + interval '10 minutes')
  RETURNING e.id`;
console.log("entries marked eaten:", done.length);
const today = await sql`
  SELECT m.name AS meal, e.name, e.created_at, e.eaten_at FROM entries e JOIN day_meals m ON m.id = e.day_meal_id
   WHERE m.day = '2026-12-15' ORDER BY m.sort_index, e.created_at`;
console.table(today);
