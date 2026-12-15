import Link from "next/link";
import { notFound } from "next/navigation";
import { removeEntry, saveEntryFavorite, updateEntry } from "@/app/actions";
import { getEntry, getFood } from "@/lib/db";
import { PortionForm } from "@/components/portion-form";
import { QUICK_LABEL } from "@/lib/servings";
import type { Entry, Serving } from "@/lib/types";
import { Button, Icon, TopBar } from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * One logged food: change how much, or take it out. The numbers come from the
 * entry's own snapshot; the food is only asked for its servings, and may be gone.
 */
export default async function EntryPage({
  params, searchParams,
}: {
  params: Promise<{ entryId: string }>;
  searchParams: Promise<{ fav?: string }>;
}) {
  const { entryId } = await params;
  const { fav } = await searchParams;
  const entry = await getEntry(Number(entryId));
  if (!entry) notFound();
  const food = entry.foodId === null ? null : await getFood(entry.foodId);

  return (
    <main className="mx-auto max-w-md px-4">
      <TopBar
        back={`/?d=${entry.day}`} close sub={entry.meal} title={entry.name}
        action={food && food.source !== "usda" && (
          // Wrong numbers from a scan: fix the food, and by default this entry with it.
          <Link href={`/foods/${food.id}?back=${encodeURIComponent(`/?d=${entry.day}`)}`}
                className="press flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-accent-ink">
            Edit food
          </Link>
        )}
      />
      {entry.brand && <p className="-mt-1 mb-3 px-1 text-sm text-ink-dim">{entry.brand}</p>}
      <div className="pt-2">
        <PortionForm
          food={{ ...entry, servings: food?.servings.length ? food.servings : ownServing(entry) }}
          servingsOnly={entry.servingLabel === QUICK_LABEL}
          initial={entry}
          action={updateEntry}
          hidden={{ entryId: entry.id, day: entry.day }}
          submitLabel="Save"
          after={fav ? (
            <Link href="/favorites"
                  className="press flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl text-[0.9375rem] font-semibold text-accent-ink">
              <Icon name="star" className="h-4 w-4" /> Saved to Favorites
            </Link>
          ) : (
            <button type="submit" formAction={saveEntryFavorite}
                    className="press flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl text-[0.9375rem] font-semibold text-accent-ink">
              <Icon name="star" className="h-4 w-4" /> Add to favorites
            </button>
          )}
        />
      </div>
      {/* Outside the portion form: a form cannot sit inside another. */}
      <form action={removeEntry} className="mt-4 pb-32">
        <input type="hidden" name="entryId" value={entry.id} />
        <input type="hidden" name="day" value={entry.day} />
        <Button type="submit" variant="danger" className="w-full">Remove from {entry.meal}</Button>
      </form>
    </main>
  );
}

/**
 * No food behind the entry (a quick add, or a food since deleted): its own
 * serving is still known from the entry, so 2 × or ½ × still works.
 */
function ownServing(e: Entry): Serving[] {
  return e.servingLabel && e.servingQty ? [{ id: 0, label: e.servingLabel, grams: e.grams / e.servingQty }] : [];
}
