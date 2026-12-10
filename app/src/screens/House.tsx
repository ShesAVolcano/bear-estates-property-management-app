// One house: a photo for each unit, its documents (the phone's own copies and the spreadsheet's
// Files tab), and shortcuts to add a document or see its report.
import { useEffect, useState } from "react";
import { BackHandler, Linking, Pressable, StyleSheet, View } from "react-native";
import { api, safeLink } from "../api";
import { LocalImage } from "../components/LocalImage";
import { BigButton, Card, Screen, Txt } from "../components/ui";
import { hasLocalCopy, isImage, openDoc } from "../docs";
import { niceDate } from "../format";
import { useT } from "../hooks";
import { useStore } from "../store";
import { size, useColors } from "../theme";
import type { AppConfig, DocItem, SheetFile } from "../types";
import type { DocPreset } from "./AddDoc";

export function House({
  property,
  onBack,
  onAdd,
  onReport,
}: {
  property: string;
  onBack: () => void;
  onAdd: (preset: DocPreset) => void;
  onReport: () => void;
}) {
  const t = useT();
  const c = useColors();
  const config = useStore((s) => s.config) as AppConfig;
  const session = useStore((s) => s.session)!;
  const lang = useStore((s) => s.settings.lang);
  const allDocs = useStore((s) => s.docs);
  const house = config.properties.find((p) => p.name === property);
  const docs = allDocs.filter((d) => d.property === property);
  const [sheetFiles, setSheetFiles] = useState<SheetFile[] | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => (onBack(), true));
    return () => sub.remove();
  }, [onBack]);

  useEffect(() => {
    api
      .files(session.key, property)
      .then((r) => setSheetFiles(r.files))
      .catch(() => setLoadError(true));
  }, [session.key, property]);

  if (!house) return null;
  // A house with no unit rows is shown as one unit: the house itself.
  const units = house.units.length ? house.units.map((u) => u.name) : [""];
  const photoFor = (unit: string) => docs.find((d) => d.kind === "unitPhoto" && d.unit === unit && hasLocalCopy(d));
  const myLinks = new Set(docs.map((d) => d.link).filter(Boolean));
  const fromSheet = (sheetFiles ?? []).filter((f) => !myLinks.has(f.link) && f.type !== "Unit photo");
  const status = (d: DocItem) => (d.status === "sent" ? t.sentBadge : d.status === "problem" ? t.problemBadge : t.waitingBadge);

  return (
    <Screen title={house.name} sub={[house.alsoCalled, house.country, t.units(house.units.length || 1)].filter(Boolean).join(" · ")} onBack={onBack}>
      <BigButton label={t.addDocument} sub={t.addDocumentSub} icon="camera" bg={c.honey} fg={c.honeyFg} height={size.tap + 16} onPress={() => onAdd({ property })} />
      <BigButton label={t.houseReport} icon="list" bg={c.sky} fg={c.skyFg} height={size.tap + 8} onPress={onReport} />

      <Txt bold>{t.unitPhotos}</Txt>
      <View style={styles.grid}>
        {units.map((u) => {
          const photo = photoFor(u);
          return (
            <Card key={u || "house"} style={{ ...styles.unit, padding: 10 }}>
              {photo ? (
                <LocalImage uri={photo.localUri} style={styles.unitPhoto} resizeMode="cover" accessibilityLabel={`${u || house.name} photo`} />
              ) : (
                <View style={[styles.unitPhoto, styles.empty, { borderColor: c.line }]}>
                  <Txt soft style={{ fontSize: size.small }}>{t.noPhotoYet}</Txt>
                </View>
              )}
              <Txt bold>{u || house.name}</Txt>
              <Pressable
                accessibilityRole="button"
                onPress={() => onAdd({ property, unit: u, kind: "unitPhoto" })}
                style={[styles.small, { borderColor: c.ink, backgroundColor: c.bg }]}
              >
                <Txt bold style={{ fontSize: size.small }}>{photo ? t.newUnitPhoto : t.addUnitPhoto}</Txt>
              </Pressable>
            </Card>
          );
        })}
      </View>

      <Txt bold>{t.onThisPhone}</Txt>
      <Card style={{ padding: 0 }}>
        {docs.filter((d) => d.kind !== "unitPhoto").length === 0 ? (
          <Txt soft style={{ padding: 14 }}>{t.noDocs}</Txt>
        ) : (
          docs
            .filter((d) => d.kind !== "unitPhoto")
            .map((d, i) => (
              <Pressable
                key={d.id}
                accessibilityRole="button"
                accessibilityLabel={`${t.open} ${d.title || d.type}`}
                onPress={() => void openDoc(d)}
                style={[styles.row, { borderTopWidth: i ? 2 : 0, borderTopColor: c.line }]}
              >
                {isImage(d.mime) && hasLocalCopy(d) ? (
                  <LocalImage uri={d.localUri} style={styles.thumb} />
                ) : (
                  <View style={[styles.thumb, styles.empty, { borderColor: c.line }]}>
                    <Txt bold style={{ fontSize: size.small }}>PDF</Txt>
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Txt bold style={{ fontSize: size.small + 1 }}>{d.title || (d.kind === "receipt" ? `${d.category}` : t.docTypes[d.type] ?? d.type)}</Txt>
                  <Txt soft style={{ fontSize: size.small - 1 }}>
                    {[d.kind === "receipt" ? `${d.direction === "In" ? t.moneyIn : t.moneyOut} · ${d.category}` : t.docTypes[d.type] ?? d.type, d.unit, niceDate(d.date, lang), status(d)]
                      .filter(Boolean)
                      .join(" · ")}
                  </Txt>
                </View>
              </Pressable>
            ))
        )}
      </Card>

      <Txt bold>{t.inSpreadsheet}</Txt>
      <Card style={{ padding: 0 }}>
        {sheetFiles === null ? (
          <Txt soft style={{ padding: 14 }}>{loadError ? t.couldNotLoad : t.loading}</Txt>
        ) : fromSheet.length === 0 ? (
          <Txt soft style={{ padding: 14 }}>{t.noDocs}</Txt>
        ) : (
          fromSheet.map((f, i) => (
            <Pressable
              key={`${f.row}`}
              accessibilityRole="button"
              disabled={!f.link}
              onPress={() => { const u = safeLink(f.link); if (u) void Linking.openURL(u); }}
              style={[styles.row, { borderTopWidth: i ? 2 : 0, borderTopColor: c.line, opacity: f.link ? 1 : 0.7 }]}
            >
              <View style={{ flex: 1 }}>
                <Txt bold style={{ fontSize: size.small + 1 }}>{f.title}</Txt>
                <Txt soft style={{ fontSize: size.small - 1 }}>{[f.type, f.unit, f.property !== property ? f.property : ""].filter(Boolean).join(" · ")}</Txt>
              </View>
              {f.link ? <Txt bold style={{ color: c.honey }}>{t.open}</Txt> : null}
            </Pressable>
          ))
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  unit: { flexGrow: 1, flexBasis: "45%", gap: 6, alignItems: "center" },
  unitPhoto: { width: "100%", aspectRatio: 4 / 3, borderRadius: 10 },
  empty: { borderWidth: 2, borderStyle: "dashed", alignItems: "center", justifyContent: "center" },
  small: { borderWidth: 2, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12 },
  thumb: { width: 48, height: 48, borderRadius: 8 },
});
