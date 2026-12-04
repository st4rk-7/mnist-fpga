"""Accuracy of the exact 8-bit model the FPGA uses (data/weights.hex, data/biases.hex)
on all 10,000 MNIST test images.

Run: python3 python/accuracy.py
"""
from common import load_mnist, pixels_uint7
from draw_ui import load_model
from golden import vectorized_inference

_, _, x_test, y_test = load_mnist()
model = load_model()
_, _, digits = vectorized_inference(pixels_uint7(x_test), model)

print("Network          : 784 inputs -> 32 hidden (ReLU) -> 10 outputs")
print("Weights          : 8-bit signed integers, same .hex files as the FPGA")
print(f"Test images      : {len(y_test):,}")
print(f"Correct          : {int((digits == y_test).sum()):,}")
print(f"Accuracy         : {(digits == y_test).mean() * 100:.2f} %")
