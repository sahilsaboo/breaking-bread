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

  // Icon-only pills: the share and link icons are widely understood, and each has
  // a name for screen readers and a hover label.
  const pill = "btn-secondary size-11 p-0";
  return (
    <div className={`flex flex-col gap-1 ${centered ? "items-center" : ""}`}>
      <div className={`flex flex-wrap gap-2 ${centered ? "justify-center" : ""}`}>
        {canShare && (
          <button type="button" className={pill} onClick={share} aria-label="Share with a friend" title="Share with a friend">
            <ShareIcon />
          </button>
        )}
        <button
          type="button"
          className={pill}
          onClick={copy}
          aria-label={copied ? "Link copied" : "Copy link"}
          title={copied ? "Link copied" : "Copy link"}
        >
          {copied ? <CheckIcon /> : <LinkIcon />}
        </button>
        <span className="sr-only" aria-live="polite">
          {copied ? "Link copied" : ""}
        </span>
      </div>
      {error && <p className="text-sm break-all text-muted">{error}</p>}
    </div>
  );
}

const iconProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  className: "size-5 text-accent-ink",
  "aria-hidden": true,
};

/** Arrow up out of a tray: the usual "share" icon. */
function ShareIcon() {
  return (
    <svg {...iconProps}>
      <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
      <path d="M16 6l-4-4-4 4" />
      <path d="M12 2v13" />
    </svg>
  );
}

/** Two chain links: the usual "copy link" icon. */
function LinkIcon() {
  return (
    <svg {...iconProps}>
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg {...iconProps}>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
