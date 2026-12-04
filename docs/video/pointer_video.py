"""Static image + recorded voice + a drawn cursor that points at each block as it is mentioned.

The cursor moves at the start of each spoken sentence. Sentence starts are found
from the pauses in the audio (the N-1 longest pauses for N sentences), so the
cursor stays in sync whatever your speaking speed. Without --audio, it makes a
silent preview using estimated timing (130 words per minute).

  python3 docs/video/pointer_video.py scene3                          # silent preview
  python3 docs/video/pointer_video.py scene3 --audio scene3_voice.m4a # final clip

Output: docs/video/<scene>.mp4  (1920x1080, 30 fps)
"""
import argparse
import re
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
FPS = 30
MOVE = 0.6          # seconds the cursor takes to travel to a target
LEAD = 0.15         # start moving this long before the sentence starts

# Coordinates are pixels on the 1920x1080 image.
CTRL, IMG, WTS, BIAS = (960, 225), (260, 430), (910, 810), (1230, 810)
DASH, HBUF, L2 = (930, 350), (1630, 505), (1010, 612)
MAC, RELU, ARGMAX = (930, 505), (1270, 505), (1270, 690)

# One entry per spoken sentence: (sentence text, [targets during that sentence]).
SCENES = {
    "scene3": ("block_diagram.png", [
        ("The controller is a finite state machine with eight states.", [CTRL]),
        ("It reads one pixel and one weight from block RAM every clock cycle.", [IMG, WTS]),
        ("There are 25,408 weights and 42 biases, all stored in block RAM.", [WTS, BIAS]),
        ("Block RAM gives its data one clock after the address, so the controller "
         "delays its control signals by one cycle to stay in line.", [DASH]),
        ("After layer one, the 32 hidden values go into a small buffer. "
         "Layer two reads them back to make the 10 scores.", [HBUF, L2]),
    ]),
    "scene4": ("block_diagram.png", [
        ("The maths happens in three modules.", [MAC]),
        ("The MAC multiplies a pixel by a weight and adds it to a running total. "
         "Vivado puts it into one DSP slice.", [MAC]),
        ("ReLU-clip turns negative totals to zero and scales the result back to 8 bits.", [RELU]),
        ("Argmax picks the biggest of the 10 scores. That is the answer.", [ARGMAX]),
    ]),
}


def estimate_starts(sentences):
    starts, t = [], 0.5
    for text, _ in sentences:
        starts.append(t)
        t += len(text.split()) / 130 * 60 + 0.5
    return starts, t + 0.5


def audio_starts(audio, n):
    """Sentence start times from the n-1 longest pauses in the recording."""
    log = subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", str(audio), "-af",
         "silencedetect=noise=-35dB:d=0.25", "-f", "null", "-"],
        capture_output=True, text=True).stderr
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", log)
    if not m:
        raise SystemExit(f"Could not read audio file {audio}")
    dur = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))
    starts_s = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", log)]
    ends_s = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", log)]
    pauses = list(zip(starts_s, ends_s))
    speech_begin = pauses[0][1] if pauses and pauses[0][0] < 0.05 else 0.0
    inner = [p for p in pauses if p[0] > speech_begin + 0.5 and p[1] < dur - 0.3]
    if len(inner) < n - 1:
        raise SystemExit(f"Found only {len(inner)} pauses for {n} sentences. "
                         "Leave a short pause (half a second) between sentences and record again.")
    longest = sorted(sorted(inner, key=lambda p: p[1] - p[0], reverse=True)[:n - 1])
    return [speech_begin] + [p[1] for p in longest], dur


def schedule(sentences, starts, end):
    """List of (time, target) keyframes: targets spread across each sentence."""
    keys = []
    for i, (_, targets) in enumerate(sentences):
        s, e = starts[i], (starts[i + 1] if i + 1 < len(sentences) else end)
        for j, tgt in enumerate(targets):
            keys.append((max(0.0, s + (e - s) * j / len(targets) - LEAD), tgt))
    return keys


def cursor_at(keys, t, home=(1800, 1000)):
    pos, prev_t, prev = home, 0.0, home
    for kt, tgt in keys:
        if t < kt:
            break
        prev_t, prev, pos = kt, pos, tgt
    u = min(1.0, (t - prev_t) / MOVE)
    u = 1 - (1 - u) ** 3                       # ease-out
    x = prev[0] + (pos[0] - prev[0]) * u
    y = prev[1] + (pos[1] - prev[1]) * u
    return x, y, (t - prev_t)


def draw_cursor(img, x, y, since_arrival):
    d = ImageDraw.Draw(img, "RGBA")
    a = since_arrival - MOVE                    # ring pulse once the cursor arrives
    if 0 <= a < 0.6:
        r = 18 + 50 * a
        d.ellipse([x - r, y - r, x + r, y + r], outline=(245, 165, 36, int(255 * (1 - a / 0.6))), width=4)
    s = 1.6
    arrow = [(0, 0), (0, 24), (6, 18), (10, 28), (14, 26), (10, 17), (18, 17)]
    pts = [(x + px * s, y + py * s) for px, py in arrow]
    d.polygon([(px + 2, py + 3) for px, py in pts], fill=(0, 0, 0, 90))   # soft shadow
    d.polygon(pts, fill=(255, 255, 255, 255), outline=(0, 0, 0, 255))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scene", choices=SCENES)
    ap.add_argument("--audio")
    args = ap.parse_args()

    image_name, sentences = SCENES[args.scene]
    base = Image.open(HERE / image_name).convert("RGB")
    if args.audio:
        starts, end = audio_starts(args.audio, len(sentences))
    else:
        starts, end = estimate_starts(sentences)
    keys = schedule(sentences, starts, end)
    for i, s in enumerate(starts):
        print(f"sentence {i + 1} starts at {s:5.2f} s: {sentences[i][0][:50]}...")

    out = HERE / f"{args.scene}.mp4"
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
           "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{base.width}x{base.height}",
           "-r", str(FPS), "-i", "-"]
    if args.audio:
        cmd += ["-i", args.audio, "-c:a", "aac", "-b:a", "160k", "-shortest"]
    cmd += ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", str(out)]
    ff = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for f in range(int(end * FPS)):
        frame = base.copy()
        draw_cursor(frame, *cursor_at(keys, f / FPS))
        ff.stdin.write(frame.tobytes())
    ff.stdin.close()
    if ff.wait() != 0:
        raise SystemExit("ffmpeg failed")
    print(f"Wrote {out.relative_to(HERE.parents[1])}  ({end:.1f} s)")


if __name__ == "__main__":
    main()
