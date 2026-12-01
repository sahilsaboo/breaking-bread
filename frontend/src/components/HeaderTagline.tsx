"use client";

import { usePathname } from "next/navigation";

/** The header's greeting, shown on the home page only. */
export function HeaderTagline() {
  if (usePathname() !== "/") return null;
  return (
    // Next to the logo, taking the room between it and the links (or the menu
    // button); it wraps onto two lines when that room is narrow.
    <p className="min-w-0 flex-1 text-left text-base leading-tight font-extrabold tracking-tight text-balance text-accent-fg sm:text-xl xl:text-2xl">
      What&apos;s Cookin Good Lookin?
    </p>
  );
}
