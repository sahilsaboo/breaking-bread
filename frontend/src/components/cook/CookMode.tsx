"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { api, ApiError, type Ingredient, type Leftovers, type MealPlan, type Step, type StepTip } from "@/lib/api";
import { savedDevice } from "@/lib/device";
import { recordCook } from "@/lib/history";
import { formatDuration } from "@/lib/format";
import { ingredientIllustration, stepIllustration, tintFor } from "@/lib/illustrations";
import type { MonoIllustrationName } from "@/lib/illustrations.generated";

import { RecipeComments } from "../comments/RecipeComments";
import { StarRating } from "../ratings/StarRating";
import { CookAlongStrip, StartCookAlong } from "./CookAlong";
import { StepTips } from "./StepTips";
import { FavoriteButton } from "../favorites/FavoriteButton";
import { ShareButton } from "../ShareButton";
import { Illustration, MonoIllustration } from "../Illustration";
import { Notice } from "../Notice";
import { LeftoversCard } from "../RecipeFacts";
import { TermText } from "../results/TermText";
import { TimerControl } from "./TimerControl";
import { useStepTimers } from "./useStepTimers";
import { VideoPanel } from "./VideoPanel";
import { ingredientsIn } from "./stepIngredients";
import { WholeRecipe } from "./WholeRecipe";

export type CookView = "step" | "all";

export function CookMode({
  recipeId,
  zip,
  owned,
  initialStep,
  initialView,
  servings,
  room,
}: {
  recipeId: string;
  zip: string;
  owned: string[];
  initialStep: number;
  initialView: CookView;
  servings: number | null;
  room: string | null;
}) {
  const router = useRouter();
  const [plan, setPlan] = useState<MealPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 0-based; steps.length means "all done".
  const [index, setIndex] = useState(Math.max(0, initialStep - 1));
  // One step at a time, or the whole recipe on one screen (issue #69). Kept in the URL.
  const [view, setView] = useState<CookView>(initialView);
  const timers = useStepTimers();
  const ownedKey = owned.join(",");

  // Tips other cooks left on each step (docs/decisions.md #22), loaded once per plan.
  const [stepTips, setStepTips] = useState<StepTip[] | null>(null);
  const tipsKey = plan?.recipe_key ? `${plan.recipe_key}|${plan.steps_version ?? 1}` : null;
  useEffect(() => {
    if (!tipsKey) return;
    const [key, version] = tipsKey.split("|");
    api
      .listStepTips(key, Number(version), savedDevice()?.device_id)
      .then(setStepTips)
      .catch(() => setStepTips([])); // tips are extra; cook mode works without them
  }, [tipsKey]);

  // Cook-along room code (docs/decisions.md #20), kept in the URL like the step.
  const [roomCode, setRoomCode] = useState<string | null>(room ? room.toUpperCase() : null);
  // Set when the steps couldn't be rewritten for the chosen size.
  const [scaleNote, setScaleNote] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const p = await api.planRecipe(recipeId, {
          zip_code: zip || null,
          owned_ingredient_ids: ownedKey ? ownedKey.split(",") : [],
          servings,
        });
        if (p.servings.value === p.steps_servings) {
          if (!cancelled) setPlan(p);
          return;
        }
        // The step text has amounts in it: get it rewritten for this many servings.
        try {
          const steps = await api.scaledSteps(recipeId, p.servings.value);
          if (!cancelled) setPlan({ ...p, steps, steps_servings: p.servings.value });
        } catch {
          if (cancelled) return;
          setScaleNote(
            `We couldn't adjust the steps for ${p.servings.value} servings. Amounts in the steps are for ${p.steps_servings}; use the amounts on your grocery list.`,
          );
          setPlan(p);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Something went wrong.");
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [recipeId, zip, ownedKey, servings]);

  const total = plan?.steps.length ?? 0;

  // Keep the step and view in the URL so a refresh lands on the same screen.
  const syncUrl = useCallback(
    (stepIndex: number, nextView: CookView) => {
      const params = new URLSearchParams({ zip, step: String(stepIndex + 1) });
      if (ownedKey) params.set("owned", ownedKey);
      if (servings) params.set("servings", String(servings));
      if (roomCode) params.set("room", roomCode);
      if (nextView === "all") params.set("view", "all");
      router.replace(`/recipes/${recipeId}/cook?${params}`, { scroll: false });
    },
    [zip, ownedKey, servings, roomCode, recipeId, router],
  );

  const goTo = useCallback(
    (next: number) => {
      if (!total) return;
      const clamped = Math.min(Math.max(next, 0), total);
      setIndex(clamped);
      syncUrl(clamped, view);
      // In the whole-recipe view you stay where you tapped; one-step mode starts each step at the top.
      if (view === "step") window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [total, view, syncUrl],
  );

  function switchView(next: CookView, stepIndex = index) {
    setView(next);
    setIndex(stepIndex);
    syncUrl(stepIndex, next);
    if (next === "step") window.scrollTo({ top: 0 });
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "ArrowRight") goTo(index + 1);
      if (e.key === "ArrowLeft") goTo(index - 1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goTo, index]);

  // Someone else in the cook-along moved the shared screen (1-based; total + 1 = finished).
  const followRoom = useCallback((step: number) => goTo(step - 1), [goTo]);

  function setRoom(code: string | null) {
    setRoomCode(code);
    const params = new URLSearchParams(window.location.search);
    if (code) params.set("room", code);
    else params.delete("room");
    router.replace(`/recipes/${recipeId}/cook?${params}`, { scroll: false });
  }

  const backToPlan = `/recipes/${recipeId}/results?${new URLSearchParams({
    zip,
    ...(ownedKey ? { owned: ownedKey } : {}),
    ...(servings ? { servings: String(servings) } : {}),
  })}`;

  if (error) {
    return (
      <div className="mx-auto w-full max-w-xl px-4">
        <Notice tone="danger" title="We couldn't load the steps">
          {error}{" "}
          <Link href="/new" className="font-medium underline">
            Start over
          </Link>
        </Notice>
      </div>
    );
  }
  if (!plan) {
    return (
      <p className="mx-auto max-w-xl px-4 text-muted">
        {servings ? `Adjusting the steps for ${servings} servings… This can take up to a minute the first time.` : "Getting your steps ready…"}
      </p>
    );
  }

  const done = index >= total;
  const step = plan.steps[Math.min(index, total - 1)];
  const continueLabel = done
    ? "See the steps one at a time"
    : index === 0
      ? "Start cooking step by step →"
      : `Continue step by step from step ${index + 1} →`;
  // One-step mode shows the current step's timer on its card, so the strip skips it there.
  // The whole-recipe view has no timer on the card, so the strip shows every running timer.
  const otherTimers = Object.entries(timers.timers).filter(
    ([order, t]) => (view === "all" || Number(order) !== step.order) && (t.endAt != null || t.remaining === 0),
  );

  // Running timers as chips that jump to their step. One-step mode shows them under the step
  // dots; the whole-recipe view puts them in the pinned video panel so they stay on screen
  // while you scroll the steps.
  const timerChips =
    otherTimers.length > 0 ? (
      <div className="flex flex-wrap gap-2" aria-label="Running timers">
        {otherTimers.map(([order, t]) => (
          <button
            key={order}
            type="button"
            onClick={() => goTo(Number(order) - 1)}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-bold tabular-nums ${
              t.remaining === 0 ? "animate-pulse bg-mint-soft text-success" : "bg-apricot-soft text-accent-ink"
            }`}
          >
            <MonoIllustration name="timer-clock" size={20} tint="bg-transparent" color="text-current" />
            Step {order}: {t.remaining === 0 ? "done!" : formatDuration(t.remaining)}
          </button>
        ))}
      </div>
    ) : null;

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pb-32 sm:px-6 lg:px-8 lg:pb-12">
      {/* Top bar: back link, title, and one dot per step */}
      <div className="mb-5 flex flex-col gap-3 print:hidden">
        <div className="flex items-center justify-between gap-3">
          <Link href={backToPlan} className="text-sm font-semibold text-accent-ink hover:underline">
            ← Back to my plan
          </Link>
          <span className="truncate text-sm font-bold text-muted">
            {plan.title}
            {plan.servings.value !== plan.original_servings && ` · ${plan.servings.value} servings`}
          </span>
        </div>
        <ol className="flex gap-1.5" aria-label="Steps">
          {plan.steps.map((s, i) => (
            <li key={s.order} className="flex-1">
              <button
                type="button"
                onClick={() => goTo(i)}
                aria-label={`Go to step ${s.order}`}
                aria-current={i === index ? "step" : undefined}
                className={`h-2.5 w-full rounded-full transition-colors ${
                  i === index ? "bg-sorbet" : i < index || done ? "bg-accent" : "bg-border hover:bg-accent-soft"
                }`}
              />
            </li>
          ))}
        </ol>
        <div role="group" aria-label="How to show the recipe" className="flex w-full rounded-full border-2 border-accent bg-card p-1 sm:max-w-sm">
          {(
            [
              ["step", "One step"],
              ["all", "Whole recipe"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => view !== v && switchView(v)}
              className={`flex-1 rounded-full px-3 py-1.5 text-sm font-extrabold transition-colors ${
                view === v ? "bg-accent text-accent-fg" : "text-accent-ink hover:bg-accent-soft"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {roomCode ? (
          <CookAlongStrip
            code={roomCode}
            step={Math.min(index, total) + 1}
            onRemoteStep={followRoom}
            onLeave={() => setRoom(null)}
          />
        ) : (
          plan.recipe_key && (
            <StartCookAlong
              recipeKey={plan.recipe_key}
              servings={plan.servings.value !== plan.original_servings ? plan.servings.value : null}
              onStarted={(code) => setRoom(code)}
            />
          )
        )}
        {scaleNote && <Notice tone="warn">{scaleNote}</Notice>}
        {view === "step" && timerChips}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
        {/* Video: pinned to the top on phones, on the right on wide screens. */}
        <aside data-cook-video className="sticky top-0 z-10 -mx-4 bg-background px-4 py-3 shadow-[0_8px_12px_-10px_rgb(23_75_76/0.25)] lg:top-6 lg:order-last lg:mx-0 lg:bg-transparent lg:p-0 lg:shadow-none print:hidden">
          <VideoPanel
            sourceUrl={plan.source_url}
            start={done ? null : step.video_start_seconds}
            end={done ? null : step.video_end_seconds}
            roomBelow={view === "all"}
          />
          {view === "all" && timerChips && (
            // w-0 min-w-full: wrap within the video's width instead of widening the column.
            <div className="mt-3 w-0 min-w-full">{timerChips}</div>
          )}
          {view === "all" && (
            // Under the video on wide screens; w-0 min-w-full keeps the button from widening the column.
            <div className="mt-4 hidden w-0 min-w-full lg:block">
              <button type="button" className="btn-primary" onClick={() => switchView("step", done ? 0 : index)}>
                {continueLabel}
              </button>
            </div>
          )}
        </aside>

        {view === "all" ? (
          <section>
            <WholeRecipe
              plan={plan}
              index={index}
              onPick={goTo}
              stepTips={stepTips}
              onTipAdded={(t) => setStepTips((list) => [t, ...(list ?? [])])}
              onTipDeleted={(id) => setStepTips((list) => (list ?? []).filter((t) => t.id !== id))}
            />
            <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-card/95 px-4 py-3 backdrop-blur lg:hidden print:hidden">
              <button type="button" className="btn-primary" onClick={() => switchView("step", done ? 0 : index)}>
                {continueLabel}
              </button>
            </nav>
          </section>
        ) : (
          <section aria-live="polite">
            {done ? (
              <FinishedCard
                onRestart={() => goTo(0)}
                backToPlan={backToPlan}
                recipeKey={plan.recipe_key ?? null}
                title={plan.title}
                servings={plan.servings.value}
                leftovers={plan.leftovers}
              />
            ) : (
              <StepCard
                key={step.order}
                step={step}
                index={index}
                total={total}
                ingredients={ingredientsIn(step, plan.ingredients)}
                timer={step.timer_seconds != null ? timers.get(step.order, step.timer_seconds) : null}
                onStartTimer={() => timers.start(step.order, step.timer_seconds ?? 0)}
                onPauseTimer={() => timers.pause(step.order)}
                onResetTimer={() => timers.reset(step.order)}
                tips={
                  plan.recipe_key ? (
                    <StepTips
                      recipeKey={plan.recipe_key}
                      stepsVersion={plan.steps_version ?? 1}
                      step={step.order}
                      tips={(stepTips ?? []).filter((t) => t.step === step.order)}
                      onAdded={(t) => setStepTips((list) => [t, ...(list ?? [])])}
                      onDeleted={(id) => setStepTips((list) => (list ?? []).filter((t) => t.id !== id))}
                    />
                  ) : null
                }
              />
            )}

            {/* Back / Next: a fixed bar at thumb height on phones, under the card on desktop. */}
            {!done && (
              <nav className="fixed inset-x-0 bottom-0 z-20 flex gap-3 border-t border-border bg-card/95 px-4 py-3 backdrop-blur lg:static lg:mt-5 lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
                <button
                  type="button"
                  className="btn-secondary px-6 py-3"
                  onClick={() => goTo(index - 1)}
                  disabled={index === 0}
                >
                  ← Back
                </button>
                <button type="button" className="btn-primary flex-1" onClick={() => goTo(index + 1)}>
                  {index === total - 1 ? "I'm done!" : "Next step →"}
                </button>
              </nav>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

function StepCard({
  step,
  index,
  total,
  ingredients,
  timer,
  onStartTimer,
  onPauseTimer,
  onResetTimer,
  tips,
}: {
  tips?: React.ReactNode;
  step: Step;
  index: number;
  total: number;
  ingredients: Ingredient[];
  timer: ReturnType<ReturnType<typeof useStepTimers>["get"]> | null;
  onStartTimer: () => void;
  onPauseTimer: () => void;
  onResetTimer: () => void;
}) {
  return (
    <article className="card flex motion-safe:animate-step-in flex-col gap-5 border-4 border-accent p-6">
      <div className="flex items-center gap-4">
        <MonoIllustration name={stepIllustration(step.instruction)} size={72} tint="bg-accent-soft" />
        <span className="rounded-full bg-accent px-3 py-1 text-sm font-bold text-accent-fg">
          Step {step.order} of {total}
        </span>
      </div>

      <p className="text-2xl leading-snug font-semibold text-balance">
        <TermText text={step.instruction} terms={step.terms ?? []} />
      </p>

      {ingredients.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Ingredients in this step">
          {ingredients.map((ing, i) => (
            <li
              key={ing.id}
              className="flex items-center gap-1.5 rounded-full border border-border bg-card py-1 pr-3 pl-1 text-sm font-semibold capitalize"
            >
              <Illustration name={ingredientIllustration(ing.name)} size={28} tint={tintFor(i + 1)} className="rounded-full" />
              {ing.name}
            </li>
          ))}
        </ul>
      )}

      {timer && <TimerControl timer={timer} onStart={onStartTimer} onPause={onPauseTimer} onReset={onResetTimer} />}

      {step.doneness_cue && (
        <Callout picture="magnifying-glass-tilted-left" label="It's ready when" className="bg-mint-soft">
          {step.doneness_cue}
        </Callout>
      )}
      {step.safety_note && (
        <Callout picture="thermometer" label="Stay safe" className="bg-sorbet-soft">
          {step.safety_note}
        </Callout>
      )}
      {step.equipment_swap && (
        <Callout picture="spoon" label="Don't have it?" className="bg-sky-soft">
          {step.equipment_swap}
        </Callout>
      )}
      {tips}
    </article>
  );
}

function Callout({
  picture,
  label,
  className,
  children,
}: {
  picture: MonoIllustrationName;
  label: string;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`flex items-start gap-3 rounded-2xl p-3 ${className}`}>
      <MonoIllustration name={picture} size={40} />
      <p className="pt-1.5">
        <span className="font-bold">{/[?!]$/.test(label) ? `${label} ` : `${label}: `}</span>
        {children}
      </p>
    </div>
  );
}

/** Adds this cook to the browser's cooking history (docs/decisions.md #23), once per visit to
    the finished screen; the backend also ignores a repeat of the same recipe within a few hours. */
function useRecordCook(recipeKey: string | null, servings: number): "saved" | "failed" | null {
  const [state, setState] = useState<"saved" | "failed" | null>(null);
  const recorded = useRef(false);
  useEffect(() => {
    if (!recipeKey || recorded.current) return;
    recorded.current = true;
    (async () => {
      try {
        await recordCook(recipeKey, servings);
        setState("saved");
      } catch {
        setState("failed"); // History is extra; the finished screen works without it.
      }
    })();
  }, [recipeKey, servings]);
  return state;
}

function FinishedCard({
  onRestart,
  backToPlan,
  recipeKey,
  title,
  servings,
  leftovers,
}: {
  onRestart: () => void;
  backToPlan: string;
  recipeKey: string | null;
  title: string;
  servings: number;
  leftovers: Leftovers | null | undefined;
}) {
  const history = useRecordCook(recipeKey, servings);
  return (
    <article className="card flex motion-safe:animate-step-in flex-col items-center gap-4 p-8 text-center">
      <MonoIllustration name="party-popper" size={96} tint="bg-accent-soft" />
      <h1 className="text-3xl font-extrabold tracking-tight">You cooked it!</h1>
      <p className="text-muted">Enjoy your meal.</p>
      {history === "saved" && (
        <p className="text-sm text-muted">
          Added to your{" "}
          <Link href="/history" className="font-semibold text-accent-ink underline underline-offset-4">
            cooking history
          </Link>
          .
        </p>
      )}
      {recipeKey && <StarRating recipeKey={recipeKey} />}
      <LeftoversCard leftovers={leftovers} />
      {/* Right after cooking is when people know whether they'd make it again. Pasted text has no key. */}
      {recipeKey && (
        <div className="w-full rounded-2xl bg-sorbet-soft px-4 py-4">
          <p className="font-bold">Want to make it again?</p>
          <FavoriteButton recipeKey={recipeKey} centered />
          <p className="mt-4 font-bold">Know someone who&apos;d like it?</p>
          <div className="mt-2">
            <ShareButton recipeKey={recipeKey} title={title} centered />
          </div>
        </div>
      )}
      <div className="flex flex-wrap justify-center gap-3">
        <button type="button" className="btn-secondary" onClick={onRestart}>
          See the steps again
        </button>
        <Link href={backToPlan} className="btn-secondary">
          Back to my plan
        </Link>
        <Link href="/new" className="btn-secondary">
          Try another video
        </Link>
      </div>
      {recipeKey && (
        <div className="mt-2 w-full border-t border-border pt-6">
          <RecipeComments recipeKey={recipeKey} canPost />
        </div>
      )}
    </article>
  );
}
