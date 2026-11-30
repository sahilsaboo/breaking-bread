"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { api, ApiError, type SharedRecipe } from "@/lib/api";
import { savedCountLabel } from "@/lib/format";

import { HeartIcon } from "./FavoriteButton";

// Opening a shared recipe reuses the normal flow: its video link loads
// instantly because the backend already has it.
export function RecipeList({ recipes, label }: { recipes: SharedRecipe[]; label: string }) {
  const router = useRouter();
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function open(recipe: SharedRecipe) {
    setOpening(recipe.key);
    setError(null);
    try {
      const job = await api.createRecipe({ url: recipe.source_url });
      router.push(`/jobs/${job.job_id}`);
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
              className="card flex w-full items-center justify-between gap-3 text-left hover:border-accent"
            >
              <span className="min-w-0">
                <span className="block font-bold text-balance">{r.title}</span>
                {r.creator && <span className="block truncate text-sm text-muted">@{r.creator}</span>}
              </span>
              <span className="flex shrink-0 items-center gap-1 text-right text-sm text-muted">
                {opening === r.key ? (
                  "Opening…"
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
