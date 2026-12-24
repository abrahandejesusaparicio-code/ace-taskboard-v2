import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { runner } from "../moodle/run.ts";
import { simCaller, simMoodle } from "../moodle/sim.ts";
import { moodleSourceWith } from "../sorter/moodleSource.ts";
import { connect, prepareFolders } from "./organizer.ts";
import { DEFAULTS } from "./plan.ts";

// A stand-in for the app's program: the same lines, with folders in memory.
const home = mkdtempSync(join(tmpdir(), "ace-organizer-"));
const program = (name: string, code: string) => {
  const path = join(home, name);
  writeFileSync(path, `#!${process.execPath}\n${code}`, { mode: 0o755 });
  return path;
};
const memory = new URL("./memory.ts", import.meta.url).href;
const seen = join(home, "seen.txt");
const app = program("app.mjs", `
import { appendFileSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { memoryDisk } from ${JSON.stringify(memory)};
const disk = memoryDisk();
const { terms } = JSON.parse(readFileSync(process.env.XDG_DATA_HOME + "/com.ace.taskboard.v2/folders.json", "utf8"));
for (const [term, { options }] of Object.entries(terms)) { await disk.pick(term); await disk.set(term, options, true); }
console.log("algo que no es una respuesta");
for await (const line of createInterface({ input: process.stdin })) {
  const { do: what, term, ...rest } = JSON.parse(line);
  appendFileSync(${JSON.stringify(seen)}, [what, term, rest.job?.title ?? rest.cmid ?? ""].join(" ") + "\\n");
  try {
    const ok = what === "look" ? await disk.look(term) : what === "open" ? await disk.open(term, rest.job) : what === "write" ? await disk.write(term, rest.cmid, rest.text) : await disk[what](term, rest.cmid, rest.url);
    console.log(JSON.stringify({ ok }));
  } catch (e) { console.log(JSON.stringify({ no: e.message })); }
}`);
const busy = program("open.mjs", `console.log(JSON.stringify({ open: true }));`);
const write = (path: string, options: object | null, term = "26-03") => {
  mkdirSync(join(home, "com.ace.taskboard.v2"), { recursive: true });
  writeFileSync(join(home, "com.ace.taskboard.v2", "folders.json"), JSON.stringify({ app: path, terms: { [term]: { root: "/x", options } } }));
  writeFileSync(seen, "");
};
const asked = () => readFileSync(seen, "utf8").trim().split("\n");

describe("the organizer and the folders", () => {
  const was = process.env.XDG_DATA_HOME;
  before(() => void (process.env.XDG_DATA_HOME = home));
  after(() => {
    if (was == null) delete process.env.XDG_DATA_HOME;
    else process.env.XDG_DATA_HOME = was;
    rmSync(home, { recursive: true });
  });
  const go = async (sim = simMoodle()) => {
    const ask = runner(simCaller(sim));
    const source = moodleSourceWith(ask);
    await source.pending();
    await source.activities("running");
    const before = sim.log.length;
    const told = await prepareFolders(ask, source);
    return { told, calls: sim.log.slice(before) };
  };

  test("prepares every assignment of the term, without asking Moodle again", async () => {
    write(app, { ...DEFAULTS, names: { 1: "Física" } });
    const { told, calls } = await go();
    assert.deepEqual(told, [{ term: "26-03", folders: 9, files: 3, trouble: [] }]);
    assert.deepEqual(calls, [], "what filled the board was enough");
    assert.equal(asked().filter((x) => x.startsWith("open")).length, 9);
    assert.equal(asked().filter((x) => x.startsWith("open"))[0], "open 26-03 Taller 1: Vectores", "the one due first");
    assert.equal(asked().filter((x) => x.startsWith("convert")).length, 1);
  });

  test("only what is left to hand in is what Moodle lists as pending", async () => {
    write(app, { ...DEFAULTS, all: false, off: [2] });
    const { told, calls } = await go();
    assert.deepEqual(told!.map((x) => x.folders), [3]);
    assert.deepEqual(asked().filter((x) => x.startsWith("open")).map((x) => x.slice(11)), ["Taller 1: Vectores", "Proyecto: Propuesta", "Informe 2: Péndulo"]);
    assert.deepEqual(calls, []);
  });

  test("leaves it to the app when it is open, and does nothing when it was asked to wait", async () => {
    write(busy, DEFAULTS);
    assert.equal((await go()).told, null);
    write(app, { ...DEFAULTS, paused: true });
    assert.deepEqual((await go()).told, []);
    write(app, DEFAULTS, "25-01");
    assert.deepEqual((await go()).told, [], "a term that already ended");
    assert.deepEqual(asked(), [""], "it isn't even looked at");
    write("/no/esta", DEFAULTS);
    assert.equal((await go()).told, null, "the app isn't installed any more");
  });

  test("a program that dies says so instead of waiting forever", async () => {
    const disk = connect(program("dies.mjs", "process.exit(3);"));
    await assert.rejects(disk.look("26-03"), /se cerró/);
    await assert.rejects(disk.look("26-03"), /se cerró/);
    await assert.rejects(connect("/no/esta").look("26-03"), /ENOENT/);
  });
});
