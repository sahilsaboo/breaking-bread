"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import type { MealPlan, StepTip } from "@/lib/api";
import { amountLabel } from "@/lib/format";
import { recordCook } from "@/lib/history";

import { RecipeComments } from "../comments/RecipeComments";
import { FavoriteButton } from "../favorites/FavoriteButton";
import { ShareButton } from "../ShareButton";
import { StarRating } from "../ratings/StarRating";
import { TermText } from "../results/TermText";
import { ingredientsIn } from "./stepIngredients";
import { StepTips } from "./StepTips";

/**
 * The whole recipe on one screen (issue #69): every ingredient and every step,
 * next to the same video as one-step mode. Tapping a step makes it the current
 * step, so the video jumps to it and "Continue" picks up from there. Rating,
 * saving, and recipe tips sit at the bottom for people who cook from this view.
 */
export function WholeRecipe({
  plan,
  index,
  onPick,
  stepTips,
  onTipAdded,
  onTipDeleted,
}: {
  plan: MealPlan;
  /** 0-based current step; steps.length means finished. */
  index: number;
  onPick: (index: number) => void;
  stepTips: StepTip[] | null;
  onTipAdded: (tip: StepTip) => void;
  onTipDeleted: (id: string) => void;
}) {
  const ingredients = useRef<HTMLDetailsElement>(null);
  const current = useRef<HTMLLIElement>(null);
  const [openTips, setOpenTips] = useState<Set<number>>(new Set());
  // Cooking history (docs/decisions.md #23): people who cook from this view never reach
  // "You cooked it!", so "I made it!" adds the dish instead, and then shows the star rating.
  const [made, setMade] = useState<"idle" | "saving" | "saved" | "failed">("idle");

  // Coming from one-step mode partway through: start at the step you were on.
  useEffect(() => {
    const step = current.current;
    if (index <= 0 || !step) return;
    // On phones the video is pinned above the steps, so centering would leave the step's
    // first lines under it: put the step just below the video instead.
    const video = document.querySelector("[data-cook-video]")?.getBoundingClientRect();
    const box = step.getBoundingClientRect();
    const aboveSteps = video && video.left < box.right && video.right > box.left; // not beside them
    if (video && aboveSteps) {
      window.scrollTo({ top: window.scrollY + box.top - video.height - 12 });
    } else {
      step.scrollIntoView({ block: "center" });
    }
    // Only when the view opens, not every time a step is tapped.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function print() {
    if (ingredients.current) ingredients.current.open = true; // a folded list wouldn't print
    window.print();
  }

  function toggleTips(order: number) {
    setOpenTips((s) => {
      const next = new Set(s);
      if (next.has(order)) next.delete(order);
      else next.add(order);
      return next;
    });
  }

  const servings = plan.servings.value;

  async function markMade() {
    if (!plan.recipe_key || made === "saving" || made === "saved") return;
    setMade("saving");
    try {
      await recordCook(plan.recipe_key, servings);
      setMade("saved");
    } catch {
      setMade("failed");
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="hidden print:block">
        <h1 className="text-2xl font-extrabold">{plan.title}</h1>
        <p className="text-muted">Makes {servings} servings</p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <p className="text-sm text-muted">Tap a step to make it your current step.</p>
        <div className="flex items-center gap-2">
          <button type="button" className="btn-secondary h-11" onClick={print}>
            Print
          </button>
          {plan.recipe_key && <ShareButton recipeKey={plan.recipe_key} title={plan.title} />}
        </div>
      </div>

      <details ref={ingredients} open className="card group p-0 print:border-0 print:shadow-none">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
          <h2 className="text-lg font-extrabold">
            Ingredients ({plan.ingredients.length})
            <span className="ml-2 text-sm font-semibold text-muted">for {servings} servings</span>
          </h2>
          <span aria-hidden className="text-accent-ink transition-transform group-open:rotate-180 print:hidden">
            ▾
          </span>
        </summary>
        {/* Two columns when the list has the width: one beside the video on smaller desktops. */}
        <ul className="px-5 pb-4 sm:columns-2 sm:gap-8 lg:columns-1 xl:columns-2">
          {plan.ingredients.map((ing) => (
            // A fixed amount column keeps the names lined up; "about 1¼ tablespoons" wraps inside it.
            <li
              key={ing.id}
              className="grid break-inside-avoid grid-cols-[7.5rem_minmax(0,1fr)] gap-3 border-b border-dashed border-border py-2 last:border-0"
            >
              <span className="font-bold text-accent-ink tabular-nums">{amountLabel(ing) || "to taste"}</span>
              <span className="capitalize">{ing.name}</span>
            </li>
          ))}
        </ul>
      </details>

      <section aria-labelledby="steps-heading">
        <h2 id="steps-heading" className="mb-1 text-lg font-extrabold">
          Steps ({plan.steps.length})
        </h2>
        <ol className="flex flex-col">
          {plan.steps.map((step, i) => {
            const isCurrent = i === index;
            const isDone = i < index;
            const used = ingredientsIn(step, plan.ingredients);
            const tips = (stepTips ?? []).filter((t) => t.step === step.order);
            return (
              <li
                key={step.order}
                ref={isCurrent ? current : undefined}
                aria-current={isCurrent ? "step" : undefined}
                // Tapping the text picks the step; the term and tip buttons inside keep their own taps.
                onClick={(e) => {
                  if (!(e.target as HTMLElement).closest("button, a, input, textarea, label")) onPick(i);
                }}
                className={`flex cursor-pointer gap-3 rounded-2xl border-b border-border px-3 py-4 transition-colors print:cursor-auto print:bg-transparent print:px-0 ${
                  isCurrent ? "border-transparent bg-sorbet-soft" : "hover:bg-sky-soft"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onPick(i)}
                  aria-label={`Make step ${step.order} my current step`}
                  className={`grid size-8 shrink-0 place-items-center rounded-full text-sm font-extrabold text-accent-fg print:bg-transparent print:text-foreground ${
                    isCurrent ? "bg-sorbet" : isDone ? "bg-mint" : "bg-accent"
                  }`}
                >
                  <span className="print:hidden">{isDone ? "✓" : step.order}</span>
                  <span className="hidden print:inline">{step.order}.</span>
                </button>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <p className="text-base leading-relaxed">
                    <TermText text={step.instruction} terms={step.terms ?? []} />
                  </p>
                  {used.length > 0 && (
                    <ul className="flex flex-wrap gap-1.5 print:hidden" aria-label="Ingredients in this step">
                      {used.map((ing) => (
                        <li
                          key={ing.id}
                          className="rounded-full border border-border bg-card px-2.5 py-0.5 text-xs font-bold capitalize"
                        >
                          {ing.name}
                        </li>
                      ))}
                    </ul>
                  )}
                  {tips.length > 0 && plan.recipe_key && (
                    <div className="print:hidden">
                      <button
                        type="button"
                        onClick={() => toggleTips(step.order)}
                        aria-expanded={openTips.has(step.order)}
                        className="text-sm font-bold text-sorbet-ink hover:underline"
                      >
                        {tips.length === 1 ? "1 tip from another cook" : `${tips.length} tips from other cooks`}{" "}
                        {openTips.has(step.order) ? "▴" : "▾"}
                      </button>
                      {openTips.has(step.order) && (
                        <div className="mt-2">
                          <StepTips
                            recipeKey={plan.recipe_key}
                            stepsVersion={plan.steps_version ?? 1}
                            step={step.order}
                            tips={tips}
                            onAdded={onTipAdded}
                            onDeleted={onTipDeleted}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Pasted text has no recipe key, so nothing to rate, save, or comment on. */}
      {plan.recipe_key && (
        <section aria-labelledby="made-it-heading" className="card flex flex-col gap-5 print:hidden">
          <div className="text-center">
            <h2 id="made-it-heading" className="text-xl font-extrabold tracking-tight">
              Made it?
            </h2>
            {made !== "saved" && (
              <p className="mt-1 text-sm text-muted">Tap I made it! to add it to your cooking history and rate it.</p>
            )}
          </div>
          <div className="flex flex-col items-center gap-2 text-center" aria-live="polite">
            {made === "saved" ? (
              <p className="font-semibold text-success">
                Added to your{" "}
                <Link href="/history" className="underline underline-offset-4">
                  cooking history
                </Link>
                .
              </p>
            ) : (
              <>
                <button type="button" className="btn-primary sm:max-w-xs" onClick={markMade} disabled={made === "saving"}>
                  {made === "saving" ? "Saving…" : "I made it!"}
                </button>
                {made === "failed" && (
                  <p className="text-sm text-danger">We couldn&apos;t add it to your history. Try again.</p>
                )}
              </>
            )}
          </div>
          {/* Rating waits for "I made it!" so only people who cooked it rate it. Shown even if
              saving to history failed; rating then retries the save. */}
          {(made === "saved" || made === "failed") && <StarRating recipeKey={plan.recipe_key} onRated={markMade} />}
          <div className="rounded-2xl bg-sorbet-soft px-4 py-4 text-center">
            <p className="font-bold">Want to make it again?</p>
            <FavoriteButton recipeKey={plan.recipe_key} centered />
          </div>
          <div className="border-t border-border pt-5">
            <RecipeComments recipeKey={plan.recipe_key} canPost />
          </div>
        </section>
      )}
    </div>
  );
}
