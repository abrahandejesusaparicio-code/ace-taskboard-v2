import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { assignmentState, readAssignment, type Assignment } from "./assignments.ts";
import { accepts, moodleName, namesFor, pickable } from "./files.ts";
import { elsewhere, handIn, HandInError, outcome, problems, staying, type Hands, type LocalFile, type Mark, type Plan, type Step } from "./handIn.ts";
import { readGrades } from "./readGrades.ts";
import { isAuthError, runner } from "./run.ts";
import { heard, simCaller, simMoodle, type Sim } from "./sim.ts";

const MB = 1024 * 1024;
let clock = Date.parse("2026-11-01T12:00:00-05:00");
const now = () => (clock += 1000);

const local = (name: string, bytes = 1000): LocalFile => ({ name, bytes, at: 1 });
const setup = async (name: string, over: Partial<Hands> = {}) => {
  const sim = simMoodle(now);
  const target = sim.named(name);
  const call = simCaller(sim);
  const saw = await readAssignment(call, { id: target.id, cmid: target.cmid, courseId: target.course }, now());
  sim.log.length = 0;
  const steps: Step[] = [];
  const marks: Mark[] = [];
  const hands: Hands = {
    read: call, write: call, now, wait: async () => {}, mark: (m) => marks.push(m),
    async upload(f, area, told) {
      const folder = "folder" in f ? f.folder : "/";
      const [r] = (await sim.upload({ name: f.name, bytes: f.bytes ?? 0, data: null }, area, folder).catch(heard("upload"))) as any[];
      if (r.error) throw new Error(r.error);
      told(f.bytes ?? 0);
      return { area: r.itemid, name: r.filename, bytes: r.filesize };
    },
    ...over,
  };
  const plan = (p: Partial<Plan>): Plan => ({ keep: saw.submission!.files, add: [], send: true, accepted: false, ...p });
  const go = (p: Partial<Plan>, a: Assignment = saw) => handIn(a, plan(p), hands, (s) => steps.push(s));
  const fails = async (p: Partial<Plan>, a?: Assignment) => {
    try {
      await go(p, a);
    } catch (e) {
      if (e instanceof HandInError) return e;
      throw e;
    }
    throw new Error("it should have failed");
  };
  return { sim, target, saw, steps, marks, hands, plan, go, fails, call };
};
const writes = (sim: Sim) => sim.log.filter((x) => /save|submit_for|upload/.test(x));
const names = (a: Assignment) => a.submission!.files.map((f) => f.name);

describe("handing in", () => {
  test("a file goes up, is saved and Moodle confirms it", async () => {
    const { go, sim, target, steps, marks } = await setup("TALLER 1");
    const a = await go({ add: [local("Taller 1.pdf"), local("Fotos.zip", 3000)] });
    assert.equal(assignmentState(a, clock), "submitted");
    assert.deepEqual(names(a), ["Taller 1.pdf", "Fotos.zip"]);
    assert.deepEqual(target.files.map((f) => f.bytes), [1000, 3000]);
    assert.deepEqual(writes(sim), ["upload", "upload", "mod_assign_save_submission"], "one step where Moodle keeps no drafts");
    assert.deepEqual([...new Set(steps.map((s) => s.at))], ["looking", "uploading", "saving", "checking"]);
    assert.equal(Math.max(...steps.map((s) => (s.at === "uploading" ? s.part : 0))), 1);
    assert.equal(marks.length, 1);
    assert.equal(outcome(marks[0], a.submission!), "done");
  });

  test("where there are drafts, saving and sending are two things", async () => {
    const one = await setup("PROYECTO");
    const saved = await one.go({ add: [local("Avance.docx")], send: false });
    assert.equal(assignmentState(saved, clock), "draft");
    assert.ok(!one.sim.log.includes("mod_assign_submit_for_grading"));

    one.sim.log.length = 0;
    const sent = await handIn(saved, { keep: saved.submission!.files, add: [], send: true, accepted: true }, one.hands);
    assert.equal(assignmentState(sent, clock), "submitted");
    assert.deepEqual(writes(one.sim), ["mod_assign_submit_for_grading"], "nothing goes up again only to send it");

    const both = await setup("PROYECTO");
    assert.equal((await both.go({ add: [local("Final.pdf")], accepted: true })).submission!.status, "submitted");
  });

  test("what stays goes up again, because Moodle replaces the whole set", async () => {
    const { go, target, saw } = await setup("TALLER 2");
    target.files[1].folder = "/fotos/";
    saw.submission!.files[1].folder = "/fotos/";
    const a = await go({ add: [local("Anexo.pdf")] });
    assert.deepEqual(names(a), ["Taller 2.pdf", "Fotos.zip", "Anexo.pdf"]);
    assert.equal(a.submission!.files[1].folder, "/fotos/", "each one in its folder");
  });

  test("only what the student took out goes away", async () => {
    const { go, saw } = await setup("TALLER 2");
    assert.deepEqual(names(await go({ keep: saw.submission!.files.slice(0, 1), add: [local("Nuevo.pdf")] })), ["Taller 2.pdf", "Nuevo.pdf"]);
  });

  test("names Moodle changes are still recognized", async () => {
    const { go } = await setup("TALLER 1");
    assert.deepEqual(names(await go({ add: [local("I&D: 'final'.pdf")] })), ["ID final.pdf"]);
    assert.equal(moodleName('a/b\\c:"d"<e>|f`g\u0007.pdf'), "abcdefg.pdf");
  });
});

describe("what is checked before", () => {
  const kinds = (a: Assignment, p: Partial<Plan>) => problems(a, { keep: a.submission!.files, add: [], send: true, accepted: false, ...p }, clock).map((x) => x.kind);

  test("size, number, kind and names", async () => {
    const { saw } = await setup("INFORME 2");
    assert.deepEqual(kinds(saw, { add: [local("a.pdf")] }), []);
    assert.deepEqual(kinds(saw, {}), ["empty"]);
    assert.deepEqual(kinds(saw, { add: [local("a.docx", 21 * MB)] }), ["big", "type"]);
    assert.deepEqual(kinds(saw, { add: [local("a.pdf"), local("b.pdf")] }), ["many"]);
    assert.deepEqual(kinds(saw, { add: [local("a.pdf", 0)] }), ["blank"]);
    const { saw: two } = await setup("TALLER 2");
    assert.deepEqual(kinds(two, { add: [local("Taller 2.pdf")] }), ["same"]);
    assert.deepEqual(kinds(two, { add: [local("Taller 2.pdf")], keep: two.submission!.files.slice(1) }), [], "taking the old one out solves it");
    assert.deepEqual(kinds(two, {}), ["unchanged"]);
  });

  test("the statement is the student's to accept", async () => {
    const { saw, fails, sim } = await setup("PROYECTO");
    assert.deepEqual(kinds(saw, { add: [local("a.pdf")] }), ["statement"]);
    assert.deepEqual(kinds(saw, { add: [local("a.pdf")], send: false }), [], "a draft needs none");
    assert.equal((await fails({ add: [local("a.pdf")] })).kind, "problems");
    assert.deepEqual(writes(sim), []);
  });

  test("what this app doesn't do is left to Moodle's page", async () => {
    for (const [name, why] of [["ENSAYO", "text"], ["TRABAJO EN GRUPO", "team"]] as const) {
      const { saw, fails, sim } = await setup(name);
      assert.equal(elsewhere(saw), why);
      assert.equal((await fails({ add: [local("a.pdf")] })).kind, "problems");
      assert.deepEqual(writes(sim), []);
    }
    const { saw, fails, sim } = await setup("PRUEBA CORTA");
    assert.deepEqual(kinds(saw, { add: [local("a.pdf")] }), ["closed"]);
    assert.equal((await fails({ add: [local("a.pdf")] })).kind, "problems");
    assert.deepEqual(writes(sim), []);
  });

  test("groups of files, as Moodle has them", () => {
    assert.deepEqual([accepts([], "x.exe"), accepts([".pdf"], "A.PDF"), accepts([".pdf"], "a.docx"), accepts(["document"], "a.pdf"), accepts(["image"], "a.pdf")], [true, true, false, true, false]);
    assert.equal(accepts(["application/x-raro"], "a.pdf"), null, "Moodle decides");
    assert.equal(accepts([".pdf", "application/x-raro"], "a.pdf"), true);
  });
});

describe("the files chosen", () => {
  test("a new one takes the place of the one with the same name", async () => {
    const { saw } = await setup("TALLER 2");
    const [first, second] = saw.submission!.files;
    assert.deepEqual(staying(saw, [], new Set()), [first, second]);
    assert.deepEqual(staying(saw, [local(first.name)], new Set()), [second]);
    assert.deepEqual(staying(saw, [local("otro.pdf")], new Set(["/" + second.name])), [first]);
  });
  test("where there is room for one, the new one stays alone", async () => {
    const { saw } = await setup("TALLER 2");
    const one = { ...saw, rules: { ...saw.rules, files: { ...saw.rules.files!, max: 1 } } };
    assert.deepEqual(staying(one, [local("otro.pdf")], new Set()), []);
    assert.equal(staying(one, [], new Set()).length, 2, "nothing goes away just by looking");
  });
  test("they wait under the name Moodle will give them", () => {
    const names = (...n: string[]) => namesFor(n.map((name) => ({ name })));
    assert.deepEqual(names("Informe: final.pdf", "a/b.pdf", "¿Qué?.pdf"), ["Informe final.pdf", "ab.pdf", "¿Qué_.pdf"]);
    assert.deepEqual(names("Foto.jpg", "Foto.jpg", "Foto.jpg"), ["Foto.jpg", "Foto (2).jpg", "Foto (3).jpg"]);
    assert.deepEqual(names("...", ".oculto", "sin extension", "sin extension"), ["archivo", "oculto", "sin extension", "sin extension (2)"]);
    assert.deepEqual(names("fdp.\u202etxt"), ["fdp.txt"], "nothing that makes a name read backwards");
  });
  test("the picker offers what the assignment takes", () => {
    assert.equal(pickable([]), undefined);
    assert.equal(pickable([".pdf"]), ".pdf");
    assert.match(pickable(["document", ".zip"])!, /\.docx,.*\.pdf,.*\.zip$/);
    assert.equal(pickable([".pdf", "something new/kind"]), undefined, "better everything than hiding a file it takes");
  });
});

describe("when something goes wrong", () => {
  const file = { add: [local("Taller.pdf")] };

  test("the answer is lost, but it got there: it is handed in, and only once", async () => {
    const { go, sim } = await setup("TALLER 1");
    sim.fail("mod_assign_save_submission", "lost");
    assert.equal((await go(file)).submission!.status, "submitted");
    assert.equal(sim.log.filter((x) => x === "mod_assign_save_submission").length, 1);
  });

  test("it never got there: nothing changed, and it says so", async () => {
    const { fails, sim, target } = await setup("TALLER 1");
    sim.fail("mod_assign_save_submission", "cut");
    const e = await fails(file);
    assert.deepEqual([e.kind, target.status, e.now?.submission?.status], ["lost", "new", "new"]);
  });

  test("Moodle was still working on it when the connection was cut", async () => {
    const { go, sim, target } = await setup("TALLER 1");
    const real = sim.answer;
    let looks = 0;
    sim.answer = async (fn, params) => {
      if (fn === "mod_assign_save_submission") sim.fail(fn, "cut");
      // It ends after the first look that follows the cut.
      if (fn === "mod_assign_get_submission_status" && sim.log.includes("mod_assign_save_submission") && looks++ === 1) Object.assign(target, { status: "submitted", changed: target.changed + 99, files: [{ name: "Taller.pdf", folder: "/", bytes: 1000, data: null, at: 1 }] });
      return real(fn, params);
    };
    assert.equal((await go(file)).submission!.status, "submitted");
  });

  test("Moodle can't be asked afterwards: it is not said to be handed in, nor lost", async () => {
    const { fails, sim, marks, call, saw } = await setup("TALLER 1");
    const real = sim.answer;
    sim.answer = async (fn, params) => {
      const r = await real(fn, params);
      if (fn === "mod_assign_save_submission") sim.fail("mod_assign_get_submission_status", "cut", "cut", "cut", "cut");
      return r;
    };
    const e = await fails(file);
    assert.deepEqual([e.kind, e.now], ["unsure", null]);
    assert.equal(outcome(marks[0], (await readAssignment(call, saw, now())).submission!), "done", "the mark settles it the next time Moodle answers");
  });

  test("Moodle says no, in its own words", async () => {
    const { fails, sim } = await setup("TALLER 1");
    sim.fail("mod_assign_save_submission", "no");
    const e = await fails(file);
    assert.deepEqual([e.kind, e.said], ["refused", "Algo salió mal en Moodle"]);
  });

  test("the date passed while it was uploading", async () => {
    const { fails, target, hands } = await setup("INFORME 2");
    const { upload } = hands;
    hands.upload = async (...x) => {
      const r = await upload(...x);
      target.cutoff = 1;
      return r;
    };
    const e = await fails({ add: [local("a.pdf")] });
    assert.deepEqual([e.kind, e.said, target.status], ["refused", "The due date for this assignment has now passed", "new"]);
  });

  test("saved but not sent is never called handed in", async () => {
    for (const how of ["no", "cut"] as const) {
      const { fails, sim } = await setup("PROYECTO");
      sim.fail("mod_assign_submit_for_grading", how);
      const e = await fails({ ...file, accepted: true });
      assert.deepEqual([e.kind, assignmentState(e.now!, clock)], ["draft", "draft"]);
    }
    const lost = await setup("PROYECTO");
    lost.sim.fail("mod_assign_submit_for_grading", "lost");
    assert.equal((await lost.go({ ...file, accepted: true })).submission!.status, "submitted");
    const half = await setup("PROYECTO");
    half.sim.fail("mod_assign_save_submission", "lost");
    assert.equal((await half.fails({ ...file, accepted: true })).kind, "draft", "the save arrived; sending is still to do");
  });

  test("a file that doesn't go up changes nothing", async () => {
    const { fails, sim, target } = await setup("TALLER 2");
    sim.fail("upload", "cut");
    const e = await fails(file);
    assert.equal(e.kind, "upload");
    assert.equal(target.files.length, 2);
    assert.ok(!sim.log.includes("mod_assign_save_submission"));
  });

  test("the student stops it", async () => {
    let on = false;
    const { fails, sim, target } = await setup("TALLER 1", { stopped: () => on });
    const { upload } = sim;
    sim.upload = async (...x) => ((on = true), upload(...x));
    assert.equal((await fails(file)).kind, "stopped");
    assert.deepEqual([target.status, sim.log.includes("mod_assign_save_submission")], ["new", false]);
  });

  test("trying again what did arrive sends nothing twice", async () => {
    const { go, sim, saw } = await setup("TALLER 1");
    await go(file);
    sim.log.length = 0;
    assert.equal((await go(file, saw)).submission!.status, "submitted", "the screen still shows how it was before");
    assert.deepEqual(writes(sim), []);
  });

  test("someone handed in something else meanwhile: before starting or during the upload", async () => {
    const other = (t: any) => Object.assign(t, { status: "submitted", changed: t.changed + 99, files: [{ name: "Desde GFROG.pdf", folder: "/", bytes: 5, data: null, at: 1 }] });
    const early = await setup("TALLER 1");
    other(early.target);
    const e = await early.fails(file);
    assert.deepEqual([e.kind, names(e.now!), writes(early.sim)], ["changed", ["Desde GFROG.pdf"], []]);

    const late = await setup("TALLER 1");
    const { upload } = late.sim;
    late.sim.upload = async (...x) => (other(late.target), upload(...x));
    const f = await late.fails(file);
    assert.deepEqual([f.kind, names(f.now!)], ["changed", ["Desde GFROG.pdf"]]);
    assert.ok(!late.sim.log.includes("mod_assign_save_submission"), "it wasn't overwritten");
  });

  test("Moodle kept something else than what was sent", async () => {
    // The teacher lowers the limit in the middle: Moodle drops the big file quietly.
    const { fails, sim, target } = await setup("TALLER 1");
    const real = sim.answer;
    sim.answer = async (fn, params) => {
      if (fn === "mod_assign_save_submission") target.bytes = 10 * MB;
      return real(fn, params);
    };
    const e = await fails({ add: [local("Grande.pdf", 15 * MB), local("Chico.pdf")] });
    assert.deepEqual([e.kind, names(e.now!)], ["other", ["Chico.pdf"]]);
  });

  test("the session ends before or after the upload: it stops at once, and goes after signing in", async () => {
    for (const when of ["upload", "mod_assign_save_submission"]) {
      const { go, hands, sim } = await setup("TALLER 1");
      hands.read = ((read) => (fn, params) => runner(read)(fn, params))(hands.read) as typeof hands.read;
      sim.fail(when, "out");
      await assert.rejects(go(file), isAuthError);
      assert.equal(sim.log.at(-1), when, "nothing else is asked with a session that ended");
      assert.deepEqual([sim.named("TALLER 1").status, sim.named("TALLER 1").files], ["new", []]);
      sim.signIn();
      assert.equal((await go(file)).submission!.status, "submitted");
    }
  });
});

describe("with the app's own reader", () => {
  test("every look asks Moodle again", async () => {
    const { go, hands, sim } = await setup("PROYECTO");
    const { read } = hands;
    hands.read = (fn, params) => runner(read)(fn, params);
    assert.equal((await go({ add: [local("a.pdf")], accepted: true })).submission!.status, "submitted");
    assert.equal(sim.log.filter((x) => x === "mod_assign_get_submission_status").length, 3, "before, after the upload and at the end");
  });
});

describe("the simulated Moodle", () => {
  test("the whole app can be synced with it", async () => {
    const sim = simMoodle(() => clock);
    const all = await readGrades(runner(simCaller(sim)), { now: clock });
    assert.deepEqual([all.books.length, all.assignments?.length, all.failed, all.partial], [2, 9, [], false]);
    const as = (name: string) => assignmentState(all.assignments!.find((a) => a.title.toUpperCase().startsWith(name))!, clock);
    assert.deepEqual(["TALLER 1", "TALLER 2", "INFORME 2", "PRUEBA CORTA", "TALLER 3"].map(as), ["open", "submitted", "late", "closed", "reopened"]);
  });
});
