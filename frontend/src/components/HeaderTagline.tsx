"use client";

import { usePathname } from "next/navigation";

/** The header's greeting, shown on the home page only. */
export function HeaderTagline() {
  if (usePathname() !== "/") return null;
  return (
    // Below xl: its own centered row under the logo and links, so it can't squeeze
    // them (the links grow up to ~430px with My week, History, and the sync code).
    // From xl (1280px) up: the header's middle column (app/layout.tsx), page-centered.
    <p className="col-span-3 row-start-2 text-center text-lg leading-tight font-extrabold tracking-tight text-balance text-accent-fg sm:text-2xl xl:col-span-1 xl:col-start-2 xl:row-start-1">
      What&apos;s Cookin Good Lookin?
    </p>
  );
}
