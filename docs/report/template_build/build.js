// Builds the MNIST accelerator report in the course template format (GP_51 template).
// Usage: node build.js pages.json out.docx   (pages.json maps anchor ids -> page numbers)
const fs = require('fs');
const path = require('path');
const {
  Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell,
  AlignmentType, WidthType, BorderStyle, ShadingType, PageBreak, Footer, PageNumber,
  LevelFormat, Bookmark, InternalHyperlink, PositionalTab, PositionalTabAlignment,
  PositionalTabRelativeTo, PositionalTabLeader, TableLayoutType, VerticalAlign, Tab, TabStopType, LeaderType
} = require('docx');

const IMG = path.join(__dirname, 'img');
const pages = fs.existsSync(process.argv[2]) ? JSON.parse(fs.readFileSync(process.argv[2])) : {};
const OUT = process.argv[3] || 'report.docx';

const FONT = 'Times New Roman';
const MONO = 'Consolas';
const TEXT_W = 9029; // A4 11909 - 2 x 1440
const pg = id => String(pages[id] ?? '00');

// ---------- inline text: **bold**, `code`, _italic_ ----------
function runs(text, base = {}) {
  const out = [];
  for (const part of text.split(/(\*\*[^*]+\*\*|`[^`]+`|~[^~]+~)/g)) {
    if (!part) continue;
    if (part.startsWith('**')) out.push(new TextRun({ text: part.slice(2, -2), bold: true, font: FONT, size: 24, ...base }));
    else if (part.startsWith('`')) out.push(new TextRun({ text: part.slice(1, -1), font: MONO, size: 20, ...base }));
    else if (part.startsWith('~') && part.length > 2) out.push(new TextRun({ text: part.slice(1, -1), italics: true, font: FONT, size: 24, ...base }));
    else out.push(new TextRun({ text: part, font: FONT, size: 24, ...base }));
  }
  return out;
}
const P = (text, opt = {}) => new Paragraph({ children: runs(text), spacing: { after: 160, line: 300 }, alignment: AlignmentType.JUSTIFIED, ...opt });
const blank = () => new Paragraph({ children: [] });

// ---------- headings ----------
const toc = [];      // {level, text, id}
const figs = [];     // {n, text, id}
let tblN = 0;
let chapterNo = 0, secNo = 0;

function chapter(title, id, { numbered = true } = {}) {
  let text;
  if (numbered) { chapterNo++; secNo = 0; text = `${chapterNo}. ${title}`; }
  else text = title;
  toc.push({ level: 1, text: numbered ? `${chapterNo}. CHAPTER ${chapterNo} - ${title.toUpperCase()}` : title.toUpperCase(), id, body: text });
  return new Paragraph({
    pageBreakBefore: true, keepNext: true, spacing: { after: 240 },
    children: [new Bookmark({ id, children: [new TextRun({ text, bold: true, underline: {}, font: FONT, size: 32 })] })]
  });
}
function section(title, id) {
  secNo++;
  const text = `${chapterNo}.${secNo} ${title}`;
  toc.push({ level: 2, text: text.toUpperCase(), id, body: text });
  return new Paragraph({
    keepNext: true, spacing: { before: 280, after: 160 },
    children: [new Bookmark({ id, children: [new TextRun({ text, bold: true, underline: {}, font: FONT, size: 26 })] })]
  });
}
const sub = text => new Paragraph({ keepNext: true, spacing: { before: 200, after: 120 }, children: [new TextRun({ text, bold: true, font: FONT, size: 24 })] });
const intro = text => new Paragraph({ children: runs(text, { bold: true }), spacing: { after: 200, line: 300 }, alignment: AlignmentType.JUSTIFIED });

// ---------- lists ----------
let listInst = 0;
function bullets(items) {
  listInst++;
  return items.map(t => new Paragraph({ numbering: { reference: 'bul', level: 0, instance: listInst }, children: runs(t), spacing: { after: 100, line: 300 }, alignment: AlignmentType.JUSTIFIED }));
}
function numbers(items) {
  listInst++;
  return items.map(t => new Paragraph({ numbering: { reference: 'num', level: 0, instance: listInst }, children: runs(t), spacing: { after: 100, line: 300 }, alignment: AlignmentType.JUSTIFIED }));
}

// ---------- code and equations ----------
function code(lines) {
  return lines.split('\n').map((l, i, a) => new Paragraph({
    children: [new TextRun({ text: l.length ? l : ' ', font: MONO, size: 18 })],
    shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F2F2F2' },
    spacing: { before: i === 0 ? 120 : 0, after: i === a.length - 1 ? 200 : 0, line: 260 },
    indent: { left: 200, right: 200 }, keepLines: true, keepNext: i < a.length - 1
  }));
}
const eq = text => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 80, after: 160 }, children: [new TextRun({ text, italics: true, font: 'Cambria Math', size: 24 })] });

// ---------- figures ----------
function figure(file, title, id, widthPx = 580) {
  const buf = fs.readFileSync(path.join(IMG, file));
  const { w, h } = imgSize(path.join(IMG, file));
  const height = Math.round(widthPx * h / w);
  figs.push({ n: figs.length + 1, text: `FIGURE ${figs.length + 1} : ${title.toUpperCase()}`, id });
  const n = figs.length;
  return [
    new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 200, after: 80 },
      children: [new ImageRun({ data: buf, type: file.endsWith('.png') ? 'png' : 'jpg', transformation: { width: widthPx, height } })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 },
      children: [new Bookmark({ id, children: [new TextRun({ text: `FIGURE ${n} : ${title.toUpperCase()}`, font: FONT, size: 24 })] })] })
  ];
}
function imgSize(f) {
  const b = fs.readFileSync(f);
  if (b[0] === 0x89) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  let i = 2; // JPEG: scan for SOF marker
  while (i < b.length) {
    const m = b[i + 1], len = b.readUInt16BE(i + 2);
    if (m >= 0xC0 && m <= 0xC3) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  throw new Error('size ' + f);
}

// ---------- tables ----------
const border = { style: BorderStyle.SINGLE, size: 4, color: '808080' };
const borders = { top: border, bottom: border, left: border, right: border };
function table(title, head, rows, widths) {
  tblN++;
  const total = widths.reduce((a, b) => a + b, 0);
  const w = widths.map(x => Math.round(x * TEXT_W / total));
  w[w.length - 1] += TEXT_W - w.reduce((a, b) => a + b, 0);
  const cell = (t, i, isHead) => new TableCell({
    borders, width: { size: w[i], type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER,
    shading: isHead ? { type: ShadingType.CLEAR, color: 'auto', fill: 'D9D9D9' } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: [new Paragraph({ children: runs(t, { size: 21, ...(isHead ? { bold: true } : {}) }), spacing: { after: 0 } })]
  });
  return [
    new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 200, after: 100 },
      children: [new TextRun({ text: `TABLE ${tblN} : ${title.toUpperCase()}`, font: FONT, size: 24 })] }),
    new Table({
      width: { size: TEXT_W, type: WidthType.DXA }, columnWidths: w, layout: TableLayoutType.FIXED,
      rows: [new TableRow({ tableHeader: true, children: head.map((t, i) => cell(t, i, true)) }),
             ...rows.map(r => new TableRow({ cantSplit: true, children: r.map((t, i) => cell(t, i, false)) }))]
    }),
    new Paragraph({ children: [], spacing: { after: 120 } })
  ];
}

// =====================================================================
// CONTENT
// =====================================================================
const body = [];
const add = (...xs) => { for (const x of xs) Array.isArray(x) ? body.push(...x) : body.push(x); };

// ---------- Abstract ----------
add(chapter('Abstract', 'abstract', { numbered: false }));
add(P('We designed, verified and built a hardware accelerator that recognises handwritten digits (0–9) from the MNIST dataset. The design runs on the Artix-7 FPGA of a Digilent Nexys A7-100T board and is written in Verilog-2001. It computes a fully connected neural network with 784 inputs, 32 hidden neurons and 10 outputs, using 8-bit signed weights and a 24-bit accumulator.'));
add(P('The network was trained in Python with NumPy and then converted to integers. The 8-bit model is correct on **96.80 %** of the 10,000 MNIST test images, the same as the floating-point model (96.77 %). A Python "golden model" computes every intermediate value, and the hardware matches it exactly: all 16 stored test images give the same hidden values and the same digit in simulation and on the real board.'));
add(P('One multiply-accumulate (MAC) unit, packed into a single DSP48 slice, does all 25,408 multiplications. One digit takes **25,494 clock cycles = 255 µs** at 100 MHz. Timing is met with **0.708 ns** of slack. The whole design uses 603 LUTs (about 1 % of the chip), 554 flip-flops, 13.5 block RAMs and 1 DSP. The board shows the input image, the predicted digit and the 32 hidden-neuron values on a VGA monitor, and the seven-segment display shows the true and predicted digit. As an extra, a laptop program lets a user draw a digit with the mouse; it is sent to the FPGA over the USB-UART and recognised live.'));
add(P('**Keywords:** FPGA, Verilog, neural network, MNIST, fixed-point, quantisation, multiply-accumulate, finite state machine, block RAM, VGA, UART.'));

// ---------- 1 Introduction ----------
add(chapter('Introduction', 'ch1'));
add(intro('This chapter gives the aim of the project, its objectives and its scope.'));
add(P('Neural networks are usually run on CPUs and GPUs. Many small devices cannot use them, because they need low power, low cost or a fixed response time. An FPGA can run a network as dedicated hardware: every clock cycle does useful work, and the time per answer is known exactly. The goal of this project was to build such an accelerator ourselves, from the network maths down to the board pins, and to prove that it computes exactly what the trained model computes.'));
add(section('Objectives', 'ch1-1'));
add(numbers([
  'Train a small neural network for MNIST digits that is above **95 %** accurate after conversion to 8-bit integers.',
  'Implement the network in Verilog with block RAM for all weights and images, and run it at **100 MHz** on the Nexys A7-100T.',
  'Make the hardware match a Python golden model **bit for bit**, including its mistakes.',
  'Give every module a self-checking testbench that prints PASS or FAIL.',
  'Build a clear demonstration: switches choose an image, a button starts the network, and the result appears on a VGA monitor, the seven-segment display and LEDs.'
]));
add(section('Scope', 'ch1-2'));
add(P('The network size (784 → 32 → 10) and the number formats were fixed early (week 2), so that the four team members could work in parallel. We chose one MAC unit instead of many, because the main aim was a design that is correct and easy to explain. Chapter 8 describes how to make it about 8 times faster. Training is done offline on a laptop; the FPGA only does inference.'));
add(section('Report Structure', 'ch1-3'));
add(P('Chapter 2 gives the background. Chapter 3 shows the whole system. Chapter 4 explains training and 8-bit conversion. Chapter 5 describes each hardware block and Chapter 6 how we verified it. Chapter 7 gives the measured results, Chapter 8 discusses problems, limits and future work, Chapter 9 lists who did what, and Chapter 10 concludes.'));

// ---------- 2 Background ----------
add(chapter('Background', 'ch2'));
add(intro('This chapter explains the dataset, the network, the number format and the FPGA resources that the design uses.'));
add(section('The MNIST Dataset', 'ch2-1'));
add(P('MNIST [1] contains 70,000 grey-scale images of handwritten digits: 60,000 for training and 10,000 for testing. Each image is 28 × 28 = 784 pixels, with values from 0 (black) to 255 (white). It is the standard first benchmark for digit recognition.'));
add(section('A Fully Connected Network', 'ch2-2'));
add(P('Our network has two layers. Each **neuron** multiplies every input by its own weight, adds all the products and a bias, and passes the total through an activation function.'));
add(sub('Layer 1 (32 neurons, n = 0 … 31)'));
add(eq('accₙ = b1ₙ + Σ (i = 0 … 783) w1ₙ,ᵢ · pixelᵢ'));
add(eq('hiddenₙ = min( 127 , max(0, accₙ) >> 11 )'));
add(sub('Layer 2 (10 outputs, m = 0 … 9)'));
add(eq('scoreₘ = b2ₘ + Σ (j = 0 … 31) w2ₘ,ⱼ · hiddenⱼ'));
add(sub('Answer'));
add(eq('digit = argmax ( score₀ … score₉ )      (on a tie, the lower index wins)'));
add(P('Each hidden neuron learns to detect one pattern of strokes, for example "a loop at the top" or "a vertical line on the right". Each output neuron adds up evidence from the 32 patterns for its digit. The biggest of the 10 scores is the answer. In total one image needs 784 × 32 + 32 × 10 = **25,408 multiply-adds**.'));
add(section('Fixed-Point Arithmetic', 'ch2-3'));
add(P('Floating-point maths is large and slow in FPGA logic. Integer maths is small and fast. We therefore store every weight as an 8-bit signed integer (−127 … 127), every bias as a 16-bit signed integer, and every pixel as a 7-bit unsigned value (0 … 127). A scale factor is chosen so that the integer network gives the same answers as the float one [6]. The shift ">> 11" (divide by 2,048) brings the large layer-1 totals back to the 0 … 127 range, so they can be used as inputs to layer 2.'));
add(section('FPGA Resources Used', 'ch2-4'));
add(bullets([
  '**Block RAM (BRAM):** 36-kbit memory blocks inside the FPGA [3]. Our weights and images are stored here. A BRAM read is **synchronous**: the data appears one clock after the address.',
  '**DSP48E1 slice:** a hard 25 × 18 multiplier with a 48-bit adder and registers [4]. One slice does a full multiply-accumulate in one clock.',
  '**LUTs and flip-flops:** general logic for the controller, counters, comparators and display drivers.'
]));
add(P('The XC7A100T on the Nexys A7 [2] has 63,400 LUTs, 126,800 flip-flops, 135 BRAM tiles, 240 DSP slices and a 100 MHz oscillator.'));

// ---------- 3 System overview ----------
add(chapter('System Overview', 'ch3'));
add(intro('This chapter shows the complete system and how the demonstration works.'));
add(section('Block Diagram', 'ch3-1'));
add(P('Figure 1 shows the complete system. The accelerator core (`top`) contains the network. Around it, `nexys_top` connects the board: switches, buttons, LEDs, the seven-segment display, the VGA port and the USB-UART. Green blocks are outside the FPGA, blue blocks are control and interface logic, grey blocks are memories and orange is the accelerator core.'));
add(figure('system.png', 'System overview', 'fig-system'));
add(section('Demonstration Modes', 'ch3-2'));
add(sub('Mode 1 – stored images'));
add(P('16 MNIST test images are stored in block RAM. The switches SW3–SW0 choose one (0–15). Pressing the centre button BTNC starts the network. After 255 µs the result appears:'));
add(bullets([
  'The **VGA monitor** shows the input image 8 times larger, the predicted digit as a large 7-segment shape, and 32 bars for the hidden-neuron values. The border is green when the prediction equals the true label and red when it is wrong; cyan means "waiting".',
  'The **seven-segment display** shows the image number, "t" with the true digit, and "P" with the predicted digit.',
  '**LED0** means "done" and **LED1** means "correct".'
]));
add(sub('Mode 2 – live drawing'));
add(P('A Python program on the laptop (`draw_ui.py`) lets the user draw a digit with the mouse. When the mouse is released, the 28 × 28 image is sent to the FPGA over the USB-UART. The FPGA runs the network automatically, shows the result in yellow (there is no true label to compare with), and sends the 32 hidden values and the digit back. The laptop checks them against its own copy of the 8-bit model. Moving a switch or pressing BTNC returns to Mode 1.'));
add(section('Main Specifications', 'ch3-3'));
add(table('Main specifications', ['Item', 'Value'], [
  ['Network', '784 → 32 (ReLU) → 10, fully connected'],
  ['Number formats', 'pixel 0 … 127 unsigned; weight 8-bit signed; bias 16-bit signed; accumulator 24-bit signed'],
  ['Parameters', '25,408 weights + 42 biases'],
  ['Clock', '100 MHz (one MAC per clock)'],
  ['Time per digit', '25,494 clocks = 254.9 µs (about 3,900 digits per second)'],
  ['Accuracy (10,000 test images)', '96.80 % (8-bit); 96.77 % (floating point)'],
  ['Outputs', 'VGA 640 × 480 at 60 Hz, 8-digit seven-segment, 2 LEDs, UART 115,200 baud']
], [3, 7]));

// ---------- 4 Software model ----------
add(chapter('Software Model', 'ch4'));
add(intro('This chapter explains how the network was trained, converted to 8-bit integers and exported for the hardware. Python is the "referee" of the project: it computes the exact answer the hardware must give. All scripts are in python/ and use only NumPy.'));
add(section('Training (train.py)', 'ch4-1'));
add(P('Pixels are first reduced to 0 … 127 (shift right by 1), exactly as on the FPGA, then divided by 127 for training. The network is trained with softmax cross-entropy loss and the Adam optimiser [5] (learning rate 0.001, β₁ = 0.9, β₂ = 0.999), batch size 128, for 18 epochs. Weights start with He initialisation and a fixed random seed (42), so the result is **repeatable**: retraining produced exactly the same 25,408 weights that are in the repository. Training takes about 25 seconds on a laptop and reaches 98.6 % on training data and 96.77 % on the 10,000 test images.'));
add(section('Conversion to Integers (quantize.py)', 'ch4-2'));
add(P('The float weights are scaled and rounded to integers. Two scale factors are used: sₕ for the hidden layer and sₒ for the scores.'));
add(eq('w1_int = round( w1 · 2¹¹ · sₕ / 127 )          b1_int = round( b1 · 2¹¹ · sₕ )'));
add(eq('w2_int = round( w2 · sₒ / sₕ )                   b2_int = round( b2 · sₒ )'));
add(P('The hardware pixel is p = 127·x, where x is the float pixel (0 … 1). Putting the formulas into the layer-1 sum, the two factors of 127 cancel:'));
add(eq('acc = 2¹¹ · sₕ · ( b1 + Σ w1ᵢ · xᵢ ) = 2¹¹ · sₕ · z'));
add(eq('acc >> 11  ≈  sₕ · z'));
add(P('So the hardware hidden value is sₕ times the float hidden value z, and each score is sₒ times the float score. Multiplying all ten scores by the same positive number does not change which one is largest, so argmax gives the same answer. The script tries 12 × 10 = 120 pairs (sₕ, sₒ). It rejects any pair where a weight leaves −127 … 127 or a bias leaves the 16-bit range, and keeps the pair with the best accuracy on 1,200 training images. The chosen pair is **sₕ = 5, sₒ = 128**.'));
add(table('The converted model', ['Quantity', 'Value'], [
  ['Layer-1 weight range', '−85 … 89'],
  ['Layer-2 weight range', '−42 … 35'],
  ['Layer-1 bias range', '−2,277 … 4,359'],
  ['Layer-2 bias range', '−26 … 41'],
  ['Hidden values clipped at 127 (all 10,000 test images)', '0 %'],
  ['Accuracy, floating point', '96.77 %'],
  ['Accuracy, 8-bit integer (same maths as the FPGA)', '**96.80 %** (9,680 / 10,000)'],
  ['Per-digit accuracy, lowest → highest', '94.6 % (digit 8) → 98.9 % (digit 1)']
], [6, 4]));
add(P('The integer model is as accurate as the float model, so 8 bits are enough for this network.'));
add(section('Accumulator Range', 'ch4-3'));
add(P('A 24-bit signed accumulator holds −8,388,608 … 8,388,607. We checked every running total for all 10,000 test images (not only the final totals). The largest running total in layer 1 is **306,102**, about 27 times below the limit. The largest score is 6,079.'));
add(P('We also computed the worst case for **any** possible image from the real weights: every pixel with a positive weight set to 127 and every other pixel set to 0 (and the reverse for the most negative case):'));
add(eq('max over n of ( bₙ + 127 · Σ positive w1ₙ,ᵢ ) = 734,028'));
add(eq('min over n of ( bₙ + 127 · Σ negative w1ₙ,ᵢ ) = −821,550'));
add(P('This is about 10 times below the 24-bit limit, so the accumulator can never overflow, even for an unusual hand-drawn image. The golden model (`golden.py`) also stops with an error if any total ever leaves the 24-bit range.'));
add(section('Golden Model and Memory Files', 'ch4-4'));
add(P('`golden.py` runs the network one multiply at a time, in the same order as the hardware, and a fast NumPy version checks the same results on all 10,000 images. `export_hex.py` then writes the files that Verilog loads with `$readmemh`. The layer-1 weight matrix is transposed before it is written, so that the file order is neuron by neuron (address n·784 + i), exactly as the controller reads it.'));
add(table('Memory files (one hexadecimal value per line, two\'s complement for negative numbers)', ['File', 'Lines', 'Bits', 'Contents'], [
  ['`weights.hex`', '25,408', '8', 'layer 1 at n·784 + i, then layer 2 at 25,088 + m·32 + j'],
  ['`biases.hex`', '42', '16', '32 layer-1 biases, then 10 layer-2 biases'],
  ['`images.hex`', '12,544', '8', '16 test images × 784 pixels, row by row'],
  ['`labels.hex`', '16', '4', 'true digit of each stored image'],
  ['`exp_hidden.hex`, `exp_scores.hex`, `exp_digit.hex`', '512, 160, 16', '8, 24, 4', 'expected answers for the testbenches']
], [3.4, 1.3, 1, 4.3]));
add(P('The 16 stored images cover all ten digits. On purpose, image 5 is a "5" that the model reads as a "6". This lets us show that the hardware copies the trained model exactly, **including its mistakes**, instead of giving a different answer.'));

// ---------- 5 Hardware design ----------
add(chapter('Hardware Design', 'ch5'));
add(intro('This chapter describes every hardware block. The design has 18 Verilog modules in rtl/, one module per file.'));
add(P('We followed fixed rules: Verilog-2001; `<=` in clocked blocks and `=` in combinational blocks; every combinational output gets a value on every path (no latches); `signed` on weights, biases and the accumulator; and modules connected by port name. `top.v` contains only wires and instances, with no logic of its own except three small multiplexers.'));
add(section('Datapath', 'ch5-1'));
add(P('Figure 2 shows the accelerator core. Solid arrows carry data; dashed arrows carry addresses and control from the controller. The first multiplexer chooses a stored image or the laptop drawing; the second chooses the layer-1 input (pixel) or the layer-2 input (hidden value).'));
add(figure('datapath.png', 'Accelerator core datapath (top.v)', 'fig-datapath'));
add(P('Only one MAC unit exists. It is shared by every neuron of both layers, one after the other:'));
add(numbers([
  '**Layer 1, 32 times:** load the bias into the accumulator; add 784 products ~pixel × weight~; pass the total through ReLU-clip; write the 8-bit result into `hidden_buf`.',
  '**Layer 2, 10 times:** load the bias; add 32 products ~hidden × weight~; give the total (the score) to `argmax`.',
  'After the 10th score, `argmax` holds the predicted digit and the controller pulses `done`.'
]));
add(P('Layer 1 and layer 2 never run at the same time, so the same MAC, the same weight ROM and the same bias ROM serve both. The input multiplexer `mac_pixel = layer ? hidden_rd : image_px` is the only difference between the two layers. Both inputs are 0 … 127, so the MAC does not need to know which layer it is in.'));
add(section('Memories', 'ch5-2'));
add(table('Memories in the design (all reads are synchronous: data arrives one clock after the address)', ['Module', 'Size', 'Implemented as', 'Notes'], [
  ['`rom_weights`', '25,408 × 8', 'block RAM', 'signed output; address from the controller'],
  ['`rom_bias`', '42 × 16', 'block RAM', 'signed output; sign-extended to 24 bits in the MAC'],
  ['`rom_image`', '12,544 × 8', 'block RAM, dual-port', 'port A for the network, port B for VGA'],
  ['`rom_label`', '16 × 4', 'block RAM', 'true digit of each stored image'],
  ['`draw_ram`', '784 × 8', 'block RAM, 1 write + 2 read ports', 'image drawn on the laptop'],
  ['`hidden_buf`', '32 × 8', 'distributed (LUT) RAM', 'layer-1 results; one shared address']
], [2.2, 1.8, 3, 4]));
add(P('The image ROM is dual-port so that the VGA controller can read the picture at any time without disturbing the network. The address of pixel i of image k is k·784 + i. The controller computes k·784 without a multiplier, because 784 = 512 + 256 + 16:'));
add(eq('k · 784 = (k << 9) + (k << 8) + (k << 4)'));
add(P('The shifts are only wiring, so this costs two small adders.'));
add(section('Controller (Finite State Machine)', 'ch5-3'));
add(P('The controller is a Moore state machine with 8 states (Figure 3). It produces every address and every control signal; the compute blocks only follow them. It has one shared input counter (0 … 783 in layer 1, 0 … 31 in layer 2), a hidden-neuron counter (0 … 31), an output counter (0 … 9) and a weight counter that walks through all 25,408 weight addresses in order. Because the weights are stored in the order they are used, the weight address is a simple up-counter.'));
add(figure('fsm.png', 'Controller state diagram', 'fig-fsm', 520));
add(table('What each controller state does, and for how many clocks', ['State', 'Main outputs', 'Clocks'], [
  ['IDLE', '`busy` = 0; waits for `start`; pre-loads bias address 0', '—'],
  ['L1_BIAS', '`load_bias`: accumulator ← bias of neuron n; sends address 0', '1'],
  ['L1_MAC', 'sends addresses 1 … 783; `acc_en` adds one product per clock; one extra "drain" clock', '784'],
  ['L1_STORE', '`h_we`: hidden[n] ← ReLU-clip(acc); pre-loads the next bias address', '1'],
  ['L2_BIAS', '`load_bias`: accumulator ← bias of output m', '1'],
  ['L2_MAC', 'reads hidden 0 … 31 and the matching weights', '32'],
  ['ARGMAX', '`score_valid`: argmax compares score m; pre-loads the next bias address', '1'],
  ['DONE', 'one-clock `done` pulse', '1']
], [1.6, 7, 1.2]));
add(sub('Clock cycles per digit'));
add(eq('Layer 1:  32 × (1 + 784 + 1) = 25,152'));
add(eq('Layer 2:  10 × (1 + 32 + 1) = 340'));
add(eq('Total:  25,152 + 340 + 1 (IDLE) + 1 (DONE) = 25,494 clocks'));
add(eq('25,494 × 10 ns = 254.9 µs'));
add(P('This matches the simulation exactly. Of these clocks, 25,408 do a multiply-add, so the MAC is busy 25,408 / 25,494 = 99.7 % of the time.'));
add(sub('The one-clock block RAM delay'));
add(P('The most important timing detail is that block RAM gives its data one clock after the address (Figure 4). If the controller enabled the adder in the same clock as the address, the MAC would add the wrong (old) values. So the controller delays the enable by one clock in a flip-flop called `data_valid_d`, and `acc_en = data_valid_d`. After the last address (783), one extra "drain" clock adds the last product before L1_STORE. The bias address is also sent one state early (in IDLE, L1_STORE or ARGMAX), so the bias is ready when `load_bias` is high.'));
add(figure('timing.png', 'Timing of one layer-1 neuron', 'fig-timing'));
add(section('Compute Blocks', 'ch5-4'));
add(sub('MAC unit (mac.v)'));
add(code(`wire signed [16:0] product;
assign product = $signed({1'b0, pixel}) * weight;

always @(posedge clk) begin
    if (!rst_n)          acc <= 24'sd0;
    else if (load_bias)  acc <= {{8{bias[15]}}, bias};  // sign-extend
    else if (acc_en)     acc <= acc + product;
end`));
add(P('The pixel is unsigned but the weight is signed. In Verilog, if one operand is unsigned, the whole expression becomes unsigned, and negative weights would be read as large positive numbers (−1 would become 255). So we add a 0 bit in front of the pixel (`{1\'b0, pixel}`) and mark it `$signed`; now both operands are signed and the 17-bit product is correct. The bias is sign-extended by copying its top bit 8 times. The reset is synchronous, because the DSP48 registers only support a synchronous reset. Vivado maps the multiplier, the adder and the 24-bit register into **one DSP48E1 slice** (we asked for this with `(* use_dsp = "yes" *)`).'));
add(sub('ReLU-clip (relu_clip.v)'));
add(code(`assign shifted = acc >>> 11;           // divide by 2048
always @(*) begin
    if (acc < 0)                 out = 8'd0;     // ReLU
    else if (shifted > 24'sd127) out = 8'd127;   // saturate
    else                         out = shifted[7:0];
end`));
add(P('This block is purely combinational. "acc < 0" is just the sign bit. The shift by a constant costs nothing: it only selects different wires. The compare with 127 is a few LUTs, and the output is a 3-way multiplexer. The result is written into `hidden_buf` in the L1_STORE clock. For example, acc = 100,000 gives 100,000 / 2,048 = 48, acc = 300,000 gives 146 which is clipped to 127, and a negative acc gives 0.'));
add(sub('Argmax (argmax.v)'));
add(P('Argmax receives the 10 scores one by one. For the first score (`out_idx == 0`) it always stores it; after that it replaces the stored best only if the new score is **strictly greater** (`>`). So on a tie the lower digit wins, which is the same rule as NumPy\'s `argmax` in the golden model. Its hardware is one 24-bit signed comparator, a 24-bit register for the best score and a 4-bit register for its index.'));
add(section('Board Input and Output', 'ch5-5'));
add(bullets([
  '**debounce.v:** two flip-flops synchronise the button to the clock (to avoid metastability). A 20-bit counter accepts a new button level only after it has been stable for 10 ms (1,000,000 clocks). The output is a single one-clock `start` pulse per press.',
  '**seven_seg.v:** the 8 digits share one set of segment wires, so the driver lights one digit at a time and moves to the next every 2¹⁷ clocks (about 1.3 ms). The whole display is refreshed about 95 times per second, so the eye sees all 8 digits at once. It shows the image number, "t" + the true label and "P" + the prediction. The anodes and segments are active-low.',
  '**vga_ctrl.v:** standard 640 × 480 at 60 Hz timing. A pixel "tick" every 4 clocks gives the 25 MHz pixel rate (a clock enable, not a second clock). Horizontal (800) and vertical (525) counters make the sync pulses and tell which screen area is being drawn: the 28 × 28 image shown 8× larger, the predicted digit drawn as a large seven-segment shape, and 32 bars whose height is 4 × the hidden value. The image memory has a one-clock delay, but the pixel changes only every 4 clocks, so the data is always ready in time.',
  '**Result latch (in nexys_top.v):** `done` is only one clock long, so the digit, "done" and "correct" are stored in registers and held until the next start or switch change. `correct = (digit == true_label)`.'
]));
add(figure('photo_correct.jpg', 'Image 7 predicted correctly (green)', 'fig-correct', 480));
add(figure('photo_wrong.jpg', 'Image 5 predicted as 6 (red), same as Python', 'fig-wrong', 480));
add(section('Live Drawing over UART', 'ch5-6'));
add(P('This feature was added after the main design worked. It reuses the accelerator without changing the controller.'));
add(bullets([
  '**uart_rx.v / uart_tx.v:** 8 data bits, no parity, 1 stop bit at 115,200 baud. One bit lasts 100 MHz / 115,200 ≈ **868 clocks**. The receiver synchronises the input with two flip-flops, waits half a bit to reach the middle of the start bit, then samples each bit in its middle. A byte is accepted only if the stop bit is 1.',
  '**uart_link.v:** the protocol. The laptop sends the byte 0xFF, then 784 pixel bytes (0 … 127). Because a pixel is never 0xFF, 0xFF always restarts a frame, so a lost byte can never shift the image. After the 784th pixel the link pulses `frame_done`. When the network finishes, it sends back 32 hidden-value bytes and 1 digit byte.',
  '**draw_ram.v:** stores the drawing. A multiplexer in `top.v` feeds it to the MAC instead of the image ROM. Both memories have the same one-clock delay, so the controller timing does not change. The drawing sits at addresses 0 … 783, so in draw mode the controller is told "image 0".',
  '**Start logic:** the controller accepts `start` only in IDLE. So `frame_done` sets a `run_pending` flag, and the network starts as soon as it is idle: `start = btn_pulse | (run_pending & !busy & !done)`.'
]));
add(P('Sending one drawing takes 785 bytes × 10 bits / 115,200 = 68 ms, and the reply 2.9 ms. The network itself needs only 0.255 ms, so the UART is the slowest part of this mode.'));
add(figure('draw_ui.jpg', 'Laptop drawing program (draw_ui.py)', 'fig-drawui', 540));
add(figure('photo_setup.jpg', 'Live drawing recognised on the board (yellow)', 'fig-setup', 480));
add(section('Hardware Mapping', 'ch5-7'));
add(table('What each Verilog block becomes in the FPGA (from the Vivado reports)', ['Module', 'Hardware after synthesis'], [
  ['`controller`', '4-bit state register; next-state logic in LUTs; counters = adders + flip-flops; k·784 = shifts (wires) + 2 adders'],
  ['`mac`', 'one DSP48E1: signed multiplier + 24-bit adder + 24-bit register'],
  ['`relu_clip`', 'sign-bit test, comparator, 3-way multiplexer (LUTs); shift = wiring'],
  ['`argmax`', '24-bit signed comparator (LUTs + carry chain); 24 + 4 flip-flops'],
  ['input multiplexers', '8-bit 2-to-1 multiplexers in LUTs'],
  ['ROMs, `draw_ram`', 'RAMB36E1 / RAMB18E1 block RAM, loaded from .hex files at configuration'],
  ['`hidden_buf`', '8 LUTs used as distributed RAM (32 × 8 bits)'],
  ['`debounce`', '2-flip-flop synchroniser, 20-bit counter, edge detector'],
  ['`seven_seg`, `vga_ctrl`', 'counters, comparators and decoders in LUTs; output registers'],
  ['`uart_rx`, `uart_tx`', 'bit-time counters, bit counters, 8-bit (receive) and 10-bit (send) shift registers']
], [2.6, 7.4]));

// ---------- 6 Verification ----------
add(chapter('Verification', 'ch6'));
add(intro('This chapter explains how we proved that the hardware is correct. Our rule was: Python is the referee, and the hardware must match it exactly at every step.'));
add(P('"Close" is not enough. If even one hidden value were different, there would be a bug, even if the final digit happened to be right.'));
add(section('Test Strategy', 'ch6-1'));
add(numbers([
  '**Each block alone.** Python writes test vectors (`python/block_vectors.py`) with inputs and expected outputs, including edge cases: negative totals, totals at the 2,048 step, saturation at 127, negative scores and tied scores.',
  '**The full core, one image.** All 32 hidden values and all 10 scores of image 0 compared with the golden model.',
  '**The full core, all 16 images**, and the full board wrapper with the real button, display and VGA logic.',
  '**The real board.** The FPGA\'s 32 hidden values and digit, sent back over the UART, compared with Python.'
]));
add(P('Every testbench reads its expected values from files, compares by itself and prints PASS or FAIL. No one has to read waveforms to know whether a test passed. Simulation uses Icarus Verilog:'));
add(code('iverilog -g2005 -Wall -o build/sim tb/tb_top.v rtl/*.v && vvp build/sim'));
add(section('Testbench Results', 'ch6-2'));
add(table('All 14 testbenches (all pass)', ['Testbench', 'What it checks', 'Result'], [
  ['`tb_mac`', 'bias load, sign extension, signed products, accumulation against Python vectors', 'PASS'],
  ['`tb_relu_clip`', 'negative → 0, shift by 11, saturation at 127', 'PASS'],
  ['`tb_argmax`', 'largest of 10 scores, negative scores, tie → lower index', 'PASS'],
  ['`tb_controller`', 'every weight, pixel, hidden and bias address; number of each event', 'PASS'],
  ['`tb_rom_weights`, `tb_rom_bias`, `tb_rom_image`, `tb_rom_label`', 'file loading and one-clock read delay (both ports for the image ROM)', 'PASS (4)'],
  ['`tb_hidden_buf`', 'write and read back all 32 entries', 'PASS'],
  ['`tb_top`', 'whole core: all 16 images give the golden digit', '16 / 16'],
  ['`tb_nexys_top`', 'board wrapper with debounce and display: LED0, LED1 and the predicted digit for all 16 images', '16 / 16'],
  ['`tb_seven_seg`', 'digit scanning, characters and active-low outputs', 'PASS'],
  ['`tb_vga_ctrl`', 'one full frame: sync pulse counts, image, digit and bar pixel counts', 'PASS'],
  ['`tb_uart_draw`', 'acts as the laptop: a broken frame, then images 3, 5 and 12 over UART; checks all 33 reply bytes', 'PASS']
], [3.4, 5.4, 1.4]));
add(P('For the board-level testbenches we set the debounce time and display refresh period to small values with parameters, so a full simulation takes seconds instead of hours. The design itself is unchanged.'));
add(section('Board Test', 'ch6-3'));
add(P('On the real board, all 16 stored images were sent through the UART path and the 33 returned bytes were compared with Python: **16 / 16 matched exactly**, hidden values and digit. In Mode 1 the board shows the same digit as the simulation; image 5 is read as 6, exactly like the golden model.'));

// ---------- 7 Results ----------
add(chapter('Implementation Results', 'ch7'));
add(intro('This chapter gives the resource use, timing and performance after place and route.'));
add(P('The design was synthesised, placed and routed with Vivado for the XC7A100T-1CSG324 device, with a 10 ns (100 MHz) clock constraint.'));
add(section('Resource Use', 'ch7-1'));
add(table('Resource use after place and route', ['Resource', 'Used', 'Available', 'Use'], [
  ['Slice LUTs', '603', '63,400', '0.95 %'],
  ['   of which LUT RAM (`hidden_buf`)', '8', '19,000', '0.04 %'],
  ['Flip-flops', '554', '126,800', '0.44 %'],
  ['Block RAM tiles (36 kbit)', '13.5', '135', '10.0 %'],
  ['DSP48E1 slices', '1', '240', '0.42 %'],
  ['I/O pins', '41', '210', '19.5 %'],
  ['Global clock buffers', '1', '32', '3.1 %']
], [4.6, 1.6, 2, 1.8]));
add(P('Memory is the largest cost: the weights alone are 203 kbit. Logic is very small, because one MAC is reused 25,408 times.'));
add(section('Timing', 'ch7-2'));
add(table('Timing after routing', ['Check', 'Worst slack', 'Failing paths'], [
  ['Setup (100 MHz)', '+0.708 ns', '0 of 1,740'],
  ['Hold', '+0.070 ns', '0'],
  ['Pulse width', '+3.750 ns', '0']
], [4, 3, 3]));
add(P('All timing constraints are met. The slowest path starts at the image block RAM output, goes through one LUT (the input multiplexer) and ends at the A input of the DSP48 multiplier: 5.49 ns of data delay inside a 10 ns clock, plus clock delays. From the setup slack, the highest clock frequency is about:'));
add(eq('f_max ≈ 1 / (10 ns − 0.708 ns) = 1 / 9.292 ns ≈ 107.6 MHz'));
add(P('If more speed were needed, a register on the multiplexer output (one more pipeline stage) would remove most of this path.'));
add(section('Performance', 'ch7-3'));
add(table('Performance summary', ['Measure', 'Value'], [
  ['Clocks per digit (measured in simulation)', '25,494'],
  ['Time per digit at 100 MHz', '254.9 µs'],
  ['Throughput', '≈ 3,920 digits per second'],
  ['MAC busy', '99.7 %'],
  ['Accuracy, 10,000 MNIST test images (bit-exact model)', '96.80 %'],
  ['Hardware = Python, simulation', '16 / 16 images'],
  ['Hardware = Python, real board (hidden values + digit)', '16 / 16 images']
], [6.5, 3.5]));
add(P('The board stores only 16 images, so we did not run all 10,000 images on the FPGA. Because the hardware matches the integer model exactly on every value we compared, the 96.80 % of the integer model is also the accuracy of the hardware.'));

// ---------- 8 Discussion ----------
add(chapter('Discussion', 'ch8'));
add(intro('This chapter lists the problems we solved, the main design decisions, the limitations and future work.'));
add(section('Problems Solved', 'ch8-1'));
add(table('Problems and solutions', ['Problem', 'Cause', 'Solution'], [
  ['MAC adds values one step late', 'block RAM data arrives one clock after the address', '`acc_en` delayed by one flip-flop (`data_valid_d`) plus one drain clock; bias address sent one clock early'],
  ['Negative weights became large positive numbers', 'an unsigned pixel with a signed weight makes the whole expression unsigned', 'extend the pixel with a 0 bit and mark it `$signed`'],
  ['Negative biases loaded wrongly', 'a 16-bit value placed in a 24-bit register without sign extension', 'copy bit 15 into the top 8 bits'],
  ['Python and hardware could disagree on ties', '">" and ">=" pick different winners', 'tie rule frozen in the specification: strictly greater, lower index wins'],
  ['Drawn image ignored if it arrived while the network was busy', 'the controller accepts `start` only in IDLE', '`run_pending` flag starts the run when the core becomes idle'],
  ['Weights out of 8-bit range or accuracy loss', 'one fixed scale factor does not fit both layers', 'separate scales for each layer, chosen by search (Section 4.2)']
], [3, 3.4, 3.6]));
add(section('Design Decisions', 'ch8-2'));
add(bullets([
  '**One MAC.** Simple to control and to verify, and 255 µs per digit is already far faster than a person can draw. The cost is speed, not correctness.',
  '**Freeze the interfaces early.** Port lists, number formats, memory files and the address map were agreed in week 2 and written in `docs/PROJECT_CONTEXT.md`. After that, each member could build and test their part alone, and the parts fitted together the first time.',
  '**Bit-exact checking.** Comparing every hidden value, not only the final digit, finds bugs that the final digit can hide.'
]));
add(section('Limitations', 'ch8-3'));
add(bullets([
  'Only 16 test images are stored on the board. More would need more block RAM or loading over UART (which the drawing mode already supports).',
  'The network is small. A convolutional network would be more accurate (above 99 %) but needs much more memory and control.',
  'Hand drawings with a mouse look different from MNIST digits (thicker, not centred), so they are recognised less reliably than test images. The laptop program centres and scales the drawing like MNIST to reduce this.',
  'Power was not measured.'
]));
add(section('Future Work', 'ch8-4'));
add(bullets([
  '**8 MACs in parallel.** Split each layer-1 neuron\'s 784 inputs over 8 MACs (8 weight ROM banks), then add the 8 partial totals. Time per digit falls to about 3,200 clocks (≈ 32 µs), using 8 DSPs (3 % of the chip).',
  'Pipeline the BRAM → multiplexer → DSP path to raise the clock above 100 MHz.',
  'Load new weights over the UART, so a new model can be tried without rebuilding the bitstream.'
]));

// ---------- 9 Team ----------
add(chapter('Team Contributions', 'ch9'));
add(intro('This chapter lists the part each member owned.'));
add(P('Each member owned one part, wrote its testbench, and merged it into `main` only after the testbench passed. Each person worked on a Git branch named after their part (`python`, `control`, `compute`, `board`). Everyone can explain the whole design for the individual viva; we held a short walkthrough every week.'));
add(table('Team contributions', ['Member', 'Registration no.', 'Part', 'Main work'], [
  ['Sajath M.S.M.', 'EG/2023/5852', 'Python and testing', 'training, 8-bit conversion and scale search, golden model, .hex export, test vectors, accuracy check, drawing program'],
  ['Nikarsan S', 'EG/2023/5753', 'Board and display', 'constraints file, debounce, seven-segment driver, VGA screen, board wrapper, UART link, Vivado builds and programming'],
  ['Shewon S.S', 'EG/2023/5893', 'Compute', '`mac` (DSP48), `relu_clip`, `argmax`, input multiplexer, `top.v` integration, full-core testbench, Git repository'],
  ['Ilmam I.M', 'EG/2023/5646', 'Controller and memories', '8-state FSM and counters, BRAM latency handling, all ROMs and the hidden buffer, memory testbenches']
], [1.8, 1.8, 2, 4.4]));

// ---------- 10 Conclusion ----------
add(chapter('Conclusion', 'ch10'));
add(P('We built a complete handwritten-digit recogniser on an FPGA, from training in Python to a working board with a VGA display and live drawing. All objectives were met:'));
add(bullets([
  'The 8-bit model is **96.80 %** accurate, above the 95 % target and equal to the float model.',
  'The design meets timing at **100 MHz** (slack 0.708 ns) and uses about **1 %** of the logic, 10 % of the block RAM and 1 DSP.',
  'One digit takes **255 µs** (25,494 clocks), with the single MAC busy 99.7 % of the time.',
  'The hardware matches the Python golden model **bit for bit** on all 16 stored images, in simulation and on the real board, including the one image the model gets wrong.',
  '14 self-checking testbenches cover all 18 modules (debounce, UART and the drawing RAM through the board-level tests), and all pass.'
]));
add(P('The main lesson is that careful interfaces and an exact software reference make hardware design much easier. Once the formats, addresses and the one-clock memory delay were written down and checked, the separate parts worked together as expected.'));

// ---------- References ----------
add(chapter('References', 'refs', { numbered: false }));
add(...[
  '[1] Y. LeCun, L. Bottou, Y. Bengio and P. Haffner, "Gradient-based learning applied to document recognition," ~Proceedings of the IEEE~, vol. 86, no. 11, pp. 2278–2324, 1998.',
  '[2] Digilent Inc., ~Nexys A7 Reference Manual~. Available: digilent.com/reference/programmable-logic/nexys-a7/reference-manual',
  '[3] AMD Xilinx, ~7 Series FPGAs Memory Resources User Guide~, UG473.',
  '[4] AMD Xilinx, ~7 Series DSP48E1 Slice User Guide~, UG479.',
  '[5] D. P. Kingma and J. Ba, "Adam: A method for stochastic optimization," in ~Proc. ICLR~, 2015.',
  '[6] B. Jacob et al., "Quantization and training of neural networks for efficient integer-arithmetic-only inference," in ~Proc. IEEE CVPR~, 2018, pp. 2704–2713.',
  '[7] AMD Xilinx, ~Vivado Design Suite User Guide: Synthesis~, UG901.',
  '[8] ~IEEE Standard Verilog Hardware Description Language~, IEEE Std 1364-2001.'
].map(t => P(t, { alignment: AlignmentType.LEFT, indent: { left: 480, hanging: 480 } })));

// ---------- Appendices ----------
add(chapter('Appendix A - Repository and How to Reproduce', 'appA', { numbered: false }));
add(table('Repository folders', ['Folder', 'Contents'], [
  ['`rtl/`', '18 design modules (go on the FPGA)'],
  ['`tb/`', '14 self-checking testbenches'],
  ['`python/`', 'training, conversion, golden model, .hex export, accuracy, drawing program'],
  ['`data/`', 'generated .hex files and test vectors'],
  ['`constraints/`', 'Nexys A7 pin file (.xdc)'],
  ['`docs/`', 'specification, design proposals, video script, this report, viva guides']
], [2.2, 7.8]));
add(code(`# 1. Model (needs Python 3 + NumPy)
python3 python/train.py        # about 25 s
python3 python/quantize.py     # prints 96.80 %
python3 python/export_hex.py   # writes data/*.hex
python3 python/accuracy.py     # exact FPGA model

# 2. Simulation (Icarus Verilog), whole core:
iverilog -g2005 -Wall -o build/sim tb/tb_top.v rtl/*.v && vvp build/sim

# 3. Board: build in Vivado (top = nexys_top,
#    add constraints/*.xdc and every data/*.hex), then:
vivado -mode batch -source program_vivado.tcl

# 4. Live drawing
python3 python/draw_ui.py      # pick the port, Connect`));
add(chapter('Appendix B - Pin Assignments', 'appB', { numbered: false }));
add(table('Top-level ports of nexys_top (all LVCMOS33)', ['Port', 'Pin(s)', 'Board part'], [
  ['`CLK100MHZ`', 'E3', '100 MHz oscillator (10 ns clock constraint)'],
  ['`CPU_RESETN`', 'C12', 'reset button, active-low'],
  ['`BTNC`', 'N17', 'centre button (start)'],
  ['`SW[3:0]`', 'J15, L16, M13, R15 (SW0 … SW3)', 'image select'],
  ['`LED[1:0]`', 'H17, K15 (LED0, LED1)', 'done, correct'],
  ['`SEG[6:0]`, `DP`', 'T10, R10, K16, K13, P15, T11, L18 (CA … CG), H15', 'seven-segment cathodes'],
  ['`AN[7:0]`', 'J17, J18, T9, J14, P14, T14, K2, U13 (AN0 … AN7)', 'seven-segment anodes'],
  ['`VGA_R[3:0]`', 'A3, B4, C5, A4', 'VGA red'],
  ['`VGA_G[3:0]`', 'C6, A5, B6, A6', 'VGA green'],
  ['`VGA_B[3:0]`', 'B7, C7, D7, D8', 'VGA blue'],
  ['`VGA_HS`, `VGA_VS`', 'B11, B12', 'VGA sync'],
  ['`UART_TXD_IN`, `UART_RXD_OUT`', 'C4, D4', 'USB-UART (laptop → FPGA, FPGA → laptop)']
], [3, 4.2, 3.6]));

// =====================================================================
// FRONT MATTER (cover, contents, list of figures) – built after the body
// =====================================================================
const C = (text, size, opt = {}) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: opt.after ?? 200 },
  children: [new TextRun({ text, font: FONT, size, ...(opt.run || {}) })] });
const logo = fs.readFileSync(path.join(IMG, 'logo.jpg'));
const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const nb = { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder };
const memberRow = (n, r) => new TableRow({ children: [
  new TableCell({ borders: nb, width: { size: 3600, type: WidthType.DXA }, children: [new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: n, font: FONT, size: 24 })] })] }),
  new TableCell({ borders: nb, width: { size: 2400, type: WidthType.DXA }, children: [new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: r, font: FONT, size: 24 })] })] })
] });
const cover = [
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 600, after: 800 },
    children: [new ImageRun({ data: logo, type: 'jpg', transformation: { width: 297, height: 170 } })] }),
  C('EC5202 DIGITAL SYSTEM DESIGN WITH HDL', 38, { after: 240 }),
  C('GROUP PROJECT', 24, { after: 600 }),
  C('Handwritten Digit Recognition Accelerator on an FPGA', 36, { after: 200, run: { underline: {} } }),
  C('MNIST neural network in Verilog on the Nexys A7-100T', 24, { after: 600 }),
  C('GROUP   15', 24, { after: 1000 }),
  new Table({ alignment: AlignmentType.CENTER, width: { size: 6000, type: WidthType.DXA }, columnWidths: [3600, 2400],
    borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder, insideHorizontal: noBorder, insideVertical: noBorder },
    rows: [memberRow('Sajath M.S.M.', 'EG/2023/5852'), memberRow('Nikarsan S', 'EG/2023/5753'), memberRow('Shewon S.S', 'EG/2023/5893'), memberRow('Ilmam I.M', 'EG/2023/5646')] }),
  C('', 24, { after: 600 }),
  C('Submitted: 10 December 2026', 22, { after: 0 })
];
function tocLine(text, id, level) {
  return new Paragraph({
    spacing: { after: 120 }, indent: { left: level === 1 ? 0 : 480 }, tabStops: [{ type: TabStopType.RIGHT, position: TEXT_W, leader: LeaderType.DOT }],
    children: [new InternalHyperlink({ anchor: id, children: [
      new TextRun({ text, font: FONT, size: 21, bold: level === 1 }),
      new TextRun({ children: [new Tab()], font: FONT, size: 21 }),
      new TextRun({ text: pg(id), font: FONT, size: 21 })
    ] })]
  });
}
const contents = [
  new Paragraph({ pageBreakBefore: true, spacing: { after: 300 }, children: [new TextRun({ text: 'Table of Contents', bold: true, font: FONT, size: 36 })] }),
  ...toc.map(t => tocLine(t.text, t.id, t.level))
];
const lof = [
  new Paragraph({ pageBreakBefore: true, spacing: { after: 300 }, children: [new TextRun({ text: 'List of Figures', bold: true, font: FONT, size: 36 })] }),
  ...figs.map(f => tocLine(f.text, f.id, 2)).map(p => p)
];
// LoF lines without indent
lof.splice(1, lof.length - 1, ...figs.map(f => new Paragraph({ spacing: { after: 160 }, tabStops: [{ type: TabStopType.RIGHT, position: TEXT_W, leader: LeaderType.DOT }], children: [new InternalHyperlink({ anchor: f.id, children: [
  new TextRun({ text: f.text, font: FONT, size: 21 }),
  new TextRun({ children: [new Tab()], font: FONT, size: 21 }),
  new TextRun({ text: pg(f.id), font: FONT, size: 21 })] })] })));

// =====================================================================
const pageBorder = { style: BorderStyle.SINGLE, size: 4, space: 24, color: 'auto' };
const doc = new Document({
  creator: 'EC5202 Group 15', title: 'Handwritten Digit Recognition Accelerator on an FPGA',
  styles: { default: { document: { run: { font: FONT, size: 24 } } } },
  numbering: { config: [
    { reference: 'bul', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 600, hanging: 300 } } } }] },
    { reference: 'num', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 600, hanging: 360 } } } }] }
  ] },
  sections: [{
    properties: {
      titlePage: true,
      page: { size: { width: 11909, height: 16834 }, margin: { top: 1440, right: 1440, bottom: 1440, left: 1440, header: 720, footer: 720 },
        borders: { pageBorders: { display: 'allPages', offsetFrom: 'page' }, pageBorderTop: pageBorder, pageBorderBottom: pageBorder, pageBorderLeft: pageBorder, pageBorderRight: pageBorder } }
    },
    footers: {
      first: new Footer({ children: [new Paragraph({ children: [] })] }),
      default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 20 })] })] })
    },
    children: [...cover, ...contents, ...lof, ...body]
  }]
});
Packer.toBuffer(doc).then(b => {
  fs.writeFileSync(OUT, b);
  fs.writeFileSync(OUT + '.ids.json', JSON.stringify({ toc, figs }, null, 1));
  console.log('written', OUT, 'toc', toc.length, 'figs', figs.length, 'tables', tblN);
});
