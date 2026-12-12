const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(); const p = await b.newPage();
  for (const f of process.argv.slice(2)) { await p.goto('file://' + f, { waitUntil: 'load' });
    await p.pdf({ path: f.replace('.html', '.pdf'), format: 'A4', printBackground: true, margin: { top: '14mm', bottom: '14mm', left: '13mm', right: '13mm' } }); }
  await b.close(); })();
