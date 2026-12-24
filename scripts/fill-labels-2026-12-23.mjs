// ONE-TIME (2026-12-23): saturated fat and sugar for foods he logs often whose
// Open Food Facts entry had neither. Typed from label listings found online, so
// each is worth a glance at the real pack. Fills nulls only, and only while the
// food still has the fat it had that day. Safe to re-run.
//   node --env-file=.env.local scripts/fill-labels-2026-12-23.mjs
import { neon } from "@neondatabase/serverless";
const sql = neon(process.env.DATABASE_URL);
const FILL = [ // barcode, fat per 100 g, saturated, sugar (per 100 g), where from
  ["643843806028", 0.96, 0.32, 0.32],  // Premier Protein latte: 1 g and 1 g per 11 oz carton (Lowes Foods)
  ["4099100076578", 1.79, 0, 0],       // Brookdale chicken: 0 g and 0 g per 56 g (EatThisMuch)
  ["0200989001320", 1.9, 0, null],     // Walmart French bread: 0 g per 1/8 loaf (FatSecret); sugar was known
  ["0748927060911", 1.7, 0, 3.3],      // Gold Standard Isolate: 0 g and 1 g per scoop (FatSecret, US retailers)
  ["749826126449", 10, 7, 6],          // Pure Protein Chewy Chocolate Chip: 3.5 g and 3 g per 50 g bar (Fitbit, Voila)
];
for (const [code, fat, sat, sugar] of FILL) {
  const [f] = await sql`
    UPDATE foods SET satfat_100g = coalesce(satfat_100g, ${sat}::real), sugar_100g = coalesce(sugar_100g, ${sugar}::real)
     WHERE barcode = ${code} AND abs(fat_100g - ${fat}) < 0.06 RETURNING name, satfat_100g, sugar_100g`;
  console.log(code, f ?? "NO MATCH");
}
// USDA's row for plain nonfat Greek yogurt has no sugar. Its other nonfat Greek
// row has 3.24 g in 3.6 g of carbs; the same share of this one's 3.4 g is 3.1.
console.log(await sql`UPDATE foods SET sugar_100g = coalesce(sugar_100g, 3.1) WHERE source = 'usda' AND name = 'Greek yogurt, plain, nonfat' RETURNING name, sugar_100g`);
for (const table of ["entries", "favorite_items"]) {
  const r = await sql.query(`
    UPDATE ${table} e SET satfat_100g = coalesce(e.satfat_100g, f.satfat_100g), sugar_100g = coalesce(e.sugar_100g, f.sugar_100g)
      FROM foods f WHERE e.food_id = f.id AND (e.satfat_100g IS NULL OR e.sugar_100g IS NULL)
       AND abs(e.fat_100g - f.fat_100g) < 0.06 AND abs(e.carb_100g - f.carb_100g) < 0.06 AND abs(e.kcal_100g - f.kcal_100g) < 1 RETURNING e.id`);
  const [t] = await sql.query(`SELECT count(*)::int n, count(satfat_100g)::int sat, count(sugar_100g)::int sugar FROM ${table}`);
  console.log(table, r.length, t);
}
