"use client";

import { useEffect, useId, useRef, useState } from "react";

import type { Step } from "@/lib/api";

type Term = NonNullable<Step["terms"]>[number];

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Renders an instruction with each cooking term tappable to show its definition. */
export function TermText({ text, terms }: { text: string; terms: Term[] }) {
  if (terms.length === 0) return <>{text}</>;

  const byLower = new Map(terms.map((t) => [t.term.toLowerCase(), t]));
  const pattern = new RegExp(`(${terms.map((t) => escapeRegExp(t.term)).join("|")})`, "gi");

  return (
    <>
      {text.split(pattern).map((part, i) => {
        const term = byLower.get(part.toLowerCase());
        return term ? <TermButton key={i} label={part} definition={term.definition} /> : part;
      })}
    </>
  );
}

/**
 * A cooking word with its definition in a tooltip: shown on hover or keyboard
 * focus, toggled by a tap on phones, closed by Escape or a tap elsewhere. The
 * bubble is nudged sideways so it never runs off the screen.
 */
function TermButton({ label, definition }: { label: string; definition: string }) {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false); // opened by a tap or click
  const wrapper = useRef<HTMLSpanElement>(null);
  const id = useId();
  const open = hovered || pinned;

  // Escape always closes it (even while the mouse or focus is on the word);
  // a tap anywhere else closes one that was tapped open.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setPinned(false);
        setHovered(false);
      }
    }
    function onPointer(e: PointerEvent) {
      if (!wrapper.current?.contains(e.target as Node)) setPinned(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  return (
    <span
      ref={wrapper}
      className="relative inline-block"
      // Mouse only: on phones a tap would count as hover and the second tap couldn't close it.
      onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(true)}
      onPointerLeave={(e) => e.pointerType === "mouse" && setHovered(false)}
    >
      <button
        type="button"
        className="font-semibold text-accent-ink underline decoration-sorbet decoration-dotted decoration-2 underline-offset-4"
        aria-describedby={open ? id : undefined}
        onClick={() => setPinned((p) => !p)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
      >
        {label}
      </button>
      {/* Paper has no tooltips: print the meaning in brackets instead. */}
      <span className="hidden print:inline"> ({definition})</span>
      {open && (
        <span
          ref={keepOnScreen}
          id={id}
          role="tooltip"
          className="absolute bottom-full left-1/2 z-30 print:hidden mb-2 block w-max max-w-[min(18rem,calc(100vw-2rem))] rounded-xl bg-foreground px-3 py-2 text-left text-sm leading-snug font-normal text-card shadow-lg"
        >
          <span className="font-bold">{label}: </span>
          {definition}
        </span>
      )}
    </span>
  );
}

/** Center the bubble over the word, then nudge it to stay 8px inside the screen. */
function keepOnScreen(el: HTMLSpanElement | null) {
  if (!el) return;
  el.style.transform = "translateX(-50%)";
  const rect = el.getBoundingClientRect();
  const margin = 8;
  const overLeft = margin - rect.left;
  const overRight = rect.right - (window.innerWidth - margin);
  const nudge = overLeft > 0 ? overLeft : overRight > 0 ? -overRight : 0;
  if (nudge) el.style.transform = `translateX(calc(-50% + ${nudge}px))`;
}
