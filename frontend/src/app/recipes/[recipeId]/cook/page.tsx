import { CookMode } from "@/components/cook/CookMode";

// Cook mode lives outside the (flow) group so it can use the full width:
// the current step on the left, the video on the right.
export default async function CookPage({ params, searchParams }: PageProps<"/recipes/[recipeId]/cook">) {
  const { recipeId } = await params;
  const { zip, owned, step, servings, room, view } = await searchParams;
  const ownedIds = typeof owned === "string" && owned ? owned.split(",") : [];
  const servingsCount = typeof servings === "string" ? Number.parseInt(servings, 10) || null : null;
  const initialStep = typeof step === "string" ? Number.parseInt(step, 10) || 1 : 1;

  return <CookMode recipeId={recipeId} zip={typeof zip === "string" ? zip : ""} owned={ownedIds} initialStep={initialStep} initialView={view === "all" ? "all" : "step"} servings={servingsCount} room={typeof room === "string" && room ? room : null} />;
}
