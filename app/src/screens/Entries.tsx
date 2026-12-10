// "My recent entries": what is on this phone (with its send status) plus the last rows in the sheet.
import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { api, ApiError, safeLink, type SheetEntry } from "../api";
import { BigButton, Card, Icon, Screen, Txt } from "../components/ui";
import { money, niceDate } from "../format";
import { useT } from "../hooks";
import { deletePhoto } from "../photos";
import { removeOutbox, upsertOutbox, useStore } from "../store";
import { syncNowForced } from "../sync";
import { tap } from "../sounds";
import { EditEntry, entryCheck } from "./EditEntry";
import { fonts, size, useColors } from "../theme";

export function Entries({ onBack }: { onBack: () => void }) {
  const t = useT();
  const c = useColors();
  const session = useStore((s) => s.session)!;
  const lang = useStore((s) => s.settings.lang);
  const outbox = useStore((s) => s.outbox);
  const [sheet, setSheet] = useState<SheetEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [editing, setEditing] = useState<SheetEntry | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const editingRef = useRef(editing);
  editingRef.current = editing;

  const load = useCallback(() => {
    api
      .mine(session.key)
      .then((r) => {
        setSheet(r.entries);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, [session.key]);

  useEffect(() => {
    load();
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (editingRef.current) setEditing(null);
      else onBack();
      return true;
    });
    return () => sub.remove();
  }, [load, onBack]);

  async function remove(e: SheetEntry) {
    setBusy(true);
    try {
      await api.deleteEntry(session.key, e.row, entryCheck(e));
      setNote(t.entryDeleted);
    } catch (err) {
      setNote(err instanceof ApiError && (err.code === "changed" || err.code === "not_yours") ? t.entryChanged : t.entryNotSaved);
    } finally {
      setBusy(false);
      setConfirming(null);
      setOpen(null);
      load();
    }
  }

  if (editing) {
    return (
      <EditEntry
        entry={editing}
        onCancel={() => setEditing(null)}
        onDone={(msg, refresh) => {
          setEditing(null);
          setOpen(null);
          setNote(msg);
          if (refresh) load();
        }}
      />
    );
  }

  const unsent = outbox.filter((x) => x.status !== "sent");

  return (
    <Screen title={t.myEntriesTitle} mood="read" onBack={onBack}>
      {unsent.map((x) => {
        const isIn = x.entry.direction === "In";
        const problem = x.status === "problem";
        return (
          <Card key={x.entry.id} style={{ gap: 8, backgroundColor: problem ? c.honey : c.surface }}>
            <Row
              isIn={isIn}
              title={`${x.entry.category} · ${x.entry.property}`}
              sub={`${niceDate(x.entry.date, lang)} · ${problem ? t.problemBadge : t.waitingBadge}`}
              amount={money(x.entry.amount, x.entry.currency, lang)}
              ink={problem ? c.honeyFg : c.ink}
            />
            {problem ? (
              <>
                {x.problem ? <Txt style={{ color: c.honeyFg, fontSize: size.small }}>{x.problem}</Txt> : null}
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <BigButton
                    label={t.sendNow}
                    icon="refresh"
                    bg={c.surface}
                    fg={c.ink}
                    height={size.tap}
                    style={{ flex: 1, width: undefined }}
                    onPress={() => {
                      upsertOutbox({ ...x, status: "waiting", sendAfter: 0, problem: undefined });
                      void syncNowForced();
                    }}
                  />
                  <BigButton
                    label={t.remove}
                    icon="trash"
                    bg={c.surface}
                    fg={c.ink}
                    height={size.tap}
                    style={{ flex: 1, width: undefined }}
                    onPress={() => {
                      deletePhoto(x.entry.photoUri);
                      removeOutbox(x.entry.id);
                    }}
                  />
                </View>
              </>
            ) : null}
          </Card>
        );
      })}

      {note ? <Card style={{ backgroundColor: c.surface }}><Txt>{note}</Txt></Card> : null}
      <Txt bold>{t.fromSheet}</Txt>
      {sheet && sheet.length ? <Txt soft style={{ fontSize: size.small }}>{t.tapToChange}</Txt> : null}
      {failed ? <Txt soft>{t.couldNotLoad}</Txt> : null}
      {!sheet && !failed ? <Txt soft>{t.loading}</Txt> : null}
      <Card style={{ padding: 0 }}>
        {(sheet ?? (failed ? outbox.filter((x) => x.status === "sent").map(localToSheet) : [])).map((e, i) => {
          const canChange = !!sheet && e.row > 0;
          const isOpen = canChange && open === e.row;
          return (
          <View key={`${e.row}-${i}`} style={{ borderTopWidth: i ? 2 : 0, borderTopColor: c.line, padding: 12, backgroundColor: isOpen ? c.bg : undefined }}>
            <Pressable
              disabled={!canChange}
              accessibilityRole={canChange ? "button" : undefined}
              accessibilityState={{ expanded: isOpen }}
              onPressIn={canChange ? tap : undefined}
              onPress={() => {
                setConfirming(null);
                setOpen(isOpen ? null : e.row);
              }}
            >
            <Row
              isIn={e.direction === "In"}
              title={`${e.category} · ${e.property}`}
              sub={[typeof e.date === "string" ? niceDate(e.date, lang) : "", e.unit, e.paymentMethod].filter(Boolean).join(" · ")}
              amount={money(Number(e.amount) || 0, e.currency || "USD", lang)}
              ink={c.ink}
            />
            {e.receiptLink ? (
              <Text
                accessibilityRole="link"
                onPress={() => { const u = safeLink(e.receiptLink); if (u) void Linking.openURL(u); }}
                style={{ fontFamily: fonts.bodyBold, color: c.sky, fontSize: size.small, marginTop: 4, paddingVertical: 8 }}
              >
                📎 {t.receipt}
              </Text>
            ) : null}
            </Pressable>
            {isOpen && confirming !== e.row ? (
              <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
                <BigButton label={t.edit} icon="edit" bg={c.surface} fg={c.ink} height={size.tap} style={{ flex: 1, width: undefined }} onPress={() => setEditing(e)} />
                <BigButton label={t.deleteEntry} icon="trash" bg={c.surface} fg={c.ink} height={size.tap} style={{ flex: 1, width: undefined }} onPress={() => setConfirming(e.row)} />
              </View>
            ) : null}
            {isOpen && confirming === e.row ? (
              <View style={{ gap: 8, marginTop: 10 }}>
                <Txt bold>{t.confirmDelete}</Txt>
                <Txt soft style={{ fontSize: size.small }}>{t.confirmDeleteSub}</Txt>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <BigButton label={t.yesDelete} icon="trash" bg={c.out} fg={c.outFg} height={size.tap} disabled={busy} style={{ flex: 1, width: undefined }} onPress={() => void remove(e)} />
                  <BigButton label={t.keepIt} bg={c.surface} fg={c.ink} height={size.tap} style={{ flex: 1, width: undefined }} onPress={() => setConfirming(null)} />
                </View>
              </View>
            ) : null}
          </View>
          );
        })}
      </Card>
    </Screen>
  );
}

function localToSheet(x: { entry: { date: string; property: string; unit: string; direction: string; category: string; amount: number; currency: string; paymentMethod: string; receiptLink: string }; row?: number }): SheetEntry {
  return { row: x.row ?? 0, ...x.entry };
}

function Row({ isIn, title, sub, amount, ink }: { isIn: boolean; title: string; sub: string; amount: string; ink: string }) {
  const c = useColors();
  return (
    <View style={styles.row}>
      <View style={[styles.badge, { backgroundColor: isIn ? c.in : c.out }]}>
        <Icon name={isIn ? "up" : "down"} color={isIn ? c.inFg : c.outFg} size={22} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt bold style={{ fontSize: size.small + 1, color: ink }}>{title}</Txt>
        <Txt style={{ fontSize: size.small - 1, color: ink }}>{sub}</Txt>
      </View>
      <Text style={{ fontFamily: fonts.displayBold, fontSize: size.body, color: ink }}>
        {isIn ? "+" : "−"}
        {amount}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  badge: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
});
