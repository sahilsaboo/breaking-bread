"""Supabase's REST API (PostgREST), for the shared database (docs/decisions.md #15).

Plain HTTP instead of the supabase SDK, to stay small on the 512 MB host.
Only the backend uses this, with the project's secret key; the schema is in
supabase/migrations/. Unset SUPABASE_URL or SUPABASE_SECRET_KEY turns the
shared database off: recipes fall back to the local SQLite cache and
favorites report that they aren't available.
"""

import os
from typing import Any

import httpx2

TIMEOUT = httpx2.Timeout(10.0)
# One client for every call, so requests reuse an open connection instead of a
# new DNS lookup and TLS handshake each time (several calls per page load).
# Connections idle up to a minute stay open for the next page.
_client: httpx2.Client | None = None


def _http() -> httpx2.Client:
    global _client
    if _client is None:
        _client = httpx2.Client(
            timeout=TIMEOUT,
            limits=httpx2.Limits(max_connections=20, max_keepalive_connections=10, keepalive_expiry=60.0),
        )
    return _client


class SupabaseError(Exception):
    def __init__(self, message: str, status: int | None = None, body: str = ""):
        super().__init__(message)
        self.status = status
        self.body = body


def configured() -> bool:
    return bool(os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SECRET_KEY"))


def _headers(prefer: str | None = None) -> dict[str, str]:
    key = os.environ["SUPABASE_SECRET_KEY"]
    headers = {"apikey": key, "Content-Type": "application/json"}
    # Legacy service_role keys are JWTs and also go in Authorization; new
    # sb_secret_ keys only go in apikey.
    if key.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {key}"
    if prefer:
        headers["Prefer"] = prefer
    return headers


def request(
    method: str,
    table: str,
    *,
    params: dict[str, str] | None = None,
    json: Any = None,
    prefer: str | None = None,
) -> Any:
    """One PostgREST call. Returns the parsed JSON body, or None when empty."""
    url = f"{os.environ['SUPABASE_URL'].rstrip('/')}/rest/v1/{table}"
    try:
        r = _http().request(method, url, params=params, json=json, headers=_headers(prefer))
    except httpx2.HTTPError as e:
        raise SupabaseError(f"{method} {table}: {e}") from e
    if r.status_code >= 400:
        raise SupabaseError(f"{method} {table}: {r.status_code} {r.text[:300]}", r.status_code, r.text)
    return r.json() if r.content else None


def upload(bucket: str, path: str, data: bytes, content_type: str) -> str:
    """Put a file in Supabase Storage (replacing any old one) and return its public URL."""
    base = os.environ["SUPABASE_URL"].rstrip("/")
    headers = {k: v for k, v in _headers().items() if k != "Content-Type"}
    headers.update({"Content-Type": content_type, "x-upsert": "true", "Cache-Control": "max-age=604800"})
    try:
        r = httpx2.post(f"{base}/storage/v1/object/{bucket}/{path}", content=data, headers=headers, timeout=TIMEOUT)
    except httpx2.HTTPError as e:
        raise SupabaseError(f"upload {bucket}/{path}: {e}") from e
    if r.status_code >= 400:
        raise SupabaseError(f"upload {bucket}/{path}: {r.status_code} {r.text[:300]}", r.status_code, r.text)
    return f"{base}/storage/v1/object/public/{bucket}/{path}"
