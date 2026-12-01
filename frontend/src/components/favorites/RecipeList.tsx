"use client";

import Image from "next/image";

import type { SharedRecipe } from "@/lib/api";
import { savedCountLabel } from "@/lib/format";
import { useOpenRecipe } from "@/lib/useOpenRecipe";

import { MonoIllustration } from "../Illustration";
import { CardFacts } from "../RecipeFacts";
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
  // Search results carry a one-line reason they match.
  recipes: (SharedRecipe & { reason?: string })[];
  label: string;
  stacked?: boolean;
}) {
  const { opening, error, open } = useOpenRecipe();

  return (
    <>
      {/* Two columns on wide screens so rows don't stretch across the page. */}
      <ul className={`grid gap-2 ${stacked ? "" : "md:grid-cols-2"}`} aria-label={label}>
        {recipes.map((r) => (
          <li key={r.key}>
            <button
              type="button"
              onClick={() => open(r)}
              disabled={opening !== null}
              className="card flex h-full w-full items-center gap-3 p-3 text-left hover:border-accent"
            >
              <Thumbnail recipe={r} />
              <span className={`flex min-w-0 flex-1 gap-1.5 ${stacked ? "flex-col" : "items-center justify-between gap-3"}`}>
                <span className="min-w-0">
                  <span className="block font-bold text-balance">{r.title}</span>
                  {r.creator && <span className="block truncate text-sm text-muted">@{r.creator}</span>}
                  <CardFacts minutes={r.total_minutes} tags={r.diet_tags} className="mt-1" />
                  {r.reason && <span className="mt-1 block text-sm font-semibold text-sorbet-ink">{r.reason}</span>}
                </span>
                <span className={`flex shrink-0 items-center gap-1 text-sm text-muted ${stacked ? "" : "text-right"}`}>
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
              </span>
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </>
  );
}

/** The video's cover (usually the finished dish), or a plate icon when there isn't one yet. */
function Thumbnail({ recipe }: { recipe: SharedRecipe }) {
  if (!recipe.thumbnail_url) {
    return <MonoIllustration name="fork-and-knife-with-plate" size={64} tint="bg-accent-soft" className="shrink-0" />;
  }
  return (
    <Image
      src={recipe.thumbnail_url}
      alt=""
      width={64}
      height={64}
      sizes="64px"
      className="size-16 shrink-0 rounded-2xl bg-accent-soft object-cover"
    />
  );
}
