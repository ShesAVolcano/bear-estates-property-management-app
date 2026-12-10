// Add a document, receipt or unit photo to a house: one question per screen, like Money In / Out.
import { randomUUID } from "expo-crypto";
import { useEffect, useMemo, useState } from "react";
import { BackHandler, StyleSheet, TextInput, View } from "react-native";
import { LocalImage } from "../components/LocalImage";
import { BigButton, Card, Screen, Tile, Txt } from "../components/ui";
import { isImage, pickDocument } from "../docs";
import { isoDate } from "../format";
import { useT } from "../hooks";
import { play } from "../sounds";
import { byUse, upsertDoc, useStore } from "../store";
import { syncNow } from "../sync";
import { fonts, houseColors, houseColorsFg, size, useColors } from "../theme";
import type { AppConfig, Direction, DocKind } from "../types";

type Step = "house" | "unit" | "kind" | "detail" | "file" | "name";

/** Sent to the sheet in English so the Files tab stays in one language. */
export const DOC_TYPES = ["Lease", "Bill", "Tax", "Notice", "Record", "Form", "Photo", "Insurance", "Other"];

export interface DocPreset {
  property?: string;
  unit?: string;
  kind?: DocKind;
}

export function AddDoc({ preset = {}, onExit, onSaved }: { preset?: DocPreset; onExit: () => void; onSaved: (property: string) => void }) {
  const t = useT();
  const c = useColors();
  const config = useStore((s) => s.config) as AppConfig;
  const [id] = useState(() => randomUUID());
  const [property, setProperty] = useState(preset.property ?? "");
  const [unit, setUnit] = useState(preset.unit ?? "");
  const [kind, setKind] = useState<DocKind | null>(preset.kind ?? null);
  const [direction, setDirection] = useState<Direction | "">("");
  const [detail, setDetail] = useState(""); // document type, or receipt category
  const [file, setFile] = useState<{ uri: string; mime: string } | null>(null);
  const [title, setTitle] = useState("");
  const [stepIdx, setStepIdx] = useState(0);

  const house = config.properties.find((p) => p.name === property);
  const steps: Step[] = useMemo(() => {
    const s: Step[] = [];
    if (!preset.property) s.push("house");
    // Ask for the unit only when the house really has more than one.
    if (preset.unit === undefined && (!house || house.units.length > 1)) s.push("unit");
    if (!preset.kind) s.push("kind");
    if (kind !== "unitPhoto") s.push("detail");
    s.push("file");
    if (kind !== "unitPhoto") s.push("name");
    return s;
  }, [preset, house, kind]);
  const step = steps[Math.min(stepIdx, steps.length - 1)];
  const next = () => setStepIdx((i) => Math.min(i + 1, steps.length - 1));
  const back = () => (stepIdx === 0 ? onExit() : setStepIdx((i) => i - 1));

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      back();
      return true;
    });
    return () => sub.remove();
  });

  const colors = houseColors(c);
  const colorsFg = houseColorsFg(c);
  const stepLabel = steps.length > 1 ? t.step(stepIdx + 1, steps.length) : "";
  const where = [property, unit && unit !== config.sharedUnitLabel ? unit : ""].filter(Boolean).join(" · ");

  const save = () => {
    if (!kind || !file) return;
    const type = kind === "receipt" ? "Receipt" : kind === "unitPhoto" ? "Unit photo" : detail || "Other";
    upsertDoc({
      id,
      kind,
      property,
      unit: unit === config.sharedUnitLabel ? "" : unit,
      type,
      title: title.trim(),
      date: isoDate(),
      category: kind === "receipt" ? detail : "",
      direction: kind === "receipt" ? direction : "",
      localUri: file.uri,
      mime: file.mime,
      status: "waiting",
      tries: 0,
      createdAt: Date.now(),
    });
    play("page");
    void syncNow();
    onSaved(property);
  };

  if (step === "house") {
    return (
      <Screen title={t.whichHouse} sub={`${t.addDocument} · ${stepLabel}`} mood="happy" onBack={back}>
        <View style={styles.grid}>
          {byUse(config.properties, "property", (p) => p.name).map((p) => {
            const i = config.properties.indexOf(p);
            return (
            <Tile
              key={p.name}
              label={p.name}
              sub={[p.alsoCalled, p.country].filter(Boolean).join(" · ")}
              color={colors[i % colors.length]}
              colorFg={colorsFg[i % colorsFg.length]}
              selected={property === p.name}
              style={styles.half}
              onPress={() => {
                setProperty(p.name);
                // A one-unit house fills its unit in by itself.
                setUnit(p.units.length === 1 ? p.units[0].name : p.name === property ? unit : "");
                setStepIdx(steps.indexOf("house") + 1);
              }}
            />
          );
          })}
        </View>
      </Screen>
    );
  }

  if (step === "unit" && house) {
    return (
      <Screen title={t.whichUnit} sub={`${house.name} · ${stepLabel}`} mood="happy" onBack={back}>
        {house.units.map((u) => (
          <Tile key={u.name} label={u.name} sub={u.tenant || undefined} selected={unit === u.name} onPress={() => (setUnit(u.name), next())} />
        ))}
        <Tile
          label={t.wholeProperty}
          selected={unit === config.sharedUnitLabel}
          onPress={() => (setUnit(config.sharedUnitLabel), next())}
        />
      </Screen>
    );
  }

  if (step === "kind") {
    const pick = (k: DocKind, d: Direction | "" = "") => {
      if (k !== kind || d !== direction) setDetail("");
      setKind(k);
      setDirection(d);
      next();
    };
    return (
      <Screen title={t.docWhat} sub={[where, stepLabel].filter(Boolean).join(" · ")} mood="happy" onBack={back}>
        <Tile label={t.kindDocument} sub={t.kindDocumentSub} selected={kind === "document"} onPress={() => pick("document")} />
        <Tile label={t.kindReceiptOut} sub={t.kindReceiptSub} selected={kind === "receipt" && direction === "Out"} color={c.out} colorFg={c.outFg} onPress={() => pick("receipt", "Out")} />
        <Tile label={t.kindReceiptIn} sub={t.kindReceiptSub} selected={kind === "receipt" && direction === "In"} color={c.in} colorFg={c.inFg} onPress={() => pick("receipt", "In")} />
        <Tile label={t.kindUnitPhoto} sub={t.kindUnitPhotoSub} selected={kind === "unitPhoto"} onPress={() => pick("unitPhoto")} />
      </Screen>
    );
  }

  if (step === "detail") {
    if (kind === "receipt") {
      const side = direction === "In" ? "in" : "out";
      const cats = config.categories.filter((x) => x.side === side || x.side === "both");
      return (
        <Screen title={t.receiptFor} sub={[where, stepLabel].filter(Boolean).join(" · ")} mood="count" onBack={back}>
          <View style={styles.grid}>
            {(cats.length ? cats : config.categories).map((x) => (
              <Tile key={x.name} label={x.name} selected={detail === x.name} style={styles.half} onPress={() => (setDetail(x.name), next())} />
            ))}
          </View>
        </Screen>
      );
    }
    return (
      <Screen title={t.docType} sub={[where, stepLabel].filter(Boolean).join(" · ")} mood="happy" onBack={back}>
        <View style={styles.grid}>
          {DOC_TYPES.map((x) => (
            <Tile key={x} label={t.docTypes[x] ?? x} selected={detail === x} style={styles.half} onPress={() => (setDetail(x), next())} />
          ))}
        </View>
      </Screen>
    );
  }

  if (step === "file") {
    const get = async (source: "camera" | "library" | "file") => {
      const got = await pickDocument(source, id);
      if (!got) return;
      setFile(got);
      if (kind !== "unitPhoto") next();
    };
    return (
      <Screen
        title={kind === "unitPhoto" ? t.kindUnitPhoto : t.docAdd}
        sub={[where, stepLabel].filter(Boolean).join(" · ")}
        mood="happy"
        onBack={back}
        footer={kind === "unitPhoto" && file ? <BigButton label={t.save} bg={c.honey} fg={c.honeyFg} onPress={save} /> : undefined}
      >
        {file && isImage(file.mime) ? (
          <LocalImage uri={file.uri} style={styles.preview} resizeMode="cover" accessibilityLabel={t.photoAdded} />
        ) : null}
        <BigButton label={t.addPhoto} icon="camera" bg={c.sky} fg={c.skyFg} height={size.tap + 12} onPress={() => void get("camera")} />
        <BigButton label={t.choosePhoto} icon="image" bg={c.surface} fg={c.ink} height={size.tap + 12} onPress={() => void get("library")} />
        {kind !== "unitPhoto" ? (
          <BigButton label={t.chooseFile} icon="list" bg={c.surface} fg={c.ink} height={size.tap + 12} onPress={() => void get("file")} />
        ) : null}
      </Screen>
    );
  }

  // name + save
  const label = kind === "receipt" ? `${detail} · ${direction === "In" ? t.moneyIn : t.moneyOut}` : t.docTypes[detail] ?? detail;
  return (
    <Screen
      title={t.checkIt}
      sub={[where, stepLabel].filter(Boolean).join(" · ")}
      mood="happy"
      onBack={back}
      footer={<BigButton label={t.saveDoc} icon="check" bg={c.honey} fg={c.honeyFg} disabled={!file} onPress={save} />}
    >
      <Card style={{ gap: 10, alignItems: "center" }}>
        {file && isImage(file.mime) ? (
          <LocalImage uri={file.uri} style={styles.preview} resizeMode="cover" accessibilityLabel={t.photoAdded} />
        ) : (
          <View style={[styles.pdf, { borderColor: c.ink, backgroundColor: c.bg }]}>
            <Txt bold style={{ fontSize: size.button }}>PDF</Txt>
          </View>
        )}
        <Txt bold>{label}</Txt>
        <Txt soft>{where}</Txt>
      </Card>
      <Card style={{ gap: 8 }}>
        <Txt soft bold style={{ fontSize: size.small }}>{t.docName}</Txt>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder={t.docNamePlaceholder}
          placeholderTextColor={c.inkSoft}
          maxLength={120}
          style={[styles.input, { color: c.ink, borderColor: c.line, fontFamily: fonts.body }]}
          accessibilityLabel={t.docName}
        />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  half: { flexGrow: 1, flexBasis: "45%" },
  preview: { width: 200, height: 240, borderRadius: 12, alignSelf: "center" },
  pdf: { width: 140, height: 170, borderRadius: 12, borderWidth: size.border, alignItems: "center", justifyContent: "center" },
  input: { borderWidth: 2, borderRadius: 12, padding: 12, fontSize: size.body },
});
