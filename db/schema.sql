-- FoodLog schema. Applied by `npm run db:push`, which is idempotent.
-- One person, one database. No user table anywhere.

CREATE TABLE IF NOT EXISTS foods (
  id            bigserial PRIMARY KEY,
  name          text NOT NULL,
  brand         text,
  barcode       text,
  -- Per 100 g. Grams are the canonical unit everywhere in this app.
  kcal_100g     real NOT NULL,
  protein_100g  real NOT NULL,
  carb_100g     real NOT NULL,
  fat_100g      real NOT NULL,
  -- Nullable on purpose: Open Food Facts often has no fiber, and 0 is a lie.
  -- A total that includes an unknown renders "12g+", never a false exact number.
  fiber_100g    real,
  source        text NOT NULL DEFAULT 'manual',  -- 'usda' | 'off' | 'manual'
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- One product, one row. Scanning a barcode already in the library never calls out.
CREATE UNIQUE INDEX IF NOT EXISTS foods_barcode_key
  ON foods (barcode) WHERE barcode IS NOT NULL;
-- Re-running the USDA seed must not duplicate its own rows.
CREATE UNIQUE INDEX IF NOT EXISTS foods_seed_key
  ON foods (lower(name), source) WHERE source = 'usda';
CREATE INDEX IF NOT EXISTS foods_name_idx ON foods (lower(name));

-- "1 slice = 28 g". Sugar on top of grams; a food with none is still complete.
CREATE TABLE IF NOT EXISTS food_servings (
  id       bigserial PRIMARY KEY,
  food_id  bigint NOT NULL REFERENCES foods(id) ON DELETE CASCADE,
  label    text NOT NULL,
  grams    real NOT NULL,
  position int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS food_servings_food_idx ON food_servings (food_id);

-- Meals exist per day. The four standard ones are VIRTUAL — the day view draws
-- them from a constant whether or not a row exists, and the add-entry action
-- find-or-creates the row. Nothing is written while a page renders, so swiping
-- through empty dates leaves nothing behind. "+ Add meal" is the only place
-- that inserts one directly.
CREATE TABLE IF NOT EXISTS day_meals (
  id         bigserial PRIMARY KEY,
  -- A plain date, always sent by the phone as its own local YYYY-MM-DD.
  -- Vercel runs UTC: a server-side current_date files an 8pm dinner tomorrow.
  day        date NOT NULL,
  name       text NOT NULL,
  sort_index int NOT NULL DEFAULT 0,
  UNIQUE (day, name)
);
CREATE INDEX IF NOT EXISTS day_meals_day_idx ON day_meals (day);

CREATE TABLE IF NOT EXISTS entries (
  id           bigserial PRIMARY KEY,
  day_meal_id  bigint NOT NULL REFERENCES day_meals(id) ON DELETE CASCADE,
  -- Kept for "recent foods" and for re-opening the portion sheet. Nulled, not
  -- cascaded, if the food is ever deleted: the entry's own numbers still stand.
  food_id      bigint REFERENCES foods(id) ON DELETE SET NULL,
  name         text NOT NULL,
  brand        text,
  grams        real NOT NULL,
  -- Snapshot of the food at the moment it was logged. Editing a food later
  -- must never rewrite history.
  kcal_100g    real NOT NULL,
  protein_100g real NOT NULL,
  carb_100g    real NOT NULL,
  fat_100g     real NOT NULL,
  fiber_100g   real,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS entries_meal_idx ON entries (day_meal_id);
CREATE INDEX IF NOT EXISTS entries_food_idx ON entries (food_id);
CREATE INDEX IF NOT EXISTS entries_recent_idx ON entries (created_at DESC);

-- Daily macro targets. One row, ever (id is pinned to 1). Each column is
-- nullable: blank means "no target for that one", and its line just shows grams.
-- Added 2026-09-29 at his request — this reverses the original "no targets" call.
CREATE TABLE IF NOT EXISTS targets (
  id      int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  protein real,
  carb    real,
  fat     real
);

-- How an entry was portioned, for display and for re-opening it: "2 × 1 slice".
-- A snapshot like the macros; grams stay the canonical amount. Null = logged in grams.
-- Added 2026-09-29 with the serving/grams portion picker.
ALTER TABLE entries ADD COLUMN IF NOT EXISTS serving_label text;
ALTER TABLE entries ADD COLUMN IF NOT EXISTS serving_qty   real;

-- Store-brand products (Aldi, Walmart, Schnucks) seeded from db/store-foods.json,
-- source = 'store'. `store` names the shop; null for everything else.
-- Added 2026-09-29.
ALTER TABLE foods ADD COLUMN IF NOT EXISTS store text;
CREATE INDEX IF NOT EXISTS foods_store_idx ON foods (store) WHERE store IS NOT NULL;

-- When the meal was eaten — the digestion clock starts here. Null = logged but
-- not eaten yet (planned); he taps "Ate it" on the card, or picks a time.
-- Added 2026-12-14. Meals that existed then were backfilled ONCE with their last
-- food's log time (the old rule) — never re-run that here, or every planned
-- meal would turn into an eaten one on the next db:push.
ALTER TABLE day_meals ADD COLUMN IF NOT EXISTS eaten_at timestamptz;

-- Favorites (2026-12-14): a saved food at a portion, or a whole meal, that one
-- tap copies into a day. A single food is just a favorite with one item.
-- Items keep a snapshot like entries do, so a quick-add (no food behind it)
-- can be a favorite too; when the food still exists, adding uses its CURRENT
-- numbers (a food fixed later is fixed in its favorites). Logged entries are
-- still never rewritten.
CREATE TABLE IF NOT EXISTS favorites (
  id         bigserial PRIMARY KEY,
  name       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS favorite_items (
  id            bigserial PRIMARY KEY,
  favorite_id   bigint NOT NULL REFERENCES favorites(id) ON DELETE CASCADE,
  food_id       bigint REFERENCES foods(id) ON DELETE SET NULL,
  name          text NOT NULL,
  brand         text,
  grams         real NOT NULL,
  serving_label text,
  serving_qty   real,
  kcal_100g     real NOT NULL,
  protein_100g  real NOT NULL,
  carb_100g     real NOT NULL,
  fat_100g      real NOT NULL,
  fiber_100g    real,
  position      int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS favorite_items_fav_idx ON favorite_items (favorite_id);

-- When each FOOD was eaten (2026-12-15). Replaces day_meals.eaten_at as the
-- digestion clock: food added to a meal he already ate starts "not eaten yet"
-- and gets its own Ate it (his Snack: latte at 9:19, milk + whey added later).
-- Null = logged but not eaten. day_meals.eaten_at is no longer read; existing
-- entries were copied from it ONCE by scripts/backfill-entry-eaten.mjs — never
-- do that here, or every planned food would turn eaten on the next db:push.
ALTER TABLE entries ADD COLUMN IF NOT EXISTS eaten_at timestamptz;

-- What the fat and carbs are made of (2026-12-23). Per 100 g, nullable like
-- fiber: null = not known, never 0. Omega-3 is only known for the USDA foods
-- (labels don't list it): fish = EPA + DHA, plant = ALA. Existing rows were
-- filled once by scripts/backfill-quality.mjs.
ALTER TABLE foods ADD COLUMN IF NOT EXISTS satfat_100g real;
ALTER TABLE foods ADD COLUMN IF NOT EXISTS sugar_100g real;
ALTER TABLE foods ADD COLUMN IF NOT EXISTS omega3_fish_100g real;
ALTER TABLE foods ADD COLUMN IF NOT EXISTS omega3_plant_100g real;
ALTER TABLE entries ADD COLUMN IF NOT EXISTS satfat_100g real;
ALTER TABLE entries ADD COLUMN IF NOT EXISTS sugar_100g real;
ALTER TABLE entries ADD COLUMN IF NOT EXISTS omega3_fish_100g real;
ALTER TABLE entries ADD COLUMN IF NOT EXISTS omega3_plant_100g real;
ALTER TABLE favorite_items ADD COLUMN IF NOT EXISTS satfat_100g real;
ALTER TABLE favorite_items ADD COLUMN IF NOT EXISTS sugar_100g real;
ALTER TABLE favorite_items ADD COLUMN IF NOT EXISTS omega3_fish_100g real;
ALTER TABLE favorite_items ADD COLUMN IF NOT EXISTS omega3_plant_100g real;
