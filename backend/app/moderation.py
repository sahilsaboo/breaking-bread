"""Screening for public recipe comments (docs/decisions.md #18), without an LLM.

Two layers, both local and instant:
- better-profanity's word list (also catches leetspeak like "sh1t").
- Rules for what a cooking tip never needs: links, emails, phone numbers,
  handles to follow, and spam patterns (shouting, repeated characters).

Word lists miss things and can't judge meaning; this keeps the obvious out.
Each check returns the plain-language reason shown to the person posting.
"""

import re

from better_profanity import profanity

profanity.load_censor_words()

MIN_LENGTH = 3
MAX_BODY = 500
MAX_NAME = 30

_URL = re.compile(r"(https?://|www\.|\b[a-z0-9-]+\.(com|net|org|io|co|ly|me|app|gg|xyz|link|shop)\b)", re.I)
_EMAIL = re.compile(r"\b[\w.+-]+@[\w-]+\.[\w.]+\b")
_PHONE = re.compile(r"(\+?\d[\s().-]*){9,}")
_HANDLE = re.compile(r"(^|\s)@\w{2,}")
_REPEAT = re.compile(r"(.)\1{5,}")


def check(text: str, *, field: str = "comment", max_length: int = MAX_BODY) -> str | None:
    """None if it's fine, else why it can't be posted."""
    t = text.strip()
    if field == "comment" and len(t) < MIN_LENGTH:
        return "Write a little more: what did you learn or change?"
    if len(t) > max_length:
        return f"Keep your {field} under {max_length} characters."
    if profanity.contains_profanity(t):
        return f"Please keep your {field} friendly: no swear words or insults."
    if _URL.search(t) or _EMAIL.search(t):
        return "Links and emails can't be posted. Describe your tip in words instead."
    if _PHONE.search(t):
        return "Phone numbers can't be posted."
    if _HANDLE.search(t):
        return "Social handles can't be posted."
    if _REPEAT.search(t):
        return f"That {field} looks like spam. Try writing it out normally."
    letters = [c for c in t if c.isalpha()]
    if len(letters) >= 20 and sum(c.isupper() for c in letters) / len(letters) > 0.7:
        return "Please don't write in all capitals."
    return None
