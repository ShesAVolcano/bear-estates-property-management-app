// The web (PWA) version keeps its own copies of photos and documents in the browser's IndexedDB,
// because picked files only live as long as the page. Copies are named "idb:<key>".
import { useEffect, useState } from "react";
import { Platform } from "react-native";

export const IDB = "idb:";
const isWeb = Platform.OS === "web";

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("bair-files", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("files");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = run(d.transaction("files", mode).objectStore("files"));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/** Saves what a picker returned (a blob: or data: address) and returns its lasting "idb:" name. */
export async function saveWebCopy(fromUri: string, key: string): Promise<string> {
  const blob = await (await fetch(fromUri)).blob();
  await tx("readwrite", (s) => s.put(blob, key));
  return IDB + key;
}

export async function webBlob(uri: string): Promise<Blob | null> {
  if (!uri.startsWith(IDB)) return (await fetch(uri)).blob();
  return ((await tx("readonly", (s) => s.get(uri.slice(IDB.length)))) as Blob | undefined) ?? null;
}

export async function deleteWebCopy(uri?: string) {
  if (!uri?.startsWith(IDB)) return;
  await tx("readwrite", (s) => s.delete(uri.slice(IDB.length))).catch(() => undefined);
}

/** An address an <Image> can show: the uri itself on phones, a temporary blob: address on the web. */
export function useDisplayUri(uri?: string): string | undefined {
  const [shown, setShown] = useState<string | undefined>(uri && !uri.startsWith(IDB) ? uri : undefined);
  useEffect(() => {
    if (!uri || !isWeb || !uri.startsWith(IDB)) {
      setShown(uri);
      return;
    }
    let url: string | undefined;
    let live = true;
    void webBlob(uri).then((b) => {
      if (!b || !live) return;
      url = URL.createObjectURL(b);
      setShown(url);
    });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [uri]);
  return shown;
}

/** Opens a saved copy in a new browser tab. */
export async function openWebCopy(uri: string): Promise<boolean> {
  const b = await webBlob(uri).catch(() => null);
  if (!b) return false;
  window.open(URL.createObjectURL(b), "_blank");
  return true;
}
