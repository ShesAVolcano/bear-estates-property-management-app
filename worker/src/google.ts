// Minimal Google Sheets and Drive client for a Cloudflare Worker.
// Signs in as the sheet owner with an OAuth refresh token. Service accounts are not used
// because they have no Drive storage of their own and cannot save receipt photos into a
// personal (gmail.com) Drive.
import type { Env } from "./types";
import type { Grid } from "./sheet";

let cached: { token: string; expires: number } | null = null;

export class GoogleError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function accessToken(env: Env): Promise<string> {
  if (cached && cached.expires > Date.now() + 60_000) return cached.token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: env.GOOGLE_REFRESH_TOKEN,
    }),
  });
  if (!res.ok) throw new GoogleError(`Google sign-in failed (${res.status})`, res.status);
  const j = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: j.access_token, expires: Date.now() + j.expires_in * 1000 };
  return j.access_token;
}

async function g<T>(env: Env, url: string, init: RequestInit = {}): Promise<T> {
  const token = await accessToken(env);
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${token}`);
  // Never wait forever: a stuck call would hold up everyone else's saves behind it.
  const res = await fetch(url, { ...init, headers, signal: init.signal ?? AbortSignal.timeout(25_000) });
  if (!res.ok) {
    const body = await res.text();
    throw new GoogleError(`Google API ${res.status}: ${body.slice(0, 300)}`, res.status);
  }
  return (await res.json()) as T;
}

const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";

export const quoteTab = (tab: string) => `'${tab.replace(/'/g, "''")}'`;

export async function batchGet(
  env: Env,
  ranges: string[],
  render: "FORMATTED_VALUE" | "UNFORMATTED_VALUE" | "FORMULA" = "FORMATTED_VALUE",
): Promise<Grid[]> {
  const qs = new URLSearchParams({ valueRenderOption: render, dateTimeRenderOption: "SERIAL_NUMBER" });
  for (const r of ranges) qs.append("ranges", r);
  const j = await g<{ valueRanges: { values?: Grid }[] }>(env, `${SHEETS}/${env.SHEET_ID}/values:batchGet?${qs}`);
  return j.valueRanges.map((v) => v.values ?? []);
}

export async function batchUpdate(env: Env, data: { range: string; values: Grid }[]): Promise<void> {
  await g(env, `${SHEETS}/${env.SHEET_ID}/values:batchUpdate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ valueInputOption: "USER_ENTERED", data }),
  });
}

/** Adds a tab to the sheet with some starting rows. */
export async function addTab(env: Env, title: string, rows: Grid): Promise<void> {
  await g(env, `${SHEETS}/${env.SHEET_ID}:batchUpdate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ requests: [{ addSheet: { properties: { title } } }] }),
  });
  await batchUpdate(env, [{ range: `${quoteTab(title)}!A1`, values: rows }]);
}

const DRIVE = "https://www.googleapis.com/drive/v3/files";
const FOLDER = "application/vnd.google-apps.folder";
const q = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

/** Finds or creates a sub-folder by name. Folder ids are remembered in KV. */
export async function ensureFolder(env: Env, parentId: string, name: string): Promise<string> {
  const kvKey = `folder:${parentId}:${name}`;
  const known = await env.BAIR_KV.get(kvKey);
  if (known) return known;
  const search = new URLSearchParams({
    q: `name = '${q(name)}' and '${q(parentId)}' in parents and mimeType = '${FOLDER}' and trashed = false`,
    fields: "files(id)",
    pageSize: "1",
  });
  const found = await g<{ files: { id: string }[] }>(env, `${DRIVE}?${search}`);
  let id = found.files[0]?.id;
  if (!id) {
    const made = await g<{ id: string }>(env, `${DRIVE}?fields=id`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, mimeType: FOLDER, parents: [parentId] }),
    });
    id = made.id;
  }
  await env.BAIR_KV.put(kvKey, id);
  return id;
}

export async function uploadFile(
  env: Env,
  parentId: string,
  name: string,
  mime: string,
  bytes: ArrayBuffer,
): Promise<{ id: string; webViewLink: string }> {
  const boundary = `bair${crypto.randomUUID().replace(/-/g, "")}`;
  const meta = JSON.stringify({ name, parents: [parentId] });
  const enc = new TextEncoder();
  const head = enc.encode(
    `--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\ncontent-type: ${mime}\r\n\r\n`,
  );
  const tail = enc.encode(`\r\n--${boundary}--\r\n`);
  const body = new Uint8Array(head.length + bytes.byteLength + tail.length);
  body.set(head, 0);
  body.set(new Uint8Array(bytes), head.length);
  body.set(tail, head.length + bytes.byteLength);
  return g(env, "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink", {
    method: "POST",
    headers: { "content-type": `multipart/related; boundary=${boundary}` },
    body,
  });
}
