# Demo video script — MNIST accelerator on the Nexys A7

**Length:** 5:00 max (aim for 4:40). **Due:** 10 Dec, 12:00 noon.
**Speakers:** all 4 of us, each explains their own part (good practice for the viva).
Speak slowly. About 130 words per minute. Short sentences are fine.

Replace `[Python]`, `[Control]`, `[Compute]`, `[Board]` with our names.

---

## Before recording (checklist)

- [ ] Board on, **MNIST bitstream loaded** (`vivado -mode batch -source program_vivado.tcl`, look for `DONE pin: 1`)
- [ ] VGA monitor on, showing the digit box with a **cyan** border
- [ ] Phone on a stand above the board, so switches, 7-segment display and LEDs are all in frame; monitor visible too
- [ ] Screen recorder (OBS or similar) for the laptop shots
- [ ] Terminal open in the repo folder, font large (Ctrl + = a few times)
- [ ] Block diagram ready to show (`docs/MNIST-Accelerator-Plan.pdf`)
- [ ] Switches at `0000`, press **CPU RESET** once
- [ ] Drawing app open (`setsid -f python3 python/draw_ui.py`), port `/dev/ttyUSB1`, **Connect** → tag shows **FPGA**
- [ ] Practise drawing 3, 7 and 0 once: draw big and centred, thick strokes

---

## Scene 1 — Intro (0:00 – 0:20) · [Board]

**On screen:** title card, then the board running.

> Hello. We are [names]. Our project is a handwritten digit recogniser on an FPGA.
> A neural network reads a 28 by 28 image and decides which digit, 0 to 9, it shows.
> It runs on the Nexys A7 board, written in Verilog, and checked against a Python model.

---

## Scene 2 — The model (0:20 – 1:00) · [Python]

**On screen:** the network picture (784 → 32 → 10), then the terminal.

> The network has 784 inputs, one per pixel, 32 hidden neurons, and 10 outputs, one per digit.
> We trained it in Python on the MNIST dataset.
> Then we converted every weight to an 8-bit integer, because integer maths is small and fast in hardware.
> The 8-bit model is still 96.8 percent correct on the 10,000 MNIST test images.
> Python also exports the weights and test images as hex files, and computes the correct answer for each image.
> The hardware must match these answers exactly.

---

## Scene 3 — Control and memory (1:00 – 1:45) · [Control]

**On screen:** block diagram, highlight the controller and the memories.

> The controller is a finite state machine with eight states.
> It reads one pixel and one weight from block RAM every clock cycle.
> There are 25,408 weights and 42 biases, all stored in block RAM.
> Block RAM gives its data one clock after the address, so the controller delays its control signals by one cycle to stay in line.
> After layer one, the 32 hidden values go into a small buffer. Layer two reads them back to make the 10 scores.

---

## Scene 4 — Compute and simulation (1:45 – 2:30) · [Compute]

**On screen:** block diagram (MAC, ReLU, argmax), then terminal running the full simulation.

> The maths happens in three modules.
> The MAC multiplies a pixel by a weight and adds it to a running total. Vivado puts it into one DSP slice.
> ReLU-clip turns negative totals to zero and scales the result back to 8 bits.
> Argmax picks the biggest of the 10 scores. That is the answer.
> Before using the board, we simulated the whole design.

**Run on screen:**
```bash
iverilog -g2005 -o build/sim tb/tb_top.v rtl/*.v && vvp build/sim
```

> All 16 test images give exactly the same answer as the Python model.

---

## Scene 5 — Live on the board (2:30 – 4:20) · [Board]

**On screen:** phone camera on the board and the VGA monitor. Show the Vivado timing result for 3 seconds first.

> The design meets timing at 100 megahertz.
> The monitor is driven by the FPGA itself. Left: the input image. Right: the predicted digit. Bottom: the 32 hidden neurons.

**Part A — stored test images (about 50 s)**

**Do:** switches to `0111` (image 7), press **BTNC**. Border and digit turn **green**.

> The four switches choose one of 16 stored test images. This is image 7. I press the centre button.
> The answer is ready in about a quarter of a millisecond. Green means correct. The display shows t 7, the true digit, and P 7, the prediction.

**Do:** switches to `0101` (image 5), press **BTNC**. Turns **red**.

> Image 5 is a 5, but the network says 6, so it is red.
> Our Python model also says 6. The hardware copies the trained model exactly, including its mistakes.

**Part B — live drawing (about 60 s)**

**On screen:** split: laptop drawing app + monitor. The app is connected to `/dev/ttyUSB1` (tag says **FPGA**).

> Now we draw our own digit on the laptop. It is sent to the FPGA over the USB cable.

**Do:** draw a **3**, release the mouse. The monitor shows the drawing, a **yellow 3**, and the neuron bars.

> The FPGA receives the 784 pixels, runs the network, and draws the result on the monitor.
> The bars at the bottom are the 32 hidden neurons. Different digits light up different neurons.
> The FPGA also sends the neuron values back, and the laptop checks them against Python. They match.

**Do:** draw a **7**, then a **0**. Let each result show for 2 seconds.

> Seven ... and zero.

## Scene 6 — Results and close (4:20 – 5:00) · [Compute] or anyone

**On screen:** results table (below), then team names.

| Result | Value |
|---|---|
| Model accuracy (8-bit, 10,000 images) | 96.8 % |
| Hardware vs Python | 16 / 16 images match (simulation and real board) |
| Clock / timing | 100 MHz, met with 0.7 ns to spare |
| Time per digit | about 0.25 ms (≈ 25,500 clock cycles) |
| FPGA used | 603 LUTs (1 %), 13.5 block RAMs (10 %), 1 DSP |

> To finish: our accelerator recognises digits with 96.8 percent accuracy, matches the Python model on every test image, runs at 100 megahertz using about one percent of the chip's logic, and recognises digits drawn live on a laptop.
> [Python] did the model, [Control] the state machine and memories, [Compute] the maths blocks, and [Board] the board, VGA and display.
> Thank you.

---

## After recording

1. Cut the clips together in order (any editor: Kdenlive, Shotcut, CapCut).
2. Check the total is **under 5:00**.
3. Export as MP4, 1080p.
4. One person uploads it with the report before **10 Dec, 12:00 noon**.
