import { refuse } from "@/lib/moodle/local.ts";
import { moodleToken, post, SIM } from "@/lib/sorter/moodleApi.ts";
import { SITE } from "@/lib/sorter/moodleSource.ts";

// Development stand-in for the native app's `moodle_upload` command, and only with a test
// Moodle: /api/moodle/upload?name=…&folder=/&area=0, with the file as the body.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const no = refuse(req);
  if (no) return no;
  if (!SIM) return Response.json({ error: "En desarrollo solo se sube a un Moodle de prueba." }, { status: 403 });
  if (!req.headers.get("content-type")?.startsWith("application/octet-stream")) return new Response("Unsupported", { status: 415 });
  const ask = new URL(req.url).searchParams;
  const form = new FormData();
  for (const [key, value] of [["token", moodleToken()], ["filearea", "draft"], ["itemid", ask.get("area") ?? "0"], ["filepath", ask.get("folder") ?? "/"]]) form.append(key, value);
  form.append("file_1", new Blob([await req.arrayBuffer()]), ask.get("name") ?? "archivo");
  const sent = new Response(form);
  try {
    const answer = await post(`${SITE}/webservice/upload.php`, new Uint8Array(await sent.arrayBuffer()), sent.headers.get("content-type")!);
    const [one] = [JSON.parse(answer.body.toString("utf8"))].flat();
    if (one?.error || !one?.itemid) return Response.json({ error: `Moodle no aceptó el archivo: ${one?.error ?? "sin explicación"}` });
    return Response.json({ data: { area: Number(one.itemid), name: one.filename, bytes: Number(one.filesize) } });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) });
  }
}
