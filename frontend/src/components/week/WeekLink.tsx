"use client";

import Link from "next/link";

import { useWeek } from "@/lib/week";

/** Header link to the meal prep page, shown once something is on it. */
export function WeekLink() {
  const week = useWeek();
  if (!week || week.length === 0) return null;
  return (
    <Link
      href="/week"
      className="shrink-0 rounded-lg px-3 py-2 font-bold text-accent-fg underline-offset-4 hover:underline"
    >
      My week ({week.length})
    </Link>
  );
}
