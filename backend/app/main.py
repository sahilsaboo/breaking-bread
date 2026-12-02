import os

from dotenv import load_dotenv

# Load backend/.env (API keys, settings) before anything reads the environment.
# Real environment variables, such as Render's, take precedence.
load_dotenv()

import logging  # noqa: E402

# Show the app's own INFO lines (per-call token usage, cache hits) next to uvicorn's.
logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"), format="%(levelname)s:     %(name)s: %(message)s")

from fastapi import APIRouter, FastAPI, HTTPException, Query  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402

from contextlib import asynccontextmanager  # noqa: E402

from app import comments, cookalong, favorites, groceries, history, ratings, scaling, search, step_tips, step_upgrade, store_check, week  # noqa: E402
from app.adapters.claude import ClaudeError  # noqa: E402
from app.jobs import store  # noqa: E402
from app.models import (  # noqa: E402
    Comment,
    CookAlong,
    CookEntry,
    CookAlongSeat,
    CookAlongUpdate,
    CreateRecipeRequest,
    DishOfTheWeek,
    Device,
    FavoriteState,
    GroceryList,
    GroceryUpdate,
    Job,
    JoinCookAlong,
    GroceryShare,
    GroceryStorePicks,
    ItemStoreChecks,
    MealPlan,
    MyRating,
    NewCook,
    NewGroceryExtra,
    NewCookAlong,
    NewComment,
    NewStepTip,
    PlanRequest,
    RatingRequest,
    Recipe,
    RecipeFilter,
    RecipeGroceriesRequest,
    RestoreRequest,
    ScaleStepsRequest,
    SearchResult,
    SharedRecipe,
    Step,
    StepTip,
    StoreHints,
    WeekPlan,
    WeekRequest,
)
from app.pipeline.extract import InvalidLinkError, validate_link  # noqa: E402
from app.pipeline.plan import UnknownIngredientError, build_plan  # noqa: E402

@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Rewrite shared recipes' old steps in the background (no-op once done, and in tests).
    step_upgrade.start_background_upgrade()
    yield


app = FastAPI(
    lifespan=lifespan,
    title="Breaking Bread API",
    description="Pasted TikTok/Reel link -> recipe -> grocery list, cost, macros, and guidance.",
    version="0.1.0",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
)

# Every route lives under /api so the paths match in local dev and production,
# where the frontend's domain forwards /api/* to this service.
router = APIRouter(prefix="/api")

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("CORS_ORIGINS", "http://localhost:3000").split(","),
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Content-Type"],
)


@router.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@router.post("/recipes", status_code=202)
def create_recipe(body: CreateRecipeRequest) -> Job:
    """Start extraction from a link or pasted text. Poll the returned job."""
    url = None
    if body.url:
        try:
            url = validate_link(body.url)
        except InvalidLinkError as e:
            raise HTTPException(status_code=422, detail=str(e)) from e
    return store.create_job(url=url, text=body.text)


@router.get("/jobs/{job_id}")
def get_job(job_id: str) -> Job:
    job = store.get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    return job


@router.get("/recipes/popular")
def popular_recipes(
    limit: int = 12, filters: list[RecipeFilter] = Query(default=[], alias="filter")
) -> list[SharedRecipe]:
    """Recipes anyone can open instantly, most saved first, for the landing
    page. Repeat `filter` to keep only recipes that fit every one (diet tags, or
    "quick" for about 30 minutes or less). Empty if the shared database is off."""
    return favorites.popular(max(1, min(limit, 50)), filters)


@router.get("/recipes/search")
def search_recipes(q: str = Query(min_length=2, max_length=200)) -> list[SearchResult]:
    """Shared recipes that fit a vibe ("cozy and cheap", "high protein, no oven"),
    best first, each with a one-line reason. Empty if the shared database is off."""
    return search.search(q)


@router.get("/recipes/dish-of-the-week")
def dish_of_the_week() -> DishOfTheWeek | None:
    """The best-rated recipe from ratings given since Monday (US Eastern), or null
    if nobody has rated anything this week or the shared database is off."""
    try:
        return ratings.dish_of_the_week()
    except favorites.FavoritesUnavailable:
        return None


@router.get("/recipes/shared/{key}")
def shared_recipe(key: str) -> SharedRecipe:
    """A shared recipe by video key (tiktok:<id>), for share links: open it by
    posting its `source_url` to /api/recipes, which loads instantly."""
    recipe = favorites.shared(key)
    if recipe is None:
        raise HTTPException(status_code=404, detail="We couldn't find that recipe. It may have been removed.")
    return recipe


@router.get("/recipes/{recipe_id}")
def get_recipe(recipe_id: str) -> Recipe:
    recipe = store.get_recipe(recipe_id)
    if recipe is None:
        raise HTTPException(status_code=404, detail="Recipe not found.")
    return recipe


@router.post("/recipes/{recipe_id}/plan")
def plan_recipe(recipe_id: str, body: PlanRequest) -> MealPlan:
    extraction = store.get_extraction(recipe_id)
    if extraction is None:
        raise HTTPException(status_code=404, detail="Recipe not found.")
    try:
        return build_plan(extraction, body.zip_code, body.owned_ingredient_ids, body.servings)
    except UnknownIngredientError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


@router.post("/recipes/{recipe_id}/steps")
def scaled_steps(recipe_id: str, body: ScaleStepsRequest) -> list[Step]:
    """Cook-mode steps with their amounts rewritten for `servings` (one Claude
    call per recipe and size, then cached). The video's own count returns the
    original steps."""
    extraction = store.get_extraction(recipe_id)
    if extraction is None:
        raise HTTPException(status_code=404, detail="Recipe not found.")
    try:
        return scaling.steps_for(extraction, recipe_id, body.servings)
    except ClaudeError as e:
        raise HTTPException(status_code=503, detail=str(e)) from e


@router.post("/week")
def plan_week(body: WeekRequest) -> WeekPlan:
    """Meal prep: one grocery list and cost for several shared recipes, each at
    its own servings. Call with no `owned` first to list the combined
    ingredients for the pantry check."""
    try:
        return week.build_week(body)
    except week.WeekError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


# --- Favorites (no accounts; docs/decisions.md #15) ---------------------------


def _favorites_call(fn, *args):
    try:
        return fn(*args)
    except (comments.Rejected, cookalong.Rejected, groceries.Rejected, step_tips.Rejected) as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    except favorites.NotFound as e:
        raise HTTPException(status_code=404, detail=str(e)) from e
    except favorites.FavoritesUnavailable as e:
        raise HTTPException(status_code=503, detail=str(e)) from e


# --- Recipe comments (docs/decisions.md #18) -----------------------------------


@router.get("/recipes/shared/{key}/comments")
def list_comments(key: str, device_id: str | None = None) -> list[Comment]:
    """Newest first (up to 50). Pass `device_id` to mark the caller's own as `mine`."""
    return _favorites_call(comments.list_comments, key, device_id)


@router.post("/devices/{device_id}/comments", status_code=201)
def add_comment(device_id: str, body: NewComment) -> Comment:
    """Screened before it's stored (app/moderation.py); 422 with a plain reason if it can't be posted."""
    return _favorites_call(comments.add, device_id, body)


@router.delete("/devices/{device_id}/comments/{comment_id}", status_code=204)
def delete_comment(device_id: str, comment_id: str) -> None:
    _favorites_call(comments.delete, device_id, comment_id)


# --- Step-by-step tips (docs/decisions.md #22) -----------------------------------


@router.get("/recipes/shared/{key}/step-tips")
def list_step_tips(key: str, steps_version: int, device_id: str | None = None) -> list[StepTip]:
    """Tips for this version of the recipe's steps, newest first; cook mode groups them by step.
    Pass `device_id` to mark the caller's own as `mine`."""
    return _favorites_call(step_tips.list_tips, key, steps_version, device_id)


@router.post("/devices/{device_id}/step-tips", status_code=201)
def add_step_tip(device_id: str, body: NewStepTip) -> StepTip:
    """Screened before it's stored (app/moderation.py); 422 with a plain reason if it can't be posted."""
    return _favorites_call(step_tips.add, device_id, body)


@router.delete("/devices/{device_id}/step-tips/{tip_id}", status_code=204)
def delete_step_tip(device_id: str, tip_id: str) -> None:
    _favorites_call(step_tips.delete, device_id, tip_id)


# --- Social cook-along (docs/decisions.md #20) ---------------------------------


@router.post("/cookalongs", status_code=201)
def start_cookalong(body: NewCookAlong) -> CookAlongSeat:
    """Start a room for a shared recipe; you're its first member. Share /c/<code>."""
    return _favorites_call(cookalong.create, body)


@router.get("/cookalongs/{code}")
def get_cookalong(code: str) -> CookAlong:
    return _favorites_call(cookalong.room, code)


@router.post("/cookalongs/{code}/members", status_code=201)
def join_cookalong(code: str, body: JoinCookAlong) -> CookAlongSeat:
    return _favorites_call(cookalong.join, code, body)


@router.patch("/cookalongs/{code}/members/{member_id}")
def update_cookalong_member(code: str, member_id: str, body: CookAlongUpdate) -> CookAlong:
    """Check in every few seconds; include `step`, `done`, or `reaction` when they change. Returns the room."""
    return _favorites_call(cookalong.touch, code, member_id, body)


@router.delete("/cookalongs/{code}/members/{member_id}", status_code=204)
def leave_cookalong(code: str, member_id: str) -> None:
    _favorites_call(cookalong.leave, code, member_id)


# --- Ratings (docs/decisions.md #21) -------------------------------------------


@router.put("/devices/{device_id}/ratings/{recipe_key}")
def rate_recipe(device_id: str, recipe_key: str, body: RatingRequest) -> MyRating:
    """Rate a recipe 1-5 stars after cooking it; rating again replaces the old one."""
    return _favorites_call(ratings.rate, device_id, recipe_key, body.stars)


@router.get("/devices/{device_id}/ratings/{recipe_key}")
def my_rating(device_id: str, recipe_key: str) -> MyRating:
    return _favorites_call(ratings.mine, device_id, recipe_key)


# --- Cooking history (docs/decisions.md #23) ------------------------------------


@router.post("/devices/{device_id}/cooks", status_code=201)
def record_cook(device_id: str, body: NewCook) -> CookEntry:
    """Record that this browser cooked a shared recipe (on "You cooked it!").
    Finishing the same recipe again within a few hours returns the earlier entry."""
    return _favorites_call(history.record, device_id, body)


@router.get("/devices/{device_id}/cooks")
def list_cooks(device_id: str) -> list[CookEntry]:
    """Dishes this browser cooked, newest first, with its star rating of each."""
    return _favorites_call(history.list_history, device_id)


@router.delete("/devices/{device_id}/cooks/{cook_id}", status_code=204)
def delete_cook(device_id: str, cook_id: str) -> None:
    _favorites_call(history.delete, device_id, cook_id)


# --- Groceries (docs/decisions.md #25) -------------------------------------------


@router.get("/devices/{device_id}/groceries")
def grocery_list(device_id: str) -> GroceryList:
    """This browser's shopping list: My week's groceries, recipes added on their own,
    and typed-in extras, with check-offs and approximate totals."""
    return _favorites_call(groceries.get_list, device_id)


@router.put("/devices/{device_id}/groceries/week")
def sync_week_groceries(device_id: str, body: WeekRequest) -> GroceryList:
    """Replace the list's My week items with this week's grocery list (same body as
    POST /week). Items still on it keep their check-offs."""
    return _favorites_call(groceries.sync_week, device_id, body)


@router.put("/devices/{device_id}/groceries/recipe")
def add_recipe_groceries(device_id: str, body: RecipeGroceriesRequest) -> GroceryList:
    """Add (or update) one recipe's grocery list, for what the user owns and the servings."""
    extraction = store.get_extraction(body.recipe_id)
    if extraction is None:
        raise HTTPException(status_code=404, detail="Recipe not found.")
    try:
        return _favorites_call(groceries.add_recipe, device_id, body, extraction)
    except UnknownIngredientError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


@router.delete("/devices/{device_id}/groceries/sources")
def clear_grocery_source(device_id: str, source: str = Query(min_length=1, max_length=200)) -> GroceryList:
    """Remove every item from one source: "week", "recipe:<key>", or "extra"."""
    return _favorites_call(groceries.clear_source, device_id, source)


@router.post("/devices/{device_id}/groceries/extras", status_code=201)
def add_grocery_extra(device_id: str, body: NewGroceryExtra) -> GroceryList:
    return _favorites_call(groceries.add_extra, device_id, body.name)


@router.patch("/devices/{device_id}/groceries/items/{item_id}")
def update_grocery_item(device_id: str, item_id: str, body: GroceryUpdate) -> GroceryList:
    """Check an item off (or back on), or set the store you'll buy it at."""
    return _favorites_call(groceries.update_item, device_id, item_id, body)


@router.delete("/devices/{device_id}/groceries/items/{item_id}")
def delete_grocery_item(device_id: str, item_id: str) -> GroceryList:
    return _favorites_call(groceries.delete_item, device_id, item_id)


@router.put("/devices/{device_id}/groceries/stores")
def set_grocery_stores(device_id: str, body: GroceryStorePicks) -> GroceryList:
    """Buy several items at one store in one go (docs/decisions.md #26): same as picking
    each, so items with the same names move too and the picks are remembered."""
    return _favorites_call(groceries.set_stores, device_id, body)


@router.delete("/devices/{device_id}/groceries/stores")
def forget_grocery_store(device_id: str, store: str = Query(min_length=1, max_length=40)) -> GroceryList:
    """Take this store off every item and stop offering it (docs/decisions.md #26)."""
    return _favorites_call(groceries.forget_store, device_id, store)


@router.post("/devices/{device_id}/groceries/share")
def share_groceries(device_id: str) -> GroceryShare:
    """This browser's share link for its list (made the first time; docs/decisions.md #28).
    Anyone with it can change the list. Every groceries route also takes "gl_<token>"
    as the list id, so the link works without the owner's device id."""
    return _favorites_call(groceries.share, device_id)


@router.delete("/devices/{device_id}/groceries/share", status_code=204)
def stop_sharing_groceries(device_id: str) -> None:
    """Turn the share link off; sharing again makes a new one."""
    _favorites_call(groceries.stop_sharing, device_id)


@router.get("/devices/{device_id}/groceries/store-hints")
def grocery_store_hints(device_id: str) -> StoreHints:
    """Estimates, not live stock (docs/decisions.md #27): items picked for a store that
    probably doesn't carry them, and for items with no store, a store already on the
    list that likely does. Can take a few seconds the first time an item is seen."""
    return _favorites_call(store_check.hints, device_id)


@router.get("/devices/{device_id}/groceries/items/{item_id}/stores")
def grocery_item_stores(device_id: str, item_id: str) -> ItemStoreChecks:
    """Whether each store in the picker likely carries this item (an estimate)."""
    return _favorites_call(store_check.item_stores, device_id, item_id)


@router.delete("/devices/{device_id}/groceries/checked")
def clear_checked_groceries(device_id: str) -> GroceryList:
    return _favorites_call(groceries.clear_checked, device_id)


@router.post("/devices", status_code=201)
def create_device() -> Device:
    """A new browser: a random id plus a sync code to restore it elsewhere."""
    return _favorites_call(favorites.create_device)


@router.post("/devices/restore")
def restore_device(body: RestoreRequest) -> Device:
    return _favorites_call(favorites.restore, body.sync_code)


@router.get("/devices/{device_id}/favorites")
def list_favorites(device_id: str) -> list[SharedRecipe]:
    return _favorites_call(favorites.list_favorites, device_id)


@router.get("/devices/{device_id}/favorites/{recipe_key}")
def favorite_state(device_id: str, recipe_key: str) -> FavoriteState:
    return _favorites_call(favorites.state, device_id, recipe_key)


@router.put("/devices/{device_id}/favorites/{recipe_key}")
def add_favorite(device_id: str, recipe_key: str) -> FavoriteState:
    return _favorites_call(favorites.set_favorite, device_id, recipe_key, True)


@router.delete("/devices/{device_id}/favorites/{recipe_key}")
def remove_favorite(device_id: str, recipe_key: str) -> FavoriteState:
    return _favorites_call(favorites.set_favorite, device_id, recipe_key, False)


app.include_router(router)

# Temporary: hosting spike for decision #13. Only exists when SPIKE_TOKEN is set.
if os.environ.get("SPIKE_TOKEN"):
    from app.spike_routes import router as spike_router

    app.include_router(spike_router)
