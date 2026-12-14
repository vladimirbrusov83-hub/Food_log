import { quickAdd } from "@/app/actions";
import { isDayString } from "@/lib/day";
import { QuickForm } from "@/components/quick-form";
import { Empty, TopBar } from "@/components/ui";

export const dynamic = "force-dynamic";

/** Fat, carbs and protein typed straight in, with no food behind them. */
export default async function QuickPage(
  { searchParams }: { searchParams: Promise<{ d?: string; meal?: string }> },
) {
  const { d, meal } = await searchParams;
  if (!isDayString(d) || !meal) return <Empty>Open this from a meal on the day screen.</Empty>;
  return (
    <main className="mx-auto max-w-md px-4">
      <TopBar back={`/add?d=${d}&meal=${encodeURIComponent(meal)}`} close sub={`Add to ${meal}`} title="Quick add" />
      <div className="pb-32 pt-2">
        <QuickForm action={quickAdd} day={d} meal={meal} />
      </div>
    </main>
  );
}
