// Who asked to come in, as the database tells it.

export interface Place {
  status: "in" | "waiting" | "blocked";
  /** The board's owner, who lets the others in. */
  owner: boolean;
  /** How many are waiting. Only the owner is told. */
  waiting: number;
  /** The board has a door: without it there is nothing to approve or erase. */
  door: boolean;
}

/** null when it can't be known now. */
export function readPlace(data: unknown, error: { code?: string } | null): Place | null {
  // The board doesn't have people.sql: whoever has an account is in.
  if (error) return error.code === "PGRST202" ? { status: "in", owner: false, waiting: 0, door: false } : null;
  const said = data as Partial<Place> | null;
  if (!said || !["in", "waiting", "blocked"].includes(said.status ?? "")) return null;
  return { status: said.status!, owner: said.owner === true, waiting: Number(said.waiting) || 0, door: true };
}

export interface Person {
  id: string;
  email: string;
  name: string | null;
  status: Place["status"];
  asked_at: string;
  owner: boolean;
}

/** Those who wait first, then those inside, then the blocked ones. */
export function sortPeople(people: Person[]) {
  const by = (status: Person["status"]) => people.filter((p) => p.status === status && !p.owner);
  return { waiting: by("waiting").reverse(), inside: by("in"), blocked: by("blocked") };
}
