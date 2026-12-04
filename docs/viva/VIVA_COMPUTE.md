# Viva guide: Compute

## 1. Your 60-second answer

> "I built the arithmetic. `mac.v` is a signed 8-bit by 9-bit multiply-accumulate with a 24-bit accumulator. It can be loaded with a sign-extended 16-bit bias, and Vivado packs it into one DSP48 slice. `relu_clip.v` is combinational: negative values become 0, then it shifts right by 11 and saturates at 127. `argmax.v` keeps the largest of the 10 scores and its index, and on a tie it keeps the lower index. I also wrote the input mux that feeds pixels in layer 1 and hidden values in layer 2. All three blocks match the Python vectors."

---

## 2. Your files

| File | Type | Hardware |
|---|---|---|
| `mac.v` | sequential | **1 DSP48E1** (multiplier + adder + P register) |
| `relu_clip.v` | combinational | a few LUTs |
| `argmax.v` | sequential | 24-bit comparator (LUTs + carry chain) + 28 FFs |
| input mux (in `top.v`) | combinational | 8 LUTs |
| `tb_mac.v`, `tb_relu_clip.v`, `tb_argmax.v` | testbenches | — |

---

## 3. `mac.v`

```verilog
(* use_dsp = "yes" *) module mac (...);
wire signed [16:0] product;
assign product = $signed({1'b0, pixel}) * weight;

always @(posedge clk) begin
    if (!rst_n)          acc <= 24'sd0;
    else if (load_bias)  acc <= {{8{bias[15]}}, bias};
    else if (acc_en)     acc <= acc + product;
end
```

| Line | Hardware |
|---|---|
| `(* use_dsp = "yes" *)` | asks Vivado to use a DSP48 slice |
| `{1'b0, pixel}` | wiring: a 0 is added as bit 8, so the value is 9-bit, 0…127 |
| `$signed(...) * weight` | the DSP48's 25 × 18 signed multiplier (we use 9 × 8) |
| `{{8{bias[15]}}, bias}` | wiring: bit 15 copied 8 times (sign extension) |
| `acc + product` | the DSP48's 48-bit adder (we use 24 bits) |
| `if / else if` priority | the DSP's input mux (OPMODE) and clock enable |
| `acc <=` | the DSP48's P register |

### Why `{1'b0, pixel}`?
In Verilog, **if any operand is unsigned, the whole expression is unsigned.** `pixel` is unsigned, so `pixel * weight` would treat the weight −1 (`8'hFF`) as +255.

$$
\text{unsigned: } 100 \times 255 = 25{,}500 \quad (\text{wrong})
$$

$$
\text{signed: } 100 \times (-1) = -100 \quad (\text{correct})
$$

Adding a 0 on top makes the pixel a **positive signed** 9-bit number, so the multiply is fully signed.

### Bit widths

**What we're checking:** the size of one product.

$$
\text{max} = 127 \times 127 = 16{,}129 \qquad \text{min} = 127 \times (-127) = -16{,}129
$$

A 9-bit by 8-bit signed product needs $9 + 8 = 17$ bits:

$$
-2^{16} = -65{,}536 \le \text{product} \le 65{,}535
$$

So `product[16:0]` is enough. In `acc + product`, both are signed, so the product is sign-extended to 24 bits automatically.

### Sign extension of the bias

Bias −26 in 16 bits is `FFE6`. The 24-bit version must still mean −26:

$$
\texttt{FF}\,\texttt{FFE6} = -26 \quad (\text{correct: bit 15 copied up})
$$

$$
\texttt{00}\,\texttt{FFE6} = 65{,}510 \quad (\text{wrong: zero-filled})
$$

### Why a synchronous reset?
The DSP48's internal registers only have a **synchronous** reset. With `always @(posedge clk or negedge rst_n)`, Vivado cannot put the accumulator inside the DSP. It would build 24 FFs plus a 24-bit adder in LUTs instead, which is slower and bigger.

### 24-bit accumulator: is it enough?

$$
-2^{23} = -8{,}388{,}608 \le \text{acc} \le 8{,}388{,}607
$$

- Measured peak on 10,000 images: **306,102**.
- Worst case for any image, from the real weights: **±821,550**, which is about 10× below the limit.
- With no knowledge of the weights, the bound would be $784 \times 16{,}129 = 12{,}645{,}136$, which needs 25 bits. We use 24 because we **checked the real weights**.

---

## 4. `relu_clip.v`

```verilog
assign shifted = acc >>> 11;
always @(*) begin
    if      (acc < 0)               out = 8'd0;       // ReLU
    else if (shifted > 24'sd127)    out = 8'd127;     // clip
    else                            out = shifted[7:0];
end
```

| Line | Hardware |
|---|---|
| `acc >>> 11` | **no gates**: it selects bits 23…11 (wiring) |
| `acc < 0` | **one wire**: the sign bit `acc[23]` |
| `shifted > 127` | OR of bits 23…18 of `acc` (positive values only), a few LUTs |
| the `if/else` | 3-way mux in LUTs |

**Combinational rules:** `always @(*)`, blocking `=`, and `out` assigned on every path, so no latch.

**`>>` vs `>>>`:** `>>>` copies the sign bit into the top (arithmetic shift); `>>` fills with 0 (logical shift). Negative values become 0 before the shift is used, so both give the same output here. `>>>` is still the correct operator for a signed value.

### Worked examples

**Case A, normal:** acc = 100,000

$$
\left\lfloor \frac{100{,}000}{2048} \right\rfloor = 48 \;\Rightarrow\; \text{out} = 48
$$

**Case B, clip:** acc = 300,000

$$
\left\lfloor \frac{300{,}000}{2048} \right\rfloor = 146 > 127 \;\Rightarrow\; \text{out} = 127
$$

**Case C, ReLU:** acc = −5,000 is negative, so **out = 0**.

**Case D, the TEAM.md hand example:** acc = 3,135

$$
\left\lfloor \frac{3135}{2048} \right\rfloor = 1 \;\Rightarrow\; \text{out} = 1
$$

---

## 5. `argmax.v`

```verilog
always @(posedge clk or negedge rst_n)
  if (!rst_n) begin max_idx <= 0; max_score <= 24'sh800000; end
  else if (valid)
    if (out_idx == 4'd0 || score > max_score) begin
        max_score <= score;  max_idx <= out_idx;
    end
```

| Line | Hardware |
|---|---|
| `score > max_score` (both `signed`) | 24-bit signed comparator: LUTs + carry chain |
| `out_idx == 0` | 1 LUT |
| `max_score`, `max_idx` | 24 + 4 FFs with clock enable |
| `24'sh800000` | the most negative 24-bit value, −8,388,608 |

- **Tie rule:** strict `>` keeps the **lower** index. `np.argmax` also returns the first maximum, so Python and Verilog agree.
- **`out_idx == 0` forces the first score in.** This restarts the search for each new image without a separate clear signal.
- `valid` = `score_valid` from the controller, high for one clock in ARGMAX, with `out_idx = m`.

**What if `score` were unsigned?** A negative score such as −500 would look like a huge positive number (about 16.7 M), and argmax would pick it.

---

## 6. Input mux

```verilog
assign mac_pixel = layer ? hidden_rd : image_px;
```
- 8-bit 2:1 multiplexer, 8 LUTs.
- Both inputs are 0…127, so one MAC serves both layers with no change.
- This mux sits on the **critical path**: image BRAM output → mux LUT → DSP A input = 5.49 ns of data delay. Slack is +0.708 ns.

$$
f_{max} \approx \frac{1}{10\ \text{ns} - 0.708\ \text{ns}} = \frac{1}{9.292\ \text{ns}} \approx 107.6\ \text{MHz}
$$

**To go faster:** register the mux output, or use the DSP's A/B input registers. That adds one pipeline stage, so `acc_en` needs one more clock of delay.

---

## 7. Testing

| Testbench | Vectors | What it checks |
|---|---|---|
| `tb_mac` | `data/mac_vectors.csv`, `mac_784_example.csv` (from `block_vectors.py`) | bias load, signed products, a full 784-term sum, extreme values (bias −32,768 with 127 × 127; bias 32,767 with −127 × 127) |
| `tb_relu_clip` | `relu_vectors.csv` | −5000 → 0, −1 → 0, 0 → 0, 2047 → 0, 2048 → 1, 100,000 → 48, 300,000 → 127 |
| `tb_argmax` | `argmax_vectors.csv` | normal maximum (→ 1), all-negative scores (→ 4), a 3-way tie 5,5,5 (→ 0, the lower index) |

Script: `./run_compute_tests.sh`. Each prints PASS or FAIL by itself.

The clip starts exactly here (good to know, not in the vectors):

$$
127 \times 2048 = 260{,}096 \;\Rightarrow\; 260{,}096 \gg 11 = 127, \quad 260{,}095 \gg 11 = 126
$$

---

## 8. Problems and fixes

| Problem | Cause | Fix |
|---|---|---|
| Negative weights gave huge results | unsigned pixel made the multiply unsigned | `$signed({1'b0, pixel})` |
| Negative biases wrong | zero-fill 16 → 24 | `{{8{bias[15]}}, bias}` |
| MAC built in LUTs, no DSP | asynchronous reset | synchronous reset + `use_dsp` |
| Argmax kept the old image's maximum | no restart between images | `out_idx == 0` always loads |
| Tie picked the higher index | `>=` used | strict `>` |

---

## 9. Questions with answers

| # | Question | Answer |
|---|---|---|
| 1 | What is a DSP48? | A hard block in the FPGA: 25 × 18 multiplier, 48-bit adder, registers. |
| 2 | Why one DSP only? | One MAC per clock, used 99.7 % of the time; it meets the speed goal with minimum resources. |
| 3 | Why `{1'b0, pixel}`? | It makes the multiply signed; otherwise negative weights are read as large positives. |
| 4 | Why a 17-bit product? | Signed 9 bit × 8 bit = 17 bits; the range ±16,129 fits. |
| 5 | Why 24-bit acc? | The real worst case is ±821,550, far inside ±8.39 M. |
| 6 | Why sign-extend the bias? | So a negative 16-bit bias stays negative in 24 bits. |
| 7 | Why sync reset in the MAC? | DSP48 registers support only synchronous reset. |
| 8 | What hardware is `>>> 11`? | None: wiring. |
| 9 | How is `acc < 0` built? | It is just the sign bit `acc[23]`. |
| 10 | Why clip at 127? | The hidden value goes back into the same 0–127 MAC input as a pixel. |
| 11 | Is `relu_clip` sequential? | No, combinational. The result is written to `hidden_buf` in L1_STORE. |
| 12 | Why `>` not `>=`? | Lower index on a tie, the same as `np.argmax`. |
| 13 | Why reset `max_score` to `24'sh800000`? | It is the smallest 24-bit value, so any score beats it. |
| 14 | `load_bias` and `acc_en` both 1? | `load_bias` wins (if/else priority). The controller never sets both. |
| 15 | How would you make 8 MACs? | 8 copies of `mac` + `relu_clip`, a 64-bit-wide weight ROM, 8 neurons at once ≈ 32 µs. |

---

## 10. Whole-design questions

| Question | Short answer |
|---|---|
| Why delay `acc_en`? | BRAM latency is 1 clock (`data_valid_d`). |
| Cycles per digit? | 25,494 = 32 × 786 + 10 × 34 + 2. |
| Why are scores scaled but argmax unchanged? | All scores × $s_o$; the order is kept. |
| What does `$readmemh` do? | Fills BRAM in the bitstream. |
| How is the board result shown? | 7-seg `07-t7-P7`, VGA border green/red, LED1 = correct. |
| Why 2 FFs on the button? | Metastability: the input is asynchronous to `clk`. |

---

## 11. Your numbers card
9 × 8 → 17-bit product, ±16,129 max product, 24-bit acc (±8,388,608), worst case ±821,550, peak 306,102, `>> 11` = ÷ 2048, clip 127 at acc ≥ 260,096, 1 DSP48E1, slack +0.708 ns, $f_{max}$ ≈ 107 MHz.
