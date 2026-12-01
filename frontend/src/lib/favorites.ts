// This browser's favorites, shared by the home page sections that need them
// (Your favorites, and Popular recipes, which leaves them out). Requests made
// at the same time share one call; nothing is cached after it settles, so a
// recipe saved on another page shows up next time.
import { api, type SharedRecipe } from "./api";

const inFlight = new Map<string, Promise<SharedRecipe[]>>();

export function favoritesFor(deviceId: string): Promise<SharedRecipe[]> {
  const pending = inFlight.get(deviceId);
  if (pending) return pending;
  const request = api.listFavorites(deviceId).finally(() => inFlight.delete(deviceId));
  inFlight.set(deviceId, request);
  return request;
}
