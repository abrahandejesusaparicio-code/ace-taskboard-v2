// The development routes use the Moodle session saved on this computer, so they only answer
// this computer and this page. In production they don't exist.

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/** The answer for whoever shouldn't be asking, or null. */
export function refuse(req: Request): Response | null {
  if (process.env.NODE_ENV === "production") return new Response("Not found", { status: 404 });
  const from = req.headers.get("sec-fetch-site");
  if (!LOCAL.test(req.headers.get("host") ?? "") || (from != null && from !== "same-origin")) return new Response("Forbidden", { status: 403 });
  return null;
}
