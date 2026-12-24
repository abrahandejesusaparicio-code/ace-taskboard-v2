import { isRead, isSubmit, isSurvey } from "@/lib/moodle/functions.ts";
import { refuse } from "@/lib/moodle/local.ts";
import { call, moodleToken, SIM } from "@/lib/sorter/moodleApi.ts";

// Development stand-in for the native app's `moodle_rest`, `moodle_survey` and `moodle_submit`
// commands, with the same lists of allowed functions. Handing in only works with a test Moodle:
// nothing that is being developed can touch a real submission.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const no = refuse(req);
  if (no) return no;
  let connected = true;
  try {
    moodleToken();
  } catch {
    connected = false;
  }
  return Response.json({ connected });
}

export async function POST(req: Request) {
  const no = refuse(req);
  if (no) return no;
  // A form on another site can't send JSON without asking first, and nobody answers yes.
  if (!req.headers.get("content-type")?.startsWith("application/json")) return new Response("Unsupported", { status: 415 });
  try {
    const { kind, fn, params } = (await req.json()) as { kind: string; fn: string; params?: Record<string, unknown> };
    const allowed = kind === "submit" ? isSubmit(fn) && SIM != null : kind === "survey" ? isSurvey(fn) : isRead(fn);
    if (!allowed) return Response.json({ error: `Función de Moodle no permitida: ${fn}` }, { status: 403 });
    return Response.json({ data: await call(moodleToken(), fn, params) });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
