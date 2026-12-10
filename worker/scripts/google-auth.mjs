// One-time helper: signs in to Google as the sheet owner and gets a refresh token for the Worker.
// Run on your own computer, from the worker folder:
//
//   npm run google-auth -- path/to/client_secret.json --save
//
// client_secret.json is the "Download JSON" file from your Desktop OAuth client. With --save, the
// client id, client secret and refresh token go straight into Cloudflare as Worker secrets
// (run `npx wrangler login` first), so nothing secret is ever copied by hand or shown on screen.
// Without --save it prints the refresh token instead.
// The old way still works: GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... npm run google-auth
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";

const args = process.argv.slice(2);
const save = args.includes("--save");
const file = args.find((a) => !a.startsWith("--"));

let clientId = process.env.GOOGLE_CLIENT_ID;
let clientSecret = process.env.GOOGLE_CLIENT_SECRET;
if (file) {
  const j = JSON.parse(readFileSync(file, "utf8"));
  const c = j.installed ?? j.web ?? j;
  clientId = c.client_id;
  clientSecret = c.client_secret;
}
if (!clientId || !clientSecret) {
  console.error("Give the downloaded client JSON file, or set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.");
  process.exit(1);
}

/** Stores one Worker secret by piping it into `wrangler secret put`, never through the screen. */
function putSecret(name, value) {
  return new Promise((resolve, reject) => {
    const p = spawn("npx", ["wrangler", "secret", "put", name], { stdio: ["pipe", "inherit", "inherit"], shell: process.platform === "win32" });
    p.on("error", reject);
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`wrangler secret put ${name} failed (${code})`))));
    p.stdin.end(value);
  });
}

const scopes = ["https://www.googleapis.com/auth/spreadsheets", "https://www.googleapis.com/auth/drive"];
const state = randomBytes(16).toString("hex");

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname !== "/callback") return res.writeHead(404).end();
  if (url.searchParams.get("state") !== state) return res.writeHead(400).end("State mismatch");
  const code = url.searchParams.get("code");
  if (!code) return res.writeHead(400).end(url.searchParams.get("error") ?? "No code");
  const { port } = server.address();
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: `http://127.0.0.1:${port}/callback`,
      grant_type: "authorization_code",
    }),
  });
  const j = await r.json();
  server.close();
  if (!j.refresh_token) {
    res.writeHead(500).end("No refresh token returned. See the terminal.");
    console.error(j);
    process.exitCode = 1;
    return;
  }
  res.writeHead(200, { "content-type": "text/plain" }).end("Done! You can close this tab and go back to the terminal.");
  if (!save) {
    console.log("\nGOOGLE_REFRESH_TOKEN (keep it secret, do not commit it):\n");
    console.log(j.refresh_token);
    return;
  }
  try {
    await putSecret("GOOGLE_CLIENT_ID", clientId);
    await putSecret("GOOGLE_CLIENT_SECRET", clientSecret);
    await putSecret("GOOGLE_REFRESH_TOKEN", j.refresh_token);
    console.log("\nSaved GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REFRESH_TOKEN to Cloudflare.");
    console.log("You can delete the downloaded client JSON file now.");
  } catch (e) {
    console.error(`\n${e.message}. Run \`npx wrangler login\` and try again.`);
    process.exitCode = 1;
  }
});

server.listen(0, "127.0.0.1", () => {
  const { port } = server.address();
  const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  auth.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `http://127.0.0.1:${port}/callback`,
    response_type: "code",
    scope: scopes.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  }).toString();
  console.log("Open this link in your browser and sign in as the owner of the Google Sheet:\n");
  console.log(auth.toString());
});
