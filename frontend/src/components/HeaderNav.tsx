"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useWeek } from "@/lib/week";

import { SyncMenu } from "./favorites/SyncMenu";

function useLinks() {
  const week = useWeek();
  return [
    // The count appears once recipes are added.
    { href: "/week", label: `My week${week && week.length > 0 ? ` (${week.length})` : ""}` },
    { href: "/groceries", label: "Groceries" },
    { href: "/history", label: "History" },
  ];
}

/** Wide screens: the links in a row, then the sync code dropdown. */
export function HeaderLinks() {
  const links = useLinks();
  const path = usePathname();
  return (
    <nav aria-label="Main" className="ml-auto hidden items-center whitespace-nowrap lg:flex">
      {links.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          aria-current={path === l.href ? "page" : undefined}
          className="shrink-0 rounded-lg px-3 py-2 text-base font-bold text-accent-fg underline-offset-4 hover:underline aria-[current=page]:underline"
        >
          {l.label}
        </Link>
      ))}
      <SyncMenu />
    </nav>
  );
}

/** Phones and tablets: a menu button at the top right with the same links and the sync code. */
export function HeaderMenu() {
  const links = useLinks();
  const path = usePathname();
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

  return (
    <div ref={root} className="relative ml-auto shrink-0 lg:hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="header-menu"
        aria-label={open ? "Close menu" : "Open menu"}
        className="grid size-11 place-items-center rounded-xl text-accent-fg hover:bg-accent-hover"
      >
        <svg viewBox="0 0 24 24" aria-hidden className="size-7" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round">
          {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
      </button>
      {open && (
        <div
          id="header-menu"
          className="card absolute top-full right-0 z-40 mt-2 flex w-[min(20rem,calc(100vw-2rem))] flex-col gap-1 p-2 shadow-lg"
        >
          <nav aria-label="Main">
            <ul className="flex flex-col">
              {links.map((l) => (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    aria-current={path === l.href ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className="block rounded-xl px-3 py-3 font-bold text-foreground hover:bg-accent-soft aria-[current=page]:bg-accent-soft"
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="border-t border-border pt-1">
            <SyncMenu inMenu />
          </div>
        </div>
      )}
    </div>
  );
}
