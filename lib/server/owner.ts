// The website's own routes spend the owner's AI key and read their Moodle, so they answer nobody else.
// Who is asking is for the database to say (is_board_owner, in supabase/pending/login.sql), and
// anything other than a clear yes is a no.

import { refuse } from "../moodle/local.ts";

const URL = () => process.env.NEXT_PUBLIC_SUPABASE_URL;
const PUBLIC_KEY = () => process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** The answer for whoever isn't the owner, or null. In development, this computer is the owner. */
export async function onlyOwner(request: Request): Promise<Response | null> {
  if (process.env.NEXT_PUBLIC_ACE_DATA === "local" && process.env.NODE_ENV !== "production") return refuse(request);
  const who = request.headers.get("authorization");
  if (!who?.startsWith("Bearer ") || !URL() || !PUBLIC_KEY()) return Response.json({ error: "Sign in to use this." }, { status: 401 });
  const said = await fetch(`${URL()}/rest/v1/rpc/is_board_owner`, {
    method: "POST",
    headers: { apikey: PUBLIC_KEY()!, authorization: who, "content-type": "application/json" },
    body: "{}",
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  })
    .then(async (r) => (r.ok ? await r.json() : r.status === 401 ? "expired" : false))
    .catch(() => false);
  if (said === true) return null;
  return said === "expired"
    ? Response.json({ error: "Sign in to use this." }, { status: 401 })
    : Response.json({ error: "Only the board's owner can use this." }, { status: 403 });
}
