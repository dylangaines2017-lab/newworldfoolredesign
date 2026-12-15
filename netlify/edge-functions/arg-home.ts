// Homepage takeover for the ARG.
//
// Set the Netlify environment variable ARG_PHASE to 1, 2 or 3 (then redeploy)
// and anyone opening newworldfoolproductions.com/ is sent to that phase's tape.
// Leave it empty (or "off") to turn the takeover off. Or schedule it: set
// ARG_PHASE_1_AT (etc.) to a date-time and it switches on at that moment.
//
// The tape pages' "Go to homepage" button links to /?home, which sets a cookie
// so that browser can use the normal site for the next 30 minutes.
//
// It also hides tape pages for phases you haven't reached yet (they 404), so
// tape 2 and 3 can't be found or solved early from the public repo.

import { tapes, currentArgPhase, isTapeOpen } from "../../src/data/arg.ts";

declare const Netlify: { env: { get(name: string): string | undefined } };

const BYPASS_COOKIE = "nwf_home";
// Short on purpose: browsers that restore tabs keep "session" cookies forever.
const BYPASS_SECONDS = 30 * 60;

type Context = { cookies: { get(name: string): string | undefined }; next(): Promise<Response> };

export default async (req: Request, context: Context) => {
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
        "Set-Cookie": `${BYPASS_COOKIE}=1; Path=/; Max-Age=${BYPASS_SECONDS}; SameSite=Lax; Secure`,
        "Cache-Control": "no-store",
      },
    });
  }

  const tape = tapes.find((t) => t.number === phase);
  if (!tape) return; // takeover off: serve the normal homepage
  if (context.cookies.get(BYPASS_COOKIE)) return withBackButton(await context.next(), tape.slug);

  return new Response(null, {
    status: 302,
    headers: { Location: `/footage/${tape.slug}/`, "Cache-Control": "no-store" },
  });
};

/** The normal homepage, plus a fixed "Back to NJ-0506" button that returns to the current tape. */
async function withBackButton(page: Response, slug: string) {
  if (!page.ok || !page.headers.get("content-type")?.includes("text/html")) return page;
  const button = `<a href="/footage/${slug}/" class="arg-back" style="position:fixed;left:1.25rem;bottom:calc(env(safe-area-inset-bottom,0px) + 1.25rem);z-index:9999;display:inline-flex;align-items:center;gap:.6rem;padding:.65rem 1rem;font:500 .72rem/1 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.12em;text-transform:uppercase;text-decoration:none;color:#e8e2d4;background:rgba(0,0,0,.82);border:1px solid rgba(232,226,212,.45);backdrop-filter:blur(4px)" onmouseover="this.style.background='#e8e2d4';this.style.color='#000'" onmouseout="this.style.background='rgba(0,0,0,.82)';this.style.color='#e8e2d4'"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>Back to NJ-0506</a>`;
  const html = (await page.text()).replace("</body>", `${button}</body>`);
  const headers = new Headers(page.headers);
  headers.delete("content-length");
  headers.delete("etag");
  headers.set("Cache-Control", "no-store");
  return new Response(html, { status: page.status, headers });
}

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

export const config = { path: ["/", "/index.html", "/footage/*"] };
