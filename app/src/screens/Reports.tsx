// Reports: money in and out for one house (or all of them), for a month or a whole year,
// read live from the spreadsheet's Money Log.
import { useEffect, useRef, useState } from "react";
import { BackHandler, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, safeLink } from "../api";
import Svg, { Defs, Line, Pattern, Rect } from "react-native-svg";
import { BigButton, Card, GoldRule, Screen, Sheet, Txt } from "../components/ui";
import { money, niceDate, isoDate } from "../format";
import { buildReportPdf, deliverPdf, pdfDate, pdfFileName, type PdfAction } from "../reportPdf";
import { useT } from "../hooks";
import { play, tap } from "../sounds";
import { byUse, useStore } from "../store";
import { fonts, size, useColors } from "../theme";
import type { AppConfig, Report } from "../types";

export function Reports({
  initialProperty = "",
  initialProject = "",
  onBack,
}: {
  initialProperty?: string;
  initialProject?: string;
  onBack: () => void;
}) {
  const t = useT();
  const c = useColors();
  const config = useStore((s) => s.config) as AppConfig;
  const session = useStore((s) => s.session)!;
  const lang = useStore((s) => s.settings.lang);
  const now = new Date();
  const [property, setProperty] = useState(initialProperty);
  const [project, setProject] = useState(initialProject);
  // A project report starts with every year; a house report with this month.
  const [year, setYear] = useState(initialProject ? 0 : now.getFullYear());
  const [month, setMonth] = useState(initialProject ? 0 : now.getMonth() + 1);
  const [report, setReport] = useState<Report | null>(null);
  const [state, setLoad] = useState<"loading" | "ok" | "error">("loading");
  const greeted = useRef(false);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => (onBack(), true));
    return () => sub.remove();
  }, [onBack]);

  useEffect(() => {
    let live = true;
    setLoad("loading");
    api
      .report(session.key, property, year, month, project)
      .then((r) => {
        if (!live) return;
        setReport(r.report);
        setLoad("ok");
        if (!greeted.current) {
          greeted.current = true; // only when the report first opens, not on every filter change
          play("report");
        }
      })
      .catch(() => live && setLoad("error"));
    return () => {
      live = false;
    };
  }, [session.key, property, year, month, project]);

  const chip = (label: string, selected: boolean, onPress: () => void, key?: string) => (
    <Pressable
      key={key ?? label}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPressIn={tap}
      onPress={() => {
        onPress();
      }}
      style={[styles.chip, { borderColor: c.ink, backgroundColor: selected ? c.berry : c.surface }]}
    >
      <Text style={{ fontFamily: fonts.displayBold, fontSize: size.small + 1, color: selected ? c.berryFg : c.ink }}>{label}</Text>
    </Pressable>
  );
  const m = (n: number, cur: string) => money(n, cur, lang);
  const period = !year ? t.allYears : month ? `${t.months[month - 1]} ${year}` : `${t.wholeYear} ${year}`;
  const [pdfNote, setPdfNote] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function makePdf(action: PdfAction) {
    if (!report || busy) return;
    setBusy(true);
    setPdfNote("");
    try {
      let logo: string | undefined;
      if (Platform.OS === "web") {
        logo = await fetch("/icons/icon-192.png")
          .then((r) => r.blob())
          .then((b) => new Promise<string>((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = rej; fr.readAsDataURL(b); }))
          .catch(() => undefined);
      }
      const subtitle = [property || t.allHouses, project, period].filter(Boolean).join(" · ");
      const doc = buildReportPdf(
        report,
        {
          appName: t.appName,
          title: t.pdfTitle,
          subtitle,
          made: t.pdfMade(pdfDate(isoDate(), lang), session.name),
          totalIn: t.totalIn,
          totalOut: t.totalOut,
          fees: t.fees,
          unclear: report.unclear ? t.unclearRows(report.unclear) : "",
          leftOver: t.leftOver,
          byCategory: t.byCategory,
          byUnit: t.byUnit,
          everyEntry: t.everyEntry,
          cols: t.pdfCols,
          page: t.pdfPage,
          nothing: t.nothingThisTime,
        },
        lang,
        logo,
      );
      const name = pdfFileName([t.appName, property || t.allHouses, project, period]);
      const ok = await deliverPdf(doc, name, action, subtitle);
      if (!ok && action === "share") {
        await deliverPdf(doc, name, "save", subtitle);
        setPdfNote(t.cantShare);
      }
      play("flute");
    } catch (e) {
      console.warn("pdf", e);
      setPdfNote(t.needInternet);
    } finally {
      setBusy(false);
    }
  }
  const projects = config.projects.filter((p) => !property || !p.property || p.property === property);

  return (
    <Screen title={t.reports} sub={[property || t.allHouses, project, period].filter(Boolean).join(" · ")} mood="count" onBack={onBack}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t.filters}: ${[property || t.allHouses, project, period].filter(Boolean).join(", ")}`}
        onPressIn={tap}
        onPress={() => setFiltersOpen(true)}
        style={[styles.filterBar, { borderColor: c.honey, backgroundColor: c.surface }]}
      >
        <View style={{ flex: 1 }}>
          <Txt soft style={{ fontSize: size.small - 1 }}>{t.filters}</Txt>
          <Txt bold>{[property || t.allHouses, project, period].filter(Boolean).join(" · ")}</Txt>
        </View>
        <Txt bold style={{ color: c.honey, fontSize: size.small }}>{t.change}</Txt>
      </Pressable>
      <Sheet open={filtersOpen} title={t.filters} onClose={() => setFiltersOpen(false)}>
        <Txt bold>{t.house}</Txt>
      <View style={styles.wrap}>
        {chip(t.allHouses, property === "", () => setProperty(""), "__all")}
        {byUse(config.properties, "property", (p) => p.name).map((p) => chip(p.name, property === p.name, () => setProperty(p.name)))}
      </View>
      {projects.length ? <Txt bold>{t.projectRow}</Txt> : null}
      {projects.length ? (
        <View style={styles.wrap}>
          {chip(t.allProjects, project === "", () => setProject(""), "__allp")}
          {projects.map((p) => chip(p.name, project === p.name, () => setProject(p.name), `p:${p.name}`))}
        </View>
      ) : null}
      <Txt bold>{t.period}</Txt>
      <View style={[styles.chips, { alignItems: "center" }]}>
        {chip(t.allYears, year === 0, () => (setYear(0), setMonth(0)), "ally")}
        {chip("‹", false, () => setYear((y) => (y || now.getFullYear() + 1) - 1), "prev")}
        <Txt bold style={{ fontSize: size.button, minWidth: 70, textAlign: "center" }}>{year ? String(year) : "—"}</Txt>
        {chip("›", false, () => setYear((y) => (y || now.getFullYear() - 1) + 1), "next")}
      </View>
      {year ? (
        <View style={styles.wrap}>
          {chip(t.wholeYear, month === 0, () => setMonth(0), "m0")}
          {t.months.map((name, i) => chip(name, month === i + 1, () => setMonth(i + 1), `m${i + 1}`))}
        </View>
      ) : null}

        <BigButton label={t.close} icon="check" bg={c.honey} fg={c.honeyFg} height={size.tap} onPress={() => setFiltersOpen(false)} />
      </Sheet>

      {state !== "ok" || !report ? (
        <Card>
          <Txt soft>{state === "error" ? t.needInternet : t.loading}</Txt>
        </Card>
      ) : report.lines.length === 0 ? (
        <Card>
          <Txt soft>{t.nothingThisTime}</Txt>
        </Card>
      ) : (
        <>
          {report.totals.map((tot) => (
            <Ledger key={tot.currency}>
              <View style={styles.line}>
                <Txt>{t.totalIn}</Txt>
                <Txt bold style={{ color: c.in }}>{m(tot.moneyIn, tot.currency)}</Txt>
              </View>
              <View style={styles.line}>
                <Txt>{t.totalOut}</Txt>
                <Txt bold style={{ color: c.out }}>{m(tot.moneyOut, tot.currency)}</Txt>
              </View>
              {tot.fees ? (
                <View style={styles.line}>
                  <Txt>{t.fees}</Txt>
                  <Txt bold style={{ color: c.out }}>{m(tot.fees, tot.currency)}</Txt>
                </View>
              ) : null}
              <View style={[styles.line, { borderTopWidth: 2, borderTopColor: c.line, paddingTop: 6 }]}>
                <Txt bold>{t.leftOver}</Txt>
                <Txt bold style={{ fontSize: size.button }}>{m(tot.net, tot.currency)}</Txt>
              </View>
            </Ledger>
          ))}

          {report.unclear ? <Txt soft style={{ fontSize: size.small }}>{t.unclearRows(report.unclear)}</Txt> : null}

          <LedgerHeading>{t.byCategory}</LedgerHeading>
          <Ledger>
            {report.byCategory.map((x) => (
              <View key={`${x.direction}${x.category}${x.currency}`} style={styles.line}>
                <Txt style={{ flex: 1 }}>
                  {x.direction === "In" ? "+ " : "− "}
                  {x.category} ({x.count})
                </Txt>
                <Txt bold>{m(x.amount, x.currency)}</Txt>
              </View>
            ))}
          </Ledger>

          {report.byUnit.length > 1 ? (
            <>
              <LedgerHeading>{t.byUnit}</LedgerHeading>
              <Ledger>
                {report.byUnit.map((u) => (
                  <View key={`${u.unit}${u.currency}`} style={styles.line}>
                    <Txt style={{ flex: 1 }}>{u.unit}</Txt>
                    <Txt bold style={{ color: c.in }}>+{m(u.moneyIn, u.currency)}</Txt>
                    <Txt bold style={{ color: c.out }}> −{m(u.moneyOut, u.currency)}</Txt>
                  </View>
                ))}
              </Ledger>
            </>
          ) : null}

          <LedgerHeading>{t.everyEntry}</LedgerHeading>
          <Ledger flush>
            {report.lines.map((l, i) => (
              <Pressable
                key={i}
                disabled={!l.receiptLink}
                onPress={() => { const u = safeLink(l.receiptLink); if (u) void Linking.openURL(u); }}
                style={[styles.entry, { borderTopWidth: i ? 1 : 0, borderTopColor: "rgba(216,184,102,0.35)" }]}
              >
                <View style={{ flex: 1 }}>
                  <Txt bold style={{ fontSize: size.small + 1 }}>{l.category}</Txt>
                  <Txt soft style={{ fontSize: size.small - 1 }}>
                    {[niceDate(l.date, lang), l.unit, l.whatFor, l.receiptLink ? "📎" : ""].filter(Boolean).join(" · ")}
                  </Txt>
                </View>
                <Txt bold style={{ color: l.direction === "In" ? c.in : c.ink }}>
                  {l.direction === "In" ? "+" : "−"}
                  {m(l.amount, l.currency)}
                </Txt>
              </Pressable>
            ))}
          </Ledger>

          <GoldRule />
          <BigButton label={t.shareReport} sub={t.shareReportSub} icon="share" bg={c.honey} fg={c.honeyFg} disabled={busy} onPress={() => void makePdf("share")} />
          <View style={{ flexDirection: "row", gap: 10 }}>
            <BigButton label={t.saveReport} icon="download" bg={c.surface} fg={c.ink} disabled={busy} style={{ flex: 1 }} onPress={() => void makePdf("save")} />
            {Platform.OS === "web" ? (
              <BigButton label={t.printReport} icon="print" bg={c.surface} fg={c.ink} disabled={busy} style={{ flex: 1 }} onPress={() => void makePdf("print")} />
            ) : null}
          </View>
          {pdfNote ? <Txt soft accessibilityLiveRegion="polite">{pdfNote}</Txt> : null}
        </>
      )}
    </Screen>
  );
}

/** A section title in the serif face, over a fine gold rule. */
function LedgerHeading({ children }: { children: string }) {
  const c = useColors();
  return (
    <View style={{ gap: 2, marginTop: 6 }}>
      <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: size.body + 2, color: c.ink }}>{children}</Text>
      <GoldRule />
    </View>
  );
}

/** A ledger page: faint ruled lines, a gold margin line and a gold edge. */
function Ledger({ children, flush }: { children: React.ReactNode; flush?: boolean }) {
  const c = useColors();
  return (
    <Card style={{ gap: 6, padding: flush ? 0 : 14, paddingLeft: flush ? 10 : 24, borderColor: c.honey, borderWidth: 1.5, overflow: "hidden" }}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width="100%" height="100%">
          <Defs>
            <Pattern id="rules" width="8" height="30" patternUnits="userSpaceOnUse">
              <Line x1="0" y1="29.5" x2="8" y2="29.5" stroke={c.honey} strokeOpacity={0.1} strokeWidth={1} />
            </Pattern>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill="url(#rules)" />
          <Line x1="12" y1="0" x2="12" y2="100%" stroke={c.honey} strokeOpacity={0.35} strokeWidth={1} />
          <Line x1="15" y1="0" x2="15" y2="100%" stroke={c.honey} strokeOpacity={0.35} strokeWidth={1} />
        </Svg>
      </View>
      {children}
    </Card>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  filterBar: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1.5, borderRadius: 16, padding: 12, minHeight: 64 },
  chips: { flexDirection: "row", gap: 8, paddingBottom: 4 },
  chip: { borderWidth: 2, borderRadius: 16, paddingVertical: 8, paddingHorizontal: 14 },
  line: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  entry: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12 },
});
