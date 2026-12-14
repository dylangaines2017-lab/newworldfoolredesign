// Makes a video on our own YouTube channel public (YouTube Data API v3).
// Used when the final ARG tape is first solved, and by `npm run youtube:test`.
//
// Needs YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN
// (saved to Netlify by `npm run youtube:auth`).

const API = "https://www.googleapis.com/youtube/v3/videos";

// The status fields we're allowed to write. Everything else in `status` is
// read-only, and any writable field we leave out would be reset — so we send
// these back exactly as they are, changing only privacyStatus.
const WRITABLE = ["embeddable", "license", "publicStatsViewable", "selfDeclaredMadeForKids", "containsSyntheticMedia"];

/** Pulls the 11-character video id out of an id or any youtube.com / youtu.be link. */
export function youtubeId(value) {
  const v = String(value ?? "").trim();
  if (/^[\w-]{11}$/.test(v)) return v;
  const m = /(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})/.exec(v);
  return m ? m[1] : null;
}

async function accessToken(env) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: env.YOUTUBE_CLIENT_ID ?? "",
      client_secret: env.YOUTUBE_CLIENT_SECRET ?? "",
      refresh_token: env.YOUTUBE_REFRESH_TOKEN ?? "",
      grant_type: "refresh_token",
    }),
  });
  const data = await res.json();
  if (!data.access_token) throw new Error(`token refresh failed: ${data.error ?? res.status}`);
  return data.access_token;
}

/**
 * Sets the video to public. Resolves to "published", "already-public", or
 * throws with a short reason. `env` is a plain object of environment variables.
 */
export async function publishYoutubeVideo(videoIdOrUrl, env) {
  const id = youtubeId(videoIdOrUrl);
  if (!id) throw new Error("no valid YouTube video id");
  const token = await accessToken(env);
  const auth = { Authorization: `Bearer ${token}` };

  const getRes = await fetch(`${API}?part=status&id=${id}`, { headers: auth });
  const video = (await getRes.json()).items?.[0];
  if (!video) throw new Error(`video ${id} not found on this channel (${getRes.status})`);
  if (video.status.privacyStatus === "public") return "already-public";

  const status = { privacyStatus: "public" };
  for (const key of WRITABLE) if (key in video.status) status[key] = video.status[key];

  const putRes = await fetch(`${API}?part=status`, {
    method: "PUT",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ id, status }),
  });
  if (!putRes.ok) {
    const err = await putRes.json().catch(() => ({}));
    throw new Error(`update failed (${putRes.status}): ${err.error?.message ?? "unknown"}`);
  }
  const after = (await putRes.json()).status?.privacyStatus;
  if (after !== "public") throw new Error(`YouTube kept it ${after}`);
  return "published";
}
