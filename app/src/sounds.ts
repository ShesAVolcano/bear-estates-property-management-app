// Short Bair Bear sounds (classical phrases) with a matching buzz. One switch in Settings turns all sounds off.
// On the web app the sounds are decoded once into Web Audio buffers, so a tap sounds the instant it lands;
// an <audio> element would wait a moment before playing each time.
import { Asset } from "expo-asset";
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import * as Haptics from "expo-haptics";
import { Platform } from "react-native";
import { getState } from "./store";

const sources = {
  snap: require("../assets/sounds/snap.wav"),
  oops: require("../assets/sounds/oops.wav"),
  fanfare: require("../assets/sounds/fanfare.wav"),
  welcome: require("../assets/sounds/welcome.wav"),
  pop: require("../assets/sounds/pop.wav"),
  cheer: require("../assets/sounds/cheer.wav"),
  aww: require("../assets/sounds/aww.wav"),
  page: require("../assets/sounds/page.wav"),
  report: require("../assets/sounds/report.wav"),
  flute: require("../assets/sounds/flute.wav"),
} as const;

const VOLUME: Partial<Record<SoundName, number>> = { pop: 0.2, snap: 0.6 };
const vol = (name: SoundName) => VOLUME[name] ?? 0.7;

export type SoundName = keyof typeof sources;

// --- Web: Web Audio buffers -------------------------------------------------------------------------
let ctx: AudioContext | null = null;
const buffers: Partial<Record<SoundName, AudioBuffer>> = {};
function webContext(): AudioContext | null {
  if (ctx) return ctx;
  const AC = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ??
    (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  ctx = AC ? new AC() : null;
  return ctx;
}
async function loadWebSounds() {
  const ac = webContext();
  if (!ac) return;
  await Promise.all(
    (Object.keys(sources) as SoundName[]).map(async (name) => {
      try {
        const uri = Asset.fromModule(sources[name]).uri;
        const data = await (await fetch(uri)).arrayBuffer();
        buffers[name] = await ac.decodeAudioData(data);
      } catch (e) {
        console.warn("sound load", name, e);
      }
    }),
  );
}
function playWeb(name: SoundName): boolean {
  const ac = webContext();
  const buf = buffers[name];
  if (!ac || !buf) return false;
  if (ac.state !== "running") void ac.resume(); // browsers start audio only after the first touch
  const src = ac.createBufferSource();
  const gain = ac.createGain();
  gain.gain.value = vol(name);
  src.buffer = buf;
  src.connect(gain).connect(ac.destination);
  src.start();
  return true;
}

const players: Partial<Record<SoundName, AudioPlayer>> = {};

/**
 * Web: the tap click plays straight from the browser's pointer-down event, before React even hears about
 * the touch, so it lands the instant a finger touches any button. Buttons with their own sound opt out
 * with data-nopop. The first touch also wakes the audio (browsers keep it asleep until then).
 */
function installWebTap() {
  if (typeof document === "undefined") return;
  document.addEventListener(
    "pointerdown",
    (e) => {
      const ac = webContext();
      if (ac && ac.state !== "running") void ac.resume(); // "suspended", or "interrupted" on iPhone
      const el = (e.target as Element | null)?.closest?.('[role="button"]');
      if (!el || el.closest("[data-nopop]") || el.getAttribute("aria-disabled") === "true") return;
      if (getState().settings.tapClick) play("pop");
      // Android: a short, light buzz the moment a finger lands.
      else navigator.vibrate?.(8);
    },
    { capture: true, passive: true },
  );
  // iPhone: Safari has no vibrate, but flipping a hidden system switch gives the light "tick"
  // iOS 18 uses for its own switches. It only works inside a finished tap, so it runs on click.
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) {
    const label = document.createElement("label");
    label.setAttribute("aria-hidden", "true");
    label.style.cssText = "position:fixed;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;left:-10px;top:-10px";
    const sw = document.createElement("input");
    sw.type = "checkbox";
    sw.setAttribute("switch", "");
    sw.tabIndex = -1;
    label.appendChild(sw);
    document.body.appendChild(label);
    document.addEventListener(
      "click",
      (e) => {
        if (getState().settings.tapClick || e.target === label || e.target === sw) return;
        const el = (e.target as Element | null)?.closest?.('[role="button"]');
        if (!el || el.closest("[data-nopop]") || el.getAttribute("aria-disabled") === "true") return;
        label.click();
      },
      { capture: true, passive: true },
    );
  }
  // Phones (iPhone above all) only count a finished touch as permission to play sound: pointerdown
  // is not enough. So the end of every touch also wakes the audio, and the first one plays a silent
  // sample, which is what unlocks Safari. After that the pointerdown click plays at once.
  let unlocked = false;
  const wake = () => {
    applySilentMode();
    const ac = webContext();
    if (!ac) return;
    if (ac.state !== "running") void ac.resume();
    if (!unlocked) {
      unlocked = true;
      try {
        const src = ac.createBufferSource();
        src.buffer = ac.createBuffer(1, 1, 22050);
        src.connect(ac.destination);
        src.start(0);
      } catch {
        unlocked = false;
      }
    }
  };
  for (const ev of ["touchend", "pointerup", "click", "keydown"]) {
    document.addEventListener(ev, wake, { capture: true, passive: true });
  }
}

/**
 * iPhone (Safari 16.4+): the "playback" audio session plays through the silent switch, like music;
 * "ambient" respects the switch. Other browsers ignore this.
 */
export function applySilentMode() {
  const session = (globalThis.navigator as Navigator & { audioSession?: { type: string } } | undefined)?.audioSession;
  if (!session) return;
  const want = getState().settings.onSilent ? "playback" : "ambient";
  try {
    if (session.type !== want) session.type = want;
  } catch {
    // Older Safari: nothing to set.
  }
}

/** The tap click for a button press. On the web it already played on pointer-down (see installWebTap). */
export function tap() {
  if (Platform.OS === "web") return;
  if (getState().settings.tapClick) play("pop");
  else void Haptics.selectionAsync().catch(() => {});
}

export async function initSounds() {
  if (Platform.OS === "web") {
    applySilentMode();
    installWebTap();
    void loadWebSounds();
    return;
  }
  try {
    // The Settings switch decides whether sounds play through the silent switch.
    await setAudioModeAsync({ playsInSilentMode: getState().settings.onSilent });
  } catch (e) {
    console.warn("audio mode", e);
  }
}

const buzz: Partial<Record<SoundName, () => Promise<void>>> = {
  fanfare: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  welcome: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  oops: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning),
  pop: () => Haptics.selectionAsync(),
  snap: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium),
  cheer: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  aww: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light),
};

export function play(name: SoundName) {
  buzz[name]?.().catch(() => {});
  if (!getState().settings.sound) return;
  if (Platform.OS === "web" && playWeb(name)) return;
  try {
    let p = players[name];
    if (!p) {
      p = createAudioPlayer(sources[name]);
      p.volume = vol(name);
      players[name] = p;
    }
    p.seekTo(0).catch(() => {});
    p.play();
  } catch (e) {
    console.warn("sound", name, e);
  }
}
