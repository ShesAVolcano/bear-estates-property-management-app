// After saving: Money In gets a "cha-ching" and confetti bursting from behind a jumping crest; Money Out gets
// a sad trombone while rain clouds cover the top of the crest and it rains. A big Undo for 10 seconds, then "Entered in the family ledger".
// Calm mode or the phone's Reduce Motion keeps the bear still; the Sounds switch in Settings mutes it.
import { useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Animated, BackHandler, Easing, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from "react-native-svg";
import { Bear, type Mood } from "../components/Bear";
import { BigButton, Card, Screen, Txt } from "../components/ui";
import { money } from "../format";
import { useT } from "../hooks";
import { deletePhoto } from "../photos";
import { play } from "../sounds";
import { getState, removeOutbox, useStore } from "../store";
import { schedule } from "../sync";
import { size, useColors } from "../theme";

const CREST = 160;
// The crest's own colors: navy shield, gold B and laurels, the flowers' red, orange, yellow and pink, the hills' green.
const CREST_COLORS = ["#C5A253", "#14213D", "#D7263D", "#F6C445", "#3F7A4A", "#F28C28", "#E3CB8A", "#C23B6B", "#F7F3EA"];
const STAGE_W = 320;
const STAGE_H = 260;

/** Money In: a bright sun rises behind the crest and slowly turns. */
function Sun() {
  const v = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const run = Animated.parallel([
      Animated.timing(v, { toValue: 1, duration: 600, easing: Easing.out(Easing.back(1.6)), useNativeDriver: true }),
      Animated.loop(Animated.timing(spin, { toValue: 1, duration: 12000, easing: Easing.linear, useNativeDriver: true })),
    ]);
    run.start();
    return () => run.stop();
  }, [v, spin]);
  const R = 130;
  const rays = Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    const w = 0.11;
    const r1 = 74;
    const r2 = i % 2 ? 112 : 128;
    const pt = (ang: number, r: number) => `${R + Math.cos(ang) * r} ${R + Math.sin(ang) * r}`;
    return `M${pt(a - w, r1)} L${pt(a, r2)} L${pt(a + w, r1)} Z`;
  }).join(" ");
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: STAGE_W / 2 - R,
        top: STAGE_H / 2 - R,
        width: R * 2,
        height: R * 2,
        opacity: v,
        transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }, { rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }],
      }}
    >
      <Svg viewBox={`0 0 ${R * 2} ${R * 2}`} width={R * 2} height={R * 2}>
        <Defs>
          <RadialGradient id="glow" cx="50%" cy="50%" r="50%">
            <Stop offset="0.55" stopColor="#FFE07A" stopOpacity={0.55} />
            <Stop offset="1" stopColor="#FFE07A" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={R} cy={R} r={R} fill="url(#glow)" />
        <Path d={rays} fill="#F6C445" stroke="#F28C28" strokeWidth={1.5} strokeLinejoin="round" />
        <Circle cx={R} cy={R} r={80} fill="#FFE07A" stroke="#F28C28" strokeWidth={3} />
      </Svg>
    </Animated.View>
  );
}

/** Money In: confetti and gold coins burst out from behind the crest. */
function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => {
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.9; // up and out to the sides
        const dist = 95 + Math.random() * 70;
        return {
          dx: Math.cos(angle) * dist,
          dy: Math.sin(angle) * dist,
          fall: 60 + Math.random() * 80,
          delay: Math.random() * 180,
          coin: i % 4 === 0,
          size: i % 4 === 0 ? 18 : 8 + Math.random() * 8,
          color: CREST_COLORS[i % CREST_COLORS.length],
          spin: (Math.random() - 0.5) * 900,
          v: new Animated.Value(0),
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useEffect(() => {
    const run = Animated.parallel(
      pieces.map((p) =>
        Animated.sequence([
          Animated.delay(p.delay),
          Animated.timing(p.v, { toValue: 1, duration: 1700, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        ]),
      ),
    );
    run.start();
    return () => run.stop();
  }, [pieces]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {pieces.map((p, i) => (
        <Animated.View
          key={i}
          style={{
            position: "absolute",
            left: STAGE_W / 2 - p.size / 2,
            top: STAGE_H / 2 - p.size / 2,
            width: p.size,
            height: p.coin ? p.size : p.size * 0.45,
            borderRadius: p.coin ? p.size / 2 : 1.5,
            backgroundColor: p.coin ? "#C5A253" : p.color,
            borderWidth: p.coin ? 2 : 0,
            borderColor: "#8A6D2B",
            alignItems: "center",
            justifyContent: "center",
            opacity: p.v.interpolate({ inputRange: [0, 0.08, 0.75, 1], outputRange: [0, 1, 1, 0] }),
            transform: [
              { translateX: p.v.interpolate({ inputRange: [0, 1], outputRange: [0, p.dx] }) },
              // Out fast, then a little gravity at the end.
              { translateY: p.v.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, p.dy, p.dy + p.fall] }) },
              { rotate: p.v.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${p.spin}deg`] }) },
              { scale: p.v.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0.3, 1, 1] }) },
            ],
          }}
        >
          {p.coin ? <Text style={{ color: "#5C4512", fontWeight: "900", fontSize: 11, lineHeight: 13 }}>$</Text> : null}
        </Animated.View>
      ))}
    </View>
  );
}

/** Money Out: rain clouds roll in over the top of the crest and it rains on it for a few seconds. */
function Rain() {
  const cloud = useRef(new Animated.Value(0)).current;
  const crestTop = (STAGE_H - CREST * 1.1) / 2;
  const drops = useMemo(
    () =>
      Array.from({ length: 22 }, (_, i) => ({
        x: STAGE_W / 2 - 95 + (i % 11) * 19 + (i >= 11 ? 9 : 0),
        delay: 650 + (i >= 11 ? 330 : 0) + Math.random() * 300,
        v: new Animated.Value(0),
      })),
    [],
  );
  useEffect(() => {
    const run = Animated.parallel([
      Animated.timing(cloud, { toValue: 1, duration: 700, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      ...drops.map((d) =>
        Animated.sequence([
          Animated.delay(d.delay),
          Animated.loop(Animated.timing(d.v, { toValue: 1, duration: 650, easing: Easing.in(Easing.quad), useNativeDriver: true }), { iterations: 6 }),
        ]),
      ),
    ]);
    run.start();
    return () => run.stop();
  }, [cloud, drops]);
  const puff = "M22 50 q-20 0 -18 -16 q2 -14 20 -12 q4 -18 26 -16 q10 -12 30 -6 q14 -8 30 2 q22 -4 26 14 q20 2 18 18 q-2 16 -20 16 z";
  const cloudView = (left: number, top: number, w: number, from: number, fill: string) => (
    <Animated.View
      style={{
        position: "absolute",
        left,
        top,
        width: w,
        height: w * 0.33,
        opacity: cloud,
        transform: [{ translateX: cloud.interpolate({ inputRange: [0, 1], outputRange: [from, 0] }) }],
      }}
    >
      <Svg viewBox="0 0 170 56" width={w} height={w * 0.33}>
        <Path d={puff} fill={fill} stroke="#14213D" strokeWidth={2.5} />
      </Svg>
    </Animated.View>
  );
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {drops.map((d, i) => (
        <Animated.View
          key={i}
          style={{
            position: "absolute",
            left: d.x,
            top: crestTop + 40,
            width: 4,
            height: 14,
            borderRadius: 2,
            backgroundColor: "#5B9BD5",
            opacity: d.v.interpolate({ inputRange: [0, 0.1, 0.85, 1], outputRange: [0, 0.9, 0.9, 0] }),
            transform: [{ translateY: d.v.interpolate({ inputRange: [0, 1], outputRange: [0, CREST * 0.8] }) }, { rotate: "12deg" }],
          }}
        />
      ))}
      {/* Two clouds slide in from the sides and settle over the top of the crest. */}
      {cloudView(STAGE_W / 2 - 120, crestTop - 18, 150, -90, "#8C98A4")}
      {cloudView(STAGE_W / 2 - 30, crestTop - 8, 150, 90, "#A7B1BB")}
    </View>
  );
}

/** The crest jumps for joy on Money In (confetti bursts from behind it), and gets rained on on Money Out. */
function CrestStage({ kind, still, mood }: { kind: "in" | "out"; still: boolean; mood: Mood }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) return;
    const anim =
      kind === "in"
        ? Animated.sequence([
            Animated.timing(v, { toValue: 1, duration: 200, easing: Easing.out(Easing.quad), useNativeDriver: true }),
            Animated.timing(v, { toValue: 0, duration: 380, easing: Easing.bounce, useNativeDriver: true }),
            Animated.timing(v, { toValue: 0.6, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }),
            Animated.timing(v, { toValue: 0, duration: 340, easing: Easing.bounce, useNativeDriver: true }),
          ])
        : null;
    anim?.start();
    return () => anim?.stop();
  }, [kind, still, v]);
  const transform =
    kind === "in"
      ? [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -34] }) }, { scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.1] }) }]
      : [];
  return (
    <View style={{ alignSelf: "center", width: STAGE_W, height: STAGE_H, alignItems: "center", justifyContent: "center" }} importantForAccessibility="no-hide-descendants">
      {kind === "in" ? <Sun /> : null}
      {!still && kind === "in" ? <Confetti /> : null}
      <Animated.View style={{ transform }}>
        <Bear mood={mood} size={CREST} bob={kind === "in" && !still} />
      </Animated.View>
      {!still && kind === "out" ? <Rain /> : null}
    </View>
  );
}

export function Done({ id, onHome, onAnother }: { id: string; onHome: () => void; onAnother: () => void }) {
  const t = useT();
  const c = useColors();
  const lang = useStore((s) => s.settings.lang);
  const calm = useStore((s) => s.settings.calm);
  const item = useStore((s) => s.outbox.find((x) => x.entry.id === id));
  const [snapshot] = useState(() => getState().outbox.find((x) => x.entry.id === id));
  const [undone, setUndone] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [reduceMotion, setReduceMotion] = useState(false);
  const fanfared = useRef(false);
  const cheered = useRef(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
    const timer = setInterval(() => setNow(Date.now()), 250);
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onHome();
      return true;
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [onHome]);

  useEffect(() => {
    if (item?.status === "sent" && !fanfared.current) {
      fanfared.current = true;
      AccessibilityInfo.announceForAccessibility(t.inSheet);
    }
  }, [item?.status, t.inSheet]);

  const e = (item ?? snapshot)?.entry;
  useEffect(() => {
    if (cheered.current || !e) return;
    cheered.current = true;
    play(e.direction === "In" ? "cheer" : "aww");
  }, [e]);
  if (!e) return null;
  const kind = e.direction === "In" ? "in" : "out";
  const mood: Mood = undone ? "happy" : item?.status === "problem" ? "confused" : kind === "in" ? "party" : "sad";
  const still = calm || reduceMotion;
  const secondsLeft = item ? Math.max(0, Math.ceil((item.sendAfter - now) / 1000)) : 0;
  const canUndo = !undone && item?.status === "waiting" && secondsLeft > 0;
  const where = [e.property, e.unit].filter(Boolean).join(", ");
  const amount = money(e.amount, e.currency, lang);
  const headline = undone ? t.undone : e.direction === "In" ? t.pawsomeIn(amount, where) : t.pawsomeOut(amount, where);
  const status = undone
    ? ""
    : item?.status === "sent"
      ? t.inSheet
      : item?.status === "problem"
        ? t.needsLook
        : secondsLeft > 0
          ? ""
          : getState().lastSyncError
            ? t.savedOffline
            : t.goingToSheet;

  return (
    <View style={{ flex: 1 }}>
      <Screen
        title={undone ? t.undone : e.direction === "In" ? t.moneyIn : t.moneyOut}
        mood={mood}
        bear={false}
        speak={[headline, status].filter(Boolean).join(" ")}
        footer={
          <>
            <BigButton label={t.home} bg={c.honey} fg={c.honeyFg} onPress={onHome} />
            <BigButton label={t.another} bg={c.surface} fg={c.ink} height={size.tap + 6} onPress={onAnother} />
          </>
        }
      >
        <CrestStage kind={kind} still={still || undone} mood={mood} />
        <Card style={{ gap: 6 }}>
          <Txt bold style={{ fontSize: 26, lineHeight: 34 }}>{headline}</Txt>
          {status ? (
            <Txt soft accessibilityLiveRegion="polite" style={{ fontSize: size.small + 1 }}>
              {status}
            </Txt>
          ) : null}
          {item?.problem ? <Txt soft style={{ fontSize: size.small }}>{item.problem}</Txt> : null}
        </Card>
        {canUndo ? (
          <BigButton
            label={t.undo}
            icon="back"
            bg={c.surface}
            fg={c.ink}
            onPress={() => {
              // The screen ticks every quarter second: check the real clock so a last-moment tap
              // never says "Undone" for an entry that is already on its way to the sheet.
              const now = getState().outbox.find((x) => x.entry.id === e.id);
              if (!now || now.status !== "waiting" || now.sendAfter <= Date.now()) return;
              play("oops");
              deletePhoto(e.photoUri);
              removeOutbox(e.id);
              schedule();
              setUndone(true);
            }}
          />
        ) : null}
      </Screen>
    </View>
  );
}
