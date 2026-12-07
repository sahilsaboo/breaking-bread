import { api, ApiError } from "./api";
import { ensureDevice, saveDevice } from "./device";

/** Adds a cook to this browser's cooking history (docs/decisions.md #23). The backend
    ignores a repeat of the same recipe within a few hours, so calling it twice is safe. */
export async function recordCook(recipeKey: string, servings: number): Promise<void> {
  const body = { recipe_key: recipeKey, servings };
  let device = await ensureDevice();
  await api.recordCook(device.device_id, body).catch(async (err) => {
    // The stored device was cleaned up on the server: start a fresh one.
    if (err instanceof ApiError && err.status === 404 && err.message === "Unknown device.") {
      saveDevice(null);
      device = await ensureDevice();
      return api.recordCook(device.device_id, body);
    }
    throw err;
  });
}
