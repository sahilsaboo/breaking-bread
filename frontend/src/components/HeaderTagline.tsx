"use client";

import { usePathname } from "next/navigation";

/** The header's greeting, shown on the home page only. */
export function HeaderTagline() {
  if (usePathname() !== "/") return null;
  return (
    <p className="min-w-0 flex-1 text-center text-lg leading-tight font-extrabold tracking-tight text-balance text-accent-fg sm:text-2xl">
      What&apos;s Cookin Good Lookin?
    </p>
  );
}
