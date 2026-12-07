import type { Ingredient, Stage } from "./api";

/** Costs are always estimates, so money always carries a "~". */
export function approxMoney(amount: number): string {
  return `~$${amount.toFixed(2)}`;
}

/** Amounts a beginner can picture: "2 cups", "1½ lb", "about 6½ oz", "a little" (never a bare
    gram count under 10 g, and never a decimal like "0.4 tablespoon" after changing servings). */
export function amountLabel(i: Ingredient): string {
  // Videos often never say amounts; then all we have is an estimated weight.
  if (i.quantity == null) {
    if (i.grams == null) return i.unit ?? "";
    return i.grams < 10 ? "a little" : `about ${Math.round(i.grams)} g`;
  }
  const [quantity, unit] = friendlierUnit(i.quantity, i.unit);
  const { text, rounded } = kitchenNumber(quantity, unit);
  if (text === "0") return "a little";
  // "1¼ cups" but "¾ cup", going by the number shown, whatever form the unit came in.
  const many = parseFloat(text) > 1 || /^\d+\D/.test(text);
  const shown = unit ? (many ? plural(unit) : singular(unit)) : unit;
  return [rounded ? `about ${text}` : text, shown].filter(Boolean).join(" ");
}

type UnitKind = "lb" | "cup" | "tbsp" | "tsp" | "oz";
const UNIT_KINDS: [RegExp, UnitKind][] = [
  [/^(lb|lbs|pounds?)$/i, "lb"],
  [/^(cups?|c)$/i, "cup"],
  [/^(tbsp|tbs|tablespoons?)$/i, "tbsp"],
  [/^(tsp|teaspoons?)$/i, "tsp"],
  [/^(oz|ounces?)$/i, "oz"],
];
const unitKind = (unit: string | null | undefined) => UNIT_KINDS.find(([re]) => re.test((unit ?? "").trim()))?.[1];

/** A small amount in the next unit down, the way a recipe would say it: 0.4 lb -> 6.4 oz,
    0.4 tbsp -> 1.2 tsp, 0.1 cup -> 1.6 tbsp. Written in the same style as the original unit. */
function friendlierUnit(quantity: number, unit: string | null | undefined): [number, string | null | undefined] {
  const kind = unitKind(unit);
  const long = (unit ?? "").length > 4; // "tablespoon" rather than "tbsp"
  if (kind === "lb" && quantity < 1) return [quantity * 16, "oz"];
  if (kind === "cup" && quantity < 0.25) return [quantity * 16, long ? "tablespoon" : "tbsp"];
  if (kind === "tbsp" && quantity < 0.5) return [quantity * 3, long ? "teaspoon" : "tsp"];
  return [quantity, unit];
}

/** "1½", "⅓", "about 6½": whole numbers stay as they are; anything else goes to the nearest
    fraction people cook with (quarters for weights, thirds and quarters for spoons, cups, and
    counts). `rounded` says the number changed, so the label can say "about". */
function kitchenNumber(n: number, unit: string | null | undefined): { text: string; rounded: boolean } {
  if (Number.isInteger(n)) return { text: String(n), rounded: false };
  if (n >= 10) return { text: String(Math.round(n)), rounded: true };
  const kind = unitKind(unit);
  const steps = kind === "lb" || kind === "oz" ? QUARTERS : THIRDS_AND_QUARTERS;
  const whole = Math.floor(n);
  let best = steps[0];
  for (const step of steps) if (Math.abs(n - whole - step[0]) < Math.abs(n - whole - best[0])) best = step;
  const [value, glyph] = best;
  const rounded = Math.abs(n - whole - value) > 0.02;
  if (value === 1) return { text: String(whole + 1), rounded };
  if (value === 0) return { text: String(whole), rounded };
  return { text: whole ? `${whole}${glyph}` : glyph, rounded };
}

const QUARTERS: [number, string][] = [[0, ""], [0.25, "¼"], [0.5, "½"], [0.75, "¾"], [1, ""]];
const THIRDS_AND_QUARTERS: [number, string][] = [
  [0, ""], [0.25, "¼"], [1 / 3, "⅓"], [0.5, "½"], [2 / 3, "⅔"], [0.75, "¾"], [1, ""],
];

/** Abbreviations and units that never take an "s". */
const NO_PLURAL = new Set(["tbsp", "tsp", "oz", "fl oz", "lb", "lbs", "g", "kg", "mg", "ml", "l", "qt", "pt", "c", "each", "large", "medium", "small", "whole", "to taste"]);

/** "cups" -> "cup", "pinches" -> "pinch"; "lbs", "glass", and "tbsp" stay as they are. */
export function singular(unit: string): string {
  const u = unit.trim();
  if (!/^[a-z ]+$/i.test(u) || /(ss|lbs|us)$/i.test(u) || u.length < 4) return u;
  if (/(ch|sh|x)es$/i.test(u)) return u.slice(0, -2);
  return u.endsWith("s") ? u.slice(0, -1) : u;
}

/** "cup" -> "cups", "pinch" -> "pinches", "tbsp" stays "tbsp". */
export function plural(unit: string): string {
  const u = unit.trim();
  const lower = u.toLowerCase();
  if (NO_PLURAL.has(lower) || lower.endsWith("s") || !/^[a-z ]+$/i.test(u)) return u;
  if (/(ch|sh|x)$/i.test(u)) return `${u}es`;
  return `${u}s`;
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
