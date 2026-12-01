import type { Metadata } from "next";

import { SharedRecipeLanding } from "@/components/SharedRecipeLanding";
import type { SharedRecipe } from "@/lib/api";

const backendUrl = (process.env.BACKEND_URL ?? "http://localhost:8000").replace(/\/$/, "");

/** Title and picture for the link preview in texts and chats. Best effort: the
    free backend can take ~50 s to wake, so give up quickly and use the defaults. */
async function lookup(key: string): Promise<SharedRecipe | null> {
  try {
    const r = await fetch(`${backendUrl}/api/recipes/shared/${encodeURIComponent(key)}`, {
      signal: AbortSignal.timeout(4000),
      next: { revalidate: 3600 },
    });
    return r.ok ? ((await r.json()) as SharedRecipe) : null;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: PageProps<"/r/[platform]/[id]">): Promise<Metadata> {
  const { platform, id } = await params;
  const recipe = await lookup(`${platform}:${id}`);
  if (!recipe) return { title: "A recipe on Breaking Bread" };
  const description = "Get the grocery list with prices and cook it one easy step at a time.";
  return {
    title: `${recipe.title} | Breaking Bread`,
    description,
    openGraph: {
      title: recipe.title,
      description,
      siteName: "Breaking Bread",
      images: recipe.thumbnail_url ? [{ url: recipe.thumbnail_url }] : undefined,
    },
  };
}

/** Where share links land: what the recipe is, and one tap to make it. */
export default async function SharedRecipePage({ params }: PageProps<"/r/[platform]/[id]">) {
  const { platform, id } = await params;
  return (
    <div className="mx-auto w-full max-w-xl px-4 pt-2 pb-12">
      <SharedRecipeLanding recipeKey={`${decodeURIComponent(platform)}:${decodeURIComponent(id)}`} />
    </div>
  );
}
