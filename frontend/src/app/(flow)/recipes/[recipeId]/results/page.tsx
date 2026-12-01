import { FlowSteps } from "@/components/FlowSteps";
import { Results } from "@/components/results/Results";

export default async function ResultsPage({
  params,
  searchParams,
}: PageProps<"/recipes/[recipeId]/results">) {
  const { recipeId } = await params;
  const { zip, owned, servings } = await searchParams;
  const ownedIds = typeof owned === "string" && owned ? owned.split(",") : [];
  const servingsCount = typeof servings === "string" ? Number.parseInt(servings, 10) || null : null;

  return (
    <>
      <div className="mx-auto w-full max-w-3xl lg:max-w-none">
        <FlowSteps current="Your plan" />
      </div>
      <Results recipeId={recipeId} zip={typeof zip === "string" ? zip : ""} owned={ownedIds} servings={servingsCount} />
    </>
  );
}
