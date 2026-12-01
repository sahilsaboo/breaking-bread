"""Recipe facts: how long it takes, which diets it fits, and how to keep leftovers.

One low-effort Claude call per recipe (GitHub issues #68, #70, #54), made after
the steps are written because the steps are the best evidence for time and
method. Everything here is an estimate and the UI says so:

- Time: total and hands-on minutes for a beginner, for the video's serving count.
- Diet: vegetarian, vegan, gluten-free, dairy-free. Claude is told to be strict, and
  a keyword check on the ingredient names can only remove a tag, never add one, so
  a missed "soy sauce" or "butter" doesn't slip through. "High protein" isn't asked
  of Claude: it's a rule on the macros (`diet_tags`).
- Leftovers: fridge days and freezer months, clamped to conservative USDA FSIS
  limits (cooked leftovers 3-4 days in the fridge; best within a few months
  frozen). The fixed safety lines (fridge within 2 hours, reheat to 165°F) are in
  the UI, not here.

Bump FACTS_VERSION when the prompt or rules change: the backend refills shared
recipes on startup (app/facts_backfill.py).
"""

import json
import logging
import math
import re

from pydantic import BaseModel, Field

from app.adapters import claude
from app.models import DietTag, Leftovers, Macros, Recipe, RecipeFacts, Step

log = logging.getLogger(__name__)

# 1: first version; 2: cheese (parmesan, pesto) counts as vegetarian.
FACTS_VERSION = 2
HIGH_PROTEIN_GRAMS = 25  # per serving


class DraftFacts(BaseModel):
    total_minutes: int = Field(description="Minutes from starting prep to food on the plate, for a beginner")
    hands_on_minutes: int = Field(description="Minutes of that spent actively working, not waiting")
    vegetarian: bool
    vegan: bool
    gluten_free: bool
    dairy_free: bool
    fridge_days: int = Field(description="Days leftovers keep in a sealed container in the fridge; 0 = eat it fresh")
    freezes_well: bool
    freezer_months: int = Field(description="Months it's best within in the freezer (ignored if it doesn't freeze well)")
    reheat: str = Field(description="One or two short sentences, microwave first")
    storage_tip: str | None = Field(default=None, description="One short sentence specific to this dish, or null")


SYSTEM = """You add three facts to a recipe for college students who are new to cooking: how long
it takes, which diets it fits, and how to store and reheat leftovers. Plain words, no kitchen jargon.

Time (for the recipe as written)
- total_minutes: from starting prep to food on the plate, for a beginner reading each step
  (slower than the video). Count chopping, measuring, preheating, marinating and resting the
  steps mention, and every timer.
- hands_on_minutes: the part of that time spent actively working (chopping, stirring, flipping),
  not waiting on an oven, a simmer, or a timer.

Diets: be strict. Say true only when every ingredient clearly fits; when unsure, say false.
- vegetarian: no meat, poultry, fish, or seafood, including broth, fish sauce, oyster sauce,
  gelatin, and lard. Cheese counts as vegetarian, including parmesan and pesto (ignore rennet).
- vegan: vegetarian, and also no eggs, dairy, honey, or regular mayo.
- gluten_free: no wheat, barley, or rye, or anything made from them: flour, bread, breadcrumbs,
  pasta, most noodles, regular soy sauce, beer, flour tortillas. A gluten-free version only
  counts if the recipe says so.
- dairy_free: no milk, butter, cheese, cream, yogurt, or ghee. Plant milks are fine.

Leftovers: follow USDA food-safety guidance and stay on the safe side.
- fridge_days: most cooked leftovers keep 3 to 4 days in a sealed container. Use 1 or 2 for
  dishes that spoil or go soggy fast (dressed salads, fried food, raw fish). Use 0 if it
  should be eaten right away. Never more than 4.
- freezes_well and freezer_months: whether it freezes and reheats well (soups, stews,
  curries, chili, casseroles, cooked meat and rice usually do; salads, fried food, and dishes
  with mayo, avocado, or raw vegetables don't). Months it's best within: 2 to 4.
- reheat: one or two short sentences a beginner can follow, assuming a microwave first
  (covered, stir halfway, until steaming hot all the way through). Mention a pan, oven, or
  air fryer only if the microwave would ruin it (crispy food), and say how.
- storage_tip: one short sentence when something specific helps (store the sauce and noodles
  apart, add fresh toppings after reheating). Otherwise null."""


def _prompt(recipe: Recipe, steps: list[Step]) -> str:
    ingredients = [
        " ".join(str(p) for p in (i.quantity, i.unit, i.name) if p is not None) for i in recipe.ingredients
    ]
    step_list = [
        {"step": s.order, "instruction": s.instruction, **({"timer_minutes": round(s.timer_seconds / 60, 1)} if s.timer_seconds else {})}
        for s in steps
    ]
    return (
        f"<title>{recipe.title}</title>\n<servings>{recipe.servings.value}</servings>\n"
        f"<ingredients>\n{json.dumps(ingredients, ensure_ascii=False)}\n</ingredients>\n"
        f"<steps>\n{json.dumps(step_list, ensure_ascii=False)}\n</steps>"
    )


# --- Keyword checks that can only remove a diet tag -------------------------------
# Phrases taken out of an ingredient name before checking, so "peanut butter" isn't
# dairy and "rice noodles" aren't wheat.
_SAFE_PHRASES = [
    "coconut milk", "coconut cream", "almond milk", "oat milk", "soy milk", "rice milk", "cashew milk",
    "peanut butter", "almond butter", "cashew butter", "sunflower butter", "nut butter", "apple butter",
    "cocoa butter", "butter beans", "butter lettuce", "butternut", "cream of tartar", "vegan", "dairy-free", "dairy free",
    "plant-based", "plant based", "gluten-free", "gluten free", "rice noodle", "glass noodle",
    "rice flour", "almond flour", "coconut flour", "corn tortilla", "tamari", "eggplant",
    "cornflour", "corn flour", "buckwheat", "vegetable broth", "veggie broth", "vegetable stock",
]
_MEAT = (
    r"chicken|beef|pork|bacon|ham|sausages?|turkey|lamb|steak|veal|duck|mince|meatballs?|pepperoni|salami|"
    r"chorizo|prosciutto|pancetta|lard|gelatin|fish|salmon|tuna|cod|tilapia|shrimps?|prawns?|crab|lobster|"
    r"scallops?|clams?|mussels?|anchov(?:y|ies)|sardines?|oyster sauce|fish sauce|bone broth|dashi|bonito"
)
_DAIRY = (
    r"milk|butter|cheese|cheddar|mozzarella|parmesan|parmigiano|feta|ricotta|mascarpone|halloumi|paneer|"
    r"cream|yogh?urt|ghee|whey|buttermilk|creme fraiche|crème fraîche"
)
_OTHER_ANIMAL = r"eggs?|egg yolks?|honey|mayo|mayonnaise"
_GLUTEN = (
    r"flour|bread|breadcrumbs?|panko|pasta|spaghetti|penne|linguine|fettuccine|macaroni|lasagna|orzo|"
    r"couscous|noodles?|ramen|udon|soba|wheat|barley|rye|seitan|tortillas?|wraps?|pita|naan|buns?|bagels?|"
    r"croutons?|crackers?|biscuits?|beer|soy sauce|hoisin|teriyaki|dumpling wrappers?|wonton|gnocchi"
)


def _mentions(names: list[str], pattern: str) -> bool:
    regex = re.compile(rf"\b(?:{pattern})\b")
    for name in names:
        text = name.lower()
        for phrase in _SAFE_PHRASES:
            text = text.replace(phrase, " ")
        if regex.search(text):
            return True
    return False


def _diet(draft: DraftFacts, recipe: Recipe) -> list[DietTag]:
    names = [i.name for i in recipe.ingredients]
    has_meat = _mentions(names, _MEAT)
    has_dairy = _mentions(names, _DAIRY)
    vegetarian = draft.vegetarian and not has_meat
    vegan = draft.vegan and vegetarian and not has_dairy and not _mentions(names, _OTHER_ANIMAL)
    tags: list[DietTag] = []
    if vegetarian:
        tags.append("vegetarian")
    if vegan:
        tags.append("vegan")
    if draft.gluten_free and not _mentions(names, _GLUTEN):
        tags.append("gluten_free")
    if (draft.dairy_free or vegan) and not has_dairy:
        tags.append("dairy_free")
    return tags


def to_facts(draft: DraftFacts, recipe: Recipe, steps: list[Step]) -> RecipeFacts:
    timed = math.ceil(sum(s.timer_seconds or 0 for s in steps) / 60)
    # Never less than the timers alone; rounded to 5 minutes since it's a rough guess.
    total = max(draft.total_minutes, timed, 5)
    total = max(5, round(total / 5) * 5)
    hands_on = min(max(draft.hands_on_minutes, 1), total)
    return RecipeFacts(
        version=FACTS_VERSION,
        total_minutes=total,
        hands_on_minutes=hands_on,
        diet=_diet(draft, recipe),
        leftovers=Leftovers(
            fridge_days=min(max(draft.fridge_days, 0), 4),
            freezer_months=min(max(draft.freezer_months, 1), 4) if draft.freezes_well else None,
            reheat=draft.reheat.strip(),
            tip=(draft.storage_tip or "").strip() or None,
        ),
    )


def write_facts(recipe: Recipe, steps: list[Step]) -> RecipeFacts:
    draft = claude.ask(
        system=SYSTEM, prompt=_prompt(recipe, steps), output=DraftFacts, effort="low", max_tokens=2000
    )
    return to_facts(draft, recipe, steps)


def try_write_facts(recipe: Recipe, steps: list[Step]) -> RecipeFacts | None:
    """Facts are extra: a failed call leaves them out (filled in later) instead of failing the recipe."""
    try:
        return write_facts(recipe, steps)
    except claude.ClaudeError as e:
        log.warning("Recipe facts failed for %r: %s", recipe.title, e)
        return None


def needs_facts(facts: RecipeFacts | dict | None) -> bool:
    if facts is None:
        return True
    version = facts.version if isinstance(facts, RecipeFacts) else facts.get("version", 0)
    return version < FACTS_VERSION


# --- Read side: tags and times for pages and cards ---------------------------------


def high_protein(macros_total: Macros | dict | None, servings: int | None) -> bool:
    if not macros_total or not servings:
        return False
    protein = macros_total.protein_g if isinstance(macros_total, Macros) else macros_total.get("protein_g") or 0
    return protein / servings >= HIGH_PROTEIN_GRAMS


def diet_tags(facts: RecipeFacts | None, macros_total: Macros | dict | None, servings: int | None) -> list[DietTag]:
    tags: list[DietTag] = list(facts.diet) if facts else []
    if high_protein(macros_total, servings):
        tags.append("high_protein")
    return tags


def card_fields(row: dict) -> dict:
    """`total_minutes` and `diet_tags` for a recipe card, from the stored recipe's
    `facts`, `macros`, and `servings` (selected out of its data JSON)."""
    facts = None
    if raw := row.get("facts"):
        try:
            facts = RecipeFacts.model_validate(raw)
        except ValueError:
            facts = None
    servings = (row.get("servings") or {}).get("value")
    return {
        "total_minutes": facts.total_minutes if facts else None,
        "diet_tags": diet_tags(facts, row.get("macros"), servings),
    }
