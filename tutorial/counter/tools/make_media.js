// make_media.js - figures + simulation video for the debounced-counter tutorial,
// drawn from a REAL Icarus Verilog run of tb_btn_counter (no hand-drawn results).
//
// Needs: iverilog, vvp, ffmpeg, Node.js with Playwright (Chromium).
// Run from the repository root:   node tutorial/counter/tools/make_media.js
// Options: --rtl <file>  use another btn_counter.v;  --out <dir>  write somewhere else
//
// Output (tutorial/counter/media/):
//   sim_output.txt, waveform.png, sim_frames.png, btn_counter_simulation.mp4
const fs = require('fs'), path = require('path'), os = require('os'), { execSync } = require('child_process');
const { chromium } = require('playwright');

const HERE = path.resolve(__dirname, '..');              // tutorial/counter
const ROOT = path.resolve(HERE, '..', '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? path.resolve(process.argv[i + 1]) : d; };
const RTL = arg('--rtl', path.join(HERE, 'btn_counter.v'));
const OUT = arg('--out', path.join(HERE, 'media'));
if (/^\s*\/\/\s*assign raw_pulse = \.\.\./m.test(fs.readFileSync(RTL, "utf8"))) throw new Error(`${RTL} is still the skeleton: fill in the TODOs first.`);
fs.mkdirSync(OUT, { recursive: true });
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'btncnt-'));

// ---------- 1. real simulation with a VCD ----------
fs.writeFileSync(path.join(WORK, 'dump.v'),
  '`timescale 1ns / 1ps\nmodule dump; initial begin $dumpfile("btn.vcd"); $dumpvars(0, tb_btn_counter); end endmodule\n');
execSync(`iverilog -g2005 -o ${WORK}/sim -s tb_btn_counter -s dump ${HERE}/tb_btn_counter.v ${RTL} ${ROOT}/rtl/debounce.v ${WORK}/dump.v`);
const simText = execSync(`vvp ${WORK}/sim`, { cwd: WORK }).toString();
fs.writeFileSync(path.join(OUT, 'sim_output.txt'), simText);
if (!/tb_btn_counter: PASS/.test(simText)) throw new Error('testbench did not PASS:\n' + simText);
const tbLines = simText.split('\n').filter(l => /^(ok|FAIL|tb_btn_counter)/.test(l));

// ---------- 2. parse the VCD ----------
const want = { 1: ['rst_n', 'btn', 'sw0'], 2: ['raw_pulse', 'clean_pulse', 'step', 'count'] };
const ids = {}, scope = [];
const vcd = fs.readFileSync(path.join(WORK, 'btn.vcd'), 'utf8').split('\n');
for (const l of vcd) {
  const t = l.trim().split(/\s+/);
  if (t[0] === '$scope') scope.push(t[2]);
  if (t[0] === '$upscope') scope.pop();
  if (t[0] === '$var') {
    const d = scope.length;
    if ((d === 1 && want[1].includes(t[4])) || (d === 2 && scope[1] === 'dut' && want[2].includes(t[4]))) ids[t[3]] = t[4];
  }
}
const changes = { rst_n: [], btn: [], sw0: [], raw_pulse: [], clean_pulse: [], step: [], count: [] };
let time = 0;
for (const l of vcd) {
  if (l.startsWith('#')) { time = +l.slice(1) / 1000; continue; }        // ps -> ns
  const m = l.match(/^b([01xz]+) (\S+)$/) || l.match(/^([01xz])(\S+)$/);
  if (m && ids[m[2]]) {
    const n = ids[m[2]], v = /[xz]/.test(m[1]) ? null : parseInt(m[1], 2);
    const arr = changes[n];
    if (!arr.length || arr[arr.length - 1].v !== v) arr.push({ t: time, v });
  }
}
const at = (n, t) => { let v = null; for (const c of changes[n]) { if (c.t <= t) v = c.v; else break; } return v; };
const END = time;

// ---------- 3. waveform: raw press vs debounced press ----------
const tSw0Off = changes.sw0.find(c => c.v === 0).t;
const rawPress = changes.btn.find(c => c.t >= tSw0Off && c.v === 1).t;
const rstUp = changes.rst_n.find(c => c.v === 1).t;
const rstAgain = changes.rst_n.find(c => c.t > tSw0Off && c.v === 0).t;   // CPU_RESETN after the raw press
const SPAN = 515;                                                          // one press, ends before the reset
const debPress = changes.btn.find(c => c.t > rstUp && c.v === 1).t;
function panel(t0, title, x0) {
  const W = 540, sig = [['BTNC', 'btn', 0], ['raw_pulse', 'raw_pulse', 0], ['clean_pulse', 'clean_pulse', 0], ['count', 'count', 1]];
  const X = t => x0 + 110 + (t - (t0 - 20)) * (W / (SPAN + 20));
  let g = `<text x="${x0 + 110 + W / 2}" y="18" class="ttl">${title}</text>`;
  sig.forEach(([lab, n, bus], r) => {
    const y = 34 + r * 46, H = 26;
    g += `<text x="${x0}" y="${y + 18}" class="lab">${lab}</text>`;
    const cs = changes[n].filter(c => c.t >= t0 - 20 && c.t <= t0 + SPAN);
    const pts = [{ t: t0 - 20, v: at(n, t0 - 20) }, ...cs, { t: t0 + SPAN, v: null }];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = X(pts[i].t), b = X(pts[i + 1].t), v = pts[i].v;
      if (bus) {
        g += `<path d="M${a},${y + H / 2} L${a + 3},${y} L${b - 3},${y} L${b},${y + H / 2} L${b - 3},${y + H} L${a + 3},${y + H} Z" class="bus"/>`;
        if (b - a > 14) g += `<text x="${(a + b) / 2}" y="${y + H / 2 + 5}" class="bv">${v === null ? '' : v.toString(16).toUpperCase()}</text>`;
      } else {
        const yy = v ? y : y + H;
        g += `<path d="M${a},${yy} L${b},${yy}" class="${n === 'btn' ? 'w' : 'p'}"/>`;
        if (i + 1 < pts.length - 1 && pts[i + 1].v !== v) g += `<path d="M${b},${y} L${b},${y + H}" class="${n === 'btn' ? 'w' : 'p'}"/>`;
      }
    }
  });
  for (let k = 0; k <= 500; k += 100) g += `<text x="${X(t0 + k)}" y="${34 + 4 * 46 + 4}" class="ax">+${k} ns</text>`;
  return g;
}
const wsvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1330 230" width="1330">
<style>.lab{font:600 13px 'DejaVu Sans Mono',monospace;fill:#1d2027}.ttl{font:700 14px 'DejaVu Sans',sans-serif;fill:#1d2027;text-anchor:middle}
.w{stroke:#1d2027;stroke-width:1.8;fill:none}.p{stroke:#d9472b;stroke-width:1.8;fill:none}.bus{fill:#e8f2ff;stroke:#1f5fa8;stroke-width:1.3}
.bv{font:700 13px 'DejaVu Sans Mono',monospace;fill:#0b2f5c;text-anchor:middle}.ax{font:11px 'DejaVu Sans',sans-serif;fill:#5b6170;text-anchor:middle}</style>
<rect width="100%" height="100%" fill="#fff"/>
${panel(rawPress, 'SW0 = 0 (raw): one bouncy press → count jumps', 0)}
${panel(debPress, 'SW0 = 1 (debounced): one bouncy press → +1', 670)}
</svg>`;

// ---------- 4. board drawing ----------
function digit(x, y, seg) {
  const on = i => seg !== null && seg[6 - i] === '0';
  const P = [[10, 0, 50, 10], [60, 10, 10, 50], [60, 70, 10, 50], [10, 120, 50, 10], [0, 70, 10, 50], [0, 10, 10, 50], [10, 60, 50, 10]];
  return P.map(([dx, dy, w, h], i) => `<rect x="${x + dx}" y="${y + dy}" width="${w}" height="${h}" rx="4" fill="${on(i) ? '#ff3b30' : '#3a1512'}" ${on(i) ? 'filter="url(#glow)"' : ''}/>`).join('');
}
const SEGTAB = ['1000000', '1111001', '0100100', '0110000', '0011001', '0010010', '0000010', '1111000', '0000000', '0010000', '0001000', '0000011', '1000110', '0100001', '0000110', '0001110'];
function board(st) {                         // st: {count, btn, sw0, rst_n}
  const c = st.count === null ? 0 : st.count, seg = SEGTAB[c];
  let g = `<rect x="0" y="0" width="660" height="470" rx="18" fill="#7a1c1c"/><rect x="14" y="14" width="632" height="442" rx="12" fill="#8c2323"/>
<text x="330" y="44" text-anchor="middle" class="silk">Nexys A7-100T  (simulated I/O)</text><rect x="40" y="62" width="580" height="170" rx="8" fill="#141414"/>`;
  for (let d = 0; d < 8; d++) { g += digit(58 + d * 70, 82, d === 7 ? seg : null); g += `<text x="${93 + d * 70}" y="224" text-anchor="middle" class="silk sm">AN${7 - d}</text>`; }
  for (let i = 0; i < 4; i++) {
    const bit = 3 - i, x = 70 + i * 62, on = (c >> bit) & 1;
    g += `<rect x="${x}" y="262" width="26" height="16" rx="3" fill="${on ? '#36ff6b' : '#1f3a26'}" ${on ? 'filter="url(#glow)"' : ''}/><text x="${x + 13}" y="296" text-anchor="middle" class="silk sm">LD${bit}</text>`;
  }
  const sw = st.sw0 === 1;
  g += `<rect x="90" y="330" width="22" height="70" rx="4" fill="#d9d9d9" stroke="#555"/><rect x="93" y="${sw ? 334 : 366}" width="16" height="30" rx="3" fill="#2b2b2b"/>
<text x="101" y="420" text-anchor="middle" class="silk sm">SW0</text><text x="101" y="444" text-anchor="middle" class="silk val">${sw ? 1 : 0}</text>
<text x="135" y="360" class="silk sm">${sw ? 'debounce ON' : 'raw (no debounce)'}</text>`;
  const pressed = st.btn === 1;
  g += `<circle cx="470" cy="360" r="38" fill="#2a2a2a"/><circle cx="470" cy="360" r="${pressed ? 24 : 28}" fill="${pressed ? '#9aa0a6' : '#d0d4d8'}" stroke="#111" stroke-width="2"/>
<text x="470" y="424" text-anchor="middle" class="silk">BTNC ${pressed ? '(down)' : ''}</text>`;
  const rst = st.rst_n === 0;
  g += `<circle cx="580" cy="300" r="20" fill="${rst ? '#ff6b6b' : '#c0392b'}" stroke="#111" stroke-width="2"/><text x="580" y="336" text-anchor="middle" class="silk sm">CPU RESET${rst ? ' (down)' : ''}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 660 470"><defs><filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
<style>.silk{font:600 15px 'DejaVu Sans',sans-serif;fill:#f3e9d8}.silk.sm{font-size:12px}.silk.val{font:700 16px 'DejaVu Sans Mono',monospace}</style>${g}</svg>`;
}
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function frame(st, log, title, foot) {
  const hex = st.count === null ? '' : st.count.toString(16).toUpperCase();
  return `<html><body style="margin:0;width:1280px;height:720px;background:#0e1116;font-family:'DejaVu Sans',sans-serif;color:#e6e9ef;overflow:hidden;position:relative">
<div style="display:flex;justify-content:space-between;align-items:center;padding:18px 34px 6px"><div style="font-size:26px;font-weight:700">${title}</div>
<div style="background:#f5a524;color:#111;font-weight:800;padding:6px 14px;border-radius:6px;letter-spacing:1px">SIMULATION</div></div>
<div style="padding:0 34px;font-size:16px;color:#9aa3b2">btn_counter.v + debounce.v · Icarus Verilog · drawn from the simulated signals (debounce wait shortened to 4 clocks)</div>
<div style="display:flex;gap:26px;padding:18px 34px"><div style="width:660px">${board(st)}</div>
<div style="flex:1"><div style="font-size:19px;margin-bottom:8px">count = <b style="font-size:34px;color:#ff5a4f">${hex}</b> &nbsp; <span style="color:#9aa3b2">${st.sw0 === 1 ? 'SW0 = 1, debounced' : 'SW0 = 0, raw'}</span></div>
<div style="background:#05070a;border:1px solid #2a3240;border-radius:8px;padding:10px 12px;height:400px;font:14px/1.55 'DejaVu Sans Mono',monospace;color:#c7cdd8">${log.slice(-15).map((l, i, a) => `<div style="${i === a.length - 1 ? 'color:#fff;background:#1d3557' : ''}${/PASS/.test(l) ? ';color:#3ddc84;font-weight:700' : ''}">${esc(l)}</div>`).join('')}</div></div></div>
<div style="position:absolute;bottom:14px;left:34px;font-size:14px;color:#8b94a5">${foot}</div></body></html>`;
}

// ---------- 5. events -> frames ----------
const evTimes = [...new Set(['btn', 'count', 'sw0', 'rst_n'].flatMap(n => changes[n].map(c => c.t)))].filter(t => t > 0).sort((a, b) => a - b);
const stAt = t => ({ count: at('count', t), btn: at('btn', t), sw0: at('sw0', t), rst_n: at('rst_n', t) });

(async () => {
  const br = await chromium.launch(), pg = await br.newPage({ viewport: { width: 1340, height: 240 } });
  await pg.setContent(`<html><body style="margin:0;background:#fff">${wsvg}</body></html>`);
  await pg.screenshot({ path: path.join(OUT, 'waveform.png'), clip: await (await pg.$('svg')).boundingBox() });

  await pg.setViewportSize({ width: 1280, height: 720 });
  const F = path.join(WORK, 'f'); fs.mkdirSync(F); const list = [], log = [];
  const shot = async (html, d) => { const f = path.join(F, `f${String(list.length).padStart(3, '0')}.png`); await pg.setContent(html); await pg.screenshot({ path: f }); list.push([f, d]); };
  const foot = 'Real board: the bounce takes about 1–5 ms and the debounce wait is 10 ms. Record the real board separately (Section 8).';
  await shot(frame(stAt(0), ['$ vvp sim'], 'Debounced button counter', foot), 2.5);
  let prev = stAt(0);
  for (let i = 0; i < evTimes.length; i++) {
    const t = evTimes[i] + 0.001, s = stAt(t), T = `${evTimes[i].toFixed(0).padStart(5)} ns`;
    if (s.rst_n !== prev.rst_n) log.push(`${T}  CPU_RESETN = ${s.rst_n}`);
    if (s.sw0 !== prev.sw0) log.push(`${T}  SW0 = ${s.sw0}  (${s.sw0 ? 'debounce on' : 'raw'})`);
    if (s.btn !== prev.btn) log.push(`${T}  BTNC = ${s.btn}`);
    if (s.count !== prev.count && s.count !== null) log.push(`${T}  count ${prev.count === null ? '-' : prev.count.toString(16).toUpperCase()} -> ${s.count.toString(16).toUpperCase()}`);
    prev = s;
    const gap = (i + 1 < evTimes.length ? evTimes[i + 1] : END) - evTimes[i];
    const title = s.sw0 === 1 ? 'Debounce ON: one press = +1' : 'Debounce OFF: bounces are counted';
    await shot(frame(s, log, title, foot), gap > 150 ? 1.1 : 0.35);
  }
  await shot(frame(prev, [...log, ...tbLines.slice(-1)], 'Testbench result', foot), 3.5);

  // frames for the document: after debounced press 1, 3, raw jump, reset
  const pick = [changes.count.find(c => c.v === 1).t, changes.count.find(c => c.v === 3).t, rstAgain - 1, END - 1]
    .map(t => stAt(t + 0.001));
  const caps = ['SW0 = 1: press 1 → 1', 'SW0 = 1: press 3 → 3', 'SW0 = 0: one press → ' + pick[2].count.toString(16).toUpperCase(), 'CPU RESET → 0'];
  await pg.setViewportSize({ width: 1400, height: 320 });
  await pg.setContent(`<html><body style="margin:0;background:#fff;display:flex;gap:14px;padding:10px;font-family:'DejaVu Sans',sans-serif">${pick.map((s, i) =>
    `<div style="width:335px;text-align:center">${board(s)}<div style="font-size:15px;margin-top:4px">${caps[i]}</div></div>`).join('')}</body></html>`);
  await pg.screenshot({ path: path.join(OUT, 'sim_frames.png'), fullPage: true });
  await br.close();

  fs.writeFileSync(path.join(WORK, 'list.txt'), list.map(([f, d]) => `file '${f}'\nduration ${d}`).join('\n') + `\nfile '${list[list.length - 1][0]}'\n`);
  execSync(`ffmpeg -nostdin -loglevel error -y -f concat -safe 0 -i ${WORK}/list.txt -vf "fps=30,format=yuv420p" -c:v libx264 -crf 22 -movflags +faststart ${OUT}/btn_counter_simulation.mp4`);
  console.log('ok:', OUT, `(${list.length} frames)`);
})();
