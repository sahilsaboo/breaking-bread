"use client";

import Link from "next/link";
import { useState } from "react";

import { api, ApiError } from "@/lib/api";
import { withDevice } from "@/lib/groceries";
import { useWeek } from "@/lib/week";

import { Spinner } from "../Spinner";

/** Put this recipe's grocery list (what you don't have, at these servings) on the Groceries list. */
export function AddToGroceriesButton({
  recipeId,
  recipeKey,
  owned,
  servings,
}: {
  recipeId: string;
  recipeKey: string | null;
  owned: string[];
  servings: number | null;
}) {
  // A recipe in My week is already on Groceries through the week's list; adding it
  // again would list everything twice and double the cost.
  const inWeek = useWeek()?.some((i) => i.key === recipeKey) ?? false;
  // What was added, so changing servings or the pantry offers an update.
  const [added, setAdded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = `${servings ?? ""}|${owned.join(",")}`;

  async function add() {
    setBusy(true);
    setError(null);
    try {
      await withDevice((id) =>
        api.addRecipeGroceries(id, { recipe_id: recipeId, owned_ingredient_ids: owned, servings }),
      );
      setAdded(current);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't add it to your list. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const upToDate = added === current;
  if (inWeek) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-secondary" disabled aria-pressed>
          ✓ On Groceries from My week
        </button>
        <Link href="/groceries" className="text-sm font-semibold text-accent-ink underline underline-offset-4">
          See Groceries
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="btn-secondary" onClick={add} disabled={busy || upToDate} aria-pressed={upToDate}>
        {busy ? (
          <>
            <Spinner /> Adding…
          </>
        ) : upToDate ? (
          "✓ On my Groceries list"
        ) : added ? (
          "Update my Groceries list"
        ) : (
          "Add to Groceries"
        )}
      </button>
      {added && (
        <Link href="/groceries" className="text-sm font-semibold text-accent-ink underline underline-offset-4">
          See Groceries
        </Link>
      )}
      {error && <span className="text-sm text-danger">{error}</span>}
    </div>
  );
}
