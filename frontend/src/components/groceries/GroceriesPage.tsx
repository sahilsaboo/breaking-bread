"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { api, ApiError, type GroceryEntry, type GroceryList } from "@/lib/api";
import { saveDevice, useDevice } from "@/lib/device";
import { approxMoney } from "@/lib/format";
import {
  groupItems,
  nameKey,
  onWeekSynced,
  setGroceryView,
  useGroceryView,
  withDevice,
  type GroceryView,
} from "@/lib/groceries";
import { ingredientIllustration, tintFor } from "@/lib/illustrations";
import { useWeek, weekRequest } from "@/lib/week";

import { Illustration, MonoIllustration } from "../Illustration";
import { Notice } from "../Notice";
import { Spinner } from "../Spinner";

const EMPTY: GroceryList = { items: [], total: 0, remaining: 0, stores: [], own_stores: [], approximate: true };

/**
 * The shopping list (docs/decisions.md #25): My week's groceries, recipes added
 * from their plan pages, and typed-in extras. Check things off in the store;
 * checked items drop to the bottom. Kept with the sync code, so it opens on
 * another phone too. Each item can get a store, and the list can be shown by
 * store instead of by recipe (docs/decisions.md #26).
 */
export function GroceriesPage() {
  const device = useDevice();
  const week = useWeek();
  const [loaded, setLoaded] = useState<{ deviceId: string; list: GroceryList } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [extra, setExtra] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const view = useGroceryView();
  // The item whose store picker is open (one at a time).
  const [picking, setPicking] = useState<string | null>(null);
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

  /** Buy `item` at `store` (null: no store). Every item with its name moves with it, as on the server. */
  function pickStore(item: GroceryEntry, store: string | null) {
    setPicking(null);
    const key = nameKey(item.name);
    setLoaded((l) =>
      l
        ? { ...l, list: { ...l.list, items: l.list.items.map((i) => (nameKey(i.name) === key ? { ...i, store } : i)) } }
        : l,
    );
    change(null, (id) => api.setGroceryStore(id, item.id, store));
  }

  function forgetStore(store: string) {
    change(null, (id) => api.forgetGroceryStore(id, store));
  }

  function switchView(next: GroceryView) {
    setPicking(null);
    setGroceryView(next);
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
            <>
              <div role="group" aria-label="Show the list" className="flex gap-1 self-start rounded-full bg-accent-soft p-1">
                {(
                  [
                    ["source", "By recipe"],
                    ["store", "By store"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={view === value}
                    onClick={() => switchView(value)}
                    className={`rounded-full px-4 py-1.5 text-sm font-bold ${
                      view === value ? "bg-accent text-accent-fg" : "text-accent-ink hover:bg-card"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {view === "store" && !list.items.some((i) => i.store) && (
                <p className="text-muted">
                  Tap &ldquo;Pick a store&rdquo; under an item to say where you&apos;ll buy it. We&apos;ll remember it
                  for next time.
                </p>
              )}
            </>
          )}

          {list.items.length > 0 &&
            groupItems(list, view).map((section) => (
              <section key={section.id} aria-label={section.title} className="flex flex-col gap-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-lg font-extrabold tracking-tight">{section.title}</h2>
                  {view === "store" ? (
                    section.remaining > 0 && (
                      <span className="text-sm font-semibold text-muted tabular-nums">
                        {approxMoney(section.remaining)} left
                      </span>
                    )
                  ) : section.id === "week" ? (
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
                      picking={picking === item.id}
                      stores={list.stores}
                      ownStores={list.own_stores}
                      onToggle={() => toggle(item)}
                      onPickOpen={() => setPicking(picking === item.id ? null : item.id)}
                      onPick={(store) => pickStore(item, store)}
                      onForget={forgetStore}
                      onDelete={
                        item.source === "extra"
                          ? () => change(`delete-${item.id}`, (id) => api.deleteGrocery(id, item.id))
                          : undefined
                      }
                    />
                  ))}
                </ul>
              </section>
            ))}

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
  picking,
  stores,
  ownStores,
  onToggle,
  onPickOpen,
  onPick,
  onForget,
  onDelete,
}: {
  item: GroceryEntry;
  tint: string;
  picking: boolean;
  stores: string[];
  ownStores: string[];
  onToggle: () => void;
  onPickOpen: () => void;
  onPick: (store: string | null) => void;
  onForget: (store: string) => void;
  onDelete?: () => void;
}) {
  const done = item.checked;
  const pickerId = `store-picker-${item.id}`;
  return (
    <li className="flex flex-col px-4 py-3">
      <div className="flex items-center gap-3">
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
      </div>
      {!done && (
        <div className="mt-1 pl-[5.25rem]">
          <button
            type="button"
            onClick={onPickOpen}
            aria-expanded={picking}
            aria-controls={pickerId}
            className={`rounded-full px-2.5 py-0.5 text-sm font-semibold ${
              item.store
                ? "bg-accent-soft text-accent-ink hover:bg-accent hover:text-accent-fg"
                : "text-muted underline underline-offset-4 hover:text-accent-ink"
            }`}
          >
            {item.store ? (
              <>
                <span className="sr-only">Store: </span>
                {item.store} <span aria-hidden>▾</span>
              </>
            ) : (
              "Pick a store"
            )}
          </button>
        </div>
      )}
      {picking && !done && (
        <StorePicker
          id={pickerId}
          item={item}
          stores={stores}
          ownStores={ownStores}
          onPick={onPick}
          onForget={onForget}
        />
      )}
    </li>
  );
}

/** Where to buy one item: the offered stores, the user's own (which they can forget), or a new one. */
function StorePicker({
  id,
  item,
  stores,
  ownStores,
  onPick,
  onForget,
}: {
  id: string;
  item: GroceryEntry;
  stores: string[];
  ownStores: string[];
  onPick: (store: string | null) => void;
  onForget: (store: string) => void;
}) {
  const [typed, setTyped] = useState("");
  const own = new Set(ownStores);
  return (
    <div id={id} className="mt-3 flex flex-col gap-3 rounded-2xl bg-accent-soft p-3">
      <p className="text-sm font-bold">
        Where will you buy <span className="capitalize">{item.name}</span>? We&apos;ll remember it next time.
      </p>
      <ul className="flex flex-wrap gap-2">
        {stores.map((store) => {
          const on = item.store === store;
          return (
            <li key={store} className="flex items-center">
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onPick(on ? null : store)}
                className={`rounded-full border-2 px-3 py-1 text-sm font-semibold ${
                  on
                    ? "border-accent bg-accent text-accent-fg"
                    : "border-border bg-card text-accent-ink hover:border-accent"
                }`}
              >
                {on && <span aria-hidden>✓ </span>}
                {store}
              </button>
              {own.has(store) && (
                <button
                  type="button"
                  onClick={() => onForget(store)}
                  aria-label={`Forget ${store}`}
                  title={`Forget ${store}`}
                  className="grid size-8 place-items-center rounded-full text-lg leading-none text-muted hover:bg-danger-soft hover:text-danger"
                >
                  ×
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const store = typed.trim();
          if (store) onPick(store);
        }}
      >
        <label htmlFor={`${id}-new`} className="sr-only">
          Another store
        </label>
        <input
          id={`${id}-new`}
          className="input flex-1 py-2"
          placeholder="Another store: Costco, H Mart…"
          value={typed}
          maxLength={40}
          onChange={(e) => setTyped(e.target.value)}
        />
        <button type="submit" className="btn-secondary shrink-0" disabled={!typed.trim()}>
          Add
        </button>
      </form>
      {item.store && (
        <button
          type="button"
          onClick={() => onPick(null)}
          className="self-start text-sm font-semibold text-muted underline underline-offset-4 hover:text-danger"
        >
          No store
        </button>
      )}
    </div>
  );
}
