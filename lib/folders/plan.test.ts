import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import type { Assignment } from "../moodle/assignments.ts";
import { memoryDisk, OneFileError } from "./memory.ts";
import { askFor, DEFAULTS, estimate, filesOf, freeDir, inlineOf, inOrder, instructions, isDue, isWanted, matchDir, repeatedTitles, type Job } from "./plan.ts";
import { isGeneral, prepare, prepareAll, type Step } from "./prepare.ts";
import type { Folder } from "./types.ts";

process.env.TZ = "America/Panama";
const NOW = new Date(2027, 0, 12, 10).getTime();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const DOOR = "https://moodle.ulatina.edu.pa/webservice/pluginfile.php/77/mod_assign";
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const remote = (name: string, area = "introattachment/0", bytes = 1000) => ({ name, folder: "/", url: `${DOOR}/${area}/${encodeURIComponent(name)}`, bytes, type: null, at: NOW - 3 * DAY });

const base: Assignment = {
  id: 5, cmid: 501, courseId: 7, title: "Taller 3: Circuitos", url: "https://moodle.ulatina.edu.pa/mod/assign/view.php?id=501",
  instructions: `<h3>Pasos</h3><p>Mira <img src="${DOOR}/intro/circuito.png" alt="El circuito"> y la <a href="${DOOR}/introattachment/0/Gu%C3%ADa.docx?forcedownload=1">guía</a>.</p>`,
  files: [remote("Guía.docx"), remote("Datos.csv")], embedded: [remote("circuito.png", "intro"), remote("sin usar.png", "intro")],
  opensAt: null, dueAt: new Date(2027, 0, 15, 23, 59).getTime(), closesAt: new Date(2027, 0, 18, 23, 59).getTime(),
  online: true, rules: { files: { max: 2, bytes: 20 * 1024 * 1024, types: [".pdf"] }, text: false, other: [], statement: null, drafts: false, team: false, minutes: null, attempts: null },
  submission: { status: "new", files: [], text: null, changedAt: null, attempt: 1, editable: true, locked: false, graded: false, grade: null, gradedAt: null, comment: null, returned: [], extendedTo: null, readAt: NOW },
  readAt: NOW,
};
const make = (patch: Partial<Assignment> = {}): Assignment => ({ ...base, ...patch });
const job = (a: Assignment = base, more: Partial<Job> = {}): Job => ({ a, course: "Física II", repeated: false, worth: 7.5, ...more });
const empty: Folder = { cmid: 501, course: 7, path: "Física II/Taller 3 - Circuitos", here: true, choices: [], text: null, files: [], work: null };

describe("what goes in an assignment's folder", () => {
  test("what is attached, and only the pictures the text shows", () => {
    const files = filesOf(base);
    assert.deepEqual(files.map((f) => [f.name, f.picture]), [["Guía.docx", false], ["Datos.csv", false], ["circuito.png", true]]);
    assert.equal(files[0].day, "2027-01-09");
    assert.deepEqual(estimate([job()]), { files: 3, bytes: 3000 });
  });

  test("Moodle's files linked in the text come too; other sites stay as links", () => {
    const a = make({ files: [], embedded: [], instructions: `<a href="${DOOR}/intro/Anexo%201.pdf">x</a> <a href="https://otra.pa/a.pdf">y</a> <a href="https://moodle.ulatina.edu.pa/mod/forum/view.php?id=2">z</a>` });
    assert.deepEqual(filesOf(a).map((f) => [f.name, f.at, f.picture]), [["Anexo 1.pdf", null, false]]);
  });

  test("a picture pasted in the text is kept from the text itself", () => {
    const a = make({ files: [], embedded: [], instructions: `<p><img src="data:image/png;base64,${PNG}"><img src="data:image/png;base64,${PNG}"></p>` });
    const files = filesOf(a);
    assert.equal(files.length, 1, "the same picture twice is one file");
    assert.match(files[0].url, /^inline:[0-9a-f]{16}$/);
    assert.equal(files[0].name, "imagen-1.png");
    assert.equal(inlineOf(a, files[0].url), PNG);
    assert.equal(inlineOf(a, files[0].url.replace(/.$/, "x")), null);
    assert.equal(inlineOf(base, filesOf(base)[0].url), null);
  });
});

describe("which assignments get a folder", () => {
  const left = { ...DEFAULTS, all: false };
  const own = base.submission!;
  test("all of them, or only what is left to hand in", () => {
    const sent = make({ submission: { ...own, status: "submitted" } });
    const shut = make({ closesAt: NOW - HOUR, dueAt: NOW - DAY });
    const exam = make({ online: false, dueAt: NOW - DAY });
    for (const a of [base, sent, shut, exam]) assert.equal(isWanted(a, DEFAULTS, false, NOW), true);
    assert.deepEqual([base, sent, shut, exam].map((a) => isWanted(a, left, false, NOW)), [true, false, false, false]);
    assert.equal(isWanted(make({ online: false }), left, false, NOW), true, "an exam that hasn't happened");
    assert.equal(isWanted(base, left, false, NOW, true), false, "it already has a grade");
  });
  test("one that has a folder goes on being kept up to date, unless its subject is off", () => {
    const sent = make({ submission: { ...own, status: "submitted" } });
    assert.equal(isWanted(sent, left, true, NOW), true);
    assert.equal(isWanted(sent, { ...left, off: [7] }, true, NOW), false);
  });
  test("what is due first goes first", () => {
    const at = (cmid: number, dueAt: number | null) => job(make({ cmid, dueAt, closesAt: null }));
    const order = inOrder([at(1, null), at(2, NOW - DAY), at(3, NOW + 2 * DAY), at(4, NOW + HOUR), at(5, NOW - 9 * DAY)], NOW).map((j) => j.a.cmid);
    assert.deepEqual(order, [4, 3, 1, 2, 5]);
  });
  test("the same title twice, only inside a subject", () => {
    const all = [make({ cmid: 1, title: "Tarea 1" }), make({ cmid: 2, title: "TAREA  1." }), make({ cmid: 3, title: "Tarea 1", courseId: 8 }), make({ cmid: 4, title: "Tarea 2" })];
    assert.deepEqual([...repeatedTitles(all)], [1, 2]);
  });
  test("the folder the student already had for a subject", () => {
    assert.equal(matchDir("Física II", ["Cálculo", "fisica ii"]), "fisica ii");
    assert.equal(matchDir("Física II", ["fisica ii", "Física II"]), "Física II");
    assert.equal(matchDir("Física II", ["Física"]), null);
    assert.equal(freeDir("Física II", ["Física"]), "Física II");
    assert.equal(freeDir("Física II", ["fisica ii", "Física II (2)"]), "Física II (3)", "a new one is never one of the student's");
    assert.equal(askFor(job(), { ...DEFAULTS, into: { 7: "fisica ii" } }).into, "fisica ii");
    assert.equal(askFor(job(), DEFAULTS).into, "Física II");
  });
  test("a file waits when it failed, and a very big one until it is asked for", () => {
    const f = { url: "u", name: "a.pdf", at: 1, bytes: 10, picture: false, path: null, pdf: null, step: "fetch" as const, error: null, next: null, gone: false };
    assert.equal(isDue(f, "fetch", NOW), true);
    assert.equal(isDue(f, "convert", NOW), false);
    assert.equal(isDue({ ...f, error: "x", next: NOW + 1 }, "fetch", NOW), false);
    assert.equal(isDue({ ...f, error: "x", next: NOW - 1 }, "fetch", NOW), true);
    assert.equal(isDue({ ...f, error: "x" }, "fetch", NOW), false, "it waits for the student");
    assert.equal(isDue({ ...f, error: "x" }, "fetch", NOW, true), true);
    assert.equal(isDue({ ...f, bytes: 9e8 }, "fetch", NOW), false);
    assert.equal(isDue({ ...f, bytes: 9e8 }, "fetch", NOW, true), true);
    assert.equal(isDue({ ...f, gone: true }, "fetch", NOW, true), false);
  });
});

describe("the instructions", () => {
  const done: Folder["files"] = [
    { ...filesOf(base)[0], path: "Originals/Guía.docx", pdf: "Resources/Guía.pdf", step: "ready", error: null, next: null, gone: false },
    { ...filesOf(base)[1], path: "Resources/Datos.csv", pdf: null, step: "ready", error: null, next: null, gone: false },
    { ...filesOf(base)[2], path: "Resources/Images/circuito.png", pdf: null, step: "ready", error: null, next: null, gone: false },
  ];
  test("read whole, without Moodle", () => {
    const { text, facts, day } = instructions(job(), { ...empty, files: done }, "es");
    assert.equal(
      text.replaceAll("\u00a0", " "),
      `# Taller 3: Circuitos

- **Materia:** Física II
- **Entrega:** Viernes 15 de enero de 2027, 11:59 PM (America/Panama)
- **Moodle la recibe hasta:** Lunes 18 de enero de 2027, 11:59 PM (America/Panama)
- **Vale:** 7.5 de los 100 puntos de la nota final
- **Se entrega:** Hasta 2 archivos: PDF, de hasta 20 MB cada uno.
- **En Moodle:** [abrir la tarea](https://moodle.ulatina.edu.pa/mod/assign/view.php?id=501) (actividad 501)
- **Leído de Moodle:** Martes 12 de enero de 2027, 10:00 AM

## Instrucciones

### Pasos

Mira ![El circuito](Resources/Images/circuito.png) y la [guía](Resources/Guía.pdf).

## Archivos

- [Guía.docx](Resources/Guía.pdf) en PDF ([original](Originals/Guía.docx))
- [Datos.csv](Resources/Datos.csv), 1 KB
`,
    );
    assert.deepEqual(facts, { worth: 7.5, extendedTo: null });
    assert.equal(day, "2027-01-12");
    assert.doesNotMatch(text, /token|webservice/, "nothing that needs the app's session");
  });

  test("what isn't here is said, with where to see it", () => {
    const [guide, data] = done;
    const { text } = instructions(job(), { ...empty, files: [{ ...guide, path: null, pdf: null, step: "fetch" }, { ...data, step: "removed" }] }, "es");
    assert.match(text, /- Guía\.docx, 1.KB: todavía no está aquí \(\[verlo en Moodle\]\(https:\/\/moodle\.ulatina\.edu\.pa\/pluginfile\.php\//);
    assert.match(text, /- Datos\.csv, 1.KB: lo quitaste de esta carpeta/);
    assert.match(text, /\*\(Imagen que solo se ve en Moodle: El circuito\)\*|\[Imagen que solo se ve en Moodle: El circuito\]\(/);
    const [first] = done;
    assert.match(instructions(job(), { ...empty, files: [{ ...first, pdf: null, step: "convert" }] }, "es").text, /- \[Guía\.docx\]\(Originals\/Guía\.docx\)/, "without its PDF, the original");
  });

  test("nothing is made up", () => {
    const a = make({ dueAt: null, closesAt: null, instructions: "", files: [], embedded: [], online: false });
    const { text } = instructions(job(a, { worth: undefined }), empty, "es");
    assert.match(text, /\*\*Entrega:\*\* sin fecha en Moodle/);
    assert.match(text, /\*\*Vale:\*\* no se sabe, porque Moodle no lo dice/);
    assert.match(text, /\*\*Se entrega:\*\* en clase o por otro medio, no en Moodle/);
    assert.match(text, /Moodle no muestra instrucciones para esta tarea\./);
    assert.doesNotMatch(text, /Archivos/);
    assert.match(instructions(job(make({ instructions: "" })), empty, "en").text, /The teacher wrote nothing and only left files\./);
  });

  test("the student's extension is the date that counts", () => {
    const a = make({ submission: { ...base.submission!, extendedTo: new Date(2027, 0, 20, 12).getTime() } });
    assert.match(instructions(job(a), empty, "en").text, /\*\*Due:\*\* Wednesday, January 20, 2027, 12:00.PM/);
  });

  test("reading the same again changes nothing, and each change is noticed", () => {
    const at = (a: Assignment, more: Partial<Job> = {}, files = done) => instructions(job(a, more), { ...empty, files }, "es");
    const first = at(base);
    assert.equal(at(make({ readAt: NOW + DAY })).key, first.key);
    assert.notEqual(at(make({ readAt: NOW + DAY })).text, first.text, "the date is told anyway");
    for (const other of [at(make({ dueAt: NOW + 9 * DAY })), at(make({ instructions: "<p>Otra cosa</p>" }))]) {
      assert.notEqual(other.key, first.key);
      assert.notEqual(other.asked, first.asked, "the teacher changed it");
    }
    assert.equal(at(base, { worth: 7.500001 }).key, first.key, "what isn't seen isn't a change");
    for (const other of [at(base, { worth: 8 }), at(base, {}, done.slice(1)), at(base, { course: "Física 2" })]) {
      assert.notEqual(other.key, first.key);
      assert.equal(other.asked, first.asked, "the teacher asks for the same");
    }
  });

  test("the organizer keeps what only the app knew", () => {
    const later = NOW + 20 * DAY;
    const app = instructions(job(make({ submission: { ...base.submission!, extendedTo: later } })), { ...empty, files: done }, "es");
    assert.deepEqual(app.facts, { worth: 7.5, extendedTo: later });
    const text = { path: "INSTRUCTIONS.md", key: app.key, asked: app.asked, facts: app.facts, here: true };
    const organizer = instructions(job(make({ submission: null }), { worth: undefined }), { ...empty, files: done, text }, "es");
    assert.deepEqual([organizer.key, organizer.asked, organizer.facts], [app.key, app.asked, app.facts]);
    assert.match(instructions(job(base, { worth: null }), { ...empty, text }, "es").text, /no se sabe/, "the app does know that it isn't known");
  });
});

describe("preparing a folder", () => {
  const TERM = "27-1";
  const setUp = async (options: Parameters<typeof memoryDisk>[0] = {}) => {
    const done: string[] = [];
    const disk = memoryDisk({ ...options, before: (what, name) => (what !== "open" && done.push(what === "write" ? "write" : `${what} ${name}`), options.before?.(what, name)) });
    await disk.pick(TERM);
    await disk.set(TERM, DEFAULTS, true);
    const steps: Step[] = [];
    return { disk, done, steps, run: { disk, term: TERM, options: DEFAULTS, converter: true, told: (s: Step) => void steps.push(s) } };
  };

  test("the text first, then the files, their PDFs and the text with its links", async () => {
    const { disk, done, steps, run } = await setUp();
    const folder = await prepare(run, job());
    assert.deepEqual(done, ["write", "fetch Guía.docx", "fetch Datos.csv", "fetch circuito.png", "write", "convert Guía.docx", "write"]);
    assert.deepEqual(folder.files.map((f) => f.step), ["ready", "ready", "ready"]);
    assert.equal(folder.path, "Física II/Taller 3 - Circuitos");
    assert.match(disk.read(TERM, 501), /\[Guía\.docx\]\(Resources\/Guía\.pdf\) en PDF/);
    assert.deepEqual(steps.map((s) => `${s.doing} ${s.file}`).slice(-1), ["convert Guía.docx"]);
    done.length = 0;
    await prepare(run, job());
    assert.deepEqual(done, [], "the second time there is nothing to do");
  });

  test("an older reading never undoes a newer one", async () => {
    const { disk, done, run } = await setUp();
    await prepare(run, job(make({ instructions: "<p>ocho</p>", readAt: NOW })));
    done.length = 0;
    await prepare(run, job(make({ instructions: "<p>cinco</p>", files: [], readAt: NOW - 60_000 })));
    assert.deepEqual(done, []);
    assert.match(disk.read(TERM, 501), /ocho/);
    await prepare(run, job(make({ instructions: "<p>nueve</p>", readAt: NOW + 60_000 })));
    assert.match(disk.read(TERM, 501), /nueve/);
  });

  test("one file that fails doesn't stop the rest, and isn't tried again right away", async () => {
    const { disk, done, run } = await setUp({ before: (what, name) => { if (what === "fetch" && name === "Datos.csv") throw new OneFileError("Moodle respondió 404", Date.now() + 1e6); } });
    const folder = await prepare(run, job());
    assert.deepEqual(folder.files.map((f) => [f.step, f.error]), [["ready", null], ["fetch", "Moodle respondió 404"], ["ready", null]]);
    assert.match(disk.read(TERM, 501), /Datos\.csv.*todavía no está aquí/);
    done.length = 0;
    await prepare(run, job());
    assert.deepEqual(done, []);
    await prepare(run, job(), { again: true });
    assert.deepEqual(done, ["fetch Datos.csv"], "the student can ask");
  });

  test("trouble with Moodle itself stops everything, and it goes on later from there", async () => {
    let down = true;
    const { done, run } = await setUp({ before: (what, name) => { if (down && what === "fetch" && name === "Datos.csv") throw new Error("No se pudo conectar a Moodle"); } });
    await assert.rejects(prepare(run, job()), /No se pudo conectar/);
    down = false;
    done.length = 0;
    const folder = await prepare(run, job());
    assert.deepEqual(done, ["write", "fetch Datos.csv", "fetch circuito.png", "write", "convert Guía.docx", "write"]);
    assert.ok(folder.files.every((f) => f.step === "ready"));
  });

  test("without LibreOffice the originals are there, and the PDFs come when there is one", async () => {
    const { disk, done, run } = await setUp();
    await prepare({ ...run, converter: false }, job());
    assert.match(disk.read(TERM, 501), /\[Guía\.docx\]\(Originals\/Guía\.docx\)/);
    done.length = 0;
    await prepare(run, job());
    assert.deepEqual(done, ["convert Guía.docx", "write"]);
  });

  test("it stops when it is told to, between one file and the next", async () => {
    const { done, run } = await setUp();
    await prepare({ ...run, goes: () => done.length < 3 }, job());
    assert.deepEqual(done, ["write", "fetch Guía.docx", "fetch Datos.csv"]);
  });

  test("all of them: trouble with one folder leaves the others going, and trouble with everything stops", async () => {
    const jobs = [1, 2, 3].map((n) => job(make({ cmid: n, title: `Taller ${n}`, files: [remote(`${n}.pdf`)], instructions: "", embedded: [] })));
    const { done, run } = await setUp({ before: (what, name) => { if (what === "open" && name === "Taller 1") throw new Error("«Originals» es un enlace a otro lugar, así que no se usa."); } });
    const ready: number[] = [];
    const first = await prepareAll(run, jobs, (f) => ready.push(f.cmid));
    assert.equal(first.error, null);
    assert.deepEqual([Object.keys(first.wrong), ready], [["1"], [2, 3]]);
    assert.deepEqual(done.filter((x) => x !== "write"), ["fetch 2.pdf", "fetch 3.pdf"]);
    const down = await setUp({ before: (what) => { if (what === "fetch") throw new Error("No se pudo conectar a Moodle (timeout)."); } });
    const second = await prepareAll(down.run, jobs, () => {});
    assert.match(second.error!.message, /No se pudo conectar/);
    assert.deepEqual(down.done, ["write", "fetch 1.pdf"], "it doesn't insist with the next one");
  });

  test("the app's program says these things about everything", async () => {
    const source = ["files", "convert", "folders"].map((f) => readFileSync(new URL(`../../src-tauri/src/${f}.rs`, import.meta.url), "utf8")).join("\n");
    const value = (name: string) => new RegExp(`const ${name}: &str = "([^"]+)"`).exec(source)![1];
    for (const name of ["UNREACHED", "EXPIRED", "UNCONNECTED", "FULL", "STOPPED", "NO_ROOT"]) assert.ok(isGeneral(new Error(value(name))), name);
    assert.ok(source.includes('"Falta LibreOffice para hacer los PDF."') && isGeneral(new Error("Falta LibreOffice para hacer los PDF.")));
    for (const name of ["NO_FOLDER", "PASSWORD", "DAMAGED"]) assert.ok(!isGeneral(new Error(value(name))), name);
  });

  test("a folder that has to be chosen, or that isn't there, is left alone", async () => {
    const { disk, done, run } = await setUp();
    const open = disk.open;
    disk.open = async () => ({ ...empty, here: false, choices: ["Taller 3", "taller 3."] });
    assert.deepEqual((await prepare(run, job())).choices, ["Taller 3", "taller 3."]);
    disk.open = open;
    assert.deepEqual(done, []);
  });
});
