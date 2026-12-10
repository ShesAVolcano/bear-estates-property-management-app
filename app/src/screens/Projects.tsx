// Add a project from Home: which house, which unit (only when there is more than one), then the
// project's name and notes. It goes on To-Do & Repairs and the house's History, like from Money Out.
import { useCallback, useEffect, useState } from "react";
import { BackHandler, StyleSheet, TextInput, View } from "react-native";
import { api, type ProjectInfo } from "../api";
import { BigButton, Card, Screen, Tile, Txt } from "../components/ui";
import { isoDate, money } from "../format";
import { useT } from "../hooks";
import type { Strings } from "../i18n";
import { play } from "../sounds";
import { byUse, setState, useStore } from "../store";
import { fonts, houseColors, houseColorsFg, size, useColors } from "../theme";
import type { AppConfig } from "../types";
import { ErrorCard, NewProject, useSaver } from "./Extras";

export function AddProject({ onExit, onDone }: { onExit: () => void; onDone: (project: string) => void }) {
  const t = useT();
  const c = useColors();
  const config = useStore((s) => s.config) as AppConfig;
  const [property, setProperty] = useState("");
  const [unit, setUnit] = useState<string | null>(null);
  const house = config.properties.find((p) => p.name === property);

  const back = () => {
    if (unit !== null && house && house.units.length > 1) return setUnit(null);
    if (property) return (setProperty(""), setUnit(null));
    onExit();
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => (back(), true));
    return () => sub.remove();
  });

  if (!house) {
    const colors = houseColors(c);
    const colorsFg = houseColorsFg(c);
    return (
      <Screen title={t.projectWhichHouse} sub={t.projects} mood="happy" onBack={back}>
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
              style={styles.half}
              onPress={() => {
                setProperty(p.name);
                // One-unit houses fill the unit in by themselves; houses with no unit rows use the whole property.
                setUnit(p.units.length === 1 ? p.units[0].name : p.units.length === 0 ? config.sharedUnitLabel : null);
              }}
            />
          );
          })}
        </View>
      </Screen>
    );
  }

  if (unit === null) {
    return (
      <Screen title={t.whichUnit} sub={house.name} mood="happy" onBack={back}>
        {house.units.map((u) => (
          <Tile key={u.name} label={u.name} sub={u.tenant || undefined} onPress={() => setUnit(u.name)} />
        ))}
        <Tile label={t.wholeProperty} onPress={() => setUnit(config.sharedUnitLabel)} />
      </Screen>
    );
  }

  const where = [house.name, unit && unit !== config.sharedUnitLabel ? unit : ""].filter(Boolean).join(" · ");
  return <NewProject property={house.name} unit={unit} where={where} date={isoDate()} onBack={back} onDone={onDone} />;
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  half: { flexGrow: 1, flexBasis: "45%" },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 },
  input: { borderWidth: size.border, borderRadius: 16, padding: 12, fontSize: size.body, fontFamily: fonts.body, minHeight: size.tap + 8 },
});

const isDone = (status: string) => /done|complete|finish|closed|cancel|termin|listo|cerrad/i.test(status);

/** Every project at a glance: house, status and money so far, with a way to change each one. */
export function ProjectsList({ onBack, onAdd, onReport }: { onBack: () => void; onAdd: () => void; onReport: (project: string) => void }) {
  const t = useT();
  const c = useColors();
  const session = useStore((s) => s.session)!;
  const lang = useStore((s) => s.settings.lang);
  const [projects, setProjects] = useState<ProjectInfo[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const load = useCallback(() => {
    setFailed(false);
    api
      .projects(session.key)
      .then((r) => setProjects(r.projects))
      .catch(() => setFailed(true));
  }, [session.key]);
  useEffect(load, [load]);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => (editing ? setEditing(null) : onBack(), true));
    return () => sub.remove();
  }, [onBack, editing]);

  const open = (projects ?? []).filter((p) => p.listed && !isDone(p.status));
  const done = (projects ?? []).filter((p) => p.listed && isDone(p.status));
  const other = (projects ?? []).filter((p) => !p.listed);
  const houses = [...new Set(open.map((p) => p.property))];

  const card = (p: ProjectInfo) =>
    editing === p.name ? (
      <ProjectEditor
        key={p.name}
        project={p}
        onCancel={() => setEditing(null)}
        onSaved={(list) => {
          setProjects(list);
          setEditing(null);
          setNote(t.projectSaved);
        }}
      />
    ) : (
      <Card key={p.name} style={{ gap: 6 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 10, alignItems: "flex-start" }}>
          <Txt bold style={{ flex: 1 }}>{p.name}</Txt>
          {p.status ? (
            <View style={[styles.chip, { backgroundColor: isDone(p.status) ? c.surface : c.sky, borderColor: c.ink }]}>
              <Txt style={{ fontSize: size.small, color: isDone(p.status) ? c.ink : c.skyFg }}>{statusLabel(t, p.status)}</Txt>
            </View>
          ) : null}
        </View>
        {(p.listed && isDone(p.status) ? [p.property, p.unit] : [p.unit]).filter(Boolean).length ? <Txt soft style={{ fontSize: size.small }}>{(isDone(p.status) ? [p.property, p.unit] : [p.unit]).filter(Boolean).join(" · ")}</Txt> : null}
        <Txt style={{ fontSize: size.small }}>
          {p.totals.length
            ? [
                ...p.totals.flatMap((x) => [x.out ? t.projectSpent(money(x.out, x.currency, lang)) : "", x.in ? t.projectIn(money(x.in, x.currency, lang)) : ""]),
                t.projectEntries(p.entries),
              ]
                .filter(Boolean)
                .join(" · ")
            : t.projectNoMoney}
        </Txt>
        {p.notes ? <Txt soft style={{ fontSize: size.small }}>{p.notes}</Txt> : null}
        <View style={{ flexDirection: "row", gap: 10 }}>
          <BigButton label={t.changeProject} bg={c.surface} fg={c.ink} height={size.tap} style={{ flex: 1, width: undefined }} onPress={() => (setNote(""), setEditing(p.name))} />
          <BigButton label={t.seeReport} icon="print" bg={c.surface} fg={c.ink} height={size.tap} style={{ flex: 1, width: undefined }} onPress={() => onReport(p.name)} />
        </View>
      </Card>
    );

  return (
    <Screen title={t.projects} sub={t.projectsHint} mood="read" onBack={editing ? () => setEditing(null) : onBack}>
      <BigButton label={`+ ${t.addProject}`} bg={c.grape} fg={c.grapeFg} height={size.tap + 8} onPress={onAdd} />
      {note ? <Txt bold accessibilityLiveRegion="polite">{note}</Txt> : null}
      {!projects ? (
        <Card>
          <Txt soft>{failed ? t.needInternet : t.loading}</Txt>
        </Card>
      ) : !projects.length ? (
        <Card>
          <Txt soft>{t.noProjects}</Txt>
        </Card>
      ) : null}
      {houses.map((h) => (
        <View key={h} style={{ gap: 10 }}>
          <Txt bold style={{ fontSize: size.body + 2 }}>{h || t.anyHouse}</Txt>
          {open.filter((p) => p.property === h).map(card)}
        </View>
      ))}
      {done.length ? <Txt bold style={{ fontSize: size.body + 2 }}>{t.projectDoneGroup}</Txt> : null}
      {done.map(card)}
      {other.length ? <Txt bold style={{ fontSize: size.body + 2 }}>{t.projectOther}</Txt> : null}
      {other.map(card)}
    </Screen>
  );
}

function statusLabel(t: Strings, status: string): string {
  const i = PROJECT_STATUSES.findIndex((s) => s.toLowerCase() === status.toLowerCase());
  return i >= 0 ? t.projectStatusLabels[i] : status;
}
/** What the sheet's To-Do & Repairs Status column holds (kept in English, like the rest of the sheet). */
const PROJECT_STATUSES = ["Planned", "In progress", "On hold", "Done"];

function ProjectEditor({ project, onCancel, onSaved }: { project: ProjectInfo; onCancel: () => void; onSaved: (list: ProjectInfo[]) => void }) {
  const t = useT();
  const c = useColors();
  const [name, setName] = useState(project.name);
  const [status, setStatus] = useState(project.status);
  const [notes, setNotes] = useState(project.notes);
  const { busy, error, run } = useSaver();
  const changed = name.trim() !== project.name || status !== project.status || notes.trim() !== project.notes;

  const save = async () => {
    const r = await run((key) =>
      api.changeProject(key, {
        name: project.name,
        ...(name.trim() !== project.name ? { newName: name.trim() } : {}),
        ...(project.listed && status !== project.status ? { status } : {}),
        ...(project.listed && notes.trim() !== project.notes ? { notes: notes.trim() } : {}),
      }),
    );
    if (!r) return;
    if (r.config) setState({ config: r.config });
    play("page");
    onSaved(r.projects);
  };

  return (
    <Card style={{ gap: 10 }}>
      <Txt bold>{t.projectName}</Txt>
      <TextInput
        value={name}
        onChangeText={setName}
        maxLength={80}
        accessibilityLabel={t.projectName}
        style={[styles.input, { borderColor: c.ink, backgroundColor: c.surface, color: c.ink }]}
      />
      {name.trim() !== project.name && project.entries ? <Txt soft style={{ fontSize: size.small }}>{t.projectRenameNote}</Txt> : null}
      {project.listed ? (
        <>
          <Txt bold>{t.projectStatus}</Txt>
          <View style={styles.grid}>
            {[...PROJECT_STATUSES, ...(status && !PROJECT_STATUSES.some((s) => s.toLowerCase() === project.status.toLowerCase()) ? [project.status] : [])].map((s) => (
              <Tile key={s} label={statusLabel(t, s)} selected={status.toLowerCase() === s.toLowerCase()} style={styles.half} onPress={() => setStatus(s)} />
            ))}
          </View>
          <Txt bold>{t.projectNotes}</Txt>
          <TextInput
            value={notes}
            onChangeText={setNotes}
            multiline
            maxLength={500}
            accessibilityLabel={t.projectNotes}
            style={[styles.input, { borderColor: c.ink, backgroundColor: c.surface, color: c.ink, minHeight: 90, textAlignVertical: "top" }]}
          />
        </>
      ) : null}
      <ErrorCard text={error} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <BigButton
          label={busy ? t.saving : t.save}
          bg={c.honey}
          fg={c.honeyFg}
          height={size.tap}
          disabled={busy || !changed || name.trim().length < 2}
          sound={null}
          style={{ flex: 1, width: undefined }}
          onPress={() => void save()}
        />
        <BigButton label={t.cancel} bg={c.surface} fg={c.ink} height={size.tap} style={{ flex: 1, width: undefined }} onPress={onCancel} />
      </View>
    </Card>
  );
}
