// make_media.js - builds the tutorial's simulation figures and video from a REAL
// Icarus Verilog run of tb_sw_display (no hand-drawn results).
//
// Needs: iverilog, vvp, ffmpeg, Node.js with Playwright (Chromium).
// Run from the repository root:   node tutorial/tools/make_media.js
//
// Output (tutorial/media/):
//   waveform.png            - SW, LED, SEG, AN over the 16 test steps (from the VCD)
//   sim_frames.png          - 4 frames of the simulated board, for the document
//   sw_display_simulation.mp4 - ~25 s clip: simulated board + testbench output
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const { chromium } = require('playwright');

const TUT = path.resolve(__dirname, '..');
const OUT = path.join(TUT, 'media');
const WORK = fs.mkdtempSync(path.join(require('os').tmpdir(), 'swdisp-'));
fs.mkdirSync(OUT, { recursive: true });

// ---------- 1. run the real simulation with a waveform dump ----------
fs.writeFileSync(path.join(WORK, 'dump.v'),
  '`timescale 1ns / 1ps\nmodule dump; initial begin $dumpfile("sw.vcd"); $dumpvars(0, tb_sw_display); end endmodule\n');
execSync(`iverilog -g2005 -o ${WORK}/sim -s tb_sw_display -s dump ` +
  `${TUT}/tb_sw_display.v ${TUT}/sw_display.v ${WORK}/dump.v`);
const simText = execSync(`vvp ${WORK}/sim`, { cwd: WORK }).toString();
const tbLines = simText.split('\n').filter(l => /^(ok|FAIL|tb_sw_display)/.test(l));
if (!/PASS \(16\/16\)/.test(simText)) throw new Error('testbench did not pass:\n' + simText);

// ---------- 2. parse the VCD (top-level signals of tb_sw_display) ----------
const vcd = fs.readFileSync(path.join(WORK, 'sw.vcd'), 'utf8').split('\n');
const ids = {}; let scope = [];
for (const l of vcd) {
  const t = l.trim().split(/\s+/);
  if (t[0] === '$scope') scope.push(t[2]);
  if (t[0] === '$upscope') scope.pop();
  if (t[0] === '$var' && scope.length === 1 && ['SW', 'LED', 'SEG', 'AN', 'DP'].includes(t[4])) ids[t[3]] = t[4];
}
const steps = []; let cur = {}, time = 0;
const push = () => { if (cur.SW !== undefined) steps.push({ t: time, ...cur }); };
for (const l of vcd) {
  if (l.startsWith('#')) { push(); time = +l.slice(1); continue; }
  let m = l.match(/^b([01xz]+) (\S+)$/) || l.match(/^([01xz])(\S+)$/);
  if (m && ids[m[2]]) cur = { ...cur, [ids[m[2]]]: m[1] };
}
push();
// keep one state per SW value (the value 10 ns after it changes)
const bySW = new Map();
for (const s of steps) if (!/[xz]/.test(s.SW + s.SEG)) bySW.set(s.SW, s);
const states = [...bySW.values()].sort((a, b) => parseInt(a.SW, 2) - parseInt(b.SW, 2));
const pad = (b, n) => b.padStart(n, '0');
states.forEach(s => { s.SW = pad(s.SW, 4); s.LED = pad(s.LED, 4); s.SEG = pad(s.SEG, 7); s.AN = pad(s.AN, 8); });
if (states.length !== 16) throw new Error('expected 16 states, got ' + states.length);

// ---------- 3. waveform SVG ----------
function waveform() {
  const L = 120, W = 52, H = 34, rows = [['SW[3:0]', s => parseInt(s.SW, 2).toString(16).toUpperCase()],
    ['LED[3:0]', s => parseInt(s.LED, 2).toString(16).toUpperCase()], ['SEG[6:0]', s => s.SEG], ['AN[7:0]', s => s.AN]];
  let g = '';
  rows.forEach(([name, f], r) => {
    const y = 20 + r * (H + 14);
    g += `<text x="8" y="${y + H / 2 + 5}" class="lab">${name}</text>`;
    states.forEach((s, i) => {
      const x = L + i * W, v = f(s);
      g += `<path d="M${x},${y + H / 2} L${x + 5},${y} L${x + W - 5},${y} L${x + W},${y + H / 2} L${x + W - 5},${y + H} L${x + 5},${y + H} Z" class="bus"/>`;
      g += `<text x="${x + W / 2}" y="${y + H / 2 + 4}" class="${v.length > 4 ? 'v sm' : 'v'}">${v}</text>`;
    });
  });
  const yA = 20 + 4 * (H + 14);
  for (let i = 0; i <= 16; i += 2) g += `<text x="${L + i * W}" y="${yA + 4}" class="ax">${i * 10} ns</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${L + 16 * W + 20} ${yA + 14}" width="${L + 16 * W + 20}">
<style>.lab{font:600 14px 'DejaVu Sans Mono',monospace;fill:#1d2027}.bus{fill:#e8f2ff;stroke:#1f5fa8;stroke-width:1.4}
.v{font:600 13px 'DejaVu Sans Mono',monospace;fill:#0b2f5c;text-anchor:middle}.v.sm{font-size:9.5px}.ax{font:11px 'DejaVu Sans',sans-serif;fill:#5b6170;text-anchor:middle}</style>
<rect width="100%" height="100%" fill="#fff"/>${g}</svg>`;
}
const wsvg = waveform();
fs.writeFileSync(path.join(OUT, 'waveform.svg'), wsvg);

// ---------- 4. simulated board frame ----------
// 7-segment digit, SEG[0]=CA .. SEG[6]=CG, active-low (0 = lit)
function digit(x, y, seg) {
  const on = i => seg && seg[6 - i] === '0';
  const P = { a: [10, 0, 50, 10], b: [60, 10, 10, 50], c: [60, 70, 10, 50], d: [10, 120, 50, 10], e: [0, 70, 10, 50], f: [0, 10, 10, 50], g: [10, 60, 50, 10] };
  return Object.entries(P).map(([k, [dx, dy, w, h]], i) =>
    `<rect x="${x + dx}" y="${y + dy}" width="${w}" height="${h}" rx="4" fill="${on(i) ? '#ff3b30' : '#3a1512'}" ${on(i) ? 'filter="url(#glow)"' : ''}/>`).join('');
}
function boardSVG(s) {
  let g = `<rect x="0" y="0" width="660" height="470" rx="18" fill="#7a1c1c"/><rect x="14" y="14" width="632" height="442" rx="12" fill="#8c2323"/>`;
  g += `<text x="330" y="44" text-anchor="middle" class="silk">Nexys A7-100T  (simulated I/O)</text>`;
  g += `<rect x="40" y="66" width="580" height="170" rx="8" fill="#141414"/>`;
  for (let d = 0; d < 8; d++) {                     // AN[7]..AN[0] left to right
    const enabled = s && s.AN[d] === '0';            // AN string is MSB first: index 0 = AN[7]
    g += digit(58 + d * 70, 86, enabled ? s.SEG : null);
    g += `<text x="${93 + d * 70}" y="228" text-anchor="middle" class="silk sm">AN${7 - d}</text>`;
  }
  for (let i = 0; i < 4; i++) {                     // LD3..LD0, SW3..SW0 left to right
    const bit = 3 - i, x = 330 + i * 72, led = s && s.LED[i] === '1', sw = s && s.SW[i] === '1';
    g += `<rect x="${x}" y="268" width="26" height="16" rx="3" fill="${led ? '#36ff6b' : '#1f3a26'}" ${led ? 'filter="url(#glow)"' : ''}/>`;
    g += `<text x="${x + 13}" y="302" text-anchor="middle" class="silk sm">LD${bit}</text>`;
    g += `<rect x="${x + 3}" y="324" width="20" height="70" rx="4" fill="#d9d9d9" stroke="#555"/>`;
    g += `<rect x="${x + 5}" y="${sw ? 328 : 360}" width="16" height="30" rx="3" fill="#2b2b2b"/>`;
    g += `<text x="${x + 13}" y="418" text-anchor="middle" class="silk sm">SW${bit}</text>`;
    g += `<text x="${x + 13}" y="442" text-anchor="middle" class="silk val">${sw ? 1 : 0}</text>`;
  }
  g += `<text x="60" y="300" class="silk">LEDs</text><text x="60" y="370" class="silk">Switches</text><text x="60" y="392" class="silk sm">up = 1</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 660 470"><defs><filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
<style>.silk{font:600 15px 'DejaVu Sans',sans-serif;fill:#f3e9d8}.silk.sm{font-size:12px}.silk.val{font:700 16px 'DejaVu Sans Mono',monospace}</style>${g}</svg>`;
}
const shown = s => { const h = parseInt(s.SW, 2).toString(16).toUpperCase(); return h === 'B' ? 'b' : h === 'D' ? 'd' : h; };
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
function frameHTML(s, nLines, title) {
  const lines = tbLines.slice(0, nLines).slice(-15).map((l, i, a) => `<div class="${i === a.length - 1 && s ? 'cur' : ''}${/PASS/.test(l) ? ' pass' : ''}">${esc(l)}</div>`).join('');
  const sw = s ? s.SW : '----', hex = s ? shown(s) : '';
  return `<html><body style="margin:0;width:1280px;height:720px;background:#0e1116;font-family:'DejaVu Sans',sans-serif;color:#e6e9ef;overflow:hidden">
<div style="display:flex;justify-content:space-between;align-items:center;padding:18px 34px 6px">
 <div style="font-size:26px;font-weight:700">${title}</div>
 <div style="background:#f5a524;color:#111;font-weight:800;padding:6px 14px;border-radius:6px;letter-spacing:1px">SIMULATION</div></div>
<div style="padding:0 34px;font-size:16px;color:#9aa3b2">sw_display.v · Icarus Verilog · every picture below is drawn from the simulated output signals</div>
<div style="display:flex;gap:26px;padding:18px 34px">
 <div style="width:660px">${boardSVG(s)}</div>
 <div style="flex:1">
  <div style="font-size:18px;margin-bottom:8px">Switches <b style="font-family:monospace;font-size:24px;color:#fff">${sw}</b> &nbsp;→&nbsp; display <b style="font-size:30px;color:#ff5a4f">${hex}</b></div>
  <div style="background:#05070a;border:1px solid #2a3240;border-radius:8px;padding:10px 12px;height:410px;font:13.5px/1.5 'DejaVu Sans Mono',monospace;color:#c7cdd8">
   <div style="color:#7d8799">$ vvp sim</div>${lines}</div></div></div>
<div style="position:absolute;bottom:14px;left:34px;font-size:14px;color:#8b94a5">Segments: SEG = 0 means lit (active-low). This is the simulation; the real board clip is recorded separately (Section 8).</div>
<style>.cur{color:#fff;background:#1d3557}.pass{color:#3ddc84;font-weight:700}</style></body></html>`;
}

(async () => {
  const br = await chromium.launch();
  const pg = await br.newPage({ viewport: { width: 1280, height: 720 } });
  // waveform PNG
  await pg.setContent(`<html><body style="margin:0;background:#fff">${wsvg}</body></html>`);
  const box = await (await pg.$('svg')).boundingBox();
  await pg.screenshot({ path: path.join(OUT, 'waveform.png'), clip: box });
  // video frames
  const F = path.join(WORK, 'f'); fs.mkdirSync(F);
  const list = [];
  const shot = async (html, dur) => { const f = path.join(F, `f${String(list.length).padStart(2, '0')}.png`);
    await pg.setContent(html); await pg.screenshot({ path: f }); list.push([f, dur]); };
  await shot(frameHTML(null, 0, 'Tutorial demo: 4 switches → one hex digit'), 2.5);
  for (let i = 0; i < 16; i++) await shot(frameHTML(states[i], i + 1, 'Counting the switches 0000 → 1111'), 1.25);
  await shot(frameHTML(states[15], tbLines.length, 'Result: all 16 values correct'), 3.5);
  // frame strip for the document: 0101, 1010, 1011, 1111
  const pick = ['0101', '1010', '1011', '1111'].map(v => states.find(s => s.SW === v));
  await pg.setViewportSize({ width: 1400, height: 330 });
  await pg.setContent(`<html><body style="margin:0;background:#fff;display:flex;gap:14px;padding:10px;font-family:'DejaVu Sans',sans-serif">${pick.map(s =>
    `<div style="width:335px;text-align:center"><div style="width:335px">${boardSVG(s)}</div><div style="font-size:15px;margin-top:4px">SW = <b style="font-family:monospace">${s.SW}</b> → shows <b>${shown(s)}</b></div></div>`).join('')}</body></html>`);
  await pg.screenshot({ path: path.join(OUT, 'sim_frames.png'), fullPage: true });
  await br.close();
  // video
  const concat = list.map(([f, d]) => `file '${f}'\nduration ${d}`).join('\n') + `\nfile '${list[list.length - 1][0]}'\n`;
  fs.writeFileSync(path.join(WORK, 'list.txt'), concat);
  execSync(`ffmpeg -nostdin -loglevel error -y -f concat -safe 0 -i ${WORK}/list.txt -vf "fps=30,format=yuv420p" -c:v libx264 -crf 22 -movflags +faststart ${OUT}/sw_display_simulation.mp4`);
  fs.writeFileSync(path.join(OUT, 'sim_output.txt'), simText);
  console.log('ok: waveform.png, sim_frames.png, sw_display_simulation.mp4 in', OUT);
})();
