# Viva guide: Control and memories

## 1. Your 60-second answer

> "I built the controller and the memories. The controller is a Moore FSM with 8 states and 4 counters. It does no arithmetic on data: it produces every memory address and the control signals `load_bias`, `acc_en`, `h_we`, `layer` and `score_valid`. All memories are synchronous block RAM, so data arrives one clock after the address. I handle that with a delayed enable, `data_valid_d`, one drain clock per neuron, and by sending each bias address one state early. One digit takes 25,494 cycles, and the MAC is busy 99.7 % of them. I also wrote `top.v`, which only connects the modules."

---

## 2. Your files

| File | Contents | Hardware |
|---|---|---|
| `controller.v` | FSM, counters, address logic | FFs + LUTs |
| `rom_weights.v` | 25,408 × 8 signed | Block RAM |
| `rom_bias.v` | 42 × 16 signed | small ROM |
| `rom_image.v` | 12,544 × 8, **dual-port** (A = inference, B = VGA) | Block RAM |
| `rom_label.v` | 16 × 4 | small ROM |
| `hidden_buf.v` | 32 × 8, one read/write address | **distributed (LUT) RAM** |
| `top.v` | instances + input mux | 8-bit 2:1 muxes |

---

## 3. Memory map (frozen)

| Memory | Address of item |
|---|---|
| Weights, layer 1 | $n \cdot 784 + i$, with $n = 0..31$ and $i = 0..783$ → 0 … 25,087 |
| Weights, layer 2 | $25{,}088 + m \cdot 32 + j$, with $m = 0..9$ and $j = 0..31$ → 25,088 … 25,407 |
| Biases | layer 1: 0 … 31; layer 2: 32 … 41 |
| Image | $k \cdot 784 + i$, with $k = 0..15$ |

Address widths:

$$
2^{15} = 32{,}768 \ge 25{,}408 \Rightarrow \texttt{w\_addr}[14:0]
$$

$$
2^{14} = 16{,}384 \ge 12{,}544 \Rightarrow \texttt{px\_addr}[13:0]
$$

$$
2^{6} = 64 \ge 42 \Rightarrow \texttt{b\_addr}[5:0]
$$

### ROM code → hardware
```verilog
(* rom_style = "block" *) reg signed [7:0] mem [0:25407];
initial begin $readmemh("data/weights.hex", mem); end
always @(posedge clk) data <= mem[addr];
```

| Line | Hardware |
|---|---|
| `reg ... mem [0:25407]` with `rom_style = "block"` | Block RAM tiles (25,408 × 8 ≈ 203 Kbit) |
| `$readmemh` | the BRAM's initial contents in the bitstream; **no logic** |
| `data <= mem[addr]` on `posedge clk` | BRAM output register, giving **1-clock read latency** |

A combinational read (`assign data = mem[addr]`) cannot map to BRAM. Vivado would build it from thousands of LUTs.

### `hidden_buf`
```verilog
always @(posedge clk) begin
    if (we) mem[addr] <= write_data;
    read_data <= mem[addr];        // read-first
end
```
- 32 × 8 = 256 bits, which becomes 8 LUTs of distributed RAM (it would waste an 18 Kbit BRAM).
- One shared address is safe: layer 1 only writes (L1_STORE) and layer 2 only reads (L2_*).

### Why is `rom_image` dual-port?
Port A feeds the MAC and port B feeds the VGA screen. They read at the same time, so the display never disturbs inference. One BRAM tile has two ports, so this costs nothing extra.

---

## 4. FSM

### States

| Code | State | Clocks | Main outputs | Next |
|---:|---|---:|---|---|
| 0 | IDLE | wait | `busy=0`, `b_addr=0`, `px_addr=k·784` | `start` → L1_BIAS |
| 1 | L1_BIAS | 1 | `load_bias=1`, `w_addr`/`px_addr` = item 0 | L1_MAC |
| 2 | L1_MAC | 784 | items 1…783, then drain; `acc_en=data_valid_d` | L1_STORE when `input_count==784 && data_valid_d` |
| 3 | L1_STORE | 1 | `h_we=1`, `h_addr=hidden_count`, next `b_addr` | L1_BIAS, or L2_BIAS if `hidden_count==31` |
| 4 | L2_BIAS | 1 | `layer=1`, `load_bias=1`, `b_addr=32+m`, `h_addr=0` | L2_MAC |
| 5 | L2_MAC | 32 | `layer=1`, `h_addr` 1…31, then drain | ARGMAX when `input_count==32 && data_valid_d` |
| 6 | ARGMAX | 1 | `score_valid=1`, `out_idx=m`, next `b_addr` | L2_BIAS, or DONE if `output_count==9` |
| 7 | DONE | 1 | `done=1`, `busy=0` | IDLE |

```
IDLE → L1_BIAS → L1_MAC → L1_STORE ─┬─(n<31)→ L1_BIAS
                                    └─(n=31)→ L2_BIAS → L2_MAC → ARGMAX ─┬─(m<9)→ L2_BIAS
                                                                         └─(m=9)→ DONE → IDLE
```

### Code structure

| Block | Style | Contents | Hardware |
|---|---|---|---|
| 1 | `always @(posedge clk or negedge rst_n)`, `<=` | `state`, 4 counters, `image_base`, `data_valid_d` | D flip-flops with async reset, incrementers |
| 2 | `always @(*)`, `=` | `next_state` (default: `next_state = state`) | LUTs: comparators + mux |
| 3 | `always @(*)`, `=` | all outputs, **defaults first** | LUTs: decoders + address muxes |

- **Moore:** outputs depend on the state and registered counters only, never directly on `start`.
- **No latches:** every output gets a default at the top of block 3, so every path assigns it.
- **State register:** `localparam` codes 0–7. Vivado may re-encode it (for example one-hot); the behaviour is the same.

---

## 5. Counters

| Counter | Width | Range | Reset in |
|---|---:|---|---|
| `input_count` | 10 | 0…784 / 0…32 | L1_STORE, ARGMAX |
| `hidden_count` | 5 | 0…31 | IDLE on `start` |
| `output_count` | 4 | 0…9 | IDLE on `start`, L1_STORE (last neuron) |
| `weight_count` | 15 | 0…25,407 | IDLE on `start` |

**`weight_count` only increments.** The ROM order (layer 1 neuron by neuron, then layer 2) equals the access order, so `w_addr = weight_count` with no multiplier.

**Image base without a multiplier:**

$$
784 = 512 + 256 + 16 = 2^9 + 2^8 + 2^4
$$

$$
k \cdot 784 = (k \ll 9) + (k \ll 8) + (k \ll 4)
$$

Check with $k = 15$ (the last image):

$$
7680 + 3840 + 240 = 11{,}760 = 15 \times 784 \;\checkmark
$$

The shifts are wires, so this needs **2 adders** and no DSP.

---

## 6. BRAM latency: the core of your viva

**Rule:** data is valid one clock after the address.

**Three mechanisms:**
1. **`data_valid_d`**: a 1-bit register, set in each clock an address is issued. `acc_en = data_valid_d`, so the MAC adds exactly when the matching data is at the ROM output.
2. **Drain clock:** after address 783 the FSM stays in L1_MAC for one more clock with no new address (it holds a legal address, `weight_count - 1`). This adds the last product.
3. **Bias preload:** `b_addr` is driven one state before `load_bias`:
   - IDLE drives address 0 (neuron 0)
   - L1_STORE drives $n+1$, or 32 after the last neuron
   - ARGMAX drives $33+m$

### Cycle table for one layer-1 neuron

| Clock | State | Address | ROM output | `acc` after edge |
|---:|---|---|---|---|
| 1 | L1_BIAS | 0 | bias ready | bias, sign-extended |
| 2 | L1_MAC | 1 | item 0 | + w₀·p₀ |
| 3 | L1_MAC | 2 | item 1 | + w₁·p₁ |
| … | … | … | … | … |
| 784 | L1_MAC | 783 | item 782 | + w₇₈₂·p₇₈₂ |
| 785 | L1_MAC (drain) | 783 held | item 783 | + w₇₈₃·p₇₈₃ |
| 786 | L1_STORE | — | — | `relu_clip(acc)` → `hidden_buf[n]` |

**Without `data_valid_d`:** the first add would use the previous (stale) ROM output, and the last product would be lost. The sum would be wrong but look plausible, which is a hard bug to see.

---

## 7. Cycle count

$$
\text{layer 1} = 32 \times (1 + 784 + 1) = 32 \times 786 = 25{,}152
$$

$$
\text{layer 2} = 10 \times (1 + 32 + 1) = 10 \times 34 = 340
$$

$$
\text{total} = 25{,}152 + 340 + 1_{\text{IDLE}} + 1_{\text{DONE}} = 25{,}494
$$

$$
t = 25{,}494 \times 10\ \text{ns} = \boxed{254.94\ \mu\text{s}}
$$

MAC utilisation:

$$
\frac{25{,}408 \text{ useful multiplies}}{25{,}494 \text{ cycles}} = 99.66\,\%
$$

---

## 8. `top.v`

- Only instances, connected **by name**: `.addr(w_addr)`.
- `assign mac_pixel = layer ? hidden_rd : image_px;` becomes an 8-bit 2:1 mux (8 LUTs). This mux is on the **critical path** (BRAM → mux → DSP).
- `assign image_px = draw_mode ? draw_px : rom_px;` chooses a stored or drawn image. Both memories have 1-clock latency, so timing does not change.
- `ctrl_img_sel = draw_mode ? 0 : img_sel`: the drawn image lives at address 0…783, so it runs as "image 0".

---

## 9. Testing (`tb_controller.v`, memory testbenches)

- `tb_controller` watches every clock and checks:
  - the weight address sequence 0…25,407 with no gaps
  - pixel addresses $k \cdot 784 + i$
  - hidden write/read addresses
  - bias addresses
  - `out_idx` 0…9
  - event counts (784 × 32 accumulates, 32 writes, 10 `score_valid`, 1 `done`)
  - a timeout
- `tb_rom_*` and `tb_hidden_buf` check contents against the `.hex` files and the 1-clock latency.
- `tb_top` runs all 16 images and compares the digits with `exp_digit.hex`: **all PASS**.

---

## 10. Problems and fixes

| Problem | Cause | Fix |
|---|---|---|
| Sum wrong by one product | enable not aligned with BRAM latency | `data_valid_d` + drain clock |
| First neuron used the wrong bias | bias address set in the same clock as `load_bias` | preload `b_addr` one state early |
| ROM became LUTs | combinational read | registered read + `rom_style = "block"` |
| Memory empty on the board | `.hex` not added to the Vivado project | add all `.hex` files (bug #6 in the spec) |
| Latch warnings | output not assigned in some state | defaults at the top of the output block |

---

## 11. Questions with answers

| # | Question | Answer |
|---|---|---|
| 1 | What does the controller do? | It makes addresses and control signals. It does no data arithmetic. |
| 2 | Moore or Mealy? Why? | Moore. The outputs come from the state, so they are glitch-free and easy to time. |
| 3 | Why `data_valid_d`? | BRAM latency is 1 clock; the enable must line up with the data. |
| 4 | What is the drain clock? | The extra clock after the last address that adds the last product. |
| 5 | Why preload the bias address? | So the bias is already at the ROM output when `load_bias=1`, with no wasted clock. |
| 6 | Why is `w_addr` just a counter? | The storage order equals the use order. |
| 7 | How do you multiply by 784? | Shifts by 9, 8 and 4, plus two adders. |
| 8 | Why no latches? | Every output has a default value in the combinational block. |
| 9 | Why is `hidden_buf` LUT RAM? | It is only 256 bits; a BRAM tile is 18 Kbit. |
| 10 | Why dual-port image ROM? | VGA and inference read at the same time. |
| 11 | Why can one address serve read and write in `hidden_buf`? | Writes (layer 1) and reads (layer 2) never overlap. |
| 12 | What does `$readmemh` become? | Initial BRAM contents in the bitstream; no logic. |
| 13 | How many cycles, and why? | 32 × 786 + 10 × 34 + 2 = 25,494. |
| 14 | When does `done` go high and for how long? | In DONE, for exactly 1 clock. `nexys_top` latches it. |
| 15 | What happens if `start` is pressed while busy? | Nothing. `start` is only checked in IDLE. |
| 16 | Why async reset here but sync reset in the MAC? | Async is fine for normal FFs. The DSP48 registers need sync reset to be packed into the DSP. |

---

## 12. Whole-design questions

| Question | Short answer |
|---|---|
| What does `relu_clip` do? | `min(127, max(0, acc) >> 11)`; the shift is free wiring. |
| Why `{1'b0, pixel}`? | A signed multiply needs both operands signed. |
| Why `>` in argmax? | It keeps the lower index on a tie, the same as `np.argmax`. |
| What is quantisation? | Float → int8 with scales $s_h = 5$, $s_o = 128$; 96.80 %. |
| What limits $f_{max}$? | BRAM → mux → DSP path; slack +0.708 ns, so $f_{max} \approx 107$ MHz. |
| How to go 8× faster? | 8 MACs in parallel (8 neurons at once), with a wider weight ROM. |

---

## 13. Your numbers card
8 states, 4 counters (10/5/4/15 bits), 25,408 weights, 42 biases, 12,544 pixels, 32 hidden, 786 cycles per neuron, 34 per output, **25,494 total**, 255 µs, 99.66 % MAC use, `784 = 512 + 256 + 16`.
