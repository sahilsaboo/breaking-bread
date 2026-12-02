// This browser's Groceries list (docs/decisions.md #25), kept on the server under
// the favorites device id so it opens on a phone in the store via the sync code.
import { useSyncExternalStore } from "react";

import { api, ApiError, type GroceryEntry, type GroceryList } from "./api";
import { ensureDevice, saveDevice } from "./device";
import { weekRequest } from "./week";

/** Run `call` with this browser's device, starting a fresh one if the server cleaned it up. */
export async function withDevice<T>(call: (deviceId: string) => Promise<T>): Promise<T> {
  const device = await ensureDevice();
  try {
    return await call(device.device_id);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404 && err.message === "Unknown device.") {
      saveDevice(null);
      return call((await ensureDevice()).device_id);
    }
    throw err;
  }
}

const SYNCED = "breaking-bread-groceries-synced";
let timer: ReturnType<typeof setTimeout> | null = null;

/** Send My week to the Groceries list shortly after it changes (quick edits make one call). */
export function scheduleWeekSync() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    const body = weekRequest();
    withDevice((id) =>
      body ? api.syncWeekGroceries(id, body) : api.clearGrocerySource(id, "week"),
    )
      .then(() => window.dispatchEvent(new Event(SYNCED)))
      .catch(() => undefined); // The week page still works; the list catches up on the next change.
  }, 800);
}

/** Calls `onSynced` whenever this tab finishes sending My week to the list. */
export function onWeekSynced(onSynced: () => void): () => void {
  window.addEventListener(SYNCED, onSynced);
  return () => window.removeEventListener(SYNCED, onSynced);
}

export type GroceryView = "source" | "store";
export type GrocerySection = {
  id: string;
  title: string;
  items: GroceryEntry[];
  /** Approximate cost of the section's priced items not checked off yet. */
  remaining: number;
};

/** id of the "No store yet" section when grouping by store. */
export const NO_STORE = "store:";

/**
 * Items grouped for the page, unchecked first within each group: by where they
 * came from (My week, each recipe, extras), or by the store picked for them
 * (docs/decisions.md #26), in the order the store picker lists stores, with
 * items that have no store last.
 */
export function groupItems(list: GroceryList, by: GroceryView = "source"): GrocerySection[] {
  const sections = new Map<string, GrocerySection>();
  if (by === "store") {
    // Order the sections like the picker; a store missing from it (shouldn't happen) goes after.
    for (const store of list.stores) {
      sections.set(`store:${store}`, { id: `store:${store}`, title: store, items: [], remaining: 0 });
    }
  }
  for (const item of list.items) {
    const id = by === "store" ? `store:${item.store ?? ""}` : item.source;
    const title =
      by === "store"
        ? (item.store ?? "No store yet")
        : item.source === "week"
          ? "From My week"
          : item.source === "extra"
            ? "Extras"
            : (item.source_title ?? "Recipe");
    if (by === "store" && id === NO_STORE) continue; // added last, below
    if (!sections.has(id)) sections.set(id, { id, title, items: [], remaining: 0 });
    sections.get(id)!.items.push(item);
  }
  if (by === "store") {
    const none = list.items.filter((i) => !i.store);
    if (none.length > 0) sections.set(NO_STORE, { id: NO_STORE, title: "No store yet", items: none, remaining: 0 });
  }
  return [...sections.values()]
    .filter((s) => s.items.length > 0)
    .map((s) => ({
      ...s,
      items: [...s.items.filter((i) => !i.checked), ...s.items.filter((i) => i.checked)],
      remaining: Math.round(s.items.reduce((sum, i) => sum + (i.checked ? 0 : (i.line_total ?? 0)), 0) * 100) / 100,
    }));
}

const VIEW_KEY = "breaking-bread-groceries-view";
const VIEW_CHANGED = "breaking-bread-groceries-view-changed";
// Kept here too, so the switch works when the browser won't store it (private mode).
let viewNow: GroceryView | null = null;

function readView(): GroceryView {
  if (viewNow) return viewNow;
  try {
    return localStorage.getItem(VIEW_KEY) === "store" ? "store" : "source";
  } catch {
    return "source";
  }
}

function subscribeView(onChange: () => void) {
  window.addEventListener(VIEW_CHANGED, onChange);
  return () => window.removeEventListener(VIEW_CHANGED, onChange);
}

/** How this browser shows the list: by recipe (the default, also on the server) or by store. */
export function useGroceryView(): GroceryView {
  return useSyncExternalStore<GroceryView>(subscribeView, readView, () => "source");
}

export function setGroceryView(view: GroceryView) {
  viewNow = view;
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    // Private mode: the switch still works for this visit.
  }
  window.dispatchEvent(new Event(VIEW_CHANGED));
}

/** How store picks match items, as on the server: "Chicken  Breast" is "chicken breast". */
export function nameKey(name: string): string {
  return name.toLowerCase().split(/\s+/).filter(Boolean).join(" ");
}

/** The list as plain text for a message or notes app: what's left to buy, by store when stores are set. */
export function listAsText(list: GroceryList): string {
  const left: GroceryList = { ...list, items: list.items.filter((i) => !i.checked) };
  const byStore = left.items.some((i) => i.store);
  const lines = [`Groceries (${approx(list.remaining)} left, estimated)`];
  for (const section of groupItems(left, byStore ? "store" : "source")) {
    lines.push("", section.title);
    for (const i of section.items) {
      const name = i.name.charAt(0).toUpperCase() + i.name.slice(1);
      const count = i.packages && i.packages > 1 ? ` x${i.packages}` : "";
      lines.push(`- ${name}${count}${i.line_total != null ? `, ${approx(i.line_total)}` : ""}`);
    }
  }
  return lines.join("\n");
}

function approx(dollars: number) {
  return `~$${dollars.toFixed(2)}`;
}
