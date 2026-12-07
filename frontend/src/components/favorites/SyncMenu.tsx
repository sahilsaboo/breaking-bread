"use client";

import { useEffect, useRef, useState } from "react";

import type { Device } from "@/lib/api";
import { switchDevice, useDevice } from "@/lib/device";

import { RestoreForm, SwitchOptions } from "./FavoritesPanel";

/**
 * The sync code in the header: the button shows the current code, and opens
 * a dropdown card with what it's for, Switch back / Start fresh, and the box
 * to use another code (rarely needed). Closes on Escape or a click outside.
 * `inMenu`: inside the phone menu (components/HeaderNav.tsx): dark text on the
 * white menu card, and the card opens in place instead of floating.
 */
export function SyncMenu({ inMenu = false }: { inMenu?: boolean }) {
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
        aria-label={device ? `Sync code ${device.sync_code}, options` : "Sync code options"}
        className={
          inMenu
            ? "flex w-full items-center gap-1 rounded-xl px-3 py-3 text-left font-bold text-foreground hover:bg-accent-soft"
            : "flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-bold text-accent-fg underline-offset-4 hover:underline sm:text-base"
        }
      >
        {device ? (
          <>
            {/* The code itself is what people need to see; the rest is in the dropdown. */}
            <span className={inMenu ? "font-normal" : "hidden font-normal sm:inline"}>Sync code:</span>
            <span className="font-mono tracking-wide">{device.sync_code}</span>
          </>
        ) : (
          "Sync code"
        )}
        <span aria-hidden className={`text-xs transition-transform ${open ? "rotate-180" : ""}`}>
          ▾
        </span>
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Sync code"
          className={
            inMenu
              ? "mt-1 flex flex-col gap-4 rounded-xl bg-background p-3 text-sm text-foreground"
              : // whitespace-normal: the header nav is nowrap so its links stay on one line (#118).
                "card absolute top-full right-0 z-40 mt-2 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-4 text-sm whitespace-normal text-foreground shadow-lg"
          }
        >
          {device ? (
            <>
              <p className="text-muted">
                Type <span className="font-mono font-bold text-foreground">{device.sync_code}</span> on another phone or
                laptop, or here after clearing your browser, to get your favorites back.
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
