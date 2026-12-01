import { FlowSteps } from "@/components/FlowSteps";
import { RecipePreview } from "@/components/RecipePreview";

/** Shows what we found in the video before asking for a ZIP code. */
export default async function RecipePage({ params }: PageProps<"/recipes/[recipeId]">) {
  const { recipeId } = await params;
  return (
    <div className="mx-auto w-full max-w-3xl">
      <FlowSteps current="Recipe" />
      <RecipePreview recipeId={recipeId} />
    </div>
  );
}
