import type { Ingredient, Step } from "@/lib/api";

const words = (name: string) => name.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4);
const escape = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// A whole word or name in the text, singular or plural either way ("onions" matches "onion",
// "tomato" matches "tomatoes"), but "salt" doesn't match "unsalted".
function hasWord(text: string, w: string): boolean {
  const stems = [...new Set([w, w.replace(/s$/, ""), w.replace(/es$/, "")])].map(escape).join("|");
  return new RegExp(`\\b(${stems})(s|es)?\\b`).test(text);
}

/** Ingredients the step mentions: its whole name ("garlic powder"), or a word only that
    ingredient has ("cavatappi"). A word several share, like "cheese" or "sauce", isn't
    enough on its own, so "the cheese" doesn't light up every cheese. */
export function ingredientsIn(step: Step, ingredients: Ingredient[]): Ingredient[] {
  const text = step.instruction.toLowerCase();
  const uses = new Map<string, number>();
  for (const i of ingredients) for (const w of new Set(words(i.name))) uses.set(w, (uses.get(w) ?? 0) + 1);
  return ingredients.filter(
    (i) =>
      hasWord(text, i.name.toLowerCase().trim()) ||
      words(i.name).some((w) => uses.get(w) === 1 && hasWord(text, w)),
  );
}
