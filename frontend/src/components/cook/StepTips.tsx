"use client";

import { useState } from "react";

import { api, ApiError, type StepTip } from "@/lib/api";
import { saveName, savedName } from "@/lib/cookalong";
import { ensureDevice, savedDevice } from "@/lib/device";

const SHOWN = 2;
const MAX = 200;

/**
 * Tips other cooks left on this exact step (docs/decisions.md #22): the newest
 * two show as a quiet callout, with the rest behind "Show more". A small
 * "Add a tip for this step" link opens a one-line form.
 */
export function StepTips({
  recipeKey,
  stepsVersion,
  step,
  tips,
  onAdded,
  onDeleted,
}: {
  recipeKey: string;
  stepsVersion: number;
  step: number;
  tips: StepTip[];
  onAdded: (tip: StepTip) => void;
  onDeleted: (id: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const [adding, setAdding] = useState(false);
  const shown = showAll ? tips : tips.slice(0, SHOWN);

  async function remove(id: string) {
    const device = savedDevice();
    if (!device) return;
    try {
      await api.deleteStepTip(device.device_id, id);
      onDeleted(id);
    } catch {
      // Leave it showing; deleting again later works.
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {tips.length > 0 && (
        <div className="rounded-2xl border border-border bg-apricot-soft/60 px-4 py-3">
          <p className="text-sm font-bold">
            {tips.length === 1 ? "A tip from another cook" : `Tips from other cooks (${tips.length})`}
          </p>
          <ul className="mt-1 flex flex-col gap-2">
            {shown.map((t) => (
              <li key={t.id} className="text-base">
                <span className="font-semibold">{t.name || "A cook"}:</span> {t.body}
                {t.mine && (
                  <button
                    type="button"
                    onClick={() => remove(t.id)}
                    className="ml-2 text-sm font-semibold text-danger underline-offset-4 hover:underline"
                  >
                    Delete
                  </button>
                )}
              </li>
            ))}
          </ul>
          {tips.length > SHOWN && (
            <button
              type="button"
              onClick={() => setShowAll((s) => !s)}
              className="mt-1 text-sm font-semibold text-accent-ink underline underline-offset-4"
            >
              {showAll ? "Show fewer" : `Show ${tips.length - SHOWN} more`}
            </button>
          )}
        </div>
      )}

      {adding ? (
        <TipForm
          recipeKey={recipeKey}
          stepsVersion={stepsVersion}
          step={step}
          onDone={(t) => {
            if (t) onAdded(t);
            setAdding(false);
          }}
        />
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="self-start text-sm text-muted underline underline-offset-4 hover:text-accent-ink"
        >
          + Add a tip for this step
        </button>
      )}
    </div>
  );
}

function TipForm({
  recipeKey,
  stepsVersion,
  step,
  onDone,
}: {
  recipeKey: string;
  stepsVersion: number;
  step: number;
  onDone: (tip: StepTip | null) => void;
}) {
  const [body, setBody] = useState("");
  const [name, setName] = useState(() => savedName());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const device = await ensureDevice();
      const tip = await api.addStepTip(device.device_id, {
        recipe_key: recipeKey,
        steps_version: stepsVersion,
        step,
        body,
        name: name.trim() || null,
      });
      if (name.trim()) saveName(name.trim());
      onDone(tip);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't add your tip. Try again.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3">
      <label htmlFor={`tip-${step}`} className="text-sm font-bold">
        Tip for step {step}
      </label>
      <textarea
        id={`tip-${step}`}
        className="input min-h-16 resize-y py-2 text-base"
        placeholder="What should the next cook know here? e.g. Turn the heat down; mine burned at medium-high."
        maxLength={MAX}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        autoFocus
      />
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`tip-name-${step}`} className="sr-only">
          Your first name (optional)
        </label>
        <input
          id={`tip-name-${step}`}
          className="input max-w-44 py-2"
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
      <p className="text-xs text-muted">Tips are public. No links or contact info.</p>
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary w-auto px-5 py-2 text-sm" disabled={busy || body.trim().length < 3}>
          {busy ? "Adding…" : "Add tip"}
        </button>
        <button type="button" className="btn-secondary text-sm" onClick={() => onDone(null)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
