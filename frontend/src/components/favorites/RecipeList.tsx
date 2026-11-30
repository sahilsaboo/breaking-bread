"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { api, ApiError, pathAfterCreate, type SharedRecipe } from "@/lib/api";
import { savedCountLabel } from "@/lib/format";

import { Spinner } from "../Spinner";
import { HeartIcon } from "./FavoriteButton";

// Opening a shared recipe reuses the normal flow: its video link loads
// instantly because the backend already has it.
// `stacked` puts the save count under the title, for narrow columns.
export function RecipeList({
  recipes,
  label,
  stacked = false,
}: {
  recipes: SharedRecipe[];
  label: string;
  stacked?: boolean;
}) {
  const router = useRouter();
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function open(recipe: SharedRecipe) {
    setOpening(recipe.key);
    setError(null);
    try {
      const job = await api.createRecipe({ url: recipe.source_url });
      router.push(pathAfterCreate(job));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't open that recipe. Try again.");
      setOpening(null);
    }
  }

  return (
    <>
      <ul className="flex flex-col gap-2" aria-label={label}>
        {recipes.map((r) => (
          <li key={r.key}>
            <button
              type="button"
              onClick={() => open(r)}
              disabled={opening !== null}
              className={`card flex w-full gap-3 text-left hover:border-accent ${
                stacked ? "flex-col items-start gap-1.5" : "items-center justify-between"
              }`}
            >
              <span className="min-w-0">
                <span className="block font-bold text-balance">{r.title}</span>
                {r.creator && <span className="block truncate text-sm text-muted">@{r.creator}</span>}
              </span>
              <span
                className={`flex shrink-0 items-center gap-1 text-sm text-muted ${stacked ? "" : "text-right"}`}
              >
                {opening === r.key ? (
                  <>
                    <Spinner />
                    Opening…
                  </>
                ) : r.favorite_count === 0 ? null : (
                  <>
                    <HeartIcon filled className="h-4 w-4 text-accent" />
                    {savedCountLabel(r.favorite_count)}
                  </>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </>
  );
}
