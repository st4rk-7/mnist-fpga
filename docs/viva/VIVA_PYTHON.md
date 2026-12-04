# Viva guide: Python and testing

## 1. Your 60-second answer

> "I built the software side. I trained a 784-32-10 network in NumPy (96.77 %). Then I converted it to 8-bit integers by searching for two scale factors, and the integer model reached 96.80 %. I wrote a golden model that does exactly the hardware's integer maths, in the same order, and checks the 24-bit range. Finally I exported the weights, biases, test images and expected answers as `.hex` files. The ROMs load the first four, and the testbenches compare against the rest. The hardware matched my model bit for bit on all 16 images."

---

## 2. Your files

| File | What it does | Output |
|---|---|---|
| `common.py` | loads MNIST, `pixels_uint7` (0–255 → 0–127), `write_hex` / `read_hex` | — |
| `train.py` | trains the float network | `data/float_model.npz` |
| `quantize.py` | float → integers, searches the scales | `data/quant_model.npz` |
| `golden.py` | exact integer model (the reference) | prints hidden values, scores, digit |
| `export_hex.py` | picks 16 images, writes all `.hex` files | `data/*.hex` |
| `check_exports.py` | re-reads the `.hex` files and checks line counts, ranges, answers | PASS/FAIL |
| `block_vectors.py` | test vectors for the MAC, ReLU and argmax testbenches | `data/*_vectors.csv` |
| `compare_trace.py` | compares a hardware trace with the expected values | PASS/FAIL |
| `accuracy.py` | accuracy of the exact FPGA weights on 10,000 images | 96.80 % |
| `draw_ui.py` | drawing program; sends the image over UART, shows the reply | — |

Run order:
```
train.py → quantize.py → golden.py → export_hex.py → check_exports.py
```

---

## 3. Training (`train.py`)

| Item | Value |
|---|---|
| Data | 60,000 training, 10,000 test images |
| Input | `pixels_uint7(x) / 127`, so the float model sees the same 0–127 pixels as the FPGA |
| Layers | 784 → 32 (ReLU) → 10 |
| Init | He: `randn × sqrt(2 / fan_in)`, biases 0, seed 42 |
| Loss | softmax + cross-entropy |
| Optimiser | Adam, learning rate 0.001, β₁ = 0.9, β₂ = 0.999 |
| Batch / epochs | 128 / 18 |
| Result | **96.77 %** on the test set |

**Why pixels 0–127 (shift right by 1)?** The MAC multiplier is signed. A 0–127 value only needs one 0 bit on top to become a positive 9-bit signed number. Losing the lowest bit does not change the accuracy.

**Gradient lines you may be asked about:**
- `probabilities[targets] -= 1` gives the softmax + cross-entropy gradient: $p - y$.
- `dh = (probabilities @ w2.T) * (z1 > 0)`: the gradient only passes through neurons where ReLU was active.

---

## 4. Quantisation (`quantize.py`): the key part of your viva

### 4.1 Formulas

Let $s_h$ = hidden scale, $s_o$ = score scale.

$$
w_1^{int} = \text{round}\!\left(w_1 \cdot \frac{2^{11} s_h}{127}\right)
\qquad
b_1^{int} = \text{round}\!\left(b_1 \cdot 2^{11} s_h\right)
$$

$$
w_2^{int} = \text{round}\!\left(w_2 \cdot \frac{s_o}{s_h}\right)
\qquad
b_2^{int} = \text{round}\!\left(b_2 \cdot s_o\right)
$$

### 4.2 Proof that `acc >> 11` gives $s_h \times$ the float hidden value

Let $x_i \in [0,1]$ be the float pixel. The hardware pixel is $p_i = 127\,x_i$.

1. Put the formulas into the hardware sum:

$$
\text{acc} = 2^{11} s_h\, b_1 + \sum_i \frac{2^{11} s_h\, w_{1,i}}{127}\cdot 127\, x_i
$$

2. The 127s cancel:

$$
\text{acc} = 2^{11} s_h\, b_1 + \sum_i 2^{11} s_h\, w_{1,i}\, x_i
$$

3. Take out the common factor:

$$
\text{acc} = 2^{11} s_h \left(b_1 + \sum_i w_{1,i} x_i\right) = 2^{11} s_h\, z
$$

4. Shift right by 11:

$$
\boxed{\text{acc} \gg 11 \approx s_h \cdot z}
$$

Layer 2 divides by $s_h$ again (inside $w_2^{int}$), so every score equals $s_o$ times the float score. Multiplying all scores by the same positive number keeps their order, so **argmax does not change**.

### 4.3 The search
- $s_h \in \{3,4,5,6,8,10,12,16,20,24,32,40\}$ and $s_o \in \{128,\dots,4096\}$, giving 12 × 10 = **120 pairs**.
- `make_quant` returns `None` if any weight is outside −127…127 or any bias is outside −32,768…32,767.
- Accuracy is measured on **1,200 training images** (not the test set, so the test accuracy stays fair).
- **Chosen: $s_h = 5$, $s_o = 128$.** Integer accuracy **96.80 %**.

| Quantity | Range |
|---|---|
| Layer-1 weights | −85 … 89 |
| Layer-2 weights | −42 … 35 |
| Layer-1 biases | −2,277 … 4,359 |
| Layer-2 biases | −26 … 41 |
| Hidden values clipped at 127 | 0 % |

**Why two scales and not one?** Layer 1 needs a large factor ($2^{11} s_h$) because its sum is shifted down later. Layer 2 has no shift. With one scale, either layer-1 weights overflow 8 bits or layer-2 weights become tiny and lose precision.

---

## 5. Golden model (`golden.py`)

| Function | How | Used for |
|---|---|---|
| `run_one` | Python loops, one multiply at a time, **hardware order** | exact hidden values/scores, and the 24-bit range check |
| `vectorized_inference` | NumPy matrix product | accuracy on 10,000 images |

- Both must give identical results (the script asserts it).
- `run_one` raises `OverflowError` if any running total leaves $[-2^{23}, 2^{23}-1]$.
- Hidden value: `min(127, max(0, acc) >> 11)`, the same as `relu_clip.v`.
- Prediction: `max(range(10), key=...)` / `np.argmax` return the **first** maximum, the same as the hardware's strict `>`.

### 24-bit range check

$$
-2^{23} = -8{,}388{,}608 \le \text{acc} \le 8{,}388{,}607 = 2^{23}-1
$$

- Largest running total on all 10,000 test images: **306,102**.
- Worst case for **any** image, from the real weights (all pixels with a positive weight set to 127):

$$
\max_n \left(b_n + 127\sum_{w_{n,i}>0} w_{n,i}\right) = 734{,}028
\qquad
\min_n \left(b_n + 127\sum_{w_{n,i}<0} w_{n,i}\right) = -821{,}550
$$

$$
\frac{8{,}388{,}607}{821{,}550} \approx 10.2
$$

So even a strange hand-drawn image cannot overflow: there is a margin of about 10×.

---

## 6. Export (`export_hex.py`)

### Choosing the 16 images
- Fixed label order: `0 1 2 3 4 5 6 7 8 9 1 4 9 0 9 0`.
- For each position it takes the first test image with that label that the model gets right.
- **Position 5 deliberately takes a "5" that the model predicts as "6".** This proves the hardware copies the model exactly, mistakes included. Say this honestly.
- The chosen MNIST indices are saved in `data/selected_indices.json`.

### Files written

| File | Lines | Bits | Signed | Used by |
|---|---:|---:|---|---|
| `weights.hex` | 25,408 | 8 | yes | `rom_weights` |
| `biases.hex` | 42 | 16 | yes | `rom_bias` |
| `images.hex` | 12,544 | 8 | no | `rom_image` |
| `labels.hex` | 16 | 4 | no | `rom_label` |
| `exp_hidden.hex` | 512 | 8 | no | testbenches |
| `exp_scores.hex` | 160 | 24 | yes | testbenches |
| `exp_digit.hex` | 16 | 4 | no | `tb_top` |

### The transpose
```python
weights = np.concatenate([quant["w1"].T.flatten(), quant["w2"].T.flatten()])
```
`w1` is stored as 784 × 32 (pixel-major). The hardware address is $n \cdot 784 + i$ (neuron-major). `.T` turns it into 32 × 784, so `flatten()` writes neuron 0's 784 weights first. Without it, every neuron would read the wrong weights.

### Two's complement (`hex_twos`)

$$
\text{text} = \text{value} \;\&\; (2^{\text{bits}} - 1)
$$

Example, weight −3 in 8 bits:

$$
-3 \;\&\; 255 = 253 = \texttt{FD}
$$

The ROM is declared `signed [7:0]`, so `FD` is read as −3. Example bias −26 in 16 bits: $65536 - 26 = 65510 = \texttt{FFE6}$.

---

## 7. Testing chain

| Level | Python provides | Verilog checks |
|---|---|---|
| Blocks | `mac_vectors.csv`, `relu_vectors.csv`, `argmax_vectors.csv` | `tb_mac`, `tb_relu_clip`, `tb_argmax` |
| Full core | `exp_hidden.hex`, `exp_scores.hex`, `exp_digit.hex` | `tb_top`: all 16 digits |
| Board | `draw_ui.py` / UART: 33 bytes back (32 hidden + digit) | compared with Python: **16/16 exact** |

**Hand example (from TEAM.md), 3 inputs:** pixels 100, 50, 127; weights 20, −10, 5; bias 1000.

$$
\text{acc} = 1000 + 20\cdot100 + (-10)\cdot 50 + 5\cdot127
$$

$$
\text{acc} = 1000 + 2000 - 500 + 635 = 3135
$$

$$
3135 \gg 11 = \left\lfloor \tfrac{3135}{2048} \right\rfloor = 1
$$

Hidden value = **1** (positive, and below 127).

---

## 8. Problems and fixes

| Problem | Cause | Fix |
|---|---|---|
| Weights over ±127 or accuracy loss | one scale for both layers | two scales, chosen by search |
| Hardware and Python disagreed | Python used a different order / rounding | `run_one` mirrors the hardware order, shift and clip exactly |
| Wrong neuron weights | Python matrix is pixel-major | `.T` before `flatten()` |
| Negative numbers in `.hex` | `hex()` writes `-0x3` | mask to `bits` → two's complement |
| Drawn digits recognised badly | not centred like MNIST | `draw_ui.to_mnist`: crop, scale to 20×20, centre by mass in 28×28 |

---

## 9. Questions with answers

| # | Question | Answer |
|---|---|---|
| 1 | What is quantisation? | Replacing float weights by small integers times a scale, so the hardware can use integer multipliers. |
| 2 | Why does integer accuracy equal float accuracy? | The scales keep about 8 bits of precision. The rounding error is much smaller than the gaps between scores. |
| 3 | Why choose scales on training images, not test images? | Choosing on the test set would be cheating: the reported accuracy would be biased. |
| 4 | Why divide by 127 in $w_1$? | Pixels are $127x$ in hardware, so dividing by 127 cancels it. |
| 5 | Why $2^{11}$? | It matches the hardware's `>> 11`, a free shift. A larger shift would need larger weights, and a smaller one would lose precision. |
| 6 | What does "golden model" mean? | The reference implementation whose integers the hardware must match exactly. |
| 7 | Why two versions in `golden.py`? | The slow one copies the hardware order and checks overflow. The fast one runs 10,000 images. They must agree. |
| 8 | Why is image 5 wrong? Is it a bug? | Chosen on purpose. The model itself says 6, and the hardware says 6 too, which proves the copy is exact. |
| 9 | What happens without `.T`? | Neuron $n$ reads 784 weights from the wrong place, so all hidden values are garbage. |
| 10 | How do you know 24 bits is enough? | Measured peak 306,102, and a worst-case bound of ±821,550 from the weights, against a limit of ±8.39 M. |
| 11 | What tie rule does argmax use and why? | The first maximum (lower index). `np.argmax` does this, so Verilog uses `>` not `>=`. |
| 12 | What is the softmax gradient? | $p - y$: probabilities minus the one-hot label. |
| 13 | Why He initialisation? | It keeps the signal size stable through ReLU layers: variance $2/\text{fan\_in}$. |
| 14 | Accuracy per digit? | Lowest is digit 8 (94.6 %), highest is digit 1 (98.9 %). |
| 15 | How could accuracy go higher? | More hidden neurons, or a CNN (> 99 %), but that needs more memory and control. |

---

## 10. Whole-design questions (anyone can be asked)

| Question | Short answer |
|---|---|
| How many cycles per digit? | $32 \times 786 + 10 \times 34 + 2 = 25{,}494$, which is 255 µs. |
| Why delay `acc_en` by 1 clock? | Block RAM data arrives one clock after the address. |
| Why `{1'b0, pixel}` in the MAC? | It makes the unsigned pixel a positive signed value, so the multiply is signed. |
| What does `>>> 11` cost in hardware? | Nothing: wiring only. |
| What limits the clock speed? | BRAM output → input mux → DSP input (5.49 ns). |
| How would you make it faster? | 8 MACs in parallel (≈ 32 µs), or pipeline the mux. |

---

## 11. Your numbers card
$s_h = 5$, $s_o = 128$, 120 pairs tried, 1,200 calibration images, 96.77 % → 96.80 %, 18 epochs, Adam lr 0.001, batch 128, peak acc 306,102, worst case ±821,550, 25,408 weights, 42 biases, 12,544 pixels.
