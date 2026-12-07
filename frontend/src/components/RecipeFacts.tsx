// Time, diet tags, and leftovers (GitHub issues #68, #54, #70). All three are
// estimates made once per recipe (backend app/pipeline/facts.py), so the UI
// always says "about" and points allergy readers at the ingredient list.
import type { DietTag, Leftovers, RecipeFilter } from "@/lib/api";

import { MonoIllustration } from "./Illustration";

export const DIET_LABELS: Record<DietTag, string> = {
  vegetarian: "Vegetarian",
  vegan: "Vegan",
  gluten_free: "Gluten-free",
  dairy_free: "Dairy-free",
  high_protein: "High protein",
};

const DIET_MEANINGS: Record<DietTag, string> = {
  vegetarian: "no meat, chicken, or fish",
  vegan: "no animal foods at all: no meat, fish, eggs, dairy, or honey",
  gluten_free: "no wheat, barley, or rye (so no regular pasta, bread, or soy sauce)",
  dairy_free: "no milk, butter, cheese, cream, or yogurt",
  high_protein: "at least 25 g of protein per serving",
};

export const FILTER_LABELS: Record<RecipeFilter, string> = { ...DIET_LABELS, quick: "30 min or less" };

/** "35 min", "1 hr", "1 hr 20 min". */
export function minutesLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
}

/** Time and diet tags as small text pills, for recipe cards. Nothing when there's neither. */
export function CardFacts({
  minutes,
  tags,
  className = "",
}: {
  minutes?: number | null;
  tags?: DietTag[] | null;
  className?: string;
}) {
  if (!minutes && !tags?.length) return null;
  return (
    <span className={`flex flex-wrap gap-1 ${className}`}>
      {minutes ? (
        <span className="rounded-full border border-border px-2 py-0.5 text-xs font-semibold text-muted">
          <span className="sr-only">About </span>~{minutesLabel(minutes)}
        </span>
      ) : null}
      {tags?.map((t) => (
        <span key={t} className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent-ink">
          {DIET_LABELS[t]}
        </span>
      ))}
    </span>
  );
}

/** What each tag means, and that they're estimates. */
export function DietLegend() {
  return (
    <details className="text-sm">
      <summary className="w-fit cursor-pointer font-semibold text-accent-ink underline underline-offset-4">
        What do the tags mean?
      </summary>
      <dl className="mt-2 grid gap-1 rounded-2xl bg-card p-3 sm:grid-cols-[auto_1fr] sm:gap-x-3">
        {(Object.keys(DIET_LABELS) as DietTag[]).map((t) => (
          <div key={t} className="contents">
            <dt className="font-bold">{DIET_LABELS[t]}</dt>
            <dd className="mb-1 text-muted sm:mb-0">{DIET_MEANINGS[t]}</dd>
          </div>
        ))}
        <div className="contents">
          <dt className="font-bold">Times</dt>
          <dd className="text-muted">start to finish for a first-timer, at the recipe&apos;s original servings</dd>
        </div>
      </dl>
      <p className="mt-2 text-muted">
        Tags and times are our best guess from the ingredients and steps. If you have an allergy, check every
        ingredient and label yourself.
      </p>
    </details>
  );
}

/** "About 45 min · 15 min hands-on" plus diet tags, under the plan page title. */
export function PlanFacts({
  totalMinutes,
  handsOnMinutes,
  tags,
}: {
  totalMinutes?: number | null;
  handsOnMinutes?: number | null;
  tags: DietTag[];
}) {
  if (!totalMinutes && tags.length === 0) return null;
  return (
    <div className="mt-3 flex flex-col gap-2">
      {totalMinutes ? (
        <p className="flex items-center gap-2 text-sm">
          <MonoIllustration name="timer-clock" size={28} />
          <span>
            <span className="font-bold">About {minutesLabel(totalMinutes)}</span>
            {handsOnMinutes && handsOnMinutes < totalMinutes ? ` · ${minutesLabel(handsOnMinutes)} hands-on` : ""}
            <span className="text-muted"> (our estimate)</span>
          </span>
        </p>
      ) : null}
      {tags.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <CardFacts tags={tags} />
          <DietLegend />
        </div>
      )}
    </div>
  );
}

/** How long leftovers keep and how to reheat them, on the "You cooked it!" screen. */
export function LeftoversCard({ leftovers }: { leftovers: Leftovers | null | undefined }) {
  const fridge = leftovers
    ? leftovers.fridge_days === 0
      ? "Best eaten right away. If you keep some, eat it within a day."
      : `Up to ${leftovers.fridge_days} ${leftovers.fridge_days === 1 ? "day" : "days"} in a sealed container.`
    : "Up to 3 to 4 days in a sealed container.";
  return (
    <section aria-labelledby="leftovers-heading" className="w-full rounded-2xl bg-sky-soft px-4 py-4 text-left">
      <h2 id="leftovers-heading" className="flex items-center gap-2 font-bold">
        <MonoIllustration name="takeout-box" size={32} />
        Leftovers
      </h2>
      <ul className="mt-3 flex flex-col gap-2 text-sm">
        <li>
          <span className="font-bold">Fridge: </span>
          {fridge} Put it away within 2 hours of cooking.
        </li>
        {leftovers && (
          <li>
            <span className="font-bold">Freezer: </span>
            {leftovers.freezer_months
              ? `Up to ${leftovers.freezer_months} ${leftovers.freezer_months === 1 ? "month" : "months"}. Thaw it in the fridge overnight.`
              : "Doesn't freeze well."}
          </li>
        )}
        <li>
          <span className="font-bold">Reheat: </span>
          {leftovers?.reheat ?? "Microwave it covered, stirring halfway, until steaming hot all the way through."}{" "}
          It should be steaming hot in the middle (165°F).
        </li>
        {leftovers?.tip && (
          <li>
            <span className="font-bold">Tip: </span>
            {leftovers.tip}
          </li>
        )}
      </ul>
      <p className="mt-3 text-xs text-muted">General food-safety guidance. When in doubt, throw it out.</p>
    </section>
  );
}
