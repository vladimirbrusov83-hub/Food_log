// ONE-TIME (2026-12-23): fill the new saturated fat / sugar / omega-3 columns.
// db:push only inserts, so foods already in the database never get them there.
// Fills nulls only, and only where the row's own macros still match the source:
// a food or entry with different numbers is a different food. Safe to re-run.
//   node --env-file=.env.local scripts/backfill-quality.mjs [scanned.json]
// scanned.json (optional): the same fields for foods he scanned, by barcode.
import { existsSync, readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
const sql = neon(process.env.DATABASE_URL);
const read = (f) => JSON.parse(readFileSync(new URL(`../db/${f}.json`, import.meta.url), "utf8"));
const col = (a, k) => a.map((f) => f[k] ?? null);

const usda = read("usda-foods");
const u = await sql`
  UPDATE foods f SET satfat_100g = coalesce(f.satfat_100g, t.sat), sugar_100g = coalesce(f.sugar_100g, t.sugar),
         omega3_fish_100g = coalesce(f.omega3_fish_100g, t.o3f), omega3_plant_100g = coalesce(f.omega3_plant_100g, t.o3p)
    FROM unnest(${col(usda, "name")}::text[], ${col(usda, "fat")}::real[], ${col(usda, "carb")}::real[],
                ${col(usda, "satFat")}::real[], ${col(usda, "sugar")}::real[],
                ${col(usda, "omega3Fish")}::real[], ${col(usda, "omega3Plant")}::real[]) AS t(name, fat, carb, sat, sugar, o3f, o3p)
   WHERE f.source = 'usda' AND lower(f.name) = lower(t.name)
     AND abs(f.fat_100g - t.fat) < 0.06 AND abs(f.carb_100g - t.carb) < 0.06
  RETURNING f.id`;
console.log(`usda: ${u.length} of ${usda.length}`);

const packs = [...read("store-foods"), ...(process.argv[2] && existsSync(process.argv[2]) ? JSON.parse(readFileSync(process.argv[2], "utf8")) : [])];
let n = 0;
for (let i = 0; i < packs.length; i += 1000) {
  const c = packs.slice(i, i + 1000);
  n += (await sql`
    UPDATE foods f SET satfat_100g = coalesce(f.satfat_100g, t.sat), sugar_100g = coalesce(f.sugar_100g, t.sugar)
      FROM unnest(${col(c, "barcode")}::text[], ${col(c, "fat")}::real[], ${col(c, "carb")}::real[],
                  ${col(c, "satFat")}::real[], ${col(c, "sugar")}::real[]) AS t(barcode, fat, carb, sat, sugar)
     WHERE f.barcode = t.barcode
       AND abs(f.fat_100g - t.fat) <= greatest(0.3, 0.05 * f.fat_100g)
       AND abs(f.carb_100g - t.carb) <= greatest(0.5, 0.05 * f.carb_100g)
    RETURNING f.id`).length;
}
console.log(`packaged: ${n} of ${packs.length}`);

for (const table of ["entries", "favorite_items"]) {
  const r = await sql.query(`
    UPDATE ${table} e SET satfat_100g = coalesce(e.satfat_100g, f.satfat_100g), sugar_100g = coalesce(e.sugar_100g, f.sugar_100g),
           omega3_fish_100g = coalesce(e.omega3_fish_100g, f.omega3_fish_100g),
           omega3_plant_100g = coalesce(e.omega3_plant_100g, f.omega3_plant_100g)
      FROM foods f
     WHERE e.food_id = f.id AND abs(e.fat_100g - f.fat_100g) < 0.06
       AND abs(e.carb_100g - f.carb_100g) < 0.06 AND abs(e.kcal_100g - f.kcal_100g) < 1
    RETURNING e.id`);
  const [t] = await sql.query(`SELECT count(*)::int AS n, count(satfat_100g)::int AS sat, count(sugar_100g)::int AS sugar, count(omega3_plant_100g)::int AS omega FROM ${table}`);
  console.log(`${table}: ${r.length} matched;`, t);
}
