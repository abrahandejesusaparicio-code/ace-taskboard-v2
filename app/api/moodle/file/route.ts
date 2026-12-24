import { canOpen, isMoodleFile } from "@/lib/moodle/files.ts";
import { refuse } from "@/lib/moodle/local.ts";
import { moodleFile, moodleToken } from "@/lib/sorter/moodleApi.ts";

// Development stand-in for the native app's `moodle_open`, `moodle_save` and
// `moodle_picture` commands: /api/moodle/file?url=…&name=…&save=1
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const no = refuse(req);
  if (no) return no;
  const ask = new URL(req.url).searchParams;
  const [url, name] = [ask.get("url") ?? "", ask.get("name") ?? "archivo"];
  if (!isMoodleFile(url)) return new Response("Ese archivo no está en Moodle.", { status: 403 });
  try {
    const { type, body } = await moodleFile(moodleToken(), url);
    return new Response(new Uint8Array(body), {
      headers: {
        "content-type": type,
        "content-disposition": `${ask.has("save") || !canOpen(name) ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(name)}`,
        // Whatever the file is, it can't act as part of this page.
        "content-security-policy": "sandbox",
        "x-content-type-options": "nosniff",
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    return new Response(e instanceof Error ? e.message : String(e), { status: 502 });
  }
}
