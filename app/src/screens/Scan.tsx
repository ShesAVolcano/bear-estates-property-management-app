// "Snap a receipt": Bair Bear reads the photo, then the usual Money In / Money Out screens open with
// everything it found already filled in, for the person to check and record.
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, View } from "react-native";
import type { ScanGuess } from "../api";
import { Bear } from "../components/Bear";
import { LocalImage } from "../components/LocalImage";
import { BigButton, Card, Screen, Txt } from "../components/ui";
import { useT } from "../hooks";
import { deletePhoto, getReceiptPhoto } from "../photos";
import { readReceipt, type ScanProblem } from "../scan";
import { play } from "../sounds";
import { size, useColors } from "../theme";
import type { Direction, Entry } from "../types";

/** What the Money In / Money Out screens start from after a receipt was read. */
export interface ScanPrefill {
  entry: Partial<Entry> & { id: string; photoUri: string };
  /** Bear's one-line explanation, shown on the check screen. "" when the person enters it themselves. */
  why: string;
}

export function fromGuess(id: string, photoUri: string, g: ScanGuess): ScanPrefill {
  return {
    entry: {
      id,
      photoUri,
      property: g.property,
      unit: g.unit,
      amount: g.amount,
      currency: g.currency,
      date: g.date || undefined,
      category: g.category,
      paymentMethod: g.paymentMethod,
      project: g.project,
      whatFor: g.whatFor,
    },
    why: g.why,
  };
}

export function Scan({
  id,
  photoUri: firstUri,
  onExit,
  onReady,
}: {
  id: string;
  photoUri: string;
  onExit: () => void;
  onReady: (direction: Direction, prefill: ScanPrefill) => void;
}) {
  const t = useT();
  const c = useColors();
  const [uri, setUri] = useState(firstUri);
  const [phase, setPhase] = useState<{ name: "reading" } | { name: "ask"; guess: ScanGuess } | { name: "problem"; problem: ScanProblem }>({ name: "reading" });
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    setPhase({ name: "reading" });
    void readReceipt(uri, "").then((r) => {
      if (!live.current) return;
      if ("problem" in r) {
        play("aww");
        return setPhase({ name: "problem", problem: r.problem });
      }
      if (r.guess.direction) {
        play("page");
        return onReady(r.guess.direction, fromGuess(id, uri, r.guess));
      }
      setPhase({ name: "ask", guess: r.guess });
    });
    return () => {
      live.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri]);

  const leave = () => {
    deletePhoto(uri);
    onExit();
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      leave();
      return true;
    });
    return () => sub.remove();
  });

  const go = (d: Direction, guess?: ScanGuess) => {
    onReady(d, guess ? fromGuess(id, uri, guess) : { entry: { id, photoUri: uri }, why: "" });
  };

  const photo = <LocalImage uri={uri} style={{ width: 200, height: 250, borderRadius: 14, alignSelf: "center" }} resizeMode="contain" accessibilityLabel={t.photoAdded} />;

  if (phase.name === "reading") {
    return (
      <Screen title={t.scanReading} mood="read" onBack={leave} speak={`${t.scanReading} ${t.scanReadingSub}`}>
        <Card style={{ alignItems: "center", gap: 14 }}>
          {photo}
          <ActivityIndicator size="large" color={c.honey} />
          <Txt soft style={{ textAlign: "center" }}>{t.scanReadingSub}</Txt>
        </Card>
        <View style={{ alignItems: "center" }}>
          <Bear mood="read" size={96} bob />
        </View>
      </Screen>
    );
  }

  const inOut = (guess?: ScanGuess) => (
    <>
      <BigButton label={t.moneyIn} icon="up" bg={c.in} fg={c.inFg} onPress={() => go("In", guess)} />
      <BigButton label={t.moneyOut} icon="down" bg={c.out} fg={c.outFg} onPress={() => go("Out", guess)} />
    </>
  );

  if (phase.name === "ask") {
    return (
      <Screen title={t.scanInOrOut} mood="confused" onBack={leave}>
        <Card style={{ alignItems: "center", gap: 12 }}>
          {photo}
          {phase.guess.why ? <Txt style={{ textAlign: "center" }}>{phase.guess.why}</Txt> : null}
        </Card>
        {inOut(phase.guess)}
      </Screen>
    );
  }

  const message = {
    offline: t.scanOffline,
    not_set_up: t.scanNotSetUp,
    busy: t.scanBusy,
    too_many: t.scanTooMany,
    unreadable: t.scanUnreadable,
    not_receipt: t.scanNotReceipt,
  }[phase.problem];
  return (
    <Screen title={t.snapReceipt} mood="sad" onBack={leave} speak={message}>
      <Card style={{ alignItems: "center", gap: 12 }}>
        {photo}
        <Txt style={{ textAlign: "center" }}>{message}</Txt>
      </Card>
      <Txt bold>{t.enterMyself}</Txt>
      {inOut()}
      <BigButton
        label={t.scanTryAgain}
        icon="camera"
        bg={c.surface}
        fg={c.ink}
        height={size.tap + 8}
        sound={null}
        onPress={async () => {
          const next = await getReceiptPhoto("camera", `${id}-${Date.now()}`);
          if (!next) return;
          play("snap");
          deletePhoto(uri);
          setUri(next);
        }}
      />
    </Screen>
  );
}
