import Constants from "expo-constants";
import { useEffect, useState } from "react";
import { BackHandler, StyleSheet, View } from "react-native";
import { api } from "../api";
import { BigButton, Card, Screen, Tile, Txt } from "../components/ui";
import { useT } from "../hooks";
import { getState, setState, signOut, updateSettings, useStore } from "../store";
import { size, useColors } from "../theme";

export function Settings({ onBack }: { onBack: () => void }) {
  const t = useT();
  const c = useColors();
  const settings = useStore((s) => s.settings);
  const session = useStore((s) => s.session)!;
  const config = useStore((s) => s.config);
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  const others = (config?.familyNames ?? []).filter((n) => n !== session.name);

  return (
    <Screen title={t.settings} mood="happy" onBack={onBack}>
      <Txt bold>{t.sounds}</Txt>
      <View style={styles.two}>
        <Tile label={`🔊 ${t.on}`} selected={settings.sound} style={styles.flex} onPress={() => updateSettings({ sound: true })} />
        <Tile label={`🔇 ${t.off}`} selected={!settings.sound} style={styles.flex} onPress={() => updateSettings({ sound: false })} />
      </View>

      {settings.sound ? (
        <>
          <Txt bold>{t.onSilent}</Txt>
          <Txt soft style={{ fontSize: size.small }}>{t.onSilentSub}</Txt>
          <View style={styles.two}>
            <Tile label={t.on} selected={settings.onSilent} style={styles.flex} onPress={() => updateSettings({ onSilent: true })} />
            <Tile label={t.off} selected={!settings.onSilent} style={styles.flex} onPress={() => updateSettings({ onSilent: false })} />
          </View>
          <Txt bold>{t.tapSound}</Txt>
          <Txt soft style={{ fontSize: size.small }}>{t.tapSoundSub}</Txt>
          <View style={styles.two}>
            <Tile label={t.on} selected={settings.tapClick} style={styles.flex} onPress={() => updateSettings({ tapClick: true })} />
            <Tile label={t.off} selected={!settings.tapClick} style={styles.flex} onPress={() => updateSettings({ tapClick: false })} />
          </View>
        </>
      ) : null}

      <Txt bold>{t.language}</Txt>
      <View style={styles.two}>
        <Tile label="English" selected={settings.lang === "en"} style={styles.flex} onPress={() => updateSettings({ lang: "en" })} />
        <Tile label="Español" selected={settings.lang === "es"} style={styles.flex} onPress={() => updateSettings({ lang: "es" })} />
      </View>

      <Txt bold>{t.calmMode}</Txt>
      <View style={styles.two}>
        <Tile label={t.on} selected={settings.calm} style={styles.flex} onPress={() => updateSettings({ calm: true })} />
        <Tile label={t.off} selected={!settings.calm} style={styles.flex} onPress={() => updateSettings({ calm: false })} />
      </View>

      <Txt bold>{t.loggingFor}</Txt>
      <Tile label={t.justMe} sub={session.name} selected={!settings.onBehalfOf} onPress={() => updateSettings({ onBehalfOf: "" })} />
      <View style={styles.two}>
        {others.map((n) => (
          <Tile key={n} label={t.forName(n)} selected={settings.onBehalfOf === n} style={styles.half} onPress={() => updateSettings({ onBehalfOf: n })} />
        ))}
      </View>

      <BigButton
        label={t.refreshLists}
        icon="refresh"
        bg={c.sky}
        fg={c.skyFg}
        height={size.tap + 8}
        onPress={async () => {
          setMsg(t.loading);
          try {
            const r = await api.config(getState().session!.key, true);
            setState({ config: r.config });
            setMsg(t.refreshed);
          } catch {
            setMsg(t.couldNotLoad);
          }
        }}
      />
      {msg ? <Txt soft accessibilityLiveRegion="polite">{msg}</Txt> : null}

      <Card style={{ gap: 10, marginTop: 10 }}>
        <BigButton
          label={confirm ? t.signOutConfirm : t.signOut}
          bg={confirm ? c.out : c.surface}
          fg={confirm ? c.outFg : c.ink}
          height={size.tap}
          onPress={() => (confirm ? signOut() : setConfirm(true))}
        />
        <Txt soft style={{ fontSize: size.small }}>{`${t.version} ${Constants.expoConfig?.version ?? ""}`}</Txt>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  two: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  flex: { flex: 1 },
  half: { flexGrow: 1, flexBasis: "45%" },
});
