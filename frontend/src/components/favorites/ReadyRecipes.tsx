"use client";

import { useEffect, useState } from "react";

import { api, ApiError, type RecipeFilter, type SearchResult, type SharedRecipe } from "@/lib/api";
import { useDevice } from "@/lib/device";
import { favoritesFor } from "@/lib/favorites";

import { DietLegend, FILTER_LABELS } from "../RecipeFacts";
import { Spinner } from "../Spinner";
import { DishOfTheWeek } from "../ratings/DishOfTheWeek";
import { RecipeList } from "./RecipeList";

const IDEAS = ["Cheap and filling", "High protein", "Cozy comfort food", "Quick, under 20 minutes"];
// Popular shows this many. It asks for more, since recipes you saved are left
// out (they're already in Your favorites right above).
const SHOWN = 12;
const FETCHED = 30;
const NONE = new Set<string>();

const FILTERS: RecipeFilter[] = ["vegetarian", "vegan", "gluten_free", "dairy_free", "high_protein", "quick"];

/** Same rule as the backend (app/favorites.py `matches`), for search results. */
function fits(r: SharedRecipe, filters: RecipeFilter[]): boolean {
  return filters.every((f) =>
    f === "quick" ? r.total_minutes != null && r.total_minutes <= 30 : r.diet_tags.includes(f),
  );
}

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
  // Diet and time filters (GitHub issue #54): Popular reloads with them; search results are filtered here.
  const [filters, setFilters] = useState<RecipeFilter[]>([]);
  const [filtered, setFiltered] = useState<{ forKey: string; recipes: SharedRecipe[] } | null>(null);
  const filterKey = filters.join(",");
  // Recipes this browser saved, left out of Popular; waits for them so they don't flash in and out.
  const device = useDevice();
  const [saved, setSaved] = useState<{ deviceId: string; keys: Set<string> } | null>(null);
  useEffect(() => {
    if (!device) return;
    favoritesFor(device.device_id)
      .then((list) => setSaved({ deviceId: device.device_id, keys: new Set(list.map((r) => r.key)) }))
      .catch(() => setSaved({ deviceId: device.device_id, keys: NONE }));
  }, [device]);
  const savedKeys = device === null ? NONE : device && saved?.deviceId === device.device_id ? saved.keys : null;
  const listed = filters.length === 0 ? recipes : filtered?.forKey === filterKey ? filtered.recipes : null;
  const fitting =
    listed === null || savedKeys === null ? null : listed.filter((r) => !savedKeys.has(r.key)).slice(0, SHOWN);

  function toggleFilter(f: RecipeFilter) {
    const next = filters.includes(f) ? filters.filter((x) => x !== f) : FILTERS.filter((x) => x === f || filters.includes(x));
    setFilters(next);
    if (next.length === 0) return;
    const key = next.join(",");
    api
      .popularRecipes(next, FETCHED)
      .then((list) => setFiltered({ forKey: key, recipes: list }))
      .catch(() => setFiltered({ forKey: key, recipes: [] }));
  }

  useEffect(() => {
    api.popularRecipes([], FETCHED).then(setRecipes).catch(() => setRecipes([]));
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

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter recipes">
          <span className="text-sm font-bold">Filter:</span>
          {FILTERS.map((f) => {
            const on = filters.includes(f);
            return (
              <button
                key={f}
                type="button"
                aria-pressed={on}
                onClick={() => toggleFilter(f)}
                className={`rounded-full border-2 px-3 py-1 text-sm font-semibold ${
                  on
                    ? "border-accent bg-accent text-accent-fg"
                    : "border-border bg-card text-accent-ink hover:border-accent hover:bg-accent-soft"
                }`}
              >
                {on && <span aria-hidden>✓ </span>}
                {FILTER_LABELS[f]}
              </button>
            );
          })}
        </div>
        <DietLegend />
      </div>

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
          {results.length > 0 &&
            (results.some((r) => fits(r, filters)) ? (
              <RecipeList recipes={results.filter((r) => fits(r, filters))} label="Search results" />
            ) : (
              <p className="text-sm text-muted">None of these fit your filters. Try turning one off.</p>
            ))}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filters.length === 0 && <DishOfTheWeek />}
          <h3 className="font-bold">{filters.length === 0 ? "Popular recipes" : "Recipes that fit"}</h3>
          {fitting === null ? (
            <p className="text-sm text-muted">Loading recipes…</p>
          ) : fitting.length === 0 ? (
            <p className="text-sm text-muted">
              {filters.length > 0
                ? "No recipes fit those filters yet (besides ones you saved). Try turning one off."
                : "You've saved every popular recipe. They're in Your favorites above."}
            </p>
          ) : (
            <RecipeList recipes={fitting} label={filters.length === 0 ? "Popular recipes" : "Recipes that fit"} />
          )}
        </div>
      )}
    </section>
  );
}
