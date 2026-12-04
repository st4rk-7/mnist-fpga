# Viva guide: Board and display

## 1. Your 60-second answer

> "I made the design run on the Nexys A7. The `.xdc` file maps every port to a pin and sets the 100 MHz clock constraint. `nexys_top.v` wraps the core. It debounces the centre button into a one-clock start pulse, picks the image with SW3–SW0, and latches the one-clock `done` so the result stays visible. It also drives two LEDs, the 8-digit seven-segment display and a 640×480 VGA screen showing the image, the predicted digit and 32 hidden-neuron bars. As an extra, a UART link at 115,200 baud receives a drawn digit from the laptop and sends back the 32 hidden values and the digit. I built and programmed the board in Vivado. Timing is met with +0.708 ns slack."

---

## 2. Your files

| File | Job | Main hardware |
|---|---|---|
| `constraints/Nexys-A7-100T-Master.xdc` | pins, I/O standard, clock period | — (constraints) |
| `nexys_top.v` | board wrapper, mode logic, result latches | FFs, comparators, muxes |
| `debounce.v` | synchroniser + 10 ms filter + edge pulse | 2 + 20 + 3 FFs, comparator |
| `seven_seg.v` | 8-digit multiplexed display | 20-bit counter, decoder LUTs |
| `vga_ctrl.v` | 640×480 @ 60 Hz screen | counters, comparators, address adder |
| `uart_rx.v`, `uart_tx.v`, `uart_link.v` | serial link with the laptop | FSMs + baud counters |
| `draw_ram.v` | 784-byte drawn image | BRAM, 1 write + 2 read ports |
| `build_vivado.tcl`, `program_vivado.tcl` | batch build and program | — |

---

## 3. Constraints (`.xdc`)

```tcl
set_property -dict { PACKAGE_PIN E3 IOSTANDARD LVCMOS33 } [get_ports { CLK100MHZ }];
create_clock -add -name sys_clk_pin -period 10.00 -waveform {0 5} [get_ports { CLK100MHZ }];
```

- `PACKAGE_PIN` connects a port name to a physical FPGA pin (E3 = the 100 MHz oscillator).
- `IOSTANDARD LVCMOS33` means 3.3 V CMOS I/O.
- `create_clock -period 10.00` tells Vivado the clock is 10 ns (100 MHz). **Every timing check uses this.** Without it, Vivado cannot report slack.
- Pins used: `CLK100MHZ`, `CPU_RESETN` (C12), `BTNC` (N17), `SW[3:0]`, `LED[1:0]`, `SEG[6:0]`, `DP`, `AN[7:0]`, `VGA_R/G/B[3:0]`, `VGA_HS`, `VGA_VS`, `UART_TXD_IN` (C4), `UART_RXD_OUT` (D4).

---

## 4. `nexys_top.v`

### Start and modes
```verilog
wire run_drawn = run_pending && !busy && !done;
wire start     = btn_pulse || run_drawn;
wire [3:0] img_sel = draw_mode ? 4'd0 : SW;
```
- **Mode 1, stored image:** choose 0–15 on the switches and press BTNC.
- **Mode 2, drawn image:** `frame_done` from the UART sets `draw_mode` and `run_pending`. The run starts when the core is idle.
- Moving a switch or pressing BTNC returns to Mode 1.

### Result latches
`done` is high for **one clock = 10 ns**, which is far too short to see. So:
```verilog
else if (start || (SW != sw_prev)) begin done_latched <= 0; correct_latched <= 0; end
else if (done) begin done_latched <= 1; correct_latched <= !draw_mode && (digit == true_label); pred_latched <= digit; end
```
- `LED[0] = done_latched`, `LED[1] = correct_latched`.
- Hardware: 6 FFs + a 4-bit equality comparator (`digit == true_label`).

### Hidden-value copy
`hidden[0:31]` copies each value as `hid_we` writes it. This feeds the VGA bars and the UART reply. Hardware: 32 × 8 = 256 FFs (or LUT RAM).

---

## 5. `debounce.v`

**Stage 1, synchroniser:** `sync_0 <= btn_in; sync_1 <= sync_0;`
The button is **asynchronous** to `clk`. The first FF may go metastable (stuck between 0 and 1). The second FF gives it a full clock to settle, so the rest of the design sees a clean value.

**Stage 2, stability counter:** the new level must stay the same for `COUNT_MAX` clocks.

$$
\text{COUNT\_MAX} = 1{,}000{,}000 \text{ clocks}
$$

$$
1{,}000{,}000 \times 10\ \text{ns} = 10\ \text{ms}
$$

Contact bounce lasts a few ms, so 10 ms is safe. Counter width:

$$
2^{20} = 1{,}048{,}576 \ge 10^6 \Rightarrow 20 \text{ bits}
$$

**Stage 3, edge detector:**
```verilog
btn_prev  <= btn_clean;
btn_pulse <= btn_clean & ~btn_prev;
```
Hardware: 1 FF + 1 AND gate. The result is **one pulse per press**, so the FSM starts once, not on every clock while the button is held.

---

## 6. `seven_seg.v`

- 8 digits share the 7 segment lines. **Time multiplexing:** one digit is lit at a time.
- `refresh_cnt` is 20 bits, and its top 3 bits `[19:17]` select the digit.

Time each digit is lit:

$$
2^{17} \times 10\ \text{ns} = 1.31\ \text{ms}
$$

Full scan of all 8 digits:

$$
2^{20} \times 10\ \text{ns} = 10.49\ \text{ms} \;\Rightarrow\; \approx 95\ \text{Hz}
$$

95 Hz is above flicker perception, so all digits look on at once.

- **Active-low:** a 0 turns on a segment (`seg`) or a digit (`an`), because the display is common-anode.
- Display layout: `0 7 - t 7 - P 7` = image number, true label, prediction. In draw mode: `- - - t - - P d`.
- Two-digit image number: `img_tens = (img_sel >= 10)`, `img_ones = img_sel - 10`, which is a comparator + subtractor.

| Part | Hardware |
|---|---|
| `refresh_cnt` | 20 FFs + incrementer |
| `case (digit_sel)` | 8-way mux (LUTs) |
| `case (sym)` | segment decoder, a 16-entry ROM in LUTs |

---

## 7. `vga_ctrl.v`

### Pixel clock as a clock enable

$$
f_{pixel} = \frac{100\ \text{MHz}}{4} = 25\ \text{MHz}
$$

`pix_tick` is high 1 clock in 4. It is a **clock enable, not a second clock**, so there is one clock domain and no clock-domain-crossing problems.

### Timing (640 × 480 @ 60 Hz)

| | Visible | Front porch | Sync | Back porch | Total |
|---|---:|---:|---:|---:|---:|
| Horizontal (pixels) | 640 | 16 | 96 | 48 | **800** |
| Vertical (lines) | 480 | 10 | 2 | 33 | **525** |

$$
f_{frame} = \frac{25{,}000{,}000}{800 \times 525} = \frac{25{,}000{,}000}{420{,}000} \approx 59.5\ \text{Hz}
$$

- `HSYNC` is low for `h_cnt` 656…751, and `VSYNC` is low for `v_cnt` 490…491. Both are active-low.
- RGB is forced to 0 outside the visible area (the monitor needs black during blanking).

### Image zoom ×8 and address
```verilog
col = dx[7:3];  row = dy[7:3];               // ÷8 = wiring
vga_addr = img_sel*784 + row*28 + col;       // port B of rom_image
```
- 28 × 8 = 224 pixels square, drawn at x 64…287, y 48…271.
- **BRAM latency:** the address is ready in cycle 0 of the 4-clock pixel, data in cycle 1, and the colour is latched on `pix_tick` (cycle 3). The latency is hidden.
- Grey level: `vga_pixel[6:3]`, the top 4 bits of the 7-bit pixel, into the 4-bit DAC.

### Other screen parts
- Big predicted digit: 7 rectangles (segments a–g) compared with `h_cnt`/`v_cnt`, lit by a digit-to-segment table.
- Status colour: cyan = waiting, green = correct, red = wrong, yellow = drawn image.
- 32 amber bars: bar $k$ = `hidden_flat[8k +: 8]`, height = 4 × value, capped at 128 px.

---

## 8. UART link

### Bit timing

$$
\text{CLKS\_PER\_BIT} = \frac{100{,}000{,}000}{115{,}200} = 868.06 \approx 868
$$

Format **8N1**: 1 start bit (0), 8 data bits LSB first, no parity, 1 stop bit (1). That is 10 bits per byte.

### `uart_rx.v` (4-state FSM: IDLE, START, DATA, STOP)
1. A 2-FF synchroniser on `rx` (asynchronous input).
2. IDLE: a falling edge means a possible start bit.
3. START: wait $868 / 2 = 434$ clocks to the **middle** of the start bit; if still 0, it is real.
4. DATA: every 868 clocks, sample in the middle of each bit and shift into `shift`.
5. STOP: the stop bit must be 1, otherwise the byte is dropped. Then output `valid` for 1 clock.

Sampling in the middle gives the most tolerance to clock mismatch between the laptop and the board.

### `uart_tx.v`
`frame = {1'b1, data, 1'b0}` (stop, data, start), shifted out LSB first, one bit every 868 clocks.

### Protocol (`uart_link.v`)
- Laptop → FPGA: `0xFF`, then 784 pixel bytes (0–127) are written into `draw_ram`.
- **`0xFF` is never a pixel** (pixels are ≤ 127), so it always marks the start of a frame. If a byte is lost, the next `0xFF` resynchronises.
- FPGA → laptop: 32 hidden bytes + 1 digit byte after each drawn run.

Time to send one frame:

$$
785 \times 10 \text{ bits} = 7{,}850 \text{ bits}
$$

$$
\frac{7{,}850}{115{,}200} \approx 68\ \text{ms}
$$

That is much longer than the 0.255 ms inference, so the UART is the bottleneck in Mode 2, not the accelerator.

---

## 9. Build and results

`vivado -mode batch -source build_vivado.tcl`, then `program_vivado.tcl`.

| Resource | Used | Available | % |
|---|---:|---:|---:|
| LUTs | 603 | 63,400 | 0.95 |
| FFs | 554 | 126,800 | 0.44 |
| BRAM tiles | 13.5 | 135 | 10 |
| DSP48 | 1 | 240 | 0.4 |

- Timing: WNS **+0.708 ns** (positive = met). Worst path: image BRAM → input mux → DSP (5.49 ns data delay).
- On the board: 16/16 images matched Python, checked through the UART bytes. Image 5 shows 6 with a red border, exactly like Python.

---

## 10. Testing

| Testbench | Checks |
|---|---|
| `tb_seven_seg` | all 8 anodes scanned, decimal point off, digit 0 shows '9' when `pred_valid` |
| `tb_vga_ctrl` | one full frame: HSYNC low 50,400 ticks (96 × 525), VSYNC low 1,600 ticks (2 × 800), green border, digit pixels in the box, 23,808 bar pixels |
| `tb_uart_draw` | sends `0xFF` + 784 bytes serially, checks `draw_ram`, the run and the 33-byte reply |
| `tb_nexys_top` | full board path with `DEBOUNCE_CYCLES = 4` and `SEG_REFRESH_MSB = 4` so the simulation is fast |

**Why parameters?** 10 ms of debounce is 1,000,000 clocks, which is very slow to simulate. The testbench overrides `DEBOUNCE_CYCLES` with a small value, and the board build keeps the real one.

---

## 11. Problems and fixes

| Problem | Cause | Fix |
|---|---|---|
| Result not visible | `done` is 10 ns | latch it in `nexys_top` |
| One press started several runs | contact bounce | debounce + edge pulse |
| Random wrong start / lost bytes | asynchronous inputs | 2-FF synchronisers |
| Memory empty on the board | `.hex` not in the Vivado project | add all `.hex` files |
| Reset did nothing / always reset | `CPU_RESETN` is active-low | use it directly as `rst_n` |
| UART frame out of step | a lost byte | `0xFF` marker restarts the frame |

---

## 12. Questions with answers

| # | Question | Answer |
|---|---|---|
| 1 | What does the `.xdc` file do? | Pin mapping, I/O voltage, and the 10 ns clock constraint for timing analysis. |
| 2 | What is metastability? | An FF sampling a changing input can stay between 0 and 1 for a while. Two FFs give it time to settle. |
| 3 | Why 10 ms debounce? | Bounce lasts a few ms; 10 ms is safe and still feels instant. |
| 4 | Why a one-clock pulse? | So one press starts the FSM exactly once. |
| 5 | Why multiplex the 7-seg? | 8 digits share 7 segment lines; scanning at ~95 Hz looks steady. |
| 6 | What does active-low mean here? | 0 = on, for both segments and anodes (common-anode display). |
| 7 | How do you make 25 MHz? | A clock enable every 4th clock, not a divided clock. |
| 8 | Why not a divided clock? | It creates a second clock domain, adds skew and needs CDC care. |
| 9 | Where do 800 and 525 come from? | Visible + front porch + sync + back porch (640+16+96+48, 480+10+2+33). |
| 10 | How do you zoom ×8? | `col = dx >> 3`, wiring only. |
| 11 | Why sample UART in the middle of a bit? | Maximum margin against clock mismatch and edges. |
| 12 | Why is `0xFF` safe as a marker? | Pixels are 0–127, so `0xFF` never appears as data. |
| 13 | What is slack? | Required time − arrival time. +0.708 ns means the slowest path finishes 0.708 ns early. |
| 14 | How are VGA and inference both using the image ROM? | Dual-port BRAM: port A for inference, port B for VGA. |
| 15 | Why is `LED1` off for drawn digits? | There is no true label to compare with. |

---

## 13. Whole-design questions

| Question | Short answer |
|---|---|
| Network and accuracy? | 784 → 32 → 10, 96.80 % (8-bit). |
| Why delay `acc_en`? | BRAM latency 1 clock (`data_valid_d`). |
| Cycles per digit? | 25,494 = 32 × 786 + 10 × 34 + 2, which is 255 µs. |
| Why `{1'b0, pixel}`? | Signed multiply. |
| What does `relu_clip` do? | `min(127, max(0, acc) >> 11)`. |
| Why is image 5 wrong? | The model says 6; the hardware copies it exactly (chosen on purpose). |

---

## 14. Your numbers card
100 MHz (E3), 10 ns, debounce 10 ms = 10⁶ clocks (20 bits), 7-seg ≈ 95 Hz scan, VGA 25 MHz, 800 × 525, ≈ 59.5 Hz, HSYNC 656–751, VSYNC 490–491, UART 115,200 8N1, 868 clocks/bit, frame ≈ 68 ms, 603 LUT / 554 FF / 13.5 BRAM / 1 DSP, WNS +0.708 ns.
