// Family code sign-in and signed "phone keys".
// A phone key is base64url(JSON payload) + "." + base64url(HMAC-SHA256 signature).
import type { Env } from "./types";

export interface PhoneKey {
  /** Family member name */
  n: string;
  /** Random id for this phone */
  d: string;
  /** Token version; bumping TOKEN_VERSION signs everyone out */
  v: string;
  /** Issued at (seconds) */
  iat: number;
}

const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): Uint8Array {
  const pad = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function signKey(env: Env, name: string): Promise<string> {
  const payload: PhoneKey = { n: name, d: crypto.randomUUID(), v: env.TOKEN_VERSION, iat: Math.floor(Date.now() / 1000) };
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(env.TOKEN_SECRET), enc.encode(body)));
  return `${body}.${b64url(sig)}`;
}

export async function verifyKey(env: Env, token: string | null): Promise<PhoneKey | null> {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  let ok = false;
  try {
    ok = await crypto.subtle.verify("HMAC", await hmacKey(env.TOKEN_SECRET), fromB64url(sig), enc.encode(body));
  } catch {
    return null;
  }
  if (!ok) return null;
  try {
    const p = JSON.parse(new TextDecoder().decode(fromB64url(body))) as PhoneKey;
    if (p.v !== env.TOKEN_VERSION) return null;
    if (!familyNames(env).includes(p.n)) return null;
    // A sign-in lasts a year; then the phone asks for the family code again.
    if (typeof p.iat !== "number" || Date.now() / 1000 - p.iat > KEY_MAX_AGE_DAYS * 86400) return null;
    // One person's phones can be signed out (lost phone) without signing out everyone.
    const cutoff = signedOutBefore(env)[p.n];
    if (cutoff && p.iat * 1000 < cutoff) return null;
    return p;
  } catch {
    return null;
  }
}

export const KEY_MAX_AGE_DAYS = 365;

/**
 * Optional SIGNED_OUT setting, for example "Sam:2026-12-10T18:00Z, Alex:2027-01-05": every phone that
 * person signed in on before that moment (UTC) must type the family code again.
 */
export function signedOutBefore(env: Env): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of (env.SIGNED_OUT ?? "").split(",")) {
    const i = part.indexOf(":");
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    const when = Date.parse(part.slice(i + 1).trim());
    if (name && Number.isFinite(when)) out[name] = when;
  }
  return out;
}

export function familyNames(env: Env): string[] {
  return (env.FAMILY_NAMES ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

/** Compares two strings without leaking how many characters matched. */
export function sameText(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/**
 * Wrong family-code tries: at most 10 an hour from one network address, and at most 100 a day from
 * everyone together, so nobody can guess the code by trying from many addresses. Phones that are
 * already signed in keep working while the door is shut, and so does the right code typed on a
 * network the family has signed in from before.
 */
export const TRIES_PER_IP_HOUR = 10;
export const TRIES_ALL_DAY = 100;
const KNOWN_NETWORK_DAYS = 90;

export async function isKnownNetwork(env: Env, ip: string): Promise<boolean> {
  return ip !== "unknown" && !!(await env.BAIR_KV.get(`goodip:${ip}`));
}

export async function rememberNetwork(env: Env, ip: string): Promise<void> {
  if (ip !== "unknown") await env.BAIR_KV.put(`goodip:${ip}`, "1", { expirationTtl: KNOWN_NETWORK_DAYS * 86400 });
}

export async function tooManyTries(env: Env, ip: string): Promise<boolean> {
  const [mine, all] = await Promise.all([env.BAIR_KV.get(`tries:${ip}`), env.BAIR_KV.get(`tries:all:${today()}`)]);
  return Number(mine ?? "0") >= TRIES_PER_IP_HOUR || Number(all ?? "0") >= TRIES_ALL_DAY;
}

export async function countWrongTry(env: Env, ip: string): Promise<void> {
  const mine = `tries:${ip}`;
  const all = `tries:all:${today()}`;
  const [m, a] = await Promise.all([env.BAIR_KV.get(mine), env.BAIR_KV.get(all)]);
  await Promise.all([
    env.BAIR_KV.put(mine, String(Number(m ?? "0") + 1), { expirationTtl: 3600 }),
    env.BAIR_KV.put(all, String(Number(a ?? "0") + 1), { expirationTtl: 2 * 86400 }),
  ]);
}

const today = () => new Date().toISOString().slice(0, 10);
