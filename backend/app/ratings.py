"""Star ratings after cooking, and the Dish of the week (docs/decisions.md #21).

People rate a recipe 1-5 stars on the "You cooked it!" screen. One rating per
browser (its favorites device id) per recipe; rating again replaces it and
counts as given now. The Dish of the week is the best-rated recipe among
ratings given since Monday 00:00 US Eastern, any recipe old or new.

Ranking uses a smoothed average, (sum + PRIOR_WEIGHT * PRIOR) / (count +
PRIOR_WEIGHT), so one 5-star rating can't beat several 4.8s; the card shows
the plain average. Ties go to more ratings, then the most recent.
"""

from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from app import favorites
from app.models import DishOfTheWeek, MyRating

EASTERN = ZoneInfo("America/New_York")
PRIOR = 3.5
PRIOR_WEIGHT = 2


def week_start(now: datetime | None = None) -> datetime:
    """Monday 00:00 US Eastern of the current week, as an aware datetime."""
    local = (now or datetime.now(EASTERN)).astimezone(EASTERN)
    monday = local.date() - timedelta(days=local.weekday())
    return datetime.combine(monday, time(0, 0), tzinfo=EASTERN)


def rate(device_id: str, recipe_key: str, stars: int) -> MyRating:
    device_id = favorites._require_device(device_id)
    if not favorites._call("GET", "recipes", params={"key": f"eq.{recipe_key}", "select": "key"}):
        raise favorites.NotFound("We couldn't find that recipe.")
    now = datetime.now(EASTERN).isoformat()
    favorites._call(
        "POST",
        "ratings",
        json={"device_id": device_id, "recipe_key": recipe_key, "stars": stars, "updated_at": now},
        prefer="resolution=merge-duplicates,return=minimal",
    )
    return MyRating(recipe_key=recipe_key, stars=stars)


def mine(device_id: str, recipe_key: str) -> MyRating:
    device_id = favorites._require_device(device_id)
    rows = favorites._call(
        "GET",
        "ratings",
        params={"device_id": f"eq.{device_id}", "recipe_key": f"eq.{recipe_key}", "select": "stars"},
    )
    return MyRating(recipe_key=recipe_key, stars=rows[0]["stars"] if rows else None)


def dish_of_the_week(now: datetime | None = None) -> DishOfTheWeek | None:
    start = week_start(now)
    rows = favorites._call(
        "GET",
        "ratings",
        params={"updated_at": f"gte.{start.isoformat()}", "select": "recipe_key,stars,updated_at"},
    ) or []
    totals: dict[str, list] = {}  # key -> [sum, count, latest]
    for r in rows:
        t = totals.setdefault(r["recipe_key"], [0, 0, ""])
        t[0] += r["stars"]
        t[1] += 1
        t[2] = max(t[2], r["updated_at"])
    if not totals:
        return None

    def score(item):
        key, (total, count, latest) = item
        return ((total + PRIOR_WEIGHT * PRIOR) / (count + PRIOR_WEIGHT), count, latest)

    for key, (total, count, _) in sorted(totals.items(), key=score, reverse=True):
        found = favorites.recipes_by_keys([key])
        if found:  # skip a recipe removed since it was rated
            return DishOfTheWeek(
                recipe=found[0], average=round(total / count, 1), ratings=count, week_start=start.isoformat()
            )
    return None
