const { chromium } = require('playwright'); const fs=require('fs');
(async () => {
  const b = await chromium.launch();
  for (const n of ['system','datapath','fsm','timing']) {
    const svg = fs.readFileSync(`/home/user/mnist-fpga/docs/report/fig/${n}.svg`,'utf8');
    const p = await b.newPage({ deviceScaleFactor: 3 });
    await p.setContent(`<html><body style="margin:0;background:#fff">${svg}</body></html>`);
    const el = await p.$('svg'); const bb = await el.boundingBox();
    await el.screenshot({ path: `img/${n}.png` });
    console.log(n, Math.round(bb.width), Math.round(bb.height));
  }
  await b.close();
})();
