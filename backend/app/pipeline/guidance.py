"""Guidance step: beginner-friendly cooking steps for a structured recipe.

Every recipe's steps follow the four rules in docs/technical-spec.md:
term definitions, doneness cues and timers, food-safety callouts, and
equipment swaps for a basic student kitchen.
"""

import json

from pydantic import BaseModel, Field

from app.adapters import claude
from app.adapters.transcribe import Segment
from app.models import Recipe, Step, Term


class DraftTerm(BaseModel):
    term: str = Field(description="Cooking word exactly as it appears in the instruction")
    definition: str = Field(description="Plain-language meaning, one short sentence")


class DraftStep(BaseModel):
    instruction: str
    timer_seconds: int | None = Field(description="Seconds to time this step, or null if it isn't timed")
    doneness_cue: str | None = Field(description="What 'done' looks, smells, or feels like; null if not a cooking step")
    safety_note: str | None
    equipment_swap: str | None
    terms: list[DraftTerm]
    video_start_seconds: float | None = Field(description="When this step starts in the video, from the transcript times; null if unknown")
    video_end_seconds: float | None


class DraftGuidance(BaseModel):
    steps: list[DraftStep]


SYSTEM = """You write cooking steps for college students who have never cooked before.

Write the steps to make the recipe you're given, from the start (washing and prepping) to serving.
Follow how the video makes the dish; fill gaps the video skips, but use only the listed ingredients.

Keep every step to one task a beginner can read at a glance: two to four short sentences, at
most about 40 words in the instruction. Group quick actions of the same kind into one step when
together they fit ("Rinse the lime, jalapeño, and cilantro, then pat them dry. Rinse the avocado
too."), so the cook isn't tapping through one-line steps; split a task that won't fit. Most
recipes land around 8 to 18 steps. Start a new step when there's a wait or a temperature change.
Put what to watch for in doneness_cue, not in the instruction.
Don't write "if it's X..., if it's Y..." branches: use the form the video uses (or the most
common one), and mention the other in equipment_swap only if it changes what to do.

Every step:
- Plain words, short sentences, no assumed kitchen knowledge. Start with the verb ("Rinse...").
- Defines cooking jargon (deglaze, fold, al dente, simmer, ...) in `terms`. Each term must
  appear word for word in that step's instruction.
- If it cooks something: says what "done" looks, smells, or feels like (doneness_cue), and
  gives timer_seconds when the step takes a set time.
- Adds a safety_note for raw meat, poultry, eggs, or fish (safe internal temperatures in °F,
  washing hands and boards to avoid cross-contamination), hot oil, and sharp knives where it matters.
  The last step covers storing leftovers when the dish keeps.
- Assumes a basic student kitchen: one skillet, one pot, a sheet pan, a knife, a cutting board,
  and a microwave. If the recipe needs anything else (blender, stand mixer, air fryer, wok,
  colander, whisk, ...), give a workaround with the basic kit in equipment_swap.

Video timing: when a transcript with [start-end] times is given, set video_start_seconds and
video_end_seconds to the part of the video that shows each step. Leave them null for steps the
video doesn't show, and always null when there is no transcript."""


def _transcript_lines(segments: list[Segment]) -> str:
    return "\n".join(f"[{s.start:.1f}-{s.end:.1f}] {s.text}" for s in segments)


def build_prompt(recipe: Recipe, *, caption: str | None, segments: list[Segment] | None, pasted: str | None) -> str:
    recipe_json = json.dumps(
        {
            "title": recipe.title,
            "servings": recipe.servings.value,
            "ingredients": [
                {"name": i.name, "quantity": i.quantity, "unit": i.unit, "grams": i.grams} for i in recipe.ingredients
            ],
        },
        ensure_ascii=False,
    )
    parts = [f"<recipe>\n{recipe_json}\n</recipe>"]
    if caption:
        parts.append(f"<caption>\n{caption}\n</caption>")
    if segments:
        parts.append(f"<transcript>\n{_transcript_lines(segments)}\n</transcript>")
    if pasted:
        parts.append(f"<pasted_text>\n{pasted}\n</pasted_text>")
    return "\n\n".join(parts)


def write_steps(
    recipe: Recipe,
    *,
    caption: str | None = None,
    segments: list[Segment] | None = None,
    pasted: str | None = None,
    video_duration: float | None = None,
) -> list[Step]:
    draft = claude.ask(
        system=SYSTEM,
        prompt=build_prompt(recipe, caption=caption, segments=segments, pasted=pasted),
        output=DraftGuidance,
        effort="medium",
    )
    return to_steps(draft, has_timing=bool(segments), video_duration=video_duration)


def to_steps(draft: DraftGuidance, *, has_timing: bool, video_duration: float | None) -> list[Step]:
    steps = []
    for n, s in enumerate(draft.steps, start=1):
        start, end = (s.video_start_seconds, s.video_end_seconds) if has_timing else (None, None)
        # Drop timestamps that can't be right rather than send the video somewhere random.
        if start is not None and (start < 0 or (video_duration and start >= video_duration)):
            start, end = None, None
        if start is not None and end is not None and end <= start:
            end = None
        if end is not None and video_duration:
            end = min(end, video_duration)

        lower = s.instruction.lower()
        steps.append(
            Step(
                order=n,
                instruction=s.instruction.strip(),
                timer_seconds=s.timer_seconds if s.timer_seconds and s.timer_seconds > 0 else None,
                doneness_cue=s.doneness_cue or None,
                safety_note=s.safety_note or None,
                equipment_swap=s.equipment_swap or None,
                # The UI highlights terms by finding them in the instruction text.
                terms=[Term(term=t.term, definition=t.definition) for t in s.terms if t.term.lower() in lower],
                video_start_seconds=start,
                video_end_seconds=end if start is not None else None,
            )
        )
    return steps


# --- Rewriting old cached steps (app/step_upgrade.py) ------------------------


class DraftShortStep(BaseModel):
    from_step: int = Field(description="Number of the first original step this comes from (1-based)")
    to_step: int | None = Field(
        default=None, description="Number of the last original step merged into this one; null if it's from one step"
    )
    instruction: str
    timer_seconds: int | None
    doneness_cue: str | None
    safety_note: str | None
    equipment_swap: str | None
    terms: list[DraftTerm]


class DraftShortSteps(BaseModel):
    steps: list[DraftShortStep]


SHORTEN_SYSTEM = (
    SYSTEM.split("Video timing:")[0].strip()
    + """

You are given steps someone already wrote for this recipe, numbered. Regroup them to follow the
rules above, aiming for 8 to 18 steps in total (fewer for a very simple recipe):
- Combine neighboring steps that are part of the same task (all the rinsing, all the chopping,
  mixing a sauce, building the bowl) into one step, as long as it stays under about 40 words.
  Tighten the wording when you combine; don't just glue sentences together.
- Split any step that's longer than that.
- Keep a step boundary wherever there's a wait or a temperature change. Never combine two steps
  that each have a timer; a timed step can take in untimed neighbors.
- Keep every amount, temperature, timer, cue, safety note, and equipment swap, moved to the step
  it belongs to. Don't add, drop, or reorder cooking actions.
Set from_step to the first original step each new step comes from, and to_step to the last one
when you combined several."""
)


def shorten_steps(steps: list[Step]) -> list[Step]:
    """Rewrite old steps to the current rules without re-running extraction.

    A split step keeps the video clip of the step it came from; a merged step
    plays from the first merged step's start to the last one's end.
    """
    return shorten_steps_mapped(steps)[0]


def shorten_steps_mapped(steps: list[Step]) -> tuple[list[Step], list[tuple[int, int]]]:
    """Like shorten_steps, plus where each new step came from: for new step n,
    mapping[n - 1] is the (first, last) old step numbers, 1-based. Used to move
    step tips (app/step_tips.py) onto the rewritten steps."""
    if not steps:
        return steps, []
    old = [
        {
            "number": n,
            **s.model_dump(mode="json", exclude={"order", "video_start_seconds", "video_end_seconds"}),
        }
        for n, s in enumerate(steps, start=1)
    ]
    draft = claude.ask(
        system=SHORTEN_SYSTEM,
        prompt=f"<steps>\n{json.dumps(old, ensure_ascii=False)}\n</steps>",
        output=DraftShortSteps,
        effort="medium",
    )
    result = []
    mapping: list[tuple[int, int]] = []
    for n, s in enumerate(draft.steps, start=1):
        first, last = s.from_step, max(s.from_step, s.to_step or s.from_step)
        mapping.append((first, last))
        parents = steps[first - 1 : last] if 1 <= first and last <= len(steps) else []
        starts = [p.video_start_seconds for p in parents if p.video_start_seconds is not None]
        ends = [p.video_end_seconds for p in parents if p.video_end_seconds is not None]
        lower = s.instruction.lower()
        result.append(
            Step(
                order=n,
                instruction=s.instruction.strip(),
                timer_seconds=s.timer_seconds if s.timer_seconds and s.timer_seconds > 0 else None,
                doneness_cue=s.doneness_cue or None,
                safety_note=s.safety_note or None,
                equipment_swap=s.equipment_swap or None,
                terms=[Term(term=t.term, definition=t.definition) for t in s.terms if t.term.lower() in lower],
                video_start_seconds=starts[0] if starts else None,
                video_end_seconds=ends[-1] if starts and ends else None,
            )
        )
    return result, mapping


# --- Steps for a different serving count (portion scaling) -------------------


class DraftScaledStep(BaseModel):
    instruction: str
    timer_seconds: int | None
    doneness_cue: str | None
    safety_note: str | None
    equipment_swap: str | None


class DraftScaledSteps(BaseModel):
    steps: list[DraftScaledStep]


SCALE_SYSTEM = """You adjust cooking steps for a different number of servings, for beginner cooks.

You get the steps (written for the original servings) and the ingredient amounts for the new
servings. Rewrite each step so every amount matches the new servings: use the new ingredient
amounts, and scale any other amounts (water, a pinch, "half the sauce") the same way, in
kitchen-friendly numbers (½ cup, 1¼ teaspoons, 3 eggs; round eggs and whole items sensibly).
Where a bigger batch changes how to cook, say so in the step: cook meat in more batches so the
pan isn't crowded, use a bigger pot, or a little longer for a larger pot of liquid. Keep timers
unless the batch size really changes the time. Keep the same number of steps in the same order,
the same wording otherwise, and the same safety notes and doneness cues (temperatures don't change)."""


def scale_steps(recipe: Recipe, steps: list[Step], ingredients: list, servings: int) -> list[Step]:
    """The steps rewritten for `servings`, keeping each step's video clip and terms."""
    payload = {
        "original_servings": recipe.servings.value,
        "new_servings": servings,
        "new_ingredient_amounts": [
            {"name": i.name, "quantity": i.quantity, "unit": i.unit, "grams": i.grams} for i in ingredients
        ],
        "steps": [
            s.model_dump(mode="json", include={"instruction", "timer_seconds", "doneness_cue", "safety_note", "equipment_swap"})
            for s in steps
        ],
    }
    draft = claude.ask(
        system=SCALE_SYSTEM, prompt=json.dumps(payload, ensure_ascii=False), output=DraftScaledSteps, effort="low"
    )
    if len(draft.steps) != len(steps):
        # The video clips are matched step by step, so a different count can't be used.
        raise claude.ClaudeError("We couldn't adjust the steps for that many servings. The original steps are shown.")
    scaled = []
    for old, new in zip(steps, draft.steps):
        lower = new.instruction.lower()
        scaled.append(
            old.model_copy(
                update={
                    "instruction": new.instruction.strip(),
                    "timer_seconds": new.timer_seconds if new.timer_seconds and new.timer_seconds > 0 else None,
                    "doneness_cue": new.doneness_cue or None,
                    "safety_note": new.safety_note or None,
                    "equipment_swap": new.equipment_swap or None,
                    "terms": [t for t in old.terms if t.term.lower() in lower],
                }
            )
        )
    return scaled
