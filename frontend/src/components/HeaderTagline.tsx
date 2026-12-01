"use client";

import { usePathname } from "next/navigation";

/** The header's greeting, shown on the home page only. */
export function HeaderTagline() {
  if (usePathname() !== "/") return null;
  return (
    // The header's middle column (app/layout.tsx), centered on the page.
    <p className="col-start-2 max-w-[16ch] text-center text-lg leading-tight font-extrabold tracking-tight text-balance text-accent-fg sm:max-w-none sm:text-2xl">
      What&apos;s Cookin Good Lookin?
    </p>
  );
}
