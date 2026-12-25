"use client";

// Whose board this is. Signing in is only for the shared one: the sample, development and the app
// without an account don't need it. Grades never depend on it, because they never leave the device.

import { useSyncExternalStore } from "react";
import type { User } from "@supabase/supabase-js";
import { dropCopies } from "../cloud";
import { disk } from "../disk.ts";
import { auth, CLOUD } from "../supabaseClient";
import { SESSION, sessionDisk } from "./session";
import { readCode, type AuthTrouble } from "./words.ts";

export interface Account {
  /**
   * - off: this board needs no account.
   * - wait: still looking for a session.
   * - out: nobody has signed in here.
   * - choose: a link from an email let them in to choose a new password.
   * - in: someone has signed in, even if there is no internet to renew the session now.
   * - ended: the server no longer takes the session. The last copy of the board is still there.
   */
  state: "off" | "wait" | "out" | "choose" | "in" | "ended";
  email: string | null;
  /** Goes up each time someone comes in, so that the board starts over. */
  visit: number;
  /** The sign-in page was asked for, over a board whose session ended. */
  asking: boolean;
  /** What went wrong with the link that opened the page. */
  trouble: AuthTrouble | null;
}

/** Who used the board here last. There is no secret in it. */
interface Last {
  id: string;
  email: string | null;
  ended?: boolean;
}
const LAST = "pulse.v1.account";

const NEEDED = CLOUD && typeof window !== "undefined";

let now: Account = { state: NEEDED ? "wait" : "off", email: null, visit: 0, asking: false, trouble: null };
const listeners = new Set<() => void>();
const set = (next: Partial<Account>) => {
  now = { ...now, ...next };
  listeners.forEach((told) => told());
};

const last = (): Last | null => {
  try {
    return JSON.parse(disk.getItem(LAST) ?? "null") as Last | null;
  } catch {
    return null;
  }
};
/** The account of this board. "" without one. */
export const whose = () => (CLOUD ? (last()?.id ?? "") : "");
const remember = (who: Last | null) => {
  try {
    if (who) disk.setItem(LAST, JSON.stringify(who));
    else disk.removeItem(LAST);
  } catch {
    // no room: it only means typing the email again
  }
};

/** Signing out on purpose, not because the server ended the session. */
let leaving = false;
/** A new password is being saved: until then nobody is in. */
let held = false;

function enter(user: User) {
  if (last()?.id !== user.id) dropCopies(); // the copy here is someone else's board
  remember({ id: user.id, email: user.email ?? null });
  set({ state: "in", email: user.email ?? null, visit: now.state === "in" ? now.visit : now.visit + 1, asking: false, trouble: null });
}

function out() {
  if (leaving) {
    dropCopies();
    remember(null);
    set({ state: "out", email: null, asking: false });
  } else if (now.state === "in" || now.state === "wait") {
    const who = last();
    if (who) remember({ ...who, ended: true });
    set({ state: who ? "ended" : "out", email: who?.email ?? null });
  }
}

async function start() {
  // A link from an email opens the website with its result in the address, which the library reads.
  const link = new URLSearchParams(window.location.hash.slice(1));
  const linked = link.has("access_token");
  const recovering = linked && link.get("type") === "recovery";
  const found = (user: User) => (recovering && now.state === "wait" ? set({ state: "choose", email: user.email ?? null }) : enter(user));
  auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") out();
    else if (session && !held && now.state !== "choose") found(session.user);
  });
  const text = linked ? null : await sessionDisk.getItem(SESSION);
  const user = linked ? (await auth.getSession()).data.session?.user : text ? (JSON.parse(text) as { user?: User }).user : null;
  if (now.state !== "wait") return;
  if (user?.id) return found(user);
  const who = last();
  const code = link.get("error_code");
  if (code) window.history.replaceState(window.history.state, "", window.location.pathname);
  set({ state: who?.ended ? "ended" : "out", email: who?.email ?? null, trouble: code ? { code } : null });
}
if (NEEDED) void start().catch(() => set({ state: "out" }));

export const useAccount = () =>
  useSyncExternalStore(
    (told) => (listeners.add(told), () => void listeners.delete(told)),
    () => now,
    () => now,
  );

export async function signIn(email: string, password: string) {
  const { error } = await auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
}

/** "confirm": the account is made, and an email has to say it's theirs. */
export async function join(email: string, password: string): Promise<"in" | "confirm"> {
  const { data, error } = await auth.signUp({ email: email.trim(), password });
  if (error) throw error;
  if (data.session) return "in";
  // So that nobody can find out who has an account, the server answers as if it had made one.
  if (data.user && !data.user.identities?.length) throw { code: "user_already_exists" } satisfies AuthTrouble;
  return "confirm";
}

export async function sendAgain(email: string) {
  const { error } = await auth.resend({ type: "signup", email: email.trim() });
  if (error) throw error;
}

export async function forgot(email: string) {
  const { error } = await auth.resetPasswordForEmail(email.trim());
  if (error) throw error;
}

/** The email was already checked, but the new password wasn't good enough: the code can't be used twice. */
let checked: User | null = null;

/** `text` is the code or the link of the email. */
export async function recover(email: string, text: string, password: string) {
  held = true;
  try {
    if (!checked) {
      const code = readCode(text);
      if (!code) throw { code: "otp_expired" } satisfies AuthTrouble;
      const { data, error } = await auth.verifyOtp("token" in code ? { email: email.trim(), token: code.token, type: "recovery" } : { ...code, type: "recovery" });
      if (error) throw error;
      checked = data.user;
    }
    await choose(password);
  } finally {
    held = false;
  }
}

/** The new password of whoever a link from an email let in. */
export async function choose(password: string) {
  const { data, error } = await auth.updateUser({ password });
  // Writing the same one as before isn't a failure: now they know it.
  if (error && error.code !== "same_password") throw error;
  const user = data.user ?? checked ?? (await auth.getSession()).data.session?.user;
  checked = null;
  if (user) enter(user);
}

/** Leaves the board on this device. Without internet too: then the server isn't told. */
export async function signOut() {
  leaving = true;
  try {
    const { error } = await auth.signOut({ scope: "local" });
    if (error) {
      await sessionDisk.removeItem(SESSION);
      out();
    }
  } finally {
    leaving = false;
  }
}

/** For a lost phone: every other device has to sign in again. */
export async function signOutOthers() {
  const { error } = await auth.signOut({ scope: "others" });
  if (error) throw error;
}

/** The sign-in page, over a board whose session ended. */
export const askToSignIn = (on = true) => set({ asking: on });

export interface Offers {
  /** It takes new accounts. */
  accounts: boolean;
  google: boolean;
}

/** The ways in the board has. null: it couldn't be asked. */
export async function offers(): Promise<Offers | null> {
  try {
    const answer = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! } });
    if (!answer.ok) return null;
    const said = (await answer.json()) as { disable_signup: boolean; external?: { google?: boolean } };
    return { accounts: !said.disable_signup, google: said.external?.google === true };
  } catch {
    return null;
  }
}
