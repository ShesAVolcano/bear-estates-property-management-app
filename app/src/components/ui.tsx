// Building blocks: big friendly buttons, tiles and the screen frame.
// Every button is at least 64 points tall, has words (never just an icon) and a sound.
import * as Speech from "expo-speech";
import type { ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, type TextStyle, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { speechLang } from "../i18n";
import { useT } from "../hooks";
import { play, tap, type SoundName } from "../sounds";
import { useStore } from "../store";
import { fonts, size, useColors } from "../theme";
import { Bear, type Mood } from "./Bear";

export function Txt({
  children,
  style,
  bold,
  soft,
  accessibilityLiveRegion,
}: {
  children: ReactNode;
  style?: TextStyle;
  bold?: boolean;
  soft?: boolean;
  accessibilityLiveRegion?: "none" | "polite" | "assertive";
}) {
  const c = useColors();
  return (
    <Text
      accessibilityLiveRegion={accessibilityLiveRegion}
      style={[
        { fontFamily: bold ? fonts.bodyBold : fonts.body, fontSize: size.body, color: soft ? c.inkSoft : c.ink, lineHeight: size.body * 1.35 },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

export function Title({ children, style }: { children: ReactNode; style?: TextStyle }) {
  const c = useColors();
  return (
    <Text accessibilityRole="header" style={[{ fontFamily: fonts.display, fontSize: size.title, color: c.ink, lineHeight: size.title * 1.15 }, style]}>
      {children}
    </Text>
  );
}

export type IconName = "up" | "down" | "list" | "gear" | "camera" | "image" | "speaker" | "back" | "check" | "send" | "trash" | "refresh" | "share" | "print" | "download" | "edit";

export function Icon({ name, color, size: s = 32 }: { name: IconName; color: string; size?: number }) {
  const p = { stroke: color, strokeWidth: 2.8, fill: "none", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <Svg width={s} height={s} viewBox="0 0 24 24">
      {name === "up" && <Path d="M12 19V5M5 12l7-7 7 7" {...p} strokeWidth={3} />}
      {name === "down" && <Path d="M12 5v14M5 12l7 7 7-7" {...p} strokeWidth={3} />}
      {name === "back" && <Path d="M19 12H5M12 5l-7 7 7 7" {...p} strokeWidth={3} />}
      {name === "check" && <Path d="M4 12.5l5 5L20 6.5" {...p} strokeWidth={3} />}
      {name === "send" && <Path d="M4 12l16-8-6 16-3-7z" {...p} />}
      {name === "list" && <Path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" {...p} />}
      {name === "trash" && <Path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" {...p} />}
      {name === "share" && <Path d="M12 15V3M7 8l5-5 5 5M5 12v8h14v-8" {...p} />}
      {name === "download" && <Path d="M12 3v12M7 10l5 5 5-5M5 20h14" {...p} />}
      {name === "edit" && <Path d="M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4" {...p} />}
      {name === "print" && <Path d="M7 9V3h10v6M7 17H4v-8h16v8h-3M7 14h10v7H7z" {...p} />}
      {name === "refresh" && <Path d="M20 11a8 8 0 10-2.3 5.7M20 4v7h-7" {...p} />}
      {name === "gear" && (
        <>
          <Circle cx={12} cy={12} r={3.2} {...p} />
          <Path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" {...p} />
        </>
      )}
      {name === "camera" && (
        <>
          <Rect x={3} y={7} width={18} height={13} rx={3} {...p} />
          <Path d="M8 7l2-3h4l2 3" {...p} />
          <Circle cx={12} cy={13.5} r={3.5} {...p} />
        </>
      )}
      {name === "image" && (
        <>
          <Rect x={3} y={4} width={18} height={16} rx={3} {...p} />
          <Circle cx={9} cy={10} r={2} {...p} />
          <Path d="M21 16l-5-5-9 9" {...p} />
        </>
      )}
      {name === "speaker" && <Path d="M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12" {...p} />}
    </Svg>
  );
}

export function BigButton({
  label,
  sub,
  onPress,
  bg,
  fg,
  icon,
  sound = "pop",
  disabled,
  style,
  height = size.bigButton,
}: {
  label: string;
  sub?: string;
  onPress: () => void;
  bg: string;
  fg: string;
  icon?: IconName;
  sound?: SoundName | null;
  disabled?: boolean;
  style?: ViewStyle;
  height?: number;
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={sub ? `${label}. ${sub}` : label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (!sound || disabled) return;
        if (sound === "pop") tap();
        else play(sound);
      }}
      onPress={onPress}
      // Web: buttons with no sound or their own sound skip the instant tap click.
      {...({ dataSet: sound === "pop" ? {} : { nopop: "1" } } as object)}
      style={({ pressed }) => [
        styles.big,
        {
          minHeight: height,
          backgroundColor: bg,
          borderColor: c.ink,
          opacity: disabled ? 0.45 : 1,
          transform: [{ translateY: pressed ? 4 : 0 }],
          shadowColor: c.ink,
          // A chunky "sticker" shadow like the style guide.
          borderBottomWidth: pressed ? size.border : size.border + 3,
        },
        style,
      ]}
    >
      {icon ? <Icon name={icon} color={fg} size={36} /> : null}
      <View style={{ flexShrink: 1, alignItems: icon ? "flex-start" : "center" }}>
        <Text style={{ fontFamily: fonts.displayBold, fontSize: size.button, color: fg, lineHeight: size.button * 1.25 }}>{label}</Text>
        {sub ? <Text style={{ fontFamily: fonts.body, fontSize: size.small, color: fg }}>{sub}</Text> : null}
      </View>
    </Pressable>
  );
}

/** A choice tile. Selected tiles turn berry and get a check mark, so colour is never the only sign. */
export function Tile({
  label,
  sub,
  onPress,
  selected,
  color,
  colorFg,
  style,
}: {
  label: string;
  sub?: string;
  onPress: () => void;
  selected?: boolean;
  color?: string;
  colorFg?: string;
  style?: ViewStyle;
}) {
  const c = useColors();
  const bg = selected ? c.berry : color ?? c.surface;
  const fg = selected ? c.berryFg : colorFg ?? c.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={sub ? `${label}. ${sub}` : label}
      accessibilityState={{ selected: !!selected }}
      onPressIn={tap}
      onPress={() => {
        onPress();
      }}
      style={({ pressed }) => [
        styles.tile,
        { backgroundColor: bg, borderColor: c.ink, transform: [{ translateY: pressed ? 3 : 0 }], borderBottomWidth: pressed ? size.border : size.border + 2 },
        style,
      ]}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        {selected ? <Icon name="check" color={fg} size={26} /> : null}
        <Text style={{ fontFamily: fonts.displayBold, fontSize: size.body, color: fg, flexShrink: 1 }}>{label}</Text>
      </View>
      {sub ? <Text style={{ fontFamily: fonts.body, fontSize: size.small, color: fg }}>{sub}</Text> : null}
    </Pressable>
  );
}

/** A fine gold rule with a small diamond in the middle, like a ledger's section line. */
export function GoldRule({ style }: { style?: ViewStyle }) {
  const c = useColors();
  return (
    <View style={[{ flexDirection: "row", alignItems: "center", gap: 8, marginVertical: 2 }, style]} accessible={false} importantForAccessibility="no-hide-descendants">
      <View style={{ flex: 1, height: 1, backgroundColor: c.honey, opacity: 0.7 }} />
      <View style={{ width: 7, height: 7, backgroundColor: c.honey, transform: [{ rotate: "45deg" }] }} />
      <View style={{ flex: 1, height: 1, backgroundColor: c.honey, opacity: 0.7 }} />
    </View>
  );
}

/** Where you are in the Money steps: small gold dots, filled up to this step. */
export function StepDots({ at, of }: { at: number; of: number }) {
  const c = useColors();
  const t = useT();
  return (
    <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }} accessible accessibilityLabel={t.step(at, of)}>
      {Array.from({ length: of }, (_, i) => (
        <View
          key={i}
          style={{
            width: i === at - 1 ? 22 : 10,
            height: 10,
            borderRadius: 5,
            backgroundColor: i < at ? c.honey : "transparent",
            borderWidth: 1.5,
            borderColor: c.honey,
          }}
        />
      ))}
    </View>
  );
}

/** A panel that slides up from the bottom with a short list of choices, so screens stay uncluttered. */
export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const c = useColors();
  const t = useT();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable accessibilityLabel={t.close} onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(8,14,28,0.55)" }]} />
        <View style={[styles.sheet, { backgroundColor: c.bg, borderColor: c.honey }]}>
          <View style={{ alignSelf: "center", width: 48, height: 5, borderRadius: 3, backgroundColor: c.honey, opacity: 0.8, marginBottom: 6 }} />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Text style={{ flex: 1, fontFamily: fonts.display, fontSize: size.title - 4, color: c.ink }}>{title}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t.close}
              onPressIn={tap}
              onPress={onClose}
              style={[styles.smallBtn, { borderColor: c.ink, backgroundColor: c.surface, minHeight: 48 }]}
            >
              <Text style={{ fontFamily: fonts.bodyBold, fontSize: size.small, color: c.ink }}>{t.close}</Text>
            </Pressable>
          </View>
          <GoldRule />
          <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ gap: 10, paddingBottom: 8 }}>
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const c = useColors();
  return <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.ink }, style]}>{children}</View>;
}

/**
 * Every screen: a Back button, Bair Bear in the corner (never on a button), the question,
 * a read-aloud button, and content that scrolls instead of being cut off at large text sizes.
 */
export function Screen({
  title,
  sub,
  mood = "happy",
  onBack,
  children,
  footer,
  speak,
  bear = true,
  step,
}: {
  title: string;
  sub?: string;
  mood?: Mood;
  onBack?: () => void;
  children: ReactNode;
  footer?: ReactNode;
  speak?: string;
  /** Leave the corner crest off on screens that already show a big one. */
  bear?: boolean;
  /** Money steps: shows gold progress dots under the title. */
  step?: [number, number];
}) {
  const c = useColors();
  const t = useT();
  const lang = useStore((s) => s.settings.lang);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={["top", "bottom", "left", "right"]}>
      <View style={styles.topbar}>
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.back}
            onPressIn={tap}
            onPress={() => {
              onBack();
            }}
            style={[styles.smallBtn, { borderColor: c.ink, backgroundColor: c.surface }]}
          >
            <Icon name="back" color={c.ink} size={28} />
            <Text style={{ fontFamily: fonts.displayBold, fontSize: size.small + 2, color: c.ink }}>{t.back}</Text>
          </Pressable>
        ) : (
          <View />
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.readAloud}
          onPress={() => {
            Speech.stop();
            Speech.speak(speak ?? [title, sub].filter(Boolean).join(". "), { language: speechLang[lang] });
          }}
          style={[styles.smallBtn, { borderColor: c.ink, backgroundColor: c.surface }]}
        >
          <Icon name="speaker" color={c.ink} size={28} />
        </Pressable>
      </View>
      <View style={styles.header}>
        {bear ? <Bear mood={mood} size={64} /> : null}
        <View style={{ flex: 1 }}>
          <Title>{title}</Title>
          {sub ? <Txt soft style={{ fontSize: size.small }}>{sub}</Txt> : null}
          {step ? <View style={{ marginTop: 6 }}><StepDots at={step[0]} of={step[1]} /></View> : null}
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
      {footer ? <View style={[styles.footer, { borderTopColor: c.line, backgroundColor: c.bg }]}>{footer}</View> : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  big: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    borderWidth: size.border,
    borderRadius: size.radius,
    paddingHorizontal: 18,
    paddingVertical: 10,
    width: "100%",
  },
  tile: {
    minHeight: size.tap + 8,
    borderWidth: size.border,
    borderRadius: 18,
    padding: 12,
    justifyContent: "center",
  },
  sheet: { borderTopWidth: 2, borderLeftWidth: 2, borderRightWidth: 2, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, paddingBottom: 28, gap: 10, width: "100%", maxWidth: 640, alignSelf: "center" },
  card: { borderWidth: size.border, borderRadius: size.radius, padding: 14 },
  topbar: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 6 },
  smallBtn: {
    minHeight: size.tap,
    minWidth: size.tap,
    paddingHorizontal: 12,
    borderWidth: size.border,
    borderRadius: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  body: { padding: 16, paddingTop: 4, gap: size.gap, paddingBottom: 32 },
  footer: { padding: 16, paddingTop: 12, borderTopWidth: 2, gap: 12 },
});
