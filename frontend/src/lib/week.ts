// This browser's meal prep list (docs/decisions.md #17): the recipes picked
// for the week, each one's servings, and the pantry check. Kept in
// localStorage; the backend combines them into one grocery list on request.
// Every change here is also sent to the Groceries list (lib/groceries.ts,
// decision #25); just reading the week never sends it, so an old week on
// another device can't overwrite the list.
import { useMemo, useSyncExternalStore } from "react";

export type WeekItem = { key: string; title: string; source_url: string; servings: number | null };

const STORAGE_KEY = "breaking-bread-week";
const CHANGED = "breaking-bread-week-changed";
export const MAX_WEEK_RECIPES = 10;

function raw(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? "[]";
  } catch {
    return "[]";
  }
}

function parse(value: string): WeekItem[] {
  try {
    const list = JSON.parse(value);
    return Array.isArray(list) ? (list as WeekItem[]) : [];
  } catch {
    return [];
  }
}

function save(items: WeekItem[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Private windows can block storage; the list lasts for this visit only.
  }
  edited();
}

/** After a change made here (not one read from another tab): tell the page, and update Groceries. */
function edited() {
  window.dispatchEvent(new Event(CHANGED));
  // Lazy, since lib/groceries.ts reads the week from this module.
  import("./groceries").then((m) => m.scheduleWeekSync()).catch(() => undefined);
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** The week's recipes; `undefined` while the server renders. */
export function useWeek(): WeekItem[] | undefined {
  const value = useSyncExternalStore<string | undefined>(subscribe, raw, () => undefined);
  return useMemo(() => (value === undefined ? undefined : parse(value)), [value]);
}

export function addToWeek(item: WeekItem): boolean {
  const items = parse(raw());
  if (items.some((i) => i.key === item.key)) return true;
  if (items.length >= MAX_WEEK_RECIPES) return false;
  save([...items, item]);
  return true;
}

export function removeFromWeek(key: string) {
  save(parse(raw()).filter((i) => i.key !== key));
}

export function setWeekServings(key: string, servings: number | null) {
  save(parse(raw()).map((i) => (i.key === key ? { ...i, servings } : i)));
}

// One servings question for the whole week: null = each recipe's own size,
// or a number applied to every meal.
const SERVINGS_KEY = "breaking-bread-week-servings";

function rawServings(): string {
  try {
    return localStorage.getItem(SERVINGS_KEY) ?? "";
  } catch {
    return "";
  }
}

export function useWeekServings(): number | null | undefined {
  const value = useSyncExternalStore<string | undefined>(subscribe, rawServings, () => undefined);
  if (value === undefined) return undefined;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n >= 1 ? n : null;
}

export function setWeekServingsForAll(servings: number | null) {
  try {
    if (servings) localStorage.setItem(SERVINGS_KEY, String(servings));
    else localStorage.removeItem(SERVINGS_KEY);
  } catch {
    // Lasts for this visit only.
  }
  edited();
}

// The pantry check: week ingredient ids the user already has.
const OWNED_KEY = "breaking-bread-week-owned";

function rawOwned(): string {
  try {
    return localStorage.getItem(OWNED_KEY) ?? "[]";
  } catch {
    return "[]";
  }
}

function parseOwned(value: string): string[] {
  try {
    const list = JSON.parse(value);
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Ingredient ids checked as owned; `undefined` while the server renders. */
export function useWeekOwned(): string[] | undefined {
  const value = useSyncExternalStore<string | undefined>(subscribe, rawOwned, () => undefined);
  return useMemo(() => (value === undefined ? undefined : parseOwned(value)), [value]);
}

export function setWeekOwned(ids: string[]) {
  try {
    localStorage.setItem(OWNED_KEY, JSON.stringify([...new Set(ids)].sort()));
  } catch {
    // Lasts for this visit only.
  }
  edited();
}

/** Drop pantry checks for ingredients no longer in the week (saves only if something changed). */
export function pruneWeekOwned(valid: Set<string>) {
  const ids = parseOwned(rawOwned());
  if (ids.some((id) => !valid.has(id))) setWeekOwned(ids.filter((id) => valid.has(id)));
}

/** What POST /api/week needs for this browser's week, or null when it's empty. */
export function weekRequest(): { zip_code: null; recipes: { key: string; servings: number | null }[]; owned: string[] } | null {
  const items = parse(raw());
  if (items.length === 0) return null;
  const n = Number.parseInt(rawServings(), 10);
  const all = Number.isFinite(n) && n >= 1 ? n : null;
  return {
    zip_code: null, // ZIP step hidden until a real price source exists (decision #19)
    recipes: items.map((i) => ({ key: i.key, servings: all ?? i.servings })),
    owned: parseOwned(rawOwned()),
  };
}
