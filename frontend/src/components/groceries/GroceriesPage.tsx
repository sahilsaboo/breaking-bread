"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { api, ApiError, type GroceryEntry, type GroceryList, type ItemStoreChecks, type StoreHint } from "@/lib/api";
import { saveDevice, useDevice } from "@/lib/device";
import { approxMoney } from "@/lib/format";
import {
  groupItems,
  listAsText,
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
 * store instead of by recipe (docs/decisions.md #26). Store guesses flag a pick a
 * store probably can't fill and suggest a store already on the list (#27).
 */

/** A hint and the store the item had when it was worked out, so a stale one isn't shown. */
type ShownHint = { hint: StoreHint; store: string | null };
export function GroceriesPage({ shareToken }: { shareToken?: string } = {}) {
  const device = useDevice();
  // A list opened from someone's share link (docs/decisions.md #28) is reached by
  // "gl_<token>" instead of a device id; this browser's own device isn't involved.
  const sharedId = shareToken ? `gl_${shareToken}` : null;
  const listId = sharedId ?? device?.device_id ?? null;
  const [gone, setGone] = useState(false);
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
  const [hints, setHints] = useState<Record<string, ShownHint>>({});
  // Bumped when every change has reached the server, so hints are asked for only
  // then: asking right after a tap would get an answer from before it was saved.
  const [settled, setSettled] = useState(0);
  const hintsFor = useRef("");
  // "Pick stores" mode: tap items to select them, then one store for all of them.
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());

  const apply = useCallback((deviceId: string, list: GroceryList) => setLoaded({ deviceId, list }), []);

  /** Run a call against this list: the shared one, or this browser's own (made if needed). */
  const onList = useCallback(
    <T,>(call: (id: string) => Promise<T>): Promise<T> => (sharedId ? call(sharedId) : withDevice(call)),
    [sharedId],
  );

  const reload = useCallback(() => {
    if (!listId) return;
    const n = ++latest.current;
    api
      .groceries(listId)
      .then((list) => n === latest.current && apply(listId, list))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) {
          // A shared link that was turned off; or our device was cleaned up (nothing is saved for it).
          if (sharedId) setGone(true);
          else saveDevice(null);
        } else setError(err instanceof ApiError ? err.message : "Couldn't load your grocery list.");
      });
  }, [listId, sharedId, apply]);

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
      const list = await onList((id) => {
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
      if (pending.current === 0) setSettled((n) => n + 1);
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

  /** Several items to one store (null: none) in one request; same-name items move too, as on the server. */
  function pickStores(ids: string[], store: string | null) {
    if (ids.length === 0) return;
    setLoaded((l) => {
      if (!l) return l;
      const keys = new Set(l.list.items.filter((i) => ids.includes(i.id)).map((i) => nameKey(i.name)));
      return { ...l, list: { ...l.list, items: l.list.items.map((i) => (keys.has(nameKey(i.name)) ? { ...i, store } : i)) } };
    });
    change(null, (id) => api.setGroceryStores(id, ids, store));
  }

  function toggleSelected(ids: string[], on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  function startSelecting() {
    setPicking(null);
    setSelecting(true);
  }

  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }

  function forgetStore(store: string) {
    change(null, (id) => api.forgetGroceryStore(id, store));
  }

  function switchView(next: GroceryView) {
    setPicking(null);
    setGroceryView(next);
  }

  const list = !sharedId && device === null ? EMPTY : listId && loaded?.deviceId === listId ? loaded.list : null;

  // Which items go to which stores; the hints are asked for again when it changes.
  const hintKey = list
    ? list.items
        .filter((i) => !i.checked)
        .map((i) => `${i.id}@${i.store ?? ""}`)
        .sort()
        .join("|")
    : "";
  const deviceId = listId;
  useEffect(() => {
    if (!deviceId || !hintKey) return;
    // Wait for quick picks to settle; the first look at an item can take a few seconds.
    const timer = setTimeout(() => {
      // A change is still saving (its end asks again), or these picks were already asked about.
      if (pending.current > 0 || hintsFor.current === hintKey) return;
      hintsFor.current = hintKey;
      // "<item id>@<store>"; ids never contain "@", store names might.
      const stores = Object.fromEntries(
        hintKey.split("|").map((p) => [p.slice(0, p.indexOf("@")), p.slice(p.indexOf("@") + 1)]),
      );
      api
        .groceryStoreHints(deviceId)
        .then((r) =>
          setHints(Object.fromEntries(r.hints.map((h) => [h.item_id, { hint: h, store: stores[h.item_id] || null }]))),
        )
        .catch(() => {
          hintsFor.current = ""; // Hints are extra; the list works without them. Try again next change.
        });
    }, 700);
    return () => clearTimeout(timer);
  }, [deviceId, hintKey, settled]);
  const localWeek = week && week.length > 0 ? weekRequest() : null;
  const hasWeekItems = list?.items.some((i) => i.source === "week") ?? false;
  const anyChecked = list?.items.some((i) => i.checked) ?? false;
  // Items with a "Likely at" suggestion showing, by store, for "Use suggested stores".
  const suggested = new Map<string, string[]>();
  for (const item of list?.items ?? []) {
    const store = shownHint(hints[item.id], item)?.suggested_store;
    if (store) suggested.set(store, [...(suggested.get(store) ?? []), item.id]);
  }
  const suggestedCount = [...suggested.values()].reduce((n, ids) => n + ids.length, 0);
  // Selected items still on the list and not checked off (the list can change underneath).
  const selectedIds = (list?.items ?? []).filter((i) => !i.checked && selected.has(i.id)).map((i) => i.id);

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="flex items-center gap-3 text-3xl font-extrabold tracking-tight">
          <MonoIllustration name="shopping-cart" size={48} />
          {sharedId ? "Shared grocery list" : "Groceries"}
        </h1>
        {/* A stopped link has nothing to check off; the card below explains. */}
        {!gone && (
          <p className="mt-2 text-muted">
            {sharedId
              ? "Someone shared their shopping list with you. Check things off, add items, or pick stores; they see your changes too."
              : "Your shopping list. Check things off in the store. It's kept with your sync code, so it opens on your phone too."}
          </p>
        )}
      </header>

      {error && <Notice tone="danger">{error}</Notice>}

      {gone ? (
        <div className="card flex flex-col items-start gap-3">
          <p className="font-bold">This shared list isn&apos;t available.</p>
          <p className="text-muted">The person who shared it turned the link off, or the link is wrong. Ask them for a new one.</p>
          <Link href="/groceries" className="btn-secondary sm:w-auto">
            Go to my own list
          </Link>
        </div>
      ) : list === null ? (
        <p className="text-muted">Loading your list…</p>
      ) : (
        <>
          {list.items.length > 0 || !sharedId ? (
            <ShareTools list={list} canShare={!sharedId} />
          ) : null}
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

          {!sharedId && localWeek && !hasWeekItems && (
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
              <div className="flex flex-wrap items-center gap-2">
                <div role="group" aria-label="Show the list" className="flex gap-1 rounded-full bg-accent-soft p-1">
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
                {!selecting && (
                  <button type="button" className="btn-secondary py-1.5 text-sm" onClick={startSelecting}>
                    Pick stores for several
                  </button>
                )}
                {!selecting && suggestedCount > 0 && (
                  <button
                    type="button"
                    className="btn-secondary py-1.5 text-sm"
                    title="Our guesses from what each store usually sells, not live stock"
                    onClick={() => suggested.forEach((ids, store) => pickStores(ids, store))}
                  >
                    Use {suggestedCount} suggested {suggestedCount === 1 ? "store" : "stores"}
                  </button>
                )}
              </div>
              {selecting && (
                <p className="text-muted">Tap items to select them, then pick a store at the bottom of the screen.</p>
              )}
              {!selecting && view === "store" && !list.items.some((i) => i.store) && (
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
                  {selecting ? (
                    <SelectAll
                      ids={section.items.filter((i) => !i.checked).map((i) => i.id)}
                      selected={selected}
                      onChange={toggleSelected}
                    />
                  ) : view === "store" ? (
                    section.remaining > 0 && (
                      <span className="text-sm font-semibold text-muted tabular-nums">
                        {approxMoney(section.remaining)} left
                      </span>
                    )
                  ) : section.id === "week" ? (
                    sharedId ? null : (
                      <Link href="/week" className="text-sm font-semibold text-accent-ink underline underline-offset-4">
                        Change my week
                      </Link>
                    )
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
                      selecting={selecting}
                      selected={selected.has(item.id)}
                      onSelect={() => toggleSelected([item.id], !selected.has(item.id))}
                      hint={shownHint(hints[item.id], item)}
                      onPickOpen={() => setPicking(picking === item.id ? null : item.id)}
                      loadChecks={() => onList((id) => api.groceryItemStores(id, item.id))}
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

          {selecting && (
            <>
              {/* Room to scroll the last items above the store bar. */}
              <div aria-hidden className="h-44" />
              <StoreBar
                stores={list.stores}
                count={selectedIds.length}
                onPick={(store) => {
                  pickStores(selectedIds, store);
                  setSelected(new Set());
                }}
                onDone={stopSelecting}
              />
            </>
          )}

          {anyChecked && !selecting && (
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
  hint,
  selecting,
  selected,
  onSelect,
  onToggle,
  onPickOpen,
  loadChecks,
  onPick,
  onForget,
  onDelete,
}: {
  item: GroceryEntry;
  tint: string;
  picking: boolean;
  stores: string[];
  ownStores: string[];
  hint: StoreHint | null;
  selecting: boolean;
  selected: boolean;
  onSelect: () => void;
  onToggle: () => void;
  onPickOpen: () => void;
  loadChecks: () => Promise<ItemStoreChecks>;
  onPick: (store: string | null) => void;
  onForget: (store: string) => void;
  onDelete?: () => void;
}) {
  const done = item.checked;
  const pickerId = `store-picker-${item.id}`;
  // While picking stores for several, the box selects the item instead of checking it off.
  const choosing = selecting && !done;
  return (
    <li className={`flex flex-col px-4 py-3 ${selected ? "bg-accent-soft" : ""}`}>
      <div className="flex items-center gap-3">
        <label className={`flex min-w-0 flex-1 items-center gap-3 ${selecting && done ? "" : "cursor-pointer"}`}>
          {choosing ? (
            <input
              type="checkbox"
              className="size-6 shrink-0 accent-accent"
              checked={selected}
              onChange={onSelect}
              aria-label={`Select ${item.name}`}
            />
          ) : (
            <input
              type="checkbox"
              className="size-6 shrink-0 accent-accent"
              checked={done}
              onChange={onToggle}
              disabled={selecting}
            />
          )}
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
        {onDelete && !selecting && (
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
      {choosing && item.store && <p className="mt-1 pl-[5.25rem] text-sm text-muted">At {item.store}</p>}
      {!done && !selecting && (
        <div className="mt-1 pl-[5.25rem]">
          <button
            type="button"
            onClick={onPickOpen}
            aria-expanded={picking}
            aria-controls={pickerId}
            className={`rounded-full py-0.5 text-sm font-semibold ${
              item.store
                ? "bg-accent-soft px-2.5 text-accent-ink hover:bg-accent hover:text-accent-fg"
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
          {!item.store && hint?.suggested_store && (
            <button
              type="button"
              onClick={() => onPick(hint.suggested_store!)}
              title="A guess from what the store usually sells, not live stock"
              className="ml-2 rounded-full border-2 border-border bg-card px-2.5 py-0.5 text-sm font-semibold text-accent-ink hover:border-accent hover:bg-accent-soft"
            >
              <span aria-hidden>+ </span>Likely at {hint.suggested_store}
            </button>
          )}
          {item.store && hint?.unlikely && (
            <p className="mt-1 text-sm text-warn">
              <span aria-hidden>⚠ </span>
              {item.store} may not carry this{hint.note ? `: ${lowerFirst(hint.note)}` : ""}. A guess, not live stock.
            </p>
          )}
        </div>
      )}
      {picking && !done && !selecting && (
        <StorePicker
          id={pickerId}
          item={item}
          stores={stores}
          ownStores={ownStores}
          loadChecks={loadChecks}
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
  loadChecks,
  onPick,
  onForget,
}: {
  id: string;
  item: GroceryEntry;
  stores: string[];
  ownStores: string[];
  loadChecks: () => Promise<ItemStoreChecks>;
  onPick: (store: string | null) => void;
  onForget: (store: string) => void;
}) {
  const [typed, setTyped] = useState("");
  // Which stores probably don't carry it (null while checking; {} if the check failed).
  const [unlikely, setUnlikely] = useState<Record<string, string | null> | null>(null);
  const own = new Set(ownStores);
  const load = useRef(loadChecks);

  useEffect(() => {
    let live = true;
    load
      .current()
      .then((r) => {
        if (!live) return;
        setUnlikely(Object.fromEntries(r.checks.filter((c) => c.carries === "unlikely").map((c) => [c.store, c.note ?? null])));
      })
      .catch(() => live && setUnlikely({}));
    return () => {
      live = false;
    };
  }, []);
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
                className={`border-2 px-3 py-1 text-left text-sm font-semibold ${
                  unlikely && store in unlikely ? "rounded-2xl" : "rounded-full"
                } ${
                  on
                    ? "border-accent bg-accent text-accent-fg"
                    : "border-border bg-card text-accent-ink hover:border-accent"
                }`}
              >
                {on && <span aria-hidden>✓ </span>}
                {store}
                {unlikely && store in unlikely && (
                  <span className={`block text-xs font-medium ${on ? "" : "text-warn"}`}>
                    may not carry it{unlikely[store] ? `: ${lowerFirst(unlikely[store]!)}` : ""}
                  </span>
                )}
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
          placeholder="Another store"
          value={typed}
          maxLength={40}
          onChange={(e) => setTyped(e.target.value)}
        />
        <button type="submit" className="btn-secondary shrink-0" disabled={!typed.trim()}>
          Add
        </button>
      </form>
      <p className="text-xs text-muted">
        {unlikely === null ? "Checking which stores usually carry it…" : "Store guesses are estimates, not live stock."}
      </p>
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

/** A hint that still fits the item: a suggestion only while it has no store, a warning only for the store it was about. */
function shownHint(shown: ShownHint | undefined, item: GroceryEntry): StoreHint | null {
  if (!shown || item.checked) return null;
  if (shown.hint.suggested_store) return item.store ? null : shown.hint;
  return shown.hint.unlikely && item.store === shown.store ? shown.hint : null;
}

function lowerFirst(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** "Select all" for a section's items (or "Unselect all" once they all are). */
function SelectAll({
  ids,
  selected,
  onChange,
}: {
  ids: string[];
  selected: Set<string>;
  onChange: (ids: string[], on: boolean) => void;
}) {
  if (ids.length === 0) return null;
  const all = ids.every((id) => selected.has(id));
  return (
    <button
      type="button"
      onClick={() => onChange(ids, !all)}
      className="text-sm font-semibold text-accent-ink underline underline-offset-4"
    >
      {all ? "Unselect all" : "Select all"}
    </button>
  );
}

/** Pinned to the bottom while picking stores for several: one tap puts every selected item at a store. */
function StoreBar({
  stores,
  count,
  onPick,
  onDone,
}: {
  stores: string[];
  count: number;
  onPick: (store: string | null) => void;
  onDone: () => void;
}) {
  const [typed, setTyped] = useState("");
  const none = count === 0;
  return (
    <div
      role="region"
      aria-label="Pick a store for the selected items"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_16px_-6px_rgb(23_75_76/0.2)]"
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 sm:px-2">
        <div className="flex items-center justify-between gap-2">
          <p className="font-bold" aria-live="polite">
            {none ? "Tap items to select them" : `Buy ${count} ${count === 1 ? "item" : "items"} at:`}
          </p>
          <button type="button" className="btn-secondary py-1 text-sm" onClick={onDone}>
            Done
          </button>
        </div>
        <ul className="flex gap-2 overflow-x-auto pb-1">
          {stores.map((store) => (
            <li key={store} className="shrink-0">
              <button
                type="button"
                disabled={none}
                onClick={() => onPick(store)}
                className="rounded-full border-2 border-border bg-card px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-accent-ink hover:border-accent hover:bg-accent-soft disabled:opacity-50"
              >
                {store}
              </button>
            </li>
          ))}
          <li className="shrink-0">
            <button
              type="button"
              disabled={none}
              onClick={() => onPick(null)}
              className="rounded-full px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-muted underline underline-offset-4 disabled:opacity-50"
            >
              No store
            </button>
          </li>
        </ul>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const store = typed.trim();
            if (store && !none) {
              onPick(store);
              setTyped("");
            }
          }}
        >
          <label htmlFor="store-bar-new" className="sr-only">
            Another store
          </label>
          <input
            id="store-bar-new"
            className="input flex-1 py-2"
            placeholder="Another store"
            value={typed}
            maxLength={40}
            onChange={(e) => setTyped(e.target.value)}
          />
          <button type="submit" className="btn-secondary shrink-0" disabled={none || !typed.trim()}>
            Add
          </button>
        </form>
      </div>
    </div>
  );
}

/** "Share list" (owner only: makes a link anyone can use to change this list) and "Copy as text". */
function ShareTools({ list, canShare }: { list: GroceryList; canShare: boolean }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<"text" | "link" | null>(null);
  const [fallback, setFallback] = useState<string | null>(null);

  async function copy(text: string, what: "text" | "link") {
    try {
      await navigator.clipboard.writeText(text);
      setFallback(null);
      setCopied(what);
      setTimeout(() => setCopied((c) => (c === what ? null : c)), 2000);
    } catch {
      setFallback(text); // No clipboard access: show it to copy by hand.
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {canShare && (
          <button
            type="button"
            className="btn-secondary py-1.5 text-sm"
            aria-expanded={open}
            aria-controls="share-panel"
            onClick={() => setOpen((o) => !o)}
          >
            Share list
          </button>
        )}
        {list.items.some((i) => !i.checked) && (
          <button type="button" className="btn-secondary py-1.5 text-sm" onClick={() => copy(listAsText(list), "text")}>
            {copied === "text" ? "Copied!" : "Copy as text"}
          </button>
        )}
      </div>
      {open && <SharePanel copied={copied === "link"} onCopy={(link) => copy(link, "link")} onClose={() => setOpen(false)} />}
      {fallback !== null && (
        <div className="flex flex-col gap-2">
          <label htmlFor="copy-fallback" className="text-sm font-semibold">
            Copying isn&apos;t allowed here. Select this and copy it:
          </label>
          <textarea
            id="copy-fallback"
            readOnly
            rows={Math.min(10, fallback.split("\n").length)}
            className="input font-mono text-sm"
            value={fallback}
            onFocus={(e) => e.target.select()}
          />
        </div>
      )}
    </div>
  );
}

function SharePanel({
  copied,
  onCopy,
  onClose,
}: {
  copied: boolean;
  onCopy: (link: string) => void;
  onClose: () => void;
}) {
  const [link, setLink] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const canShareNatively = typeof navigator !== "undefined" && typeof navigator.share === "function";

  useEffect(() => {
    let live = true;
    withDevice((id) => api.shareGroceries(id))
      .then((s) => live && setLink(`${window.location.origin}${s.path}`))
      .catch((err) => live && setProblem(err instanceof ApiError ? err.message : "Couldn't make a link. Try again."));
    return () => {
      live = false;
    };
  }, []);

  async function stop() {
    setStopping(true);
    try {
      await withDevice((id) => api.stopSharingGroceries(id));
      onClose();
    } catch (err) {
      setProblem(err instanceof ApiError ? err.message : "Couldn't stop sharing. Try again.");
      setStopping(false);
    }
  }

  return (
    <div id="share-panel" className="card flex flex-col gap-3">
      <p className="font-bold">Share this list</p>
      <p className="text-sm text-muted">
        Anyone with the link can see and change this list: check things off, add items, and pick stores. They
        won&apos;t see your favorites or history. Turn it off anytime.
      </p>
      {problem && <Notice tone="danger">{problem}</Notice>}
      {link ? (
        <>
          <label htmlFor="share-link" className="sr-only">
            Share link
          </label>
          <input
            id="share-link"
            readOnly
            className="input py-2 text-sm"
            value={link}
            onFocus={(e) => e.target.select()}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-primary py-2 sm:w-auto" onClick={() => onCopy(link)}>
              {copied ? "Copied!" : "Copy link"}
            </button>
            {canShareNatively && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() =>
                  navigator.share({ title: "Our grocery list", text: "Here's our grocery list:", url: link }).catch(() => undefined)
                }
              >
                Share…
              </button>
            )}
            <button
              type="button"
              className="text-sm font-semibold text-muted underline underline-offset-4 hover:text-danger"
              disabled={stopping}
              onClick={stop}
            >
              {stopping ? "Turning off…" : "Stop sharing"}
            </button>
          </div>
        </>
      ) : (
        !problem && <p className="text-sm text-muted">Making a link…</p>
      )}
    </div>
  );
}
