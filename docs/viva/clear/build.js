// Builds the 4 clear viva guides (HTML + PDF). Run: node build.js <outdir>
const fs = require('fs'), path = require('path');
const KX = process.env.KATEX_DIR || require.resolve('katex/package.json').replace('/package.json', '');  // npm install katex
const katex = require(KX);
const OUT = process.argv[2] || 'out';
fs.mkdirSync(OUT, { recursive: true });

// ---------- KaTeX CSS with fonts embedded (works offline and in the PDF) ----------
let kcss = fs.readFileSync(KX + '/dist/katex.min.css', 'utf8');
kcss = kcss.replace(/src:url\(fonts\/([^)]+?\.woff2)\) format\("woff2"\)(,url\([^)]+\) format\("[a-z]+"\))*/g, (m, f) =>
  `src:url(data:font/woff2;base64,${fs.readFileSync(KX + '/dist/fonts/' + f).toString('base64')}) format("woff2")`);

// ---------- helpers ----------
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const m = t => katex.renderToString(t, { throwOnError: true });
const M = t => '<div class="eq">' + katex.renderToString(t, { displayMode: true, throwOnError: true }) + '</div>';
const table = (h, rows, cls = '') => `<table class="${cls}"><thead><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const code = (lang, s) => `<pre class="code"><code>${esc(s.replace(/^\n/, '').replace(/\s+$/, ''))}</code></pre>`;
// one code card: title, code, "what it does", "hardware"
const card = (title, lang, src, what, hw) => `<div class="card"><div class="ct">${title}</div>${code(lang, src)}<div class="row"><span class="tag what">What it does</span><div>${what}</div></div><div class="row"><span class="tag hw">Hardware</span><div>${hw}</div></div></div>`;
const qa = list => '<ol class="qa">' + list.map(([q, a]) => `<li><div class="q">${q}</div><div class="a">${a}</div></li>`).join('') + '</ol>';
const c = s => `<code>${esc(s)}</code>`;

// ---------- block diagram, one group highlighted ----------
function diagram(hi) {
  const B = (g, x, y, w, h, lines) => {
    const on = g === hi;
    const t = lines.map((l, i) => `<text x="${x + w / 2}" y="${y + h / 2 + (i - (lines.length - 1) / 2) * 15 + 5}" text-anchor="middle" class="${i ? 'sm' : 'bt'}">${esc(l)}</text>`).join('');
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="7" class="${on ? 'on' : 'off'}"/>${t}`;
  };
  const A = (d, dash) => `<path d="${d}" class="ar${dash ? ' dash' : ''}" marker-end="url(#ah)"/>`;
  return `<svg viewBox="0 0 820 300" class="diag" xmlns="http://www.w3.org/2000/svg">
<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="#475569"/></marker></defs>
${B('python', 8, 8, 210, 44, ['Python (laptop)', 'train → 8-bit → .hex files'])}
${B('control', 300, 8, 300, 44, ['Controller (FSM)', 'sends every address + enable'])}
${B('board', 8, 92, 150, 48, ['Switches + button', 'debounce'])}
${B('board', 8, 170, 150, 48, ['UART', 'drawing from laptop'])}
${B('control', 190, 120, 120, 56, ['Image memory', 'ROM / draw RAM'])}
${B('control', 392, 70, 166, 40, ['Weight + bias ROMs'])}
${B('compute', 330, 128, 44, 40, ['MUX'])}
${B('compute', 400, 120, 110, 56, ['MAC', '1 DSP48'])}
${B('compute', 535, 120, 100, 56, ['ReLU + clip', '÷2048, max 127'])}
${B('control', 660, 120, 150, 56, ['Hidden buffer', '32 values'])}
${B('compute', 535, 232, 100, 48, ['Argmax', 'biggest score'])}
${B('board', 660, 232, 150, 48, ['7-seg / VGA / LEDs', 'UART reply'])}
${A('M150,52 C200,72 360,62 418,69', true)}<text x="318" y="88" text-anchor="middle" class="sm">.hex files ($readmemh)</text>
${A('M158,110 C220,100 260,60 298,45')}
${A('M158,194 L188,160')}
${A('M310,148 L328,148')}
${A('M374,148 L398,148')}
${A('M475,110 L475,119')}
${A('M510,148 L533,148')}
${A('M635,148 L658,148')}
${A('M735,176 L735,205 L352,205 L352,170')}<text x="560" y="200" text-anchor="middle" class="sm">layer 2 input (hidden values)</text>
${A('M455,176 L455,256 L533,256')}
${A('M635,256 L658,256')}
</svg>`;
}

// ---------- shared: whole project ----------
const WHOLE = `
<p>Our FPGA recognises a handwritten digit (0–9) from a 28×28 grey image. It is a small neural network, <b>784 → 32 → 10</b>, written in Verilog on the Nexys A7-100T. A Python model gives the exact expected answer. The FPGA gives the <b>same answer, bit for bit</b>.</p>
${table(['Step', 'What happens', 'Done by'], [
  ['1. Input', '784 pixels, each 0–127 (7 bits)', 'Image memory'],
  ['2. Layer 1', '32 neurons. Each: bias + 784 × (pixel × weight)', 'MAC, 784 clocks per neuron'],
  ['3. ReLU + clip', 'negative → 0, then ÷2048, then max 127', 'relu_clip'],
  ['4. Layer 2', '10 neurons (one per digit). Each: bias + 32 × (hidden × weight)', 'same MAC, 32 clocks per neuron'],
  ['5. Answer', 'the digit with the biggest score', 'argmax'],
])}
${M('\\text{one digit} = 25{,}494 \\text{ clocks} \\times 10\\,\\text{ns} = 254.94\\,\\mu\\text{s} \\approx 255\\,\\mu\\text{s}')}
<p class="small">Accuracy 96.80 % on 10,000 test images · 603 LUTs, 554 flip-flops, 13.5 BRAM, 1 DSP · timing met at 100 MHz (slack +0.708 ns) · 14 testbenches PASS · 16/16 images on the board match Python.</p>`;

const COMMON_QA = [
  ['What does your project do?', 'It recognises a handwritten digit on the FPGA. The network is 784 → 32 → 10. One digit takes 255 µs. Accuracy is 96.80 %.'],
  ['Why integers and not floating point?', 'Floating-point hardware is big and slow. An 8-bit multiply fits in one DSP slice. We lost no accuracy: 96.80 % integer vs 96.77 % float.'],
  ['Why only one MAC?', 'It is the simplest design to control and to verify. 255 µs is already much faster than a person needs. With 8 MACs it would be about 8 times faster.'],
  ['What is inside an FPGA, and what did you use?', 'LUTs (logic), flip-flops (registers), block RAM (memory) and DSP slices (multipliers). We used 603 LUTs, 554 FFs, 13.5 BRAM and 1 DSP.'],
  ['How did you prove it works?', 'Python (the golden model) gives every expected value. 14 self-checking testbenches print PASS or FAIL. On the board, 16/16 images match Python. Image 5 is wrong in both, on purpose.'],
  ['Does it meet timing?', 'Yes. At 100 MHz the worst slack is +0.708 ns, so it could run up to about 107 MHz. The slowest path goes from the image BRAM, through the MUX, into the DSP.'],
  ['Blocking (=) vs non-blocking (&lt;=)?', `${c('<=')} goes in clocked blocks: all registers update together at the clock edge, so it makes flip-flops. ${c('=')} goes in ${c('always @(*)')}: it runs in order, so it makes combinational logic. Mixing them causes simulation/hardware mismatch.`],
  ['From Verilog code to the board: what are the steps?', 'Write the Verilog, then simulate with a testbench (Icarus). In Vivado: synthesis (maps the code to LUT/FF/BRAM/DSP), then place &amp; route, then the bitstream, then program the board.'],
];

// ---------- page template ----------
function page(p) {
  const nav = MEMBERS.map(o => `<a href="${o.file}.html" class="${o.file === p.file ? 'cur' : ''}">${o.name} · ${o.part}</a>`).join('');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Viva guide – ${p.name} – ${p.part}</title><style>${kcss}${CSS}</style></head><body>
<nav class="members">${nav}</nav>
<header><div class="kicker">EC5202 · Group 15 · Viva guide</div><h1>${p.name} — ${p.part}</h1><p class="one">${p.one}</p></header>

<section><h2><span>1</span>Say this first (30 seconds)</h2><blockquote>${p.say}</blockquote>
<p class="small">Read it aloud 3 times. Then say it without looking.</p></section>

<section><h2><span>2</span>The whole project in one page</h2>
<p class="small">Your blocks are <b class="hl">yellow</b>.</p>${diagram(p.group)}${WHOLE}</section>

<section><h2><span>3</span>Your files</h2>${table(['File', 'What it does', 'Becomes in hardware'], p.files)}</section>

<section><h2><span>4</span>Lecture topics inside your part</h2>
<p class="small">The examiner asks module questions using <b>your</b> code. For each lecture topic: where it appears in your code, and what to say.</p>
${table(['Lecture topic', 'Where in your code', 'What to say'], p.topics, 'topics')}</section>

<section><h2><span>5</span>Your code, explained</h2>${p.code}</section>

${p.maths ? `<section><h2><span>6</span>The maths you must do on paper</h2>${p.maths}</section>` : ''}

<section><h2><span>${p.maths ? 7 : 6}</span>Numbers to remember</h2>${table(['Number', 'Meaning'], p.numbers, 'nums')}</section>

<section><h2><span>${p.maths ? 8 : 7}</span>Your 10 questions</h2><p class="small">Cover the answer, say it, then check.</p>${qa(p.qa)}</section>

<section><h2><span>${p.maths ? 9 : 8}</span>Questions for everyone</h2>${qa(COMMON_QA)}</section>

<section class="tip"><h2>If you do not know an answer</h2>
<p>Say what kind of hardware it is: <i>“This part is combinational / sequential. It becomes a multiplexer / adder / flip-flop / block RAM.”</i> Then explain what goes in and what comes out. Do not guess numbers.</p></section>
</body></html>`;
}

const CSS = `
:root{--ink:#16202c;--mut:#5b6878;--line:#d9e0e8;--acc:#1f5fa8;--hl:#fde68a;--hlb:#b45309}
*{box-sizing:border-box}body{margin:0 auto;max-width:900px;padding:18px 22px 60px;font:17px/1.55 "DejaVu Sans",system-ui,Arial,sans-serif;color:var(--ink);background:#fff}
nav.members{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px}nav.members a{font-size:13px;padding:5px 10px;border:1px solid var(--line);border-radius:20px;color:var(--mut);text-decoration:none}nav.members a.cur{background:var(--ink);color:#fff;border-color:var(--ink)}
header{border-bottom:3px solid var(--ink);padding-bottom:10px;margin-bottom:8px}.kicker{font-size:13px;letter-spacing:2px;color:var(--mut);text-transform:uppercase}
h1{font-size:30px;margin:4px 0 6px}.one{font-size:18px;margin:0}
h2{font-size:22px;margin:34px 0 10px;display:flex;align-items:center;gap:10px}h2 span{display:inline-flex;width:32px;height:32px;border-radius:50%;background:var(--ink);color:#fff;font-size:16px;align-items:center;justify-content:center;flex:none}
blockquote{margin:0;padding:14px 18px;background:#f2f6fb;border-left:5px solid var(--acc);font-size:18px}
.small{font-size:14.5px;color:var(--mut)}.hl{background:var(--hl);padding:0 4px;color:var(--ink)}
table{border-collapse:collapse;width:100%;margin:10px 0;font-size:15px}th,td{border:1px solid var(--line);padding:7px 9px;text-align:left;vertical-align:top}th{background:#eef2f7}
table.topics td:first-child{font-weight:600;width:24%}table.topics td:nth-child(2){width:30%}table.nums td:first-child{font-weight:700;white-space:nowrap;width:28%}
code{font-family:"DejaVu Sans Mono",Consolas,monospace;font-size:.88em;background:#f1f4f8;padding:1px 4px;border-radius:4px}
pre.code{background:#0f1720;color:#e6edf5;padding:12px 14px;border-radius:8px;overflow-x:auto;font-size:13.5px;line-height:1.45;margin:8px 0}pre.code code{background:none;padding:0;color:inherit;font-size:inherit}
.card{border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin:14px 0;break-inside:avoid}.ct{font-weight:700;font-size:17px}
.row{display:flex;gap:10px;margin-top:6px;font-size:15.5px}.tag{flex:none;font-size:12px;font-weight:700;padding:2px 8px;border-radius:12px;height:fit-content;margin-top:2px;width:96px;text-align:center}.what{background:#dbeafe;color:#1e3a8a}.hw{background:#fde68a;color:#78350f}
ol.qa{padding-left:22px}ol.qa li{margin:0 0 12px;break-inside:avoid}.q{font-weight:700}.a{color:#2b3745}
.eq{margin:6px 0;overflow-x:auto}.tip{background:#f7faf2;border:1px solid #cfe3b8;border-radius:10px;padding:2px 16px 8px;margin-top:30px}.tip h2{margin-top:14px}
svg.diag{width:100%;height:auto;margin:6px 0 4px}svg .off{fill:#eef2f7;stroke:#94a3b8;stroke-width:1.2}svg .on{fill:#fde68a;stroke:#b45309;stroke-width:2.2}
svg text.bt{font:700 13px "DejaVu Sans",Arial;fill:#16202c}svg text.sm{font:11px "DejaVu Sans",Arial;fill:#475569}svg .ar{fill:none;stroke:#475569;stroke-width:1.4}svg .dash{stroke-dasharray:5 4}
.timing td,.timing th{text-align:center;font-family:"DejaVu Sans Mono",monospace;font-size:14px}
@media print{body{max-width:none;padding:0;font-size:13.5px}nav.members{display:none}h2{break-after:avoid;margin-top:22px}table,pre,blockquote{break-inside:avoid}table{font-size:12.5px}pre.code{font-size:11.5px}}
@page{size:A4;margin:14mm 13mm}`;

// =====================================================================
// MEMBERS
// =====================================================================
const MEMBERS = [];

// ---------------- SAJATH: Python and testing ----------------
MEMBERS.push({
  file: 'Sajath_Python', name: 'Sajath M.S.M.', part: 'Python and testing', group: 'python',
  one: 'I made the network and its “answer key”. The FPGA gets its numbers from my files, and every testbench checks against my expected values.',
  say: 'I trained the network in Python: 784 inputs, 32 hidden neurons, 10 outputs. Then I converted it to integers: 8-bit weights and 16-bit biases, because FPGA hardware cannot do floating point cheaply. Accuracy stayed the same, 96.80 %. I wrote a golden model that does exactly the same integer maths as the hardware. I exported the weights, biases and 16 test images as .hex files, which Vivado loads into block RAM with $readmemh. My expected values are what every testbench compares against. That is how we proved the FPGA gives the same answer as Python, bit for bit.',
  files: [
    [c('python/train.py'), 'Trains the float network (784→32→10, ReLU, Adam, 18 epochs).', 'Nothing. It runs on the laptop.'],
    [c('python/quantize.py'), 'Float → integers. Tries 120 scale pairs and keeps the best.', 'Decides the numbers stored in the BRAMs.'],
    [c('python/golden.py'), 'Integer model with the same maths as the hardware. Checks for overflow.', 'The “answer key” for the hardware.'],
    [c('python/export_hex.py'), 'Writes data/*.hex: weights, biases, 16 images, labels, expected answers.', 'Loaded into BRAM by $readmemh.'],
    [c('python/block_vectors.py'), 'Test vectors (CSV) for mac, relu_clip and argmax.', 'Read by the testbenches.'],
    [c('python/draw_ui.py'), 'Laptop drawing program. Sends 0xFF + 784 bytes over UART.', 'Talks to uart_rx on the FPGA.'],
  ],
  topics: [
    ['Levels of abstraction (behavioural / RTL / gate)', c('golden.py') + ' vs ' + c('rtl/*.v'), 'Python is a <b>behavioural</b> model: it says <i>what</i> to compute. The Verilog is <b>RTL</b>: registers and the logic between them. Both must give the same numbers.'],
    ['Test bench: DUT, stimulus, checker', c('data/mac_vectors.csv') + ', ' + c('data/exp_*.hex'), 'I made the <b>stimulus</b> (inputs) and the <b>expected outputs</b>. The testbench drives the DUT and compares by itself, then prints PASS/FAIL.'],
    ['Testbench reads a file ($fopen, $fscanf)', c('tb_mac.v') + ' reads my CSV', 'Same method as the lecture shift-register testbench that reads data.txt.'],
    ['Number notation, two\'s complement', c('weights.hex') + ': ' + c('FE'), `8-bit ${c("8'hFE")} = 254 − 256 = <b>−2</b>. A hex file has no minus sign, so negatives are stored in two's complement.`],
    ['Signed vs unsigned', 'pixel unsigned, weight signed', 'Pixels are 0–127 (unsigned). Weights are −127…127 (signed). I made sure each value fits its bit width.'],
    ['Synthesizable code (what is allowed)', c("initial $readmemh(...)") + ' in ROMs', 'The only ' + c('initial') + ' allowed in rtl/. Vivado reads the file at synthesis and puts the numbers into BRAM.'],
    ['Bit widths and overflow', '24-bit accumulator check in ' + c('golden.py'), 'The golden model checks every running total stays inside ±8,388,607 (24-bit signed).'],
  ],
  code: [
    card('1. Make pixels 7-bit', 'python', `
def pixels_uint7(images):
    return images >> 1          # 0..255  ->  0..127`,
      'Halves every pixel. Now a pixel fits in 7 bits, and with a 0 bit in front it is a <b>positive signed</b> 8-bit number.',
      'Same shift on the FPGA. Lets the MAC use one signed multiplier.'),
    card('2. Quantise: float → integer', 'python', `
q_w1 = np.rint(w1 * 2048 * hidden_scale / 127)   # -> int8
q_b1 = np.rint(b1 * 2048 * hidden_scale)         # -> int16
if np.any(q_w1 < -127) or np.any(q_w1 > 127):
    return None                                   # does not fit 8 bits`,
      'Multiplies every weight by a scale and rounds. Rejects any scale where a weight does not fit in 8 bits.',
      'These integers become the contents of the weight and bias ROMs.'),
    card('3. Golden model: the hidden value', 'python', `
hidden = np.clip(np.maximum(acc1, 0) >> 11, 0, 127)`,
      'ReLU (negative → 0), shift right 11 (÷2048), clip at 127. Exactly what ' + c('relu_clip.v') + ' does.',
      'Python copy of relu_clip: comparator + shift (wires) + clip.'),
    card('4. Overflow check', 'python', `
ACC_MIN = -(1 << 23)          # -8,388,608
ACC_MAX =  (1 << 23) - 1      #  8,388,607
if not ACC_MIN <= accumulator <= ACC_MAX:
    raise OverflowError("Layer 1 accumulator overflow")`,
      'Checks every running total for every image. The biggest we found is 306,102, far below the limit.',
      'Proves a <b>24-bit</b> accumulator register is enough.'),
    card('5. The .hex file (two\'s complement)', 'text', `
weights.hex        meaning
01                 +1
FE                 -2   (254 - 256)
03                 +3`,
      'One value per line, in hex. Negative numbers use two\'s complement.',
      `${c('$readmemh')} loads it into ${c('reg signed [7:0] mem [0:25407]')} → block RAM.`),
    card('6. How a testbench uses my file', 'verilog', `
file = $fopen("data/mac_vectors.csv", "r");
r = $fscanf(file, "%d,%d,%d,%d\\n", b, w, p, exp_acc);
if (acc !== exp_acc) errors = errors + 1;   // self-checking`,
      'Reads bias, weight, pixel and the expected result. Compares with the DUT output. At the end it prints PASS or FAIL.',
      'Simulation only. Testbench code is never synthesised.'),
  ].join(''),
  maths: `<p><b>Why the scales work.</b> Let ${m('p')} be a pixel (0–127), ${m('w')} a float weight, ${m('b')} a float bias and ${m('s_h = 5')} the hidden scale.</p>
<p>Step 1. The float network uses ${m('x = p/127')}. Its neuron value is:</p>${M('z = b + \\sum x\\,w')}
<p>Step 2. The integer weight and bias are:</p>${M('w^{q} = \\frac{w \\cdot 2048 \\cdot s_h}{127}, \\qquad b^{q} = b \\cdot 2048 \\cdot s_h')}
<p>Step 3. So the hardware accumulator is the float value times ${m('2048\\,s_h')}:</p>${M('acc = b^{q} + \\sum p\\,w^{q} \\approx 2048 \\cdot s_h \\cdot z')}
<p>Step 4. Shift right by 11 (divide by 2048):</p>${M('\\boxed{hidden = acc \\gg 11 \\approx s_h \\cdot z = 5z}')}
<p>So each hidden value is just the float hidden value × 5. The ranking of the 10 scores does not change, so the answer does not change.</p>`,
  numbers: [
    ['784 → 32 → 10', 'network size'], ['25,408', 'weights (8-bit) = 784·32 + 32·10'], ['42', 'biases (16-bit) = 32 + 10'],
    ['s_h = 5, s_o = 128', 'chosen scales (120 pairs tried on 1,200 images)'], ['>> 11', '÷2048, free in hardware'],
    ['96.77 % / 96.80 %', 'float / integer accuracy'], ['306,102', 'biggest accumulator seen (limit 8,388,607)'],
    ['16 images', 'labels 0 1 2 3 4 5 6 7 8 9 1 4 9 0 9 0; image 5 = a “5” predicted as 6'],
  ],
  qa: [
    ['Why did you shift the pixels right by 1?', 'To make them 0–127. Then a pixel fits in 7 bits, and with a 0 sign bit it is a positive signed number. The MAC can then use one signed multiplier.'],
    ['What is quantisation?', 'Turning float weights into small integers: multiply by a scale and round. We use 8-bit weights and 16-bit biases.'],
    ['Why divide by 2048 and not some other number?', '2048 = 2¹¹, so dividing is a shift right by 11. In hardware a shift is just wires: no gates, no divider.'],
    ['How did you choose the scales?', 'I tried 12 × 10 = 120 pairs on 1,200 training images. I kept the most accurate pair where every number fits 8 or 16 bits: s_h = 5, s_o = 128.'],
    ['Why is integer accuracy (96.80 %) higher than float (96.77 %)?', 'Rounding noise. Only 3 images out of 10,000 changed. It is luck, not a better model.'],
    ['What is a golden model?', 'A reference model that gives the exact expected value of every hidden value, score and digit. The hardware must match it bit for bit.'],
    ['How does a hex file store a negative number?', `Two's complement. −2 in 8 bits is FE. In Verilog ${c('reg signed [7:0]')} reads FE back as −2.`],
    ['Why is image 5 wrong on purpose?', 'It shows the hardware copies the model exactly, including its mistakes. If the board said “5” there, we would have a bug.'],
    ['How do you know 24 bits are enough?', 'The golden model checks every running total for all 10,000 images. The biggest is 306,102. The worst case possible from our weights is 821,550. Both are about 10× below 8,388,607.'],
    ['What must a good testbench have?', 'The DUT, a clock and reset, stimulus, a checker that compares with expected values, $display of PASS/FAIL, and $finish.'],
  ],
});

// ---------------- ILMAM: Controller and memories ----------------
MEMBERS.push({
  file: 'Ilmam_Controller', name: 'Ilmam I.M', part: 'Controller and memories', group: 'control',
  one: 'I made the “brain” of the accelerator: an 8-state Moore FSM that sends every address and enable signal, plus all the memories.',
  say: 'The controller is a Moore finite state machine with 8 states: IDLE, L1_BIAS, L1_MAC, L1_STORE, L2_BIAS, L2_MAC, ARGMAX and DONE. It is written as three blocks: a state register, next-state logic, and output logic. Counters track which input, which neuron and which weight we are on. Every clock it sends the right memory addresses to the ROMs and tells the MAC when to load the bias and when to add. The memories are block RAMs with a synchronous read, so data comes one clock after the address. That is why I delay the add-enable by one clock with a flip-flop called data_valid_d. One digit takes 25,494 clocks, which is 255 µs.',
  files: [
    [c('rtl/controller.v'), '8-state FSM + counters. Makes every address and enable.', '4-bit state register, counters (adders + FFs), comparators, muxes.'],
    [c('rtl/rom_weights.v'), '25,408 weights, 8-bit signed.', 'Block RAM.'],
    [c('rtl/rom_bias.v'), '42 biases, 16-bit signed.', 'Small ROM.'],
    [c('rtl/rom_image.v'), '16 images × 784 pixels. 2 read ports: MAC and VGA.', 'Dual-port block RAM.'],
    [c('rtl/rom_label.v'), 'True label of each of the 16 images.', 'Tiny ROM.'],
    [c('rtl/hidden_buf.v'), 'Stores the 32 hidden values between layer 1 and layer 2.', 'Distributed RAM (LUT RAM), 32 × 8 bits.'],
  ],
  topics: [
    ['Finite State Machine: Moore', c('controller.v') + ', 8 states', 'Outputs depend on the <b>state</b> (and our counter registers), not directly on inputs, so they change only after a clock edge. The course uses Moore FSMs for this reason. One small exception: in IDLE, ' + c('px_addr') + ' follows the switches, to preload the first pixel.'],
    ['FSM coding style (state register, next-state logic, output logic)', '3 always blocks', 'Same structure as the lecture “noise eliminator”: ' + c('always @(posedge clk)') + ' for the state, two ' + c('always @(*)') + ' blocks for the next state and the outputs.'],
    ['State encoding (binary / one-hot / Gray)', c("localparam [3:0] IDLE = 4'd0 ...") , 'We used <b>binary</b> encoding. 8 states need 3 bits; we gave 4 (one spare). One-hot would use 8 flip-flops but simpler decode logic. Vivado may re-encode the FSM itself during synthesis.'],
    ['Asynchronous clear', c('always @(posedge clk or negedge rst_n)'), 'The state goes to IDLE as soon as rst_n is 0, without waiting for a clock edge.'],
    ['Incomplete specification → latch', 'defaults at the top of each ' + c('always @(*)') + ', plus ' + c('default:'), 'Every output gets a value on every path, so there are <b>no latches</b>.'],
    ['Blocking vs non-blocking', c('<=') + ' in the state register, ' + c('=') + ' in the comb blocks', 'Non-blocking makes flip-flops that update together. Blocking makes combinational logic.'],
    ['Timing diagram', c('data_valid_d'), 'BRAM data is 1 clock late, so the add-enable is delayed 1 clock (see the diagram in section 5).'],
    ['Avoiding glitches', 'outputs come from comb logic on the state', 'They can glitch briefly, but they only feed registers inside the FPGA on the same clock. Glitches settle before the next edge, so they do no harm.'],
    ['Memories, ROM contents', c('initial $readmemh') + ' + ' + c('always @(posedge clk) data <= mem[addr];'), 'Synchronous read means Vivado uses <b>block RAM</b>. The file fills the ROM at configuration.'],
  ],
  code: [
    card('1. The states', 'verilog', `
localparam [3:0] IDLE = 4'd0, L1_BIAS = 4'd1, L1_MAC = 4'd2, L1_STORE = 4'd3,
                 L2_BIAS = 4'd4, L2_MAC = 4'd5, ARGMAX = 4'd6, DONE = 4'd7;
reg [3:0] state, next_state;          // (shortened from controller.v)`,
      'Gives each state a name and a binary code.',
      'A 4-bit register (4 flip-flops) holds the state. ' + c('localparam') + ' itself is no hardware.'),
    card('2. State register (sequential)', 'verilog', `
always @(posedge clk or negedge rst_n)
    if (!rst_n) state <= IDLE;          // asynchronous clear
    else        state <= next_state;`,
      'At each clock edge, move to the next state. Reset sends it to IDLE at once.',
      '4 D flip-flops with an asynchronous clear.'),
    card('3. Next-state logic (combinational)', 'verilog', `
always @(*) begin
    next_state = state;                       // default: stay
    case (state)
        IDLE:     if (start) next_state = L1_BIAS;
        L1_BIAS:  next_state = L1_MAC;
        L1_MAC:   if (input_count == 10'd784 && data_valid_d)
                      next_state = L1_STORE;
        L1_STORE: next_state = (hidden_count == 5'd31) ? L2_BIAS : L1_BIAS;
        ...
        default:  next_state = IDLE;
    endcase
end`,
      'Decides the next state from the current state and the counters. The default line means “stay”, so no latch.',
      'Comparators (e.g. input_count == 784) + a multiplexer that picks the next state.'),
    card('4. Output logic (combinational, Moore)', 'verilog', `
always @(*) begin
    load_bias = 1'b0; acc_en = 1'b0; h_we = 1'b0;   // defaults
    busy = 1'b1; done = 1'b0;
    case (state)
        IDLE:     busy      = 1'b0;
        L1_BIAS:  load_bias = 1'b1;            // acc = bias
        L1_MAC:   acc_en    = data_valid_d;    // acc = acc + p*w
        L1_STORE: h_we      = 1'b1;            // save hidden value
        DONE:     begin busy = 1'b0; done = 1'b1; end
    endcase
end`,
      'Each state turns on the right control signals. Defaults first, so every output always has a value.',
      'Small decoder logic in LUTs (state → signals).'),
    card('5. Counter', 'verilog', `
L1_MAC, L2_MAC: begin
    data_valid_d <= (input_count < n_inputs);    // n_inputs = 784 or 32
    if (input_count < n_inputs) begin
        input_count  <= input_count + 1'b1;
        weight_count <= weight_count + 1'b1;
    end
end`,
      'Counts which input (0–783, or 0–31 in layer 2) and which weight (0–25,407) we are on. When all inputs are sent, it stops counting for one extra “drain” clock that adds the last product.',
      'A 10-bit and a 15-bit adder, each feeding its own register, + a comparator (input_count &lt; n_inputs).'),
    card('6. Image start address with no multiplier', 'verilog', `
image_base <= (img_sel << 9) + (img_sel << 8) + (img_sel << 4);
//             k*512          + k*256          + k*16   = k*784`,
      'Image k starts at address k × 784. Because 784 = 512 + 256 + 16, we use shifts and adds.',
      'Shifts are only wires. Then 2 adders. No multiplier needed.'),
    card('7. A ROM (block RAM)', 'verilog', `
reg signed [7:0] mem [0:25407];
initial $readmemh("data/weights.hex", mem);   // contents only
always @(posedge clk) data <= mem[addr];       // synchronous read`,
      'Reads one weight per clock. The data comes out <b>one clock after</b> the address.',
      'Block RAM. The read register is inside the BRAM.'),
    `<div class="card"><div class="ct">8. Why data_valid_d: the one-clock delay</div>
${table(['Clock', '1', '2', '3', '4'], [
      ['Address sent to ROM', 'w0', 'w1', 'w2', 'w3'],
      ['ROM data out', '—', 'w0', 'w1', 'w2'],
      ['acc_en (= data_valid_d)', '0', '1', '1', '1'],
    ], 'timing')}
<div class="row"><span class="tag what">What it does</span><div>The address goes out at clock 1, but the data arrives at clock 2. So the MAC must add one clock later. A flip-flop delays the enable by one clock. Without it, the first product is wrong and the last one is lost.</div></div>
<div class="row"><span class="tag hw">Hardware</span><div>1 D flip-flop.</div></div></div>`,
  ].join(''),
  maths: `<p><b>How many clocks for one digit.</b></p>
<p>Step 1. One layer-1 neuron = L1_BIAS (1) + L1_MAC (784) + L1_STORE (1) = 786 clocks. There are 32 neurons:</p>${M('32 \\times 786 = 25{,}152')}
<p>Step 2. One layer-2 neuron = L2_BIAS (1) + L2_MAC (32) + ARGMAX (1) = 34 clocks. There are 10 neurons:</p>${M('10 \\times 34 = 340')}
<p>Step 3. Add IDLE (1) and DONE (1):</p>${M('25{,}152 + 340 + 1 + 1 = 25{,}494 \\text{ clocks}')}
<p>Step 4. Each clock is 10 ns at 100 MHz:</p>${M('\\boxed{25{,}494 \\times 10\\,\\text{ns} = 254.94\\,\\mu\\text{s}}')}
<p>Measured in simulation: the same number. The MAC adds on 25,408 of these clocks, which is 99.7 % busy.</p>`,
  numbers: [
    ['8 states, 4-bit register', 'IDLE, L1_BIAS, L1_MAC, L1_STORE, L2_BIAS, L2_MAC, ARGMAX, DONE'],
    ['10 / 5 / 4 / 15 bits', 'counter widths: input (0–784), hidden (0–31), output (0–9), weight (0–25,407)'],
    ['786 / 34', 'clocks per layer-1 neuron / per layer-2 neuron'], ['25,494', 'clocks per digit = 255 µs'],
    ['1 clock', 'BRAM read latency (fixed with data_valid_d)'], ['k × 784', 'start address of image k (= k·512 + k·256 + k·16)'],
    ['25,408 × 8', 'weight ROM (block RAM)'], ['32 × 8', 'hidden buffer (LUT RAM)'],
  ],
  qa: [
    ['Is it a Moore or a Mealy machine? Why?', 'Moore. The outputs come from the state (and our counter registers), so they change only after a clock edge. That makes them stable and glitch-safe.'],
    ['Why three always blocks?', 'One for the state register (sequential), one for the next-state logic and one for the outputs (both combinational). It is the lecture style, easy to read, and has no latches.'],
    ['How do you avoid latches?', `Every ${c('always @(*)')} gives all outputs a default value first, and every ${c('case')} has a ${c('default:')}. So every output has a value on every path.`],
    ['Why an asynchronous reset in the controller?', 'The FSM goes to IDLE at once, even without a clock edge. (The MAC uses a synchronous reset, because the DSP48 registers only support that.)'],
    ['What is data_valid_d and why do you need it?', 'Block RAM gives data one clock after the address. data_valid_d delays the add-enable by one clock, so the MAC adds the correct pixel × weight pair.'],
    ['Why is the bias address set one state early?', 'Same one-clock latency. In L1_STORE we already send the next bias address, so the bias is ready when L1_BIAS loads it.'],
    ['How do you get the image address without a multiplier?', '784 = 512 + 256 + 16. So k × 784 = (k<<9) + (k<<8) + (k<<4). Shifts are wires, so we only need 2 adders.'],
    ['How many clocks for one digit?', '32 × 786 + 10 × 34 + 2 = 25,494 clocks = 255 µs at 100 MHz.'],
    ['What happens if the button is pressed while it is busy?', 'Nothing. Only the IDLE state looks at start, so a press during a run is ignored.'],
    ['Why block RAM for weights but LUT RAM for the hidden buffer?', '25,408 bytes is big, so it goes in block RAM. The hidden buffer is only 32 bytes, so a few LUTs are cheaper. Both have a synchronous read.'],
  ],
});

// ---------------- SHEWON: Compute ----------------
MEMBERS.push({
  file: 'Shewon_Compute', name: 'Shewon S.S', part: 'Compute', group: 'compute',
  one: 'I made the blocks that do the maths: the MAC (in one DSP48), ReLU + clip, and argmax. I also connected the whole core in top.v and managed the Git repository.',
  say: 'The MAC does multiply-accumulate. First it loads the bias, then every clock it adds pixel times weight. The pixel is unsigned and the weight is signed, so I put a 0 in front of the pixel and use $signed, so the multiply is fully signed. The bias is sign-extended from 16 to 24 bits. The MAC uses a synchronous reset, so Vivado puts it into one DSP48E1 slice. relu_clip is combinational: negative gives 0, then it shifts right by 11, which is divide by 2048, and clips at 127. Argmax keeps the biggest of the 10 scores and its index. top.v is the top module: it connects the controller, the memories and my blocks, with a 2-to-1 multiplexer that chooses the image pixel for layer 1 or the hidden value for layer 2.',
  files: [
    [c('rtl/mac.v'), 'acc = bias, then acc = acc + pixel × weight.', '1 DSP48E1 slice (multiplier + adder + register).'],
    [c('rtl/relu_clip.v'), 'ReLU, then ÷2048, then clip at 127.', 'Comparators + 3-way multiplexer in LUTs. The shift is only wires.'],
    [c('rtl/argmax.v'), 'Keeps the biggest score and its digit.', '24-bit comparator + 28 flip-flops.'],
    [c('rtl/top.v'), 'Accelerator core: connects all blocks + layer MUX.', 'Wires + 8-bit 2-to-1 multiplexers.'],
    [c('tb/tb_mac.v') + ', ' + c('tb_relu_clip.v') + ', ' + c('tb_argmax.v') + ', ' + c('tb_top.v'), 'Self-checking tests. tb_top: all 16 images.', 'Simulation only.'],
    ['Git repository', 'Branches per part (python, control, compute, board). Merge after the testbench passes.', '—'],
  ],
  topics: [
    ['Combinational vs sequential', c('relu_clip') + ' = ' + c('always @(*)') + '; ' + c('mac') + ' = ' + c('always @(posedge clk)'), 'relu_clip has no clock and no memory: the output follows the input. The MAC remembers acc, so it is sequential (a register).'],
    ['Arithmetic modules (adder, multiplier)', c('acc + product') + ', ' + c('pixel * weight'), 'The lecture says arithmetic is easy in Verilog: ' + c('*') + ' and ' + c('+') + '. Vivado maps them to a DSP slice.'],
    ['Signed numbers', c('$signed({1\'b0, pixel})'), 'If one operand is unsigned, Verilog makes the <b>whole</b> expression unsigned and −2 becomes 254. Adding a 0 bit and using $signed keeps everything signed.'],
    ['Concatenation and replication { }', c("{{8{bias[15]}}, bias}"), 'Copies the sign bit 8 times: 16-bit bias → 24 bits. A negative bias stays negative.'],
    ['Shift operators', c('acc >>> 11'), 'Arithmetic shift right by 11 = ÷2048. It is only wires in hardware.'],
    ['Incomplete specification → latch', c('relu_clip') + ' if / else if / else', 'All 3 paths assign ' + c('out') + ', so there is no latch.'],
    ['Synchronous vs asynchronous clear', c('mac') + ': sync, ' + c('argmax') + ': async', 'The MAC must use a synchronous reset, because DSP48 registers only support that. Argmax uses async (as in the lecture slide).'],
    ['Continuous assignment, ?: = MUX', c('assign mac_pixel = layer ? hidden_rd : image_px;'), 'This is the lecture 2-to-1 MUX, 8 bits wide.'],
    ['Top module, instantiate by name', c('top.v'), 'Like the lecture ALU example: sub-modules connected with ' + c('.port(signal)') + '.'],
    ['Code → FPGA (technology mapping)', c('(* use_dsp = "yes" *)'), 'Tells Vivado to map the multiply-add to a DSP48E1 instead of LUTs.'],
  ],
  code: [
    card('1. mac.v: the multiply', 'verilog', `
wire signed [16:0] product;
assign product = $signed({1'b0, pixel}) * weight;   // 9-bit x 8-bit = 17-bit`,
      'Makes the pixel a positive signed number (0 + 8 bits), then multiplies by the signed weight.',
      'The 25 × 18 signed multiplier inside the DSP48E1.'),
    card('2. mac.v: the accumulator', 'verilog', `
always @(posedge clk) begin
    if (!rst_n)          acc <= 24'sd0;                  // synchronous reset
    else if (load_bias)  acc <= {{8{bias[15]}}, bias};   // sign-extend 16 -> 24
    else if (acc_en)     acc <= acc + product;           // accumulate
end`,
      'Reset → 0. load_bias → start from the bias. acc_en → add one product. Otherwise keep the value.',
      'The DSP48 adder and its P register (24 bits used). The if/else chain becomes the DSP control inputs.'),
    card('3. relu_clip.v (combinational)', 'verilog', `
assign shifted = acc >>> 11;                 // divide by 2048
always @(*) begin
    if (acc < 0)                 out = 8'd0;          // ReLU
    else if (shifted > 24'sd127) out = 8'd127;        // clip
    else                         out = shifted[7:0];
end`,
      'Negative → 0. Too big → 127. Otherwise the value ÷ 2048.',
      'Sign-bit test (acc < 0 is just bit 23) + a comparator + a 3-to-1 MUX. The shift is only wires. No flip-flops.'),
    card('4. argmax.v', 'verilog', `
always @(posedge clk or negedge rst_n)
    if (!rst_n) begin max_idx <= 0; max_score <= 24'sh800000; end
    else if (valid)
        if (out_idx == 4'd0 || score > max_score) begin
            max_score <= score;   max_idx <= out_idx;
        end`,
      'For each of the 10 scores: if it is the first, or bigger than the best so far, keep it. Strict <b>&gt;</b> means a tie keeps the lower digit.',
      '24-bit signed comparator (LUTs + carry chain) + 24 + 4 flip-flops with enable.'),
    card('5. top.v: the layer multiplexer', 'verilog', `
assign mac_pixel = layer ? hidden_rd : image_px;`,
      'Layer 1 (layer = 0): the MAC gets image pixels. Layer 2 (layer = 1): it gets the hidden values.',
      '8-bit 2-to-1 multiplexer in LUTs. This is on the critical path.'),
    card('6. top.v: instantiate by name', 'verilog', `
mac u_mac (
    .clk(clk), .rst_n(rst_n),
    .load_bias(load_bias), .acc_en(acc_en),
    .bias(bias), .pixel(mac_pixel), .weight(weight),
    .acc(acc)
);`,
      'Places one copy of the MAC and connects its ports by name.',
      'No new logic. It only wires the blocks together.'),
  ].join(''),
  maths: `<p><b>One neuron by hand</b> (3 inputs, from TEAM.md). Pixels 100, 50, 127. Weights 20, −10, 5. Bias 1000.</p>
<p>Step 1. Load the bias:</p>${M('acc = 1000')}
<p>Step 2. Add the three products, one per clock:</p>${M('acc = 1000 + 100 \\cdot 20 + 50 \\cdot (-10) + 127 \\cdot 5')}
<p>Step 3. Work out each product:</p>${M('acc = 1000 + 2000 - 500 + 635 = 3135')}
<p>Step 4. ReLU: 3135 is not negative, so keep it. Shift right by 11 (÷2048, drop the fraction):</p>${M('\\boxed{hidden = \\left\\lfloor \\tfrac{3135}{2048} \\right\\rfloor = 1}')}
<p><b>When does the clip start?</b> The output is 127 when the shifted value is above 127:</p>${M('acc \\ge 128 \\times 2048 = 262{,}144 \\;\\Rightarrow\\; hidden = 127')}`,
  numbers: [
    ['17 bits', 'product width (9-bit × 8-bit); real range ±16,129'], ['24 bits', 'accumulator, ±8,388,607'],
    ['306,102', 'biggest accumulator value seen (27× below the limit)'], ['>> 11 = ÷2048', 'relu_clip shift'],
    ['127', 'clip value (hidden fits 7 bits, like a pixel)'], ['25 × 18, 48-bit', 'DSP48E1 multiplier and adder size'],
    ['1 DSP', 'whole design uses one DSP slice'], ['+0.708 ns', 'slack. Critical path: BRAM → MUX → DSP'],
  ],
  qa: [
    ['What does the MAC do?', 'It loads the bias, then each clock it adds pixel × weight. After 784 clocks, acc holds one layer-1 neuron. For layer 2 it is 32 clocks.'],
    ['Why {1\'b0, pixel} and $signed?', 'The pixel is unsigned. If one operand is unsigned, Verilog does the whole multiply as unsigned and a weight of −2 becomes 254. The 0 bit and $signed make the pixel a positive signed number.'],
    ['Why sign-extend the bias?', `To grow 16 bits to 24, we copy bit 15 eight times. −1 = FFFF becomes FFFFFF, which is still −1. Filling with zeros would make it a big positive number.`],
    ['Why a synchronous reset in the MAC?', 'The DSP48 internal registers only support synchronous reset. With an asynchronous reset Vivado could not put acc inside the DSP, so it would use extra LUTs and flip-flops and be slower.'],
    ['Is relu_clip combinational or sequential?', 'Combinational: always @(*), no clock. All three paths give out a value, so no latch. Hardware: a sign test, a comparator and a 3-to-1 MUX.'],
    ['Why clip at 127?', 'So the hidden value fits 7 bits, like a pixel. Then layer 2 can use the same MAC input.'],
    ['What does argmax do on a tie?', 'It keeps the lower index, because it uses strict >. NumPy argmax does the same, so we match Python.'],
    ['Why is max_score reset to 24\'sh800000?', 'It is the most negative 24-bit number. Also, out_idx == 0 always loads the first score, so the start value never wins wrongly.'],
    ['What is top.v?', 'The top module of the accelerator core. It instantiates the controller, the ROMs, the hidden buffer, the MAC, relu_clip and argmax, and adds the layer MUX. Almost no logic of its own.'],
    ['Where is the critical path, and how would you speed it up?', 'From the image BRAM output, through the layer MUX, to the DSP input. Adding a pipeline register after the MUX would shorten it.'],
  ],
});

// ---------------- NIKARSAN: Board and display ----------------
MEMBERS.push({
  file: 'Nikarsan_Board', name: 'Nikarsan S', part: 'Board and display', group: 'board',
  one: 'I connected the accelerator to the real board: the button and switches, the 7-segment display, the VGA screen, the LEDs, the UART link to the laptop, and the pin constraints.',
  say: 'nexys_top is the top module that goes on the board. The button goes through a debounce circuit: two flip-flops synchronise it, then a counter waits 10 ms, which is one million clocks at 100 MHz, and an edge detector makes a one-clock start pulse. The switches choose one of 16 images. The 7-segment display shows the image number, the true label and the prediction, using multiplexing: one digit at a time, fast enough that the eye sees all eight. The VGA controller makes a 640×480 picture with two counters and a 25 MHz clock enable. It shows the image, the predicted digit and 32 bars for the hidden neurons. The UART receiver and transmitter are small FSMs at 115,200 baud, so the laptop can send a drawing and get the result back.',
  files: [
    [c('rtl/nexys_top.v'), 'Board top: pins ↔ core, start logic, LEDs, result latch.', 'Registers + small logic.'],
    [c('rtl/debounce.v'), 'Clean, one-clock button pulse.', '2-FF synchroniser + 20-bit counter + edge detector.'],
    [c('rtl/seven_seg.v'), '8-digit display: image, “t” + true label, “P” + prediction.', '20-bit counter + decoders (case).'],
    [c('rtl/vga_ctrl.v'), '640×480 screen: image, big digit, 32 bars.', 'Two 10-bit counters + comparators + output registers.'],
    [c('rtl/uart_rx.v') + ', ' + c('uart_tx.v'), 'Receive / send one byte at 115,200 baud.', 'FSM + counter + shift register.'],
    [c('rtl/uart_link.v') + ', ' + c('draw_ram.v'), 'Protocol: 0xFF + 784 bytes in, 33 bytes out. Stores the drawing.', 'Counters, MUX, block RAM.'],
    [c('constraints/*.xdc'), 'Maps ports to pins. Defines the 100 MHz clock.', 'Used by place &amp; route and timing.'],
  ],
  topics: [
    ['Debounce exercise (FSM lecture)', c('debounce.v'), 'The lecture asks for 50 MHz, 10 ms. We have 100 MHz, so 10 ms = 1,000,000 clocks. The input must stay stable that long before we accept it.'],
    ['Parameterised modules', c('#(parameter COUNT_MAX = 20\'d1_000_000)'), 'The testbench overrides it to 4, so the simulation is fast. Same idea as the lecture N-bit adder.'],
    ['Clock divider', c('pix_div') + ' in ' + c('vga_ctrl.v'), 'We need 25 MHz = 100 MHz ÷ 4. We do <b>not</b> make a new clock. We make a 1-clock <b>tick</b> (clock enable) every 4th clock. One clock domain is safer for timing.'],
    ['Hex to 7-segment (case statement)', c('case (sym) ... seg = 7\'b100_0000;'), 'Same as the lecture hex_to_7seg. The board is <b>active-low</b>: 0 turns a segment on.'],
    ['FSM examples: UART transmitter / receiver', c('uart_rx.v') + ': IDLE, START, DATA, STOP', 'The lecture lists UART as an intermediate FSM. Ours waits for the start bit, then samples each bit in its middle.'],
    ['Shift register', c('shift <= {rx_s2, shift[7:1]};'), 'Like the lecture 3-stage shift register: each new bit moves in, the others move along.'],
    ['Concatenation { }', c("frame <= {1'b1, data, 1'b0};"), 'Builds the 10-bit UART frame: stop bit, 8 data bits, start bit.'],
    ['Synchronous clear', c('if (!rst_n)') + ' inside ' + c('always @(posedge clk)'), 'All board modules reset on the clock edge.'],
    ['Register the output (avoid glitches)', 'VGA outputs set inside ' + c('always @(posedge clk)'), 'The lecture says: register the output. Our VGA colour and sync signals come from flip-flops, so the cable sees no glitches.'],
    ['Top module + code → FPGA flow', c('nexys_top.v') + ' + ' + c('.xdc'), 'The top module ports are the board pins. The .xdc file tells place &amp; route which pin is which and that the clock is 10 ns.'],
  ],
  code: [
    card('1. Two-flip-flop synchroniser', 'verilog', `
always @(posedge clk) begin
    sync_0 <= btn_in;     // may go metastable
    sync_1 <= sync_0;     // has a full clock to settle
end`,
      'The button is not in step with the clock. Two flip-flops give a metastable value time to settle.',
      '2 D flip-flops in a chain.'),
    card('2. Debounce counter', 'verilog', `
if (sync_1 == btn_clean)           cnt <= 0;            // no change: reset count
else if (cnt == COUNT_MAX - 1) begin                    // stable for 10 ms
    btn_clean <= sync_1;  cnt <= 0;
end else                           cnt <= cnt + 1;`,
      'Accept a new button level only if it stays different for 1,000,000 clocks in a row. Bounces reset the count.',
      '20-bit counter (adder + register) + comparator.'),
    card('3. Edge detector → one-clock pulse', 'verilog', `
btn_prev  <= btn_clean;
btn_pulse <= btn_clean & ~btn_prev;    // 1 only on the rising edge`,
      'High for exactly one clock when the button goes from 0 to 1. Holding the button does not restart the run.',
      '1 flip-flop + 1 AND gate + 1 NOT gate (+ output flip-flop).'),
    card('4. 7-segment: scan one digit at a time', 'verilog', `
assign digit_sel = refresh_cnt[19:17];          // changes every 2^17 clocks
case (digit_sel)
an = ~(8'b0000_0001 << digit_sel);           // active-low: one digit on
case (digit_sel)
    3'd0: sym = pred_digit;                         // rightmost (shortened)
    ...
endcase
case (sym) 5'd0: seg = 7'b100_0000; ...  endcase           // active-low`,
      'Only one digit is on at a time. Each digit stays on for 1.3 ms, and all 8 repeat about 95 times a second, so the eye sees all of them.',
      'Free-running counter + 3-to-8 decoder (an) + 7-segment decoder (case → LUTs).'),
    card('5. VGA: counters and sync', 'verilog', `
assign pix_tick = (pix_div == 2'd3);            // every 4th clock = 25 MHz
if (pix_tick) h_cnt <= (h_cnt == 799) ? 0 : h_cnt + 1;   // (shortened)
vga_hs <= ~((h_cnt >= 656) && (h_cnt < 752));   // low during sync`,
      'h_cnt counts 0–799 across a line and v_cnt counts 0–524 down the screen. HSYNC is low for 96 pixels.',
      'Two 10-bit counters + comparators. The outputs are registered (flip-flops).'),
    card('6. UART receive: sample in the middle', 'verilog', `
DATA: if (cnt == CLKS_PER_BIT - 1) begin       // one bit time passed
          cnt   <= 0;
          shift <= {rx_s2, shift[7:1]};         // LSB first
          if (bit_idx == 7) state <= STOP;
          else bit_idx <= bit_idx + 1;
      end else cnt <= cnt + 1;`,
      'After the start bit we wait half a bit, then one full bit each time, so every sample is in the middle of a bit.',
      'FSM (2-bit state) + 16-bit counter + 8-bit shift register.'),
  ].join(''),
  maths: `<p><b>Debounce count.</b></p>
<p>Step 1. Clocks in 10 ms at 100 MHz:</p>${M('N = 100 \\times 10^{6} \\times 10 \\times 10^{-3} = 1{,}000{,}000')}
<p>Step 2. Bits needed: ${m('2^{20} = 1{,}048{,}576 \\ge 1{,}000{,}000')}, so <b>20 bits</b>. (The lecture's 50 MHz gives 500,000, which needs 19 bits.)</p>
<p><b>UART clocks per bit.</b></p>${M('\\frac{100{,}000{,}000}{115{,}200} = 868.06 \\approx 868')}
<p><b>VGA frame rate.</b> One pixel tick every 4 clocks = 25 MHz. One frame = 800 × 525 ticks:</p>${M('\\frac{25{,}000{,}000}{800 \\times 525} \\approx 59.5\\,\\text{Hz}')}
<p><b>7-segment.</b> Each digit is on for ${m('2^{17}')} clocks:</p>${M('\\boxed{2^{17} \\times 10\\,\\text{ns} = 1.31\\,\\text{ms per digit}, \\quad 8 \\times 1.31 = 10.5\\,\\text{ms} \\Rightarrow 95\\,\\text{Hz}}')}`,
  numbers: [
    ['1,000,000', 'debounce clocks = 10 ms (20-bit counter)'], ['868', 'clocks per UART bit (115,200 baud, 8N1)'],
    ['0xFF + 784', 'bytes in (start marker + drawing); 33 bytes back (32 hidden + digit)'],
    ['640 × 480', 'visible; 800 × 525 total; 25 MHz tick; ≈ 59.5 Hz'], ['656–751 / 490–491', 'HSYNC low (96 px) / VSYNC low (2 lines)'],
    ['8 × 8', 'each MNIST pixel drawn as an 8×8 block (28×28 → 224×224)'], ['2^17 clocks', 'per 7-seg digit (1.31 ms), 95 Hz full scan'],
    ['Active-low', '7-seg segments, anodes, and CPU_RESETN'],
  ],
  qa: [
    ['Why do you need debounce?', 'A mechanical button bounces for a few ms, which gives many edges and would start many runs. We accept a change only if it is stable for 10 ms.'],
    ['Why two flip-flops before the debounce?', 'The button is asynchronous to the clock, so the first flip-flop can go metastable. The second flip-flop gives it one full clock to settle.'],
    ['Why make a one-clock pulse?', 'The controller needs start for one clock. A level would restart the run while the button is held.'],
    ['How do 8 digits share one set of segment pins?', 'Multiplexing: only one anode is on at a time. Each digit is on for 1.3 ms, and the full cycle is about 95 Hz, so the eye sees all of them.'],
    ['Why a clock enable and not a divided clock?', 'A clock made by logic has skew and creates a second clock domain, which makes timing hard. With one 100 MHz clock plus a tick every 4th clock, everything stays synchronous.'],
    ['How is HSYNC made?', 'h_cnt counts 0–799 at 25 MHz. HSYNC is low when 656 ≤ h_cnt < 752. It is set in a clocked block, so it is glitch-free.'],
    ['How does the VGA show the image?', 'Address = image × 784 + row × 28 + col, where row = (y − 48)/8 and col = (x − 64)/8. Each MNIST pixel becomes an 8×8 block. It reads port B of the image BRAM.'],
    ['Why does UART sample in the middle of each bit?', 'The edges of a bit are uncertain. Waiting half a bit after the start edge, then one full bit each time, puts every sample in the middle, where the bit is stable.'],
    ['What is 8N1 and why 868?', '8 data bits, no parity, 1 stop bit, so 10 bits per byte with the start bit. 100 MHz ÷ 115,200 = 868 clocks per bit.'],
    ['What does the .xdc file do?', 'It maps each top-module port to a package pin (e.g. the clock on E3) and creates the 100 MHz (10 ns) clock, so Vivado can place the design and check timing.'],
  ],
});

// ---------- write ----------
for (const p of MEMBERS) fs.writeFileSync(path.join(OUT, p.file + '.html'), page(p));
const idx = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Group 15 viva guides</title><style>${CSS}</style></head><body>
<header><div class="kicker">EC5202 · Group 15</div><h1>Viva guides</h1><p class="one">One guide per member. Each guide has the whole project on one page, then your part explained with the lecture topics.</p></header>
${table(['Member', 'Part', 'Guide'], MEMBERS.map(p => [p.name, p.part, `<a href="${p.file}.html">${p.file}.html</a>`]))}
<h2>How to study (1 hour each)</h2><ol><li>Read section 1 aloud 3 times, then say it without looking.</li><li>Draw the block diagram (section 2) from memory.</li><li>Go through section 4: for each lecture topic, point at the line in your code.</li><li>Do the maths in section 6 on paper.</li><li>Cover the answers in sections 8 and 9. Answer aloud, then check.</li></ol></body></html>`;
fs.writeFileSync(path.join(OUT, 'index.html'), idx);
console.log('ok', MEMBERS.map(p => p.file).join(' '));
