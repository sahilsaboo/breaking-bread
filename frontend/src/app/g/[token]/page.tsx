import type { Metadata } from "next";

import { GroceriesPage } from "@/components/groceries/GroceriesPage";

export const metadata: Metadata = {
  title: "Shared grocery list | Breaking Bread",
  description: "A grocery list someone shared with you.",
  robots: { index: false },
};

/** Where grocery list share links land (docs/decisions.md #28). */
export default async function SharedGroceries({ params }: PageProps<"/g/[token]">) {
  const { token } = await params;
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-2 pb-12 sm:px-6">
      <GroceriesPage shareToken={token} />
    </div>
  );
}
