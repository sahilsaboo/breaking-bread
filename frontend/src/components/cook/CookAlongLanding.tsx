"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { api, ApiError, type CookAlong } from "@/lib/api";
import { seatFor } from "@/lib/cookalong";

import { MonoIllustration } from "../Illustration";
import { Notice } from "../Notice";
import { JoinForm } from "./CookAlong";

/** "A friend invited you to cook along": who's in, then join and jump into cook mode. */
export function CookAlongLanding({ code }: { code: string }) {
  const router = useRouter();
  const [room, setRoom] = useState<CookAlong | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    api
      .cookAlong(code)
      .then(setRoom)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Couldn't load this cook-along."));
  }, [code]);

  async function openCookMode(current: CookAlong) {
    setOpening(true);
    setError(null);
    try {
      const job = await api.createRecipe({ url: current.source_url });
      if (job.status === "done" && job.recipe_id) {
        const params = new URLSearchParams({ zip: "", room: current.code });
        if (current.servings) params.set("servings", String(current.servings));
        router.push(`/recipes/${job.recipe_id}/cook?${params}`);
      } else {
        router.push(`/jobs/${job.job_id}`);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't open the recipe. Try again.");
      setOpening(false);
    }
  }

  if (error && !room) {
    return (
      <Notice tone="danger" title="Can't join this cook-along">
        {error}{" "}
        <Link href="/" className="font-medium underline">
          Find a recipe
        </Link>
      </Notice>
    );
  }
  if (!room) return <p className="text-muted">Loading the cook-along… (this can take up to a minute)</p>;

  const seated = seatFor(room.code) !== null;
  return (
    <div className="card flex flex-col items-center gap-4 p-6 text-center">
      <MonoIllustration name="cooking" size={72} tint="bg-accent-soft" />
      <p className="text-sm font-semibold text-sorbet-ink">You&apos;re invited to cook along</p>
      <h1 className="text-2xl font-extrabold tracking-tight text-balance">{room.title}</h1>
      <p className="text-muted">
        Everyone cooks at their own pace and sees which step the others are on.
        {room.servings ? ` Making ${room.servings} servings.` : ""}
      </p>
      {room.members.length > 0 && (
        <p className="text-sm">
          <span className="font-bold">Cooking:</span> {room.members.map((m) => m.name).join(", ")}
        </p>
      )}
      {seated ? (
        <button type="button" className="btn-primary" onClick={() => openCookMode(room)} disabled={opening}>
          {opening ? "Opening…" : "Back to cooking"}
        </button>
      ) : (
        <div className="w-full text-left">
          <JoinForm code={room.code} onJoined={() => openCookMode(room)} />
        </div>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  );
}
