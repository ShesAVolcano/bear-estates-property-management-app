// Receipt reading: shrink the photo so it travels fast, send it to the helper, get Bair Bear's guess back.
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { Platform } from "react-native";
import { api, ApiError, type ScanGuess } from "./api";
import { isoDate } from "./format";
import { byUse, getState, usageWho } from "./store";
import type { Direction } from "./types";
import { IDB, webBlob } from "./webfiles";

/** Long side in pixels. Plenty for reading print, and small enough to send on a weak signal. */
const LONG_SIDE = 1600;

async function shrink(uri: string): Promise<string> {
  let src = uri;
  let temp: string | undefined;
  if (Platform.OS === "web" && uri.startsWith(IDB)) {
    const blob = await webBlob(uri);
    if (!blob) throw new Error("photo_missing");
    src = temp = URL.createObjectURL(blob);
  }
  try {
    const first = await ImageManipulator.manipulate(src).renderAsync();
    const big = Math.max(first.width, first.height) > LONG_SIDE;
    const ref = big
      ? await ImageManipulator.manipulate(src)
          .resize(first.width >= first.height ? { width: LONG_SIDE } : { height: LONG_SIDE })
          .renderAsync()
      : first;
    const out = await ref.saveAsync({ base64: true, compress: 0.7, format: SaveFormat.JPEG });
    if (!out.base64) throw new Error("no_base64");
    return out.base64.replace(/^data:[^,]*,/, "");
  } finally {
    if (temp) URL.revokeObjectURL(temp);
  }
}

/** The houses this person records most, so Bear can lean on them when a receipt names no house. */
function usualHouses(): string[] {
  const s = getState();
  const who = usageWho();
  const counts = s.usage[who]?.property ?? {};
  return byUse(s.config?.properties ?? [], "property", (p) => p.name)
    .filter((p) => (counts[p.name] ?? 0) + (p.loggedBy?.[who] ?? 0) + (p.people?.includes(who) ? 1 : 0) > 0)
    .slice(0, 3)
    .map((p) => p.name);
}

export type ScanProblem = "offline" | "not_set_up" | "busy" | "too_many" | "unreadable" | "not_receipt";

export async function readReceipt(photoUri: string, direction: Direction | ""): Promise<{ guess: ScanGuess } | { problem: ScanProblem }> {
  const s = getState();
  if (!s.session) return { problem: "unreadable" };
  let image: string;
  try {
    image = await shrink(photoUri);
  } catch (e) {
    console.warn("Could not prepare the photo", e);
    return { problem: "unreadable" };
  }
  try {
    const { guess } = await api.readReceipt(s.session.key, {
      image,
      mime: "image/jpeg",
      direction,
      lang: s.settings.lang,
      today: isoDate(),
      person: s.settings.onBehalfOf || s.session.name,
      usualHouses: usualHouses(),
    });
    if (!guess.readable || !guess.amount) {
      // Not a receipt, or no total: still hand over whatever was found.
      return guess.readable ? { guess } : { problem: "not_receipt" };
    }
    return { guess };
  } catch (e) {
    if (!(e instanceof ApiError)) return { problem: "unreadable" };
    if (e.code === "network") return { problem: "offline" };
    if (e.code === "no_ai") return { problem: "not_set_up" };
    if (e.code === "too_many_scans") return { problem: "too_many" };
    if (e.code === "busy" || e.status >= 500) return { problem: "busy" };
    return { problem: "unreadable" };
  }
}
