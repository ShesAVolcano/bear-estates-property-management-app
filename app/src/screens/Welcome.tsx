// First open: type the family code, then pick your name. No Google login, no passwords.
// The names only appear after the right code, so strangers can't see who is in the family.
import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { api, ApiError } from "../api";
import { Bear } from "../components/Bear";
import { BigButton, Card, Screen, Tile, Txt } from "../components/ui";
import { useT } from "../hooks";
import { play } from "../sounds";
import { setState, updateSettings, useStore } from "../store";
import { fonts, size, useColors } from "../theme";

export function Welcome() {
  const t = useT();
  const c = useColors();
  const lang = useStore((s) => s.settings.lang);
  const [names, setNames] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const fail = (e: unknown) => {
    play("oops");
    const codeName = e instanceof ApiError ? e.code : "";
    setError(codeName === "wrong_code" ? t.wrongCode : codeName === "too_many_tries" ? t.tooManyTries : t.noInternetJoin);
  };

  const checkCode = async () => {
    setBusy(true);
    setError("");
    try {
      setNames((await api.family(code)).names);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const join = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await api.join(code, name);
      const cfg = await api.config(r.key);
      play("welcome");
      setState({ session: { name: r.name, key: r.key }, config: cfg.config });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const haveNames = names.length > 0;
  return (
    <Screen
      title={t.welcomeTitle}
      sub={t.welcomeSub}
      mood="wave"
      bear={false}
      footer={
        haveNames ? (
          <BigButton label={busy ? t.loading : t.letsGo} bg={c.honey} fg={c.honeyFg} disabled={busy || !name} onPress={join} />
        ) : (
          <BigButton label={busy ? t.loading : t.next} bg={c.honey} fg={c.honeyFg} disabled={busy || code.length < 4} onPress={checkCode} />
        )
      }
    >
      <View style={{ alignItems: "center" }}>
        <Bear mood="wave" size={150} bob />
      </View>
      <View style={styles.row}>
        <Tile label="English" selected={lang === "en"} style={styles.flex} onPress={() => updateSettings({ lang: "en" })} />
        <Tile label="Español" selected={lang === "es"} style={styles.flex} onPress={() => updateSettings({ lang: "es" })} />
      </View>
      <Txt bold>{t.familyCode}</Txt>
      <Txt soft style={{ fontSize: size.small }}>{t.familyCodeHint}</Txt>
      <TextInput
        value={code}
        onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 8))}
        keyboardType="number-pad"
        secureTextEntry
        accessibilityLabel={t.familyCode}
        editable={!haveNames}
        onSubmitEditing={() => code.length >= 4 && !haveNames && void checkCode()}
        style={[styles.code, { borderColor: c.ink, backgroundColor: c.surface, color: c.ink }]}
      />
      {haveNames ? (
        <>
          <Txt bold>{t.whoAreYou}</Txt>
          <View style={styles.row}>
            {names.map((n) => (
              <Tile key={n} label={n} selected={name === n} style={styles.half} onPress={() => setName(n)} />
            ))}
          </View>
        </>
      ) : null}
      {error ? (
        <Card style={{ backgroundColor: c.honey }}>
          <Txt bold accessibilityLiveRegion="assertive" style={{ color: c.honeyFg }}>{error}</Txt>
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  flex: { flex: 1 },
  half: { flexGrow: 1, flexBasis: "45%" },
  code: { borderWidth: size.border, borderRadius: 18, minHeight: 76, fontSize: 40, letterSpacing: 16, textAlign: "center", fontFamily: fonts.displayBold },
});
