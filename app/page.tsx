import { getDay, getLoggedDaysBetween, getTargets } from "@/lib/db";
import { isDayString, shiftDay } from "@/lib/day";
import { forGrams, kcal, sumMacros } from "@/lib/macros";
import { FiberAndTargets, MacroDonut, MacroSplits } from "@/components/macro-bar";
import { carbSplit } from "@/lib/absorb";
import { withOmega } from "@/lib/omega";
import { proteinSplit } from "@/lib/protein";
import { MealCard } from "@/components/meal-card";
import { TodayRedirect } from "@/components/today-redirect";
import { DayHeader } from "@/components/day-header";
import { AddMeal } from "@/components/day-controls";
import { LastDigest } from "@/components/last-digest";
import { Card } from "@/components/ui";
import { STANDARD_MEALS } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function DayPage(
  { searchParams }: { searchParams: Promise<{ d?: string }> },
) {
  const { d } = await searchParams;
  // No date in the URL means the phone has not said what day it is yet.
  if (!isDayString(d)) return <TodayRedirect />;

  const [meals, targets, logged] = await Promise.all([
    getDay(d), getTargets(), getLoggedDaysBetween(shiftDay(d, -7), shiftDay(d, 7)),
  ]);
  const eaten = meals.flatMap((m) => m.entries);
  const dayTotal = sumMacros(eaten.map((e) => {
    const f = withOmega(e);
    return { ...forGrams(f, e.grams), omega3From: f.omega3From };
  }));

  return (
    <main className="mx-auto max-w-md px-4">
      <DayHeader day={d} logged={logged} />

      <Card className="mt-4 p-5">
        <div className="flex items-center gap-5">
          <MacroDonut total={dayTotal} size={104} stroke={10}>
            <span className="tnum text-2xl font-bold leading-none tracking-[-0.03em]">
              {kcal(dayTotal.kcal).toLocaleString("en-US")}
            </span>
            <span className="mt-1 text-xs font-medium text-ink-dim">kcal</span>
          </MacroDonut>
          <div className="min-w-0 flex-1 space-y-1.5">
            <LastDigest meals={meals} day={d} />
            <FiberAndTargets total={dayTotal} day={d} />
          </div>
        </div>
        <MacroSplits total={dayTotal} targets={targets} carbs={carbSplit(eaten)} protein={proteinSplit(eaten)} />
      </Card>

      <div className="mt-4 space-y-3 pb-6">
        {meals.map((meal) => (
          <MealCard key={meal.name} meal={meal} meals={meals} day={d}
                    custom={!(STANDARD_MEALS as readonly string[]).includes(meal.name)} />
        ))}
        <AddMeal day={d} existing={meals.map((m) => m.name)} />
      </div>
    </main>
  );
}
