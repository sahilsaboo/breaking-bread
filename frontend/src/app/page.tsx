import Link from "next/link";

import { MonoIllustration } from "@/components/Illustration";
import { FavoritesPanel } from "@/components/favorites/FavoritesPanel";
import { ReadyRecipes } from "@/components/favorites/ReadyRecipes";

// The front door. Wide screens: your favorites and sync code on the left,
// start a new meal or pick a popular recipe on the right. Phones: start a
// meal first, then favorites, then popular recipes.
export default function Landing() {
  return (
    <div className="mx-auto grid w-full max-w-7xl gap-10 px-4 pt-2 pb-12 sm:px-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:gap-14 lg:px-8">
      <div className="flex flex-col gap-10 lg:col-start-2 lg:row-start-1">
        <section className="pt-4 text-center">
          <MonoIllustration
            name="cooking"
            size={72}
            className="mx-auto -rotate-3 border-2 border-accent-soft shadow-sm"
          />
          <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-balance">
            Cook the recipes you see online
          </h1>
          <p className="mt-3 text-muted text-balance">
            Turn a TikTok or Reel into a grocery list with prices, and cook it one easy step at a time.
          </p>
          <Link href="/new" className="btn-primary mt-6 inline-block w-full">
            Make a meal from a video
          </Link>
        </section>
        <div className="hidden lg:block">
          <ReadyRecipes />
        </div>
      </div>

      <aside className="lg:col-start-1 lg:row-start-1 lg:border-r lg:border-border lg:pr-8 lg:pt-4">
        <FavoritesPanel />
      </aside>

      <div className="lg:hidden">
        <ReadyRecipes />
      </div>
    </div>
  );
}
