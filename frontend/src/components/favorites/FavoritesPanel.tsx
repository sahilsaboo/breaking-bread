"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import { api, ApiError, type Device, type SharedRecipe } from "@/lib/api";
import { previousDevice, saveDevice, switchDevice, useDevice } from "@/lib/device";
import { savedCountLabel } from "@/lib/format";
import { useOpenRecipe } from "@/lib/useOpenRecipe";

import { MonoIllustration } from "../Illustration";
import { Notice } from "../Notice";
import { Spinner } from "../Spinner";
import { HeartIcon } from "./FavoriteButton";

// The home page's favorites: a row of recipe cards under the start button,
// with this browser's sync code on one line. Hidden when nothing is saved;
// then only a small "Have a sync code?" link shows, to bring favorites back.
export function FavoritesPanel() {
  const device = useDevice();
  // Favorites as loaded for one device id; anything else means still loading.
  const [loaded, setLoaded] = useState<{ deviceId: string; recipes: SharedRecipe[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [managing, setManaging] = useState(false);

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

  if (error) return <Notice tone="danger">{error}</Notice>;
  if (recipes === null) return null; // still loading: no placeholder, so the page doesn't jump

  if (recipes.length === 0) {
    return (
      <div id="my-favorites" className="-mt-4 flex scroll-mt-6 flex-col items-center gap-3">
        <RestoreForm onRestored={restored} currentCode={device?.sync_code ?? null} />
      </div>
    );
  }

  const header = (
    <div>
      <h2 id="favorites-heading" className="text-xl font-extrabold tracking-tight">
        Your favorites
      </h2>
      {device && (
        <p className="mt-1 text-sm text-muted">
          Sync code <span className="font-mono font-bold text-foreground">{device.sync_code}</span>
          {" · "}
          <button
            type="button"
            onClick={() => setManaging((m) => !m)}
            aria-expanded={managing}
            className="font-semibold text-accent-ink underline underline-offset-4 hover:no-underline"
          >
            {managing ? "Done" : "Use a different code"}
          </button>
        </p>
      )}
    </div>
  );

  return (
    <section id="my-favorites" className="scroll-mt-6" aria-labelledby="favorites-heading">
      <FavoritesCarousel recipes={recipes} header={header}>
        {managing && device && (
          <div className="card flex flex-col gap-4 text-sm">
            <p className="text-muted">
              Type <span className="font-mono font-bold text-foreground">{device.sync_code}</span> on another phone or
              laptop, or here after clearing your browser, to get these favorites back. Anyone with the code can see
              and change them.
            </p>
            <SwitchOptions device={device} onSwitched={restored} />
            <RestoreForm onRestored={restored} currentCode={device.sync_code} startOpen />
          </div>
        )}
      </FavoritesCarousel>
    </section>
  );
}

/** Square-ish cards in a row that scrolls sideways (arrows on wider screens, swipe on phones). */
function FavoritesCarousel({
  recipes,
  header,
  children,
}: {
  recipes: SharedRecipe[];
  header: React.ReactNode;
  children?: React.ReactNode;
}) {
  const { opening, error, open } = useOpenRecipe();
  const row = useRef<HTMLUListElement>(null);

  function scroll(direction: 1 | -1) {
    const el = row.current;
    if (el) el.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: "smooth" });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-end justify-between gap-3">
        {header}
        {recipes.length > 2 && (
          <div className="hidden shrink-0 gap-2 sm:flex">
            <button
              type="button"
              aria-label="Scroll favorites left"
              onClick={() => scroll(-1)}
              className="grid size-9 place-items-center rounded-full border-2 border-border bg-card text-lg font-bold text-accent-ink hover:border-accent hover:bg-accent-soft"
            >
              ‹
            </button>
            <button
              type="button"
              aria-label="Scroll favorites right"
              onClick={() => scroll(1)}
              className="grid size-9 place-items-center rounded-full border-2 border-border bg-card text-lg font-bold text-accent-ink hover:border-accent hover:bg-accent-soft"
            >
              ›
            </button>
          </div>
        )}
      </div>
      {children}
      <ul
        ref={row}
        aria-label="Your favorites"
        className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth px-1 pt-1 pb-3"
      >
        {recipes.map((r) => (
          <li key={r.key} className="w-40 shrink-0 snap-start sm:w-44">
            <button
              type="button"
              onClick={() => open(r)}
              disabled={opening !== null}
              className="flex h-full w-full flex-col overflow-hidden rounded-3xl border border-border bg-card text-left hover:border-accent"
            >
              {r.thumbnail_url ? (
                <Image
                  src={r.thumbnail_url}
                  alt=""
                  width={176}
                  height={150}
                  sizes="176px"
                  className="aspect-[6/5] w-full bg-accent-soft object-cover"
                />
              ) : (
                <span className="grid aspect-[6/5] w-full place-items-center bg-accent-soft">
                  <MonoIllustration name="fork-and-knife-with-plate" size={56} tint="bg-accent-soft" />
                </span>
              )}
              <span className="flex flex-1 flex-col gap-1 p-3">
                <span className="line-clamp-2 text-sm font-bold">{r.title}</span>
                <span className="mt-auto flex items-center gap-1 text-xs text-muted">
                  {opening === r.key ? (
                    <>
                      <Spinner /> Opening…
                    </>
                  ) : r.favorite_count > 0 ? (
                    <>
                      <HeartIcon filled className="h-3.5 w-3.5 text-accent" />
                      {savedCountLabel(r.favorite_count)}
                    </>
                  ) : null}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="mt-1 text-sm text-danger">{error}</p>}
    </div>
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
  startOpen = false,
}: {
  onRestored: (d: Device, list: SharedRecipe[]) => void;
  currentCode: string | null;
  startOpen?: boolean;
}) {
  const hasDevice = currentCode !== null;
  const [open, setOpen] = useState(startOpen);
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
        className="text-sm font-semibold text-accent-ink underline underline-offset-4 hover:no-underline"
      >
        {hasDevice ? "Use a different sync code" : "Have a sync code? Get your favorites"}
      </button>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex w-full max-w-md flex-col gap-3 border-t border-border pt-5">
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
