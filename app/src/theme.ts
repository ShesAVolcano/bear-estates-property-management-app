// Colors, type and sizes from "The Bair Look" style guide.

// "Estate" palette: ivory paper, navy ink, hunter green, oxblood and antique gold.
// Key names are kept from the first look so screens don't change; the comments say what each is now.
const light = {
  bg: "#F7F3EA", // ivory
  surface: "#FFFFFF",
  ink: "#14213D", // navy ink, 15:1 on white
  inkSoft: "#4A5068", // 8:1 on white
  line: "#DED6C4",
  honey: "#C5A253", // antique gold (main buttons, highlights)
  honeyFg: "#14213D",
  in: "#1E5A3A", // hunter green
  inFg: "#FFFFFF",
  out: "#7A1F2B", // oxblood
  outFg: "#FFFFFF",
  sky: "#1F3A68", // deep blue (receipts, links)
  skyFg: "#FFFFFF",
  grape: "#4A3B6B", // aubergine (chosen dates, projects)
  grapeFg: "#FFFFFF",
  berry: "#14213D", // selected choice: navy
  berryFg: "#F7F3EA",
  fur: "#6B4423",
  furDark: "#4A2E16",
  muzzle: "#D9B98A",
  shadow: "rgba(20,33,61,0.9)",
};

// The crest's navy is the app background on every phone, light or dark mode.
const navy: typeof light = {
  bg: "#14213D", // crest navy
  surface: "#1F2F54",
  ink: "#F7F3EA", // ivory text
  inkSoft: "#C9C2AE",
  line: "#34466F",
  honey: "#D8B866",
  honeyFg: "#14213D",
  in: "#7CC69A",
  inFg: "#14213D",
  out: "#E89A9A",
  outFg: "#14213D",
  sky: "#9DB8E6",
  skyFg: "#14213D",
  grape: "#C2B3E0",
  grapeFg: "#14213D",
  berry: "#D8B866",
  berryFg: "#14213D",
  fur: "#8A5A30",
  furDark: "#5E3B1C",
  muzzle: "#E2C79C",
  shadow: "rgba(0,0,0,0.8)",
};

export type Colors = typeof light;

/** The ivory palette is kept for printouts and future use; screens use the navy palette. */
export const ivory = light;

export function useColors(): Colors {
  return navy;
}

export const fonts = {
  // Playfair Display (a classic serif) for titles; Atkinson Hyperlegible keeps numbers and buttons easy to read.
  display: "PlayfairDisplay_700Bold",
  displayBold: "AtkinsonHyperlegible_700Bold",
  body: "AtkinsonHyperlegible_400Regular",
  bodyBold: "AtkinsonHyperlegible_700Bold",
};

/** Sizes in points. Body is 22 per the build plan (style guide minimum is 19). */
export const size = {
  amount: 48,
  title: 30,
  button: 26,
  body: 22,
  small: 18,
  tap: 64,
  bigButton: 84,
  gap: 14,
  radius: 14,
  border: 2,
};

/** One jewel tone per house, in sheet order, so tiles and entries match. */
export const houseColors = (c: Colors) => [c.sky, c.in, c.out, c.grape, c.ink, c.honey];
export const houseColorsFg = (c: Colors) => [c.skyFg, c.inFg, c.outFg, c.grapeFg, c.bg, c.honeyFg];
