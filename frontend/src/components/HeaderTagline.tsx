"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";

/** Shown about 40% of the time, and always on the server's first render. */
const DEFAULT_TAGLINE = "What's Cookin Good Lookin?";
const DEFAULT_SHARE = 0.4;

/** The rest of the time, one of these at random. Add a line to add a pun. */
const PUNS = [
  "Let's noodle",
  "Don't get lost in the sauce",
  "Say cheese",
  "Lettuce begin",
  "Thyme to cook",
  "Let's get this bread",
  "Feeling saucy",
  "Butter late than never",
  "Cheese the day",
  "Whisk it all",
  "Souper easy",
  "You're one in a melon",
  "Olive you, now cook",
];

// Picked once per page load, so the line doesn't change when you leave the
// home page and come back.
let picked: string | undefined;
function pickTagline(): string {
  if (picked === undefined) {
    picked =
      Math.random() < DEFAULT_SHARE
        ? DEFAULT_TAGLINE
        : PUNS[Math.floor(Math.random() * PUNS.length)];
  }
  return picked;
}

// The pick never changes after it's made, so there is nothing to subscribe to.
const subscribe = () => () => {};

/** The header's greeting, shown on the home page only. */
export function HeaderTagline() {
  // The server (and the browser's first render) show the default; the browser
  // then swaps in its pick. Picking on both sides would show different lines
  // and trip a hydration mismatch.
  const tagline = useSyncExternalStore(subscribe, pickTagline, () => DEFAULT_TAGLINE);
  if (usePathname() !== "/") return null;
  return (
    // Next to the logo, taking the room between it and the links (or the menu
    // button); it wraps onto two lines when that room is narrow.
    <p className="min-w-0 flex-1 text-left text-base leading-tight font-extrabold tracking-tight text-balance text-accent-fg sm:text-xl xl:text-2xl">
      {tagline}
    </p>
  );
}
