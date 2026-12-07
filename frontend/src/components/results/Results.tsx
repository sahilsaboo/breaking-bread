"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { api, ApiError, type MealPlan } from "@/lib/api";

import { FavoriteButton } from "../favorites/FavoriteButton";
import { ShareButton } from "../ShareButton";
import { RecipeComments } from "../comments/RecipeComments";
import { AddToWeekButton } from "../week/AddToWeekButton";
import { AddToGroceriesButton } from "../groceries/AddToGroceriesButton";
import { Notice } from "../Notice";
import { PlanFacts } from "../RecipeFacts";
import { CostSummary } from "./CostSummary";
import { GroceryList } from "./GroceryList";
import { MacrosPanel } from "./MacrosPanel";
import { CookPreview, StartCookingBar } from "./CookCta";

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
    // Full-width header (title, servings, actions), then two columns on wide screens
    // (#60): cost and grocery list on the left; Start cooking preview, nutrition, and
    // tips on the right. Once the header scrolls away the columns fill the window; the
    // trip cost stays fixed, and the grocery list and the right column each scroll. Phones: one column with normal page scrolling.
    // "Start cooking" always floats across the bottom, so the page leaves room for it.
    <div className="flex flex-col gap-8">
      <header>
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
        <PlanFacts totalMinutes={plan.total_minutes} handsOnMinutes={plan.hands_on_minutes} tags={plan.diet_tags} />
        <ServingsPicker
          // The chosen size, not plan.servings: the plan lags while it reloads, so
          // quick taps would all count up from the same old number.
          value={servings ?? plan.original_servings}
          original={plan.original_servings}
          estimated={plan.servings.estimated}
          // Pasted text has no video to point to.
          from={plan.source_url ? "video" : "recipe"}
          onChange={changeServings}
        />
        {plan.recipe_key && (
          // Save, share, and add to week in one row (wrapping on narrow screens).
          <div className="mt-2 flex flex-wrap items-start gap-x-6 gap-y-1">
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
          </div>
        )}
        {/* Works for pasted text too: the list doesn't need a shared recipe. */}
        <div className="mt-3">
          <AddToGroceriesButton
            recipeId={recipeId}
            recipeKey={plan.recipe_key ?? null}
            owned={ownedKey ? ownedKey.split(",") : []}
            servings={servings ?? null}
          />
        </div>
      </header>

      <div className="flex flex-col gap-10 lg:sticky lg:top-4 lg:grid lg:h-[calc(100dvh-7.5rem)] lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-x-12">
        {/* Left: the trip cost stays put; only the grocery list scrolls under it. */}
        <div className="flex flex-col gap-10 lg:min-h-0 lg:gap-6">
          <div className="lg:shrink-0">
            <CostSummary plan={plan} />
          </div>
          <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-2">
            <GroceryList plan={plan} stickyHeading />
          </div>
        </div>
        <div className="flex flex-col gap-10 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-2">
          <MacrosPanel plan={plan} />
          <CookPreview steps={plan.steps} hasVideo={Boolean(plan.source_url)} />
          {plan.recipe_key && <RecipeComments recipeKey={plan.recipe_key} />}
          <div className="flex flex-wrap gap-3 border-t border-border pt-6">
            <Link href={`/recipes/${recipeId}/pantry?zip=${zip}`} className="btn-secondary">
              ← Change what I have
            </Link>
            <Link href="/new" className="btn-secondary">
              Try another video
            </Link>
          </div>
        </div>
      </div>

      <StartCookingBar href={`/recipes/${recipeId}/cook?${query()}`} />
      {/* Room under the content for the floating bar. On wide screens this has to be
          exact: the columns are pinned 1rem from the top and are (window − 7.5rem) tall,
          so they end 6.5rem above the bottom, just above the bar. The space below them
          (this spacer + the 2rem gap before it + the layout's 3rem bottom padding) must
          add up to that 6.5rem: more pushes the columns past the top of the window,
          less stops the page before they reach the top and hides their bottoms behind
          the bar. Phones just need room for the bar. */}
      <div aria-hidden className="h-10 lg:h-6" />
    </div>
  );
}

/** How many servings to shop and cook for. Groceries, cost, and (in cook mode) the steps follow it. */
function ServingsPicker({
  value,
  original,
  estimated,
  from,
  onChange,
}: {
  value: number;
  original: number;
  estimated: boolean;
  from: "video" | "recipe";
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
            ? `Our guess. The ${from} didn't say.`
            : `Same as the ${from}`
          : `The ${from} makes ${original}`}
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
