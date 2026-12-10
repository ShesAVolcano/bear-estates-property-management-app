// An <Image> for the phone's own copies. On the web those live in IndexedDB, so they are
// turned into a temporary address first.
import { Image, type ImageProps } from "react-native";
import { useDisplayUri } from "../webfiles";

export function LocalImage({ uri, ...rest }: Omit<ImageProps, "source"> & { uri: string }) {
  const shown = useDisplayUri(uri);
  return <Image {...rest} source={shown ? { uri: shown } : undefined} />;
}
