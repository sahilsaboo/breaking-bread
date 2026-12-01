"use client";

import { usePathname } from "next/navigation";

/** The header's greeting, shown on the home page only. */
export function HeaderTagline() {
  if (usePathname() !== "/") return null;
  return (
    // Phones: its own centered row under the logo and links, so it can't squeeze
    // them. From sm up: the header's middle column (app/layout.tsx), page-centered.
    <p className="col-span-3 row-start-2 text-center text-lg leading-tight font-extrabold tracking-tight text-balance text-accent-fg sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:text-2xl">
      What&apos;s Cookin Good Lookin?
    </p>
  );
}
