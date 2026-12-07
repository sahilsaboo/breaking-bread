"use client";

import { useEffect, useState } from "react";

import { api, ApiError } from "@/lib/api";
import { ensureDevice, saveDevice, savedDevice } from "@/lib/device";

const LABELS = ["", "Didn't work out", "Not great", "It was OK", "Pretty good", "Loved it"];

/** "How did it turn out?" 1-5 stars after cooking (docs/decisions.md #21). Rating again replaces it.
    `onRated` runs after a rating is saved. */
export function StarRating({ recipeKey, onRated }: { recipeKey: string; onRated?: () => void }) {
  const [stars, setStars] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Show an earlier rating from this browser, if any.
  useEffect(() => {
    const device = savedDevice();
    if (!device) return;
    api
      .myRating(device.device_id, recipeKey)
      .then((r) => setStars((s) => s ?? r.stars))
      .catch(() => undefined);
  }, [recipeKey]);

  async function rate(n: number) {
    const before = stars;
    setStars(n);
    setSaved(false);
    setError(null);
    try {
      let device = await ensureDevice();
      await api.rate(device.device_id, recipeKey, n).catch(async (err) => {
        // The stored device was cleaned up on the server: start a fresh one.
        if (err instanceof ApiError && err.status === 404 && err.message === "Unknown device.") {
          saveDevice(null);
          device = await ensureDevice();
          return api.rate(device.device_id, recipeKey, n);
        }
        throw err;
      });
      setSaved(true);
      onRated?.();
    } catch (err) {
      setStars(before);
      setError(err instanceof ApiError ? err.message : "Couldn't save your rating. Try again.");
    }
  }

  const shown = hover ?? stars ?? 0;
  return (
    <div className="flex flex-col items-center gap-2">
      <p className="font-bold" id="rate-label">
        How did it turn out?
      </p>
      <div role="radiogroup" aria-labelledby="rate-label" className="flex gap-1" onMouseLeave={() => setHover(null)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={stars === n}
            aria-label={`${n} ${n === 1 ? "star" : "stars"}: ${LABELS[n]}`}
            onClick={() => rate(n)}
            onMouseEnter={() => setHover(n)}
            onFocus={() => setHover(n)}
            onBlur={() => setHover(null)}
            className={`grid size-11 place-items-center rounded-full text-3xl leading-none transition-colors hover:bg-sorbet-soft ${
              n <= shown ? "text-sorbet" : "text-muted"
            }`}
          >
            {/* Filled orange vs outlined gray, so chosen and unchosen differ in shape as well as color. */}
            {n <= shown ? "★" : "☆"}
          </button>
        ))}
      </div>
      <p className="h-5 text-sm text-muted" aria-live="polite">
        {error ? (
          <span className="text-danger">{error}</span>
        ) : saved ? (
          "Thanks! Your rating counts toward this week's Dish of the week."
        ) : (
          LABELS[shown]
        )}
      </p>
    </div>
  );
}
