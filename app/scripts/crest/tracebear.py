# Traces the pencil bear from a photo of the family drawing into vector layers.
# Usage: python3 tracebear.py out.json photo.jpg   (crop box below is for the original 1200x1600 photo)
import numpy as np, potrace, json, sys
from PIL import Image, ImageFilter
from scipy import ndimage as ndi
SRC = sys.argv[2] if len(sys.argv) > 2 else 'drawing.jpg'  # photo of the second drawing
im = Image.open(SRC).convert('L').crop((600, 270, 940, 790))
S = 3
im = im.resize((im.width * S, im.height * S), Image.LANCZOS)
g = np.asarray(im).astype(float)
bg = ndi.gaussian_filter(ndi.grey_dilation(g, size=(91, 91)), 60)
flat = np.clip(g / np.maximum(bg, 1) , 0, 1.2)       # 1.0 = paper
dark = 1 - np.clip(flat, 0, 1)                      # 0 paper .. 1 black
H, W = dark.shape
yy, xx = np.mgrid[0:H, 0:W]
# erase the letter B (rings at the left of the crop)
scale = S / 2.0  # coordinates below were measured on a 2x view
def m(v): return v * scale
eraseB = ((xx < m(78)) & (yy < m(520))) | (((xx + m(10)) ** 2 + (yy - m(720)) ** 2 < m(205) ** 2) & (xx < m(200)))
dark[eraseB] = 0
# silhouette: anything shaded, closed and hole-filled, biggest piece
outline = ndi.gaussian_filter(dark, 1.5) > 0.2
outline = ndi.binary_dilation(outline, iterations=5*S)
filled = ndi.binary_fill_holes(outline)
lab, n = ndi.label(filled)
sizes = ndi.sum(filled, lab, range(1, n + 1))
sil = lab == (1 + int(np.argmax(sizes)))
sil = ndi.binary_erosion(sil, iterations=4*S)
sil = ndi.binary_opening(sil, iterations=3*S)
sil = ndi.gaussian_filter(sil.astype(float), 2.5*S) > 0.5
# pencil marks inside the bear
d = ndi.gaussian_filter(dark, 0.8)
hatch = (d > 0.24) & sil
lines = (d > 0.34)
lines = lines & ndi.binary_dilation(sil, iterations=2*S)
# the pale face: the whole face inside the line the drawing puts behind the eye and under the jaw
# (outline measured on a 2x view of the crop)
from PIL import ImageDraw
FACE = [(242, 122), (300, 94), (360, 72), (395, 64), (407, 100), (400, 124), (386, 142), (362, 156),
        (347, 176), (340, 202), (314, 202), (284, 192), (262, 178), (250, 160), (240, 136)]
fm = Image.new('L', (W, H), 0)
ImageDraw.Draw(fm).polygon([(m(x), m(y)) for x, y in FACE], fill=255)
face = sil & (np.asarray(fm) > 0)
def trace(mask, turd=4):
    bm = potrace.Bitmap(~mask)
    path = bm.trace(turdsize=turd*S, alphamax=1.0, opticurve=True, opttolerance=0.3)
    out = []
    for curve in path:
        sp = curve.start_point; seg = [f'M{sp.x:.1f} {sp.y:.1f}']
        for s in curve.segments:
            if s.is_corner:
                seg.append(f'L{s.c.x:.1f} {s.c.y:.1f} L{s.end_point.x:.1f} {s.end_point.y:.1f}')
            else:
                seg.append(f'C{s.c1.x:.1f} {s.c1.y:.1f} {s.c2.x:.1f} {s.c2.y:.1f} {s.end_point.x:.1f} {s.end_point.y:.1f}')
        out.append(' '.join(seg) + 'Z')
    return ' '.join(out)
res = {'w': W, 'h': H, 'sil': trace(sil, 20), 'hatch': trace(hatch, 3), 'lines': trace(lines, 3), 'face': trace(face, 10)}
# eye position: darkest blob in the face box above the face area
eye_box = (yy > m(70)) & (yy < m(130)) & (xx > m(350)) & (xx < m(400))
ys, xs = np.nonzero(eye_box & (d > 0.3))
res['eye'] = [float(xs.mean()), float(ys.mean())] if len(xs) else [m(375), m(108)]
json.dump(res, open(sys.argv[1], 'w'))
pass
print(W, H, {k: len(v) for k, v in res.items() if isinstance(v, str)}, res['eye'])
