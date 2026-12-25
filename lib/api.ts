"use client";

import { pass } from "./supabaseClient";

const signed = (who: string | null): HeadersInit => (who ? { authorization: `Bearer ${who}` } : {});

/** The website's server brings Moodle's tasks to the board. */
export const syncOnServer = async () => fetch("/api/moodle/sync", { method: "POST", headers: signed(await pass()) });
