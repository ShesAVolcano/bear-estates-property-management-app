// usage: node render.cjs in.svg out.png width height [scale]
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [,, inp, out, w, h, s] = process.argv;
  const svg = fs.readFileSync(inp, 'utf8');
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +(s || 1) });
  await p.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg style="display:block;width:${w}px;height:${h}px" `)}</body></html>`);
  await p.screenshot({ path: out, omitBackground: true });
  await b.close();
})();
