"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { addFavorite, addMany, adoptOffProduct, copyMeal, removeFavorite, saveFavorite, searchEverything } from "@/app/actions";
import { forGrams, g, kcal, sumMacros } from "@/lib/macros";
import { dayLabel, toDayString } from "@/lib/day";
import { portionText } from "@/lib/servings";
import { type Entry, type Food, type Meal, type Portion, type RecentFood } from "@/lib/types";
import type { OffProduct } from "@/lib/off";
import type { Favorite, PastMeal, PickedItem } from "@/lib/db";
import { MacroInline } from "./macro-bar";
import { Icon, LinkButton, List, SectionLabel } from "./ui";

/**
 * Search first, then the two ways to bring in something new, then what he
 * already eats. The search hits the bundled library and Open Food Facts in one
 * action; an OFF hit is saved into his own library the moment he picks it, so
 * it is instant the second time.
 *
 * Opens on Recent (2026-12-23, his ask; it was Favorites). The Today tab is the day so
 * far, to check what is already in. Favorites are saved from the portion
 * screen (one food at an amount), from ticked foods (the star in the footer),
 * or from a whole meal on the Today and Past meals tabs.
 *
 * The circle on a row ticks it; tick several and the footer adds them all at
 * once, each at the portion its row shows. Tapping the row itself still opens
 * the portion screen for one food.
 */

/** A ticked food and the portion it will go in at. */
type Ticked = {
  /** "f12" for a library food, "e340" for one food logged on a past day. */
  key: string; name: string; kcal100: number; item: PickedItem;
};
const foodTick = (food: Food, portion: Portion): Ticked => ({
  key: `f${food.id}`, name: food.name, kcal100: food.kcal, item: { foodId: food.id, ...portion },
});
/** A past day's food goes in as it was logged, quick adds included. */
const entryTick = (e: Entry): Ticked => ({
  key: `e${e.id}`, name: e.name, kcal100: e.kcal,
  item: { foodId: e.foodId, entryId: e.id, grams: e.grams, servingLabel: e.servingLabel, servingQty: e.servingQty },
});
export function AddSearch(
  { day, meal, recent, mine, logged, past, favorites, initialTab }:
  { day: string; meal: string; recent: RecentFood[]; mine: Food[]; logged: Meal[]; past: PastMeal[];
    favorites: Favorite[]; initialTab?: string },
) {
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<string>(
    initialTab ?? (recent.length || past.length ? "recent" : favorites.length ? "fav" : mine.length ? "mine" : "recent"));
  const [picked, setPicked] = useState<Ticked[]>([]);
  const isPicked = (id: number) => picked.some((p) => p.key === `f${id}`);
  const toggleTick = (t: Ticked) =>
    setPicked((list) => list.some((p) => p.key === t.key) ? list.filter((p) => p.key !== t.key) : [...list, t]);
  const toggle = (food: Food, portion: Portion) => toggleTick(foodTick(food, portion));
  const setAmount = (key: string, portion: Portion) =>
    setPicked((list) => list.map((p) => (p.key === key ? { ...p, item: { ...p.item, ...portion } } : p)));
  /** The amount picker under a ticked row. */
  const amountFor = (key: string) => {
    const t = picked.find((p) => p.key === key);
    return t ? <Amount key={key} tick={t} onChange={(portion) => setAmount(key, portion)} /> : null;
  };
  // The last three days with food in them, for the top of Recent.
  const lastDays = [...new Set(past.map((p) => p.day))].filter((d) => d < day).slice(0, 3);
  // "Today" unless the day being filled is another one. Read after mount: the
  // server does not know the phone's date.
  const [dayName, setDayName] = useState("Today");
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => {
    const t = toDayString(new Date());
    setToday(t);
    setDayName(dayLabel(day, t));
  }, [day]);
  const [results, setResults] = useState<{ mine: Food[]; loose: boolean; off: OffProduct[] } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setResults(null); return; }
    // Typed fast, searched once: 250ms after the last keystroke.
    const t = setTimeout(() => {
      start(async () => setResults(await searchEverything(q)));
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  const tabs: [string, string][] = [["today", dayName], ["fav", "Favorites"], ["recent", "Recent"], ["meals", "Past meals"], ["mine", "My foods"]];

  const q = `d=${day}&meal=${encodeURIComponent(meal)}`;
  const href = (foodId: number) => `/add/${foodId}?${q}`;

  return (
    <div className="space-y-5 pt-2">
      <label className="relative block">
        <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-faint" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search foods"
          type="search"
          // No autoFocus: on iOS it throws the keyboard up over the recent list,
          // which is the part he wants most of the time.
          autoCorrect="off"
          autoCapitalize="none"
          className="w-full min-h-12 rounded-2xl bg-surface py-3 pl-12 pr-4 text-[0.9375rem] shadow-card placeholder:text-ink-faint focus:outline-2 focus:outline-accent"
        />
        {pending && (
          <span className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin rounded-full border-2 border-line border-t-accent" />
        )}
      </label>

      {results === null && (
        <div className="grid grid-cols-3 gap-2.5">
          <Action href={`/scan?${q}`} icon="scan" title="Scan" />
          <Action href={`/foods/new?${q}`} icon="pencil" title="Create food" />
          <Action href={`/quick?${q}`} icon="bolt" title="Quick add" />
        </div>
      )}

      <div role="tablist" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none]">
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                  className={`press min-h-9 shrink-0 rounded-full px-4 text-sm font-semibold ${
                    tab === k ? "bg-ink text-white" : "text-ink-dim"
                  }`}>
            {label}
          </button>
        ))}
      </div>

      {results !== null ? (
        <>
          <section>
            <SectionLabel right={results.loose ? <span className="text-xs text-ink-faint">No exact match · closest</span> : undefined}>Library</SectionLabel>
            {results.mine.length === 0 ? (
              <Hint>Nothing in your library matches “{query.trim()}”.</Hint>
            ) : (
              <List>{results.mine.map((f) => <FoodRow key={f.id} food={f} href={href(f.id)} picked={isPicked(f.id)} onPick={toggle} amount={amountFor(`f${f.id}`)} />)}</List>
            )}
          </section>

          {results.off.length > 0 && (
            <section>
              <SectionLabel right={<span className="text-xs text-ink-faint">Open Food Facts</span>}>Packaged foods</SectionLabel>
              <List>
                {results.off.map((p) => (
                  <li key={p.barcode}><OffRow product={p} day={day} meal={meal} /></li>
                ))}
              </List>
            </section>
          )}

          <Link href={`/foods/new?${q}`}
                className="press flex min-h-12 items-center justify-center gap-2 rounded-2xl text-[0.9375rem] font-semibold text-accent-ink">
            <Icon name="plus" className="h-4 w-4" /> Create “{query.trim()}” yourself
          </Link>
        </>
      ) : tab === "today" ? (
        <DaySoFar day={day} logged={logged} />
      ) : tab === "fav" ? (
        <Favorites favorites={favorites} day={day} meal={meal} />
      ) : tab === "meals" ? (
        past.length === 0 ? (
          <Hint>Meals from the last two weeks show up here. One tap copies a whole meal into {meal}.</Hint>
        ) : (
          <List>{past.map((pm) => <PastMealRow key={pm.id} past={pm} day={day} meal={meal} today={today} />)}</List>
        )
      ) : tab === "recent" ? (
        recent.length === 0 && lastDays.length === 0 ? (
          <Hint>Foods you log show up here, with the amount you had last time. One tap on + logs it again.</Hint>
        ) : (
          <div className="space-y-5">
            {lastDays.map((d) => (
              <RecentDay key={d} title={today ? dayLabel(d, today) : d} meals={past.filter((p) => p.day === d)}
                         day={day} meal={meal} picked={picked} onPick={toggleTick} amountFor={amountFor} />
            ))}
            {recent.length > 0 && (
              <section>
                <SectionLabel>Most used</SectionLabel>
                <List>{recent.map((f) => <RecentRow key={f.id} food={f} href={href(f.id)} picked={isPicked(f.id)} onPick={toggle} amount={amountFor(`f${f.id}`)} />)}</List>
              </section>
            )}
          </div>
        )
      ) : mine.length === 0 ? (
        <Hint>Foods you create or scan land here.</Hint>
      ) : (
        <List>{mine.map((f) => <FoodRow key={f.id} food={f} href={href(f.id)} picked={isPicked(f.id)} onPick={toggle} amount={amountFor(`f${f.id}`)} />)}</List>
      )}

      {picked.length > 0 && <AddPicked day={day} meal={meal} picked={picked} onClear={() => setPicked([])}
                                        onSaved={() => { setPicked([]); setTab("fav"); }} />}
    </div>
  );
}

/** The footer for ticked foods: one tap logs them all. */
function AddPicked({ day, meal, picked, onClear, onSaved }:
  { day: string; meal: string; picked: Ticked[]; onClear: () => void; onSaved: () => void }) {
  const total = picked.reduce((n, p) => n + (p.kcal100 * p.item.grams) / 100, 0);
  const items = picked.map((p) => p.item);
  const [naming, setNaming] = useState(false);
  return (<>
    {naming && (
      <div className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+6.5rem)] z-40 px-4">
        <div className="mx-auto max-w-md rounded-2xl bg-surface p-3 shadow-float">
          <NameFavorite initial={defaultName(picked.map((p) => p.name))}
                        onCancel={() => setNaming(false)}
                        onSave={async (name) => { await saveFavorite(name, { foods: items }); setNaming(false); onSaved(); }} />
        </div>
      </div>
    )}
    <form action={addMany}
          className="fixed inset-x-0 bottom-0 z-40 bg-gradient-to-t from-bg from-60% to-transparent px-4 pb-[calc(env(safe-area-inset-bottom)+1.75rem)] pt-6">
      <input type="hidden" name="day" value={day} />
      <input type="hidden" name="meal" value={meal} />
      <input type="hidden" name="items" value={JSON.stringify(items)} />
      <div className="mx-auto flex max-w-md items-center gap-2">
        <button type="button" onClick={onClear}
                className="press min-h-14 shrink-0 rounded-2xl bg-surface px-3 text-[0.9375rem] font-semibold text-ink-dim shadow-card">
          Clear
        </button>
        <button type="button" onClick={() => setNaming((v) => !v)} aria-label="Save ticked foods as a favorite"
                className="press flex min-h-14 w-12 shrink-0 items-center justify-center rounded-2xl bg-surface text-accent-ink shadow-card">
          <Icon name="star" className="h-5 w-5" />
        </button>
        <button type="submit"
                className="press flex min-h-14 min-w-0 flex-1 items-center justify-between gap-2 rounded-2xl bg-accent px-4 text-base font-semibold text-white shadow-float">
          {/* The meal is in the title above; with the star here "to Breakfast" no longer fits at 375px. */}
          <span className="truncate">Add {picked.length} {picked.length === 1 ? "food" : "foods"}</span>
          <span className="tnum shrink-0 text-white/80">{kcal(total)} kcal</span>
        </button>
      </div>
    </form>
  </>);
}

function TickMark({ on }: { on: boolean }) {
  return (
    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
      on ? "border-accent bg-accent text-white" : "border-line text-transparent"
      }`}>
      <Icon name="check" className="h-4 w-4" strokeWidth={3} />
    </span>
  );
}

/**
 * How much of a ticked food: half servings, or 10 g at a time, or typed. Starts
 * at the amount on the row. An empty or zero box changes nothing; it goes back
 * to the last real amount when he leaves it.
 */
function Amount({ tick, onChange }: { tick: Ticked; onChange: (p: Portion) => void }) {
  const { grams, servingLabel, servingQty } = tick.item;
  const each = servingLabel && servingQty ? grams / servingQty : null;
  const now = each ? servingQty! : grams;
  const show = (n: number) => String(Math.round(n * 100) / 100);
  const [text, setText] = useState(show(now));
  const put = (n: number) => onChange(each
    ? { grams: Math.round(n * each * 10) / 10, servingLabel, servingQty: n }
    : { grams: n, servingLabel: null, servingQty: null });
  const step = (dir: 1 | -1) => {
    const by = each ? 0.5 : 10;
    // To the next half serving or ten grams, never below one step.
    const n = Math.max(by, dir > 0 ? (Math.floor(now / by + 1e-6) + 1) * by : (Math.ceil(now / by - 1e-6) - 1) * by);
    setText(show(n));
    put(n);
  };
  const button = "press flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sunken text-ink";
  return (
    <div className="flex items-center gap-2 pb-3 pl-5 pr-4">
      <button type="button" onClick={() => step(-1)} aria-label={`Less ${tick.name}`} className={button}>
        <Icon name="minus" className="h-4 w-4" strokeWidth={2.4} />
      </button>
      <input value={text} inputMode="decimal" aria-label={`Amount of ${tick.name}`}
             onFocus={(e) => e.currentTarget.select()}
             onChange={(e) => {
               setText(e.target.value);
               const n = Number(e.target.value.replace(",", "."));
               if (Number.isFinite(n) && n > 0) put(n);
             }}
             onBlur={() => setText(show(now))}
             className="tnum h-11 w-16 rounded-xl bg-sunken text-center text-base font-semibold focus:outline-2 focus:outline-accent" />
      <button type="button" onClick={() => step(1)} aria-label={`More ${tick.name}`} className={button}>
        <Icon name="plus" className="h-4 w-4" strokeWidth={2.4} />
      </button>
      <span className="tnum min-w-0 flex-1 text-right text-[0.8125rem] text-ink-dim">
        <span className="block truncate">{each ? `× ${servingLabel!.replace(/^1\s+/, "")}` : "grams"}</span>
        <span className="block font-semibold text-ink">{kcal((tick.kcal100 * grams) / 100)} kcal</span>
      </span>
    </div>
  );
}

/** The round tick on a row. */
function Tick({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} aria-label={`${on ? "Untick" : "Tick"} ${label}`}
            className="press flex h-11 w-11 shrink-0 items-center justify-center rounded-full">
      <TickMark on={on} />
    </button>
  );
}

/** Everything logged on the day, meal by meal, with a Done back to the diary. */
function DaySoFar({ day, logged }: { day: string; logged: Meal[] }) {
  const all = logged.flatMap((m) => m.entries.map((e) => forGrams(e, e.grams)));
  const total = sumMacros(all);
  return (
    <div className="space-y-5">
      {logged.length === 0 ? (
        <Hint>Nothing logged yet. What you add shows up here.</Hint>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-3xl bg-surface px-5 py-4 shadow-card">
            <span className="tnum text-[1.0625rem] font-semibold">{kcal(total.kcal)} kcal</span>
            <MacroInline m={total} />
          </div>
          {logged.map((m) => {
            const mt = sumMacros(m.entries.map((e) => forGrams(e, e.grams)));
            return (
              <section key={m.name}>
                <SectionLabel right={<span className="tnum text-sm text-ink-dim">{kcal(mt.kcal)} kcal</span>}>{m.name}</SectionLabel>
                <List>
                  {m.entries.map((e) => {
                    const em = forGrams(e, e.grams);
                    return (
                      <li key={e.id}>
                        <Link href={`/entry/${e.id}`} className="press flex min-h-16 items-center gap-3 px-5 py-2.5 active:bg-sunken">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[0.9375rem] font-medium">{e.name}</span>
                            <span className="tnum block truncate text-[0.8125rem] text-ink-dim">{portionText(e)}</span>
                          </span>
                          <span className="tnum shrink-0 text-[0.9375rem] font-semibold">
                            {kcal(em.kcal)}<span className="ml-0.5 text-xs font-medium text-ink-faint">kcal</span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </List>
                {m.id !== null && (
                  <SaveMealFavorite mealId={m.id} names={m.entries.map((e) => e.name)}
                                    label={`Save ${m.name} as a favorite`} />
                )}
              </section>
            );
          })}
        </>
      )}
      <LinkButton href={`/?d=${day}`} variant="primary" className="w-full">Done</LinkButton>
    </div>
  );
}

function Action({ href, icon, title }: { href: string; icon: string; title: string }) {
  return (
    <Link href={href} className="press flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-2xl bg-surface px-2 py-2.5 shadow-card">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-ink">
        <Icon name={icon} className="h-5 w-5" />
      </span>
      <span className="whitespace-nowrap text-[0.8125rem] font-semibold">{title}</span>
    </Link>
  );
}

/** A meal from the last two weeks: what was in it, and one tap to have it again. */
function PastMealRow({ past, day, meal, today }: { past: PastMeal; day: string; meal: string; today: string | null }) {
  const total = sumMacros(past.entries.map((e) => forGrams(e, e.grams)));
  const when = today ? dayLabel(past.day, today) : past.day;
  return (
    <li>
      <form action={copyMeal} className="flex items-center gap-2 py-2.5 pl-5 pr-2">
        <input type="hidden" name="day" value={day} />
        <input type="hidden" name="meal" value={meal} />
        <input type="hidden" name="fromMealId" value={past.id} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate text-[0.9375rem] font-medium">{when} · {past.name}</span>
            <span className="tnum shrink-0 text-[0.9375rem] font-semibold">
              {kcal(total.kcal)}<span className="ml-0.5 text-xs font-medium text-ink-faint">kcal</span>
            </span>
          </span>
          <span className="line-clamp-2 text-[0.8125rem] text-ink-dim">{past.entries.map((e) => e.name).join(" · ")}</span>
          <MacroInline m={total} className="mt-0.5" />
        </span>
        <button type="submit" aria-label={`Copy ${when} ${past.name} into ${meal}`}
                className="press min-h-11 shrink-0 rounded-full bg-accent-soft px-3.5 text-sm font-semibold text-accent-ink">
          Copy
        </button>
      </form>
      <div className="-mt-1 pb-1.5 pl-3 pr-2">
        <SaveMealFavorite mealId={past.id} names={past.entries.map((e) => e.name)} label="Save as favorite" small />
      </div>
    </li>
  );
}

/** Favorites: one tap adds the food or the whole meal to this meal. "Edit" swaps Add for Remove. */
function Favorites({ favorites, day, meal }: { favorites: Favorite[]; day: string; meal: string }) {
  const [editing, setEditing] = useState(false);
  const [gone, setGone] = useState<number[]>([]);
  const [, start] = useTransition();
  const list = favorites.filter((f) => !gone.includes(f.id));
  if (list.length === 0) {
    return (
      <Hint>
        Save a food at the amount you have it (the star on its add screen), tick a few foods and tap the star,
        or save a whole meal from {"“"}Today{"”"} or {"“"}Past meals{"”"}. One tap then adds it here.
      </Hint>
    );
  }
  return (
    <section>
      <SectionLabel right={
        <button type="button" onClick={() => setEditing((v) => !v)}
                className="press min-h-9 rounded-full px-2 text-sm font-semibold text-accent-ink">
          {editing ? "Done" : "Edit"}
        </button>
      }>Favorites</SectionLabel>
      <List>
        {list.map((f) => {
          const total = sumMacros(f.items.map((e) => forGrams(e, e.grams)));
          const one = f.items.length === 1 ? f.items[0] : null;
          return (
            <li key={f.id}>
              <form action={addFavorite} className="flex items-center gap-2 py-2.5 pl-5 pr-2">
                <input type="hidden" name="day" value={day} />
                <input type="hidden" name="meal" value={meal} />
                <input type="hidden" name="favoriteId" value={f.id} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[0.9375rem] font-medium">{f.name}</span>
                    <span className="tnum shrink-0 text-[0.9375rem] font-semibold">
                      {kcal(total.kcal)}<span className="ml-0.5 text-xs font-medium text-ink-faint">kcal</span>
                    </span>
                  </span>
                  <span className="line-clamp-2 text-[0.8125rem] text-ink-dim">
                    {one ? [portionText(one), one.brand].filter(Boolean).join(" · ") : f.items.map((e) => e.name).join(" · ")}
                  </span>
                  <MacroInline m={total} className="mt-0.5" />
                </span>
                {editing ? (
                  <button type="button" aria-label={`Remove ${f.name} from favorites`}
                          onClick={() => { setGone((g) => [...g, f.id]); start(() => removeFavorite(f.id)); }}
                          className="press min-h-11 shrink-0 rounded-full px-3.5 text-sm font-semibold text-bad">
                    Remove
                  </button>
                ) : (
                  <button type="submit" aria-label={`Add ${f.name} to ${meal}`}
                          className="press min-h-11 shrink-0 rounded-full bg-accent-soft px-3.5 text-sm font-semibold text-accent-ink">
                    Add
                  </button>
                )}
              </form>
            </li>
          );
        })}
      </List>
    </section>
  );
}

/** "Bagel, Cream cheese, Coffee" — a starting name he can change. */
function defaultName(names: string[]): string {
  const s = names.join(", ");
  return s.length > 40 ? `${s.slice(0, 39).trimEnd()}…` : s;
}

/** A name box with Save / Cancel. 16px text so iOS doesn't zoom in. */
function NameFavorite({ initial, onSave, onCancel }:
  { initial: string; onSave: (name: string) => Promise<void>; onCancel: () => void }) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <form className="flex items-center gap-2"
          onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await onSave(name); } finally { setBusy(false); } }}>
      <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Favorite name" maxLength={80}
             className="min-h-11 min-w-0 flex-1 rounded-xl bg-sunken px-3 text-base focus:outline-2 focus:outline-accent" />
      <button type="button" onClick={onCancel} className="press min-h-11 shrink-0 rounded-full px-2 text-sm font-semibold text-ink-dim">
        Cancel
      </button>
      <button type="submit" disabled={busy}
              className="press min-h-11 shrink-0 rounded-full bg-accent px-4 text-sm font-semibold text-white disabled:opacity-50">
        Save
      </button>
    </form>
  );
}

/** A star button under a meal; opens the name box, then says it's saved. */
function SaveMealFavorite({ mealId, names, label, small = false }:
  { mealId: number; names: string[]; label: string; small?: boolean }) {
  const [state, setState] = useState<"idle" | "naming" | "saved">("idle");
  if (state === "naming") {
    return (
      <div className="mt-2">
        <NameFavorite initial={defaultName(names)} onCancel={() => setState("idle")}
                      onSave={async (name) => { await saveFavorite(name, { mealId }); setState("saved"); }} />
      </div>
    );
  }
  return (
    <button type="button" disabled={state === "saved"} onClick={() => setState("naming")}
            className={`press flex min-h-11 items-center gap-1.5 rounded-full px-2 font-semibold text-accent-ink disabled:text-ink-faint ${
              small ? "text-[0.8125rem]" : "mt-1 text-sm"}`}>
      <Icon name={state === "saved" ? "check" : "star"} className="h-4 w-4" />
      {state === "saved" ? "Saved to Favorites" : label}
    </button>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="rounded-3xl bg-surface px-5 py-6 text-center text-sm leading-relaxed text-ink-dim shadow-card">{children}</p>;
}

/** Per serving when the food has one he'd recognise, else per 100 g. */
function per(food: Food) {
  const s = food.servings[0];
  return s
    ? { kcal: kcal(forGrams(food, s.grams).kcal), unit: `${s.label} · ${g(s.grams)} g` }
    : { kcal: kcal(food.kcal), unit: "100 g" };
}

/** What a tick puts in for a food with no history: its first serving, else 100 g. */
function defaultPortion(food: Food): Portion {
  const s = food.servings[0];
  return s ? { grams: s.grams, servingLabel: s.label, servingQty: 1 } : { grams: 100, servingLabel: null, servingQty: null };
}

function FoodRow({ food, href, picked, onPick, amount }:
  { food: Food; href: string; picked: boolean; onPick: (f: Food, p: Portion) => void; amount: React.ReactNode }) {
  const p = per(food);
  return (
    <li>
      <div className="flex items-center">
      <Link href={href} className="press flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2.5 pl-5 pr-1 active:bg-sunken">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.9375rem] font-medium">{food.name}</span>
          <span className="tnum block truncate text-[0.8125rem] text-ink-dim">
            {[food.brand, food.store, p.unit].filter(Boolean).join(" · ")}
          </span>
        </span>
        <span className="tnum shrink-0 text-right text-[0.9375rem] font-semibold">
          {p.kcal}<span className="ml-0.5 text-xs font-medium text-ink-faint">kcal</span>
        </span>
      </Link>
      <div className="pr-2"><Tick on={picked} label={food.name} onClick={() => onPick(food, defaultPortion(food))} /></div>
      </div>
      {amount}
    </li>
  );
}

/** Tap the row to choose an amount; tick it to add last time's amount with the others. */
function RecentRow({ food, href, picked, onPick, amount }:
  { food: RecentFood; href: string; picked: boolean; onPick: (f: Food, p: Portion) => void; amount: React.ReactNode }) {
  const last = food.last;
  return (
    <li>
      <div className="flex items-center">
      <Link href={href} className="press flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2.5 pl-5 pr-2 active:bg-sunken">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.9375rem] font-medium">{food.name}</span>
          <span className="tnum block truncate text-[0.8125rem] text-ink-dim">
            {portionText(last)} · {kcal(forGrams(food, last.grams).kcal)} kcal
          </span>
        </span>
      </Link>
      <div className="pr-2"><Tick on={picked} label={food.name} onClick={() => onPick(food, last)} /></div>
      </div>
      {amount}
    </li>
  );
}

/**
 * One of the last few days, meal by meal. Tap foods to tick them (the footer
 * adds them all), or Copy a whole meal. Foods go in at the amount he had that
 * day unless he changes it under the ticked row. Tapping the row ticks too, because copying is what this list is for.
 */
function RecentDay({ title, meals, day, meal, picked, onPick, amountFor }: {
  title: string; meals: PastMeal[]; day: string; meal: string; picked: Ticked[]; onPick: (t: Ticked) => void;
  amountFor: (key: string) => React.ReactNode;
}) {
  const ordered = [...meals].sort((a, b) => a.sortIndex - b.sortIndex || a.id - b.id);
  return (
    <section>
      <SectionLabel>{title}</SectionLabel>
      <div className="overflow-hidden rounded-3xl bg-surface shadow-card">
        {ordered.map((m) => (
          <div key={m.id} className="border-t border-line first:border-0">
            <form action={copyMeal} className="flex items-center justify-between gap-2 pl-5 pr-2 pt-2">
              <input type="hidden" name="day" value={day} />
              <input type="hidden" name="meal" value={meal} />
              <input type="hidden" name="fromMealId" value={m.id} />
              <span className="text-[0.8125rem] font-semibold text-ink-dim">
                {m.name} <span className="tnum font-medium text-ink-faint">· {kcal(sumMacros(m.entries.map((e) => forGrams(e, e.grams))).kcal)} kcal</span>
              </span>
              {m.entries.length > 1 && (
                <button type="submit" aria-label={`Copy all of ${title} ${m.name} into ${meal}`}
                        className="press min-h-11 shrink-0 rounded-full px-3 text-sm font-semibold text-accent-ink">
                  Copy all
                </button>
              )}
            </form>
            <ul className="pb-1.5">
              {m.entries.map((e) => {
                const t = entryTick(e);
                const on = picked.some((p) => p.key === t.key);
                return (
                  <li key={e.id}>
                    <button type="button" aria-pressed={on} onClick={() => onPick(t)}
                            className="flex min-h-14 w-full items-center gap-3 py-1.5 pl-5 pr-4 text-left active:bg-sunken">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[0.9375rem] font-medium">{e.name}</span>
                        <span className="tnum block truncate text-[0.8125rem] text-ink-dim">{portionText(e)} · {kcal(forGrams(e, e.grams).kcal)} kcal</span>
                      </span>
                      <TickMark on={on} />
                    </button>
                    {amountFor(t.key)}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

/** An OFF hit is not in the database yet, so picking it posts it in first. */
function OffRow({ product, day, meal }: { product: OffProduct; day: string; meal: string }) {
  return (
    <form action={adoptOffProduct}>
      <input type="hidden" name="day" value={day} />
      <input type="hidden" name="meal" value={meal} />
      <input type="hidden" name="barcode" value={product.barcode} />
      <input type="hidden" name="name" value={product.name} />
      <input type="hidden" name="brand" value={product.brand ?? ""} />
      <input type="hidden" name="kcal" value={product.kcal} />
      <input type="hidden" name="protein" value={product.protein} />
      <input type="hidden" name="carb" value={product.carb} />
      <input type="hidden" name="fat" value={product.fat} />
      <input type="hidden" name="fiber" value={product.fiber ?? ""} />
      <input type="hidden" name="satFat" value={product.satFat ?? ""} />
      <input type="hidden" name="sugar" value={product.sugar ?? ""} />
      <input type="hidden" name="servingGrams" value={product.servingGrams ?? ""} />
      <input type="hidden" name="servingLabel" value={product.servingLabel} />
      <button type="submit" className="press flex w-full min-h-16 items-center gap-3 px-5 py-2.5 text-left active:bg-sunken">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.9375rem] font-medium">{product.name}</span>
          <span className="block truncate text-[0.8125rem] text-ink-dim">
            {product.brand ? `${product.brand} · ` : ""}100 g
          </span>
        </span>
        <span className="tnum shrink-0 text-right text-[0.9375rem] font-semibold">
          {product.kcal}<span className="ml-0.5 text-xs font-medium text-ink-faint">kcal</span>
        </span>
      </button>
    </form>
  );
}
