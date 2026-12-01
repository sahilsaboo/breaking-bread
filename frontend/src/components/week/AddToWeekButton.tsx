"use client";

import Link from "next/link";

import { addToWeek, MAX_WEEK_RECIPES, removeFromWeek, useWeek } from "@/lib/week";

/** Put this recipe on the meal prep list, at the servings chosen on the plan page. */
export function AddToWeekButton({
  recipeKey,
  title,
  sourceUrl,
  servings,
}: {
  recipeKey: string;
  title: string;
  sourceUrl: string;
  servings: number | null;
}) {
  const week = useWeek();
  if (week === undefined) return null;
  const added = week.some((i) => i.key === recipeKey);
  const full = !added && week.length >= MAX_WEEK_RECIPES;

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        className="btn-secondary"
        aria-pressed={added}
        disabled={full}
        onClick={() =>
          added ? removeFromWeek(recipeKey) : addToWeek({ key: recipeKey, title, source_url: sourceUrl, servings })
        }
      >
        {added ? "✓ In my week" : "Add to my week"}
      </button>
      {added && (
        <Link href="/week" className="text-sm font-semibold text-accent-ink underline underline-offset-4">
          See my week ({week.length} {week.length === 1 ? "recipe" : "recipes"})
        </Link>
      )}
      {full && <span className="text-sm text-muted">Your week is full ({MAX_WEEK_RECIPES} recipes).</span>}
    </div>
  );
}
