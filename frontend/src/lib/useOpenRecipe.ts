"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { api, ApiError, pathAfterCreate, type SharedRecipe } from "./api";

// Opening a shared recipe reuses the normal flow: its video link loads
// instantly because the backend already has it.
export function useOpenRecipe() {
  const router = useRouter();
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function open(recipe: SharedRecipe) {
    setOpening(recipe.key);
    setError(null);
    try {
      const job = await api.createRecipe({ url: recipe.source_url });
      router.push(pathAfterCreate(job));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't open that recipe. Try again.");
      setOpening(null);
    }
  }

  return { opening, error, open };
}
