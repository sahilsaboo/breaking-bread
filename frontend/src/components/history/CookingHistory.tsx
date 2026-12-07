"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";

import { api, ApiError, type CookEntry } from "@/lib/api";
import { saveDevice, useDevice } from "@/lib/device";
import { useOpenRecipe } from "@/lib/useOpenRecipe";

import { MonoIllustration } from "../Illustration";
import { Notice } from "../Notice";
import { CardFacts } from "../RecipeFacts";
import { Spinner } from "../Spinner";

const DATE = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });

/**
 * Cooking history (docs/decisions.md #23): every dish this browser finished in
 * cook mode, newest first, with the date, servings, and its star rating. It's
 * kept with the favorites sync code, so it follows that code to other devices.
 */
export function CookingHistory() {
  const device = useDevice();
  const [loaded, setLoaded] = useState<{ deviceId: string; entries: CookEntry[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const { opening, error: openError, open } = useOpenRecipe();

  useEffect(() => {
    if (!device) return;
    api
      .listCooks(device.device_id)
      .then((entries) => setLoaded({ deviceId: device.device_id, entries }))
      .catch((err) => {
        // 404: the device was cleaned up on the server; there's no history to show.
        if (err instanceof ApiError && err.status === 404) saveDevice(null);
        else setError(err instanceof ApiError ? err.message : "Couldn't load your cooking history.");
      });
  }, [device]);

  async function remove(entry: CookEntry) {
    if (!device) return;
    setRemoving(entry.id);
    setError(null);
    try {
      await api.deleteCook(device.device_id, entry.id);
      setLoaded((l) => (l ? { ...l, entries: l.entries.filter((e) => e.id !== entry.id) } : l));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't remove that. Try again.");
    } finally {
      setRemoving(null);
    }
  }

  // No device yet (nothing cooked or saved in this browser), or one with nothing in it.
  const entries = device === null ? [] : device && loaded?.deviceId === device.device_id ? loaded.entries : null;

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="flex items-center gap-3 text-3xl font-extrabold tracking-tight">
          <MonoIllustration name="spiral-calendar" size={48} />
          Cooking history
        </h1>
        <p className="mt-2 text-muted">
          Every dish you finished in cook mode, newest first. It&apos;s kept with your sync code (in the header), so
          it follows you to other devices.
        </p>
      </header>

      {error && <Notice tone="danger">{error}</Notice>}
      {openError && <Notice tone="danger">{openError}</Notice>}

      {entries === null ? (
        <p className="text-muted">Loading your history…</p>
      ) : entries.length === 0 ? (
        <div className="card flex flex-col items-start gap-3">
          <p className="font-bold">Nothing here yet.</p>
          <p className="text-muted">Cook a recipe all the way to &ldquo;You cooked it!&rdquo;, or tap &ldquo;I made it!&rdquo; under the whole recipe, and it shows up here.</p>
          <Link href="/" className="btn-primary sm:w-auto">
            Find something to cook
          </Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Dishes you cooked">
          {entries.map((e) => (
            <li key={e.id} className="card flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap">
              {e.recipe.thumbnail_url ? (
                <Image
                  src={e.recipe.thumbnail_url}
                  alt=""
                  width={64}
                  height={64}
                  sizes="64px"
                  className="size-16 shrink-0 rounded-2xl bg-accent-soft object-cover"
                />
              ) : (
                <MonoIllustration name="fork-and-knife-with-plate" size={64} tint="bg-accent-soft" className="shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-bold text-balance">{e.recipe.title}</p>
                <p className="text-sm text-muted">
                  <time dateTime={e.cooked_at}>{DATE.format(new Date(e.cooked_at))}</time>
                  {e.servings ? ` · ${e.servings} ${e.servings === 1 ? "serving" : "servings"}` : ""}
                  {e.stars ? (
                    <>
                      {" · "}
                      <span className="text-sorbet-ink" aria-hidden>
                        {"★".repeat(e.stars)}
                      </span>
                      <span className="sr-only">You rated it {e.stars} out of 5 stars</span>
                    </>
                  ) : null}
                </p>
                <CardFacts minutes={e.recipe.total_minutes} tags={e.recipe.diet_tags} className="mt-1" />
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  className="btn-secondary text-sm"
                  onClick={() => open(e.recipe)}
                  disabled={opening !== null}
                >
                  {opening === e.recipe.key ? (
                    <>
                      <Spinner /> Opening…
                    </>
                  ) : (
                    "Cook again"
                  )}
                </button>
                <button
                  type="button"
                  className="rounded-full px-3 py-2 text-sm font-semibold text-muted underline underline-offset-4 hover:text-danger"
                  onClick={() => remove(e)}
                  disabled={removing !== null}
                  aria-label={`Remove ${e.recipe.title} from your history`}
                >
                  {removing === e.id ? "Removing…" : "Remove"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
