// Homepage takeover for the ARG.
//
// Set the Netlify environment variable ARG_PHASE to 1, 2 or 3 (then redeploy)
// and anyone opening newworldfoolproductions.com/ is sent to that phase's tape.
// Leave it empty (or "off") to turn the takeover off. Or schedule it: set
// ARG_PHASE_1_AT (etc.) to a date-time and it switches on at that moment.
//
// The tape pages' "Go to homepage" button links to /?home, which sets a cookie
// so that browser can use the normal site for the rest of the session.
//
// It also hides tape pages for phases you haven't reached yet (they 404), so
// tape 2 and 3 can't be found or solved early from the public repo.

import { tapes, currentArgPhase, isTapeOpen } from "../../src/data/arg.ts";

declare const Netlify: { env: { get(name: string): string | undefined } };

const BYPASS_COOKIE = "nwf_home";

export default async (req: Request, context: { cookies: { get(name: string): string | undefined } }) => {
  const url = new URL(req.url);
  const phase = currentArgPhase((name) => Netlify.env.get(name));

  const tapePage = /^\/footage\/([^/]+)/.exec(url.pathname);
  if (tapePage) {
    const tape = tapes.find((t) => t.slug === tapePage[1]);
    if (tape && isTapeOpen(tape.number, phase)) return; // serve the tape page
    return notFound(url);
  }

  if (url.searchParams.has("home")) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: "/",
        "Set-Cookie": `${BYPASS_COOKIE}=1; Path=/; SameSite=Lax; Secure`,
        "Cache-Control": "no-store",
      },
    });
  }

  const tape = tapes.find((t) => t.number === phase);
  if (!tape || context.cookies.get(BYPASS_COOKIE)) return; // serve the normal homepage

  return new Response(null, {
    status: 302,
    headers: { Location: `/footage/${tape.slug}/`, "Cache-Control": "no-store" },
  });
};

/** The site's normal 404 page, with a real 404 status. */
async function notFound(url: URL) {
  try {
    // Live this is a 200; under `netlify dev` it comes back as a 404 that still carries the page.
    const page = await fetch(new URL("/404.html", url));
    if (page.headers.get("content-type")?.includes("text/html")) {
      return new Response(page.body, { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
    }
  } catch {
    // fall through
  }
  return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
}

export const config = { path: ["/", "/footage/*"] };
