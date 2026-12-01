// This browser's favorites identity: a random device id from the backend and
// the two-word sync code (e.g. CrispyBasil) that restores it anywhere. Kept
// in localStorage; there are no accounts (docs/decisions.md #15).
import { useMemo, useSyncExternalStore } from "react";

import { api, type Device } from "./api";

const STORAGE_KEY = "breaking-bread-device";
// The device this browser used before its last switch, so a wrong code can be undone.
const PREVIOUS_KEY = "breaking-bread-previous-device";
const CHANGED = "breaking-bread-device-changed";

function raw(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null; // Private windows can block storage.
  }
}

function parse(value: string | null): Device | null {
  try {
    return value ? (JSON.parse(value) as Device) : null;
  } catch {
    return null;
  }
}

export function savedDevice(): Device | null {
  return parse(raw());
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange); // other tabs
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

// The saved device, kept in sync with saveDevice(). `undefined` while the
// server renders, before the browser's storage can be read.
export function useDevice(): Device | null | undefined {
  const value = useSyncExternalStore<string | null | undefined>(subscribe, raw, () => undefined);
  return useMemo(() => (value === undefined ? undefined : parse(value)), [value]);
}

export function saveDevice(device: Device | null) {
  try {
    if (device) localStorage.setItem(STORAGE_KEY, JSON.stringify(device));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Favorites still work for this visit.
  }
  window.dispatchEvent(new Event(CHANGED));
}

// Made the first time someone saves a recipe, not on every visit.
export async function ensureDevice(): Promise<Device> {
  const existing = savedDevice();
  if (existing) return existing;
  const device = await api.createDevice();
  saveDevice(device);
  return device;
}

export function previousDevice(): Device | null {
  try {
    return parse(localStorage.getItem(PREVIOUS_KEY));
  } catch {
    return null;
  }
}

/** Use `next` from now on, remembering the current device so the user can switch back. */
export function switchDevice(next: Device) {
  const current = savedDevice();
  try {
    if (current && current.device_id !== next.device_id) localStorage.setItem(PREVIOUS_KEY, JSON.stringify(current));
    else if (!current) localStorage.removeItem(PREVIOUS_KEY);
  } catch {
    // Without storage there's nothing to switch back to.
  }
  saveDevice(next);
}
