import type { MealPlan } from "@/lib/api";
import { approxMoney } from "@/lib/format";
import { ingredientIllustration, tintFor } from "@/lib/illustrations";

import { Illustration, MonoIllustration } from "../Illustration";

/** `stickyHeading`: keep "Grocery list" in view while the list scrolls in its own box (wide plan page). */
export function GroceryList({ plan, stickyHeading = false }: { plan: MealPlan; stickyHeading?: boolean }) {
  const owned = plan.ingredients.filter((i) => i.owned);
  return (
    <section aria-labelledby="grocery-heading" className="flex flex-col gap-3">
      <h2
        id="grocery-heading"
        className={`flex items-center gap-2 text-xl font-extrabold tracking-tight ${
          stickyHeading ? "lg:sticky lg:top-0 lg:z-10 lg:bg-background lg:pb-2" : ""
        }`}
      >
        <MonoIllustration name="shopping-cart" size={36} tint="bg-accent-soft" /> Grocery list
      </h2>

      {plan.grocery_list.length === 0 ? (
        <p className="card flex items-center gap-3 text-muted">
          <MonoIllustration name="sparkles" size={40} tint="bg-accent-soft" /> You already have everything. Nice!
        </p>
      ) : (
        <ul className="card flex flex-col divide-y divide-border p-0">
          {plan.grocery_list.map((item, i) => (
            <li key={item.ingredient_id} className="flex items-center gap-3 px-4 py-3">
              <Illustration name={ingredientIllustration(item.name)} size={44} tint={tintFor(i)} />
              <div className="flex flex-1 flex-col">
                <span className="font-medium">
                  {item.packages > 1 && `${item.packages} × `}
                  {item.product.product_name}
                </span>
                <span className="text-sm text-muted">
                  for {item.name.toLowerCase()}
                  {/* Estimates have no real store; the tag on the right already says "estimate". */}
                  {item.product.price_type === "store price" && ` · ${item.product.store_name}`}
                </span>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <span className="font-semibold tabular-nums">{approxMoney(item.line_total)}</span>
                <PriceTag type={item.product.price_type} />
              </div>
            </li>
          ))}
        </ul>
      )}

      {owned.length > 0 && (
        <p className="text-sm text-muted">
          Already have: {owned.map((i) => i.name).join(", ")}
        </p>
      )}
    </section>
  );
}

function PriceTag({ type }: { type: "store price" | "estimate" }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
        type === "store price" ? "bg-success text-card" : "bg-accent-soft text-accent-ink"
      }`}
    >
      {type}
    </span>
  );
}
