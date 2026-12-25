// Where the published timetable is read from. This repository only says what a source has to offer:
// "@official" (tsconfig.json) is none.ts here, and an app can be built with one of its own.

import type { ComponentType } from "react";
import type { OfficialReading } from "./types.ts";

export type SourceTrouble =
  /** There was no answer. */
  | "offline"
  /** It wants the student to sign in again. */
  | "ended"
  /** It answered something that can't be used. */
  | "strange";

export class SourceError extends Error {
  kind: SourceTrouble;
  constructor(kind: SourceTrouble, message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface SourceState {
  on: boolean;
  /** It was signed in, and the other side ended it. */
  ended: boolean;
  /** Signs in again by itself. */
  keeps: boolean;
}

type T = (es: string, en: string) => string;

export interface Source {
  name: (t: T) => string;
  about: (t: T) => string;
  state: () => Promise<SourceState>;
  /** Only reads. It fails with a SourceError. */
  read: () => Promise<OfficialReading>;
  leave: () => Promise<void>;
  /** For whatever looks on its own with the app closed: how often, in minutes (0 = never), and whether to tell. */
  watch?: (every: number, tell: boolean) => void;
  /** The fields to sign in. */
  Form: ComponentType<{ onDone: () => void }>;
}
