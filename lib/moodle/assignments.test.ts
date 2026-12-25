import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import type { Gradebook, GradeItem } from "../grades/types.ts";
import type { Caller } from "../sorter/moodleSource.ts";
import { activityOf, AssignmentGoneError, assignmentState, deadlines, handedLate, newest, readAssignment, takesChanges, toAssignment, toSubmission, withActivity, type Assignment } from "./assignments.ts";
import { canOpen, extension, fileAt, fileKind, isMoodleFile, OPENABLE, sizeText, toFiles } from "./files.ts";

const NOW = Date.parse("2026-11-01T12:00:00-05:00");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const at = (days: number) => Math.floor((NOW + days * DAY) / 1000);
const FILES = "https://moodle.ulatina.edu.pa/webservice/pluginfile.php/9/mod_assign";

const config = (plugin: string, name: string, value: string) => ({ plugin, subtype: "assignsubmission", name, value });
const FILE_ONLY = [config("file", "enabled", "1"), config("file", "maxfilesubmissions", "20"), config("file", "maxsubmissionsizebytes", "20971520"), config("file", "filetypeslist", ""), config("comments", "enabled", "1"), { plugin: "comments", subtype: "assignfeedback", name: "enabled", value: "1" }];
const raw = (over: object = {}) => ({ id: 5, cmid: 900, name: "TALLER  1", duedate: at(3), allowsubmissionsfromdate: at(-9), cutoffdate: 0, nosubmissions: 0, submissiondrafts: 0, requiresubmissionstatement: 0, teamsubmission: 0, maxattempts: -1, intro: "<p>Hazlo</p>", configs: FILE_ONLY, ...over });
const own = (over: object = {}, files: object[] = []) => ({ status: "submitted", timemodified: at(-1), attemptnumber: 0, plugins: [{ type: "file", fileareas: [{ area: "submission_files", files }] }], ...over });
const status = (last: object = {}, more: object = {}) => ({ lastattempt: { submission: own({ status: "new" }), submissionsenabled: true, locked: false, graded: false, canedit: true, extensionduedate: 0, ...last }, ...more });
const make = (def: object = {}, last: object = {}, more: object = {}): Assignment => toAssignment(raw(def), 50, NOW, toSubmission(status(last, more), NOW));
const state = (def: object = {}, last: object = {}, now = NOW) => assignmentState(make(def, last), now);

describe("what an assignment asks for", () => {
  test("the rules, as Moodle has them", () => {
    const { rules } = make();
    assert.deepEqual(rules, { files: { max: 20, bytes: 20971520, types: [] }, text: false, other: [], statement: null, drafts: false, team: false, minutes: null, attempts: null });
    const odd = make({ submissiondrafts: 1, teamsubmission: 1, timelimit: 5400, maxattempts: 2, requiresubmissionstatement: 1, submissionstatement: "<p>Es mío</p>", configs: [config("onlinetext", "enabled", "1"), config("file", "enabled", "0"), config("onlineaudio", "enabled", "1")] }).rules;
    assert.deepEqual(odd, { files: null, text: true, other: ["onlineaudio"], statement: "<p>Es mío</p>", drafts: true, team: true, minutes: 90, attempts: 2 });
  });

  test("the kinds of file, however the teacher wrote them", () => {
    const types = (value: string) => make({ configs: [...FILE_ONLY.filter((c) => c.name !== "filetypeslist"), config("file", "filetypeslist", value)] }).rules.files!.types;
    assert.deepEqual([types(".PDF,.docx"), types("document; .zip"), types("*"), types("")], [[".pdf", ".docx"], ["document", ".zip"], [], []]);
  });

  test("the title reads well, and the text shown while handing in isn't lost", () => {
    const a = make({ activity: "<p>Y súbelo</p>", activityattachments: [{ filename: "b.pdf", fileurl: `${FILES}/b.pdf` }], introattachments: [{ filename: "a.pdf", fileurl: `${FILES}/a.pdf`, filesize: 10, timemodified: 7 }, { filename: ".", fileurl: `${FILES}/` }] });
    assert.equal(a.title, "Taller 1");
    assert.equal(a.instructions, "<p>Hazlo</p>\n<p>Y súbelo</p>");
    assert.deepEqual(a.files.map((f) => [f.name, f.bytes, f.at]), [["a.pdf", 10, 7000], ["b.pdf", null, null]]);
  });

  test("a huge picture inside the text is left in Moodle", () => {
    const big = `<p>x<img alt="y" src="data:image/png;base64,${"A".repeat(200_000)}"></p>`;
    assert.equal(make({ intro: big }).instructions, '<p>x<img alt="y" src=""></p>');
    assert.match(make({ intro: '<img src="data:image/png;base64,AAAA">' }).instructions, /base64,AAAA/);
  });
});

describe("how an assignment stands", () => {
  test("before handing it in", () => {
    assert.equal(state(), "open");
    assert.equal(state({ allowsubmissionsfromdate: at(1) }), "soon");
    assert.equal(state({ duedate: at(-1) }), "late");
    assert.equal(state({ duedate: at(-3), cutoffdate: at(-1) }, { canedit: false }), "closed");
    assert.equal(state({ nosubmissions: 1 }), "paper");
    assert.equal(assignmentState(toAssignment(raw(), 50, NOW), NOW), "unknown");
  });

  test("an exam that already happened only waits for its grade", () => {
    const exam = (def: object = {}, last: object = {}) => state({ name: "PARCIAL 2", ...def }, last);
    assert.equal(exam({ duedate: at(1) }), "open");
    assert.equal(exam({ duedate: at(-1) }), "late", "Moodle takes files: it could be one to upload");
    assert.equal(exam({ duedate: at(-3) }), "taken");
    assert.equal(exam({ duedate: at(-3), cutoffdate: at(-1) }, { canedit: false }), "taken");
    assert.equal(exam({ nosubmissions: 1, duedate: at(-1) }), "taken");
    assert.equal(exam({ duedate: at(-3) }, { submission: own({ status: "draft" }) }), "draft", "something was left halfway");
    assert.equal(exam({ duedate: at(-3) }, { submission: own() }), "submitted");
    assert.equal(exam({ duedate: at(-3) }, { graded: true }), "graded");
    assert.equal(assignmentState(toAssignment(raw({ name: "PARCIAL 2", duedate: at(-3) }), 50, NOW), NOW), "unknown", "not read yet");
  });

  test("a draft is never a submission", () => {
    const draft = make({ submissiondrafts: 1 }, { submission: own({ status: "draft" }) });
    assert.equal(assignmentState(draft, NOW), "draft");
    assert.equal(activityOf(draft, false, NOW).submitted, false);
    assert.equal(handedLate(draft), null);
  });

  test("handed in, graded and opened again", () => {
    assert.equal(state({}, { submission: own() }), "submitted");
    assert.equal(state({}, { submission: own(), graded: true }), "graded");
    assert.equal(state({}, { submission: own({ status: "reopened", attemptnumber: 1 }) }), "reopened");
    assert.equal(assignmentState(make({}, { submission: own({ status: "new" }), canedit: false }), NOW, true), "graded", "the gradebook has a grade and nothing was handed in");
  });

  test("what Moodle won't take is closed, whatever the dates say", () => {
    for (const no of [{ locked: true }, { canedit: false }, { submissionsenabled: false }]) {
      assert.equal(state({}, no), "closed", JSON.stringify(no));
      assert.equal(takesChanges(make({}, no), NOW), false);
    }
    assert.ok(takesChanges(make({}, { submission: own() }), NOW), "one already handed in can be changed while Moodle lets it");
  });

  test("the student's own extension moves both dates", () => {
    const a = make({ duedate: at(-3), cutoffdate: at(-1) }, { extensionduedate: at(2) });
    assert.deepEqual(deadlines(a), { dueAt: at(2) * 1000, closesAt: at(2) * 1000 });
    assert.equal(assignmentState(a, NOW), "open");
  });

  test("late is what came after the date, not after today", () => {
    assert.equal(handedLate(make({ duedate: at(-2) }, { submission: own() })), true);
    assert.equal(handedLate(make({ duedate: at(1) }, { submission: own() })), false);
    assert.equal(handedLate(make({ duedate: 0 }, { submission: own() })), null);
  });

  test("a group's submission is the one that counts", () => {
    const a = make({ teamsubmission: 1 }, { submission: own({ status: "new" }), teamsubmission: own({}, [{ filename: "g.pdf", fileurl: `${FILES}/g.pdf` }]) });
    assert.equal(assignmentState(a, NOW), "submitted");
    assert.deepEqual(a.submission!.files.map((f) => f.name), ["g.pdf"]);
  });

  test("the teacher's answer", () => {
    const { submission: s } = make({}, { submission: own(), graded: true }, {
      feedback: { gradefordisplay: "95,00&nbsp;/&nbsp;100,00", gradeddate: at(-1), plugins: [{ type: "comments", editorfields: [{ text: "<p>Bien</p>" }] }, { type: "editpdf", fileareas: [{ area: "download", files: [{ filename: "c.pdf", fileurl: `${FILES}/c.pdf` }] }, { area: "stamps", files: [{ filename: "s.png", fileurl: `${FILES}/s.png` }] }] }] },
    });
    assert.deepEqual([s!.grade, s!.comment, s!.returned.map((f) => f.name)], ["95,00 / 100,00", "<p>Bien</p>", ["c.pdf"]]);
    assert.deepEqual([make().submission!.grade, make().submission!.comment], [null, null]);
  });
});

describe("two readings of the same thing", () => {
  const item = { id: "1", cmid: 900, score: null, submitted: false, opensAt: null, dueAt: null, closesAt: null, online: true } as GradeItem;
  const book = { courseId: 50, items: [item] } as unknown as Gradebook;

  test("an older answer never replaces a newer one", () => {
    const before = make();
    const after: Assignment = { ...make({ name: "Otro" }, { submission: own() }), readAt: NOW + 5, submission: { ...make({}, { submission: own() }).submission!, readAt: NOW + 5 } };
    assert.equal(newest(before, after), after);
    assert.equal(newest(after, before), after);
    const known = newest({ ...before, readAt: NOW + 9, submission: null }, after);
    assert.deepEqual([known.readAt, known.submission?.status], [NOW + 9, "submitted"], "a list without answers keeps the answer");
  });

  test("the gradebook follows, and stays the same object when nothing moved", () => {
    const handed = withActivity(book, make({}, { submission: own() }), NOW);
    assert.deepEqual([handed.items[0].submitted, handed.items[0].dueAt], [true, at(3) * 1000]);
    assert.equal(withActivity(handed, make({}, { submission: own() }), NOW), handed);
    assert.equal(withActivity(book, { ...make(), cmid: 1 }, NOW), book);
    assert.equal(withActivity(handed, { ...make(), submission: null }, NOW).items[0].submitted, true, "not knowing isn't a no");
  });

  test("one is read again with two questions, and one the teacher took away says so", async () => {
    const asked: string[] = [];
    const call = (async (fn: string, p: object) => {
      asked.push(`${fn} ${JSON.stringify(p)}`);
      return fn === "mod_assign_get_assignments" ? { courses: [{ id: 50, assignments: [raw()] }] } : status({ submission: own() });
    }) as Caller;
    const a = await readAssignment(call, { id: 5, cmid: 900, courseId: 50 }, NOW);
    assert.deepEqual([a.title, a.submission?.status, a.readAt, a.submission?.readAt], ["Taller 1", "submitted", NOW, NOW]);
    assert.deepEqual(asked, ['mod_assign_get_assignments {"courseids":[50]}', 'mod_assign_get_submission_status {"assignid":5}']);
    await assert.rejects(readAssignment(call, { id: 6, cmid: 901, courseId: 50 }, NOW), AssignmentGoneError);
  });
});

describe("files", () => {
  test("the session only travels to Moodle's own files", () => {
    assert.ok(isMoodleFile(`${FILES}/introattachment/0/Gu%C3%ADa%201.pdf`));
    for (const no of ["https://moodle.ulatina.edu.pa/login/index.php", "http://moodle.ulatina.edu.pa/webservice/pluginfile.php/1", "https://moodle.ulatina.edu.pa.evil.com/webservice/pluginfile.php/1", "https://x@moodle.ulatina.edu.pa/webservice/pluginfile.php/1", "https://moodle.ulatina.edu.pa/webservice/pluginfile.php/../../login", "https://moodle.ulatina.edu.pa:8443/webservice/pluginfile.php/1", "", "x"]) assert.equal(isMoodleFile(no), false, no);
  });

  test("a link inside the text finds its file, or takes its name from the address", () => {
    const [known] = toFiles([{ filename: "Guía 1.pdf", fileurl: `${FILES}/Gu%C3%ADa%201.pdf`, filesize: 5 }]);
    assert.equal(fileAt(`${FILES}/Gu%C3%ADa%201.pdf?forcedownload=1`, [known]), known);
    assert.equal(fileAt(`${FILES}/Gu%C3%ADa%202.pdf`).name, "Guía 2.pdf");
    assert.equal(fileAt(`${FILES}/100%.pdf`).name, "archivo");
  });

  test("what can be opened, and what can only be saved", () => {
    assert.deepEqual(["a.PDF", "b.docx ", "c.tar.gz", "sin"].map(extension), ["pdf", "docx", "gz", ""]);
    assert.deepEqual(["a.pdf", "a.docx", "a.xlsx", "a.pptx", "a.JPG", "a.zip", "a.exe"].map(fileKind), ["pdf", "text", "sheet", "slides", "image", "archive", "other"]);
    for (const yes of ["a.pdf", "a.docx", "a.zip", "a.png"]) assert.ok(canOpen(yes), yes);
    for (const no of ["a.exe", "a.sh", "a.html", "a.svg", "a.docm", "a.jar", "a.desktop", "a.apk", "a.js", "sin", "a.pdf.exe"]) assert.equal(canOpen(no), false, no);
  });

  test("the native app opens the same kinds", () => {
    const rust = readFileSync(new URL("../../src-tauri/src/files.rs", import.meta.url), "utf8").match(/OPENABLE: &\[&str\] = &\[([^\]]*)\]/)![1];
    assert.deepEqual([...rust.matchAll(/"([^"]+)"/g)].map((m) => m[1]), OPENABLE);
  });

  test("sizes the way Moodle counts them", () => {
    assert.deepEqual([0, 900, 340 * 1024, 2.44 * 1024 ** 2, 20 * 1024 ** 2, 1.5 * 1024 ** 3].map((n) => sizeText(n).replace("\u00a0", " ")), ["1 KB", "1 KB", "340 KB", "2.4 MB", "20 MB", "1.5 GB"]);
  });
});
