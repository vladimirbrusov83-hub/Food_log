import Link from "next/link";
import { fiberLabel, g, kcal, type MacroTotal } from "@/lib/macros";
import type { Macros } from "@/lib/types";
import type { Targets } from "@/lib/db";
import { Icon } from "./ui";

export const MACROS = [
  // `ink` is the same hue dark enough to read as text on white.
  // Fat, carbs, protein: the order he reads them in, everywhere in the app.
  { key: "fat", label: "Fat", short: "Fat", color: "var(--color-fat)", ink: "oklch(0.55 0.16 35)", kcalPerG: 9 },
  { key: "carb", label: "Carbs", short: "Carb", color: "var(--color-carb)", ink: "oklch(0.58 0.13 70)", kcalPerG: 4 },
  { key: "protein", label: "Protein", short: "Protein", color: "var(--color-protein)", ink: "oklch(0.5 0.15 255)", kcalPerG: 4 },
] as const;

/**
 * Where the calories came from, as a ring: protein, carbs and fat by their
 * share of the energy. It is a split, not progress — there is no calorie
 * target in this app. Empty day, empty grey ring.
 */
export function MacroDonut(
  { total, size = 112, stroke = 12, children }:
  { total: Macros; size?: number; stroke?: number; children?: React.ReactNode },
) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const parts = MACROS.map((m) => ({ ...m, kcal: total[m.key] * m.kcalPerG }));
  const sum = parts.reduce((n, p) => n + p.kcal, 0);
  // A hairline of space between segments, so three colours read as three.
  const gap = sum > 0 && parts.filter((p) => p.kcal > 0).length > 1 ? 3 : 0;
  let offset = 0;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-sunken)" strokeWidth={stroke} />
        {sum > 0 && parts.map((p) => {
          const len = (p.kcal / sum) * c;
          const seg = Math.max(0, len - gap);
          const el = seg > 0 && (
            <circle
              key={p.key}
              cx={size / 2} cy={size / 2} r={r} fill="none"
              stroke={p.color} strokeWidth={stroke} strokeLinecap="butt"
              strokeDasharray={`${seg} ${c - seg}`}
              strokeDashoffset={-offset}
              className="draw-in"
              style={{ ["--c" as string]: `${c}` }}
            />
          );
          offset += len;
          return el;
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  );
}

type Part = { label: string; grams: number; color: string; plus?: boolean; about?: boolean };

/**
 * One macro cut into its parts (2026-12-23, his pick over lines that fill
 * toward the target). The bar is the mix, always full width; the target is the
 * number beside it. "Other" is whatever is left, including what isn't known.
 */
function SplitBar({ name, total, target, parts, children }:
  { name: string; total: number; target: number | null; parts: Part[]; children?: React.ReactNode }) {
  const sum = parts.reduce((n, p) => n + p.grams, 0);
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-sm">
        <span className="font-semibold">{name}</span>
        <span className="tnum text-ink-dim">
          <span className="font-semibold text-ink">{g(total)}</span>{target ? ` / ${g(target)} g` : " g"}
        </span>
      </div>
      <div className="flex h-3.5 gap-0.5 overflow-hidden rounded-md bg-sunken">
        {sum > 0 && parts.filter((p) => p.grams > 0).map((p) => (
          <div key={p.label} className="fill-in h-full" style={{ width: `${(p.grams / sum) * 100}%`, background: p.color }} />
        ))}
      </div>
      {sum > 0 && (
        <div className="tnum mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[0.8125rem] text-ink-dim">
          {parts.filter((p) => p.grams >= 0.05 || p.plus).map((p) => (
            <span key={p.label} className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
              {p.label} <span className="font-semibold text-ink">{p.about ? "~" : ""}{part(p.grams)}{p.plus ? "+" : ""} g</span>
            </span>
          ))}
        </div>
      )}
      {children}
    </div>
  );
}

/** Whole grams, but one decimal under 10: 3.1 g of omega-3 is not 3. */
const part = (n: number) => (n < 9.95 ? g(n) : Math.round(n).toString());

/** What the day's fat, carbs and protein were made of. */
export function MacroSplits({ total, targets, carbs, protein }: {
  total: MacroTotal; targets: Targets;
  carbs: { fast: number; slow: number; other: number };
  protein: { complete: number; incomplete: number; other: number };
}) {
  const omega = total.omega3Fish + total.omega3Plant;
  return (
    <div className="mt-4 space-y-4">
      <SplitBar name="Fat" total={total.fat} target={targets.fat} parts={[
        { label: "Saturated", grams: total.satFat, color: "var(--color-fat-deep)", plus: !total.satFatComplete },
        { label: "Omega-3", grams: omega, color: "var(--color-omega)", plus: !total.omega3Complete, about: total.omega3Estimated },
        { label: "Other", grams: Math.max(0, total.fat - total.satFat - omega), color: "var(--color-fat-soft)" },
      ]} />
      <SplitBar name="Carbs" total={total.carb} target={targets.carb} parts={[
        { label: "Fast", grams: carbs.fast, color: "var(--color-carb-deep)" },
        { label: "Slow", grams: carbs.slow, color: "var(--color-carb-mid)" },
        { label: "Other", grams: carbs.other, color: "var(--color-carb-soft)" },
      ]}>
        {total.carb >= 1 && (
          <p className="tnum mt-0.5 text-[0.8125rem] text-ink-dim">
            Sugar in all of it: {part(total.sugar)}{total.sugarComplete ? "" : "+"} g
          </p>
        )}
      </SplitBar>
      <SplitBar name="Protein" total={total.protein} target={targets.protein} parts={[
        { label: "Complete", grams: protein.complete, color: "var(--color-protein-deep)" },
        { label: "Incomplete", grams: protein.incomplete, color: "var(--color-protein-mid)" },
        { label: "Other", grams: protein.other, color: "var(--color-protein-soft)" },
      ]} />
    </div>
  );
}

/** Where a meal's calories came from, as one thin line. */
export function MacroLine({ m }: { m: Pick<Macros, "fat" | "carb" | "protein"> }) {
  return (
    <span aria-hidden className="mt-1.5 mb-1 flex h-1.5 max-w-60 gap-0.5 overflow-hidden rounded-full">
      {MACROS.filter((x) => m[x.key] > 0).map((x) => (
        <span key={x.key} style={{ flexGrow: m[x.key] * x.kcalPerG, background: x.color }} />
      ))}
    </span>
  );
}

/** Fiber and the way into the targets, beside the day's ring. */
export function FiberAndTargets({ total, day }: { total: MacroTotal; day: string }) {
  return (
    <div className="flex items-center justify-between text-[0.8125rem]">
      <span className="tnum flex items-center gap-2 text-ink-dim">
        <span className="h-2 w-2 rounded-full bg-fiber" />
        Fiber <span className="font-semibold text-ink">{fiberLabel(total.fiber, total.fiberComplete)}</span>
      </span>
      <Link href={`/targets?d=${day}`}
            className="press -my-2 -mr-2 flex min-h-11 items-center gap-1 whitespace-nowrap rounded-full px-2 font-medium text-accent-ink">
        <Icon name="target" className="h-4 w-4" />
        Targets
      </Link>
    </div>
  );
}

/** "Fat 8  Carb 30  Protein 24", with the names in their colours. For rows and cards. */
export function MacroInline({ m, className = "" }: { m: Pick<Macros, "fat" | "carb" | "protein">; className?: string }) {
  return (
    <span className={`tnum inline-flex flex-wrap gap-x-2.5 text-[0.8125rem] ${className}`}>
      {MACROS.map((x) => (
        <span key={x.key}>
          <span className="font-semibold" style={{ color: x.ink }}>{x.short}</span>{" "}
          <span className="font-semibold text-ink">{g(m[x.key])}</span>
        </span>
      ))}
    </span>
  );
}

export const kcalText = kcal;
