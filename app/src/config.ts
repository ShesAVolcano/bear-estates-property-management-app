// The cloud helper's address. Set EXPO_PUBLIC_HELPER_URL in app/.env (see .env.example).
// This is a public address, not a secret: every request still needs a phone key.
export const HELPER_URL = (process.env.EXPO_PUBLIC_HELPER_URL ?? "").replace(/\/+$/, "");
export const HOME_CURRENCY = "USD";
