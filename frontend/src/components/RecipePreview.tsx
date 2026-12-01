"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { api, ApiError, type Recipe } from "@/lib/api";
import { amountLabel } from "@/lib/format";
import { ingredientIllustration, tintFor } from "@/lib/illustrations";

import { Illustration } from "./Illustration";
import { Notice } from "./Notice";

/** Below this, ask the user to double-check the ingredient (same as the pantry screen). */
const LOW_CONFIDENCE = 0.7;

/** The recipe we pulled from the video, so the user can confirm it's the right one before shopping. */
export function RecipePreview({ recipeId }: { recipeId: string }) {
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getRecipe(recipeId)
      .then(setRecipe)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Something went wrong."));
  }, [recipeId]);

  if (error) {
    return (
      <Notice tone="danger" title="We lost this recipe">
        {error}{" "}
        <Link href="/new" className="font-medium underline">
          Start over
        </Link>
      </Notice>
    );
  }
  if (!recipe) return <p className="text-muted">Loading the recipe…</p>;

  return (
    <div className="flex flex-col gap-6">
      <div>
        {recipe.creator && <p className="text-sm font-semibold text-sorbet-ink">@{recipe.creator.replace(/^@/, "")}</p>}
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-balance">{recipe.title}</h1>
        <p className="mt-2 text-muted">
          {recipe.servings.estimated
            ? `Makes about ${recipe.servings.value} servings (our guess)`
            : `Makes ${recipe.servings.value} servings`}
          {" · "}
          {recipe.ingredients.length} ingredients
          {recipe.source_url && (
            <>
              {" · "}
              <a href={recipe.source_url} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                Watch the original
              </a>
            </>
          )}
        </p>
      </div>

      <section aria-labelledby="found-heading" className="flex flex-col gap-3">
        <h2 id="found-heading" className="font-bold">
          Here&apos;s what you&apos;ll need
        </h2>
        <ul className="card grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
          {recipe.ingredients.map((i, n) => (
            <li key={i.id} className="flex items-center gap-3">
              <Illustration name={ingredientIllustration(i.name)} size={36} tint={tintFor(n)} />
              <span className="flex flex-col">
                <span className="font-medium capitalize">{i.name}</span>
                <span className="text-sm text-muted">
                  {amountLabel(i)}
                  {i.confidence < LOW_CONFIDENCE && <span className="font-medium text-warn"> · double-check</span>}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div className="flex flex-col gap-3">
        <Link href={`/recipes/${recipeId}/pantry?zip=`} className="btn-primary">
          Looks right. Next: what do you already have?
        </Link>
        {/* For people who already have everything, or are making a favorite again. Cook mode's
            "Back to my plan" still leads to the grocery list. */}
        <Link href={`/recipes/${recipeId}/cook?zip=`} className="btn-secondary">
          Already have everything? Go straight to cooking
        </Link>
        <Link href="/new" className="text-center text-sm text-muted underline underline-offset-4">
          Not the right recipe? Try another video
        </Link>
      </div>
    </div>
  );
}
