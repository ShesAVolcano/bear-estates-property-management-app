// Add a project from Home: which house, which unit (only when there is more than one), then the
// project's name and notes. It goes on To-Do & Repairs and the house's History, like from Money Out.
import { useEffect, useState } from "react";
import { BackHandler, StyleSheet, View } from "react-native";
import { Screen, Tile } from "../components/ui";
import { isoDate } from "../format";
import { useT } from "../hooks";
import { byUse, useStore } from "../store";
import { houseColors, houseColorsFg, useColors } from "../theme";
import type { AppConfig } from "../types";
import { NewProject } from "./Extras";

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
});
