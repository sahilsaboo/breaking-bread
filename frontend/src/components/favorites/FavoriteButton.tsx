"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { api, ApiError } from "@/lib/api";
import { ensureDevice, saveDevice, savedDevice } from "@/lib/device";
import { savedCountLabel } from "@/lib/format";

export function HeartIcon({ filled, className = "" }: { filled: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={`h-5 w-5 ${className}`}>
      <path
        d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z"
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function FavoriteButton({ recipeKey, centered = false }: { recipeKey: string; centered?: boolean }) {
  const [favorited, setFavorited] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    const device = savedDevice();
    // Without a device yet, any id works for reading the shared count.
    const id = device?.device_id ?? "00000000-0000-4000-8000-000000000000";
    api
      .favoriteState(id, recipeKey)
      .then((s) => {
        setFavorited(device ? s.favorited : false);
        setCount(s.favorite_count);
      })
      .catch(() => setCount(null)); // Favorites are optional; the page works without them.
  }, [recipeKey]);

  async function toggle() {
    const want = !favorited;
    const before = { favorited, count };
    // Show the change right away; the request finishes in the background.
    setFavorited(want);
    setCount((c) => Math.max(0, (c ?? 0) + (want ? 1 : -1)));
    setJustSaved(want);
    setBusy(true);
    setError(null);
    try {
      const device = await ensureDevice();
      const state = await api.setFavorite(device.device_id, recipeKey, want).catch((err) => {
        // The stored device was cleaned up on the server: start a fresh one.
        if (err instanceof ApiError && err.status === 404 && err.message === "Unknown device.") {
          saveDevice(null);
          return ensureDevice().then((d) => api.setFavorite(d.device_id, recipeKey, want));
        }
        throw err;
      });
      setFavorited(state.favorited);
      setCount(state.favorite_count);
    } catch (err) {
      setFavorited(before.favorited);
      setCount(before.count);
      setJustSaved(false);
      setError(err instanceof ApiError ? err.message : "Couldn't save that. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`mt-3 flex flex-col gap-1 ${centered ? "items-center text-center" : ""}`}>
      <div className={`flex flex-wrap items-center gap-3 ${centered ? "justify-center" : ""}`}>
        <button
          type="button"
          onClick={toggle}
          disabled={busy}
          aria-pressed={favorited}
          aria-busy={busy}
          className="btn-secondary inline-flex items-center gap-2"
        >
          <HeartIcon filled={favorited} className="text-accent" />
          {busy ? (favorited ? "Saving…" : "Removing…") : favorited ? "Saved to favorites" : "Save to favorites"}
        </button>
        {count !== null && count > 0 && <span className="text-sm text-muted">{savedCountLabel(count)}</span>}
      </div>
      {justSaved && (
        <p className="text-sm text-muted">
          Find it any time under{" "}
          <Link href="/#my-favorites" className="font-semibold text-accent-ink underline underline-offset-4">
            My favorites
          </Link>{" "}
          on the home page.
        </p>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  );
}
