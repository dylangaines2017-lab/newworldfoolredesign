// One-time: lets the site manage videos on your YouTube channel.
//
//   npm run youtube:auth
//
// Opens a Google sign-in in your browser. Sign in with the account that owns the
// channel and allow access. The resulting permission (a refresh token) is saved
// straight to Netlify as private environment variables — it's never printed or
// committed. Needs youtube-client.local.json (the OAuth "Desktop app" client from
// Google Cloud) in the project folder, and `netlify login` + `netlify link`.

import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const SCOPE = "https://www.googleapis.com/auth/youtube";

const raw = JSON.parse(readFileSync(new URL("../youtube-client.local.json", import.meta.url), "utf8"));
const client = raw.installed ?? raw.web;
if (!client?.client_id || !client?.client_secret) throw new Error("youtube-client.local.json is not an OAuth client file");

const server = createServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const redirectUri = `http://127.0.0.1:${server.address().port}`;

const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
authUrl.search = new URLSearchParams({
  client_id: client.client_id,
  redirect_uri: redirectUri,
  response_type: "code",
  scope: SCOPE,
  access_type: "offline", // gives a refresh token
  prompt: "consent", // always issue a fresh one
}).toString();

console.log("Opening Google sign-in in your browser…\nIf it doesn't open, visit:\n" + authUrl + "\n");
try {
  execFileSync("open", [authUrl.toString()]);
} catch {
  // not macOS — use the printed link
}

const code = await new Promise((resolve, reject) => {
  server.on("request", (req, res) => {
    const params = new URL(req.url, redirectUri).searchParams;
    if (!params.has("code") && !params.has("error")) return res.end();
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    if (params.get("error")) {
      res.end("<p>Access was not granted. You can close this tab.</p>");
      reject(new Error(`Google returned: ${params.get("error")}`));
    } else {
      res.end("<p>Done — you can close this tab and go back to the terminal.</p>");
      resolve(params.get("code"));
    }
    server.close();
  });
});

const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
  method: "POST",
  body: new URLSearchParams({
    code,
    client_id: client.client_id,
    client_secret: client.client_secret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  }),
});
const tokens = await tokenRes.json();
if (!tokens.refresh_token) throw new Error(`No refresh token returned: ${tokens.error ?? tokenRes.status}`);

// Show which channel was connected, so a wrong account is obvious.
const channelRes = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
  headers: { Authorization: `Bearer ${tokens.access_token}` },
});
const channel = (await channelRes.json()).items?.[0]?.snippet?.title ?? "(no channel found on this account)";
console.log(`Connected YouTube channel: ${channel}`);

const set = (key, value) => {
  const run = (extra) =>
    execFileSync("npx", ["-y", "netlify-cli", "env:set", key, value, ...extra], { stdio: ["ignore", "ignore", "ignore"] });
  try {
    run(["--secret"]); // hidden in the Netlify UI where the plan supports it
  } catch {
    run([]);
  }
};
set("YOUTUBE_CLIENT_ID", client.client_id);
set("YOUTUBE_CLIENT_SECRET", client.client_secret);
set("YOUTUBE_REFRESH_TOKEN", tokens.refresh_token);
console.log("Saved to Netlify: YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN (marked secret where your plan allows).");
