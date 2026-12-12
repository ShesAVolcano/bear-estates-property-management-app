// The Money In / Money Out path: one question per screen, big tiles, a Back button everywhere.
import { randomUUID } from "expo-crypto";
import { useEffect, useMemo, useState } from "react";
import { BackHandler, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { api } from "../api";
import { Bear } from "../components/Bear";
import { LocalImage } from "../components/LocalImage";
import { BigButton, Card, GoldRule, Screen, Sheet, Tile, Txt } from "../components/ui";
import { HOME_CURRENCY } from "../config";
import { daysAgo, isoDate, money, niceDate, parseAmount, pressKey, readAmountText } from "../format";
import { useT } from "../hooks";
import { deletePhoto, getReceiptPhoto } from "../photos";
import { play, tap } from "../sounds";
import { byUse, getState, noteUse, upsertOutbox, useCount, useStore } from "../store";
import { schedule } from "../sync";
import { NewCategory, NewProject, ProjectPicker } from "./Extras";
import type { ScanPrefill } from "./Scan";
import { fonts, houseColors, houseColorsFg, size, useColors } from "../theme";
import type { AppConfig, Direction, Entry } from "../types";

type Step = "house" | "unit" | "amount" | "category" | "method" | "whose" | "whoGot" | "review";

/** Projects still under way (a status like Done or Finished means it's over). */
const isOpenProject = (status: string) => !/done|complete|finish|closed|cancel|termin|listo|cerrad/i.test(status);

const FEE_METHODS = ["wise", "paypal", "card", "bank transfer"];
const UNDO_SECONDS = 10;

export function Flow({
  direction,
  prefill,
  onExit,
  onSaved,
}: {
  direction: Direction;
  /** After "Snap a receipt": what Bair Bear read. Only the questions it couldn't answer are asked. */
  prefill?: ScanPrefill;
  onExit: () => void;
  onSaved: (id: string) => void;
}) {
  const t = useT();
  const c = useColors();
  const config = useStore((s) => s.config) as AppConfig;
  const session = useStore((s) => s.session)!;
  const settings = useStore((s) => s.settings);
  const lang = settings.lang;
  const me = settings.onBehalfOf || session.name;

  const scanned = !!prefill;
  const [draft, setDraft] = useState<Entry>(() => {
    const p: Partial<Entry> = prefill?.entry ?? {};
    const house = config.properties.find((h) => h.name === p.property);
    const unit = house?.units.find((u) => u.name === p.unit);
    return {
      id: p.id ?? randomUUID(),
      date: p.date || isoDate(),
      direction,
      property: p.property ?? "",
      unit: p.unit ?? "",
      category: p.category ?? "",
      amount: p.amount ?? 0,
      currency: p.currency || unit?.currency || house?.currency || HOME_CURRENCY,
      paymentMethod: p.paymentMethod ?? "",
      person: me,
      whose: "",
      whatFor: p.whatFor ?? "",
      project: p.project ?? "",
      fee: null,
      receiptLink: "",
      onBehalfOf: settings.onBehalfOf,
      photoUri: p.photoUri,
    };
  });
  const [amountText, setAmountText] = useState(() => (prefill?.entry.amount ? String(prefill.entry.amount) : ""));
  const [feeText, setFeeText] = useState("");
  const [allCats, setAllCats] = useState(false);
  const stepsFor = (d: Entry): Step[] => {
    const house = config.properties.find((p) => p.name === d.property);
    const s: Step[] = ["house"];
    // Only ask "Which unit?" when the house really has more than one.
    if (!house || house.units.length > 1) s.push("unit");
    s.push("amount", "category", "method", direction === "Out" ? "whose" : "whoGot", "review");
    return s;
  };
  // After a receipt was read, a question counts as answered once it has an answer. "Who received it"
  // starts as the person themselves; "whose money" always needs asking.
  const answered = (step: Step, d: Entry) =>
    ({ house: !!d.property, unit: !!d.unit, amount: d.amount > 0, category: !!d.category, method: !!d.paymentMethod, whose: !!d.whose, whoGot: !!d.person, review: false })[step];
  const firstOpen = (d: Entry, after = -1) => {
    const list = stepsFor(d);
    const i = list.findIndex((s, n) => n > after && (s === "review" || !answered(s, d)));
    return i < 0 ? list.length - 1 : i;
  };
  const [stepIdx, setStepIdx] = useState(() => (scanned ? firstOpen(draft) : 0));
  const [returnToReview, setReturnToReview] = useState(false);
  const [rate, setRate] = useState<number | null>(null);
  const [details, setDetails] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  const [monthly, setMonthly] = useState(false);
  const [side, setSide] = useState<null | "newCategory" | "project" | "newProject">(null);

  const property = config.properties.find((p) => p.name === draft.property);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const steps: Step[] = useMemo(() => stepsFor(draft), [property, direction, config.projects]);
  const step = steps[Math.min(stepIdx, steps.length - 1)];

  const set = (patch: Partial<Entry>) => setDraft((d) => ({ ...d, ...patch }));
  const go = (to: Step) => setStepIdx(steps.indexOf(to));
  /** On to the next question. `d` is the entry with the answer just given (state updates later). */
  const next = (d: Entry = draft) => {
    if (returnToReview) {
      setReturnToReview(false);
      return setStepIdx(stepsFor(d).indexOf("review"));
    }
    if (scanned) return setStepIdx(firstOpen(d, stepsFor(d).indexOf(step)));
    setStepIdx((i) => Math.min(i + 1, steps.length - 1));
  };
  /** Records an answer and moves on. */
  const answer = (patch: Partial<Entry>) => {
    const d = { ...draft, ...patch };
    setDraft(d);
    next(d);
  };
  const back = () => {
    if (side) return setSide(side === "newProject" && step !== "category" ? "project" : null);
    if (stepIdx === 0) {
      deletePhoto(draft.photoUri);
      return onExit();
    }
    setReturnToReview(false);
    setStepIdx((i) => i - 1);
  };
  const change = (to: Step) => {
    setReturnToReview(true);
    go(to);
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      back();
      return true;
    });
    return () => sub.remove();
  });

  // "About $X today" for other currencies. Only a hint; the sheet keeps the original money.
  useEffect(() => {
    setRate(null);
    if (draft.currency === HOME_CURRENCY) return;
    let live = true;
    api
      .rate(session.key, draft.currency, HOME_CURRENCY)
      .then((r) => live && setRate(r.rate))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [draft.currency, session.key]);

  const pos: [number, number] = [stepIdx + 1, steps.length];
  const amount = parseAmount(amountText);
  const where = [draft.property, draft.unit && draft.unit !== config.sharedUnitLabel ? draft.unit : ""].filter(Boolean).join(", ");
  const colors = houseColors(c);
  const colorsFg = houseColorsFg(c);
  // After a receipt was read, each remaining question reminds the person which receipt it's about.
  const scanSub = scanned && draft.amount ? [money(draft.amount, draft.currency, lang), draft.whatFor].filter(Boolean).join(" · ") : undefined;

  if (side === "newCategory") {
    return (
      <NewCategory
        direction={direction}
        onBack={back}
        onDone={(cat) => {
          setSide(null);
          answer({ category: cat.name });
        }}
      />
    );
  }
  if (side === "project") {
    return (
      <ProjectPicker
        property={draft.property}
        current={draft.project}
        onBack={back}
        onNew={() => setSide("newProject")}
        onPick={(name) => {
          set({ project: name });
          setSide(null);
        }}
      />
    );
  }
  if (side === "newProject") {
    return (
      <NewProject
        property={draft.property}
        unit={draft.unit}
        where={where}
        date={draft.date}
        onBack={back}
        onDone={(name) => {
          set({ project: name });
          setSide(null);
        }}
      />
    );
  }

  if (step === "house") {
    return (
      <Screen title={t.whichHouse} sub={scanSub} step={pos} mood="happy" onBack={back}>
        <View style={styles.grid}>
          {byUse(config.properties, "property", (p) => p.name).map((p) => (
            <Tile
              key={p.name}
              label={p.name}
              sub={[p.alsoCalled, p.country].filter(Boolean).join(" · ")}
              color={colors[config.properties.indexOf(p) % colors.length]}
              colorFg={colorsFg[config.properties.indexOf(p) % colorsFg.length]}
              selected={draft.property === p.name}
              style={styles.half}
              onPress={() => {
                const changed = draft.property !== p.name;
                // A one-unit house fills its unit in by itself; the unit step is skipped.
                const only = p.units.length === 1 ? p.units[0] : null;
                // A currency read off the receipt stays; otherwise the house's own currency.
                const keepCurrency = !changed || (scanned && !!prefill?.entry.currency);
                const d: Entry = {
                  ...draft,
                  property: p.name,
                  unit: only ? only.name : changed ? "" : draft.unit,
                  currency: keepCurrency ? draft.currency : only?.currency || p.currency || HOME_CURRENCY,
                  // A project belongs to one house.
                  project: changed && draft.project && !config.projects.some((x) => x.name === draft.project && (!x.property || x.property === p.name)) ? "" : draft.project,
                };
                setDraft(d);
                // A new house may change which steps exist, so always continue in order from here.
                setReturnToReview(false);
                if (scanned) setStepIdx(firstOpen(d, 0));
                else setStepIdx(1);
              }}
            />
          ))}
        </View>
      </Screen>
    );
  }

  if (step === "unit" && property) {
    return (
      <Screen title={t.whichUnit} sub={`${property.name}`} step={pos} mood="happy" onBack={back}>
        {byUse(property.units, "unit", (u) => `${property.name}|${u.name}`).map((u) => (
          <Tile
            key={u.name}
            label={u.name}
            sub={u.tenant || undefined}
            selected={draft.unit === u.name}
            onPress={() => answer({ unit: u.name, currency: scanned && prefill?.entry.currency ? draft.currency : u.currency || draft.currency })}
          />
        ))}
        <Tile
          label={t.wholeProperty}
          sub={config.sharedUnitLabel}
          selected={draft.unit === config.sharedUnitLabel}
          onPress={() => answer({ unit: config.sharedUnitLabel })}
        />
      </Screen>
    );
  }

  if (step === "amount") {
    const currencies = Array.from(new Set([draft.currency, ...byUse(config.currencies, "currency", (x) => x)]));
    const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"];
    return (
      <Screen
        title={direction === "In" ? t.howMuchIn : t.howMuchOut}
        sub={`${where}`} step={pos}
        mood="count"
        onBack={back}
        footer={
          <BigButton
            label={t.next}
            bg={c.honey}
            fg={c.honeyFg}
            disabled={!amount}
            onPress={() => answer({ amount: amount ?? 0 })}
          />
        }
      >
        <Card>
          <Txt soft bold style={{ fontSize: size.small }}>{t.currency}</Txt>
          <View style={styles.row}>
            {currencies.map((cur) => (
              <Pressable
                key={cur}
                accessibilityRole="button"
                accessibilityState={{ selected: draft.currency === cur }}
                onPressIn={tap}
                onPress={() => {
                  set({ currency: cur });
                }}
                style={[
                  styles.cur,
                  { borderColor: c.ink, backgroundColor: draft.currency === cur ? c.honey : c.surface },
                ]}
              >
                <Text style={{ fontFamily: fonts.displayBold, fontSize: size.body, color: draft.currency === cur ? c.honeyFg : c.ink }}>{cur}</Text>
              </Pressable>
            ))}
          </View>
          <Text
            accessibilityLiveRegion="polite"
            style={{ fontFamily: fonts.displayBold, fontSize: size.amount, color: c.ink, marginTop: 6 }}
            adjustsFontSizeToFit
            numberOfLines={1}
          >
            {amount ? money(amount, draft.currency, lang) : money(0, draft.currency, lang)}
          </Text>
          {amount && rate ? <Txt soft style={{ fontSize: size.small }}>{t.aboutUsd(money(amount * rate, HOME_CURRENCY, lang))}</Txt> : null}
          {!amount ? <Txt soft style={{ fontSize: size.small }}>{t.typeAmount}</Txt> : null}
        </Card>
        <View style={styles.keypad}>
          {keys.map((k) => (
            <Pressable
              key={k}
              accessibilityRole="button"
              accessibilityLabel={k === "del" ? "Delete" : k === "." ? "Point" : k}
              onPressIn={tap}
              onPress={() => {
                setAmountText((s) => pressKey(s, k));
              }}
              style={({ pressed }) => [
                styles.key,
                { borderColor: c.ink, backgroundColor: k === "del" ? c.line : c.surface, transform: [{ translateY: pressed ? 3 : 0 }] },
              ]}
            >
              <Text style={{ fontFamily: fonts.displayBold, fontSize: 36, color: c.ink }}>{k === "del" ? "⌫" : k}</Text>
            </Pressable>
          ))}
        </View>
      </Screen>
    );
  }

  if (step === "category") {
    const side = direction === "In" ? "in" : "out";
    // This person's usual categories come first; one they picked from "More choices" before joins the main list.
    const sorted = byUse(config.categories, "category", (x) => `${direction}|${x.name}`);
    const first = sorted.filter((x) => x.side === side || x.side === "both" || useCount("category", `${direction}|${x.name}`) > 0);
    const rest = sorted.filter((x) => !first.includes(x));
    const shown = allCats ? [...first, ...rest] : first;
    const openProjects = property ? config.projects.filter((p) => p.property === property.name && isOpenProject(p.status)) : [];
    return (
      <Screen title={direction === "In" ? t.whatForIn : t.whatForOut} sub={`${money(draft.amount, draft.currency, lang)}`} step={pos} mood="happy" onBack={back}>
        {/* Projects sit at the top so they're easy to see: tap one to file this under it (tap again to clear). */}
        {property ? (
          <View style={styles.projects}>
            <Txt bold>{t.project}</Txt>
            {openProjects.map((p) => (
              <Tile
                key={p.name}
                label={p.name}
                sub={[p.unit, p.status].filter(Boolean).join(" · ") || undefined}
                selected={draft.project === p.name}
                onPress={() => set({ project: draft.project === p.name ? "" : p.name })}
              />
            ))}
            <BigButton label={`+ ${t.newProject}`} bg={c.grape} fg={c.grapeFg} height={size.tap} onPress={() => setSide("newProject")} />
          </View>
        ) : null}
        <View style={styles.grid}>
          {shown.map((cat) => (
            <Tile
              key={cat.name}
              label={cat.name}
              style={styles.half}
              selected={draft.category === cat.name}
              onPress={() => answer({ category: cat.name })}
            />
          ))}
        </View>
        {!allCats && rest.length ? <BigButton label={t.moreChoices} bg={c.surface} fg={c.ink} height={size.tap} onPress={() => setAllCats(true)} /> : null}
        <BigButton label={`+ ${t.newCategory}`} bg={c.grape} fg={c.grapeFg} height={size.tap + 8} onPress={() => setSide("newCategory")} />
      </Screen>
    );
  }

  if (step === "method") {
    return (
      <Screen title={t.howMoved} sub={scanSub} step={pos} mood="happy" onBack={back}>
        <View style={styles.grid}>
          {byUse(config.paymentMethods, "method", (m) => m).map((m) => (
            <Tile
              key={m}
              label={m}
              style={styles.half}
              selected={draft.paymentMethod === m}
              onPress={() => answer({ paymentMethod: m })}
            />
          ))}
        </View>
      </Screen>
    );
  }

  if (step === "whose") {
    return (
      <Screen title={t.whoPaid} sub={scanSub} step={pos} mood="count" onBack={back}>
        <Tile label={t.myPocket} sub={`${me} · ${t.myPocketSub}`} selected={draft.whose === "own"} onPress={() => answer({ whose: "own", person: me })} />
        <Tile label={t.propertyMoney} sub={t.propertyMoneySub} selected={draft.whose === "property"} onPress={() => answer({ whose: "property", person: me })} />
      </Screen>
    );
  }

  if (step === "whoGot") {
    const names = byUse(Array.from(new Set([me, ...config.familyNames])), "person", (n) => n);
    return (
      <Screen title={t.whoGot} sub={scanSub} step={pos} mood="happy" onBack={back}>
        <View style={styles.grid}>
          {names.map((n) => (
            <Tile key={n} label={n} style={styles.half} selected={draft.person === n} onPress={() => answer({ person: n })} />
          ))}
        </View>
      </Screen>
    );
  }

  // Review
  const showFee = FEE_METHODS.includes(draft.paymentMethod.toLowerCase());
  const dateChoices = [0, 1, 2, 3, 4, 5, 6].map((n) => daysAgo(n));
  const dateText = (() => {
    const n = dateChoices.indexOf(draft.date);
    return n === 0 ? t.today : n === 1 ? t.yesterday : niceDate(draft.date, lang);
  })();
  // Note, project and fee stay folded away until asked for.
  const showDetails = details;
  const summary: [string, string, Step][] = [
    [direction === "In" ? t.moneyIn : t.moneyOut, money(draft.amount, draft.currency, lang), "amount"],
    [t.lblHouse, where || "-", "house"],
    [t.lblCategory, draft.category, "category"],
    [t.lblMethod, draft.paymentMethod, "method"],
    direction === "In"
      ? [t.lblWhoGot, draft.person, "whoGot"]
      : [t.lblWhoPaid, draft.whose === "own" ? `${t.myPocket} (${draft.person})` : t.propertyMoney, "whose"],
  ];

  const send = () => {
    const fee = readAmountText(feeText);
    const entry: Entry = { ...draft, fee: showFee ? fee : null, whatFor: draft.whatFor.trim(), project: draft.project.trim() };
    noteUse(entry);
    upsertOutbox({ entry, status: "waiting", sendAfter: Date.now() + UNDO_SECONDS * 1000, createdAt: Date.now(), tries: 0, by: getState().session?.name, monthly });
    schedule(); // send right after the Undo window closes
    onSaved(entry.id);
  };

  return (
    <Screen
      title={t.checkIt}
      step={pos}
      mood="read"
      onBack={back}
      speak={[t.checkIt, ...summary.map(([k, v]) => `${k}: ${v}`)].join(". ")}
      footer={<BigButton label={t.sendIt} icon="send" bg={c.honey} fg={c.honeyFg} sound={null} onPress={send} />}
    >
      {scanned && prefill?.why ? (
        <Card style={{ flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: c.honey }}>
          <Bear mood="read" size={56} />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt bold style={{ color: c.honeyFg }}>{t.scanBearSays}</Txt>
            <Txt style={{ color: c.honeyFg, fontSize: size.small + 1 }}>{prefill.why}</Txt>
            <Txt style={{ color: c.honeyFg, fontSize: size.small }}>{t.scanCheck}</Txt>
          </View>
        </Card>
      ) : null}
      <Card style={{ gap: 4, padding: 0 }}>
        {summary.map(([k, v, s], i) => (
          <Pressable
            key={k}
            accessibilityRole="button"
            accessibilityLabel={`${k}: ${v}. ${t.change}`}
            onPress={() => change(s)}
            style={[styles.sumRow, { borderTopColor: c.line, borderTopWidth: i ? 2 : 0 }]}
          >
            <View style={{ flex: 1 }}>
              <Txt soft style={{ fontSize: size.small }}>{k}</Txt>
              <Txt bold style={i === 0 ? { fontFamily: fonts.displayBold, fontSize: 32, lineHeight: 38, color: direction === "In" ? c.in : c.out } : undefined}>
                {v}
              </Txt>
            </View>
            <Txt bold style={{ color: c.sky, fontSize: size.small }}>{t.change}</Txt>
          </Pressable>
        ))}
      </Card>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t.date}: ${dateText}. ${t.change}`}
        onPressIn={tap}
        onPress={() => setDateOpen(true)}
        style={[styles.sumRow, styles.projectRow, { borderColor: c.ink, backgroundColor: c.surface }]}
      >
        <View style={{ flex: 1 }}>
          <Txt soft style={{ fontSize: size.small }}>{t.date}</Txt>
          <Txt bold>{dateText}</Txt>
        </View>
        <Txt bold style={{ color: c.sky, fontSize: size.small }}>{t.change}</Txt>
      </Pressable>
      <Sheet open={dateOpen} title={t.pickDate} onClose={() => setDateOpen(false)}>
        <View style={styles.row}>
        {dateChoices.map((d, n) => (
          <Pressable
            key={d}
            accessibilityRole="button"
            accessibilityState={{ selected: draft.date === d }}
            onPressIn={tap}
            onPress={() => {
              set({ date: d });
              setDateOpen(false);
            }}
            style={[styles.pill, { borderColor: c.ink, backgroundColor: draft.date === d ? c.grape : c.surface }]}
          >
            <Text style={{ fontFamily: fonts.bodyBold, fontSize: size.small, color: draft.date === d ? c.grapeFg : c.ink }}>
              {n === 0 ? t.today : n === 1 ? t.yesterday : niceDate(d, lang)}
            </Text>
          </Pressable>
        ))}
      </View>
      </Sheet>

      {scanned ? (
        <>
          <Txt bold>{t.whatFor}</Txt>
          <TextInput
            value={draft.whatFor}
            onChangeText={(v) => set({ whatFor: v })}
            placeholder={t.notePlaceholder}
            placeholderTextColor={c.inkSoft}
            accessibilityLabel={t.whatFor}
            multiline
            maxLength={500}
            style={[styles.input, { borderColor: c.ink, backgroundColor: c.surface, color: c.ink }]}
          />
        </>
      ) : null}

      <Txt bold>{t.receipt}</Txt>
      {draft.photoUri ? (
        <Card style={{ alignItems: "center", gap: 10 }}>
          <LocalImage uri={draft.photoUri} style={{ width: 180, height: 220, borderRadius: 12 }} resizeMode="cover" accessibilityLabel={t.photoAdded} />
          <BigButton
            label={t.removePhoto}
            icon="trash"
            bg={c.surface}
            fg={c.ink}
            height={size.tap}
            onPress={() => {
              deletePhoto(draft.photoUri);
              set({ photoUri: undefined });
            }}
          />
        </Card>
      ) : (
        <View style={{ gap: 12 }}>
          <BigButton
            label={t.addPhoto}
            icon="camera"
            bg={c.sky}
            fg={c.skyFg}
            height={size.tap + 8}
            sound={null}
            onPress={async () => {
              const uri = await getReceiptPhoto("camera", draft.id);
              if (uri) {
                play("snap");
                set({ photoUri: uri });
              }
            }}
          />
          <BigButton
            label={t.choosePhoto}
            icon="image"
            bg={c.surface}
            fg={c.ink}
            height={size.tap + 8}
            onPress={async () => {
              const uri = await getReceiptPhoto("library", draft.id);
              if (uri) set({ photoUri: uri });
            }}
          />
        </View>
      )}

      <GoldRule />
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: showDetails }}
        onPressIn={tap}
        onPress={() => setDetails(!showDetails)}
        style={[styles.sumRow, styles.projectRow, { borderColor: c.honey, backgroundColor: "transparent" }]}
      >
        <View style={{ flex: 1 }}>
          <Txt bold>{showDetails ? t.fewerDetails : t.moreDetails}</Txt>
          {!showDetails ? <Txt soft style={{ fontSize: size.small }}>{t.moreDetailsSub}</Txt> : null}
        </View>
        <Txt bold style={{ color: c.honey, fontSize: size.body }}>{showDetails ? "−" : "+"}</Txt>
      </Pressable>
      {showDetails ? (
        <>
      <Txt bold>{t.projectRow}</Txt>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t.projectRow}: ${draft.project || t.noProject}. ${t.change}`}
        onPressIn={tap}
        onPress={() => {
          setSide("project");
        }}
        style={[styles.sumRow, styles.projectRow, { borderColor: c.ink, backgroundColor: draft.project ? c.grape : c.surface }]}
      >
        <Txt bold style={{ flex: 1, color: draft.project ? c.grapeFg : c.ink }}>{draft.project || t.noProject}</Txt>
        <Txt bold style={{ color: draft.project ? c.grapeFg : c.sky, fontSize: size.small }}>{t.change}</Txt>
      </Pressable>

      {!scanned ? <Txt bold>{t.note}</Txt> : null}
      {!scanned ? <TextInput
        value={draft.whatFor}
        onChangeText={(v) => set({ whatFor: v })}
        placeholder={t.notePlaceholder}
        placeholderTextColor={c.inkSoft}
        multiline
        maxLength={500}
        style={[styles.input, { borderColor: c.ink, backgroundColor: c.surface, color: c.ink }]}
      /> : null}

      {showFee ? (
        <>
          <Txt bold>{`${t.fee} (${draft.currency})`}</Txt>
          <Txt soft style={{ fontSize: size.small }}>{t.feeHint}</Txt>
          <TextInput
            value={feeText}
            onChangeText={(v) => setFeeText(v.replace(/[^0-9.,]/g, ""))}
            keyboardType="decimal-pad"
            placeholder="0.00"
            placeholderTextColor={c.inkSoft}
            style={[styles.input, { borderColor: c.ink, backgroundColor: c.surface, color: c.ink, minHeight: size.tap }]}
          />
        </>
      ) : null}

      <Tile
        label={t.monthlyRow}
        sub={t.monthlySub(Number(draft.date.slice(8, 10)))}
        selected={monthly}
        onPress={() => setMonthly(!monthly)}
      />
        </>
      ) : null}

      <View style={{ alignItems: "flex-end" }}>
        <Bear mood="count" size={56} />
      </View>
    </Screen>
  );
}

/** For tests and the Done screen: is this item still inside its Undo window? */
export function canUndo(id: string): boolean {
  const item = getState().outbox.find((x) => x.entry.id === id);
  return !!item && item.status === "waiting" && item.sendAfter > Date.now();
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  half: { flexGrow: 1, flexBasis: "45%" },
  projects: { gap: 8, paddingBottom: 12, marginBottom: 4, borderBottomWidth: 1, borderColor: "#0001" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 6 },
  cur: { minHeight: 52, minWidth: 76, paddingHorizontal: 14, borderWidth: size.border, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  keypad: { flexDirection: "row", flexWrap: "wrap", gap: 10, justifyContent: "space-between" },
  key: { flexBasis: "30%", flexGrow: 1, minHeight: 72, borderWidth: size.border, borderRadius: 18, alignItems: "center", justifyContent: "center", borderBottomWidth: size.border + 3 },
  projectRow: { borderWidth: size.border, borderRadius: 16 },
  sumRow: { flexDirection: "row", alignItems: "center", gap: 10, padding: 14, minHeight: size.tap },
  pill: { minHeight: 52, paddingHorizontal: 14, borderWidth: size.border, borderRadius: 999, justifyContent: "center" },
  input: { borderWidth: size.border, borderRadius: 16, padding: 12, fontSize: size.body, fontFamily: fonts.body, minHeight: 90, textAlignVertical: "top" },
});
