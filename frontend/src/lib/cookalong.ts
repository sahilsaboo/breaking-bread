// Which member you are in each cook-along room, and the first name you last
// used (docs/decisions.md #20). Kept in this browser's localStorage only.

const SEATS_KEY = "breaking-bread-cookalong";
const NAME_KEY = "breaking-bread-name";

function seats(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(SEATS_KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

export function seatFor(code: string): string | null {
  return seats()[code.toUpperCase()] ?? null;
}

export function saveSeat(code: string, memberId: string) {
  try {
    localStorage.setItem(SEATS_KEY, JSON.stringify({ ...seats(), [code.toUpperCase()]: memberId }));
  } catch {
    // Without storage you'd rejoin after a refresh; the room still works.
  }
}

export function forgetSeat(code: string) {
  const next = seats();
  delete next[code.toUpperCase()];
  try {
    localStorage.setItem(SEATS_KEY, JSON.stringify(next));
  } catch {
    // Nothing to clean up.
  }
}

export function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveName(name: string) {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // Fine to ask again.
  }
}

export function cookAlongUrl(code: string): string {
  return `${window.location.origin}/c/${code}`;
}

export const REACTIONS = {
  done: "Done!",
  help: "Needs help",
  nice: "Looking good",
} as const;
