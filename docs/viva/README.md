> **Start here:** the short, clear guides are in `docs/viva/clear/` (one HTML + PDF per member: Sajath_Python, Ilmam_Controller, Shewon_Compute, Nikarsan_Board). They map each lecture topic to your own code. The longer guides below are for extra detail.

# Viva guides: one per team member

Each person reads **their own guide first**, then `docs/VIVA_STUDY_GUIDE.md` (the whole design).
The examiner can ask anyone about any block, so every guide also ends with whole-design questions.

| Role | Guide | Main files |
|---|---|---|
| Python and testing | [VIVA_PYTHON.md](VIVA_PYTHON.md) | `python/*.py`, `data/*.hex` |
| Control and memories | [VIVA_CONTROL.md](VIVA_CONTROL.md) | `controller.v`, `rom_*.v`, `hidden_buf.v`, `top.v` |
| Compute | [VIVA_COMPUTE.md](VIVA_COMPUTE.md) | `mac.v`, `relu_clip.v`, `argmax.v`, input mux |
| Board and display | [VIVA_BOARD.md](VIVA_BOARD.md) | `nexys_top.v`, `debounce.v`, `seven_seg.v`, `vga_ctrl.v`, `uart_*.v`, `.xdc` |

## How each guide is organised
1. **Your 60-second answer**: say it first when the examiner asks "what did you do?"
2. **Your files**: what each one does.
3. **Code → hardware**: the key lines and what each becomes on the FPGA.
4. **The maths**: worked step by step.
5. **Testing**: how you proved it works.
6. **Problems and fixes**: real bugs, with cause and fix.
7. **Questions with answers**: practise aloud. Cover the answer and try first.
8. **Whole-design questions**: the ones anyone can be asked.
9. **Numbers card**.

## Numbers everyone must know

| | |
|---|---|
| Network | 784 → 32 → 10 |
| Formats | pixel uint7 (0–127), weight int8, bias int16, accumulator int24 |
| Accuracy | 96.77 % float, **96.80 %** 8-bit |
| Speed | **25,494 cycles = 255 µs** per digit at 100 MHz |
| Timing | slack **+0.708 ns** at 100 MHz |
| Resources | 603 LUTs, 554 FFs, 13.5 BRAM, **1 DSP** |
| Test result | 15/16 correct; image 5 → 6, same as Python, bit for bit |
