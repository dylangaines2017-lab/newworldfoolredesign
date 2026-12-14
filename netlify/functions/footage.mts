// Global state for the ARG tapes (src/pages/footage/[slug].astro).
//
//   GET  /api/footage/:slug   → { solved: false } or the solved state
//   POST /api/footage/:slug   { password } → solved state, or 401
//
// The first correct guess records the solve time in Netlify Blobs; every
// visitor after that sees the same password and the same 24h countdown.

import { timingSafeEqual } from "node:crypto";
import { getStore } from "@netlify/blobs";
import { tapes, ARG_TIMER_MS, normalizeArgPassword, filmUrlEnv, isTapeOpen, currentArgPhase } from "../../src/data/arg";
import { publishYoutubeVideo } from "../lib/youtube.mjs";

// Optional: a YouTube video (id or link) to make public when the final tape is first solved.
const PUBLISH_ENV = "ARG_YOUTUBE_PUBLISH_ON_FINAL";

/** Makes the configured video public; never throws, never takes more than ~10s. */
async function publishOnFinalSolve(): Promise<string> {
  const video = process.env[PUBLISH_ENV];
  if (!video) return "not configured";
  try {
    const result = await Promise.race([
      publishYoutubeVideo(video, process.env),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timed out")), 10_000)),
    ]);
    return result;
  } catch (err) {
    console.error("YouTube publish failed:", err);
    return `FAILED (${err instanceof Error ? err.message : "unknown"}) — make it public by hand`;
  }
}

interface SolveRecord {
  solvedAt: number;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

function sameText(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export default async (req: Request, context: { params: Record<string, string> }) => {
  const tape = tapes.find((t) => t.slug === context.params.slug);
  // Tapes for phases you haven't reached yet don't exist as far as visitors can tell.
  const phase = currentArgPhase((name) => process.env[name]);
  if (!tape || !isTapeOpen(tape.number, phase)) return json({ error: "not_found" }, 404);

  // Once the ARG has moved past this tape, point visitors at the current one.
  const current = tapes.find((t) => t.number === phase);
  const relocatedTo = current && current.number > tape.number ? { slug: current.slug, number: current.number } : null;

  const secret = process.env[tape.passwordEnv];
  if (!secret) return json({ error: "not_configured" }, 503);
  const password = normalizeArgPassword(secret);

  const store = getStore({ name: "arg-solves", consistency: "strong" });
  const respond = (record: SolveRecord | null, extra: Record<string, unknown> = {}) =>
    json(
      record
        ? {
            solved: true,
            password,
            solvedAt: record.solvedAt,
            endsAt: record.solvedAt + ARG_TIMER_MS,
            // From a Netlify variable, and only sent once solved — never in the repo or page source.
            revealEmbedUrl: process.env[filmUrlEnv(tape.number)] || null,
            relocatedTo,
            now: Date.now(),
            ...extra,
          }
        : { solved: false, relocatedTo, now: Date.now() },
    );

  if (req.method === "GET") {
    return respond(await store.get(tape.slug, { type: "json" }));
  }

  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  let guess = "";
  try {
    const body = await req.json();
    guess = normalizeArgPassword(String(body?.password ?? ""));
  } catch {
    // Malformed body counts as a wrong guess.
  }
  if (!sameText(guess, password)) return json({ solved: false, error: "wrong" }, 401);

  // onlyIfNew makes "first solve" atomic: exactly one request ever gets modified=true.
  const record: SolveRecord = { solvedAt: Date.now() };
  const { modified } = await store.setJSON(tape.slug, record, { onlyIfNew: true });
  if (!modified) return respond(await store.get(tape.slug, { type: "json" }), { firstSolve: false });

  // Only the single first solve of the final tape flips the video public (and reports how it went in the solve email).
  const isFinal = tape.number === tapes.length;
  const youtube = isFinal && process.env[PUBLISH_ENV] ? await publishOnFinalSolve() : undefined;
  return respond(record, { firstSolve: true, ...(youtube ? { youtube } : {}) });
};

export const config = { path: "/api/footage/:slug" };
