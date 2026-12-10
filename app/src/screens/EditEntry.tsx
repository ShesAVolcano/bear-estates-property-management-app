// Edit one of my entries that is already in the sheet: amount, date, category, unit and note.
// The house and In/Out stay as they are; to change those, delete the entry and record it again.
import { createElement, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { api, ApiError, type EntryChanges, type SheetEntry } from "../api";
import { BigButton, Screen, Txt } from "../components/ui";
import { useT } from "../hooks";
import { readAmountText } from "../format";
import { play, tap } from "../sounds";
import { useStore } from "../store";
import { fonts, size, useColors } from "../theme";
import type { AppConfig } from "../types";

export const entryCheck = (e: SheetEntry) => ({
  date: String(e.date),
  amount: Number(e.amount),
  property: e.property,
  direction: e.direction,
});

export function EditEntry({ entry, onDone, onCancel }: { entry: SheetEntry; onDone: (note: string, refresh: boolean) => void; onCancel: () => void }) {
  const t = useT();
  const c = useColors();
  const session = useStore((s) => s.session)!;
  const config = useStore((s) => s.config) as AppConfig;
  const [amountText, setAmountText] = useState(String(entry.amount ?? ""));
  const [date, setDate] = useState(String(entry.date));
  const [category, setCategory] = useState(entry.category);
  const [unit, setUnit] = useState(entry.unit);
  const [whatFor, setWhatFor] = useState(entry.whatFor ?? "");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const side = entry.direction === "In" ? "in" : "out";
  const categories = config.categories.filter((x) => x.side === side || x.side === "both").map((x) => x.name);
  if (category && !categories.includes(category)) categories.unshift(category);
  const property = config.properties.find((p) => p.name === entry.property);
  const units = [...(property?.units.map((u) => u.name) ?? []), config.sharedUnitLabel].filter(Boolean);
  if (unit && !units.includes(unit)) units.unshift(unit);

  const chip = (label: string, selected: boolean, onPress: () => void) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPressIn={tap}
      onPress={onPress}
      style={[styles.chip, { borderColor: c.ink, backgroundColor: selected ? c.grape : c.surface }]}
    >
      <Text style={{ fontFamily: fonts.bodyBold, fontSize: size.small, color: selected ? c.grapeFg : c.ink }}>{label}</Text>
    </Pressable>
  );

  async function save() {
    const amount = readAmountText(amountText);
    if (amount === null) return setProblem(t.checkAmount);
    const changes: EntryChanges = {};
    if (amount !== Number(entry.amount)) changes.amount = amount;
    if (date && date !== String(entry.date)) changes.date = date;
    if (category !== entry.category) changes.category = category;
    if (unit !== entry.unit) changes.unit = unit;
    if (whatFor.trim() !== (entry.whatFor ?? "").trim()) changes.whatFor = whatFor.trim();
    if (!Object.keys(changes).length) return onDone("", false);
    setBusy(true);
    setProblem("");
    try {
      await api.updateEntry(session.key, entry.row, entryCheck(entry), changes);
      play("page");
      onDone(t.entrySaved, true);
    } catch (e) {
      if (e instanceof ApiError && (e.code === "changed" || e.code === "not_yours")) return onDone(t.entryChanged, true);
      setProblem(t.entryNotSaved);
    } finally {
      setBusy(false);
    }
  }

  const inputStyle = [styles.input, { borderColor: c.ink, backgroundColor: c.surface, color: c.ink }];

  return (
    <Screen title={t.editEntryTitle} mood="read" onBack={onCancel}>
      <Txt soft style={{ fontSize: size.small }}>{`${entry.direction === "In" ? t.in : t.out} · ${entry.property}. ${t.editHint}`}</Txt>

      <Txt bold>{`${t.amount} (${entry.currency || "USD"})`}</Txt>
      <TextInput
        value={amountText}
        onChangeText={(v) => setAmountText(v.replace(/[^0-9.,]/g, ""))}
        keyboardType="decimal-pad"
        accessibilityLabel={t.amount}
        style={inputStyle}
      />

      <Txt bold>{t.date}</Txt>
      {Platform.OS === "web" ? (
        createElement("input", {
          type: "date",
          value: date,
          "aria-label": t.date,
          onChange: (ev: { target: { value: string } }) => setDate(ev.target.value),
          style: {
            border: `${size.border}px solid ${c.ink}`,
            borderRadius: 16,
            padding: 12,
            fontSize: size.body,
            fontFamily: fonts.body,
            background: c.surface,
            color: c.ink,
            minHeight: size.tap,
          },
        })
      ) : (
        <TextInput value={date} onChangeText={setDate} placeholder="2026-12-09" placeholderTextColor={c.inkSoft} accessibilityLabel={t.date} style={inputStyle} />
      )}

      <Txt bold>{t.category}</Txt>
      <View style={styles.wrap}>{categories.map((name) => chip(name, name === category, () => setCategory(name)))}</View>

      {units.length > 1 ? (
        <>
          <Txt bold>{t.unit}</Txt>
          <View style={styles.wrap}>{units.map((name) => chip(name, name === unit, () => setUnit(name)))}</View>
        </>
      ) : null}

      <Txt bold>{t.note}</Txt>
      <TextInput
        value={whatFor}
        onChangeText={setWhatFor}
        placeholder={t.notePlaceholder}
        placeholderTextColor={c.inkSoft}
        multiline
        maxLength={500}
        accessibilityLabel={t.note}
        style={[inputStyle, { minHeight: 90, textAlignVertical: "top" }]}
      />

      {problem ? <Txt style={{ color: c.honeyFg, backgroundColor: c.honey, padding: 10, borderRadius: 12 }}>{problem}</Txt> : null}

      <BigButton label={t.saveChanges} icon="check" bg={c.grape} fg={c.grapeFg} disabled={busy} sound={null} onPress={() => void save()} />
      <BigButton label={t.cancel} bg={c.surface} fg={c.ink} height={size.tap} onPress={onCancel} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: size.border, borderRadius: 16, padding: 12, fontSize: size.body, fontFamily: fonts.body, minHeight: size.tap },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 2, borderRadius: 16, paddingVertical: 8, paddingHorizontal: 14 },
});
