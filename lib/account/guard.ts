// The board answers only to someone who has signed in. Left to itself, the library asks with the public
// key when the session can't be renewed, for example without internet, and the database answers with an
// empty board: the saved copy would be lost, and Moodle's tasks would be created again. So those requests
// never leave.

/** Nobody has signed in, or the session ended. */
export const NO_SESSION = "no_session";
/** There is a session, but it can't be renewed now. It reads as being offline (lib/cloud.ts). */
export const NOT_RENEWED = "fetch: the session couldn't be renewed";

export function onlySignedIn(publicKey: string, hasSession: () => boolean, send: typeof fetch = (...a) => fetch(...a)): typeof fetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const who = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get("authorization");
    if (url.pathname.startsWith("/rest/") && (!who || who === `Bearer ${publicKey}`)) {
      const message = hasSession() ? NOT_RENEWED : NO_SESSION;
      return new Response(JSON.stringify({ message, code: NO_SESSION }), { status: 401, headers: { "content-type": "application/json" } });
    }
    return send(input, init);
  };
}

/** The library renews a session in its last minute and a half. */
const LAST = 120_000;

/**
 * The session at hand while it's good for a while. Each request to the board asks for it, and in the apps
 * the file is read by the native side, whose answers wait behind whatever is moving on the screen: seconds,
 * at times. Near its end the file is read again, because another window of the app may have renewed it.
 */
export function atHand(place: { read: () => Promise<string | null>; write: (text: string | null) => Promise<void> }, now = Date.now) {
  let last: string | null = null;
  const good = (text: string | null) => {
    try {
      return text != null && (JSON.parse(text) as { expires_at: number }).expires_at * 1000 - now() > LAST;
    } catch {
      return false;
    }
  };
  return {
    read: async () => (good(last) ? last : (last = await place.read())),
    write: async (text: string | null) => {
      last = text;
      await place.write(text);
    },
  };
}

/** The sign-in server's own no. A Wi-Fi portal's page, or a server in trouble, isn't one. */
const refused = (answer: Response) => [400, 401, 403].includes(answer.status) && /json/.test(answer.headers.get("content-type") ?? "");

/**
 * The pass that goes with each request. One that is out of date is renewed first and, without internet, the
 * library insists on that for half a minute with everything waiting. Here one failure is enough: the board
 * goes on as being offline, and the library keeps trying behind.
 */
export function passes(session: () => Promise<string | null>, patience = { usual: 8000, down: 400 }) {
  let down = false;
  let missed = false;
  const waiting = new Set<() => void>();
  return {
    /** What the sign-in client sends with, so that it's known whether the server answers. */
    through: (send: typeof fetch = (...a) => fetch(...a)): typeof fetch => async (input, init) => {
      try {
        const answer = await send(input, init);
        // The library signs out whoever can't renew, whatever the answer was: only a real no gets to it.
        const renewing = String(input instanceof Request ? input.url : input).includes("grant_type=refresh_token");
        if (answer.status >= 500 || (renewing && !answer.ok && !refused(answer))) throw new TypeError(`fetch: the server answered ${answer.status}`);
        down = false;
        return answer;
      } catch (e) {
        down = true;
        for (const giveUp of [...waiting]) giveUp();
        throw e;
      }
    },
    /** null: nobody has signed in, or the session can't be renewed now. */
    pass: () =>
      new Promise<string | null>((done) => {
        const end = (pass: string | null) => (clearTimeout(timer), waiting.delete(giveUp), done(pass));
        const giveUp = () => ((missed = true), end(null));
        const timer = setTimeout(giveUp, down ? patience.down : patience.usual);
        waiting.add(giveUp);
        session().then(end, giveUp);
      }),
    /** Whether something had to go on without its pass since this was last asked: it's worth asking for again. */
    owes: () => {
      const was = missed;
      missed = false;
      return was;
    },
  };
}
