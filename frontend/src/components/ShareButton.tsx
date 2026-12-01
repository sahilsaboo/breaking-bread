"use client";

import { useState } from "react";

import { sharePath } from "@/lib/api";

/** Send a recipe to a friend: the phone's share sheet when there is one, and always a Copy link button. */
export function ShareButton({ recipeKey, title, centered = false }: { recipeKey: string; title: string; centered?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Phones (and some desktop browsers) have a native share sheet.
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  function url() {
    return `${window.location.origin}${sharePath(recipeKey)}`;
  }

  async function share() {
    try {
      await navigator.share({ title, text: `Let's make ${title}`, url: url() });
    } catch {
      // Closing the share sheet throws too; nothing to report.
    }
  }

  async function copy() {
    setError(null);
    try {
      await navigator.clipboard.writeText(url());
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError(`Copy this link: ${url()}`);
    }
  }

  return (
    <div className={`flex flex-col gap-1 ${centered ? "items-center" : ""}`}>
      <div className={`flex flex-wrap gap-2 ${centered ? "justify-center" : ""}`}>
        {canShare && (
          <button type="button" className="btn-secondary" onClick={share}>
            Share with a friend
          </button>
        )}
        <button type="button" className="btn-secondary" onClick={copy} aria-live="polite">
          {copied ? "✓ Link copied" : "Copy link"}
        </button>
      </div>
      {error && <p className="text-sm break-all text-muted">{error}</p>}
    </div>
  );
}
