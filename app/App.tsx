// Deep imports so only the four weights we use are bundled.
import { AtkinsonHyperlegible_400Regular } from "@expo-google-fonts/atkinson-hyperlegible/400Regular";
import { AtkinsonHyperlegible_700Bold } from "@expo-google-fonts/atkinson-hyperlegible/700Bold";
import { PlayfairDisplay_700Bold } from "@expo-google-fonts/playfair-display/700Bold";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { api, ApiError } from "./src/api";
import { AddDoc, type DocPreset } from "./src/screens/AddDoc";
import { Done } from "./src/screens/Done";
import { House } from "./src/screens/House";
import { AddProject, ProjectsList } from "./src/screens/Projects";
import { Reports } from "./src/screens/Reports";
import { Monthly } from "./src/screens/Monthly";
import { Entries } from "./src/screens/Entries";
import { Flow } from "./src/screens/Flow";
import { Home } from "./src/screens/Home";
import { Scan, type ScanPrefill } from "./src/screens/Scan";
import { Settings } from "./src/screens/Settings";
import { Welcome } from "./src/screens/Welcome";
import { startPwa } from "./src/pwa";
import { initSounds } from "./src/sounds";
import { loadState, setState, signOut, useStore } from "./src/store";
import { startSync } from "./src/sync";
import { useColors } from "./src/theme";
import type { Direction } from "./src/types";

type Route =
  | { name: "home" }
  | { name: "flow"; direction: Direction; key: number; prefill?: ScanPrefill }
  | { name: "scan"; photoUri: string; id: string; key: number }
  | { name: "done"; id: string; direction: Direction }
  | { name: "entries" }
  | { name: "settings" }
  | { name: "addDoc"; preset: DocPreset; from: string; key: number }
  | { name: "house"; property: string }
  | { name: "reports"; property: string; from: string; project?: string; toProjects?: boolean }
  | { name: "addProject" }
  | { name: "projects" }
  | { name: "monthly" };

export default function App() {
  const c = useColors();
  const [fontsLoaded] = useFonts({ PlayfairDisplay_700Bold, AtkinsonHyperlegible_400Regular, AtkinsonHyperlegible_700Bold });
  const ready = useStore((s) => s.ready);
  const session = useStore((s) => s.session);
  const hasConfig = useStore((s) => !!s.config);
  const [route, setRoute] = useState<Route>({ name: "home" });

  useEffect(() => {
    void initSounds();
    startPwa();
    void loadState();
  }, []);

  // Once signed in: start the sender and refresh the houses and categories from the sheet.
  useEffect(() => {
    if (!session) return;
    const stop = startSync();
    api
      .config(session.key)
      .then((r) => setState({ config: r.config }))
      .catch((e) => {
        // A sign-in that expired or was signed out: ask for the family code again.
        if (e instanceof ApiError && e.code === "signed_out") signOut();
      });
    return stop;
  }, [session]);

  const goHome = useCallback(() => setRoute({ name: "home" }), []);

  if (!fontsLoaded || !ready) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg }}>
        <ActivityIndicator size="large" color={c.grape} />
      </View>
    );
  }

  let screen;
  if (!session || !hasConfig) {
    screen = <Welcome />;
  } else if (route.name === "flow") {
    screen = (
      <Flow
        key={route.key}
        direction={route.direction}
        prefill={route.prefill}
        onExit={goHome}
        onSaved={(id) => setRoute({ name: "done", id, direction: route.direction })}
      />
    );
  } else if (route.name === "scan") {
    screen = (
      <Scan
        key={route.key}
        id={route.id}
        photoUri={route.photoUri}
        onExit={goHome}
        onReady={(direction, prefill) => setRoute({ name: "flow", direction, prefill, key: Date.now() })}
      />
    );
  } else if (route.name === "done") {
    screen = (
      <Done id={route.id} onHome={goHome} onAnother={() => setRoute({ name: "flow", direction: route.direction, key: Date.now() })} />
    );
  } else if (route.name === "entries") {
    screen = <Entries onBack={goHome} />;
  } else if (route.name === "addDoc") {
    const backTo = (): Route => (route.from ? { name: "house", property: route.from } : { name: "home" });
    screen = (
      <AddDoc
        key={route.key}
        preset={route.preset}
        onExit={() => setRoute(backTo())}
        onSaved={(property) => setRoute({ name: "house", property })}
      />
    );
  } else if (route.name === "house") {
    screen = (
      <House
        property={route.property}
        onBack={goHome}
        onAdd={(preset) => setRoute({ name: "addDoc", preset, from: route.property, key: Date.now() })}
        onReport={() => setRoute({ name: "reports", property: route.property, from: route.property })}
      />
    );
  } else if (route.name === "reports") {
    screen = (
      <Reports
        initialProperty={route.property}
        initialProject={route.project}
        onBack={() => setRoute(route.toProjects ? { name: "projects" } : route.from ? { name: "house", property: route.from } : { name: "home" })}
      />
    );
  } else if (route.name === "addProject") {
    screen = <AddProject onExit={() => setRoute({ name: "projects" })} onDone={() => setRoute({ name: "projects" })} />;
  } else if (route.name === "projects") {
    screen = (
      <ProjectsList
        onBack={goHome}
        onAdd={() => setRoute({ name: "addProject" })}
        onReport={(project) => setRoute({ name: "reports", property: "", from: "", project, toProjects: true })}
      />
    );
  } else if (route.name === "monthly") {
    screen = <Monthly onBack={goHome} />;
  } else if (route.name === "settings") {
    screen = <Settings onBack={goHome} />;
  } else {
    screen = (
      <Home
        onStart={(direction) => setRoute({ name: "flow", direction, key: Date.now() })}
        onScan={(photoUri, id) => setRoute({ name: "scan", photoUri, id, key: Date.now() })}
        onEntries={() => setRoute({ name: "entries" })}
        onSettings={() => setRoute({ name: "settings" })}
        onAddDoc={() => setRoute({ name: "addDoc", preset: {}, from: "", key: Date.now() })}
        onHouse={(property) => setRoute({ name: "house", property })}
        onReports={() => setRoute({ name: "reports", property: "", from: "" })}
        onProjects={() => setRoute({ name: "projects" })}
        onMonthly={() => setRoute({ name: "monthly" })}
      />
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      {screen}
    </SafeAreaProvider>
  );
}
