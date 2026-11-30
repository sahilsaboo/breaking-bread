import Link from "next/link";

import { MonoIllustration } from "@/components/Illustration";
import { ReadyRecipes } from "@/components/favorites/ReadyRecipes";

// The front door: start from a video, or pick a recipe someone already made.
export default function Landing() {
  return (
    <>
      <section className="pt-4 pb-8 text-center">
        <MonoIllustration name="cooking" size={72} className="mx-auto -rotate-3 border-2 border-accent-soft shadow-sm" />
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
      <ReadyRecipes />
    </>
  );
}
