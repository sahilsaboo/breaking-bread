"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { api, ApiError, type WeekPlan } from "@/lib/api";
import { approxMoney } from "@/lib/format";
import { ingredientIllustration, tintFor } from "@/lib/illustrations";
import { removeFromWeek, savedZip, saveZip, setWeekServings, useWeek, type WeekItem } from "@/lib/week";

import { Illustration, MonoIllustration } from "../Illustration";
import { Notice } from "../Notice";
import { Spinner } from "../Spinner";

const ZIP = /^\d{5}$/;

export function WeekPlanner() {
  const week = useWeek();
  // Remembered from last time. On the server this is "", but the form only
  // renders after the week loads in the browser, so nothing mismatches.
  const [zip, setZip] = useState(() => savedZip());
  const [owned, setOwned] = useState<Set<string>>(new Set());
  // Skipped the ZIP: average US prices (zip_code: null).
  const [average, setAverage] = useState(false);
  const zipOk = ZIP.test(zip);
  // The last answer, and which request it answers (busy = an answer is pending).
  const [plan, setPlan] = useState<WeekPlan | null>(null);
  const [answered, setAnswered] = useState<string | null>(null);
  const [error, setError] = useState<{ request: string; message: string } | null>(null);

  // Only what changes the list: recipes, servings, ZIP, and what you have.
  const request = useMemo(() => {
    if (!week || week.length === 0 || !(zipOk || average)) return null;
    return JSON.stringify({
      zip_code: zipOk ? zip : null,
      recipes: week.map((i) => ({ key: i.key, servings: i.servings })),
      owned: [...owned].sort(),
    });
  }, [week, zip, zipOk, average, owned]);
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
        if (p.zip_code) saveZip(p.zip_code);
        // Drop checks for ingredients no longer in the week.
        const ids = new Set(p.ingredients.map((i) => i.id));
        setOwned((prev) => ([...prev].every((id) => ids.has(id)) ? prev : new Set([...prev].filter((id) => ids.has(id)))));
      })
      .catch((err) => {
        if (!cancelled) setError({ request, message: err instanceof ApiError ? err.message : "Couldn't build your week." });
      });
    return () => {
      cancelled = true;
    };
  }, [request]);

  if (week === undefined) return <p className="text-muted">Loading your week…</p>;

  if (week.length === 0) {
    return (
      <div className="card flex flex-col items-center gap-3 p-8 text-center">
        <MonoIllustration name="shopping-cart" size={72} tint="bg-accent-soft" />
        <h1 className="text-2xl font-extrabold tracking-tight">Plan your week</h1>
        <p className="text-muted">
          Cooking a few meals this week? Open a recipe, tap <strong>Add to my week</strong> on its plan, and
          we&apos;ll make one grocery list for all of them.
        </p>
        <Link href="/" className="btn-primary">
          Find recipes
        </Link>
      </div>
    );
  }

  function toggle(id: string) {
    setOwned((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const staples = plan?.ingredients.filter((i) => i.staple) ?? [];

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-3xl font-extrabold tracking-tight">My week</h1>
        <p className="mt-2 text-muted">One grocery list for every meal you&apos;re making. Shared ingredients are bought once.</p>
      </header>

      <section aria-labelledby="week-recipes" className="flex flex-col gap-3">
        <h2 id="week-recipes" className="text-xl font-extrabold tracking-tight">
          Recipes ({week.length})
        </h2>
        <ul className="flex flex-col gap-2">
          {week.map((item) => (
            <WeekRow key={item.key} item={item} zip={zipOk ? zip : average ? "" : null} perMeal={plan?.recipes.find((r) => r.key === item.key)?.per_meal} />
          ))}
        </ul>
        {plan && plan.missing.length > 0 && (
          <Notice tone="warn">
            {plan.missing.length === 1 ? "One recipe" : `${plan.missing.length} recipes`} couldn&apos;t be found and
            {plan.missing.length === 1 ? " was" : " were"} left out. It may have been removed.
          </Notice>
        )}
      </section>

      <section aria-labelledby="week-zip" className="flex flex-col gap-2">
        <label id="week-zip" htmlFor="zip" className="font-bold">
          Where do you shop?
        </label>
        <input
          id="zip"
          className="input max-w-44 text-lg tracking-wider placeholder:text-base placeholder:tracking-normal"
          inputMode="numeric"
          autoComplete="postal-code"
          maxLength={5}
          placeholder="e.g. 02139"
          value={zip}
          onChange={(e) => setZip(e.target.value.replace(/\D/g, ""))}
        />
        <p className="text-sm text-muted">
          {average && !zipOk
            ? "Using average US prices. Enter a ZIP any time to switch."
            : "ZIP code, to estimate prices near you. Saved in this browser only."}
        </p>
        {!zipOk && !average && (
          <button
            type="button"
            onClick={() => setAverage(true)}
            className="self-start rounded-full px-1 text-sm font-semibold text-accent-ink underline underline-offset-4 hover:bg-accent-soft"
          >
            Skip, use average prices
          </button>
        )}
      </section>

      {error && error.request === request && <Notice tone="danger">{error.message}</Notice>}
      {!plan && (zipOk || average) && busy && (
        <p className="flex items-center gap-2 text-muted">
          <Spinner /> Building your grocery list…
        </p>
      )}

      {plan && (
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
              These are estimated prices. Real prices vary by store.
              {busy && " Updating…"}
            </p>
          </section>

          <section aria-labelledby="week-pantry" className="flex flex-col gap-3">
            <div>
              <h2 id="week-pantry" className="text-xl font-extrabold tracking-tight">
                What do you already have?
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
              Grocery list
            </h2>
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

/** `zip`: the ZIP, "" for average prices, or null if the user hasn't chosen yet. */
function WeekRow({ item, zip, perMeal }: { item: WeekItem; zip: string | null; perMeal?: number }) {
  const router = useRouter();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cook() {
    setOpening(true);
    setError(null);
    try {
      const job = await api.createRecipe({ url: item.source_url });
      if (job.status === "done" && job.recipe_id && zip !== null) {
        const params = new URLSearchParams({ zip });
        if (item.servings) params.set("servings", String(item.servings));
        router.push(`/recipes/${job.recipe_id}/results?${params}`);
      } else {
        router.push(job.recipe_id ? `/recipes/${job.recipe_id}` : `/jobs/${job.job_id}`);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't open that recipe.");
      setOpening(false);
    }
  }

  const servings = item.servings;
  return (
    <li className="card flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-bold text-balance">{item.title}</p>
          {perMeal !== undefined && <p className="text-sm text-muted">{approxMoney(perMeal)} a serving</p>}
        </div>
        <button
          type="button"
          className="shrink-0 text-sm font-semibold text-danger underline-offset-4 hover:underline"
          onClick={() => removeFromWeek(item.key)}
          aria-label={`Remove ${item.title} from my week`}
        >
          Remove
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-bold">Servings</span>
        <div className="flex items-center gap-1 rounded-full border-2 border-border bg-card p-1">
          <button
            type="button"
            className="grid size-8 place-items-center rounded-full font-bold hover:bg-accent-soft disabled:opacity-40"
            onClick={() => setWeekServings(item.key, Math.max(1, (servings ?? 1) - 1))}
            disabled={servings !== null && servings <= 1}
            aria-label="Fewer servings"
          >
            −
          </button>
          <span className="w-10 text-center font-bold tabular-nums" aria-live="polite">
            {servings ?? "Video"}
          </span>
          <button
            type="button"
            className="grid size-8 place-items-center rounded-full font-bold hover:bg-accent-soft disabled:opacity-40"
            onClick={() => setWeekServings(item.key, Math.min(24, (servings ?? 0) + 1))}
            disabled={servings !== null && servings >= 24}
            aria-label="More servings"
          >
            +
          </button>
        </div>
        <button type="button" className="btn-secondary ml-auto text-sm" onClick={cook} disabled={opening}>
          {opening ? <Spinner /> : null}
          Cook this
        </button>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
    </li>
  );
}
