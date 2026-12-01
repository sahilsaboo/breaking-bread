import { redirect } from "next/navigation";

// The ZIP step is hidden until a real price source exists (docs/decisions.md
// #19): nothing uses the ZIP yet, so asking for it only added a step. Old links
// land on the pantry with no ZIP (estimated average prices). To bring the step
// back, render <LocationForm recipeId={recipeId} /> here again and add
// "Location" back to FlowSteps.
export default async function LocationPage({ params }: PageProps<"/recipes/[recipeId]/location">) {
  const { recipeId } = await params;
  redirect(`/recipes/${recipeId}/pantry?zip=`);
}
