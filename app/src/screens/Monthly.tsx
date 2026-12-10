// "Monthly entries": what the helper adds to the sheet by itself each month, with a way to stop one.
import { useCallback, useEffect, useState } from "react";
import { BackHandler, View } from "react-native";
import { api, type MonthlyRule } from "../api";
import { BigButton, Card, Screen, Txt } from "../components/ui";
import { money } from "../format";
import { useT } from "../hooks";
import { play } from "../sounds";
import { useStore } from "../store";
import { size, useColors } from "../theme";

export function Monthly({ onBack }: { onBack: () => void }) {
  const t = useT();
  const c = useColors();
  const session = useStore((s) => s.session)!;
  const lang = useStore((s) => s.settings.lang);
  const [rules, setRules] = useState<MonthlyRule[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const load = useCallback(() => {
    setFailed(false);
    api
      .monthly(session.key)
      .then((r) => setRules(r.rules))
      .catch(() => setFailed(true));
  }, [session.key]);

  useEffect(load, [load]);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  async function stop(id: string) {
    setBusy(true);
    try {
      await api.stopMonthly(session.key, id);
      play("page");
      setNote(t.stopped);
      setConfirming(null);
      load();
    } catch {
      setNote(t.needInternet);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen title={t.monthlyTitle} sub={t.monthlyHint} mood="read" onBack={onBack}>
      {note ? <Txt bold accessibilityLiveRegion="polite">{note}</Txt> : null}
      {!rules ? (
        <Card>
          <Txt soft>{failed ? t.needInternet : t.loading}</Txt>
        </Card>
      ) : !rules.length ? (
        <Card>
          <Txt soft>{t.monthlyNone}</Txt>
        </Card>
      ) : (
        rules.map((r) => (
          <Card key={r.id} style={{ gap: 6 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 10 }}>
              <Txt bold style={{ flex: 1 }}>{`${r.category} · ${[r.property, r.unit].filter(Boolean).join(", ")}`}</Txt>
              <Txt bold style={{ color: r.direction === "In" ? c.in : c.out }}>
                {`${r.direction === "In" ? "+" : "−"}${money(r.amount, r.currency, lang)}`}
              </Txt>
            </View>
            <Txt soft style={{ fontSize: size.small }}>
              {[t.monthlyEvery(r.day), r.project, r.whatFor].filter(Boolean).join(" · ")}
            </Txt>
            {confirming === r.id ? (
              <View style={{ gap: 8 }}>
                <Txt bold>{t.confirmStop}</Txt>
                <Txt soft style={{ fontSize: size.small }}>{t.confirmStopSub}</Txt>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <BigButton label={t.yesStop} bg={c.out} fg={c.outFg} height={size.tap} disabled={busy} style={{ flex: 1, width: undefined }} onPress={() => void stop(r.id)} />
                  <BigButton label={t.keepIt} bg={c.surface} fg={c.ink} height={size.tap} style={{ flex: 1, width: undefined }} onPress={() => setConfirming(null)} />
                </View>
              </View>
            ) : (
              <BigButton label={t.stopMonthly} bg={c.surface} fg={c.ink} height={size.tap} onPress={() => setConfirming(r.id)} />
            )}
          </Card>
        ))
      )}
    </Screen>
  );
}
