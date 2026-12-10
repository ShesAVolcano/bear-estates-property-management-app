// Documents, receipts and unit photos: pick or snap one, keep a copy on the phone for good,
// and send it to Drive (with a row on the sheet's Files tab) when there is signal.
import { safeLink } from "./api";
import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import * as Sharing from "expo-sharing";
import { Linking, Platform } from "react-native";
import { HELPER_URL } from "./config";
import type { DocItem } from "./types";
import { deleteWebCopy, IDB, openWebCopy, saveWebCopy, webBlob } from "./webfiles";

const dir = () => new Directory(Paths.document, "documents");

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic", "application/pdf": "pdf" };
export const isImage = (mime: string) => mime.startsWith("image/");

function mimeFor(name: string, given?: string | null): string {
  if (given && EXT[given]) return given;
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "application/pdf";
  if (ext === "png") return "image/png";
  if (ext === "heic") return "image/heic";
  return "image/jpeg";
}

/** Camera, photo library or a file (PDF or picture). Returns the phone's own copy. */
export async function pickDocument(source: "camera" | "library" | "file", id: string): Promise<{ uri: string; mime: string } | null> {
  let from: string;
  let mime: string;
  if (source === "file") {
    const r = await DocumentPicker.getDocumentAsync({ type: ["application/pdf", "image/*"], copyToCacheDirectory: true, multiple: false });
    if (r.canceled || !r.assets[0]) return null;
    from = r.assets[0].uri;
    mime = mimeFor(r.assets[0].name, r.assets[0].mimeType);
  } else {
    if (Platform.OS !== "web") {
      const perm =
        source === "camera" ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return null;
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.7, exif: false };
    const r = source === "camera" ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (r.canceled || !r.assets[0]) return null;
    from = r.assets[0].uri;
    mime = "image/jpeg";
  }
  if (Platform.OS === "web") return { uri: await saveWebCopy(from, `doc-${id}`), mime };
  const d = dir();
  if (!d.exists) d.create({ intermediates: true });
  const dest = new File(d, `${id}.${EXT[mime] ?? "jpg"}`);
  if (dest.exists) dest.delete();
  await new File(from).copy(dest);
  return { uri: dest.uri, mime };
}

export function deleteDocFile(uri?: string) {
  if (!uri) return;
  if (Platform.OS === "web") return void deleteWebCopy(uri);
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch (e) {
    console.warn("Could not delete document", e);
  }
}

/** True when the phone's copy is still there. */
export function hasLocalCopy(doc: DocItem): boolean {
  if (Platform.OS === "web") return doc.localUri.startsWith(IDB);
  try {
    return new File(doc.localUri).exists;
  } catch {
    return false;
  }
}

/** Opens the phone's copy in another app (PDF viewer, Files, Photos), or the Drive copy. */
export async function openDoc(doc: DocItem) {
  if (Platform.OS === "web" && hasLocalCopy(doc) && (await openWebCopy(doc.localUri))) return;
  if (hasLocalCopy(doc) && Platform.OS !== "web" && (await Sharing.isAvailableAsync())) {
    await Sharing.shareAsync(doc.localUri, { mimeType: doc.mime, dialogTitle: doc.title });
    return;
  }
  const url = doc.link ? safeLink(doc.link) : doc.localUri;
  if (url) await Linking.openURL(url);
}

export function filesUrl(doc: DocItem): string {
  const q = new URLSearchParams({
    kind: doc.kind,
    property: doc.property,
    unit: doc.unit,
    type: doc.type,
    title: doc.title,
    date: doc.date,
    category: doc.category,
    direction: doc.direction,
  });
  return `${HELPER_URL}/v1/files?${q}`;
}

/** Sends the phone's copy to the helper. Returns the Drive link and the Files tab row. */
export async function uploadDoc(doc: DocItem, key: string): Promise<{ link: string; row: number }> {
  const headers = { authorization: `Bearer ${key}`, "x-entry-id": doc.id, "content-type": doc.mime };
  let status: number;
  let text: string;
  if (Platform.OS === "web") {
    const blob = await webBlob(doc.localUri);
    if (!blob) throw new Error("file_missing");
    const res = await fetch(filesUrl(doc), { method: "POST", headers, body: blob });
    status = res.status;
    text = await res.text();
  } else {
    const f = new File(doc.localUri);
    if (!f.exists) throw new Error("file_missing");
    const res = await f.upload(filesUrl(doc), { httpMethod: "POST", mimeType: doc.mime, headers });
    status = res.status;
    text = res.body;
  }
  const body = JSON.parse(text || "{}") as { link?: string; row?: number; message?: string; code?: string; problems?: string[] };
  if (status >= 400 || !body.link) {
    const err = new Error(body.message ?? `upload_${status}`) as Error & { status?: number; code?: string; problems?: string[] };
    err.status = status;
    err.code = body.code;
    err.problems = body.problems;
    throw err;
  }
  return { link: body.link, row: body.row ?? 0 };
}
