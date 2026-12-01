"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { api, ApiError, type MealPlan } from "@/lib/api";

import { FavoriteButton } from "../favorites/FavoriteButton";
import { ShareButton } from "../ShareButton";
import { RecipeComments } from "../comments/RecipeComments";
import { AddToWeekButton } from "../week/AddToWeekButton";
import { Notice } from "../Notice";
import { CostSummary } from "./CostSummary";
import { GroceryList } from "./GroceryList";
import { MacrosPanel } from "./MacrosPanel";
import { CookCta } from "./CookCta";

export function Results({
  recipeId,
  zip,
  owned,
  servings: initialServings,
}: {
  recipeId: string;
  zip: string;
  owned: string[];
  servings: number | null;
}) {
  const router = useRouter();
  const [plan, setPlan] = useState<MealPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  // null: the video's own serving count.
  const [servings, setServings] = useState<number | null>(initialServings);
  const ownedKey = owned.join(",");

  useEffect(() => {
    api
      .planRecipe(recipeId, {
        zip_code: zip || null,
        owned_ingredient_ids: ownedKey ? ownedKey.split(",") : [],
        servings,
      })
      .then(setPlan)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Something went wrong."));
  }, [recipeId, zip, ownedKey, servings]);

  // zip, owned, and servings, for cook mode.
  function query() {
    const params = new URLSearchParams({ zip });
    if (ownedKey) params.set("owned", ownedKey);
    if (servings && plan && servings !== plan.original_servings) params.set("servings", String(servings));
    return params.toString();
  }

  function changeServings(next: number) {
    if (!plan) return;
    const value = next === plan.original_servings ? null : next;
    setServings(value);
    // Keep the size in the URL so a refresh, Back, or cook mode keeps it.
    const params = new URLSearchParams({ zip });
    if (ownedKey) params.set("owned", ownedKey);
    if (value) params.set("servings", String(value));
    router.replace(`/recipes/${recipeId}/results?${params}`, { scroll: false });
  }

  if (error) {
    return (
      <div className="mx-auto max-w-3xl">
      <Notice tone="danger" title="We couldn't build your plan">
        {error}{" "}
        <Link href="/new" className="font-medium underline">
          Start over
        </Link>
      </Notice>
      </div>
    );
  }
  if (!plan) return <p className="mx-auto max-w-3xl text-muted">Building your grocery list…</p>;

  return (
    // Wide screens (#60): grocery list and cost on the left; the dish (title, servings,
    // save/share/week, Start cooking, nutrition, tips) on the right, so nothing hides
    // below a long list. Phones: one column. The column wrappers are `display: contents`
    // there, so `order` sets the stacking: title, cost, list, nutrition, cook, tips.
    <div className="flex flex-col gap-10 lg:grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-start lg:gap-x-12">
      <div className="contents lg:col-start-1 lg:row-start-1 lg:flex lg:flex-col lg:gap-10">
        <div className="order-2 lg:order-none">
          <CostSummary plan={plan} />
        </div>
        <div className="order-3 lg:order-none">
          <GroceryList plan={plan} />
        </div>
      </div>

      <div className="contents lg:col-start-2 lg:row-start-1 lg:flex lg:flex-col lg:gap-10">
        <header className="order-1 lg:order-none">
          <h1 className="text-3xl font-extrabold tracking-tight text-balance">{plan.title}</h1>
          <p className="mt-2 text-sm text-muted">
            {plan.zip_code ? `Prices near ${plan.zip_code}` : "Estimated average prices"}
            {plan.source_url && (
              <>
                {" · "}
                <a href={plan.source_url} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                  Watch the original
                </a>
              </>
            )}
          </p>
          <ServingsPicker
            // The chosen size, not plan.servings: the plan lags while it reloads, so
            // quick taps would all count up from the same old number.
            value={servings ?? plan.original_servings}
            original={plan.original_servings}
            estimated={plan.servings.estimated}
            onChange={changeServings}
          />
          {plan.recipe_key && (
            <>
              <FavoriteButton recipeKey={plan.recipe_key} />
              <div className="mt-3">
                <ShareButton recipeKey={plan.recipe_key} title={plan.title} />
              </div>
              {plan.source_url && (
                <div className="mt-3">
                  <AddToWeekButton
                    recipeKey={plan.recipe_key}
                    title={plan.title}
                    sourceUrl={plan.source_url}
                    servings={servings ?? plan.original_servings}
                  />
                </div>
              )}
            </>
          )}
        </header>
        <div className="order-5 lg:order-none">
          <CookCta steps={plan.steps} href={`/recipes/${recipeId}/cook?${query()}`} />
        </div>
        <div className="order-4 lg:order-none">
          <MacrosPanel plan={plan} />
        </div>
        {plan.recipe_key && (
          <div className="order-6 lg:order-none">
            <RecipeComments recipeKey={plan.recipe_key} />
          </div>
        )}
      </div>

      <div className="order-7 flex flex-wrap gap-3 border-t border-border pt-6 lg:col-span-2 lg:row-start-2">
        <Link href={`/recipes/${recipeId}/pantry?zip=${zip}`} className="btn-secondary">
          ← Change what I have
        </Link>
        <Link href="/new" className="btn-secondary">
          Try another video
        </Link>
      </div>
    </div>
  );
}

/** How many servings to shop and cook for. Groceries, cost, and (in cook mode) the steps follow it. */
function ServingsPicker({
  value,
  original,
  estimated,
  onChange,
}: {
  value: number;
  original: number;
  estimated: boolean;
  onChange: (next: number) => void;
}) {
  const MAX = 24;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <span className="text-sm font-bold" id="servings-label">
        Servings
      </span>
      <div className="flex items-center gap-1 rounded-full border-2 border-border bg-card p-1" role="group" aria-labelledby="servings-label">
        <button
          type="button"
          className="grid size-9 place-items-center rounded-full text-lg font-bold hover:bg-accent-soft disabled:opacity-40"
          onClick={() => onChange(value - 1)}
          disabled={value <= 1}
          aria-label="Fewer servings"
        >
          −
        </button>
        <span className="w-8 text-center text-lg font-bold tabular-nums" aria-live="polite">
          {value}
        </span>
        <button
          type="button"
          className="grid size-9 place-items-center rounded-full text-lg font-bold hover:bg-accent-soft disabled:opacity-40"
          onClick={() => onChange(value + 1)}
          disabled={value >= MAX}
          aria-label="More servings"
        >
          +
        </button>
      </div>
      <span className="text-sm text-muted">
        {value === original
          ? estimated
            ? "Our guess. The video didn't say."
            : "Same as the video"
          : `The video makes ${original}`}
        {value !== original && (
          <>
            {" · "}
            <button type="button" className="underline underline-offset-4" onClick={() => onChange(original)}>
              Reset
            </button>
          </>
        )}
      </span>
    </div>
  );
}
