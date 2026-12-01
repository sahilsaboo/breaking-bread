"use client";

import Link from "next/link";

import { useWeek } from "@/lib/week";

/** Header link to the meal prep page, always shown so people can find it; the count appears once recipes are added. */
export function WeekLink() {
  const week = useWeek();
  return (
    <Link
      href="/week"
      className="shrink-0 rounded-lg px-3 py-2 text-sm font-bold text-accent-fg underline-offset-4 hover:underline sm:text-base"
    >
      My week{week && week.length > 0 ? ` (${week.length})` : ""}
    </Link>
  );
}
