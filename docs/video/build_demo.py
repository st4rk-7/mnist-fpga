"""Builds the final demo video from the team's voice recordings and phone clips.

  python3 docs/video/build_demo.py --audio <voice dir> --clips <phone clip dir> --work <tmp dir>

Output: docs/video/final_demo.mp4 (1920x1080, 30 fps, H.264 + AAC, burned-in subtitles).

What it does:
  * cuts the few stumbles/off-script lines out of the voice recordings (at quiet points),
    trims silence and evens out loudness (-16 LUFS)
  * converts the iPhone HDR (HLG) clips to normal SDR colours
  * lines each clip up with the narration (e.g. the green 7 appears as the button is pressed)
  * renders the cards, terminal shots (real program output) and cursor shots on the diagram
  * adds subtitles, joins everything, fades in/out
"""
import argparse
import json
import math
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
import pointer_video as pv  # noqa: E402

FPS = 30
SR = 48000
W, H = 1920, 1080
LEAD, TAIL = 0.30, 0.45          # silence before / after each narration part
SDR = ("zscale=tin=arib-std-b67:min=bt2020nc:pin=bt2020:rin=tv:t=linear:npl=203,format=gbrpf32le,"
       "zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,"
       "eq=saturation=0.85")
MONO = "/usr/share/fonts/TTF/Hack-Regular.ttf"
MONO_B = "/usr/share/fonts/TTF/Hack-Bold.ttf"


def run(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode != 0:
        raise SystemExit(f"FAILED: {' '.join(map(str, cmd))[:300]}\n{r.stderr[-2000:]}")
    return r


# ----------------------------------------------------------------- audio editing
def load_audio(path):
    raw = subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-i", str(path), "-ac", "1",
                          "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).copy()


def quiet_point(x, t, win):
    """Time of the quietest 10 ms window within +-win of t (so cuts land between words)."""
    hop = int(0.01 * SR)
    a, b = max(0, int((t - win) * SR)), min(len(x) - hop, int((t + win) * SR))
    best, best_t = None, t
    for i in range(a, b, hop // 2):
        e = float(np.sqrt(np.mean(x[i:i + hop] ** 2)))
        if best is None or e < best:
            best, best_t = e, (i + hop / 2) / SR
    return best_t


def speech_bounds(x):
    hop = int(0.02 * SR)
    env = np.array([np.sqrt(np.mean(x[i:i + hop] ** 2)) for i in range(0, len(x) - hop, hop)])
    thr = max(env.max() * 0.05, 10 ** (-45 / 20))
    on = np.nonzero(env > thr)[0]
    return max(0.0, on[0] * 0.02 - 0.12), min(len(x) / SR, (on[-1] + 1) * 0.02 + 0.15)


class Edit:
    """Voice clip with cuts. cuts: (start, end, pause, refine_window) in original seconds."""

    def __init__(self, path, cuts=(), keep=None):
        x = load_audio(path)
        s0, e0 = speech_bounds(x)
        if keep:
            if keep[0] > 0:
                s0 = max(s0, quiet_point(x, keep[0], 0.05))
            if keep[1] < len(x) / SR:
                e0 = min(e0, quiet_point(x, keep[1], 0.05))
        self.whole = x
        removed = [(0.0, s0, 0.0)]
        for a, b, pause, win in cuts:
            removed.append((quiet_point(x, a, win), quiet_point(x, b, win), pause))
        removed.append((e0, len(x) / SR, 0.0))
        removed.sort()
        self.removed = removed
        fade = int(0.012 * SR)
        pieces, pos = [], 0.0
        for a, b, pause in removed:
            if a > pos:
                seg = x[int(pos * SR):int(a * SR)].copy()
                n = min(fade, len(seg) // 2)
                if n:
                    ramp = np.linspace(0, 1, n, dtype=np.float32)
                    seg[:n] *= ramp
                    seg[-n:] *= ramp[::-1]
                pieces.append(seg)
            if pause:
                pieces.append(np.zeros(int(pause * SR), np.float32))
            pos = max(pos, b)
        self.y = np.concatenate(pieces)

    def t(self, orig):
        """Original time -> edited time."""
        out = orig
        for a, b, pause in self.removed:
            if orig >= b:
                out -= (b - a) - pause
            elif orig > a:
                out -= orig - a
        return max(0.0, out)

    @property
    def dur(self):
        return len(self.y) / SR


def loudness(y, work):
    p = work / "_l.wav"
    write_wav(p, y)
    log = run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(p), "-af", "ebur128", "-f", "null", "-"]).stderr
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", log)[-1])


def write_wav(p, y):
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-",
                    str(p)], input=y.astype(np.float32).tobytes(), check=True)


# ----------------------------------------------------------------- video shots
def frames(sec):
    return max(1, round(sec * FPS))


def enc(out):
    return ["-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "14", "-pix_fmt", "yuv420p",
            "-r", str(FPS), str(out)]


def clip_shot(src, start, n, out, freeze_before=0.0):
    """n frames of a phone clip from `start`, HDR->SDR, last frame held if the clip runs out."""
    vf = f"{SDR},fps={FPS},scale={W}:{H},setsar=1,tpad=stop_mode=clone:stop_duration=30"
    if freeze_before > 0:
        vf += f",tpad=start_mode=clone:start_duration={freeze_before:.3f}"
    run(["ffmpeg", "-y", "-hide_banner", "-ss", f"{start:.3f}", "-i", str(src), "-vf", vf,
         "-frames:v", str(n)] + enc(out))


def grab_frame(src, t, out):
    run(["ffmpeg", "-y", "-hide_banner", "-ss", f"{t:.3f}", "-i", str(src), "-frames:v", "1",
         "-vf", f"{SDR},scale={W}:{H}", str(out)])


def still_shot(png, n, out, zoom=None):
    """A still for n frames. zoom=(cx, cy, Z): slow eased push-in towards (cx, cy) in 1920x1080 coords."""
    if not zoom:
        run(["ffmpeg", "-y", "-hide_banner", "-loop", "1", "-framerate", str(FPS), "-i", str(png),
             "-vf", f"scale={W}:{H},setsar=1,format=yuv420p", "-frames:v", str(n)] + enc(out))
        return
    cx, cy, z = zoom[0] * 2, zoom[1] * 2, zoom[2]
    p = f"(1-cos(PI*on/{max(1, n - 1)}))/2"
    zz = f"(1+({z}-1)*{p})"
    x = f"clip(({cx})*{p}+(iw/2)*(1-{p})-iw/{zz}/2,0,iw-iw/{zz})"
    y = f"clip(({cy})*{p}+(ih/2)*(1-{p})-ih/{zz}/2,0,ih-ih/{zz})"
    run(["ffmpeg", "-y", "-hide_banner", "-loop", "1", "-framerate", str(FPS), "-i", str(png), "-vf",
         f"scale={2 * W}:{2 * H},zoompan=z='{zz}':x='{x}':y='{y}':d=1:s={W}x{H}:fps={FPS},setsar=1,format=yuv420p",
         "-frames:v", str(n)] + enc(out))


def pipe_frames(out, n, frame_at):
    ff = subprocess.Popen(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "rawvideo",
                           "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-"] + enc(out),
                          stdin=subprocess.PIPE)
    last_key, last_bytes = None, None
    for i in range(n):
        key, make = frame_at(i / FPS)
        if key != last_key:
            last_bytes, last_key = make().tobytes(), key
        ff.stdin.write(last_bytes)
    ff.stdin.close()
    if ff.wait():
        raise SystemExit("ffmpeg pipe failed")


# ----------------------------------------------------------------- generated visuals
BG, PANEL, LINE, TEXT, MUTED, GREEN, AMBER = "#0e1014", "#161920", "#262a34", "#e7e9ee", "#8b92a1", "#2fd07a", "#f5a524"


def terminal_video(out, n, title, script, size=30):
    """script: list of (time, kind, text, colour). kind: 'type' (prompt + typed command) or 'line'."""
    f = ImageFont.truetype(MONO, size)
    fb = ImageFont.truetype(MONO_B, size)
    ft = ImageFont.truetype(MONO, 22)
    lh, x0, y0 = int(size * 1.4), 130, 140

    def render(t):
        im = Image.new("RGB", (W, H), BG)
        d = ImageDraw.Draw(im)
        d.rounded_rectangle([90, 60, W - 90, 900], 16, fill=PANEL, outline=LINE, width=2)
        for i, c in enumerate(("#ef5a5a", "#f5a524", "#2fd07a")):
            d.ellipse([118 + i * 30, 84, 134 + i * 30, 100], fill=c)
        d.text((W // 2, 92), title, font=ft, fill=MUTED, anchor="mm")
        y = y0
        for t0, kind, text, colour in script:
            if t < t0:
                break
            if kind == "type":
                shown = text[:int((t - t0) * 32)]          # 32 characters per second
                d.text((x0, y), "$ ", font=fb, fill=GREEN)
                pw = f.getlength("$ ")
                d.text((x0 + pw, y), shown, font=f, fill=TEXT)
                if len(shown) < len(text) or int(t * 2) % 2 == 0:
                    cw = f.getlength(shown)
                    d.rectangle([x0 + pw + cw + 2, y + 3, x0 + pw + cw + size * 0.55, y + size + 2], fill=MUTED)
            else:
                d.text((x0, y), text, font=fb if colour else f, fill=colour or TEXT)
            y += lh
        return im

    def frame_at(t):
        key = tuple(min(len(s[2]), int((t - s[0]) * 32)) if s[1] == "type" and t >= s[0] else int(t >= s[0])
                    for s in script) + (int(t * 2) % 2,)
        return key, lambda: render(t)

    pipe_frames(out, n, frame_at)


def html_png(html, out, work):
    (work / "_card.html").write_text(html)
    run([sys.executable, "-c", f"import weasyprint; weasyprint.HTML({str(work / '_card.html')!r})"
         f".write_pdf({str(work / '_card.pdf')!r})"])
    run(["pdftoppm", "-r", "96", "-png", "-singlefile", str(work / "_card.pdf"), str(out.with_suffix(""))])


CARD_CSS = """@page { size: 1920px 1080px; margin: 0; }
body { margin: 0; width: 1920px; height: 1080px; background: #11121c; color: #e7e9ee; font-family: Inter, sans-serif; position: relative; }
.bar { width: 110px; height: 10px; background: #2fd07a; margin-bottom: 40px; }"""


def title_card(out, work):
    html_png(f"""<!doctype html><html><head><meta charset="utf-8"><style>{CARD_CSS}
.wrap {{ position: absolute; left: 160px; top: 200px; right: 160px; }}
h1 {{ font: 700 104px/1.05 "Inter Display", Inter; letter-spacing: -0.025em; margin: 0 0 36px; }}
.sub {{ font-size: 40px; color: #8b92a1; max-width: 1080px; line-height: 1.4; }} .sub b {{ color: #f5a524; font-weight: 600; }}
.meta {{ margin-top: 56px; font-size: 32px; color: #8b92a1; line-height: 1.5; }} .meta b {{ color: #e7e9ee; font-weight: 600; }}
.dig {{ position: absolute; right: 180px; top: 230px; width: 250px; height: 350px; }}
</style></head><body><div class="wrap"><div class="bar"></div>
<h1>Handwritten digit<br>recognition on an FPGA</h1>
<div class="sub">A <b>784 → 32 → 10</b> neural network in Verilog, running on the Nexys A7-100T</div>
<div class="meta"><b>Group 15</b> · EC5202 Digital System Design with HDL</div></div>
<svg class="dig" viewBox="0 0 160 224"><g fill="#262a38"><rect x="24" y="0" width="112" height="24"/><rect x="136" y="24" width="24" height="88"/><rect x="136" y="112" width="24" height="88"/><rect x="24" y="200" width="112" height="24"/><rect x="0" y="112" width="24" height="88"/><rect x="0" y="24" width="24" height="88"/><rect x="24" y="100" width="112" height="24"/></g>
<g fill="#2fd07a"><rect x="24" y="0" width="112" height="24"/><rect x="136" y="24" width="24" height="88"/><rect x="136" y="112" width="24" height="88"/></g></svg>
</body></html>""", out, work)


def results_card(out, work):
    html_png(f"""<!doctype html><html><head><meta charset="utf-8"><style>{CARD_CSS}
.wrap {{ position: absolute; left: 160px; top: 90px; right: 160px; }}
h1 {{ font: 700 72px/1.1 "Inter Display", Inter; letter-spacing: -0.02em; margin: 0 0 48px; }}
.grid {{ display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 44px 72px; }}
.n {{ font: 700 80px/1 "Inter Display", Inter; letter-spacing: -0.02em; }} .n.g {{ color: #2fd07a; }} .n.a {{ color: #f5a524; }}
.l {{ font-size: 28px; color: #8b92a1; margin-top: 12px; line-height: 1.35; }}
.team {{ margin-top: 56px; display: flex; gap: 56px; font-size: 26px; color: #8b92a1; }} .team b {{ display: block; color: #e7e9ee; font-weight: 600; font-size: 28px; margin-bottom: 4px; }}
</style></head><body><div class="wrap"><div class="bar"></div><h1>Results</h1>
<div class="grid">
<div><div class="n g">96.8 %</div><div class="l">accuracy of the 8-bit model<br>on 10,000 MNIST test images</div></div>
<div><div class="n g">16 / 16</div><div class="l">images identical to Python<br>in simulation and on the board</div></div>
<div><div class="n a">0.25 ms</div><div class="l">per digit<br>at 100 MHz (timing met)</div></div>
<div><div class="n">1 %</div><div class="l">of the chip's logic<br>603 LUTs · 1 DSP</div></div>
<div><div class="n">10 %</div><div class="l">of block RAM<br>25,408 weights in 13.5 BRAMs</div></div>
<div><div class="n a">Live</div><div class="l">digits drawn on a laptop,<br>recognised by the FPGA</div></div></div>
<div class="team"><div><b>Python</b>model &amp; quantization</div><div><b>Control</b>FSM &amp; memories</div><div><b>Compute</b>MAC, ReLU, argmax</div><div><b>Board</b>board, VGA &amp; UART</div></div>
</div></body></html>""", out, work)


def block_diagram(out, work):
    """Same diagram as docs/video/block_diagram.png, legend moved up so subtitles never cover it."""
    svg = (HERE / "block_diagram.svg").read_text()
    html_png(f"""<!doctype html><html><head><meta charset="utf-8"><style>@page {{ size: 1920px 1080px; margin: 0; }}
body {{ margin: 0; width: 1920px; height: 1080px; background: #11121c; }} text {{ font-family: Inter, sans-serif; }}</style></head>
<body>{svg}</body></html>""", out, work)


def pointer_shot(out, n, scene, starts):
    base = Image.open(HERE / "block_diagram.png").convert("RGB")
    sentences = pv.SCENES[scene][1]
    keys = pv.schedule(sentences, starts, n / FPS)

    def frame_at(t):
        x, y, since = pv.cursor_at(keys, t)
        key = (round(x, 1), round(y, 1), min(round(since, 2), 9))

        def make():
            im = base.copy()
            pv.draw_cursor(im, x, y, since)
            return im
        return key, make

    pipe_frames(out, n, frame_at)


def app_shot(out, n, work, draw_start=0.8, draw_end=3.0):
    """The real drawing app (Python-model mode): a 3 is drawn, the network lights up."""
    sys.path.insert(0, str(ROOT / "python"))
    import tkinter as tk
    import draw_ui
    root = tk.Tk()
    app = draw_ui.App(root, draw_ui.load_model())
    app.ser = None
    root.geometry("1600x900+40+40")

    class E:
        def __init__(s, x, y):
            s.x, s.y = x, y

    pts = []
    for cy, rx, ry in ((95, 60, 48), (200, 66, 55)):
        for deg in range(0, 181, 6):
            a = math.radians(deg - 90)
            pts.append((150 + rx * math.cos(a), cy + ry * math.sin(a)))
    shots = []

    def grab(tag):
        root.update()
        root.update_idletasks()
        f = root.wm_frame()
        wid = int(f, 16) if f else root.winfo_id()
        p = work / f"app_{len(shots):03d}.png"
        subprocess.run(["import", "-window", hex(wid), str(p)], check=True)
        shots.append(p)

    root.update()
    root.after(800, lambda: None)
    for _ in range(10):
        root.update()
    import time
    time.sleep(0.8)
    grab("empty")
    for i, p in enumerate(pts):
        app.stroke(E(*p))
        if i % 2 == 1:
            grab("draw")
    app.release(None)
    time.sleep(0.3)
    grab("result")
    root.destroy()

    k = len(shots)
    times = [0.0] + [draw_start + (draw_end - draw_start) * i / (k - 2) for i in range(k - 1)]
    imgs = [Image.open(p).convert("RGB") for p in shots]
    canvas = []
    for im in imgs:
        s = min(W / im.width, H / im.height)
        im = im.resize((int(im.width * s), int(im.height * s)), Image.Resampling.LANCZOS)
        c = Image.new("RGB", (W, H), BG)
        c.paste(im, ((W - im.width) // 2, (H - im.height) // 2))
        canvas.append(c)

    def frame_at(t):
        idx = max(i for i, t0 in enumerate(times) if t >= t0)
        return idx, lambda: canvas[idx]

    pipe_frames(out, n, frame_at)


# ----------------------------------------------------------------- subtitles
def ass_time(t):
    t = max(0.0, t)
    return f"{int(t // 3600)}:{int(t % 3600 // 60):02d}:{t % 60:05.2f}"


def write_ass(path, cues):
    head = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {W}
PlayResY: {H}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,Inter,44,&H00FFFFFF,&H00FFFFFF,&H50000000,&H50000000,0,0,0,0,100,100,0,0,3,12,0,2,240,240,48,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    lines = [f"Dialogue: 0,{ass_time(a)},{ass_time(b)},Sub,,0,0,0,,{'{\\an8}' if top else ''}{txt}"
             for a, b, txt, top in cues]
    path.write_text(head + "\n".join(lines) + "\n")


# ----------------------------------------------------------------- the edit
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--audio", required=True)
    ap.add_argument("--clips", required=True)
    ap.add_argument("--work", required=True)
    ap.add_argument("--out", default=str(HERE / "final_demo.mp4"))
    args = ap.parse_args()
    A, C, work = Path(args.audio), Path(args.clips), Path(args.work)
    work.mkdir(parents=True, exist_ok=True)
    clip = lambda name: C / f"{name}.MOV"  # noqa: E731

    # Voice clips. Cuts are (start, end, pause to leave, search window), in original seconds.
    voice = {
        "s1": Edit(A / "fpga scene1.mp3", cuts=[(14.40, 15.30, 0.0, 0.06)]),            # "something like that"
        "s21": Edit(A / "fpga scene2.1.mp3", cuts=[(9.55, 12.78, 0.35, 0.06)]),          # "for one digit as per one per one digit"
        "s22": Edit(A / "fpga scene 2.2.mp3"),
        "s3": Edit(A / "fpga scene3.mp3", cuts=[(15.85, 18.42, 0.0, 0.12),               # "So what do you mean, what is this block RAM?"
                                                (35.50, 38.47, 0.0, 0.03)]),             # "the score 10. I mean"
        "s41": Edit(A / "fpga scene4.1.mp3"),
        "s42": Edit(A / "fpga scene4.2.mp3"),
        "s5a1": Edit(A / "fpga scene5.a.1.mp3"),
        "s5a2": Edit(A / "fpga scene5.a.2.mp3"),
        "s5a3": Edit(A / "fpga scene5 a.3.mp3", keep=(0, 12.10)),                        # ends before "so that's why..."
        "s5a4": Edit(A / "fpga scene5 a.4.mp3"),
        "s5a5": Edit(A / "fpga scene5 a.5.mp3"),
        "s5a6a": Edit(A / "fpga scene5 a.6.mp3", keep=(0, 0.58)),                        # "seven"
        "s5a6b": Edit(A / "fpga scene5 a.6.mp3", keep=(0.56, 9)),                        # "and zero"
        "s6": Edit(A / "scene6.mp3", cuts=[(26.70, 28.18, 0.45, 0.03)]),                 # "and that's all"
    }
    for k, e in voice.items():                       # even loudness: every voice clip at -16 LUFS
        ref = e.whole if e.dur < 2.0 else e.y        # too short to measure: use the whole recording
        g = 10 ** ((-16 - loudness(ref, work)) / 20)
        e.y = np.clip(e.y * g, -0.89, 0.89)

    timeline, audio_events, cues = [], [], []    # shots [kind, start, end, kw], (time, samples), subtitles
    t_now = 0.0
    st = 0.0                                     # where the next shot starts

    def part(key, dur_extra=0.0):
        assert abs(st - t_now) < 1e-6, (st, t_now)
        """Start a narration part; returns (part start, function orig->part time, part length)."""
        e = voice[key]
        start = t_now
        audio_events.append((start + LEAD, e.y))
        return start, (lambda o: LEAD + e.t(o)), LEAD + e.dur + TAIL + dur_extra

    def add_cues(start, T, items, top=False):
        for i, (o0, o1, text) in enumerate(items):
            a = start + T(o0)
            b = start + T(o1) + 0.35
            if i + 1 < len(items):
                b = min(b, start + T(items[i + 1][0]) - 0.05)
            cues.append((a, max(b, a + 1.0), text, top))

    def shot(kind, length, **kw):
        nonlocal st
        if length <= 0:
            raise SystemExit(f"shot {kind} has length {length:.2f}")
        timeline.append([kind, st, st + length, kw])
        st += length

    def gap(sec):                                # a short pause after a scene: hold its last shot
        nonlocal t_now, st
        timeline[-1][2] += sec
        st += sec
        t_now += sec

    # ---- Scene 1: intro ----
    start, T, L = part("s1")
    c = [(0.00, 5.26, "We are Group 15. Our project is a handwritten digit recogniser on an FPGA."),
         (5.52, 11.94, "A neural network reads a 28 × 28 image and decides which digit,"),
         (12.52, 14.38, "from 0 to 9, it shows."),
         (15.52, 21.54, "It runs on the Nexys A7 board, written in Verilog and checked against a Python model.")]
    add_cues(start, T, c)
    t1, t2 = T(5.52) - 0.1, T(15.52) - 0.1
    shot("title", t1)
    shot("clip", t2 - t1, src="IMG_3430", at=3.0)
    shot("clip", L - t2, src="IMG_3436", at=10.3)       # board showing a correct yellow 0
    t_now += L

    # ---- Scene 2: the model ----
    start, T, L = part("s21")
    add_cues(start, T, [(0.00, 6.00, "When it comes to the model: the network has 784 inputs, one per pixel,"),
                        (6.90, 9.52, "32 hidden neurons and 10 outputs."),
                        (12.80, 16.82, "We trained it in Python on the MNIST dataset.")])
    shot("app", L)
    t_now += L

    start, T, L = part("s22")
    add_cues(start, T, [(0.00, 6.22, "Then we converted every weight to an 8-bit integer, because integer maths is small and fast in hardware."),
                        (6.76, 14.04, "The 8-bit model is still 96.8% correct on the 10,000 MNIST test images."),
                        (14.98, 21.60, "Python also exports the weights and test images as hex files, and computes the correct answer for each image."),
                        (21.60, 26.12, "The hardware must match these answers exactly.")])
    acc = ["Network          : 784 inputs -> 32 hidden (ReLU) -> 10 outputs",
           "Weights          : 8-bit signed integers, same .hex files as the FPGA",
           "Test images      : 10,000", "Correct          : 9,680"]
    t_hex = T(14.98)
    hexes = ["    42 data/biases.hex", "    16 data/exp_digit.hex", "   512 data/exp_hidden.hex",
             "   160 data/exp_scores.hex", " 12544 data/images.hex", "    16 data/labels.hex",
             " 25408 data/weights.hex"]
    script = [(0.4, "type", "python3 python/accuracy.py", None)] + \
             [(2.0 + 0.25 * i, "line", s, None) for i, s in enumerate(acc)] + \
             [(T(6.76) - 0.2, "line", "Accuracy         : 96.80 %", GREEN), (t_hex, "line", "", None),
              (t_hex + 0.1, "type", "wc -l data/*.hex", None)] + \
             [(t_hex + 0.9 + 0.12 * i, "line", s, None) for i, s in enumerate(hexes)]
    shot("term", L, title="python/accuracy.py — real output", script=script)
    t_now += L
    gap(0.3)

    # ---- Scene 3: control and memory ----
    start, T, L = part("s3")
    c3 = [(0.00, 3.28, "The controller is a finite state machine with 8 states."),
          (3.68, 8.42, "It reads 1 pixel and 1 weight from block RAM every clock cycle."),
          (8.68, 15.52, "There are 25,408 weights and 42 biases, all stored in block RAM."),
          (18.54, 21.88, "Block RAM gives its data 1 clock after the address,"),
          (22.60, 27.62, "so the controller delays its control signals by 1 cycle to stay in line."),
          (28.34, 32.36, "After layer 1, the 32 hidden values go into a small buffer."),
          (32.98, 38.98, "Layer 2 reads them back to make 10 scores.")]
    add_cues(start, T, c3)
    shot("pointer", L, scene="scene3", starts=[T(c3[i][0]) for i in (0, 1, 2, 3, 5)])
    t_now += L
    gap(0.3)

    # ---- Scene 4: compute + simulation ----
    start, T, L = part("s41")
    c4 = [(0.00, 2.40, "The maths happens in 3 modules."),
          (2.96, 7.96, "The MAC multiplies a pixel by a weight and adds it to the running total,"),
          (8.42, 11.50, "so Vivado puts it into 1 DSP slice."),
          (11.96, 19.86, "ReLU-clip turns negative totals to 0 and scales the result back to 8 bits,"),
          (20.26, 26.46, "and the other module, argmax, picks the biggest of the 10 scores. That is the answer.")]
    add_cues(start, T, c4)
    shot("pointer", L, scene="scene4", starts=[T(c4[i][0]) for i in (0, 1, 3, 4)])
    t_now += L

    start, T, L = part("s42")
    add_cues(start, T, [(0.00, 2.78, "Before using the board, we simulated the whole design."),
                        (3.26, 8.16, "All 16 test images give exactly the same answer as the Python model.")])
    run(["iverilog", "-g2005", "-o", str(work / "sim"), "tb/tb_top.v"] + sorted(str(q.relative_to(ROOT)) for q in (ROOT / "rtl").glob("*.v")), cwd=ROOT)
    sim = run(["vvp", str(work / "sim")], cwd=ROOT).stdout.splitlines()
    assert any("ALL 16 IMAGES PASSED" in x for x in sim), "simulation did not pass"
    sim = [x for x in sim if x.strip()]
    sim = [s for s in sim if not s.startswith("tb/")]
    script = [(0.3, "type", "iverilog -g2005 -o build/sim tb/tb_top.v rtl/*.v && vvp build/sim", None)]
    script += [(2.4 + 0.07 * i, "line", s, GREEN if "PASSED" in s else None) for i, s in enumerate(sim)]
    shot("term", L, title="Icarus Verilog — full-system testbench tb_top.v", script=script, size=25)
    t_now += L
    gap(0.3)

    # ---- Scene 5A: stored images ----
    start, T, L = part("s5a1")
    add_cues(start, T, [(0.90, 3.74, "The design meets timing at 100 MHz."),
                        (3.74, 6.10, "The monitor is driven by the FPGA itself."),
                        (6.10, 9.44, "On the left it shows the input image,"),
                        (9.44, 11.84, "on the right you can see the predicted digit,"),
                        (11.84, 14.70, "and at the bottom you can see the 32 hidden neurons.")])
    tr = T(3.74) - 0.05
    rpt = [(0.1, "line", "Clock        Period(ns)   Frequency(MHz)", MUTED),
           (0.1, "line", "sys_clk_pin  10.000       100.000", None),
           (0.1, "line", "", None),
           (0.1, "line", "Clock        WNS(ns)   TNS(ns)   Failing endpoints", MUTED),
           (0.1, "line", "sys_clk_pin  0.708     0.000     0", None),
           (0.1, "line", "", None),
           (0.6, "line", "All user specified timing constraints are met.", GREEN)]
    shot("term", tr, title="Vivado post-route timing report — build/vivado/post_route_timing.rpt", script=rpt)
    shot("clip", L - tr, src="IMG_3430", at=13.0)
    t_now += L

    start, T, L = part("s5a2")
    add_cues(start, T, [(0.00, 3.40, "The four switches choose one of the 16 stored test images."),
                        (3.84, 7.22, "This is image 7. I press the centre button."),
                        (7.76, 11.32, "The answer is ready in about a quarter of a millisecond."),
                        (11.32, 12.86, "Green means correct."),
                        (13.40, 19.76, "The display shows T7, the true digit, and P7, the prediction.")], top=True)
    # IMG_3423: 7 appears at 4.0 s, green at 5.25 s. Hold the frame before the button press so
    # green lands just after "...the centre button."
    seven_at, green_at = T(3.84) + 0.1, T(7.22) + 0.05
    a0 = 4.0 - seven_at                              # clip time at part start
    pre = max(0.0, -a0)
    shot("clip", 5.0 - max(a0, 0) + pre, src="IMG_3423", at=max(a0, 0), freeze_before=pre)
    used = 5.0 - a0
    hold = green_at - 0.25 - used
    shot("hold", hold, src="IMG_3423", at=5.0)
    shot("clip", 9.30 - 5.0, src="IMG_3423", at=5.0)
    rest = L - (used + hold + 4.30)
    shot("zoom", rest, src="IMG_3423", at=9.2, zoom=(720, 900, 1.9))   # board 7-segment display
    t_now += L

    start, T, L = part("s5a3")
    add_cues(start, T, [(0.00, 5.86, "The image shows a 5, but the network says 6, so it is shown in red."),
                        (5.86, 8.00, "Our Python model also says 6."),
                        (8.00, 12.02, "The hardware copies the trained model exactly, including its mistakes.")])
    n = 10.0 - 1.4                                   # start as the 5 appears; red 6 lands on "network says 6"
    shot("clip", min(n, L), src="IMG_3433", at=1.4)
    if L > n:
        shot("zoom", L - n, src="IMG_3433", at=9.9, zoom=(960, 330, 1.3))
    t_now += L
    gap(0.3)

    # ---- Scene 5B: live drawing ----
    start, T, L = part("s5a4")
    add_cues(start, T, [(0.00, 2.68, "Now we draw our own digit on the laptop."),
                        (3.28, 5.62, "It is sent to the FPGA over the USB cable.")])
    shot("clip", L, src="IMG_3434", at=0.0)
    t_now += L

    start, T, L = part("s5a5")
    add_cues(start, T, [(0.00, 6.48, "The FPGA receives the 784 pixels, runs the network and draws the result on the monitor."),
                        (7.26, 9.76, "The bars at the bottom are the 32 hidden neurons."),
                        (10.62, 13.14, "Different digits light up different neurons."),
                        (13.46, 19.28, "The FPGA also sends the neuron values back, and the laptop checks them against Python."),
                        (19.98, 20.24, "They match.")])
    s = 8.0 - (T(6.0) + 0.05)                        # yellow 3 appears at 8.0 s in IMG_3435
    first = 15.45 - s
    shot("clip", first, src="IMG_3435", at=s)
    shot("zoom", L - first, src="IMG_3435", at=9.5, zoom=(435, 520, 1.9))
    t_now += L

    # "Seven ... and zero": each word placed where the FPGA shows that digit in IMG_3436
    seg_start = t_now
    clip_from, L6 = 0.5, 9.8
    ea, eb = voice["s5a6a"], voice["s5a6b"]
    pa, pb = (3.0 - clip_from) + 0.15, (8.5 - clip_from) - 0.30
    audio_events.append((seg_start + pa, ea.y))
    audio_events.append((seg_start + pb, eb.y))
    cues.append((seg_start + pa, seg_start + pa + 1.2, "Seven…", False))
    cues.append((seg_start + pb, seg_start + pb + 1.4, "…and zero.", False))
    shot("clip", L6, src="IMG_3436", at=clip_from)
    t_now += L6
    gap(0.3)

    # ---- Scene 6: results ----
    start, T, L = part("s6", dur_extra=0.8)
    add_cues(start, T, [(0.00, 7.60, "Our accelerator recognises digits with 96.8% accuracy and matches the Python model on every test image."),
                        (7.82, 12.28, "It runs at 100 MHz using about 1% of the chip's logic,"),
                        (12.92, 15.58, "and recognises digits drawn live on a laptop."),
                        (16.78, 21.48, "Python did the model; Control, the state machine and the memories;"),
                        (21.48, 26.77, "Compute, the maths blocks; and Board, the board, VGA and UART."),
                        (28.21, 28.65, "Thank you.")])
    shot("results", L)
    t_now += L

    assert abs(st - t_now) < 1e-6, (st, t_now)
    total_frames = round(t_now * FPS)
    print(f"timeline {t_now:.2f} s")

    # ---------------- render shots
    title_card(work / "title.png", work)
    results_card(work / "results.png", work)
    block_diagram(HERE / "block_diagram.png", work)
    paths = []
    for i, (kind, s0, s1, kw) in enumerate(timeline):
        n = round(s1 * FPS) - round(s0 * FPS)
        out = work / f"shot_{i:02d}_{kind}.mp4"
        if kind == "title":
            still_shot(work / "title.png", n, out)
        elif kind == "results":
            still_shot(work / "results.png", n, out)
        elif kind == "clip":
            clip_shot(clip(kw["src"]), kw["at"], n, out, kw.get("freeze_before", 0.0))
        elif kind in ("hold", "zoom"):
            png = work / f"frame_{i:02d}.png"
            grab_frame(clip(kw["src"]), kw["at"], png)
            still_shot(png, n, out, kw.get("zoom"))
        elif kind == "term":
            terminal_video(out, n, kw["title"], kw["script"], kw.get("size", 30))
        elif kind == "pointer":
            pointer_shot(out, n, kw["scene"], kw["starts"])
        elif kind == "app":
            app_shot(out, n, work)
        paths.append(out)
        print(f"  shot {i:2d} {kind:8s} {n / FPS:6.2f} s")

    # ---------------- join video, build audio, subtitles, final encode
    (work / "list.txt").write_text("".join(f"file '{p}'\n" for p in paths))
    run(["ffmpeg", "-y", "-hide_banner", "-f", "concat", "-safe", "0", "-i", str(work / "list.txt"),
         "-c", "copy", str(work / "video.mp4")])
    vid_frames = int(run(["ffprobe", "-v", "error", "-count_packets", "-select_streams", "v:0",
                          "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0",
                          str(work / "video.mp4")]).stdout.strip())
    total = vid_frames / FPS
    track = np.zeros(int(total * SR) + SR, np.float32)
    for t0, y in audio_events:
        i = int(t0 * SR)
        track[i:i + len(y)] += y[:len(track) - i]
    track = track[:int(total * SR)]
    write_wav(work / "voice.wav", track)
    write_ass(work / "subs.ass", cues)
    json.dump([(a, b, t) for a, b, t, _ in cues], open(work / "cues.json", "w"), indent=1)

    fade_out = total - 1.0
    run(["ffmpeg", "-y", "-hide_banner", "-i", str(work / "video.mp4"), "-i", str(work / "voice.wav"),
         "-filter_complex",
         f"[0:v]subtitles={work / 'subs.ass'}:fontsdir=/usr/share/fonts/inter,"
         f"fade=t=in:st=0:d=0.5,fade=t=out:st={fade_out:.2f}:d=1.0,format=yuv420p[v];"
         f"[1:a]alimiter=limit=0.89:level=disabled,afade=t=out:st={fade_out:.2f}:d=1.0,"
         f"aformat=channel_layouts=stereo,aresample=48000[a]",
         "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "slow", "-crf", "20",
         "-profile:v", "high", "-pix_fmt", "yuv420p", "-color_primaries", "bt709", "-color_trc", "bt709",
         "-colorspace", "bt709", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
         "-shortest", args.out])
    print(f"Wrote {args.out}  ({total:.1f} s, {total_frames} planned frames)")


if __name__ == "__main__":
    main()
