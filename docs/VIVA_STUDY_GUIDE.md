# MNIST Accelerator — Viva Study Guide (start to end)

Read this top to bottom once. Then use **Part 11 (question bank)** and **Part 12 (numbers card)** to practise.
Every number here was checked against the code in `rtl/`, `python/` and `data/`.

---

## Part 0 — The 30-second answer

> "We built a small neural network that reads handwritten digits. We trained it in Python, turned all numbers into 8-bit integers, and built the same maths in Verilog on a Nexys A7 FPGA. One multiply-accumulate unit (one DSP48) does all 25,408 multiplications, and a finite state machine controls it. One digit takes 25,494 clock cycles, which is 255 µs at 100 MHz. The hardware matches the Python model bit for bit on all 16 test images, even the one image the model gets wrong."

Learn this by heart. The examiner often starts with "explain your project in one minute".

---

## Part 1 — The big picture

```
 PYTHON (laptop)                                   FPGA (Nexys A7)
 ───────────────                                   ────────────────
 train.py   → float model (96.77 %)
 quantize.py→ 8-bit model (96.80 %)
 golden.py  → exact integer answers  ──compare──►  tb_*.v testbenches
 export_hex → data/*.hex  ───────$readmemh──────►  ROMs (block RAM)
                                                     │
                                       controller ──►│ addresses
                                                     ▼
                                    pixel/hidden ─► MAC ─► ReLU-clip ─► hidden_buf
                                                     │
                                                     └──► argmax ─► digit
                                                                     │
                                             7-seg, LEDs, VGA, UART ◄┘
```

**The one idea behind the whole project:** Python is the referee. The hardware must give the **same integers**, not just the same final digit.

---

## Part 2 — The neural network

### 2.1 Shape

| Layer | Inputs | Outputs | Multiplies |
|---|---:|---:|---:|
| Layer 1 (hidden) | 784 pixels | 32 neurons | 784 × 32 = 25,088 |
| Layer 2 (output) | 32 hidden | 10 scores | 32 × 10 = 320 |
| **Total** | | | **25,408** |

25,408 is also the number of weights, so it is the size of the weight ROM.

### 2.2 What one neuron does

**What we're computing:** the value of one layer-1 neuron.

Let $n$ be the neuron number (0 to 31), $i$ the pixel number (0 to 783), $p_i$ the pixel value, $w_{n,i}$ the weight and $b_n$ the bias.

1. Add the bias and all the weighted pixels:

$$
\text{acc}_n = b_n + \sum_{i=0}^{783} w_{n,i}\, p_i
$$

2. ReLU (set negative values to zero):

$$
r_n = \max(0,\ \text{acc}_n)
$$

3. Shift right by 11 bits (divide by 2048, drop the fraction):

$$
s_n = \left\lfloor \frac{r_n}{2^{11}} \right\rfloor
$$

4. Clip to 7 bits:

$$
\boxed{h_n = \min(127,\ s_n)}
$$

Layer 2 is the same sum, but with **no ReLU, no shift, no clip**. The 10 raw sums are the scores, and the prediction is the index of the biggest score (argmax).

### 2.3 Training (`python/train.py`)
- Plain NumPy, no TensorFlow or PyTorch.
- He initialisation, Adam optimiser (β₁ = 0.9, β₂ = 0.999, learning rate 0.001), batch 128, 18 epochs, softmax + cross-entropy loss.
- Inputs are already the **0–127** pixels (MNIST 0–255 shifted right by 1), so the network is trained on the same input range the FPGA sees.
- Result: **96.77 %** on 10,000 test images (floating point).

**Why shift pixels to 0–127?** A pixel goes into a **signed** multiplier. With 0–127 we only need one extra 0 bit to make it a positive signed 9-bit number. And 7 bits lose almost nothing visible.

---

## Part 3 — From float to 8-bit integers (`python/quantize.py`)

This is the part examiners like most. Learn the reason, not just the formula.

### 3.1 The formulas

Let $s_h$ = hidden scale and $s_o$ = score scale (two chosen numbers). Let $w_1, b_1, w_2, b_2$ be the float weights and biases.

$$
w_1^{int} = \text{round}\!\left(w_1 \cdot \frac{2^{11}\, s_h}{127}\right)
\qquad
b_1^{int} = \text{round}\!\left(b_1 \cdot 2^{11}\, s_h\right)
$$

$$
w_2^{int} = \text{round}\!\left(w_2 \cdot \frac{s_o}{s_h}\right)
\qquad
b_2^{int} = \text{round}\!\left(b_2 \cdot s_o\right)
$$

### 3.2 Why these formulas work (the proof, step by step)

**What we're showing:** that `acc >> 11` gives $s_h$ times the float hidden value.

Let $x_i$ be the float pixel (0 to 1). The FPGA pixel is $p_i = 127\,x_i$.

1. Write the integer sum, using the formulas above (ignore rounding):

$$
\text{acc} = 2^{11} s_h\, b_1 + \sum_i \frac{2^{11} s_h\, w_{1,i}}{127} \cdot 127\, x_i
$$

2. The two 127s cancel:

$$
\text{acc} = 2^{11} s_h\, b_1 + \sum_i 2^{11} s_h\, w_{1,i}\, x_i
$$

3. Take out the common factor $2^{11} s_h$:

$$
\text{acc} = 2^{11} s_h \left( b_1 + \sum_i w_{1,i}\, x_i \right) = 2^{11} s_h \cdot z_{float}
$$

4. Shift right by 11 (divide by $2^{11}$):

$$
\boxed{\text{acc} \gg 11 \;\approx\; s_h \cdot z_{float}}
$$

So the hidden value is just the float hidden value times $s_h$. In layer 2 we divide by $s_h$ again (inside $w_2^{int}$), so the scores become $s_o$ times the float scores. **Multiplying all scores by the same positive number does not change which one is biggest**, so argmax gives the same answer.

### 3.3 Choosing the scales
- Try 12 values of $s_h$ × 10 values of $s_o$ = **120 pairs**.
- Reject a pair if any weight leaves −127…127 or any bias leaves the 16-bit range.
- Keep the pair with the best accuracy on 1,200 training images.
- **Chosen: $s_h = 5$, $s_o = 128$.**
- Result: **96.80 %** (9,680 / 10,000). The 8-bit model is as good as float (it is even 0.03 % better, by luck of rounding).

| Quantity | Range |
|---|---|
| Layer-1 weights | −85 … 89 |
| Layer-2 weights | −42 … 35 |
| Layer-1 biases | −2,277 … 4,359 |
| Layer-2 biases | −26 … 41 |

### 3.4 Can the 24-bit accumulator overflow? (No, and here is the proof)

**What we're checking:** the largest possible layer-1 sum for **any** input image.

A 24-bit signed register holds:

$$
-2^{23} \le \text{acc} \le 2^{23}-1 \quad\Rightarrow\quad -8{,}388{,}608 \le \text{acc} \le 8{,}388{,}607
$$

1. The sum is largest when every pixel with a positive weight is 127, and every other pixel is 0:

$$
\text{acc}_{max}(n) = b_n + 127 \sum_{w_{n,i} > 0} w_{n,i}
$$

2. Computing this from `data/weights.hex` for all 32 neurons gives:

$$
\max_n \text{acc}_{max}(n) = 734{,}028 \qquad \min_n \text{acc}_{min}(n) = -821{,}550
$$

3. Compare with the limit:

$$
\frac{8{,}388{,}607}{821{,}550} \approx 10.2
$$

**Final answer: even the worst possible image is about 10 times below the limit, so the accumulator can never overflow.** This also covers every partial sum, because a partial sum can never be bigger than the sum of all positive terms. On real MNIST images, the largest running total measured was only **306,102**.

**What the bits mean:** 8-bit weight × 9-bit pixel = 17-bit product. Adding 784 products needs about $\log_2 784 \approx 10$ more bits in the worst case, so 17 + 10 = 27 bits would be "always safe" with no knowledge of the weights. We used 24 bits because we **checked the real weights**. That saving is fine for a fixed network, but if you retrain, you must check again.

### 3.5 The golden model (`python/golden.py`)
- `run_one()`: slow loop, one multiply at a time, **the same order as the hardware**. It raises an error if any running total leaves 24 bits.
- `vectorized_inference()`: fast NumPy version, used for the 10,000-image accuracy.
- Both must agree, and the script asserts that they do.
- `np.argmax` returns the **first** maximum, which is the same tie rule as the hardware (`>` not `>=`).

### 3.6 Export (`python/export_hex.py`)
Writes one hex value per line, in address order. Negative numbers are written in two's complement (−1 → `FF` for weights, `FFFF` for biases).

---

## Part 4 — Memory map (frozen)

| Memory | Depth × width | Address of item | Hardware |
|---|---|---|---|
| `rom_weights` | 25,408 × 8 (signed) | layer 1: $n \cdot 784 + i$; layer 2: $25{,}088 + m \cdot 32 + j$ | block RAM |
| `rom_bias` | 42 × 16 (signed) | layer 1: 0–31; layer 2: 32–41 | block RAM / LUT |
| `rom_image` | 12,544 × 8 | image $k$, pixel $i$: $k \cdot 784 + i$ | dual-port block RAM |
| `rom_label` | 16 × 4 | image number | small ROM |
| `hidden_buf` | 32 × 8 | neuron number | distributed (LUT) RAM |
| `draw_ram` | 784 × 8 | pixel number | block RAM (write + 2 read ports) |

**Address widths, worked out:**

$$
2^{15} = 32{,}768 \ge 25{,}408 \Rightarrow \texttt{w\_addr} \text{ is 15 bits}
\qquad
2^{14} = 16{,}384 \ge 12{,}544 \Rightarrow \texttt{px\_addr} \text{ is 14 bits}
$$

**Key fact:** every ROM gives its data **one clock after** the address. This one fact shapes the whole controller.

---

## Part 5 — The hardware, module by module

For each module: what it does, the key lines, and **what hardware each line becomes**.

### 5.1 `mac.v` — multiply-accumulate (Compute)

```verilog
assign product = $signed({1'b0, pixel}) * weight;   // 9-bit signed × 8-bit signed
always @(posedge clk)
  if (!rst_n)          acc <= 0;
  else if (load_bias)  acc <= {{8{bias[15]}}, bias}; // sign-extend 16 → 24
  else if (acc_en)     acc <= acc + product;
```

| Line | Hardware |
|---|---|
| `{1'b0, pixel}` | just a wire with a 0 on top (no gates) |
| `$signed(...) * weight` | the multiplier inside the **DSP48E1** slice |
| `{{8{bias[15]}}, bias}` | wires: bit 15 is copied 8 times (no gates) |
| `acc + product` | the adder inside the DSP48 |
| the `if / else if` | the DSP's input mux and clock-enable |
| `acc <=` | the 24-bit accumulator register (P register in the DSP) |

**Why `{1'b0, pixel}`?** If you write `pixel * weight` with an unsigned `pixel`, Verilog makes the **whole** expression unsigned, and a weight of −1 (`8'hFF`) is read as +255. Adding a 0 on top makes the pixel a positive signed number.

**Why synchronous reset here?** The DSP48 registers only support synchronous reset. With an asynchronous reset, Vivado cannot put the accumulator inside the DSP and builds it from LUTs and flip-flops instead.

**Priority:** `load_bias` beats `acc_en`. They should never both be 1, but the priority makes it safe.

### 5.2 `relu_clip.v` — ReLU, shift, clip (Compute)

```verilog
assign shifted = acc >>> 11;          // arithmetic shift
if      (acc < 0)        out = 0;     // ReLU
else if (shifted > 127)  out = 127;   // clip
else                     out = shifted[7:0];
```

| Line | Hardware |
|---|---|
| `acc >>> 11` | **no gates**: just picks bits 23..11 (wiring) |
| `acc < 0` | **one wire**: the sign bit `acc[23]` |
| `shifted > 127` | a small comparator in LUTs (is any of bits 23..18 set?) |
| the `if/else` | a 3-input mux in LUTs |

It is purely combinational (`always @(*)`, `=`, every path gives `out` a value, so there is no latch).

### 5.3 `argmax.v` — choose the biggest score (Compute)

```verilog
if (valid)
  if (out_idx == 0 || score > max_score) begin
     max_score <= score;  max_idx <= out_idx;
  end
```

| Line | Hardware |
|---|---|
| `score > max_score` | 24-bit **signed** comparator (LUTs + carry chain) |
| `out_idx == 0` | 4-input NOR (1 LUT); it forces the first score to be taken, so old results from the last image are forgotten |
| `max_score`, `max_idx` | 24 + 4 flip-flops with enable |

- **Tie rule:** `>` keeps the lower index on a tie, the same as `np.argmax`.
- Reset value `24'sh800000` is the most negative 24-bit number, −8,388,608.

### 5.4 Input mux (in `top.v`)

```verilog
assign mac_pixel = layer ? hidden_rd : image_px;
```
This becomes an 8-bit 2-to-1 mux (8 LUTs). Layer 1 feeds pixels, and layer 2 feeds hidden values. Both are 0–127, so the MAC needs no change.

A second mux, `draw_mode ? draw_px : rom_px`, chooses between a stored image and a drawn one.

### 5.5 Memories (Control)

```verilog
(* rom_style = "block" *) reg signed [7:0] mem [0:25407];
initial $readmemh("data/weights.hex", mem);   // only allowed 'initial'
always @(posedge clk) data <= mem[addr];      // registered read → 1-clock latency
```
- `$readmemh` fills the BRAM **in the bitstream**. It is not run on the board, so it does not create any hardware.
- The registered read is what lets Vivado use block RAM. A combinational read (`assign data = mem[addr]`) would force LUT RAM, which is much bigger.
- `hidden_buf`: one address for read and write ("read-first"). This is safe because layer 1 only writes and layer 2 only reads.
- `rom_image` is **dual-port**: port A for the controller, port B for VGA. Both can read at the same time, so the screen never disturbs inference.

### 5.6 `top.v` — only wires and instances
No logic except the small muxes. It connects controller → ROM addresses → MAC → relu_clip → hidden_buf / argmax.

---

## Part 6 — The controller FSM (`controller.v`) (Control)

### 6.1 States

```
          start
 IDLE ───────────► L1_BIAS ─► L1_MAC ──(784 done)──► L1_STORE
  ▲                   ▲        (784 clocks)             │
  │                   └──────── hidden_count < 31 ──────┤
  │                                                     │ hidden_count == 31
  │                                                     ▼
 DONE ◄── output_count==9 ── ARGMAX ◄─(32 done)─ L2_MAC ◄─ L2_BIAS
                              │                              ▲
                              └──── output_count < 9 ────────┘
```

| State | What happens | Key outputs |
|---|---|---|
| IDLE | wait for `start`; preload bias 0 | `busy=0` |
| L1_BIAS | load bias into acc; send address 0 | `load_bias=1` |
| L1_MAC | send addresses 1..783; add products | `acc_en = data_valid_d` |
| L1_STORE | write `relu_out` into `hidden_buf`; preload the next bias | `h_we=1` |
| L2_BIAS | load layer-2 bias; send hidden address 0 | `load_bias=1`, `layer=1` |
| L2_MAC | send hidden addresses 1..31; add products | `acc_en = data_valid_d` |
| ARGMAX | give the score to argmax; preload the next bias | `score_valid=1` |
| DONE | one-clock pulse | `done=1` |

**Style:** Moore machine. Three `always` blocks:
1. sequential: state register + counters (`<=`, asynchronous reset),
2. combinational next-state logic (`=`, default `next_state = state`),
3. combinational outputs (`=`, **every output has a default at the top**, so there are no latches).

### 6.2 Counters

| Counter | Bits | Counts | Why this width |
|---|---:|---|---|
| `input_count` | 10 | 0…784 (layer 1) or 0…32 (layer 2) | $2^{10} = 1024 > 784$ |
| `hidden_count` | 5 | 0…31 | 32 neurons |
| `output_count` | 4 | 0…9 | 10 outputs |
| `weight_count` | 15 | 0…25,407 | runs straight through the weight ROM |

**Smart trick:** the weight ROM order (layer 1, then layer 2, row by row) is exactly the order in which we use the weights. So `weight_count` just counts up by 1 and never needs a multiply.

**Multiply by 784 with no multiplier:**

$$
784 = 512 + 256 + 16 = 2^9 + 2^8 + 2^4
$$

$$
k \cdot 784 = (k \ll 9) + (k \ll 8) + (k \ll 4)
$$

Shifts are only wires, so this costs just two adders.

### 6.3 The BRAM latency problem and `data_valid_d` (most important timing idea)

The ROM gives data **one clock after** the address. So the "add" must happen one clock **after** the address was sent.

```
clock:        1        2        3      ...     785       786
state:     L1_BIAS  L1_MAC   L1_MAC   ...    L1_MAC    L1_STORE
address:      0        1        2      ...    (783 held)
data out:     –        w0·p0    w1·p1  ...     w783·p783
load_bias:    1        0        0              0
acc_en:       0        1        1              1   ← drain clock
acc after:  bias    +prod0   +prod1          +prod783 → ReLU → hidden_buf
```

- `data_valid_d` is a flip-flop that says "the data arriving now is real". `acc_en = data_valid_d`.
- After address 783 there is one extra **drain clock** to add the last product.
- **The bias is preloaded:** its address is sent one state early (in IDLE, L1_STORE or ARGMAX). So the bias data is already at the ROM output when `load_bias = 1`.

**What hardware:** `data_valid_d` is one D flip-flop. It is the simplest possible pipeline register.

### 6.4 Cycle count (why 255 µs)

**What we're computing:** clock cycles for one digit.

1. One layer-1 neuron = 1 (L1_BIAS) + 784 (L1_MAC) + 1 (L1_STORE):

$$
1 + 784 + 1 = 786
$$

2. All 32 neurons:

$$
32 \times 786 = 25{,}152
$$

3. One layer-2 output = 1 (L2_BIAS) + 32 (L2_MAC) + 1 (ARGMAX):

$$
1 + 32 + 1 = 34
$$

4. All 10 outputs:

$$
10 \times 34 = 340
$$

5. Add 1 clock for IDLE (accepting start) and 1 for DONE:

$$
25{,}152 + 340 + 1 + 1 = 25{,}494
$$

6. Time at 100 MHz (10 ns per clock):

$$
25{,}494 \times 10\ \text{ns} = 254{,}940\ \text{ns}
$$

**Final answer: $\boxed{25{,}494 \text{ cycles} \approx 255\ \mu\text{s}}$ per digit.** That is about 3,900 digits per second.

**MAC utilisation:** useful multiplies divided by total cycles:

$$
\frac{25{,}408}{25{,}494} \approx 99.7\,\%
$$

The single DSP is busy almost every clock.

---

## Part 7 — Board and display (Board)

### 7.1 `nexys_top.v` — the board wrapper
Connects the board pins (from the `.xdc` file) to `top`, plus:
- **Two modes:** stored image (SW3..SW0 + BTNC) or drawn image (from the laptop over UART).
- `run_pending`: a drawn image waits until the core is idle before it starts.
- **Latching:** `done` is a one-clock pulse (10 ns), too short to see. So `done_latched`, `pred_latched` and `correct_latched` hold the result until you change a switch or press start.
- `hidden[0:31]`: a copy of the 32 hidden values (taken while they are written) for the VGA bars and the UART reply.

### 7.2 `debounce.v`
1. **2-flip-flop synchroniser:** the button is not synchronised to `clk`. Two flip-flops make metastability very unlikely to reach the logic.
2. **Stability counter:** the button must stay in its new level for 1,000,000 clocks:

$$
1{,}000{,}000 \times 10\ \text{ns} = 10\ \text{ms}
$$

Mechanical bounce lasts only a few ms, so 10 ms filters it out. A 20-bit counter is needed because $2^{20} = 1{,}048{,}576 > 10^6$.

3. **Edge detector:** `btn_pulse = btn_clean & ~btn_prev`. This gives one clock pulse per press. Hardware: 1 flip-flop + 1 AND gate.

### 7.3 `seven_seg.v`
- The 8 digits share segment wires, so it **multiplexes**: it lights one digit at a time, very fast.
- `refresh_cnt` is a 20-bit counter, and its top 3 bits choose the digit.

$$
\text{one digit lit for } 2^{17} \times 10\ \text{ns} \approx 1.31\ \text{ms}
\qquad
\text{whole display} = 2^{20} \times 10\ \text{ns} \approx 10.5\ \text{ms} \;(\approx 95\ \text{Hz})
$$

  95 Hz is faster than the eye can see, so all digits look lit at once.
- Display: `07 - t7 - P7` = image number, true label, predicted digit.
- **Active-low:** a 0 turns a segment or digit **on** (common-anode display).
- Hardware: counter (flip-flops + adder), 8-way mux, and the segment decoder (a small ROM in LUTs).

### 7.4 `vga_ctrl.v` — 640 × 480 at 60 Hz
- Pixel clock 25 MHz, made by enabling every 4th clock (`pix_tick`). This is a **clock enable, not a new clock**, so the design stays in one clock domain.

$$
f_{pixel} = \frac{100\ \text{MHz}}{4} = 25\ \text{MHz}
$$

- One frame = 800 × 525 clock positions (including the hidden blanking areas):

$$
f_{frame} = \frac{25 \times 10^6}{800 \times 525} = \frac{25{,}000{,}000}{420{,}000} \approx 59.5\ \text{Hz}
$$

- `h_cnt` (0–799) and `v_cnt` (0–524): two counters. HSYNC is low for counts 656–751, and VSYNC is low for lines 490–491.
- **Image zoom ×8:** `col = dx[7:3]` means dx ÷ 8, which is just wiring. Address = `img_sel*784 + row*28 + col` (port B of the image ROM).
- **BRAM latency on screen:** the address is set in cycle 0 of each 4-clock pixel, data comes in cycle 1, and the colour is latched in cycle 3. So the 1-clock latency is hidden.
- 4-bit colour: `vga_pixel[6:3]`, the top 4 bits of the 7-bit pixel.
- Border colour: cyan = waiting, green = correct, red = wrong, yellow = drawn image.
- 32 amber bars = the 32 hidden values (height = 4 × value).

### 7.5 UART (`uart_rx.v`, `uart_tx.v`, `uart_link.v`)
- 115,200 baud, 8N1 (8 data bits, no parity, 1 stop bit, LSB first).

$$
\text{CLKS\_PER\_BIT} = \frac{100{,}000{,}000}{115{,}200} \approx 868
$$

- RX waits half a bit (434 clocks) after the falling edge, checks that the line is still low (a real start bit), then samples each bit **in its middle**.
- **Protocol:** laptop sends `0xFF` then 784 pixel bytes. `0xFF` can never be a pixel (pixels are ≤127), so it always marks the start of a frame (resync). The FPGA replies with 32 hidden bytes + 1 digit byte.
- One drawn frame takes about $785 \times 10 \text{ bits} / 115{,}200 \approx 68$ ms. That is much slower than the 0.255 ms inference.

---

## Part 8 — Verification (Python and everyone)

| Level | Testbench | Checks |
|---|---|---|
| Block | `tb_mac`, `tb_relu_clip`, `tb_argmax` | vectors from Python (`data/*_vectors.csv`) |
| Memory | `tb_rom_*`, `tb_hidden_buf` | values and 1-clock latency |
| Control | `tb_controller` | state sequence, addresses, counts |
| System | `tb_top` | all 16 images: digit == `exp_digit.hex` |
| Board | `tb_nexys_top`, `tb_seven_seg`, `tb_vga_ctrl`, `tb_uart_draw` | display, sync, UART frame |

- All **14 testbenches** print PASS by themselves.
- Python exports the expected hidden values, scores and digits, and the testbench reads them with `$readmemh`.
- **On the board:** all 16 images were sent over UART, and the 33 returned bytes were compared with Python: **16/16 exact**.
- **The planned mistake:** test image 5 (true digit 5) is read as **6** by Python **and** by the hardware. This is proof that we copy the model exactly. A "better" hardware answer would mean a bug.

Labels vs predictions of the 16 images:

| image | 0 | 1 | 2 | 3 | 4 | **5** | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| label | 0 | 1 | 2 | 3 | 4 | **5** | 6 | 7 | 8 | 9 | 1 | 4 | 9 | 0 | 9 | 0 |
| predicted | 0 | 1 | 2 | 3 | 4 | **6** | 6 | 7 | 8 | 9 | 1 | 4 | 9 | 0 | 9 | 0 |

15 of 16 are correct.

---

## Part 9 — Results

| Item | Value |
|---|---|
| Accuracy float / 8-bit | 96.77 % / **96.80 %** |
| Cycles per digit | 25,494 |
| Time per digit | 255 µs |
| Clock | 100 MHz, **WNS = +0.708 ns** (timing met) |
| LUTs | 603 / 63,400 (≈ 1 %) |
| Flip-flops | 554 / 126,800 (0.44 %) |
| Block RAM | 13.5 / 135 tiles (10 %) |
| DSP48 | 1 / 240 |

**The critical (slowest) path:** image BRAM output → input mux (1 LUT) → DSP48 A input, 5.49 ns of data delay.

**Maximum clock frequency (approximately):**

$$
T_{min} = 10\ \text{ns} - 0.708\ \text{ns} = 9.292\ \text{ns}
$$

$$
f_{max} = \frac{1}{9.292\ \text{ns}} \approx 107.6\ \text{MHz}
$$

**How to make it faster:** add a register after the mux (one more pipeline stage, so `data_valid_d` needs one more delay), or use the DSP's built-in input registers (A/B registers).

---

## Part 10 — Problems we met (good viva stories)

| Problem | Cause | Fix |
|---|---|---|
| MAC added the wrong (old) values | BRAM data comes 1 clock late | delay `acc_en` with `data_valid_d` + drain clock |
| Negative weights gave huge results | `pixel` unsigned made the multiply unsigned | `$signed({1'b0, pixel})` |
| Negative biases wrong | 16 → 24 bits with zero-fill | sign-extend: copy bit 15 |
| Weights out of range / lost accuracy | one scale for both layers | two scales, chosen by search |
| MAC built from LUTs, not a DSP | asynchronous reset | synchronous reset in `mac.v` |
| Memory empty on the board | `.hex` not added to the Vivado project | add every `.hex` file |
| Result invisible | `done` lasts only 10 ns | latch the result in `nexys_top` |

---

## Part 11 — Viva question bank (with short answers)

### General (everyone)
1. **Why FPGA and not a CPU?** We can build exactly the datapath we need: one multiply-add per clock, with no instruction fetch. It is also a hardware design course. (A PC would be faster in total time, but our design uses about 1 % of a small chip.)
2. **Why 784 → 32 → 10?** 784 pixels in and 10 digits out are fixed. 32 hidden neurons is enough for more than 95 % and keeps the weights small (25 KB).
3. **Why integers, not floats?** A float multiplier is big and slow in FPGA logic. An 8×8 integer multiply fits in one DSP and costs no accuracy here (96.80 % vs 96.77 %).
4. **What is a DSP48?** A hard block in the FPGA: a 25×18 multiplier + 48-bit adder + registers. We use one, as a multiply-accumulate unit.
5. **What does "bit for bit" mean and how did you prove it?** Every hidden value, score and digit equals the Python integer model. Testbenches compare with the exported `.hex` files, and on the board we compared the 33 UART bytes for all 16 images.
6. **Why does image 5 give 6, and is that a bug?** It is the model's mistake, not a hardware bug. Python makes the same mistake, which proves the hardware copies the model exactly.

### Python role
7. What is quantisation? Why two scales? (Part 3)
8. Why does scaling all the scores not change the answer? Argmax only compares; multiplying everything by the same positive number keeps the order.
9. How did you check 24 bits is enough? Measured the peak (306,102), and the worst case for any image is ±821,550 (Part 3.4).
10. Why test on images the model never saw? To measure generalisation, not memory.

### Control role
11. Draw the FSM and explain each state.
12. Why is `acc_en` delayed by one clock? (Part 6.3)
13. Why is the bias address sent early? So the data is ready when `load_bias` is 1, with no wasted clock.
14. How do you multiply by 784 without a multiplier? (Part 6.2)
15. Moore or Mealy? Moore: outputs depend only on the state (and registered counters).
16. Why a default value for every output in `always @(*)`? Without it, synthesis builds a **latch**.
17. Why is `hidden_buf` LUT RAM and not BRAM? It is only 256 bits, so a whole 18 Kb BRAM would be wasted.

### Compute role
18. Why `{1'b0, pixel}`? (Part 5.1)
19. What hardware is `>>> 11`? Only wires.
20. Why does `relu_clip` only check `acc[23]` for ReLU? In two's complement, the top bit is 1 exactly when the number is negative.
21. Why `>` not `>=` in argmax? It keeps the lower index on a tie, the same as `np.argmax`.
22. Why synchronous reset in `mac.v`? So it packs into the DSP48.
23. Difference between `>>` and `>>>`? `>>>` copies the sign bit into the top (arithmetic); `>>` fills with 0 (logical).

### Board role
24. Why two flip-flops on the button / UART RX? Metastability: the input is not synchronised to our clock.
25. How is 25 MHz made? A clock **enable** every 4th cycle, not a divided clock, so there is one clock domain.
26. Why does the 7-segment display not flicker? About 95 Hz refresh.
27. Why 868? $100\text{M} / 115{,}200$.
28. What does the `.xdc` file do? It maps ports to pins, sets I/O voltage, and gives the 100 MHz clock constraint (`create_clock -period 10`).
29. Why is `CPU_RESETN` active-low? The board button gives 0 when pressed; we use it directly as `rst_n`.

### Design trade-offs (likely "deeper" questions)
30. **How would you make it 8× faster?** 8 MACs in parallel, one per hidden neuron group; the weight ROM gives 8 weights per clock (64-bit wide). About 32 µs per digit, using 8 DSPs.
31. **What limits the clock?** The BRAM → mux → DSP path. Fix it with a pipeline register.
32. **What if you retrain the network?** Re-run `quantize.py`, re-check the accumulator range, re-export `.hex`, re-run all testbenches. The RTL does not change, because the sizes are frozen.
33. **Why does hand drawing work worse?** Mouse strokes are thick and not centred like MNIST. The laptop program centres and scales the drawing to reduce this.

---

## Part 12 — Numbers card (memorise)

| | |
|---|---|
| Network | 784 → 32 → 10, ReLU, argmax |
| Weights / biases / pixels | int8 (−127…127) / int16 / uint7 (0…127) |
| Accumulator | 24-bit signed |
| Hidden value | `min(127, max(0, acc) >> 11)` |
| Scales | $s_h = 5$, $s_o = 128$ |
| Accuracy | 96.77 % float → 96.80 % int |
| Weights total | 25,408 (25,088 + 320) |
| Cycles / time | 25,494 / 255 µs |
| Clock / slack | 100 MHz / +0.708 ns |
| Resources | 603 LUT, 554 FF, 13.5 BRAM, 1 DSP |
| Acc peak (real / worst) | 306,102 / ±821,550 (limit ±8.39 M) |
| VGA | 640×480, 25 MHz pixel, ≈ 60 Hz |
| UART | 115,200 8N1, 868 clocks/bit |
| Debounce | 10 ms (1,000,000 clocks) |
| Test images | 16, 15 correct, image 5 → 6 (same as Python) |

---

## Part 13 — How to practise (suggested plan, 5 days to deadline)

| Day | Do |
|---|---|
| 1 | Read Parts 0–3. Each person explains quantisation aloud in 2 minutes. |
| 2 | Parts 4–6. Draw the FSM and the timing diagram from memory on paper. |
| 3 | Parts 7–8. Run one testbench yourself and explain the output. |
| 4 | Part 11: swap roles; each person asks another person 10 random questions. |
| 5 | Open any `.v` file at a random line and say what hardware it becomes. |
