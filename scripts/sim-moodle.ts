// A Moodle to test with, on this computer and in memory (lib/moodle/sim.ts): handing in for
// real is something only the student does.
//
//   node scripts/sim-moodle.ts 4500        then  ACE_MOODLE_SIM=http://127.0.0.1:4500 npm run dev
//
// The native apps reach it when they are built with ACE_MOODLE_SIM. What goes wrong is chosen by hand:
//   curl 127.0.0.1:4500/_sim -d '{"fail":{"mod_assign_save_submission":["lost"]}}'
//   curl 127.0.0.1:4500/_sim -d '{"speed":200000}'          uploads at 200 kB per second
//   curl 127.0.0.1:4500/_sim -d '{"set":{"TALLER 1":{"locked":true}}}'
//   curl 127.0.0.1:4500/_sim -d '{"attach":{"TALLER 1":["/home/yo/guia.docx"]}}'   files of this computer, as the teacher's
//   curl 127.0.0.1:4500/_sim -d '{"reset":true}'            and with GET: what happened so far

import { readFileSync, statSync } from "node:fs";
import http from "node:http";
import { basename } from "node:path";
import { SITE } from "../lib/sorter/moodleSource.ts";
import { SimCut, simMoodle, SimRefusal } from "../lib/moodle/sim.ts";

const port = Number(process.argv[2] ?? 4500);
let sim = simMoodle();
let speed = Infinity;
// A one pixel picture, for the one inside an assignment's text.
const DOT = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkqN9eDwAD6AG7zN1NWwAAAABJRU5ErkJggg==", "base64");

/** a[b][0]=x, as PHP reads it. */
function unflatten(form: URLSearchParams): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [key, value] of form) {
    const path = key.replaceAll("]", "").split("[");
    let at = out;
    for (const step of path.slice(0, -1)) at = at[step] ??= {};
    at[path.at(-1)!] = value;
  }
  const lists = (v: any): any => {
    if (typeof v !== "object") return v;
    const keys = Object.keys(v);
    return keys.length && keys.every((k, i) => k === String(i)) ? keys.map((k) => lists(v[k])) : Object.fromEntries(keys.map((k) => [k, lists(v[k])]));
  };
  return lists(out);
}

async function read(req: http.IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];
  let got = 0;
  const start = Date.now();
  for await (const part of req) {
    parts.push(part);
    got += part.length;
    const early = (got / speed) * 1000 - (Date.now() - start);
    if (early > 5) await new Promise((r) => setTimeout(r, early));
  }
  return Buffer.concat(parts);
}

http
  .createServer(async (req, res) => {
    const json = (value: unknown) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(value));
    const url = new URL(req.url ?? "/", "http://x");
    try {
      const body = await read(req);
      if (url.pathname === "/_sim") {
        if (req.method === "POST") {
          const ask = JSON.parse(body.toString() || "{}");
          if (ask.reset) (sim = simMoodle()), (speed = Infinity);
          if (ask.speed) speed = ask.speed;
          if (ask.signIn) sim.signIn();
          for (const [what, how] of Object.entries(ask.fail ?? {})) sim.fail(what, ...(how as any[]));
          for (const [name, patch] of Object.entries(ask.set ?? {})) Object.assign(sim.named(name), patch);
          for (const [name, paths] of Object.entries(ask.attach ?? {})) sim.named(name).attached = (paths as string[]).map((p) => ({ name: basename(p), data: readFileSync(p), at: Math.floor(statSync(p).mtimeMs / 1000) }));
        }
        return json({ log: sim.log, assignments: sim.assignments.map((a) => ({ name: a.name, status: a.status, files: a.files.map((f) => `${f.folder}${f.name} ${f.bytes}`) })) });
      }
      const type = req.headers["content-type"] ?? "";
      if (url.pathname === "/webservice/upload.php") {
        const form = await new Response(new Uint8Array(body), { headers: { "content-type": type } }).formData();
        const file = form.get("file_1") as File;
        if (form.get("token") !== "sim") throw new SimRefusal("invalidtoken", "Token inválido");
        const data = new Uint8Array(await file.arrayBuffer());
        return json(await sim.upload({ name: file.name, data, bytes: data.length }, Number(form.get("itemid")), String(form.get("filepath"))));
      }
      const form = new URLSearchParams(body.toString());
      if (url.pathname === "/login/token.php") return json(form.get("password") === "mal" ? { error: "Datos incorrectos", errorcode: "invalidlogin" } : (sim.signIn(), { token: "sim" }));
      if (sim.ended() || (form.get("wstoken") ?? form.get("token")) !== "sim") throw new SimRefusal("invalidtoken", "Token inválido");
      if (url.pathname.startsWith("/webservice/pluginfile.php/")) {
        const data = sim.file(SITE + url.pathname) ?? (url.pathname.endsWith("dibujo.png") ? DOT : null);
        if (!data) return res.writeHead(404).end(JSON.stringify({ error: "No está", errorcode: "filenotfound" }));
        return res.writeHead(200, { "content-type": "application/octet-stream" }).end(data);
      }
      const { wsfunction, wstoken: _token, moodlewsrestformat: _format, ...params } = unflatten(form);
      json(await sim.answer(wsfunction, params));
    } catch (e) {
      if (e instanceof SimCut) return req.socket.destroy();
      if (e instanceof SimRefusal) return json({ exception: "moodle_exception", errorcode: e.errorcode, message: e.message, error: e.message });
      console.error(e);
      res.writeHead(500).end();
    }
  })
  .listen(port, "127.0.0.1", () => console.log(`Moodle de prueba en http://127.0.0.1:${port}`));
