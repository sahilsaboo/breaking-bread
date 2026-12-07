# Breaking Bread

AI-powered cooking companion (web app) for college students early in off-campus apartment life who are new to cooking. A user pastes a TikTok or reel link and gets a meal they can shop for, afford, and cook.

Full context: `docs/product-brief.md`. Build spec (pipeline, cost rules, schema, guidance rules): `docs/technical-spec.md`. Decisions and open questions: `docs/decisions.md`.

## Sprint MVP (three weeks): one end-to-end flow
Pasted TikTok/reel link -> ingredients extracted -> ZIP code (hidden until a price source exists, decision #19) -> user checks off ingredients they own -> grocery list with prices, trip cost and per-meal cost -> per-serving macros -> step-by-step beginner cooking guidance. Delivered as a web app. TikTok must work for the demo; Instagram Reels is best effort.

Success = this flow works reliably end to end. Prioritize work that completes the flow over polishing any one step.

## Scope rules
- Stretch goal only: nearby stores where the user can buy ingredients. Don't start it until the core flow works.
- Out of scope: built-in recipe library (except the Popular recipes list and vibe search over it, decisions #15 and #16), fridge/pantry "what can I make" workflow, recommendations based on goals/likes/dislikes, weekly spend tracking, direct ordering or checkout, native mobile app.
- If a request drifts into an out-of-scope item, say so before doing the work.

## Product principles
- Differentiator is integrated budgeting plus beginner guidance. Macros are supporting value.
- When design choices conflict, favor cost clarity and simplicity.
- All user-facing copy and guidance must be beginner-friendly: plain words, no assumed kitchen knowledge, short steps.
- Cost is always an estimate. Each item's price is tagged `store price` or `estimate`, and totals are always shown as approximate (e.g. "~$8.40"), never as exact.

## Open decisions: do not assume answers
These are unresolved (see `docs/decisions.md`). Propose options with tradeoffs and ask before committing:
- Grocery price data source (demo is in Boston/Cambridge, where Kroger has no stores). Research and verify Boston-area coverage before proposing a source.
- Transcription model size that fits in 512 MB (`docs/decisions.md` #13)
- TikTok and Instagram terms of service for content download
When a decision is made, record it in `docs/decisions.md`.

## Tech stack
- Frontend: Next.js (TypeScript) in `frontend/`. UI only: link input, results view (grocery list, cost, macros), step-by-step cooking view.
- Backend: Python FastAPI in `backend/`. Owns the whole pipeline: link -> content extraction -> Claude API structuring -> price and macro lookup -> response.
- Extraction: `yt-dlp` metadata/caption first, then `ffmpeg` audio + `faster-whisper` transcription, then sampled frames to Claude vision; stop early once the recipe is complete.
- LLM: Claude API. Ask for JSON and validate it against Pydantic models. One shared schema (see `docs/technical-spec.md`) covers ingredients, grocery list, cost, macros, and steps.
- Macros: USDA FoodData Central, behind a `get_macros` adapter.
- Prices: behind a `get_price` adapter, stubbed until the source is decided. Don't hardcode a vendor.
- Cache: SQLite for extraction results (by canonical URL) and USDA `fdcId` mappings, best-effort because the free host wipes its disk. Demo reels are committed as JSON fixtures loaded at startup. No auth, accounts, or stored user data beyond the anonymous favorites in decision #15; flag anything more before adding it.
- Required fallback: when link extraction fails, show a clear error and let the user paste caption or ingredient text.
- Hosting: frontend on Vercel; backend on Render's free tier via `render.yaml` (512 MB RAM, sleeps after 15 min idle, so Supabase's scheduler pings it every 5 min with the `keep-awake` GitHub Action as a backup (decision #29), disk wiped on restart). Not Vercel Services: backend functions don't share memory or allow long-running extraction. Keep backend memory use under 512 MB.
- Routing: every backend route lives under `/api`. The browser only calls `/api/*` on the frontend's own domain, and `frontend/next.config.ts` forwards it to `BACKEND_URL` (default http://localhost:8000).

## Conventions
- Frontend talks to the backend over HTTP/JSON only. No business logic in the frontend.
- Secrets (API keys) live in `.env` files and are never committed.
- Keep the backend pipeline as separate, testable steps (extract, structure, price, macros, guidance) so each can be swapped or debugged alone.
- Project deck: `docs/Breaking-Bread-deck.pptx` documents what we built and why. When a change adds or changes a user-visible feature, the core flow, the pipeline, or a decision in `docs/decisions.md`, check whether any slide is now wrong (feature lists, screenshots, pipeline diagram, "By the numbers") and fix it in the same PR, or say in the PR why it doesn't need one. The deck is hand-edited in PowerPoint: change the .pptx in place and never regenerate it from scratch. The `deck-reminder` GitHub Action comments on PRs that change those files without touching the deck.

## Commands
- Backend setup (Python 3.12): `cd backend && python3.12 -m venv .venv && .venv/bin/pip install -e ".[dev]"`
- Backend dev server: `cd backend && .venv/bin/uvicorn app.main:app --reload` (http://localhost:8000, docs at /api/docs)
- Backend tests: `cd backend && .venv/bin/pytest`
- Windows: the venv lives at `.venv\Scripts\` instead of `.venv/bin/` (see README "On Windows"). Always pass `encoding="utf-8"` when reading or writing text files; Windows defaults to cp1252.
- Frontend: `cd frontend && npm install && npm run dev` (http://localhost:3000)
- Frontend checks: `cd frontend && npm run lint && npx tsc --noEmit`
- Illustrations: pictures come from `frontend/src/lib/illustrations.generated.ts` (Fluent Emoji, MIT). Food uses the full-color flat style (`NAMES`, `<Illustration>`); every other icon uses the single-color high-contrast style in deep teal (`MONO_NAMES`, `<MonoIllustration>`). To add one, add its name to the right list in `frontend/scripts/gen-illustrations.mjs` and run `cd frontend && npm run gen:illustrations`.
- Colors: every color is a token in `frontend/src/app/globals.css` ("Citrus" palette, decision #14). Use the tokens, not hex values, and keep every text/background pair at WCAG AA (4.5:1).
- Demo fixtures: `cd backend && .venv/bin/python scripts/save_demo_fixture.py <link> --from-recipe <recipe page URL>` copies a result already checked on the live site into `backend/app/fixtures/demo/`; without `--from-recipe` it runs the real pipeline locally. Commit the file. Re-save fixtures after changing `models.py` (a test fails if one no longer loads).
- After changing `backend/app/models.py` or routes: `cd backend && .venv/bin/python scripts/export_openapi.py`, then `cd frontend && npm run gen:api`. Commit both `backend/openapi.json` and `frontend/src/lib/api-types.ts`.

## Current state
- With `ANTHROPIC_API_KEY` set (in `backend/.env` locally), links run the real pipeline in `backend/app/pipeline/extract.py`: cache check → caption via yt-dlp → audio download + faster-whisper on every link (except videos over 10 minutes), because the transcript times drive cook mode's step-by-step video clips → four Claude calls: one structures the recipe from caption + transcript together (servings said out loud included), then steps and estimates run in parallel, and a small call after the steps estimates time, diet tags, and leftovers (decision #24). A failed download doesn't fail a complete caption recipe. The frame stage isn't built yet.
- Repeat links and pasted text are served from a SQLite cache (`backend/app/cache.py`, `backend/.cache/`) with no download or Claude calls. Bump `CACHE_VERSION` when prompts or the output schema change; for a steps-prompt change, bump `STEPS_VERSION` in `backend/app/pipeline/result.py` instead, and the backend rewrites shared recipes' old steps on startup while keeping their video times (`backend/app/step_upgrade.py`; demo fixtures: `scripts/upgrade_steps.py`, or they borrow the upgraded steps from Supabase); `EXTRACTION_CACHE=off` reprocesses everything. Best effort: Render wipes the disk on restart. Demo videos with a committed file in `backend/app/fixtures/demo/` are checked first and served instantly even right after a restart; `CACHE_VERSION` doesn't affect them, so re-save them yourself.
- Shared database (decision #15): with `SUPABASE_URL` and `SUPABASE_SECRET_KEY` set, video results are also stored in Supabase (`backend/app/adapters/supabase.py`, plain REST, no SDK) so anyone repeating a video gets it instantly after restarts. Favorites (`backend/app/favorites.py`, `/api/devices/...`) use a device id in localStorage (`frontend/src/lib/device.ts`) plus a two-word sync code. The landing page (`frontend/src/app/page.tsx`) is one full-width column: the start button, then Your favorites as the same compact rows as Popular recipes, first 4 with "Show all" (hidden until something is saved; saved recipes are left out of Popular); the sync code is a dropdown in the header, or in the phone menu (`frontend/src/components/favorites/SyncMenu.tsx`), then Find a recipe and Popular recipes; the link form is at `/new`. Step tips (decision #22) are tied to a step number and `steps_version`; `backend/app/step_upgrade.py` moves them when it rewrites steps, so bumping `STEPS_VERSION` keeps them. Star ratings after cooking feed the Dish of the week (decision #21, `backend/app/ratings.py`). Finishing cook mode records the dish in the browser's cooking history (`/history`, decision #23, `backend/app/history.py`). Cook-along rooms (decision #20) share one step that anyone can move; browsers poll `PATCH /api/cookalongs/{code}/members/{id}` every 2 s; invite links are `/c/<code>`. Recipe comments (decision #18) are screened locally by `backend/app/moderation.py` (better-profanity plus rules) before they're stored. Meal prep (`/week`, decision #17) keeps its recipe list in localStorage (`frontend/src/lib/week.ts`) and combines groceries with `POST /api/week` (`backend/app/week.py`). Groceries (`/groceries`, decision #25) is a server-side shopping list per device: My week's list (re-sent on every week edit, never on page load), recipes added from plan pages, and typed extras, with check-offs (`backend/app/groceries.py`, `frontend/src/lib/groceries.ts`). Users pick a store per item (Trader Joe's, Whole Foods, Target, or their own), remembered per item name in `grocery_store_prefs`, and switch the list between By recipe and By store (decision #26). A cached, shared Claude estimate (`backend/app/store_check.py`, decision #27) warns when a picked store probably doesn't carry an item and suggests a store already on the list. "Share list" makes a link (`/g/<token>`, decision #28) that gives full edit of the same list; the API takes `gl_<token>` in place of the device id, so the owner's device id is never shared. "Copy as text" copies the list for a message. The header has the logo and home tagline on the left, links on the right from `lg`, and a menu button below that (`frontend/src/components/HeaderNav.tsx`). Share links are `/r/<platform>/<video id>` (`frontend/src/app/r/`, `GET /api/recipes/shared/{key}`), never `/recipes/rcp_…`, which dies on restart. Recipe cards show a late frame of the finished dish (picked by Claude from four frames, cover as fallback), stored in Supabase Storage (`backend/app/thumbnails.py`, `backend/app/adapters/frames.py`; older recipes are backfilled on startup). Schema and the nightly 30-day cleanup: `supabase/migrations/` (run in Supabase's SQL Editor). Tests use a fake Supabase (`backend/tests/test_favorites.py`) and never reach the real one.
- Every job logs its Claude calls and tokens, with a list-price estimate, to the console and `backend/.cache/usage.jsonl` (`backend/app/usage.py`). Use it to measure cost changes; the MIT gateway's dashboard is the real bill.
- Time (total and hands-on), diet tags, and leftovers guidance are stored per recipe as `facts` (`backend/app/pipeline/facts.py`, decision #24). Bump `FACTS_VERSION` when that prompt or its checks change; the backend refills shared recipes on startup (`backend/app/facts_backfill.py`) and demo fixtures borrow the shared row's facts. "High protein" (>= 25 g per serving) is computed from the macros when read.
- Prices and macros are Claude estimates (`backend/app/pipeline/estimates.py`), always tagged `estimate` / approximate, until the price source (#1) and USDA adapter land.
- Without a key, or with `PIPELINE_MODE=stub`, every link returns the sample recipe in `backend/app/fixtures/sample_recipe.json` with simulated progress (one stage every `STUB_STAGE_SECONDS`). A link containing `stub-fail` fails on purpose. Stub code is marked `STUB:`. Tests always run in stub mode (`backend/tests/conftest.py`) and fake external services.
- Jobs live in memory and disappear on restart; finished recipes also live in the cache above.
- Cost math in `backend/app/costs.py` is real and tested. Prices themselves are stub estimates.
- Keep the repo outside iCloud-synced folders such as `~/Documents`: syncing `.venv` and `node_modules` makes imports and tests hang.

## Team
Sarah Fattah, Sahil Saboo, Brendan Shemer (AI Builder Space Proseminar).
