"use client";

import { useEffect, useState } from "react";

import { api, ApiError, type Device, type SharedRecipe } from "@/lib/api";
import { previousDevice, saveDevice, switchDevice, useDevice } from "@/lib/device";

import { Notice } from "../Notice";
import { RecipeList } from "./RecipeList";

// The landing page's left column: saved recipes, this browser's sync code,
// and a way to bring favorites back with a code from another device.
export function FavoritesPanel() {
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
    switchDevice(d);
  }

  return (
    <section id="my-favorites" className="flex scroll-mt-6 flex-col gap-5" aria-labelledby="favorites-heading">
      <div>
        <h2 id="favorites-heading" className="text-xl font-extrabold tracking-tight">
          My favorites
        </h2>
        <p className="mt-1 text-sm text-muted">Recipes you saved. Tap one to make it again.</p>
      </div>

      {error && <Notice tone="danger">{error}</Notice>}
      {recipes === null && !error && <p className="text-sm text-muted">Loading…</p>}
      {recipes && recipes.length > 0 && <RecipeList recipes={recipes} label="My favorites" stacked />}
      {recipes && recipes.length === 0 && (
        <p className="card text-sm text-muted">
          Nothing saved yet. Open a recipe and tap <strong>Save to favorites</strong>.
        </p>
      )}

      {device && (
        <div className="card" aria-labelledby="code-heading">
          <h3 id="code-heading" className="font-extrabold">
            Your sync code
          </h3>
          <p className="mt-2 font-mono text-2xl font-bold tracking-wide break-all">{device.sync_code}</p>
          <p className="mt-2 text-sm text-muted">
            Write this down. Type it on another phone or laptop, or here after clearing your browser, to get these
            favorites back. Anyone with the code can see and change them.
          </p>
          <SwitchOptions device={device} onSwitched={restored} />
        </div>
      )}

      <RestoreForm onRestored={restored} currentCode={device?.sync_code ?? null} />
    </section>
  );
}

/** Ways out after typing the wrong code: go back to the previous one, or start over with a new one. */
function SwitchOptions({ device, onSwitched }: { device: Device; onSwitched: (d: Device, list: SharedRecipe[]) => void }) {
  // Only rendered once the browser's device is known, so reading storage here is safe;
  // switching changes `device`, which re-renders this with the new previous one.
  const stored = previousDevice();
  const previous = stored && stored.device_id !== device.device_id ? stored : null;
  const [busy, setBusy] = useState<"back" | "fresh" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function switchBack() {
    if (!previous) return;
    setBusy("back");
    setError(null);
    try {
      // Checks the old code still exists (devices with nothing saved are cleaned up after 30 days).
      const d = await api.restoreDevice(previous.sync_code);
      onSwitched(d, await api.listFavorites(d.device_id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't switch back. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function startFresh() {
    setBusy("fresh");
    setError(null);
    try {
      onSwitched(await api.createDevice(), []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't make a new code. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4 text-sm">
      {previous && (
        <p>
          You switched from <span className="font-mono font-bold">{previous.sync_code}</span>.{" "}
          <button
            type="button"
            onClick={switchBack}
            disabled={busy !== null}
            className="font-semibold text-accent-ink underline underline-offset-4"
          >
            {busy === "back" ? "Switching…" : "Switch back"}
          </button>
        </p>
      )}
      <p className="text-muted">
        Not your code?{" "}
        <button
          type="button"
          onClick={startFresh}
          disabled={busy !== null}
          className="font-semibold text-accent-ink underline underline-offset-4"
        >
          {busy === "fresh" ? "Making a new code…" : "Start fresh with a new code"}
        </button>
        . The favorites under {device.sync_code} stay with that code.
      </p>
      {error && <p className="text-danger">{error}</p>}
    </div>
  );
}

function RestoreForm({
  onRestored,
  currentCode,
}: {
  onRestored: (d: Device, list: SharedRecipe[]) => void;
  currentCode: string | null;
}) {
  const hasDevice = currentCode !== null;
  const [open, setOpen] = useState(false);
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
      setOpen(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't use that code. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="self-start text-sm font-semibold text-accent-ink underline-offset-4 hover:underline"
      >
        {hasDevice ? "Use a different sync code" : "Have a sync code? Get your favorites"}
      </button>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3 border-t border-border pt-5">
      <label htmlFor="sync-code" className="font-extrabold">
        {hasDevice ? "Switch to another sync code" : "Have a sync code?"}
      </label>
      <p className="-mt-2 text-sm text-muted">
        Two words, like CrispyBasil. Capitals don&apos;t matter.
        {hasDevice && (
          <>
            {" "}
            Your current code, <span className="font-mono font-bold">{currentCode}</span>, is kept so you can switch
            back.
          </>
        )}
      </p>
      <input
        id="sync-code"
        className="input"
        autoComplete="off"
        autoCapitalize="words"
        spellCheck={false}
        placeholder="CrispyBasil"
        autoFocus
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
