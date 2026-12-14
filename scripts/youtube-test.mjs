// Test the YouTube switch on a throwaway video, using the permission saved on Netlify:
//
//   npm run youtube:test -- https://youtu.be/XXXXXXXXXXX
//
// Makes that video public. Use an unlisted test video, not the real film.

import { execFileSync } from "node:child_process";
import { publishYoutubeVideo } from "../netlify/lib/youtube.mjs";

const video = process.argv[2];
if (!video) throw new Error("Usage: npm run youtube:test -- <youtube link>");

const get = (key) =>
  execFileSync("npx", ["-y", "netlify-cli", "env:get", key], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split("\n").pop();
const env = Object.fromEntries(["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET", "YOUTUBE_REFRESH_TOKEN"].map((k) => [k, get(k)]));

console.log("Result:", await publishYoutubeVideo(video, env));
