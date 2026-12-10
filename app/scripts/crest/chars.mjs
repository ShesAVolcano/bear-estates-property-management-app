// Per-letter outlines (drawn at origin, baseline y=0) so text can be bent along the ribbon.
// usage: node chars.mjs font.ttf "TEXT" size > glyphs/out.json   (opentype.js needed)
import * as opentype from 'opentype.js/dist/opentype.mjs';
import fs from 'fs';
const [,, font, text, size] = process.argv;
const f = opentype.parse(new Uint8Array(fs.readFileSync(font)).buffer);
const sc = size / f.unitsPerEm;
const out = [];
for (const ch of text) {
  const g = f.charToGlyph(ch);
  const p = g.getPath(0, 0, +size);
  const d = p.toPathData(2).replace(/(-?[\d.]+) (-?[\d.]+) NaN/g, '$1 $2 $1').replace(/(-?[\d.]+) (-?[\d.]+)([LQ])NaN/g, '$1 $2$3$1');
  out.push({ ch, d: ch === ' ' ? '' : d, adv: g.advanceWidth * sc });
}
console.log(JSON.stringify(out));
