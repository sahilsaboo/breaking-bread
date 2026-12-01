import type { Metadata } from "next";

import { GroceriesPage } from "@/components/groceries/GroceriesPage";

export const metadata: Metadata = { title: "Groceries | Breaking Bread" };

/** The shopping list (docs/decisions.md #25). */
export default function Groceries() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-2 pb-12 sm:px-6">
      <GroceriesPage />
    </div>
  );
}
