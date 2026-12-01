"use client";

import { useEffect, useState } from "react";

import { api, ApiError, type Comment } from "@/lib/api";
import { ensureDevice, savedDevice } from "@/lib/device";

const MAX = 500;

function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/**
 * Tips from people who made this recipe: what they learned or did differently
 * (docs/decisions.md #18). `canPost` shows the form, which the "You cooked it!"
 * screen does; the plan page only lists them.
 */
export function RecipeComments({ recipeKey, canPost = false }: { recipeKey: string; canPost?: boolean }) {
  const [comments, setComments] = useState<Comment[] | null>(null);

  useEffect(() => {
    api
      .listComments(recipeKey, savedDevice()?.device_id)
      .then(setComments)
      .catch(() => setComments([])); // Comments are extra; the page works without them.
  }, [recipeKey]);

  async function remove(id: string) {
    const device = savedDevice();
    if (!device) return;
    try {
      await api.deleteComment(device.device_id, id);
      setComments((list) => (list ?? []).filter((c) => c.id !== id));
    } catch {
      // Leave it showing; deleting again later works.
    }
  }

  return (
    <section aria-labelledby="tips-heading" className="flex flex-col gap-3 text-left">
      <div>
        <h2 id="tips-heading" className="text-xl font-extrabold tracking-tight">
          Tips from other cooks{comments && comments.length > 0 ? ` (${comments.length})` : ""}
        </h2>
        {!canPost && (
          <p className="mt-1 text-sm text-muted">Made it? When you finish cooking, share what you learned.</p>
        )}
      </div>

      {canPost && <CommentForm recipeKey={recipeKey} onPosted={(c) => setComments((list) => [c, ...(list ?? [])])} />}

      {comments === null ? (
        <p className="text-sm text-muted">Loading tips…</p>
      ) : comments.length === 0 ? (
        <p className="card text-sm text-muted">No tips yet. Be the first after you cook it.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {comments.map((c) => (
            <li key={c.id} className="card flex flex-col gap-1 p-4">
              <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="font-bold">{c.name || "A cook"}</span>
                <span className="text-muted">{when(c.created_at)}</span>
                {c.mine && (
                  <button
                    type="button"
                    onClick={() => remove(c.id)}
                    className="ml-auto font-semibold text-danger underline-offset-4 hover:underline"
                  >
                    Delete
                  </button>
                )}
              </p>
              <p className="whitespace-pre-line">{c.body}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CommentForm({ recipeKey, onPosted }: { recipeKey: string; onPosted: (c: Comment) => void }) {
  const [body, setBody] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [posted, setPosted] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const device = await ensureDevice();
      onPosted(await api.addComment(device.device_id, { recipe_key: recipeKey, body, name: name.trim() || null }));
      setBody("");
      setPosted(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't post that. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card flex flex-col gap-3 p-4">
      <label htmlFor="tip" className="font-bold">
        What did you learn or do differently?
      </label>
      <textarea
        id="tip"
        className="input min-h-24 resize-y"
        placeholder="e.g. Used scallions instead of onion. Cook the chicken in two batches so it browns."
        maxLength={MAX}
        value={body}
        onChange={(e) => {
          setBody(e.target.value);
          setPosted(false);
        }}
        aria-describedby="tip-help"
      />
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="tip-name" className="sr-only">
          Your first name (optional)
        </label>
        <input
          id="tip-name"
          className="input max-w-56 py-2"
          placeholder="First name (optional)"
          maxLength={30}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="given-name"
        />
        <span className="ml-auto text-xs text-muted tabular-nums">
          {body.length}/{MAX}
        </span>
      </div>
      <p id="tip-help" className="text-xs text-muted">
        Tips are public. Don&apos;t include links, contact info, or anything personal.
      </p>
      {error && <p className="text-sm text-danger">{error}</p>}
      {posted && <p className="text-sm font-semibold text-success">Thanks! Your tip is posted below.</p>}
      <button type="submit" className="btn-primary" disabled={busy || body.trim().length < 3}>
        {busy ? "Posting…" : "Post my tip"}
      </button>
    </form>
  );
}
