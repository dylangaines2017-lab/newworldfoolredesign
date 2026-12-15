// ARG "recovered footage" pages, served at /footage/<slug>.
//
// Passwords are NOT stored here (this repo is public). Each tape's password
// lives in a Netlify environment variable named by `passwordEnv`, and is only
// ever checked server-side by netlify/functions/footage.mts. Nobody can see it
// in the browser until the tape has been solved.
//
// Slugs are the public URLs — they're random so one tape's URL doesn't give
// away the others.
//
// Phases: you move the ARG forward by hand with ONE Netlify environment
// variable, ARG_PHASE (1, 2 or 3; empty or "off" = ARG not running):
//   - newworldfoolproductions.com/ redirects to the tape for that phase
//     (netlify/edge-functions/arg-home.ts)
//   - files whose `phase` is <= ARG_PHASE are unlocked (netlify/functions/files.mts)
// Solving a password ONLY starts that tape's 24h countdown (and plays the film
// on tape 3); it never unlocks files or changes the phase.
//
// Early-leak protection: tape pages (and their password checks) for phases you
// haven't reached yet return 404, so tape 2/3 can't be found or solved early.
//
// Video links are NOT stored here (this repo is public) — they're Netlify
// environment variables, by tape number:
//   ARG_ARCHIVE_VIDEO_TAPE_<n>  video at the bottom of tape n (read at build time)
//   ARG_FILM_URL_TAPE_<n>       film the TV plays once tape n is solved (sent only after the solve)

export const ARG_NOTIFY_EMAIL = "newworldfoolproductions@gmail.com";
export const ARG_PASSWORD_LENGTH = 10;
/** Case number shown on every tape page and used in file names. */
export const ARG_CASE_NO = "NJ-0506";
export const ARG_TIMER_MS = 24 * 60 * 60 * 1000;

/** Case-insensitive, ignores surrounding whitespace. Keep in sync with the copy in the page script. */
export const normalizeArgPassword = (s: string) => s.normalize("NFC").trim().toUpperCase();

export interface Tape {
  slug: string;
  number: number;
  /** Netlify environment variable holding this tape's password. */
  passwordEnv: string;
  /** If set, the tape is solved only after this many different visitors (by IP) enter the code. */
  requiredSolves?: number;
}

export const archiveVideoEnv = (tapeNumber: number) => `ARG_ARCHIVE_VIDEO_TAPE_${tapeNumber}`;
export const filmUrlEnv = (tapeNumber: number) => `ARG_FILM_URL_TAPE_${tapeNumber}`;

export const tapes: Tape[] = [
  {
    slug: "6fbk26",
    number: 1,
    passwordEnv: "ARG_PASSWORD_TAPE_1",
  },
  {
    slug: "gez3vt",
    number: 2,
    passwordEnv: "ARG_PASSWORD_TAPE_2",
    // Community lock: only counts as solved once this many different IPs enter the code.
    requiredSolves: 10,
  },
  {
    slug: "u8zryg",
    number: 3,
    passwordEnv: "ARG_PASSWORD_TAPE_3",
  },
];

/**
 * Files at this level unlock only once ARG_PHASE is on the final phase AND the
 * final tape has been solved — the case-closed file.
 */
export const ARG_FINAL_LEVEL = tapes.length + 1;

// ── Recovered files (bottom of every tape page) ─────────────
//
// File CONTENTS never go in this repo (it's public). Put the real files in the
// git-ignored `arg-files/` folder at the `file` paths below, then run
// `npm run arg:upload` to push them to Netlify Blobs. The server only hands a
// file out once ARG_PHASE has reached the file's `phase`; until then visitors
// see a redacted placeholder (no name, no content).
//
// Note: the display `name`s below ARE visible to anyone reading the repo.

export type ArgFileItem =
  | {
      kind: "file";
      /** Shown on the page once unlocked (no extension — the type shows as a DOC/IMG/AUD tag). */
      name: string;
      /** Path inside arg-files/ — also its storage key and URL (/api/files/<file>). */
      file: string;
      /** Phase that unlocks it. Omit = available from the start (phase 1). */
      phase?: number;
      /**
       * Files only used inside this document (e.g. a subject photo), paths in
       * arg-files/. Never listed on the page; served only once this file is unlocked.
       */
      attachments?: string[];
    }
  | {
      kind: "folder";
      name: string;
      phase?: number;
      children: ArgFileItem[];
    };

const evidenceImages = [1, 2, 3, 4, 5].map((n) => ({
  kind: "file" as const,
  name: `NJ-0477-979-${String(n).padStart(2, "0")}`,
  file: `NJ-0477-979-Evidence/${n}.png`,
}));

/** An audio recording in its own folder, e.g. arg-files/NJ-0506-723-Transmission/NJ-0506-723-Transmission.wav */
const transmission = (id: string, phase: number): ArgFileItem => ({
  kind: "folder",
  name: `NJ-0506-${id}-TRANSMISSION`,
  phase,
  children: [
    {
      kind: "file",
      name: `NJ-0506-${id}-TRANSMISSION`,
      file: `NJ-0506-${id}-Transmission/NJ-0506-${id}-Transmission.wav`,
    },
  ],
});

export const argFiles: ArgFileItem[] = [
  // Phase 1 — available from the start
  { kind: "file", name: "NJ-0477-322", file: "NJ-0477-322.txt", attachments: ["attachments/NJ-0477-322-a.jpg"] },
  { kind: "file", name: "NJ-0477-979", file: "NJ-0477-979.txt" },
  { kind: "folder", name: "NJ-0477-979-EVIDENCE", children: evidenceImages },
  // Phase 2
  { kind: "file", name: "NJ-0477-529", file: "NJ-0477-529.txt", phase: 2, attachments: ["attachments/NJ-0477-529-a.jpg"] },
  { kind: "file", name: "NJ-0477-573", file: "NJ-0477-573.txt", phase: 2 },
  { kind: "file", name: "NJ-0506-846", file: "NJ-0506-846.txt", phase: 2 },
  transmission("723", 2),
  // Phase 3
  { kind: "file", name: "NJ-0477-959", file: "NJ-0477-959.txt", phase: 3, attachments: ["attachments/NJ-0477-959-a.webp"] },
  { kind: "file", name: "NJ-0506-109", file: "NJ-0506-109.txt", phase: 3 },
  transmission("109", 3),
  // After the final tape is solved (not set by ARG_PHASE — see ARG_FINAL_LEVEL)
  { kind: "file", name: "NJ-0506-312", file: "NJ-0506-312.txt", phase: ARG_FINAL_LEVEL },
];

/**
 * Every servable file (not folders) with the phase that ultimately gates it —
 * including attachments, which share their document's phase.
 */
export function flattenArgFiles(items: ArgFileItem[] = argFiles, inheritedPhase = 1) {
  const out: { name: string; file: string; phase: number }[] = [];
  for (const item of items) {
    const phase = Math.max(item.phase ?? 1, inheritedPhase);
    if (item.kind === "folder") {
      out.push(...flattenArgFiles(item.children, phase));
      continue;
    }
    out.push({ name: item.name, file: item.file, phase });
    for (const attachment of item.attachments ?? []) {
      out.push({ name: attachment.split("/").pop()!.replace(/\.[^.]+$/, ""), file: attachment, phase });
    }
  }
  return out;
}

/** Tape n is reachable once ARG_PHASE >= n. Tape 1 is always reachable (it's the launch page). */
export const isTapeOpen = (tapeNumber: number, phase: number) => tapeNumber <= Math.max(1, phase);

/** Reads ARG_PHASE ("1", "2", "3"; empty/"off" = 0 = not running). */
export function parseArgPhase(value: string | undefined): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/**
 * Optional scheduled starts: ARG_PHASE_1_AT, ARG_PHASE_2_AT, ARG_PHASE_3_AT,
 * each a date-time with its time zone, e.g. "2026-12-14T13:30:00-05:00".
 * Once that moment passes the phase switches on by itself — no redeploy.
 */
export const phaseStartEnv = (phase: number) => `ARG_PHASE_${phase}_AT`;

/**
 * The live phase: the higher of ARG_PHASE and any scheduled phase whose start
 * time has passed. `get` reads an environment variable.
 */
export function currentArgPhase(get: (name: string) => string | undefined, now = Date.now()): number {
  let phase = parseArgPhase(get("ARG_PHASE"));
  for (const tape of tapes) {
    const startsAt = Date.parse(get(phaseStartEnv(tape.number))?.trim() ?? "");
    if (!Number.isNaN(startsAt) && now >= startsAt) phase = Math.max(phase, tape.number);
  }
  return phase;
}
