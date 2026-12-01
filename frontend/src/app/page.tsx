import Link from "next/link";

import { MonoIllustration } from "@/components/Illustration";
import { FavoritesPanel, SyncBar } from "@/components/favorites/FavoritesPanel";
import { ReadyRecipes } from "@/components/favorites/ReadyRecipes";

// The front door, one column across the full page width: a slim sync-code
// line, start a new meal, your favorites as a row of cards (hidden until you
// save one), then find a recipe by mood or pick a popular one.
export default function Landing() {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-10 px-4 pt-2 pb-12 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-4">
        <SyncBar />
        <section className="mx-auto w-full max-w-2xl text-center">
          <MonoIllustration name="cooking" size={72} className="mx-auto -rotate-3 border-2 border-accent-soft shadow-sm" />
          <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-balance">Cook the recipes you see online</h1>
          <p className="mt-3 text-muted text-balance">
            Turn a TikTok or Reel into a grocery list with prices, and cook it one easy step at a time.
          </p>
          <Link href="/new" className="btn-primary mt-6 inline-block w-full">
            Make a meal from a video
          </Link>
        </section>
      </div>

      <FavoritesPanel />

      <ReadyRecipes />
    </div>
  );
}
