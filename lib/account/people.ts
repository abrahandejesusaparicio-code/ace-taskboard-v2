// Who has an account on this board, as the database tells it.

export interface Place {
  /** "blocked": the board's owner closed the door to this account. */
  status: "in" | "blocked";
  owner: boolean;
  /** The board has people.sql: without it there is nobody to block, nor an account to erase from here. */
  door: boolean;
}

/** null when it can't be known now. */
export function readPlace(data: unknown, error: { code?: string } | null): Place | null {
  if (error) return error.code === "PGRST202" ? { status: "in", owner: false, door: false } : null;
  const said = data as Partial<Place> | null;
  if (said?.status !== "in" && said?.status !== "blocked") return null;
  return { status: said.status, owner: said.owner === true, door: true };
}

export interface Person {
  id: string;
  email: string;
  name: string | null;
  status: Place["status"];
  asked_at: string;
  owner: boolean;
}

/** The owner isn't in the list: there is nothing they can do with themselves. */
export function sortPeople(people: Person[]) {
  const by = (status: Person["status"]) => people.filter((p) => p.status === status && !p.owner);
  return { inside: by("in"), blocked: by("blocked") };
}
