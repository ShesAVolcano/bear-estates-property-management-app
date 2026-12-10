// Receipt photos: pick or snap, keep a private copy until it has been sent to Drive.
import { Directory, File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { Platform } from "react-native";
import { deleteWebCopy, saveWebCopy, webBlob } from "./webfiles";

const dir = () => new Directory(Paths.document, "receipts");

export async function getReceiptPhoto(source: "camera" | "library", entryId: string): Promise<string | null> {
  if (Platform.OS !== "web") {
    const perm =
      source === "camera"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return null;
  }
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.6, exif: false };
  const result =
    source === "camera" ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (result.canceled || !result.assets[0]) return null;
  if (Platform.OS === "web") return saveWebCopy(result.assets[0].uri, `receipt-${entryId}`);
  const d = dir();
  if (!d.exists) d.create({ intermediates: true });
  const dest = new File(d, `${entryId}.jpg`);
  if (dest.exists) dest.delete();
  await new File(result.assets[0].uri).copy(dest);
  return dest.uri;
}

export function deletePhoto(uri?: string) {
  if (!uri) return;
  if (Platform.OS === "web") return void deleteWebCopy(uri);
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch (e) {
    console.warn("Could not delete photo", e);
  }
}

export async function uploadPhoto(uri: string, url: string, key: string, entryId: string): Promise<string> {
  if (Platform.OS === "web") {
    const blob = await webBlob(uri).catch(() => null);
    if (!blob) throw new Error("photo_missing");
    const res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "x-entry-id": entryId, "content-type": blob.type || "image/jpeg" },
      body: blob,
    });
    const body = (await res.json().catch(() => ({}))) as { link?: string; message?: string };
    if (!res.ok || !body.link) throw Object.assign(new Error(body.message ?? `upload_${res.status}`), { status: res.status });
    return body.link;
  }
  const f = new File(uri);
  if (!f.exists) throw new Error("photo_missing");
  const res = await f.upload(url, {
    httpMethod: "POST",
    mimeType: "image/jpeg",
    headers: { authorization: `Bearer ${key}`, "x-entry-id": entryId, "content-type": "image/jpeg" },
  });
  let body: { ok?: boolean; link?: string; message?: string } = {};
  try {
    body = JSON.parse(res.body || "{}");
  } catch {
    // not JSON: a gateway error page
  }
  if (res.status >= 400 || !body.link) throw Object.assign(new Error(body.message ?? `upload_${res.status}`), { status: res.status });
  return body.link;
}
