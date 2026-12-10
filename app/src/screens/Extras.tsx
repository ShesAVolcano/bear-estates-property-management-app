// Side screens inside the Money In / Money Out path: make a new category, pick or start a repair project.
// These talk to the sheet straight away (they change its lists), so they need the internet.
import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { api } from "../api";
import { BigButton, Card, Screen, Tile, Txt } from "../components/ui";
import { useT } from "../hooks";
import { play } from "../sounds";
import { getState, setState, useStore } from "../store";
import { fonts, size, useColors } from "../theme";
import type { Category, Direction, Project } from "../types";

export function useSaver() {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async <T,>(fn: (key: string) => Promise<T>): Promise<T | null> => {
    setBusy(true);
    setError("");
    try {
      return await fn(getState().session!.key);
    } catch (e) {
      play("oops");
      const msg = (e as Error).message;
      setError(msg && msg !== "No connection" ? msg : t.needInternet);
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

/** Friendlier names for some Money Summary groups. The sheet keeps its own wording. */
const GROUP_LABELS: Record<string, { en: string; es: string }> = {
  Projects: { en: "Renovation projects", es: "Proyectos de renovación" },
};

export function ErrorCard({ text }: { text: string }) {
  const c = useColors();
  if (!text) return null;
  return (
    <Card style={{ backgroundColor: c.honey }}>
      <Txt bold accessibilityLiveRegion="assertive" style={{ color: c.honeyFg }}>{text}</Txt>
    </Card>
  );
}

export function NewCategory({ direction, onBack, onDone }: { direction: Direction; onBack: () => void; onDone: (c: Category) => void }) {
  const t = useT();
  const c = useColors();
  const groups = useStore((s) => s.config?.categoryGroups ?? []);
  const lang = useStore((s) => s.settings.lang);
  const [name, setName] = useState("");
  const [group, setGroup] = useState(() => {
    const want = direction === "In" ? "Rental income" : "Other costs";
    return groups.includes(want) ? want : groups[0] ?? "";
  });
  const { busy, error, run } = useSaver();

  const save = async () => {
    const r = await run((key) => api.addCategory(key, name.trim(), group));
    if (!r) return;
    if (r.config) setState({ config: r.config });
    play("fanfare");
    onDone(r.category);
  };

  return (
    <Screen
      title={t.newCategoryTitle}
      mood="count"
      onBack={onBack}
      footer={<BigButton label={busy ? t.saving : t.save} bg={c.honey} fg={c.honeyFg} disabled={busy || name.trim().length < 2 || !group} sound={null} onPress={save} />}
    >
      <Txt bold>{t.newCategoryName}</Txt>
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder={t.newCategoryPlaceholder}
        placeholderTextColor={c.inkSoft}
        maxLength={50}
        autoFocus
        accessibilityLabel={t.newCategoryName}
        style={[styles.input, { borderColor: c.ink, backgroundColor: c.surface, color: c.ink }]}
      />
      <Txt bold>{t.newCategoryGroup}</Txt>
      <View style={styles.grid}>
        {groups.map((g) => (
          <Tile key={g} label={GROUP_LABELS[g]?.[lang] ?? g} selected={group === g} style={styles.half} onPress={() => setGroup(g)} />
        ))}
      </View>
      <ErrorCard text={error} />
    </Screen>
  );
}

export function ProjectPicker({
  property,
  current,
  onBack,
  onPick,
  onNew,
  step,
  onlyOpen,
}: {
  property: string;
  current: string;
  onBack: () => void;
  onPick: (name: string) => void;
  onNew: () => void;
  /** Shown as a step of the money flow (step dots, "No project" first). */
  step?: [number, number];
  /** Leave out finished projects. */
  onlyOpen?: boolean;
}) {
  const t = useT();
  const c = useColors();
  const projects = useStore((s) => s.config?.projects ?? []);
  const open = (p: Project) => !onlyOpen || !/done|complete|finish|closed|cancel|termin|listo|cerrad/i.test(p.status);
  const here = projects.filter((p) => p.property === property && open(p));
  const other = step ? [] : projects.filter((p) => !p.property);
  const label = (p: Project) => [p.unit, p.status].filter(Boolean).join(" · ") || undefined;
  return (
    <Screen title={t.chooseProject} sub={t.projectHistoryNote} mood="happy" step={step} onBack={onBack}>
      {step ? <Tile label={t.noProject} selected={!current} onPress={() => onPick("")} /> : null}
      <BigButton label={`+ ${t.newProject}`} bg={c.grape} fg={c.grapeFg} height={size.tap + 12} onPress={onNew} />
      {!step ? <Tile label={t.noProject} selected={!current} onPress={() => onPick("")} /> : null}
      {here.length ? <Txt bold>{t.thisHouse(property)}</Txt> : null}
      {here.map((p) => (
        <Tile key={p.name} label={p.name} sub={label(p)} selected={current === p.name} onPress={() => onPick(p.name)} />
      ))}
      {other.length ? <Txt bold>{t.otherProjects}</Txt> : null}
      <View style={styles.grid}>
        {other.map((p) => (
          <Tile key={p.name} label={p.name} selected={current === p.name} style={styles.half} onPress={() => onPick(p.name)} />
        ))}
      </View>
    </Screen>
  );
}

export function NewProject({
  property,
  unit,
  where,
  date,
  onBack,
  onDone,
}: {
  property: string;
  unit: string;
  where: string;
  date: string;
  onBack: () => void;
  onDone: (name: string) => void;
}) {
  const t = useT();
  const c = useColors();
  const [name, setName] = useState("");
  const [details, setDetails] = useState("");
  const { busy, error, run } = useSaver();

  const save = async () => {
    const r = await run((key) => api.addProject(key, { name: name.trim(), property, unit, details: details.trim(), date }));
    if (!r) return;
    if (r.config) setState({ config: r.config });
    play("fanfare");
    onDone(r.project.name);
  };

  return (
    <Screen
      title={t.newProjectTitle}
      sub={t.newProjectWhere(where)}
      mood="count"
      onBack={onBack}
      footer={<BigButton label={busy ? t.saving : t.save} bg={c.honey} fg={c.honeyFg} disabled={busy || name.trim().length < 2} sound={null} onPress={save} />}
    >
      <Txt bold>{t.newProjectName}</Txt>
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder={t.newProjectPlaceholder}
        placeholderTextColor={c.inkSoft}
        maxLength={80}
        autoFocus
        accessibilityLabel={t.newProjectName}
        style={[styles.input, { borderColor: c.ink, backgroundColor: c.surface, color: c.ink }]}
      />
      <Txt bold>{t.newProjectDetails}</Txt>
      <TextInput
        value={details}
        onChangeText={setDetails}
        multiline
        maxLength={300}
        accessibilityLabel={t.newProjectDetails}
        style={[styles.input, { borderColor: c.ink, backgroundColor: c.surface, color: c.ink, minHeight: 100, textAlignVertical: "top" }]}
      />
      <ErrorCard text={error} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  half: { flexGrow: 1, flexBasis: "45%" },
  input: { borderWidth: size.border, borderRadius: 16, padding: 12, fontSize: size.body, fontFamily: fonts.body, minHeight: size.tap + 8 },
});
