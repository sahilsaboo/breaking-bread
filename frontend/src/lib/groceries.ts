// This browser's Groceries list (docs/decisions.md #25), kept on the server under
// the favorites device id so it opens on a phone in the store via the sync code.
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

export type GrocerySection = { id: string; title: string; items: GroceryEntry[] };

/**
 * Items grouped for the page, unchecked first within each group. Grouped by
 * where they came from (My week, each recipe, extras) for now; splitting the
 * list by store (issue #53) is the same grouping by `item.store`.
 */
export function groupItems(list: GroceryList, by: "source" | "store" = "source"): GrocerySection[] {
  const sections = new Map<string, GrocerySection>();
  for (const item of list.items) {
    const id = by === "store" ? (item.store ?? "") : item.source;
    const title =
      by === "store"
        ? (item.store ?? "Any store")
        : item.source === "week"
          ? "From My week"
          : item.source === "extra"
            ? "Extras"
            : (item.source_title ?? "Recipe");
    if (!sections.has(id)) sections.set(id, { id, title, items: [] });
    sections.get(id)!.items.push(item);
  }
  return [...sections.values()].map((s) => ({
    ...s,
    items: [...s.items.filter((i) => !i.checked), ...s.items.filter((i) => i.checked)],
  }));
}
