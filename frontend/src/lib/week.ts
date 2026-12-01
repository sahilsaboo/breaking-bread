// This browser's meal prep list (docs/decisions.md #17): the recipes picked
// for the week and each one's servings. Kept in localStorage only; the
// backend combines them into one grocery list on request.
import { useMemo, useSyncExternalStore } from "react";

export type WeekItem = { key: string; title: string; source_url: string; servings: number | null };

const STORAGE_KEY = "breaking-bread-week";
const ZIP_KEY = "breaking-bread-zip";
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
  window.dispatchEvent(new Event(CHANGED));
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

export function savedZip(): string {
  try {
    return localStorage.getItem(ZIP_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveZip(zip: string) {
  try {
    localStorage.setItem(ZIP_KEY, zip);
  } catch {
    // Fine to ask again next time.
  }
}
