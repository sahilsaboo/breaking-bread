"use client";

import { useEffect, useRef, useState } from "react";

import { api, ApiError, type CookAlong } from "@/lib/api";
import { cookAlongUrl, forgetSeat, REACTIONS, saveName, savedName, saveSeat, seatFor } from "@/lib/cookalong";

const POLL_MS = 2000;

/** "Cook with friends": start a room for this recipe and get a link to share. */
export function StartCookAlong({
  recipeKey,
  servings,
  onStarted,
}: {
  recipeKey: string;
  servings: number | null;
  onStarted: (code: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(() => savedName());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const seat = await api.startCookAlong({ recipe_key: recipeKey, name: name.trim(), servings });
      saveName(name.trim());
      saveSeat(seat.room.code, seat.member_id);
      onStarted(seat.room.code);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't start a cook-along. Try again.");
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn-secondary self-start text-sm" onClick={() => setOpen(true)}>
        Cook with friends
      </button>
    );
  }
  return (
    <form onSubmit={start} className="card flex flex-col gap-3 p-4">
      <p className="font-bold">Cook this together</p>
      <p className="-mt-2 text-sm text-muted">
        Everyone cooks at their own pace and sees which step the others are on. You&apos;ll get a link to send.
      </p>
      <div className="flex flex-wrap gap-2">
        <label htmlFor="ca-name" className="sr-only">
          Your first name
        </label>
        <input
          id="ca-name"
          className="input max-w-56 py-2"
          placeholder="Your first name"
          maxLength={30}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="given-name"
          autoFocus
        />
        <button type="submit" className="btn-primary w-auto px-5" disabled={busy || !name.trim()}>
          {busy ? "Starting…" : "Start"}
        </button>
        <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
    </form>
  );
}

/**
 * The shared screen (docs/decisions.md #20): everyone in the room sees the same
 * step, and anyone can move it forward or back; the last move wins. This strip
 * checks in every couple of seconds, follows moves made by others
 * (`onRemoteStep`), and sends this person's own moves. It also shows who's
 * here and quick reactions.
 */
export function CookAlongStrip({
  code,
  step,
  onRemoteStep,
  onLeave,
}: {
  code: string;
  /** This screen's step, 1-based; one past the last step means finished. */
  step: number;
  onRemoteStep: (step: number) => void;
  onLeave: () => void;
}) {
  const [memberId, setMemberId] = useState<string | null>(() => seatFor(code));
  const [room, setRoom] = useState<CookAlong | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // The last shared move this screen has applied. Null until the first check-in,
  // so a fresh screen joins the room's step instead of resetting it.
  const applied = useRef<{ at: string; step: number } | null>(null);
  const stepRef = useRef(step);
  const follow = useRef(onRemoteStep);
  useEffect(() => {
    stepRef.current = step;
    follow.current = onRemoteStep;
  }, [step, onRemoteStep]);

  function accept(next: CookAlong) {
    setRoom(next);
    setError(null);
    if (applied.current?.at !== next.step_updated_at) {
      applied.current = { at: next.step_updated_at, step: next.step };
      if (next.step !== stepRef.current) follow.current(next.step);
    }
  }

  // Check in now and every couple of seconds; without a seat, just watch.
  useEffect(() => {
    let cancelled = false;
    async function tick() {
      try {
        const next = memberId ? await api.checkIn(code, memberId, {}) : await api.cookAlong(code);
        if (!cancelled) accept(next);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404 && memberId && /not in this/.test(err.message)) {
          forgetSeat(code);
          setMemberId(null);
        } else {
          setError(err instanceof ApiError ? err.message : "Lost touch with the cook-along. Retrying…");
        }
      }
    }
    tick();
    const timer = setInterval(tick, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [code, memberId]);

  // This person moved the screen: move everyone's.
  useEffect(() => {
    if (!memberId || !applied.current || applied.current.step === step) return;
    applied.current = { ...applied.current, step }; // don't bounce back while the move is in flight
    let cancelled = false;
    api
      .checkIn(code, memberId, { step })
      .then((next) => !cancelled && accept(next))
      .catch(() => undefined); // the next check-in catches up
    return () => {
      cancelled = true;
    };
  }, [code, memberId, step]);

  async function react(reaction: keyof typeof REACTIONS) {
    if (!memberId) return;
    try {
      accept(await api.checkIn(code, memberId, { reaction }));
    } catch {
      // The next check-in will catch up.
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(cookAlongUrl(code));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError(`Share this link: ${cookAlongUrl(code)}`);
    }
  }

  async function leave() {
    if (memberId) await api.leaveCookAlong(code, memberId).catch(() => undefined);
    forgetSeat(code);
    onLeave();
  }

  if (error && !room) return <p className="text-sm text-danger">{error}</p>;
  if (!room) return <p className="text-sm text-muted">Joining the cook-along…</p>;

  const me = room.members.find((m) => m.id === memberId);
  return (
    <section aria-label="Cook-along" className="card flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="font-bold">
          Cooking together <span className="font-mono text-sm text-muted">{room.code}</span>
        </p>
        <button type="button" className="btn-secondary px-3 py-1 text-sm" onClick={copy}>
          {copied ? "✓ Link copied" : "Copy invite link"}
        </button>
        <button
          type="button"
          onClick={leave}
          className="ml-auto text-sm font-semibold text-danger underline-offset-4 hover:underline"
        >
          Leave
        </button>
      </div>
      <p className="text-sm text-muted" aria-live="polite">
        Everyone sees the same step, and anyone can move it.
        {room.step_updated_by && room.step_updated_by !== me?.name && (
          <> Last move: {room.step_updated_by}.</>
        )}
      </p>

      <ul className="flex flex-wrap gap-2" aria-label="Who's cooking">
        {room.members.map((m) => {
          const you = m.id === memberId;
          return (
            <li
              key={m.id}
              className={`flex items-center gap-2 rounded-full border-2 px-3 py-1 text-sm ${
                you ? "border-accent bg-accent-soft" : "border-border bg-card"
              }`}
            >
              <span className={`size-2 rounded-full ${m.online ? "bg-success" : "bg-border"}`} aria-hidden />
              <span className="font-bold">{you ? `${m.name} (you)` : m.name}</span>
              {!m.online && <span className="text-xs text-muted">away</span>}
              {/* The backend only sends reactions from the last minute. */}
              {m.reaction && (
                <span
                  className={`rounded-full px-2 text-xs font-bold ${m.reaction === "help" ? "bg-warn-soft text-warn" : "bg-sorbet-soft text-sorbet-ink"}`}
                >
                  {REACTIONS[m.reaction]}
                </span>
              )}
            </li>
          );
        })}
      </ul>

      {memberId ? (
        <div className="flex flex-wrap gap-2" aria-label="Send a reaction">
          {(Object.keys(REACTIONS) as (keyof typeof REACTIONS)[]).map((r) => (
            <button key={r} type="button" className="btn-secondary px-3 py-1 text-sm" onClick={() => react(r)}>
              {REACTIONS[r]}
            </button>
          ))}
        </div>
      ) : (
        <JoinForm code={code} onJoined={setMemberId} />
      )}
      {error && <p className="text-sm text-danger">{error}</p>}
    </section>
  );
}

/** Join a room you're watching (opened its link without a seat yet). */
export function JoinForm({ code, onJoined }: { code: string; onJoined: (memberId: string) => void }) {
  const [name, setName] = useState(() => savedName());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const seat = await api.joinCookAlong(code, name.trim());
      saveName(name.trim());
      saveSeat(code, seat.member_id);
      onJoined(seat.member_id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't join. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={join} className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <label htmlFor={`join-${code}`} className="sr-only">
          Your first name
        </label>
        <input
          id={`join-${code}`}
          className="input max-w-56 py-2"
          placeholder="Your first name"
          maxLength={30}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="given-name"
        />
        <button type="submit" className="btn-primary w-auto px-5" disabled={busy || !name.trim()}>
          {busy ? "Joining…" : "Join"}
        </button>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
    </form>
  );
}
