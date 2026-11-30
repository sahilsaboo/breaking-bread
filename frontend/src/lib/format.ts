import type { Ingredient, Stage } from "./api";

/** Costs are always estimates, so money always carries a "~". */
export function approxMoney(amount: number): string {
  return `~$${amount.toFixed(2)}`;
}

/** Amounts a beginner can picture: "2 cups", "1½ lb", "a little" (never a bare gram count under 10 g). */
export function amountLabel(i: Ingredient): string {
  // Videos often never say amounts; then all we have is an estimated weight.
  if (i.quantity == null) {
    if (i.grams == null) return i.unit ?? "";
    return i.grams < 10 ? "a little" : `about ${Math.round(i.grams)} g`;
  }
  const qty = Number.isInteger(i.quantity) ? String(i.quantity) : fraction(i.quantity);
  const unit = i.unit && i.quantity > 1 ? plural(i.unit) : i.unit;
  return [qty, unit].filter(Boolean).join(" ");
}

/** Abbreviations and units that never take an "s". */
const NO_PLURAL = new Set(["tbsp", "tsp", "oz", "fl oz", "lb", "lbs", "g", "kg", "mg", "ml", "l", "qt", "pt", "c", "each", "large", "medium", "small", "whole", "to taste"]);

/** "cup" -> "cups", "pinch" -> "pinches", "tbsp" stays "tbsp". */
export function plural(unit: string): string {
  const u = unit.trim();
  const lower = u.toLowerCase();
  if (NO_PLURAL.has(lower) || lower.endsWith("s") || !/^[a-z ]+$/i.test(u)) return u;
  if (/(ch|sh|x)$/i.test(u)) return `${u}es`;
  return `${u}s`;
}

function fraction(n: number): string {
  const whole = Math.floor(n);
  const rest = n - whole;
  const known: [number, string][] = [
    [0.25, "¼"],
    [0.33, "⅓"],
    [0.5, "½"],
    [0.67, "⅔"],
    [0.75, "¾"],
  ];
  const match = known.find(([v]) => Math.abs(v - rest) < 0.02);
  if (!match) return String(Math.round(n * 100) / 100);
  return whole ? `${whole}${match[1]}` : match[1];
}

export const SOURCE_LABELS: Record<Ingredient["source"], string> = {
  caption: "from the caption",
  transcript: "heard in the video",
  frames: "seen on screen",
  pasted: "from your text",
  inferred: "our best guess",
};

export const STAGE_LABELS: Record<Stage, string> = {
  metadata: "Reading the caption",
  audio: "Listening to the video",
  frames: "Reading text on screen",
  merge: "Putting the recipe together",
};

export function formatDuration(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function savedCountLabel(count: number): string {
  return count === 1 ? "1 person saved this" : `${count} people saved this`;
}
