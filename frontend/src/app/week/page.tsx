import type { Metadata } from "next";

import { WeekPlanner } from "@/components/week/WeekPlanner";

export const metadata: Metadata = { title: "My week | Breaking Bread" };

/** Meal prep: several recipes, one grocery list (docs/decisions.md #17). */
export default function WeekPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-2 pb-12 sm:px-6">
      <WeekPlanner />
    </div>
  );
}
