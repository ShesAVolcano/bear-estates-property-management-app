import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScrollView } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { Bear } from "../components/Bear";
import { BigButton, Card, GoldRule, Icon, Sheet, Title, Txt } from "../components/ui";
import { money } from "../format";
import { useT } from "../hooks";
import { byUse, useStore } from "../store";
import { applyUpdate, useUpdateReady } from "../pwa";
import { randomUUID } from "expo-crypto";
import { getReceiptPhoto } from "../photos";
import { play } from "../sounds";
import { syncNowForced } from "../sync";
import { fonts, houseColors, houseColorsFg, size, useColors } from "../theme";
import type { Direction } from "../types";

export function Home({
  onStart,
  onScan,
  onEntries,
  onSettings,
  onAddDoc,
  onHouse,
  onReports,
  onProjects,
  onMonthly,
}: {
  onStart: (d: Direction) => void;
  /** A receipt photo was taken or chosen: Bair Bear reads it next. */
  onScan: (photoUri: string, id: string) => void;
  onEntries: () => void;
  onSettings: () => void;
  onAddDoc: () => void;
  onHouse: (property: string) => void;
  onReports: () => void;
  onProjects: () => void;
  onMonthly: () => void;
}) {
  const t = useT();
  const c = useColors();
  const session = useStore((s) => s.session)!;
  const config = useStore((s) => s.config);
  const outbox = useStore((s) => s.outbox);
  const settings = useStore((s) => s.settings);
  const syncing = useStore((s) => s.syncing);
  const waiting = outbox.filter((x) => x.status !== "sent").length;
  const recent = outbox.slice(0, 3);
  const colors = houseColors(c);
  const colorsFg = houseColorsFg(c);
  const updateReady = useUpdateReady();
  const [moreOpen, setMoreOpen] = useState(false);
  const [snapOpen, setSnapOpen] = useState(false);
  // The picker opens straight from the tap (browsers only allow that), then Bear reads the photo.
  const snap = (source: "camera" | "library") => async () => {
    setSnapOpen(false);
    const id = randomUUID();
    const uri = await getReceiptPhoto(source, id);
    if (!uri) return;
    play("snap");
    onScan(uri, id);
  };
  // Close the drawer first, then open the screen, so Back returns to a tidy Home.
  const fromMore = (fn: () => void) => () => {
    setMoreOpen(false);
    fn();
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.header}>
          <GlintCrest />
          <View style={{ flex: 1 }}>
            <Title>{t.hello(session.name)}</Title>
            <Txt soft style={{ fontSize: size.small }}>
              {settings.onBehalfOf ? `${t.forName(settings.onBehalfOf)} · ` : ""}
              {t.whatHappened}
            </Txt>
          </View>
        </View>

        {updateReady ? (
          <Card style={{ backgroundColor: c.honey, gap: 8 }}>
            <Txt bold style={{ color: c.honeyFg }}>{t.newVersion}</Txt>
            <BigButton label={t.updateNow} icon="refresh" bg={c.surface} fg={c.ink} height={size.tap} onPress={applyUpdate} />
          </Card>
        ) : null}

        <GoldRule />
        <BigButton label={t.moneyIn} icon="up" bg={c.in} fg={c.inFg} onPress={() => onStart("In")} />
        <BigButton label={t.moneyOut} icon="down" bg={c.out} fg={c.outFg} onPress={() => onStart("Out")} />
        <BigButton label={t.snapReceipt} sub={t.snapReceiptSub} icon="camera" bg={c.sky} fg={c.skyFg} onPress={() => setSnapOpen(true)} />

        <Sheet open={snapOpen} title={t.snapTitle} onClose={() => setSnapOpen(false)}>
          <BigButton label={t.snapTake} icon="camera" bg={c.sky} fg={c.skyFg} height={size.tap + 16} sound={null} onPress={snap("camera")} />
          <BigButton label={t.snapChoose} sub={t.snapChooseSub} icon="image" bg={c.surface} fg={c.ink} height={size.tap + 16} onPress={snap("library")} />
        </Sheet>
        <BigButton label={t.more} sub={t.moreSub} icon="list" bg={c.surface} fg={c.ink} height={size.tap + 12} onPress={() => setMoreOpen(true)} />

        <Sheet open={moreOpen} title={t.moreTitle} onClose={() => setMoreOpen(false)}>
          <BigButton label={t.addDocument} sub={t.addDocumentSub} icon="camera" bg={c.honey} fg={c.honeyFg} height={size.tap + 8} onPress={fromMore(onAddDoc)} />
          <BigButton label={t.projects} sub={t.projectsSub} icon="gear" bg={c.surface} fg={c.ink} height={size.tap + 8} onPress={fromMore(onProjects)} />
          <BigButton label={t.myEntries} icon="list" bg={c.sky} fg={c.skyFg} height={size.tap + 4} onPress={fromMore(onEntries)} />
          <BigButton label={t.monthlyTitle} sub={t.monthlyMenuSub} icon="list" bg={c.surface} fg={c.ink} height={size.tap + 8} onPress={fromMore(onMonthly)} />
          <BigButton label={t.reports} sub={t.reportsSub2} icon="print" bg={c.surface} fg={c.ink} height={size.tap + 8} onPress={fromMore(onReports)} />
          <BigButton label={t.settings} icon="gear" bg={c.surface} fg={c.ink} height={size.tap + 4} onPress={fromMore(onSettings)} />
        </Sheet>

        {waiting > 0 ? (
          <Card style={{ backgroundColor: c.honey, gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Bear mood="sleep" size={48} />
              <Txt bold style={{ color: c.honeyFg, flex: 1 }}>{t.waiting(waiting)}</Txt>
            </View>
            <BigButton label={syncing ? t.loading : t.sendNow} icon="refresh" bg={c.surface} fg={c.ink} height={size.tap} disabled={syncing} onPress={() => void syncNowForced()} />
          </Card>
        ) : (
          <View style={styles.sync} accessible accessibilityLabel={t.allSent}>
            <View style={[styles.dot, { backgroundColor: c.in }]} />
            <Txt soft style={{ fontSize: size.small }}>{t.allSent}</Txt>
          </View>
        )}

        {config ? (
          <>
            <GoldRule />
            <Txt bold>{t.houses}</Txt>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingBottom: 4 }}>
              {byUse(config.properties, "property", (p) => p.name).map((p) => {
            const i = config.properties.indexOf(p);
            return (
                <Pressable
                  key={p.name}
                  accessibilityRole="button"
                  accessibilityLabel={`${p.name}. ${t.units(p.units.length)}. ${p.currency}`}
                  onPress={() => onHouse(p.name)}
                  style={[styles.house, { backgroundColor: c.surface, borderColor: c.honey }]}
                >
                  <View style={[styles.seal, { backgroundColor: colors[i % colors.length], borderColor: c.honey }]}>
                    <View style={[styles.sealInner, { borderColor: c.honey }]}>
                      <Text style={{ fontFamily: fonts.display, fontSize: 24, lineHeight: 30, color: colorsFg[i % colorsFg.length] }}>{monogram(p.name)}</Text>
                    </View>
                  </View>
                  <View style={{ flexShrink: 1 }}>
                    <Text style={{ fontFamily: fonts.display, fontSize: size.body, color: c.ink }}>{p.name}</Text>
                    <Text style={{ fontFamily: fonts.body, fontSize: size.small - 1, color: c.inkSoft }}>
                      {t.units(p.units.length)} · {p.currency}
                    </Text>
                  </View>
                </Pressable>
              );
              })}
            </ScrollView>
          </>
        ) : null}

        <Txt bold>{t.lastFew}</Txt>
        <Card style={{ padding: 0 }}>
          {recent.length === 0 ? (
            <Txt soft style={{ padding: 14 }}>{t.nothingYet}</Txt>
          ) : (
            recent.map((x, i) => {
              const isIn = x.entry.direction === "In";
              return (
                <View key={x.entry.id} style={[styles.row, { borderTopWidth: i ? 2 : 0, borderTopColor: c.line }]}>
                  <View style={[styles.badge, { backgroundColor: isIn ? c.in : c.out }]}>
                    <Icon name={isIn ? "up" : "down"} color={isIn ? c.inFg : c.outFg} size={22} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt bold style={{ fontSize: size.small + 1 }}>{x.entry.category}</Txt>
                    <Txt soft style={{ fontSize: size.small - 1 }}>
                      {x.entry.property} · {x.status === "sent" ? t.sentBadge : x.status === "problem" ? t.problemBadge : t.waitingBadge}
                    </Txt>
                  </View>
                  <Text style={{ fontFamily: fonts.displayBold, fontSize: size.body, color: c.ink }}>
                    {isIn ? "+" : "−"}
                    {money(x.entry.amount, x.entry.currency, settings.lang)}
                  </Text>
                </View>
              );
            })
          )}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

/** The first letter of each word, up to two: "Lake Cottage" -> "LC". */
const monogram = (name: string) =>
  name
    .split(/\s+/)
    .filter((w) => /^[\p{L}\p{N}]/u.test(w))
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");

const GLINT_KEY = "bair.glint.v1";

/** The crest, with a gentle gold twinkle on its corner once a day when Home opens. */
function GlintCrest() {
  const calm = useStore((s) => s.settings.calm);
  const x = useRef(new Animated.Value(-1)).current;
  const [show, setShow] = useState(false);
  const W = 86;
  useEffect(() => {
    if (calm) return;
    let live = true;
    const today = new Date().toDateString();
    (async () => {
      const [last, reduce] = await Promise.all([AsyncStorage.getItem(GLINT_KEY).catch(() => null), AccessibilityInfo.isReduceMotionEnabled().catch(() => false)]);
      if (!live || reduce || last === today) return;
      await AsyncStorage.setItem(GLINT_KEY, today).catch(() => {});
      setShow(true);
      Animated.timing(x, { toValue: 1, duration: 1600, delay: 600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start(() => live && setShow(false));
    })();
    return () => {
      live = false;
    };
  }, [calm, x]);
  return (
    <View style={{ width: W, height: W * 1.3, overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
      <Bear mood="wave" size={W} bob />
      {show ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: W * 0.06,
            right: W * 0.02,
            opacity: x.interpolate({ inputRange: [-1, 0, 1], outputRange: [0, 1, 0] }),
            transform: [
              { scale: x.interpolate({ inputRange: [-1, 0, 1], outputRange: [0.2, 1.15, 0.2] }) },
              { rotate: x.interpolate({ inputRange: [-1, 1], outputRange: ["0deg", "90deg"] }) },
            ],
          }}
        >
          <Svg width={30} height={30} viewBox="-15 -15 30 30">
            <Path d="M0 -14 L3 -3 L14 0 L3 3 L0 14 L-3 3 L-14 0 L-3 -3 Z" fill="#FFF4D6" stroke="#C5A253" strokeWidth={1} />
            <Circle cx={0} cy={0} r={2.5} fill="#FFFFFF" />
          </Svg>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: size.gap, paddingBottom: 40 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 4 },
  sync: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  dot: { width: 14, height: 14, borderRadius: 7 },
  house: { borderWidth: 1.5, borderRadius: 18, padding: 12, minWidth: 190, minHeight: size.tap, flexDirection: "row", alignItems: "center", gap: 12 },
  seal: { width: 54, height: 54, borderRadius: 27, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  sealInner: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderStyle: "dashed", alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12 },
  badge: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
});
