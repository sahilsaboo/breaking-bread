"""Pantry staples: basics most kitchens already have (salt, pepper, oil).

The pantry screen offers one tap to check them all off. Matching is by name and
errs on the side of leaving things out: "pepper" alone counts, "bell pepper"
doesn't.
"""

import re

# Whole-word phrases matched anywhere in the lowercased name.
_PHRASES = [
    r"salt",
    r"black pepper",
    r"ground pepper",
    r"pepper ?corns?",
    r"(olive|vegetable|canola|cooking|neutral|avocado) oil",
    r"(cooking|oil) spray",
    r"water",
    r"(white |granulated )?sugar",
    r"(all[- ]purpose )?flour",
]
_STAPLE = re.compile(r"\b(" + "|".join(_PHRASES) + r")\b")
# Names that contain a staple word but aren't the staple.
_NOT_STAPLE = re.compile(r"\b(coconut water|sugar snap|brown sugar|salted|unsalted|garlic salt|celery salt|almond flour|coconut flour)\b")


def is_staple(name: str) -> bool:
    n = name.lower().strip()
    if n == "pepper":
        return True
    return bool(_STAPLE.search(n)) and not _NOT_STAPLE.search(n)
