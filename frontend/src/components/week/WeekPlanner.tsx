"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { api, ApiError, type SharedRecipe, type WeekPlan } from "@/lib/api";
import { useDevice } from "@/lib/device";
import { approxMoney } from "@/lib/format";
import { ingredientIllustration, tintFor } from "@/lib/illustrations";
import {
  addToWeek,
  MAX_WEEK_RECIPES,
  pruneWeekOwned,
  removeFromWeek,
  setWeekOwned,
  setWeekServingsForAll,
  useWeek,
  useWeekOwned,
  useWeekServings,
  type WeekItem,
} from "@/lib/week";

import { Illustration, MonoIllustration } from "../Illustration";
import { Notice } from "../Notice";
import { CardFacts } from "../RecipeFacts";
import { Spinner } from "../Spinner";

type Pickable = Pick<SharedRecipe, "key" | "title" | "source_url"> &
  Partial<Pick<SharedRecipe, "total_minutes" | "diet_tags">> & { thumbnail_url?: string | null };

/**
 * Meal prep (docs/decisions.md #17): pick several meals from your favorites
 * and popular recipes, answer one servings question for all of them, check
 * what you have once, and get one combined grocery list.
 */
export function WeekPlanner() {
  const week = useWeek();
  const allServings = useWeekServings();
  const device = useDevice();
  const [favorites, setFavorites] = useState<SharedRecipe[] | null>(null);
  const [popular, setPopular] = useState<SharedRecipe[] | null>(null);
  // The pantry check, kept with the week so Groceries can rebuild the same list.
  const ownedList = useWeekOwned();
  const owned = useMemo(() => new Set(ownedList ?? []), [ownedList]);
  const setOwned = (next: (prev: Set<string>) => Set<string>) => setWeekOwned([...next(owned)]);
  // The last answer, and which request it answers (busy = an answer is pending).
  const [plan, setPlan] = useState<WeekPlan | null>(null);
  const [answered, setAnswered] = useState<string | null>(null);
  const [error, setError] = useState<{ request: string; message: string } | null>(null);

  useEffect(() => {
    api.popularRecipes().then(setPopular).catch(() => setPopular([]));
  }, []);
  useEffect(() => {
    if (!device) return;
    api
      .listFavorites(device.device_id)
      .then(setFavorites)
      .catch(() => setFavorites([]));
  }, [device]);

  const picked = useMemo(() => week ?? [], [week]);

  // Only what changes the list: which meals, the servings answer, and what you have.
  const request = useMemo(() => {
    if (picked.length === 0 || allServings === undefined) return null;
    return JSON.stringify({
      zip_code: null, // ZIP step hidden until a real price source exists (decision #19)
      recipes: picked.map((i) => ({ key: i.key, servings: allServings ?? i.servings })),
      owned: [...owned].sort(),
    });
  }, [picked, allServings, owned]);
  const busy = request !== null && answered !== request && error?.request !== request;

  useEffect(() => {
    if (!request) return;
    let cancelled = false;
    api
      .planWeek(JSON.parse(request))
      .then((p) => {
        if (cancelled) return;
        setPlan(p);
        setAnswered(request);
        setError(null);
        // Drop checks for ingredients no longer in the week.
        pruneWeekOwned(new Set(p.ingredients.map((i) => i.id)));
      })
      .catch((err) => {
        if (!cancelled) setError({ request, message: err instanceof ApiError ? err.message : "Couldn't build your week." });
      });
    return () => {
      cancelled = true;
    };
  }, [request]);

  if (week === undefined) return <p className="text-muted">Loading your week…</p>;

  function toggle(id: string) {
    setOwned((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function togglePick(r: Pickable) {
    if (picked.some((i) => i.key === r.key)) removeFromWeek(r.key);
    else addToWeek({ key: r.key, title: r.title, source_url: r.source_url, servings: null });
  }

  // Favorites first, then popular ones you haven't saved; plus anything already
  // picked from a plan page that isn't in either list.
  const favKeys = new Set((favorites ?? []).map((r) => r.key));
  const popularOnly = (popular ?? []).filter((r) => !favKeys.has(r.key));
  const listed = new Set([...favKeys, ...popularOnly.map((r) => r.key)]);
  const elsewhere: Pickable[] = picked.filter((i) => !listed.has(i.key));
  const pickedKeys = new Set(picked.map((i) => i.key));
  const full = picked.length >= MAX_WEEK_RECIPES;
  const staples = plan?.ingredients.filter((i) => i.staple) ?? [];

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-3xl font-extrabold tracking-tight">My week</h1>
        <p className="mt-2 text-muted">
          Pick the meals you&apos;re making. We&apos;ll turn them into one grocery list, buying shared ingredients once.
        </p>
      </header>

      <section aria-labelledby="week-pick" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="week-pick" className="text-xl font-extrabold tracking-tight">
            1. Pick your meals
          </h2>
          <p className="text-sm font-semibold text-sorbet-ink" aria-live="polite">
            {picked.length === 0 ? "None picked yet" : `${picked.length} picked`}
            {full && ` (the most for one week)`}
          </p>
        </div>
        {favorites && favorites.length > 0 && (
          <PickGrid title="Your favorites" recipes={favorites} picked={pickedKeys} full={full} onToggle={togglePick} />
        )}
        {popular === null ? (
          <p className="text-sm text-muted">Loading recipes…</p>
        ) : (
          popularOnly.length > 0 && (
            <PickGrid title="Popular recipes" recipes={popularOnly} picked={pickedKeys} full={full} onToggle={togglePick} />
          )
        )}
        {popular !== null && popularOnly.length === 0 && (favorites ?? []).length === 0 && elsewhere.length === 0 && (
          <p className="card text-muted">
            No recipes to pick yet. <Link href="/new" className="font-semibold text-accent-ink underline">
              Make a meal from a video
            </Link>{" "}
            first, and it will show up here.
          </p>
        )}
        {elsewhere.length > 0 && (
          <PickGrid title="Also in your week" recipes={elsewhere} picked={pickedKeys} full={full} onToggle={togglePick} />
        )}
      </section>

      {picked.length > 0 && (
        <section aria-labelledby="week-servings" className="flex flex-col gap-3">
          <h2 id="week-servings" className="text-xl font-extrabold tracking-tight">
            2. How much of each meal?
          </h2>
          <ServingsChoice value={allServings ?? null} onChange={setWeekServingsForAll} />
          <ul className="flex flex-col divide-y divide-border rounded-3xl border border-border bg-card">
            {picked.map((item) => (
              <WeekRow
                key={item.key}
                item={item}
                servings={plan?.recipes.find((r) => r.key === item.key)?.servings}
                perMeal={plan?.recipes.find((r) => r.key === item.key)?.per_meal}
              />
            ))}
          </ul>
          {plan && plan.missing.length > 0 && (
            <Notice tone="warn">
              {plan.missing.length === 1 ? "One recipe" : `${plan.missing.length} recipes`} couldn&apos;t be found and
              {plan.missing.length === 1 ? " was" : " were"} left out. It may have been removed.
            </Notice>
          )}
        </section>
      )}

      {error && error.request === request && <Notice tone="danger">{error.message}</Notice>}
      {!plan && busy && (
        <p className="flex items-center gap-2 text-muted">
          <Spinner /> Building your grocery list…
        </p>
      )}

      {plan && picked.length > 0 && (
        <>
          <section aria-label="Cost" className="grid grid-cols-2 gap-3">
            <div className="card flex flex-col gap-1 border-accent bg-accent text-accent-fg">
              <span className="text-sm font-bold text-accent-fg/85">Trip cost</span>
              <span className="text-3xl font-bold tracking-tight">{approxMoney(plan.costs.trip_total)}</span>
              <span className="text-xs text-accent-fg/85">One trip for the whole week</span>
            </div>
            <div className="card flex flex-col gap-1 border-accent bg-accent text-accent-fg">
              <span className="text-sm font-bold text-accent-fg/85">Per serving</span>
              <span className="text-3xl font-bold tracking-tight">{approxMoney(plan.costs.per_meal)}</span>
              <span className="text-xs text-accent-fg/85">Average over {plan.total_servings} servings</span>
            </div>
            <p className="col-span-2 text-xs text-muted">
              Estimated average prices. Real prices vary by store.
              {busy && " Updating…"}
            </p>
          </section>

          <section aria-labelledby="week-pantry" className="flex flex-col gap-3">
            <div>
              <h2 id="week-pantry" className="text-xl font-extrabold tracking-tight">
                3. What do you already have?
              </h2>
              <p className="mt-1 text-sm text-muted">Tap what&apos;s in your kitchen. We&apos;ll leave it off the list.</p>
            </div>
            {staples.length > 0 && (
              <button
                type="button"
                className="btn-secondary flex-wrap self-start text-left"
                onClick={() => setOwned((prev) => new Set([...prev, ...staples.map((i) => i.id)]))}
                disabled={staples.every((i) => owned.has(i.id))}
              >
                {staples.every((i) => owned.has(i.id)) ? "✓ Basics checked" : "I have the basics"}
                <span className="font-normal text-muted">({staples.map((i) => i.name.toLowerCase()).join(", ")})</span>
              </button>
            )}
            <ul className="card flex flex-col divide-y divide-border p-0">
              {plan.ingredients.map((i, n) => (
                <li key={i.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-accent-soft/50">
                    <input
                      type="checkbox"
                      className="size-5 shrink-0 accent-accent"
                      checked={owned.has(i.id)}
                      onChange={() => toggle(i.id)}
                    />
                    <Illustration
                      name={ingredientIllustration(i.name)}
                      size={36}
                      tint={tintFor(n)}
                      className={owned.has(i.id) ? "opacity-40 grayscale" : ""}
                    />
                    <span className="flex flex-1 flex-col">
                      <span className={`font-medium capitalize ${owned.has(i.id) ? "text-muted line-through" : ""}`}>
                        {i.name}
                      </span>
                      {i.recipes.length > 1 && (
                        <span className="text-sm text-muted">In {i.recipes.length} recipes</span>
                      )}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="week-grocery" className="flex flex-col gap-3">
            <h2 id="week-grocery" className="text-xl font-extrabold tracking-tight">
              4. Your grocery list
            </h2>
            <p className="text-sm text-muted">
              It&apos;s also on your{" "}
              <Link href="/groceries" className="font-semibold text-accent-ink underline underline-offset-4">
                Groceries list
              </Link>
              , where you can check things off in the store and add anything else you need. It updates when you change
              your week.
            </p>
            {plan.grocery_list.length === 0 ? (
              <p className="card text-muted">You already have everything. Nice!</p>
            ) : (
              <ul className="card flex flex-col divide-y divide-border p-0">
                {plan.grocery_list.map((item, n) => (
                  <li key={item.ingredient_id} className="flex items-center gap-3 px-4 py-3">
                    <Illustration name={ingredientIllustration(item.name)} size={40} tint={tintFor(n)} />
                    <div className="flex flex-1 flex-col">
                      <span className="font-medium">
                        {item.packages > 1 && `${item.packages} × `}
                        {item.product.product_name}
                      </span>
                      <span className="text-sm text-muted">
                        for {item.recipes.length > 1 ? `${item.recipes.length} recipes` : item.recipes[0]}
                      </span>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="font-semibold tabular-nums">{approxMoney(item.line_total)}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                          item.product.price_type === "store price" ? "bg-success text-card" : "bg-accent-soft text-accent-ink"
                        }`}
                      >
                        {item.product.price_type}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

/** A grid of recipe cards you can tick on and off. */
function PickGrid({
  title,
  recipes,
  picked,
  full,
  onToggle,
}: {
  title: string;
  recipes: Pickable[];
  picked: Set<string>;
  full: boolean;
  onToggle: (r: Pickable) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-bold">{title}</h3>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        {recipes.map((r) => {
          const on = picked.has(r.key);
          return (
            <li key={r.key}>
              <button
                type="button"
                aria-pressed={on}
                disabled={!on && full}
                onClick={() => onToggle(r)}
                className={`relative flex h-full w-full flex-col overflow-hidden rounded-3xl border-2 bg-card text-left transition-colors disabled:opacity-50 ${
                  on ? "border-accent" : "border-border hover:border-accent"
                }`}
              >
                {r.thumbnail_url ? (
                  <Image
                    src={r.thumbnail_url}
                    alt=""
                    width={280}
                    height={210}
                    sizes="(min-width: 1024px) 240px, (min-width: 640px) 33vw, 50vw"
                    className="aspect-[4/3] w-full bg-accent-soft object-cover"
                  />
                ) : (
                  <span className="grid aspect-[4/3] w-full place-items-center bg-accent-soft">
                    <MonoIllustration name="fork-and-knife-with-plate" size={48} tint="bg-accent-soft" />
                  </span>
                )}
                <span
                  aria-hidden
                  className={`absolute top-2 right-2 grid size-8 place-items-center rounded-full border-2 text-base font-bold ${
                    on ? "border-accent bg-accent text-accent-fg" : "border-border bg-card text-transparent"
                  }`}
                >
                  ✓
                </span>
                {/* Padding on a wrapper: on the clamped element itself, a cut-off line shows through the padding. */}
                <span className="block p-3">
                  <span className="line-clamp-3 text-sm leading-snug font-bold sm:text-base">{r.title}</span>
                  <CardFacts minutes={r.total_minutes} tags={r.diet_tags} className="mt-1.5" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** One servings question for every meal: each recipe's own size, or the same number for all. */
function ServingsChoice({ value, onChange }: { value: number | null; onChange: (n: number | null) => void }) {
  const n = value ?? 2;
  return (
    <fieldset className="card flex flex-col gap-3 p-4">
      <legend className="sr-only">Servings for every meal</legend>
      <label className="flex cursor-pointer items-center gap-3">
        <input
          type="radio"
          name="week-servings"
          className="size-5 accent-accent"
          checked={value === null}
          onChange={() => onChange(null)}
        />
        <span>Each recipe&apos;s own size</span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex cursor-pointer items-center gap-3">
          <input
            type="radio"
            name="week-servings"
            className="size-5 accent-accent"
            checked={value !== null}
            onChange={() => onChange(n)}
          />
          <span>Every meal makes</span>
        </label>
        <div className="flex items-center gap-1 rounded-full border-2 border-border bg-card p-1">
          <button
            type="button"
            className="grid size-8 place-items-center rounded-full font-bold hover:bg-accent-soft disabled:opacity-40"
            onClick={() => onChange(Math.max(1, n - 1))}
            disabled={value !== null && n <= 1}
            aria-label="Fewer servings for every meal"
          >
            −
          </button>
          <span className="w-8 text-center font-bold tabular-nums" aria-live="polite">
            {n}
          </span>
          <button
            type="button"
            className="grid size-8 place-items-center rounded-full font-bold hover:bg-accent-soft disabled:opacity-40"
            onClick={() => onChange(Math.min(24, n + 1))}
            disabled={n >= 24}
            aria-label="More servings for every meal"
          >
            +
          </button>
        </div>
        <span>servings</span>
      </div>
    </fieldset>
  );
}

/** A picked meal: its size and cost, with a way to cook it or drop it. */
function WeekRow({ item, servings, perMeal }: { item: WeekItem; servings?: number; perMeal?: number }) {
  const router = useRouter();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cook() {
    setOpening(true);
    setError(null);
    try {
      const job = await api.createRecipe({ url: item.source_url });
      if (job.status === "done" && job.recipe_id) {
        const params = new URLSearchParams({ zip: "" });
        if (servings) params.set("servings", String(servings));
        router.push(`/recipes/${job.recipe_id}/results?${params}`);
      } else {
        router.push(job.recipe_id ? `/recipes/${job.recipe_id}` : `/jobs/${job.job_id}`);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't open that recipe.");
      setOpening(false);
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-bold text-balance">{item.title}</p>
        <p className="text-sm text-muted">
          {servings ? `${servings} servings` : "…"}
          {perMeal !== undefined && ` · ${approxMoney(perMeal)} a serving`}
        </p>
        {error && <p className="text-sm text-danger">{error}</p>}
      </div>
      <button type="button" className="btn-secondary text-sm" onClick={cook} disabled={opening}>
        {opening ? <Spinner /> : null}
        Cook this
      </button>
      <button
        type="button"
        className="text-sm font-semibold text-danger underline-offset-4 hover:underline"
        onClick={() => removeFromWeek(item.key)}
        aria-label={`Remove ${item.title} from my week`}
      >
        Remove
      </button>
    </li>
  );
}
