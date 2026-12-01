"use client";

import { useEffect, useRef, useState } from "react";

import type { Device } from "@/lib/api";
import { switchDevice, useDevice } from "@/lib/device";

import { RestoreForm, SwitchOptions } from "./FavoritesPanel";

/**
 * The sync code, tucked into the header since it's rarely needed: a small
 * button that opens a dropdown card with the code, Switch back / Start fresh,
 * and the box to use another code. Closes on Escape or a click outside.
 */
export function SyncMenu() {
  const device = useDevice();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function onPointer(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  if (device === undefined) return null; // the server can't read the browser's storage

  function switched(d: Device) {
    switchDevice(d);
    setOpen(false);
  }

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-bold text-accent-fg underline-offset-4 hover:underline sm:text-base"
      >
        Sync code
        <span aria-hidden className={`text-xs transition-transform ${open ? "rotate-180" : ""}`}>
          ▾
        </span>
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Sync code"
          className="card absolute top-full right-0 z-40 mt-2 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-4 text-sm text-foreground shadow-lg"
        >
          {device ? (
            <>
              <div>
                <p className="text-muted">Your sync code</p>
                <p className="font-mono text-2xl font-bold tracking-wide break-all">{device.sync_code}</p>
              </div>
              <p className="text-muted">
                Type it on another phone or laptop, or here after clearing your browser, to get your favorites back.
                Anyone with the code can see and change them.
              </p>
              <SwitchOptions device={device} onSwitched={switched} />
            </>
          ) : (
            <p className="text-muted">
              Saved favorites on another phone or laptop? Enter that sync code to bring them here.
            </p>
          )}
          <RestoreForm onRestored={switched} currentCode={device?.sync_code ?? null} startOpen />
        </div>
      )}
    </div>
  );
}
