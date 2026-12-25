import assert from "node:assert/strict";
import { test } from "node:test";
import { isOffline } from "../offline.ts";
import { atHand, NO_SESSION, NOT_RENEWED, onlySignedIn, passes } from "./guard.ts";
import { authText, isUnreachable, looksLikeEmail, readCode } from "./words.ts";

const es = (a: string) => a;
const en = (_: string, b: string) => b;
const KEY = "public-key";
const BOARD = "https://x.supabase.co";

function guarded(session: boolean) {
  const sent: string[] = [];
  const send = onlySignedIn(KEY, () => session, async (input) => (sent.push(String(input)), new Response("[]")));
  return { send, sent };
}
const as = (who?: string): RequestInit => ({ headers: who ? [["Authorization", `Bearer ${who}`]] : [] });

test("a request with someone's session goes out as it is", async () => {
  const { send, sent } = guarded(true);
  assert.equal((await send(`${BOARD}/rest/v1/tasks?select=*`, as("someone"))).status, 200);
  assert.deepEqual(sent, [`${BOARD}/rest/v1/tasks?select=*`]);
});

test("nothing about the board is asked with the public key", async () => {
  for (const who of [KEY, undefined]) {
    const { send, sent } = guarded(false);
    const answer = await send(`${BOARD}/rest/v1/tasks`, as(who));
    assert.equal(answer.status, 401);
    assert.equal((await answer.json()).message, NO_SESSION);
    assert.deepEqual(sent, []);
  }
  const { send, sent } = guarded(true);
  await send(new Request(`${BOARD}/rest/v1/tasks`, as(KEY)));
  assert.deepEqual(sent, []);
});

test("signing in does use the public key", async () => {
  const { send, sent } = guarded(false);
  await send(`${BOARD}/auth/v1/token?grant_type=password`, as(KEY));
  assert.equal(sent.length, 1);
});

test("a session that can't be renewed reads as being offline, a missing one doesn't", async () => {
  const answer = await guarded(true).send(`${BOARD}/rest/v1/tasks`, as(KEY));
  assert.equal((await answer.json()).message, NOT_RENEWED);
  assert.equal(isOffline(NOT_RENEWED), true);
  assert.equal(isOffline(NO_SESSION), false);
});

const RENEW = `${BOARD}/auth/v1/token?grant_type=refresh_token`;
const json = (status: number) => new Response("{}", { status, headers: { "content-type": "application/json; charset=utf-8" } });
const never = () => new Promise<string | null>(() => {});

test("without internet, one failure is enough to stop waiting for the session", async () => {
  const { through, pass } = passes(never, { usual: 60_000, down: 20 });
  const send = through(async () => { throw new TypeError("Failed to fetch"); });
  const first = pass();
  await assert.rejects(send(RENEW), /Failed to fetch/);
  assert.equal(await first, null);
  const started = Date.now();
  assert.equal(await pass(), null, "and the next ones don't wait for another failure");
  assert.ok(Date.now() - started < 1000);
});

test("only what went on without its pass is worth asking for again", async () => {
  let who: string | null = "someone";
  const fine = passes(async () => who);
  await fine.pass();
  who = null; // nobody has signed in
  await fine.pass();
  assert.equal(fine.owes(), false);
  const late = passes(never, { usual: 10, down: 10 });
  await late.pass();
  assert.equal(late.owes(), true);
  assert.equal(late.owes(), false, "once is enough");
});

test("a session that is fine goes along, also when the server was unreachable before", async () => {
  let there: Response | null = null;
  const { through, pass } = passes(async () => "someone", { usual: 60_000, down: 20 });
  const send = through(async () => { if (there) return there; throw new TypeError("Failed to fetch"); });
  assert.equal(await pass(), "someone");
  await assert.rejects(send(RENEW));
  assert.equal(await pass(), "someone");
  there = json(200);
  assert.equal((await send(RENEW)).status, 200);
  assert.equal(await pass(), "someone");
});

test("only the server's own no ends a session", async () => {
  const answering = (a: Response) => passes(never).through(async () => a);
  for (const status of [400, 401, 403]) assert.equal((await answering(json(status))(RENEW)).status, status);
  const page = new Response("<html>Wi-Fi</html>", { status: 403, headers: { "content-type": "text/html" } });
  for (const trouble of [page, json(429), json(500), json(503)]) await assert.rejects(answering(trouble)(RENEW), /fetch/);
  // For everything else, what the server says is what the person reads.
  for (const status of [400, 422, 429]) assert.equal((await answering(json(status))(`${BOARD}/auth/v1/token?grant_type=password`)).status, status);
});

test("the server's answers are said in both languages", () => {
  assert.equal(authText({ code: "invalid_credentials", message: "Invalid login credentials" }, es), "El correo o la contraseña no coinciden.");
  assert.equal(authText({ code: "invalid_credentials" }, en), "That email and password don't match.");
  assert.equal(authText({ code: "weak_password", message: "Password should be at least 8 characters." }, es), "La contraseña necesita al menos 8 caracteres.");
  assert.match(authText({ code: "weak_password", message: "Password is known to be weak" }, es), /fácil de adivinar/);
  assert.match(authText({ name: "AuthRetryableFetchError", status: 0, message: "Failed to fetch" }, es), /No hay conexión/);
  assert.match(authText({ code: "something_new", message: "Something new" }, es), /Something new/);
  assert.equal(isUnreachable({ code: "invalid_credentials", status: 400 }), false);
});

test("the email's code or its whole link", () => {
  assert.deepEqual(readCode(" 123 456 "), { token: "123456" });
  assert.deepEqual(readCode("1234-5678"), { token: "12345678" });
  assert.deepEqual(readCode("https://x.supabase.co/auth/v1/verify?token=abc123&type=recovery&redirect_to=http://localhost:3000"), { token_hash: "abc123" });
  assert.deepEqual(readCode("https://board.example/#/?x\n"), null);
  assert.equal(readCode("hola"), null);
  assert.equal(readCode("12345"), null);
});

test("an email with a slip is caught before asking", () => {
  assert.equal(looksLikeEmail(" ana@example.com "), true);
  for (const wrong of ["ana", "ana@", "ana@example", "ana perez@example.com", ""]) assert.equal(looksLikeEmail(wrong), false, wrong);
});

test("the session is at hand while it's good, and near its end the file is read again", async () => {
  let now = 1_000_000_000_000;
  let read = 0;
  const lasts = (minutes: number, who: string) => JSON.stringify({ who, expires_at: now / 1000 + minutes * 60 });
  let file: string | null = lasts(60, "first");
  const disk = atHand({ read: async () => (read++, file), write: async (text) => void (file = text) }, () => now);
  for (let i = 0; i < 5; i++) assert.match((await disk.read())!, /first/);
  assert.equal(read, 1);
  // Another window renewed it: at the end of its hour this one takes that, not its own old one.
  now += 58.5 * 60_000;
  file = lasts(60, "renewed elsewhere");
  assert.match((await disk.read())!, /elsewhere/);
  assert.equal(read, 2);
  await disk.write(lasts(60, "mine"));
  assert.match((await disk.read())!, /mine/);
  assert.equal(read, 2);
  await disk.write(null);
  assert.equal(await disk.read(), null);
  file = "not a session";
  assert.equal(await disk.read(), "not a session");
  assert.equal(await disk.read(), "not a session");
  assert.equal(read, 5, "what can't be understood is never kept");
});
