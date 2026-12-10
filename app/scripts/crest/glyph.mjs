import * as opentype from '/tmp/work/node_modules/opentype.js/dist/opentype.mjs';
import fs from 'fs';
// usage: node glyph.mjs font.ttf CHAR size x y  -> prints path d and bbox
const [,, font, ch, size, x, y] = process.argv;
const f = opentype.parse(new Uint8Array(fs.readFileSync(font)).buffer);
const p = f.getPath(ch, +x, +y, +size);
const bb = p.getBoundingBox();
console.log(JSON.stringify({d: p.toPathData(2), bb}));
