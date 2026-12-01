"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

import { api, type DishOfTheWeek as Dish } from "@/lib/api";
import { useOpenRecipe } from "@/lib/useOpenRecipe";

import { MonoIllustration } from "../Illustration";
import { Spinner } from "../Spinner";

/**
 * The best-rated recipe from ratings given since Monday (docs/decisions.md #21).
 * Hidden in a week with no ratings yet.
 */
export function DishOfTheWeek() {
  const [dish, setDish] = useState<Dish | null>(null);
  const { opening, error, open } = useOpenRecipe();

  useEffect(() => {
    api
      .dishOfTheWeek()
      .then(setDish)
      .catch(() => setDish(null)); // it's a bonus; the page works without it
  }, []);

  if (!dish) return null;
  const r = dish.recipe;
  return (
    <section aria-labelledby="dish-heading" className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => open(r)}
        disabled={opening !== null}
        className="card flex w-full flex-col gap-4 border-2 border-sorbet bg-sorbet-soft p-4 text-left hover:border-accent sm:flex-row sm:items-center"
      >
        {r.thumbnail_url ? (
          <Image
            src={r.thumbnail_url}
            alt=""
            width={320}
            height={240}
            sizes="(min-width: 640px) 220px, 100vw"
            className="aspect-[4/3] w-full shrink-0 rounded-2xl bg-accent-soft object-cover sm:w-56"
          />
        ) : (
          <span className="grid aspect-[4/3] w-full shrink-0 place-items-center rounded-2xl bg-card sm:w-56">
            <MonoIllustration name="fork-and-knife-with-plate" size={64} tint="bg-card" />
          </span>
        )}
        <span className="flex flex-col gap-1">
          <span id="dish-heading" className="text-sm font-extrabold tracking-wide text-sorbet-ink uppercase">
            Dish of the week
          </span>
          <span className="text-xl font-extrabold tracking-tight text-balance">{r.title}</span>
          {r.creator && <span className="text-sm text-muted">@{r.creator}</span>}
          <span className="mt-1 flex items-center gap-1 text-sm">
            <span aria-hidden className="text-lg leading-none text-sorbet">
              ★
            </span>
            <span className="font-bold">{dish.average.toFixed(1)}</span>
            <span className="text-muted">
              from {dish.ratings} {dish.ratings === 1 ? "rating" : "ratings"} this week
            </span>
          </span>
          <span className="mt-2 inline-flex items-center gap-2 font-bold text-accent-ink">
            {opening === r.key ? (
              <>
                <Spinner /> Opening…
              </>
            ) : (
              "Make this →"
            )}
          </span>
        </span>
      </button>
      {error && <p className="text-sm text-danger">{error}</p>}
    </section>
  );
}
