"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { api, ApiError, pathAfterCreate, type SharedRecipe } from "@/lib/api";

import { MonoIllustration } from "./Illustration";
import { Notice } from "./Notice";
import { Spinner } from "./Spinner";

export function SharedRecipeLanding({ recipeKey }: { recipeKey: string }) {
  const router = useRouter();
  const [recipe, setRecipe] = useState<SharedRecipe | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    api
      .sharedRecipe(recipeKey)
      .then(setRecipe)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Couldn't load this recipe."));
  }, [recipeKey]);

  async function open() {
    if (!recipe) return;
    setOpening(true);
    setError(null);
    try {
      router.push(pathAfterCreate(await api.createRecipe({ url: recipe.source_url })));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't open this recipe. Try again.");
      setOpening(false);
    }
  }

  if (error && !recipe) {
    return (
      <Notice tone="danger" title="This recipe isn't here anymore">
        {error}{" "}
        <Link href="/" className="font-medium underline">
          See popular recipes
        </Link>
      </Notice>
    );
  }
  if (!recipe) return <p className="text-muted">Loading the recipe… (this can take up to a minute)</p>;

  return (
    <div className="card flex flex-col items-center gap-4 p-6 text-center">
      <p className="text-sm font-semibold text-sorbet-ink">A friend shared a recipe with you</p>
      {recipe.thumbnail_url ? (
        <Image
          src={recipe.thumbnail_url}
          alt=""
          width={160}
          height={200}
          sizes="160px"
          className="h-50 w-40 rounded-2xl bg-accent-soft object-cover"
        />
      ) : (
        <MonoIllustration name="fork-and-knife-with-plate" size={96} tint="bg-accent-soft" />
      )}
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-balance">{recipe.title}</h1>
        {recipe.creator && <p className="mt-1 text-sm text-muted">@{recipe.creator}</p>}
      </div>
      <p className="text-muted">Get a grocery list with prices, then cook it one easy step at a time.</p>
      <button type="button" className="btn-primary" onClick={open} disabled={opening}>
        {opening ? (
          <>
            <Spinner /> Opening…
          </>
        ) : (
          "Make this recipe"
        )}
      </button>
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  );
}
