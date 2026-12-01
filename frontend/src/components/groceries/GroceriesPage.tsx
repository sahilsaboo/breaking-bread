"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { api, ApiError, type GroceryEntry, type GroceryList } from "@/lib/api";
import { saveDevice, useDevice } from "@/lib/device";
import { approxMoney } from "@/lib/format";
import { groupItems, onWeekSynced, withDevice } from "@/lib/groceries";
import { ingredientIllustration, tintFor } from "@/lib/illustrations";
import { useWeek, weekRequest } from "@/lib/week";

import { Illustration, MonoIllustration } from "../Illustration";
import { Notice } from "../Notice";
import { Spinner } from "../Spinner";

const EMPTY: GroceryList = { items: [], total: 0, remaining: 0, approximate: true };

/**
 * The shopping list (docs/decisions.md #25): My week's groceries, recipes added
 * from their plan pages, and typed-in extras. Check things off in the store;
 * checked items drop to the bottom. Kept with the sync code, so it opens on
 * another phone too.
 */
export function GroceriesPage() {
  const device = useDevice();
  const week = useWeek();
  const [loaded, setLoaded] = useState<{ deviceId: string; list: GroceryList } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [extra, setExtra] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  // Only the newest answer counts, so quick taps can't be undone by a slow earlier reply.
  const latest = useRef(0);
  // Changes still waiting for the server, and whether an answer was skipped meanwhile.
  // A skipped answer may hold a change the newest one missed (the server can finish
  // them out of order), so once nothing is waiting the list is fetched again.
  const pending = useRef(0);
  const skipped = useRef(false);

  const apply = useCallback((deviceId: string, list: GroceryList) => setLoaded({ deviceId, list }), []);

  const reload = useCallback(() => {
    if (!device) return;
    const n = ++latest.current;
    api
      .groceries(device.device_id)
      .then((list) => n === latest.current && apply(device.device_id, list))
      .catch((err) => {
        // 404: the device was cleaned up on the server; nothing is saved for it.
        if (err instanceof ApiError && err.status === 404) saveDevice(null);
        else setError(err instanceof ApiError ? err.message : "Couldn't load your grocery list.");
      });
  }, [device, apply]);

  useEffect(() => {
    reload();
    // Back from another app (or a roommate's phone changed it): show the latest.
    const onVisible = () => document.visibilityState === "visible" && reload();
    document.addEventListener("visibilitychange", onVisible);
    const off = onWeekSynced(reload);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      off();
    };
  }, [reload]);

  /**
   * Runs one change and shows the list the server sends back. True if it worked.
   * `label` marks the buttons as busy until it's done; check-offs pass null so
   * tapping through the list never blocks adding an extra.
   */
  async function change(label: string | null, call: (deviceId: string) => Promise<GroceryList>): Promise<boolean> {
    if (label) setBusy(label);
    setError(null);
    const n = ++latest.current;
    pending.current += 1;
    try {
      let used = "";
      const list = await withDevice((id) => {
        used = id;
        return call(id);
      });
      if (n === latest.current) apply(used, list);
      else skipped.current = true;
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't update your list. Try again.");
      return false;
    } finally {
      if (label) setBusy(null);
      pending.current -= 1;
      if (pending.current === 0 && skipped.current) {
        skipped.current = false;
        reload();
      }
    }
  }

  function toggle(item: GroceryEntry) {
    // Show the check right away; the server's answer replaces it.
    setLoaded((l) =>
      l
        ? { ...l, list: { ...l.list, items: l.list.items.map((i) => (i.id === item.id ? { ...i, checked: !i.checked } : i)) } }
        : l,
    );
    change(null, (id) => api.checkGrocery(id, item.id, !item.checked));
  }

  const list = device === null ? EMPTY : device && loaded?.deviceId === device.device_id ? loaded.list : null;
  const localWeek = week && week.length > 0 ? weekRequest() : null;
  const hasWeekItems = list?.items.some((i) => i.source === "week") ?? false;
  const anyChecked = list?.items.some((i) => i.checked) ?? false;

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="flex items-center gap-3 text-3xl font-extrabold tracking-tight">
          <MonoIllustration name="shopping-cart" size={48} />
          Groceries
        </h1>
        <p className="mt-2 text-muted">
          Your shopping list. Check things off in the store. It&apos;s kept with your sync code, so it opens on your
          phone too.
        </p>
      </header>

      {error && <Notice tone="danger">{error}</Notice>}

      {list === null ? (
        <p className="text-muted">Loading your list…</p>
      ) : (
        <>
          {list.total > 0 && (
            <div className="card flex flex-wrap items-baseline justify-between gap-2 bg-accent text-accent-fg">
              <p>
                <span className="text-2xl font-extrabold tabular-nums">{approxMoney(list.remaining)}</span> left to buy
              </p>
              <p className="text-sm opacity-90">
                {approxMoney(list.total)} for everything · estimated prices
              </p>
            </div>
          )}

          {localWeek && !hasWeekItems && (
            <div className="card flex flex-wrap items-center justify-between gap-3">
              <p>
                Your week has {localWeek.recipes.length} {localWeek.recipes.length === 1 ? "recipe" : "recipes"}. Add
                its groceries to this list?
              </p>
              <button
                type="button"
                className="btn-secondary sm:w-auto"
                disabled={busy !== null}
                onClick={() => change("week", (id) => api.syncWeekGroceries(id, localWeek))}
              >
                {busy === "week" ? (
                  <>
                    <Spinner /> Adding…
                  </>
                ) : (
                  "Add My week"
                )}
              </button>
            </div>
          )}

          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              const name = extra.trim();
              if (!name) return;
              change("extra", (id) => api.addGroceryExtra(id, name)).then((ok) => ok && setExtra(""));
            }}
          >
            <label htmlFor="extra-item" className="sr-only">
              Add something else to buy
            </label>
            <input
              id="extra-item"
              className="input flex-1"
              placeholder="Add something else: paper towels, milk…"
              value={extra}
              maxLength={80}
              onChange={(e) => setExtra(e.target.value)}
            />
            <button type="submit" className="btn-primary sm:w-auto" disabled={busy !== null || !extra.trim()}>
              {busy === "extra" ? <Spinner /> : "Add"}
            </button>
          </form>

          {list.items.length === 0 ? (
            <div className="card flex flex-col items-start gap-3">
              <p className="font-bold">Your list is empty.</p>
              <p className="text-muted">
                Plan your week and its groceries show up here, or tap &ldquo;Add to Groceries&rdquo; on any
                recipe&apos;s plan.
              </p>
              <Link href="/week" className="btn-primary sm:w-auto">
                Plan my week
              </Link>
            </div>
          ) : (
            groupItems(list).map((section) => (
              <section key={section.id} aria-label={section.title} className="flex flex-col gap-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-lg font-extrabold tracking-tight">{section.title}</h2>
                  {section.id === "week" ? (
                    <Link href="/week" className="text-sm font-semibold text-accent-ink underline underline-offset-4">
                      Change my week
                    </Link>
                  ) : section.id !== "extra" ? (
                    <button
                      type="button"
                      className="text-sm font-semibold text-muted underline underline-offset-4 hover:text-danger"
                      disabled={busy !== null}
                      onClick={() => change(`source-${section.id}`, (id) => api.clearGrocerySource(id, section.id))}
                    >
                      Remove from list
                    </button>
                  ) : null}
                </div>
                <ul className="card flex flex-col divide-y divide-border p-0">
                  {section.items.map((item, n) => (
                    <GroceryRow
                      key={item.id}
                      item={item}
                      tint={tintFor(n)}
                      onToggle={() => toggle(item)}
                      onDelete={
                        item.source === "extra"
                          ? () => change(`delete-${item.id}`, (id) => api.deleteGrocery(id, item.id))
                          : undefined
                      }
                    />
                  ))}
                </ul>
              </section>
            ))
          )}

          {anyChecked && (
            <button
              type="button"
              className="btn-secondary w-fit"
              disabled={busy !== null}
              onClick={() => change("clear", (id) => api.clearCheckedGroceries(id))}
            >
              Clear checked items
            </button>
          )}
        </>
      )}
    </div>
  );
}

function GroceryRow({
  item,
  tint,
  onToggle,
  onDelete,
}: {
  item: GroceryEntry;
  tint: string;
  onToggle: () => void;
  onDelete?: () => void;
}) {
  const done = item.checked;
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
        <input type="checkbox" className="size-6 shrink-0 accent-accent" checked={done} onChange={onToggle} />
        <Illustration
          name={ingredientIllustration(item.name)}
          size={36}
          tint={tint}
          className={`shrink-0 ${done ? "opacity-40 grayscale" : ""}`}
        />
        <span className={`flex min-w-0 flex-col ${done ? "text-muted line-through" : ""}`}>
          <span className="font-medium capitalize">{item.name}</span>
          {item.product && (
            <span className="text-sm text-muted">
              {item.packages && item.packages > 1 ? `${item.packages} × ` : ""}
              {item.product.product_name}
              {item.recipes.length > 1 ? ` · for ${item.recipes.length} recipes` : ""}
            </span>
          )}
        </span>
      </label>
      {item.line_total != null && (
        <span className={`shrink-0 font-semibold tabular-nums ${done ? "text-muted line-through" : ""}`}>
          {approxMoney(item.line_total)}
        </span>
      )}
      {onDelete && (
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Remove ${item.name}`}
          className="grid size-9 shrink-0 place-items-center rounded-full text-xl leading-none text-muted hover:bg-danger-soft hover:text-danger"
        >
          ×
        </button>
      )}
    </li>
  );
}
