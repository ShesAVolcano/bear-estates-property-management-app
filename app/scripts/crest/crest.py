#!/usr/bin/env python3
# Bair Crest generator. Run from app/: python3 scripts/crest/crest.py /tmp/crest-out
# then render PNGs with: node scripts/crest/render.cjs <in.svg> <out.png> <w> <h> [scale] (needs Playwright).
# glyphs/ holds letter outlines taken from Cinzel Decorative, UnifrakturCook and UnifrakturMaguntia (SIL Open Font License) via glyph.mjs.
"""Builds the Bair Crest SVGs: full crest, app icon, and the illuminated B."""
import json, math, os, random, sys

W = os.path.join(os.path.dirname(os.path.abspath(__file__)), "glyphs") + "/"
NAVY = "#14213D"
GOLD = "#C5A253"
GOLD_D = "#9C7A2E"
GOLD_L = "#E8D08F"
IVORY = "#F7F3EA"
OX = "#7A1F2B"
FUR = "#6B4A33"
FUR_D = "#3A2214"
FUR_L = "#8A5A36"
MUZ = "#E8D5B2"


def glyph(name):
    return json.load(open(W + name + ".json"))


def fit(g, x, y, w=None, h=None):
    """transform that places glyph bbox at x,y scaled to width w or height h."""
    bb = g["bb"]
    gw, gh = bb["x2"] - bb["x1"], bb["y2"] - bb["y1"]
    s = (w / gw) if w else (h / gh)
    return f'translate({x:.1f} {y:.1f}) scale({s:.4f}) translate({-bb["x1"]:.1f} {-bb["y1"]:.1f})', gw * s, gh * s


# ---------- the bear: traced straight from the pencil bear in the family's second drawing.
# tracebear.py turns the photo into vector layers: silhouette, fur strokes, outline and pale face.
TRACED = json.load(open(W + "traced-bear.json"))
BEAR_EYE = (TRACED["eye"][0], TRACED["eye"][1], 12)
BEAR_HATCH = "#3A2416"
BEAR_LINE = "#24150C"


def bear():
    t = TRACED
    return "\n".join([
        f'<path d="{t["sil"]}" fill="{FUR}" fill-rule="evenodd"/>',
        f'<path d="{t["face"]}" fill="{MUZ}"/>',
        f'<path d="{t["hatch"]}" fill="{BEAR_HATCH}" fill-rule="evenodd" opacity="0.9"/>',
        f'<path d="{t["lines"]}" fill="{BEAR_LINE}" fill-rule="evenodd"/>',
    ])


# ---------- stone sphere ----------
def sphere(cx, cy, r, seed=3):
    random.seed(seed)
    o = [f'''<defs>
<radialGradient id="stone{seed}" cx="0.36" cy="0.32" r="0.78">
  <stop offset="0" stop-color="#A39A8C"/><stop offset="0.45" stop-color="#7D7468"/>
  <stop offset="0.85" stop-color="#554D44"/><stop offset="1" stop-color="#3E3832"/>
</radialGradient>
<clipPath id="sclip{seed}"><circle cx="{cx}" cy="{cy}" r="{r}"/></clipPath>
</defs>''']
    # ground shadow
    o.append(f'<ellipse cx="{cx + r*0.1:.1f}" cy="{cy + r*0.96:.1f}" rx="{r*0.95:.1f}" ry="{r*0.16:.1f}" fill="#2A3B22" opacity="0.35"/>')
    o.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="url(#stone{seed})"/>')
    g = [f'<g clip-path="url(#sclip{seed})">']
    # lichen patches (pale, like the photo)
    for _ in range(9):
        a = random.uniform(0, 2 * math.pi); d = random.uniform(0.15, 0.85) * r
        x = cx + math.cos(a) * d; y = cy + math.sin(a) * d
        g.append(f'<ellipse cx="{x:.1f}" cy="{y:.1f}" rx="{random.uniform(.08,.18)*r:.1f}" ry="{random.uniform(.05,.12)*r:.1f}" fill="#B8B3A0" opacity="{random.uniform(.18,.35):.2f}" transform="rotate({random.uniform(0,180):.0f} {x:.1f} {y:.1f})"/>')
    # gabbro speckles
    for _ in range(int(r * 2.2)):
        a = random.uniform(0, 2 * math.pi); d = math.sqrt(random.random()) * r
        x = cx + math.cos(a) * d; y = cy + math.sin(a) * d
        light = random.random() < 0.55
        g.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{random.uniform(.5,1.6)*r/70:.2f}" fill="{"#D9D3C4" if light else "#2B2621"}" opacity="{random.uniform(.35,.8):.2f}"/>')
    # soft darker moss band at bottom
    g.append(f'<ellipse cx="{cx}" cy="{cy + r*0.85:.1f}" rx="{r*1.1:.1f}" ry="{r*0.35:.1f}" fill="#4A4A2E" opacity="0.35"/>')
    g.append('</g>')
    o += g
    o.append(f'<ellipse cx="{cx - r*0.35:.1f}" cy="{cy - r*0.42:.1f}" rx="{r*0.28:.1f}" ry="{r*0.16:.1f}" fill="#fff" opacity="0.18" transform="rotate(-30 {cx - r*0.35:.1f} {cy - r*0.42:.1f})"/>')
    o.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="#2E2924" stroke-width="3"/>')
    return "\n".join(o)


SHIELD = "M60 120 C150 106 250 100 300 96 C350 100 450 106 540 120 L540 380 C540 520 440 610 300 664 C160 610 60 520 60 380 Z"
SHIELD_IN = "M80 140 C165 127 255 121 300 118 C345 121 435 127 520 140 L520 380 C520 508 428 590 300 640 C172 590 80 508 80 380 Z"


def rays(cx, cy):
    o = []
    for ang in (-58, -30, 0, 30, 58):
        a = math.radians(ang - 90)
        x1, y1 = cx + math.cos(a) * 70, cy + math.sin(a) * 70
        x2, y2 = cx + math.cos(a) * 150, cy + math.sin(a) * 150
        # tapered lozenge ray
        px, py = -math.sin(a) * 11, math.cos(a) * 11
        mx, my = (x1 + x2) / 2, (y1 + y2) / 2
        o.append(f'<path d="M{x1:.1f} {y1:.1f} Q{mx+px:.1f} {my+py:.1f} {x2:.1f} {y2:.1f} Q{mx-px:.1f} {my-py:.1f} {x1:.1f} {y1:.1f} Z" fill="{GOLD_L}" stroke="{GOLD_D}" stroke-width="3"/>')
    return "\n".join(o)


def ribbon_text(chars, y, width=404, track=3.0, cap=45):
    """Lay the letters along the middle of the arched ribbon, each turned to follow the curve."""
    p0, c, p2 = 36, 4, 36  # y offsets of the band's middle line: ends, control point, ends
    total = sum(ch["adv"] for ch in chars) + track * (len(chars) - 1)
    k = width / total
    x = 300 - width / 2
    out = []
    for ch in chars:
        w = ch["adv"] * k
        cx = x + w / 2
        t = (cx - 64) / 472
        cy = y + (1 - t) ** 2 * p0 + 2 * t * (1 - t) * c + t ** 2 * p2
        slope = (2 * (1 - t) * (c - p0) + 2 * t * (p2 - c)) / 472
        ang = math.degrees(math.atan(slope))
        if ch["d"]:
            out.append(f'<path d="{ch["d"]}" fill="{NAVY}" transform="translate({cx:.1f} {cy:.1f}) rotate({ang:.2f}) '
                       f'scale({k:.4f}) translate({-ch["adv"] / 2:.1f} {cap / 2:.1f})"/>')
        x += w + track * k
    return "".join(out)


def ribbon(y, text=True):
    chars = json.load(open(W + "bair_estates_chars.json"))
    for ch in chars:
        if ch["ch"] == " ":
            ch["adv"] = 30
    o = [
        # back tails
        f'<path d="M70 {y+22} L10 {y+30} L36 {y+56} L14 {y+86} L92 {y+80} Z" fill="{GOLD_D}" stroke="{NAVY}" stroke-width="3.5" stroke-linejoin="round"/>',
        f'<path d="M530 {y+22} L590 {y+30} L564 {y+56} L586 {y+86} L508 {y+80} Z" fill="{GOLD_D}" stroke="{NAVY}" stroke-width="3.5" stroke-linejoin="round"/>',
        # front band, gently arched
        f'<path d="M64 {y+6} Q300 {y-26} 536 {y+6} L536 {y+66} Q300 {y+34} 64 {y+66} Z" fill="{GOLD}" stroke="{NAVY}" stroke-width="4" stroke-linejoin="round"/>',
        f'<path d="M78 {y+14} Q300 {y-16} 522 {y+14}" stroke="{GOLD_L}" stroke-width="3" fill="none" opacity="0.8"/>',
    ]
    if text:
        o.append(ribbon_text(chars, y))
    return "\n".join(o)


def peak_range(peaks, base, fill, snow_depth):
    """A jagged range through the given peaks, each with a snow cap that ends in a zigzag."""
    pts = [(60, base)] + peaks + [(540, base)]
    d = "M" + " L".join(f"{x} {y}" for x, y in pts) + " L540 700 L60 700 Z"
    o = [f'<path d="{d}" fill="{fill}" stroke="#6E7F93" stroke-width="2" stroke-linejoin="round"/>']
    for i, (px, py) in enumerate(peaks):
        lx, ly = pts[i]
        rx, ry = pts[i + 2]
        if ly <= py or ry <= py:
            continue

        def along(ax, ay, t):
            return px + (ax - px) * t, py + (ay - py) * t
        x1, y1 = along(lx, ly, min(snow_depth / (ly - py), 0.6))
        x2, y2 = along(rx, ry, min(snow_depth / (ry - py), 0.6))
        zz = []
        for k in range(1, 5):
            t = k / 5
            zz.append(f"{x1 + (x2 - x1) * t:.1f} {y1 + (y2 - y1) * t + (7 if k % 2 else -3):.1f}")
        o.append(f'<path d="M{px} {py} L{x2:.1f} {y2:.1f} L{" L".join(reversed(zz))} L{x1:.1f} {y1:.1f} Z" '
                 f'fill="#FFFFFF" stroke="#C9D3DE" stroke-width="1.5" stroke-linejoin="round"/>')
    return "\n".join(o)


def mountains():
    far = peak_range([(96, 214), (150, 290), (230, 236), (300, 300), (390, 250), (450, 296), (518, 208)],
                     330, "#B9C3CF", 46)
    return far


def heliconia(x, y, s, flip=False):
    """Stylized heliconia: a curving stem with alternating red bracts tipped in yellow, and a long leaf."""
    sx = -s if flip else s
    o = [f'<g transform="translate({x:.1f} {y:.1f}) scale({sx:.3f} {s:.3f})">']
    o.append(f'<path d="M0 0 C-30 -20 -70 -40 -100 -90 C-80 -60 -40 -34 4 -12 Z" fill="#3F7A4A" stroke="{NAVY}" stroke-width="3" stroke-linejoin="round"/>')
    o.append(f'<path d="M0 0 C-6 -30 -10 -70 -4 -118" stroke="#2C5A36" stroke-width="5" fill="none" stroke-linecap="round"/>')
    for k in range(5):
        yy = -28 - k * 19
        side = -1 if k % 2 else 1
        o.append(f'<path d="M-5 {yy} C{side*18} {yy-2} {side*34} {yy-14} {side*42} {yy-28} C{side*26} {yy-22} {side*10} {yy-16} -4 {yy-10} Z" '
                 f'fill="#D7263D" stroke="{NAVY}" stroke-width="2.5" stroke-linejoin="round"/>')
        o.append(f'<path d="M{side*30} {yy-20} L{side*42} {yy-28} L{side*36} {yy-15} Z" fill="#F6C445"/>')
    o.append('</g>')
    return "".join(o)


def bird_of_paradise(x, y, s, flip=False):
    """Stylized bird of paradise: green beak-like spathe, orange crest, blue arrow petal, paddle leaf."""
    sx = -s if flip else s
    o = [f'<g transform="translate({x:.1f} {y:.1f}) scale({sx:.3f} {s:.3f})">']
    o.append(f'<path d="M0 0 C20 -30 40 -70 70 -100 C76 -86 60 -60 52 -50 C40 -30 20 -10 6 4 Z" fill="#3F7A4A" stroke="{NAVY}" stroke-width="3" stroke-linejoin="round"/>')
    o.append(f'<path d="M2 0 C6 -30 10 -54 12 -70" stroke="#2C5A36" stroke-width="5" fill="none" stroke-linecap="round"/>')
    o.append(f'<path d="M12 -70 C34 -78 64 -84 96 -82 C70 -72 40 -64 14 -62 Z" fill="#4E8A55" stroke="{NAVY}" stroke-width="2.5" stroke-linejoin="round"/>')
    o.append(f'<path d="M16 -66 C40 -72 66 -78 92 -81" stroke="#C23B6B" stroke-width="2" fill="none"/>')
    for (ax, ay, bx, by) in [(30, -74, 18, -122), (40, -76, 46, -126), (52, -78, 76, -118), (62, -78, 98, -106)]:
        o.append(f'<path d="M{ax} {ay} C{ax-6} {(ay+by)/2} {bx-4} {by+10} {bx} {by} C{bx+6} {by+14} {ax+10} {(ay+by)/2} {ax+6} {ay} Z" '
                 f'fill="#F28C28" stroke="{NAVY}" stroke-width="2.5" stroke-linejoin="round"/>')
    o.append(f'<path d="M44 -78 C54 -98 66 -108 80 -112 C72 -100 62 -90 52 -78 Z" fill="#2E5BBA" stroke="{NAVY}" stroke-width="2.5" stroke-linejoin="round"/>')
    o.append('</g>')
    return "".join(o)


def tropical(cx, cy, r):
    """Heliconia and bird of paradise growing out from under the stone sphere."""
    base = cy + r * 0.9
    return "\n".join([
        heliconia(cx - r * 1.5, base - 6, 0.85),
        heliconia(cx - r * 0.75, base + 2, 1.15),
        bird_of_paradise(cx + r * 1.25, base - 8, 0.85),
        bird_of_paradise(cx + r * 0.55, base + 2, 1.15),
    ])


def field_and_b(include_sphere=True):
    B = glyph("crestB")
    trB, bw, bh = fit(B, 128, 196, h=226)
    o = [
        f'<defs><clipPath id="field"><path d="{SHIELD_IN}"/></clipPath>'
        f'<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FBEFC8"/><stop offset="1" stop-color="{IVORY}"/></linearGradient></defs>',
        f'<path d="{SHIELD}" fill="{NAVY}" stroke="{GOLD}" stroke-width="10" stroke-linejoin="round"/>',
        f'<g clip-path="url(#field)">',
        f'<rect x="60" y="100" width="480" height="560" fill="url(#sky)"/>',
        # sun glow behind B
        f'<circle cx="250" cy="300" r="120" fill="#FCE7A6" opacity="0.6"/>',
        mountains(),
        # near hills
        f'<path d="M60 478 C160 452 240 460 300 470 C360 460 440 452 540 478 L540 700 L60 700 Z" fill="#7C9A6E"/>',
        f'<path d="M60 520 C160 500 240 506 300 512 C360 506 440 500 540 520 L540 700 L60 700 Z" fill="#6A8A5C"/>',
        '</g>',
        f'<path d="{SHIELD_IN}" fill="none" stroke="{GOLD}" stroke-width="3"/>',
        # the B: gold with navy outline and a highlight offset
        f'<g transform="{trB}"><path d="{B["d"]}" fill="{NAVY}" transform="translate(5 5)" opacity="0.35"/>'
        f'<path d="{B["d"]}" fill="{GOLD}" stroke="{NAVY}" stroke-width="7" stroke-linejoin="round"/>'
        f'<path d="{B["d"]}" fill="none" stroke="{GOLD_L}" stroke-width="2.5" transform="translate(-3 -3)" opacity="0.9"/></g>',
    ]
    return "\n".join(o), (128, 196, bw, bh)


BEAR_AT = None


def crest(icon=False):
    global BEAR_AT
    body, (bx, by, bw, bh) = field_and_b()
    parts = []
    if not icon:
        parts.append(rays(300, 120))
    parts.append(body)
    # bear stands right of the B, paws on its bowl
    BEAR_AT = (317, 172, 0.2)
    parts.append(f'<g transform="translate({BEAR_AT[0]} {BEAR_AT[1]}) scale({BEAR_AT[2]})">{bear()}</g>')
    parts.append(f'<g clip-path="url(#field)">{tropical(292, 528, 68)}</g>')
    parts.append(sphere(292, 528, 68))
    if not icon:
        parts.append(ribbon(632))
    return "\n".join(parts)


def crest_svg():
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -40 600 790" width="600" height="790">{crest()}</svg>'


def icon_svg(bg=True):
    # square icon: shield only, centred, with navy background
    inner = crest(icon=True)
    bgr = f'<rect width="1024" height="1024" fill="{NAVY}"/>' if bg else ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">{bgr}'
            f'<g transform="translate(512 548) scale(1.36) translate(-300 -380)">{inner}</g></svg>')


def mascot_ts():
    """The crest as an XML string in the app mascot's 200x220 box, plus where the bear's eye lands."""
    inner = crest(icon=True)
    k, tx, ty = 0.355, 100, 111
    xml = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 220">'
           f'<g transform="translate({tx} {ty}) scale({k}) translate(-300 -380)">{inner}</g></svg>')
    bx, by, bs = BEAR_AT
    ex = (bx + BEAR_EYE[0] * bs - 300) * k + tx
    ey = (by + BEAR_EYE[1] * bs - 380) * k + ty
    er = BEAR_EYE[2] * bs * k
    return ("// Generated by scripts/crest/crest.py from the Bair Crest artwork. Do not edit by hand.\n"
            f"export const CREST_XML = {json.dumps(xml)};\n"
            f"/** The bear's eye in the 200x220 mascot box, so moods can draw over it. */\n"
            f"export const CREST_EYE = {{ x: {ex:.2f}, y: {ey:.2f}, r: {er:.2f} }};\n"
            f'export const CREST_FUR = "{FUR}";\n')


def fg_svg():
    inner = crest(icon=True)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">'
            f'<g transform="translate(512 530) scale(1.02) translate(-300 -380)">{inner}</g></svg>')


if __name__ == "__main__":
    out = sys.argv[1]
    open(out + "/bair-crest.svg", "w").write(crest_svg())
    open(out + "/bair-crest-icon.svg", "w").write(icon_svg())
    open(out + "/bair-crest-icon-fg.svg", "w").write(fg_svg())
    open(out + "/crestArt.ts", "w").write(mascot_ts())
