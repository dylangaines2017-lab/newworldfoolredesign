// "Recovered files" for the ARG tape pages.
//
//   GET /api/files          → the file list; locked items come back redacted
//   GET /api/files/<file>   → the file itself, only once ARG_PHASE reaches its phase
//   GET /api/files/:file?download → the whole file as a download, under its display name
//
// Contents live in the Netlify Blobs store `arg-files` (uploaded with
// `npm run arg:upload`). Under `netlify dev`, files missing from the store are
// read from the local git-ignored arg-files/ folder instead, so you can test
// without uploading.

import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { getStore } from "@netlify/blobs";
import { argFiles, flattenArgFiles, currentArgPhase, tapes, ARG_FINAL_LEVEL, type ArgFileItem } from "../../src/data/arg";

const CONTENT_TYPES: Record<string, string> = {
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

// Functions can't return much more than ~6MB at once, so big files (audio) are
// served in ranges for playback — browsers request the rest as they play.
// Downloads are streamed in one piece instead (Netlify allows ~20MB streamed).
const MAX_CHUNK = 4 * 1024 * 1024;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

/**
 * The phase you've set in Netlify (ARG_PHASE). Before launch (empty/off) the
 * tape pages still show the phase-1 files, so treat "off" as phase 1 here.
 */
async function currentPhase() {
  const phase = Math.max(1, currentArgPhase((name) => process.env[name]));
  if (phase < tapes.length) return Math.min(phase, tapes.length);
  // On the final phase, the case-closed file opens once the final tape is solved.
  const finalTape = tapes[tapes.length - 1];
  const solved = await getStore({ name: "arg-solves", consistency: "strong" }).get(finalTape.slug);
  return solved ? ARG_FINAL_LEVEL : tapes.length;
}

/** Redacts anything still locked: no name, no filename — just its type and the phase that opens it. */
function describe(items: ArgFileItem[], phase: number, parentLocked = false, parentPhase = 1): unknown[] {
  return items.map((item) => {
    const itemPhase = Math.max(item.phase ?? 1, parentPhase); // children inherit their folder's phase
    const locked = parentLocked || itemPhase > phase;
    if (locked) {
      // Nothing about a locked item leaks: not its name, type, or whether it's a folder's contents.
      return { kind: "file", locked: true, phase: itemPhase };
    }
    if (item.kind === "folder") {
      return { kind: "folder", locked: false, phase: itemPhase, name: item.name, children: describe(item.children, phase, false, itemPhase) };
    }
    return { kind: "file", locked: false, phase: itemPhase, name: item.name, file: item.file, ext: extname(item.file).slice(1).toLowerCase() };
  });
}

async function loadContents(file: string): Promise<ArrayBuffer | null> {
  const stored = await getStore({ name: "arg-files", consistency: "strong" }).get(file, { type: "arrayBuffer" });
  if (stored) return stored;
  if (process.env.NETLIFY_DEV === "true") {
    try {
      const buf = await readFile(join(process.cwd(), "arg-files", file));
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    } catch {
      return null;
    }
  }
  return null;
}

export default async (req: Request) => {
  if (req.method !== "GET" && req.method !== "HEAD") return json({ error: "method_not_allowed" }, 405);

  const phase = await currentPhase();
  // Read the filename from the path directly (more reliable than route params with two paths).
  let requested = "";
  try {
    requested = decodeURIComponent(new URL(req.url).pathname.replace(/^\/api\/files\/?/, ""))
      // netlify dev retries 403/404s with "/index.htm(l)" appended — ignore that.
      .replace(/\/(index\.html?)?$/, "");
  } catch {
    return json({ error: "not_found" }, 404);
  }

  if (!requested) return json({ items: describe(argFiles, phase) });
  const wantsDownload = new URL(req.url).searchParams.has("download");

  const entry = flattenArgFiles().find((f) => f.file === requested);
  if (!entry) return json({ error: "not_found" }, 404);
  if (entry.phase > phase) return json({ error: "locked" }, 403);

  const contentType = CONTENT_TYPES[extname(entry.file).toLowerCase()] ?? "application/octet-stream";
  // Display names have no extension; give downloads the real one so they open properly.
  const filename = `${entry.name}${extname(entry.file).toLowerCase()}`.replace(/"/g, "");

  if (wantsDownload) {
    // Stream straight from storage so large files (audio) aren't cut off at the 6MB buffer limit.
    const stream = await getStore({ name: "arg-files", consistency: "strong" }).get(entry.file, { type: "stream" });
    const body = stream ?? (await loadContents(entry.file));
    if (!body) return json({ error: "missing" }, 404);
    return new Response(req.method === "HEAD" ? null : body, {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  const data = await loadContents(entry.file);
  if (!data) return json({ error: "missing" }, 404);

  const size = data.byteLength;
  const headers: Record<string, string> = {
    "Content-Type": contentType,
    "Content-Disposition": `inline; filename="${filename}"`,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
  };

  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (range || size > MAX_CHUNK) {
    let start = range?.[1] ? Number(range[1]) : 0;
    let end = range?.[2] ? Number(range[2]) : size - 1;
    if (range && !range[1] && range[2]) {
      start = Math.max(0, size - Number(range[2])); // "bytes=-N" = last N bytes
      end = size - 1;
    }
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
    }
    end = Math.min(end, size - 1, start + MAX_CHUNK - 1);
    return new Response(req.method === "HEAD" ? null : data.slice(start, end + 1), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
    });
  }

  return new Response(req.method === "HEAD" ? null : data, { headers: { ...headers, "Content-Length": String(size) } });
};

export const config = { path: ["/api/files", "/api/files/*"] };
