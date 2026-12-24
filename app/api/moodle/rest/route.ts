import { isRead, isSurvey } from "@/lib/moodle/functions.ts";
import { call, moodleToken } from "@/lib/sorter/moodleApi.ts";

// Development stand-in for the native app's `moodle_rest` and `moodle_survey` commands,
// with the same lists of allowed functions. It uses the session saved on this computer, so
// it only answers this computer and this page; in production it does not exist.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

function refuse(req: Request): Response | null {
  if (process.env.NODE_ENV === "production") return new Response("Not found", { status: 404 });
  const from = req.headers.get("sec-fetch-site");
  if (!LOCAL.test(req.headers.get("host") ?? "") || (from != null && from !== "same-origin")) return new Response("Forbidden", { status: 403 });
  return null;
}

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
    if (!(kind === "survey" ? isSurvey(fn) : isRead(fn))) return Response.json({ error: `Función de Moodle no permitida: ${fn}` }, { status: 403 });
    return Response.json({ data: await call(moodleToken(), fn, params) });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
