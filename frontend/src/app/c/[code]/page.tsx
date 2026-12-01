import type { Metadata } from "next";

import { CookAlongLanding } from "@/components/cook/CookAlongLanding";

export const metadata: Metadata = {
  title: "Cook along | Breaking Bread",
  description: "A friend invited you to cook a recipe together, one easy step at a time.",
};

/** Where cook-along invite links land (docs/decisions.md #20). */
export default async function CookAlongPage({ params }: PageProps<"/c/[code]">) {
  const { code } = await params;
  return (
    <div className="mx-auto w-full max-w-xl px-4 pt-2 pb-12">
      <CookAlongLanding code={code.toUpperCase()} />
    </div>
  );
}
