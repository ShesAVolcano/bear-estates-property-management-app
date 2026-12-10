// Sends waiting entries to the sheet: right after the Undo window, when the signal comes back,
// when the app is opened, and every minute while anything is waiting.
import NetInfo from "@react-native-community/netinfo";
import { AppState } from "react-native";
import { api, ApiError, isTemporary } from "./api";
import { uploadDoc } from "./docs";
import { deletePhoto, uploadPhoto } from "./photos";
import { play } from "./sounds";
import { getState, setState, signOut, upsertDoc, upsertOutbox } from "./store";
import type { DocItem, OutboxItem } from "./types";

let running = false;
let timer: ReturnType<typeof setTimeout> | null = null;

/** Waits 2s, 4s, 8s… (up to 5 minutes) between tries while there is no signal. */
export function dueAt(x: Pick<OutboxItem, "tries" | "lastTryAt" | "sendAfter">, force = false): number {
  if (force || !x.tries || !x.lastTryAt) return x.sendAfter;
  return Math.max(x.sendAfter, x.lastTryAt + Math.min(300_000, 2000 * 2 ** Math.min(x.tries - 1, 8)));
}

let forceNext = false;

/** "Send now" button, or the signal coming back: skip the back-off wait. */
export function syncNowForced(): Promise<void> {
  forceNext = true;
  return syncNow();
}

export async function syncNow(): Promise<void> {
  if (running) return;
  const session = getState().session;
  if (!session) return;
  running = true;
  const force = forceNext;
  forceNext = false;
  setState({ syncing: true });
  let sentAny = false;
  let error: string | null = null;
  try {
    const due = getState()
      .outbox.filter((x) => x.status === "waiting" && dueAt(x, force) <= Date.now())
      .sort((a, b) => a.createdAt - b.createdAt);
    for (const item of due) {
      // Re-read: the person may have pressed Undo meanwhile.
      const current = getState().outbox.find((x) => x.entry.id === item.entry.id);
      if (!current || current.status !== "waiting") continue;
      try {
        await sendOne(current, session.key, session.name);
        sentAny = true;
      } catch (e) {
        if (e instanceof ApiError && e.code === "signed_out") {
          signOut();
          break;
        }
        if (isTemporary(e)) {
          upsertOutbox({ ...current, tries: current.tries + 1, lastTryAt: Date.now() });
          error = e instanceof ApiError ? e.code : "network";
          break; // probably offline: try the rest later
        }
        const msg = e instanceof ApiError ? [e.message, ...e.problems].join(" ") : String(e);
        upsertOutbox({ ...current, status: "problem", problem: msg, tries: current.tries + 1 });
        play("oops");
      }
    }
    // Documents go after the money rows, one at a time, with the same back-off.
    if (!error) {
      const docs = getState()
        .docs.filter((d) => d.status === "waiting" && dueAt(docTiming(d), force) <= Date.now())
        .sort((a, b) => a.createdAt - b.createdAt);
      for (const doc of docs) {
        const current = getState().docs.find((d) => d.id === doc.id);
        if (!current || current.status !== "waiting") continue;
        try {
          const { link, row } = await uploadDoc(current, session.key);
          upsertDoc({ ...current, status: "sent", link, row, problem: undefined });
          sentAny = true;
        } catch (e) {
          const err = e as Error & { status?: number; code?: string; problems?: string[] };
          if (err.code === "signed_out") {
            signOut();
            break;
          }
          if (!err.status || err.status >= 500 || err.status === 429) {
            upsertDoc({ ...current, tries: current.tries + 1, lastTryAt: Date.now() });
            error = "network";
            break;
          }
          upsertDoc({ ...current, status: "problem", problem: [err.message, ...(err.problems ?? [])].join(" "), tries: current.tries + 1 });
          play("oops");
        }
      }
    }
  } finally {
    running = false;
    setState({ syncing: false, lastSyncError: error });
    schedule();
  }
}

async function sendOne(item: OutboxItem, key: string, me: string) {
  let entry = item.entry;
  // Saved while someone else was signed in on this phone: it stays theirs ("Alex for Sam").
  if (item.by && item.by !== me && !entry.onBehalfOf) entry = { ...entry, onBehalfOf: item.by };
  let note: string | undefined;
  if (entry.photoUri && !entry.receiptLink) {
    try {
      const link = await uploadPhoto(entry.photoUri, api.receiptUrl(entry), key, entry.id);
      entry = { ...entry, receiptLink: link };
      upsertOutbox({ ...item, entry });
    } catch (e) {
      const status = (e as Error & { status?: number }).status ?? 0;
      if (String((e as Error).message) === "photo_missing") {
        entry = { ...entry, photoUri: undefined };
      } else if (status === 401) {
        throw new ApiError("signed_out", "Please type the family code again.", 401);
      } else if (status >= 400 && status < 500 && status !== 429) {
        // The helper will never take this photo (too big, or a kind it can't keep). Send the entry
        // anyway so it doesn't hold up everything behind it, and keep the photo on the phone.
        note = `${(e as Error).message || "The receipt photo could not be sent."} The entry was saved without it.`;
        entry = { ...entry, photoUri: undefined };
      } else {
        throw new ApiError("network", "Photo upload failed", 0);
      }
    }
  }
  // Undo may have been pressed while the photo was going up.
  if (!getState().outbox.some((x) => x.entry.id === item.entry.id && x.status === "waiting")) return;
  const { photoUri, ...toSend } = entry;
  const res = await api.addEntry(key, toSend);
  if (item.monthly) {
    try {
      await api.startMonthly(key, toSend);
    } catch (e) {
      if (isTemporary(e)) throw e; // the entry is safe (a retry won't double it); try the monthly part again later
      note = [note, "The entry was saved, but it could not be set to repeat every month."].filter(Boolean).join(" ");
    }
  }
  if (!note) deletePhoto(photoUri ?? item.entry.photoUri);
  upsertOutbox({ ...item, entry: { ...toSend }, status: "sent", row: res.row, problem: note });
}

/** Wakes the sender up at the right moment. */
export function schedule() {
  if (timer) clearTimeout(timer);
  timer = null;
  const waiting = [
    ...getState().outbox.filter((x) => x.status === "waiting"),
    ...getState().docs.filter((d) => d.status === "waiting").map(docTiming),
  ];
  if (!waiting.length) return;
  const soonest = Math.min(...waiting.map((x) => dueAt(x)));
  const delay = Math.max(1000, Math.min(300_000, soonest - Date.now() + 250));
  timer = setTimeout(() => void syncNow(), delay);
}

export function startSync() {
  const net = NetInfo.addEventListener((s) => {
    if (s.isConnected && s.isInternetReachable !== false) void syncNowForced();
  });
  const app = AppState.addEventListener("change", (s) => {
    if (s === "active") void syncNowForced();
  });
  void syncNow();
  return () => {
    net();
    app.remove();
    if (timer) clearTimeout(timer);
  };
}

/** Documents have no Undo window: they are due as soon as they are saved. */
function docTiming(d: DocItem) {
  return { tries: d.tries, lastTryAt: d.lastTryAt, sendAfter: d.createdAt };
}
