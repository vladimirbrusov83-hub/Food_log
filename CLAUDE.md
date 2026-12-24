# FoodLog — notes for Claude

`README.md` is how the app is used. `docs/ARCHITECTURE.md` is how it works and
*why* — read it before changing anything structural. This file is the short list
of things already decided and traps that look like bugs.

## Do not change without being asked

- **Grams are canonical, and entries carry a macro snapshot.** Editing a food
  must never alter an entry already logged. If a screen starts joining `entries`
  to `foods` for its numbers, that is the bug. **One opt-in exception**
  (2026-10-03, his ask after a scan came in at 1000+ kcal a serving): the edit
  screen has an "Also fix the N times it's already logged" box
  (`resnapshotEntries`). It is ticked by default only when he arrived from a
  logged entry or the add screen (`?back=`); from My foods it starts unticked.
- **`fiber_100g` is nullable.** Null means "not known", not zero. Never coalesce
  it to 0 in SQL or TypeScript. `sumMacros` returns `fiberComplete`, and the UI
  renders `12g+` for an incomplete total.
- **The day string comes from the browser.** Never `current_date`, never
  `new Date()` on the server, in a query or an action. Vercel is UTC. The date
  header is a client component for exactly this reason.
- **The four standard meals are virtual** until something is logged into them.
  Do not seed `day_meals` rows on page render.
- **Macro targets, and nothing more.** Originally he wanted no targets at all;
  on 2026-09-29 he asked for protein/carb/fat lines measured against daily
  targets he sets (`/targets`, one-row `targets` table, blank = no target).
  Still no calorie target, no "you have X left", no streaks, no suggestions.
  The ring on the day screen is the calorie *split* of P/C/F, not progress.
- **Servings or grams only.** No cups, spoons, ounces. `lib/servings.ts` filters
  them at read time (`withServings`); do not show raw USDA labels anywhere.
  Entries keep `serving_label`/`serving_qty` as a snapshot; grams stay canonical.
- **Fat, carbs, protein — in that order, everywhere.** `MACROS` in
  `components/macro-bar.tsx` is the one list; every screen maps over it.
- **Store products** (Aldi, Walmart, Schnucks) are `source = 'store'` rows with
  a `store` column, seeded by `db:push` from `db/store-foods.json`, which
  `npm run build:store-foods` builds from Open Food Facts (~45 min, resumable).
  **Never read that JSON into context.** They are not "My foods".
- **`/api/widget` is open on purpose** (2026-12-22, for his iPhone widget): four
  day totals, no passcode, dates within a day of now only. Do not add fields or
  widen the dates without asking. Its server clock is only that limit; the day
  still comes from the phone.
- **Light theme** (since 2026-09-29, his choice over a new dark one). Tokens are
  OKLCH in `app/globals.css`; one font, Geist. Macro colours are fixed:
  protein blue, carbs amber, fat coral, fiber violet.

## Traps

- `npm run db:push` is **manual**. Vercel never runs it. Push the schema before
  pushing code that reads a new column — one database serves local and prod.
- The scanner cannot be tested from a `file://` page or over plain http to an
  IP; `getUserMedia` needs a secure context. Use `localhost` or the deployed
  https URL.
- `db/usda-foods.json` is a large generated data file. **Never read it into
  context** — query it with a script. `docs/FOOD-DATABASE.md` has the one-liners.
- Open Food Facts returns `brands` as a string from the product API and as an
  array from search-a-licious. `lib/off.ts` handles both; do not "simplify" it.
  Its old `cgi/search.pl` endpoint returns 503 — do not reach for it.
- `@zxing/browser` (camera loop, `decodeFromConstraints`) is not `zxing-wasm`
  (`readBarcodes` over ImageData, no camera). The fallback needs the former.
- A food on the day screen swipes left to Delete (`components/swipe-delete.tsx`,
  ported from IronLog). Its comment lists the three gesture traps; keep them.
  Press-and-hold (450 ms) on the same row lifts it to drag onto another meal
  (`moveEntryToMeal`); the drop target is found by `elementFromPoint` on
  `[data-meal]`, so the cards share no state. Delete and move hide the row at
  once and put it back if the action throws.
- **Food speed tags** (`lib/absorb.ts`, 2026-12-13): fast sugar / fast carbs /
  slow carbs / fast protein / slow protein, worked out at read time from the
  entry's own name + per-100g macros. A name match must also pass a macro check
  (Diet Coke matches "cola" but has no carbs). No tag when unsure, never a guess.
  Meal notes only fire past a real amount (15 g fast carbs or protein, 20 g
  slow carbs; the "~6–7 h" casein line needs 25 g, below that "for hours"). Separate from
  `lib/digest.ts` (stomach emptying, calories only). Check a rule change by
  sorting the whole library with a script — never by reading the JSONs.
- **Complete / incomplete protein** (`lib/protein.ts`, 2026-12-14): same
  read-time, name + macro-check pattern as the speed tags, separate file. Groups:
  complete (animal, dairy, soy), low lysine (grains, nuts, seeds, seitan), low
  methionine (beans, lentils, pea protein), no tryptophan (gelatin, collagen) —
  from Herreman 2020 DIAAS + USDA SR Legacy medians. Pill only when protein is
  real (≥10 g/100 g or ≥20% of kcal) and the portion brings ≥5 g. The meal note
  mixes groups by protein grams (grains + beans can read "complete together");
  it states facts, never what to add — plant proteins combine over the day.
  Quinoa, chia, buckwheat, blends, bars and mixed dishes stay untagged on purpose.
  Grams: `proteinSplit` splits protein into complete / incomplete / other (foods
  it can't sort — his ask: unknown protein still counts, the three add up to the
  total). Shown in the meal notes and under the day's protein bar.
- **Search** (2026-12-14, after the Llama sim): the rules live in `lib/search.ts`
  (pure; `~/Documents/FoodLogSim` compiles it and replays every sim query —
  `node replay-search.mjs`). Words match at the start of a word ("apple" is not
  in Pineapple), plural or singular. A shop name in the query ("aldi", "great
  value") only ranks that shop's products up, never filters, never counts as a
  match. When nothing has every word, rows that match the last word typed come
  first and the screen says "No exact match · closest". Known misses: "rice"
  opens on Rice Crisps, "carrot sticks" / "tofu scramble" on sticks/scrambled.
- **`db/extra-foods.json`**: plain foods SR Legacy lacks (energy gel, seitan,
  casein powder…), each with a `basis` for its numbers. `db:push` seeds them as
  `source = 'usda'` with the USDA list; `build:foods` never touches the file.
- **Past meals / Quick add / "Sure?"** (2026-12-14): the add screen's "Past
  meals" tab lists the last 14 days' meals (`getPastMeals`, the target meal left
  out); Copy runs `copyMealEntries`, which copies the old entries' snapshots as
  they are (what he ate then, not the food's numbers now). Quick add
  (`/quick`) is an entry with `food_id` null, one "1 quick add" portion of 100 g
  whose per-100 g numbers are what he typed; `portionText` never shows those
  grams, and the edit screen hides the Grams tab for it. Calories = 9/4/4 unless
  typed. The portion and quick-add forms ask once ("Tap again if that's right")
  at ≥1500 kcal or ≥20 servings, never for the amount he had last time; it is a
  typo check, not a judgement.
- **Last meal digested line** (`components/last-digest.tsx`, 2026-12-14): under
  the day's ring, "Lunch digested by about 3:30pm" (or "since about" once past)
  for the meal holding the newest logged food. Same estimate and rule as the
  meal card: only when that food was logged on the day shown; phone's clock.
- **Eaten time is per food** (`entries.eaten_at`, 2026-12-15), not per meal:
  food added to a meal he already ate starts "not eaten yet" with its own Ate
  it, and the stomach queue gets one item per (meal, eaten time).
  `day_meals.eaten_at` is no longer read. New entries always start null.
- **Split bars** (`MacroSplits` in `components/macro-bar.tsx`, 2026-12-23, his
  pick "B" over keeping the lines that filled toward targets): each macro bar is
  the mix, full width; the target is only the number beside it. Fat = saturated /
  omega-3 / other, carbs = fast / slow / other (`carbSplit`) + a sugar line,
  protein = complete / incomplete / other. Facts only: no score, no red/green.
- **`satfat_100g`, `sugar_100g`, `omega3_fish_100g` (EPA+DHA), `omega3_plant_100g`
  (ALA)** are nullable like fiber, on foods, entries and favorite_items. "+" shows
  only when foods with an unknown bring ≥1 g of fat (or carbs). Omega-3 is stored
  for USDA foods only; labels never list it (see the estimates below).
  Any new query that copies a snapshot must copy these four too.
  `scripts/backfill-quality.mjs` filled existing rows once (nulls only).
  Don't rebuild `store-foods.json` from scratch: it holds 40 hand fixes.
- **Omega-3 estimates** (`lib/omega.ts`, 2026-12-23): plain packaged fish borrow
  USDA's number for the same fish at read time, shown with "~" and named on the
  food screen. Never stored, never for dishes (breaded, sauced, kits).
- **Slow carbs include milk, yogurt and whole fruit** (2021 GI tables, ≤55); use
  `carbSpeedOf` for carbs, because `speedOf` says "slow protein" for Greek yogurt.
  Protein cereals and bars stay "other": nobody has measured their GI.
- **Amount under a ticked row** (`Amount` in `add-search.tsx`): ½ serving or 10 g
  steps, or typed. The add screen opens on Recent, not Favorites (his ask).
- **Recent tab** (2026-12-23): the last three days with food come first, by meal.
  Tapping a food ticks it, Copy all takes the meal; both copy the entry's snapshot
  (`copyEntry`), not the food's numbers now. "Most used" is below.
- Running `next build` while `npm run dev` is up deletes `.next` underneath it
  and the dev server then 500s on every request. Stop it, `rm -rf .next`,
  restart.

## Verified, and not

`docs/ARCHITECTURE.md` ends with the full list. The short version: everything
but the camera has been exercised end-to-end in Playwright at 375 px against the
live database. **The decode half of the scanner has never run against a real
camera** — typing a barcode by hand proves only the lookup. Do not describe it
as working until it has been tried on a phone over https.

## Env

`DATABASE_URL` (Neon pooled, its **own** Neon project — not IronLogWeb's, not
ClientProgram's) and `APP_PASSCODE`. See `.env.example` and `docs/DEPLOY.md`.
The GitHub repo is PUBLIC, so nothing with a secret in it goes in a tracked
file.
