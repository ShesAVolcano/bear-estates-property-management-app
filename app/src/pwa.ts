// The web (PWA) version: registers the service worker that keeps the app on the phone, and tells
// the app when a newer version has been downloaded so it can offer an "Update" button.
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";

let waiting: ServiceWorker | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function startPwa() {
  if (Platform.OS !== "web" || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  if (location.hostname === "localhost" && !location.search.includes("sw=1")) return; // not while developing
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloading) return;
    reloading = true;
    location.reload();
  });
  void navigator.serviceWorker.register("/sw.js").then((reg) => {
    const watch = (sw: ServiceWorker | null) => {
      if (!sw) return;
      const check = () => {
        // Only an update, not the very first install, needs the button.
        if (sw.state === "installed" && navigator.serviceWorker.controller) {
          waiting = sw;
          emit();
        }
      };
      sw.addEventListener("statechange", check);
      check();
    };
    watch(reg.waiting);
    reg.addEventListener("updatefound", () => watch(reg.installing));
    // Look for a new version whenever the app is opened again.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void reg.update().catch(() => undefined);
    });
  });
}

export function useUpdateReady(): boolean {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => waiting !== null,
  );
}

export function applyUpdate() {
  waiting?.postMessage("update");
}
