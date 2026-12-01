import type { Metadata } from "next";

import { CookingHistory } from "@/components/history/CookingHistory";

export const metadata: Metadata = { title: "Cooking history | Breaking Bread" };

/** Dishes this browser cooked, with dates (docs/decisions.md #23). */
export default function HistoryPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-2 pb-12 sm:px-6">
      <CookingHistory />
    </div>
  );
}
