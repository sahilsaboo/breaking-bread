"use client";

import { useEffect, useState } from "react";

import { api, ApiError, type SearchResult, type SharedRecipe } from "@/lib/api";

import { Spinner } from "../Spinner";
import { DishOfTheWeek } from "../ratings/DishOfTheWeek";
import { RecipeList } from "./RecipeList";

const IDEAS = ["Cheap and filling", "High protein", "Cozy comfort food", "Quick, under 20 minutes"];

// Recipes other cooks already made, most saved first, plus a vibe search over
// them (docs/decisions.md #16). They open instantly. Hidden while empty, or if
// the shared database is off.
export function ReadyRecipes() {
  const [recipes, setRecipes] = useState<SharedRecipe[] | null>(null);
  const [query, setQuery] = useState("");
  const [searched, setSearched] = useState<string | null>(null);
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.popularRecipes().then(setRecipes).catch(() => setRecipes([]));
  }, []);

  async function find(words: string) {
    const q = words.trim();
    if (q.length < 2) return;
    setQuery(q);
    setBusy(true);
    setError(null);
    try {
      setResults(await api.searchRecipes(q));
      setSearched(q);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Search isn't working right now. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function clear() {
    setQuery("");
    setSearched(null);
    setResults(null);
    setError(null);
  }

  if (recipes === null) return <p className="text-center text-sm text-muted">Loading recipes…</p>;
  if (recipes.length === 0) return null;
  return (
    <section className="flex flex-col gap-4 border-t border-border pt-6" aria-labelledby="popular-heading">
      <div>
        <h2 id="popular-heading" className="text-xl font-extrabold tracking-tight">
          Find a recipe
        </h2>
        <p className="mt-1 text-sm text-muted">Say what you&apos;re in the mood for, or pick a popular one below.</p>
      </div>

      <form
        className="flex flex-col gap-2 sm:flex-row"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          find(query);
        }}
      >
        <label htmlFor="vibe" className="sr-only">
          What are you in the mood for?
        </label>
        <div className="relative flex-1">
          <input
            id="vibe"
            type="search"
            className="input pr-12 [&::-webkit-search-cancel-button]:hidden"
            placeholder="Cozy, cheap, high protein, no oven…"
            value={query}
            maxLength={200}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && clear()}
          />
          {(query || searched !== null) && (
            <button
              type="button"
              onClick={clear}
              aria-label="Clear search"
              title="Clear search"
              className="absolute top-1/2 right-2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-xl leading-none text-muted hover:bg-accent-soft hover:text-accent-ink"
            >
              ×
            </button>
          )}
        </div>
        <button type="submit" className="btn-primary sm:w-auto" disabled={busy || query.trim().length < 2}>
          {busy ? (
            <>
              <Spinner /> Finding…
            </>
          ) : (
            "Find"
          )}
        </button>
      </form>
      {searched === null && (
        <div className="flex flex-wrap gap-2" aria-label="Ideas">
          {IDEAS.map((idea) => (
            <button key={idea} type="button" className="btn-secondary text-sm" onClick={() => find(idea)} disabled={busy}>
              {idea}
            </button>
          ))}
        </div>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}

      {searched !== null && results !== null ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted">
            {results.length === 0 ? (
              <>Nothing here fits &ldquo;{searched}&rdquo; yet. Try other words, or make a meal from a video. </>
            ) : (
              <>Matches for &ldquo;{searched}&rdquo;. </>
            )}
            <button
              type="button"
              onClick={clear}
              className="ml-1 inline-flex items-center gap-1 rounded-full border-2 border-border bg-card px-3 py-1 font-semibold text-accent-ink hover:border-accent hover:bg-accent-soft"
            >
              <span aria-hidden className="text-base leading-none">×</span> Clear search
            </button>
          </p>
          {results.length > 0 && <RecipeList recipes={results} label="Search results" />}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <DishOfTheWeek />
          <h3 className="font-bold">Popular recipes</h3>
          <RecipeList recipes={recipes} label="Popular recipes" />
        </div>
      )}
    </section>
  );
}
