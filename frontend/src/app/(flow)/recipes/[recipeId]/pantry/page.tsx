import { FlowSteps } from "@/components/FlowSteps";
import { PantryCheckoff } from "@/components/PantryCheckoff";

export default async function PantryPage({
  params,
  searchParams,
}: PageProps<"/recipes/[recipeId]/pantry">) {
  const { recipeId } = await params;
  const { zip } = await searchParams;

  return (
    <div className="mx-auto w-full max-w-3xl">
      <FlowSteps current="Pantry" />
      <PantryCheckoff recipeId={recipeId} zip={typeof zip === "string" ? zip : ""} />
    </div>
  );
}
