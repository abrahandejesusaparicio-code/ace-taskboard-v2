import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Assignment, Submission } from "../moodle/assignments.ts";
import type { LocalFile } from "../moodle/handIn.ts";
import { against, behind, nameFor, offers, wentWith } from "./offer.ts";
import type { Work } from "./types.ts";

const MB = 1024 * 1024;
const work = (path: string, bytes = 1000, at = 100): Work => ({ path, bytes, at, edited: false });
const copy = (f: Work, name = f.path.split("/").pop()!): LocalFile => ({ name, bytes: f.bytes, at: 1, from: { path: f.path, bytes: f.bytes, at: f.at } });
const asks = (types: string[] = [], max = 5) => ({ files: { max, bytes: 20 * MB, types } }) as Assignment["rules"];
const MIN = 60_000;
const has = (...files: [name: string, bytes: number | null, folder?: string][]) =>
  ({ status: "submitted", changedAt: 500, files: files.map(([name, bytes, folder = "/"]) => ({ name, bytes, folder, url: name, type: null, at: null })) }) as unknown as Submission;

describe("what the student has in the folder, to hand in", () => {
  test("what fits goes first, and nothing is hidden: it says why it can't go", () => {
    const all = [work("My Work/Taller.docx"), work("My Work/vacío.pdf", 0), work("My Work/Taller.pdf"), work("My Work/video.pdf", 21 * MB), work("Originals/Guía.pdf")];
    const list = offers({ rules: asks([".pdf"]), submission: null }, all, []);
    assert.deepEqual(list.map((o) => [o.file.path.split("/")[1], o.no?.kind ?? null]), [["Taller.pdf", null], ["Guía.pdf", null], ["Taller.docx", "type"], ["vacío.pdf", "blank"], ["video.pdf", "big"]]);
  });

  test("the chosen ones leave the list, by where they are and not by their name", () => {
    const [one, other] = [work("My Work/Fotos/1.jpg"), work("My Work/Mesa/1.jpg")];
    const list = offers({ rules: asks(), submission: null }, [one, other], [copy(one)]);
    assert.deepEqual(list.map((o) => o.file.path), ["My Work/Mesa/1.jpg"]);
    assert.equal(nameFor(other, [copy(one)]), "1 (2).jpg", "both can go");
    assert.equal(nameFor(one, [copy(one)]), "1.jpg", "the same one keeps its name");
    assert.equal(nameFor(one, [{ name: "1.jpg", bytes: 5, at: 1 }]), "1.jpg", "it takes the place of one chosen in the system's window");
    assert.equal(nameFor(work("My Work/Informe: final.pdf"), []), "Informe final.pdf", "as Moodle will call it");
  });

  test("how it stands next to what went from here: exactly", () => {
    const [mine, other] = [work("My Work/Taller.py", 900, 400), work("My Work/Datos.csv", 50, 300)];
    const first = has(["Taller.py", 900], ["Datos.csv", 50]);
    const went = wentWith(undefined, null, { keep: [], add: [copy(mine), copy(other), { name: "x.pdf", bytes: 1, at: 1 }] }, first);
    assert.deepEqual(went, { at: 500, files: [mine, other].map(({ path, bytes, at }) => ({ path, bytes, at })) });
    assert.equal(against(mine, { submission: first }, went), "same");
    assert.equal(against({ ...mine, at: 501 }, { submission: first }, went), "later", "one digit for another: the same size, a moment after");
    // One of them goes again, and the other one stays.
    const again = { ...mine, bytes: 901, at: 700 };
    const second = { ...has(["Taller.py", 901], ["Datos.csv", 50]), changedAt: 800 };
    const next = wentWith(went, first, { keep: [first.files[1]], add: [copy(again)] }, second);
    assert.deepEqual(next.files.map((f) => [f.path, f.at]), [["My Work/Datos.csv", 300], ["My Work/Taller.py", 700]]);
    assert.equal(against({ ...other, at: 301 }, { submission: second }, next), "later");
    // Someone handed in something else from the website: what is known from here doesn't count any more.
    const web = { ...second, changedAt: 9000 };
    assert.equal(against({ ...other, at: 301 }, { submission: web }, next), "same");
    assert.deepEqual(wentWith(next, web, { keep: web.files, add: [] }, { ...web, changedAt: 9500 }).files, []);
  });

  test("how it stands next to what went from somewhere else", () => {
    const a = { submission: has(["Taller.pdf", 1000], ["Informe final.pdf", null], ["foto.jpg", 1000, "/anexos/"]) };
    assert.equal(against(work("My Work/Taller.pdf"), a), "same");
    assert.equal(against(work("My Work/Taller.pdf", 1000, 500 + 5 * MIN), a), "same", "the two clocks may not agree");
    assert.equal(against(work("My Work/Taller.pdf", 1000, 500 + 11 * MIN), a), "later", "saved again long after it went up");
    assert.equal(against(work("My Work/Taller.pdf", 999, 501), a), "later");
    assert.equal(against(work("My Work/Taller.pdf", 999), a), "other");
    assert.equal(against(work("My Work/Informe: final.pdf"), a), "same");
    assert.equal(against(work("My Work/foto.jpg"), a), null, "that one is inside a folder in Moodle");
    assert.equal(against(work("My Work/Nuevo.pdf"), a), null);
    assert.equal(against(work("My Work/Taller.pdf"), { submission: null }), null);
  });

  test("a copy follows the original only when that one changed", () => {
    const [one, two, gone] = [work("My Work/a.pdf"), work("My Work/b.pdf"), work("My Work/c.pdf")];
    const add = [copy(one), copy(two), copy(gone), { name: "x.pdf", bytes: 3, at: 1 }];
    assert.deepEqual(behind(add, [one, two]), []);
    const saved = { ...two, bytes: 2000, at: 900 };
    assert.deepEqual(behind(add, [one, saved]), [{ copy: add[1], now: saved }]);
    assert.equal(behind(add, [{ ...one, at: 101 }]).length, 1, "the same size, saved later");
  });
});
