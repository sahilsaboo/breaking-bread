import type { MealPlan } from "@/lib/api";
import { approxMoney } from "@/lib/format";

import { MonoIllustration } from "../Illustration";

export function CostSummary({ plan }: { plan: MealPlan }) {
  const allEstimates = plan.grocery_list.every((g) => g.product.price_type === "estimate");
  return (
    <section aria-label="Cost" className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-3">
        <div className="card flex flex-col gap-1 border-accent bg-accent text-accent-fg">
          <MonoIllustration name="shopping-cart" size={44} className="mb-1" />
          <span className="text-sm font-bold text-accent-fg/85">Trip cost</span>
          <span className="text-3xl font-bold tracking-tight">{approxMoney(plan.costs.trip_total)}</span>
          <span className="text-xs text-accent-fg/85">What you&apos;ll spend at the store</span>
        </div>
        <div className="card flex flex-col gap-1 border-accent bg-accent text-accent-fg">
          <MonoIllustration name="fork-and-knife-with-plate" size={44} className="mb-1" />
          <span className="text-sm font-bold text-accent-fg/85">Per serving</span>
          <span className="text-3xl font-bold tracking-tight">{approxMoney(plan.costs.per_meal)}</span>
          <span className="text-xs text-accent-fg/85">
            1 of {plan.servings.value} servings, counting what you have
          </span>
        </div>
      </div>
      <TripSplit plan={plan} />
      <p className="text-xs text-muted">
        {allEstimates
          ? "These are estimated prices. Real prices vary by store."
          : "Prices are approximate and can change at the store."}
      </p>
    </section>
  );
}

/** Why the trip costs more than the meal: most of a spice jar or oil bottle is
    left over for next time. Hidden when there's little left over. */
function TripSplit({ plan }: { plan: MealPlan }) {
  const { trip_total, trip_used, trip_leftover, top_leftovers = [] } = plan.costs;
  if (trip_total <= 0 || trip_leftover < 1) return null;
  const usedPct = Math.max(4, Math.min(96, (trip_used / trip_total) * 100));
  const names = top_leftovers.map((n) => n.toLowerCase());
  const mostly =
    names.length === 0
      ? ""
      : names.length === 1
        ? `, mostly ${names[0]}`
        : `, mostly ${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return (
    <div className="card flex flex-col gap-3 p-4">
      <p className="text-sm font-bold">Why the trip costs more than the meal</p>
      <div
        role="img"
        aria-label={`Of ${approxMoney(trip_total)}, ${approxMoney(trip_used)} goes into this meal and ${approxMoney(trip_leftover)} is left over`}
        className="flex h-3 overflow-hidden rounded-full bg-apricot"
      >
        <div className="h-full rounded-full bg-accent" style={{ width: `${usedPct}%` }} />
      </div>
      <ul className="flex flex-col gap-1 text-sm">
        <li className="flex items-center gap-2">
          <span aria-hidden className="size-3 shrink-0 rounded-full bg-accent" />
          <span>
            <span className="font-bold">{approxMoney(trip_used)}</span> goes into this meal
          </span>
        </li>
        <li className="flex items-start gap-2">
          <span aria-hidden className="mt-1 size-3 shrink-0 rounded-full bg-apricot" />
          <span>
            <span className="font-bold">{approxMoney(trip_leftover)}</span> stays in your kitchen for next time
            {mostly}
          </span>
        </li>
      </ul>
    </div>
  );
}
