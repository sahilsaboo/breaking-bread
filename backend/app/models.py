"""Shared data contract for the whole pipeline.

These models mirror the schema in docs/technical-spec.md. The frontend's
TypeScript types are generated from the OpenAPI output of these models
(`npm run gen:api` in frontend/), so change them here first.
"""

from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, Field, computed_field, model_validator

from app.staples import is_staple

IngredientSource = Literal["caption", "transcript", "frames", "pasted", "inferred"]
PriceType = Literal["store price", "estimate"]


class Servings(BaseModel):
    value: int = Field(gt=0)
    estimated: bool


class Product(BaseModel):
    store_id: str
    store_name: str
    product_name: str
    package_size_grams: float = Field(gt=0)
    package_price: float = Field(ge=0)
    price_type: PriceType


class Ingredient(BaseModel):
    id: str
    name: str
    quantity: float | None = None
    unit: str | None = None
    grams: float | None = None
    estimated: bool
    source: IngredientSource
    confidence: float = Field(ge=0, le=1)
    owned: bool = False
    product: Product | None = None
    fdc_id: int | None = None

    @computed_field(description="A basic most kitchens already have (salt, pepper, oil), for the pantry's one-tap shortcut")
    @property
    def staple(self) -> bool:
        return is_staple(self.name)


class Term(BaseModel):
    term: str
    definition: str


class Step(BaseModel):
    order: int
    instruction: str
    timer_seconds: int | None = None
    doneness_cue: str | None = None
    safety_note: str | None = None
    equipment_swap: str | None = None
    terms: list[Term] = []
    # Where this step happens in the source video, so the UI can jump there.
    # None when unknown (pasted text, or no transcript timestamps).
    video_start_seconds: float | None = None
    video_end_seconds: float | None = None


class Costs(BaseModel):
    trip_total: float
    trip_used: float = Field(description="Part of trip_total this meal uses up")
    trip_leftover: float = Field(description="Part of trip_total left over for later meals")
    top_leftovers: list[str] = Field(
        default_factory=list, description="Names of the biggest leftovers by value (at most 3, each >= $0.50)"
    )
    per_meal: float
    currency: Literal["USD"] = "USD"
    approximate: Literal[True] = True


class Macros(BaseModel):
    calories: float
    protein_g: float
    carbs_g: float
    fat_g: float
    approximate: bool


# --- Time, diet tags, and leftovers (estimates; see app/pipeline/facts.py) ------

DietTag = Literal["vegetarian", "vegan", "gluten_free", "dairy_free", "high_protein"]
# Recipe card filters: the diet tags, plus "quick" (about 30 minutes or less in total).
RecipeFilter = Literal["vegetarian", "vegan", "gluten_free", "dairy_free", "high_protein", "quick"]
QUICK_MINUTES = 30


class Leftovers(BaseModel):
    fridge_days: int = Field(ge=0, le=4, description="Days it keeps in a sealed container in the fridge; 0 = eat it fresh")
    freezer_months: int | None = Field(default=None, ge=1, le=4, description="None when it doesn't freeze well")
    reheat: str = Field(description="How to reheat it, microwave first")
    tip: str | None = Field(default=None, description="One storage tip for this dish, if any")


class RecipeFacts(BaseModel):
    """Estimated once per recipe by one Claude call, stored with the recipe."""

    version: int
    total_minutes: int = Field(ge=1, description="Start of prep to food on the plate, for a beginner")
    hands_on_minutes: int = Field(ge=1, description="Part of total_minutes spent actively working")
    diet: list[DietTag] = Field(description="Diets from the ingredients (never high_protein, which comes from macros)")
    leftovers: Leftovers


class Recipe(BaseModel):
    """Output of extraction: what the reel says to cook."""

    id: str
    source_url: str | None
    title: str
    creator: str | None = None
    servings: Servings
    ingredients: list[Ingredient]


class GroceryItem(BaseModel):
    ingredient_id: str
    name: str
    product: Product
    packages: int = Field(gt=0, description="How many packages to buy")
    line_total: float = Field(description="packages x package_price")


class MealPlan(BaseModel):
    """Output of planning: the full results page for one recipe."""

    recipe_id: str
    source_url: str | None
    title: str
    zip_code: str | None = Field(description="None means average US prices (the user skipped the ZIP)")
    servings: Servings
    ingredients: list[Ingredient]
    grocery_list: list[GroceryItem]
    steps: list[Step]
    costs: Costs
    macros_per_serving: Macros
    original_servings: int = Field(description="How many servings the video makes, before any scaling")
    steps_version: int = Field(default=1, description="Which version of the steps these are; step tips are tied to it")
    steps_servings: int = Field(
        description="How many servings the step text's amounts are for; differs from servings.value until "
        "cook mode fetches scaled steps (POST /recipes/{id}/steps)"
    )
    recipe_key: str | None = Field(
        default=None, description="Shared-database key for favorites (tiktok:<id>); None for pasted text"
    )
    total_minutes: int | None = Field(
        default=None, description="Estimated minutes start to finish for the video's servings; None until estimated"
    )
    hands_on_minutes: int | None = Field(default=None, description="Estimated minutes of active work")
    diet_tags: list[DietTag] = Field(default=[], description="Estimated; high_protein means >= 25 g protein per serving")
    leftovers: Leftovers | None = Field(default=None, description="How long leftovers keep and how to reheat them")


# --- Shared recipes and favorites (docs/decisions.md #15) -------------------


class SharedRecipe(BaseModel):
    """A recipe in the shared database, for the Favorites and Popular lists.
    Open it by posting `source_url` to /api/recipes; it loads instantly."""

    key: str
    title: str
    creator: str | None = None
    source_url: str
    favorite_count: int
    thumbnail_url: str | None = Field(default=None, description="The video's cover picture, when stored")
    total_minutes: int | None = Field(default=None, description="Estimated minutes start to finish")
    diet_tags: list[DietTag] = Field(default=[], description="Estimated diet tags")


class SearchResult(SharedRecipe):
    """A shared recipe that matches a vibe search, with why it fits."""

    reason: str


class Device(BaseModel):
    device_id: str
    sync_code: str = Field(description="Two words, like CrispyBasil, that restore these favorites anywhere")


class RestoreRequest(BaseModel):
    sync_code: str = Field(max_length=60)


class FavoriteState(BaseModel):
    recipe_key: str
    favorited: bool
    favorite_count: int = Field(description="How many people saved this recipe")


# --- Jobs -----------------------------------------------------------------


class Stage(StrEnum):
    """Extraction stages, in the order they run."""

    metadata = "metadata"
    audio = "audio"
    frames = "frames"
    merge = "merge"


class JobStatus(StrEnum):
    running = "running"
    done = "done"
    failed = "failed"


class Job(BaseModel):
    job_id: str
    status: JobStatus
    stages: list[Stage] = Field(description="Stages this job plans to run, in order")
    stage: Stage | None = Field(description="Stage running now, or the one that failed")
    completed_stages: list[Stage]
    recipe_id: str | None = None
    error: str | None = None
    cached: bool = Field(
        default=False,
        description="Served from a saved copy with no extraction, so there's no progress worth showing",
    )


# --- Requests -------------------------------------------------------------


class CreateRecipeRequest(BaseModel):
    """Start extraction from a link, or from pasted caption/ingredient text."""

    url: str | None = None
    text: str | None = Field(default=None, max_length=20_000)

    @model_validator(mode="after")
    def exactly_one_input(self) -> "CreateRecipeRequest":
        if bool(self.url) == bool(self.text and self.text.strip()):
            raise ValueError("Provide either a link or pasted text, not both.")
        return self


MAX_SERVINGS = 24


class PlanRequest(BaseModel):
    zip_code: str | None = Field(
        default=None, pattern=r"^\d{5}$", description="None when the user skips it: average US prices"
    )
    owned_ingredient_ids: list[str] = []
    servings: int | None = Field(
        default=None, ge=1, le=MAX_SERVINGS, description="Scale the recipe to this many servings; None keeps the video's"
    )


class ScaleStepsRequest(BaseModel):
    servings: int = Field(ge=1, le=MAX_SERVINGS)


# --- Meal prep: several recipes, one grocery list (docs/decisions.md #17) ------


MAX_WEEK_RECIPES = 10


class WeekRecipeRequest(BaseModel):
    key: str = Field(description="Shared recipe key, e.g. tiktok:<id>")
    servings: int | None = Field(default=None, ge=1, le=MAX_SERVINGS)


class WeekRequest(BaseModel):
    zip_code: str | None = Field(
        default=None, pattern=r"^\d{5}$", description="None when the user skips it: average US prices"
    )
    recipes: list[WeekRecipeRequest] = Field(min_length=1, max_length=MAX_WEEK_RECIPES)
    owned: list[str] = Field(default=[], description="WeekIngredient ids the user already has")


class WeekRecipe(BaseModel):
    key: str
    title: str
    source_url: str
    servings: int
    per_meal: float = Field(description="Approximate cost of one serving")


class WeekIngredient(BaseModel):
    id: str = Field(description="Same ingredient across recipes shares one id")
    name: str
    recipes: list[str] = Field(description="Titles of the recipes that use it")
    staple: bool
    owned: bool


class WeekGroceryItem(BaseModel):
    ingredient_id: str
    name: str
    product: Product
    packages: int = Field(gt=0)
    line_total: float
    recipes: list[str]


class WeekPlan(BaseModel):
    zip_code: str | None = Field(description="None means average US prices (the user skipped the ZIP)")
    recipes: list[WeekRecipe]
    ingredients: list[WeekIngredient]
    grocery_list: list[WeekGroceryItem]
    costs: Costs = Field(description="Trip for the whole week; per_meal is the average per serving")
    total_servings: int
    missing: list[str] = Field(default=[], description="Keys that couldn't be found (removed or never shared)")


# --- Recipe comments (docs/decisions.md #18) -----------------------------------


class Comment(BaseModel):
    id: str
    name: str | None = Field(default=None, description="Optional first name or nickname")
    body: str
    created_at: str
    mine: bool = Field(default=False, description="Posted from the device that asked, so it can delete it")


class NewComment(BaseModel):
    recipe_key: str
    name: str | None = Field(default=None, max_length=30)
    body: str = Field(min_length=1, max_length=500)


# --- Social cook-along (docs/decisions.md #20) ---------------------------------

Reaction = Literal["done", "help", "nice"]


class CookAlongMember(BaseModel):
    id: str
    name: str
    reaction: Reaction | None = Field(default=None, description="Only while recent (the last minute)")
    reaction_at: str | None = None
    online: bool = Field(description="Checked in within the last 30 seconds")


class CookAlong(BaseModel):
    code: str = Field(description="6-character room code, shared as /c/<code>")
    recipe_key: str
    title: str
    source_url: str
    servings: int | None
    step: int = Field(description="The shared screen's step, 1-based; one past the last step means finished")
    step_updated_at: str = Field(description="Changes whenever anyone moves the step; compare to know when to follow")
    step_updated_by: str | None = Field(default=None, description="Name of whoever moved it last")
    expires_at: str
    members: list[CookAlongMember]


class NewCookAlong(BaseModel):
    recipe_key: str
    servings: int | None = Field(default=None, ge=1, le=MAX_SERVINGS)
    name: str = Field(min_length=1, max_length=30)


class JoinCookAlong(BaseModel):
    name: str = Field(min_length=1, max_length=30)


class CookAlongSeat(BaseModel):
    """What joining returns: the room, and which member is you (keep `member_id`)."""

    room: CookAlong
    member_id: str


class CookAlongUpdate(BaseModel):
    step: int | None = Field(default=None, ge=1, le=201, description="Move everyone's screen to this step")
    reaction: Reaction | None = None


# --- Ratings and Dish of the week (docs/decisions.md #21) -----------------------


class RatingRequest(BaseModel):
    stars: int = Field(ge=1, le=5)


class MyRating(BaseModel):
    recipe_key: str
    stars: int | None = Field(description="This browser's rating, or null if it hasn't rated the recipe")


class DishOfTheWeek(BaseModel):
    recipe: SharedRecipe
    average: float = Field(description="Average stars from ratings given this week, 1 decimal")
    ratings: int = Field(description="How many ratings it got this week")
    week_start: str = Field(description="Monday 00:00 US Eastern, ISO 8601")


# --- Step-by-step tips (docs/decisions.md #22) -----------------------------------


class StepTip(BaseModel):
    id: str
    step: int = Field(description="1-based step this tip is for")
    name: str | None = None
    body: str
    created_at: str
    mine: bool = Field(default=False, description="Posted from the device that asked, so it can delete it")


class NewStepTip(BaseModel):
    recipe_key: str
    steps_version: int = Field(ge=1, description="The plan's steps_version, so the tip stays on the right step")
    step: int = Field(ge=1, le=200)
    name: str | None = Field(default=None, max_length=30)
    body: str = Field(min_length=1, max_length=200)


# --- Cooking history (docs/decisions.md #23) -------------------------------------


class NewCook(BaseModel):
    recipe_key: str
    servings: int | None = Field(default=None, ge=1, le=MAX_SERVINGS, description="How many servings they cooked")


class CookEntry(BaseModel):
    id: str
    recipe: SharedRecipe
    cooked_at: str
    servings: int | None = None
    stars: int | None = Field(default=None, description="This browser's rating of the recipe, if any")


# --- Groceries: a shopping list per browser (docs/decisions.md #25) ---------------


class GroceryEntry(BaseModel):
    id: str
    source: str = Field(description='"week" (kept in step with My week), "recipe:<key or id>", or "extra" (typed in)')
    source_title: str | None = Field(default=None, description="Recipe title for recipe items; None for the week and extras")
    name: str
    product: Product | None = Field(default=None, description="What to buy and its price source; None for extras")
    packages: int | None = None
    line_total: float | None = Field(default=None, description="Approximate; None for extras")
    recipes: list[str] = Field(default=[], description="Recipes in the week that use it")
    checked: bool = False
    store: str | None = Field(default=None, description="Store the user picked to buy it at (docs/decisions.md #26)")


class GroceryList(BaseModel):
    items: list[GroceryEntry] = Field(description="Grouped by source (week, then recipes, then extras), in the order added")
    total: float = Field(description="Approximate cost of every priced item")
    remaining: float = Field(description="Approximate cost of priced items not checked off yet")
    stores: list[str] = Field(
        default=[], description="Stores to offer when picking one: the suggested ones, then the user's own A to Z"
    )
    own_stores: list[str] = Field(default=[], description="The stores in `stores` the user added (they can forget these)")
    approximate: Literal[True] = True


StoreCarries = Literal["likely", "unlikely", "unsure"]


class StoreCheck(BaseModel):
    """Whether a store likely carries an item: Claude's estimate, not live stock (docs/decisions.md #27)."""

    store: str
    carries: StoreCarries
    note: str | None = Field(default=None, description="A few words on why, when it's unlikely")


class ItemStoreChecks(BaseModel):
    item_id: str
    checks: list[StoreCheck] = Field(description="One per store offered in the picker, in the picker's order")
    approximate: Literal[True] = True


class StoreHint(BaseModel):
    item_id: str
    suggested_store: str | None = Field(
        default=None, description="For an item with no store: a store already on the list that likely carries it"
    )
    unlikely: bool = Field(default=False, description="For an item with a store: that store probably doesn't carry it")
    note: str | None = Field(default=None, description="Why it's unlikely, in a few words, when known")


class StoreHints(BaseModel):
    hints: list[StoreHint] = Field(description="Only items that have something to show")
    approximate: Literal[True] = True


class RecipeGroceriesRequest(BaseModel):
    recipe_id: str
    owned_ingredient_ids: list[str] = []
    servings: int | None = Field(default=None, ge=1, le=MAX_SERVINGS)


class NewGroceryExtra(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class GroceryShare(BaseModel):
    token: str
    path: str = Field(description='Where the link opens, like "/g/<token>". The API takes "gl_<token>" as the list id')


class GroceryStorePicks(BaseModel):
    item_ids: list[str] = Field(min_length=1, max_length=300)
    store: str | None = Field(
        max_length=40, description="Buy these items (and others with their names) here, remembered; null takes them off any store"
    )


class GroceryUpdate(BaseModel):
    checked: bool | None = None
    store: str | None = Field(
        default=None,
        max_length=40,
        description="Buy it at this store. Applies to every item with the same name and is remembered for next time",
    )
    clear_store: bool = Field(default=False, description="Take the item (and others with its name) off any store")
