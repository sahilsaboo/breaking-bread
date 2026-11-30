"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { api, ApiError, type Device, type SharedRecipe } from "@/lib/api";
import { saveDevice, useDevice } from "@/lib/device";

import { Notice } from "../Notice";
import { RecipeList } from "./RecipeList";

export function MyFavorites() {
  const device = useDevice();
  // Favorites as loaded for one device id; anything else means still loading.
  const [loaded, setLoaded] = useState<{ deviceId: string; recipes: SharedRecipe[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!device) return;
    api
      .listFavorites(device.device_id)
      .then((recipes) => setLoaded({ deviceId: device.device_id, recipes }))
      .catch((err) => {
        // 404: cleaned up on the server after 30 quiet days with nothing saved.
        if (err instanceof ApiError && err.status === 404) saveDevice(null);
        else setError(err instanceof ApiError ? err.message : "Couldn't load your favorites.");
      });
  }, [device]);

  const recipes =
    device === undefined ? null : device === null ? [] : loaded?.deviceId === device.device_id ? loaded.recipes : null;

  function restored(d: Device, list: SharedRecipe[]) {
    setLoaded({ deviceId: d.device_id, recipes: list });
    saveDevice(d);
  }

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-3xl font-extrabold tracking-tight">My favorites</h1>
        <p className="mt-2 text-muted">Recipes you saved. Tap one to make it again.</p>
      </header>

      {error && <Notice tone="danger">{error}</Notice>}
      {recipes === null && !error && <p className="text-muted">Loading…</p>}
      {recipes && recipes.length > 0 && <RecipeList recipes={recipes} label="My favorites" />}
      {recipes && recipes.length === 0 && (
        <p className="card text-muted">
          Nothing saved yet. Open a recipe and tap <strong>Save to favorites</strong>.{" "}
          <Link href="/" className="font-semibold text-accent-ink underline underline-offset-4">
            Find a recipe
          </Link>
        </p>
      )}

      {device && (
        <section className="card" aria-labelledby="code-heading">
          <h2 id="code-heading" className="font-extrabold">
            Your sync code
          </h2>
          <p className="mt-1 text-sm text-muted">
            Write this down. Type it on another phone or laptop, or here after clearing your browser, to get these
            favorites back. Anyone with the code can see and change them.
          </p>
          <p className="mt-3 font-mono text-2xl font-bold tracking-wide">{device.sync_code}</p>
        </section>
      )}

      <RestoreForm onRestored={restored} hasDevice={!!device} />
    </div>
  );
}

function RestoreForm({
  onRestored,
  hasDevice,
}: {
  onRestored: (d: Device, list: SharedRecipe[]) => void;
  hasDevice: boolean;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const d = await api.restoreDevice(code);
      onRestored(d, await api.listFavorites(d.device_id));
      setCode("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't use that code. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3 border-t border-border pt-6">
      <label htmlFor="sync-code" className="font-extrabold">
        {hasDevice ? "Switch to another sync code" : "Have a sync code?"}
      </label>
      <p className="-mt-2 text-sm text-muted">Two words, like CrispyBasil. Capitals don&apos;t matter.</p>
      <input
        id="sync-code"
        className="input"
        autoComplete="off"
        autoCapitalize="words"
        spellCheck={false}
        placeholder="CrispyBasil"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        aria-invalid={!!error}
        aria-describedby={error ? "sync-error" : undefined}
      />
      {error && (
        <p id="sync-error" className="text-sm text-danger">
          {error}
        </p>
      )}
      <button type="submit" className="btn-secondary" disabled={busy || !code.trim()}>
        {busy ? "Checking…" : "Get my favorites"}
      </button>
    </form>
  );
}
