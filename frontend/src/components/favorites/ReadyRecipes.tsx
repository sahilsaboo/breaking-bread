"use client";

import { useEffect, useState } from "react";

import { api, type SharedRecipe } from "@/lib/api";

import { RecipeList } from "./RecipeList";

// Recipes other cooks already made, most saved first. They open instantly.
// Hidden while empty, or if the shared database is off.
export function ReadyRecipes() {
  const [recipes, setRecipes] = useState<SharedRecipe[] | null>(null);

  useEffect(() => {
    api.popularRecipes().then(setRecipes).catch(() => setRecipes([]));
  }, []);

  if (recipes === null) return <p className="text-center text-sm text-muted">Loading recipes…</p>;
  if (recipes.length === 0) return null;
  return (
    <section className="border-t border-border pt-6" aria-labelledby="popular-heading">
      <h2 id="popular-heading" className="text-xl font-extrabold tracking-tight">
        Popular recipes
      </h2>
      <p className="mt-1 mb-4 text-sm text-muted">Already made by other cooks, so they open right away.</p>
      <RecipeList recipes={recipes} label="Popular recipes" />
    </section>
  );
}
