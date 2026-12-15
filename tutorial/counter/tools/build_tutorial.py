"""build_tutorial.py - make tutorial/counter/tutorial.html (the debounced-counter tutorial).

It fills the markers in body.html with real data:
  <!--FILE btn_counter.v-->  your current btn_counter.v
  <!--SIMOUT-->              media/sim_output.txt   (from tools/make_media.js)
  <!--VIVADO-->              numbers read from out/*.rpt (from build.tcl / Vivado)
  <!--SHOT n-->              screenshots/shotN.png or .jpg, else a "capture this" box
  <!--BOARD VIDEO-->         media/btn_counter_board.mp4 if present

Steps:
  1. node tutorial/counter/tools/make_media.js   (simulation output, figures, sim video)
  2. vivado -mode batch -source build.tcl        (inside tutorial/counter/, makes out/*.rpt)
  3. put screenshots in tutorial/counter/screenshots/, board clip in media/
  4. python3 tutorial/counter/tools/build_tutorial.py
  5. open tutorial/counter/tutorial.html in Chrome -> Print -> Save as PDF
Standard library only.
"""
import html
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent          # tutorial/counter
STYLE_FROM = HERE.parent / "tutorial_src.html"           # reuse tutorial A's style

SHOTS = {
    1: "Photo of the board after a few presses with SW0 up: the display shows <b>3</b> and LEDs LD1, LD0 are on.",
    2: "Vivado <b>Sources</b> panel: <code>btn_counter</code> (bold, top) with <code>u_db : debounce</code> under it, "
       "and <code>btn_counter.xdc</code> under Constraints.",
    3: "Vivado after <b>Generate Bitstream</b>: the Project Summary with utilization and timing (WNS), "
       "or the &ldquo;Bitstream Generation successfully completed&rdquo; dialog.",
    4: "Vivado <b>Hardware Manager</b> showing <code>xc7a100t_0</code> as <b>Programmed</b>.",
    5: "Two board photos: SW0 up showing an exact count, and SW0 down after a press that jumped.",
}


def find(stem):
    for ext in (".png", ".jpg", ".jpeg", ".PNG", ".JPG", ".JPEG"):
        p = HERE / "screenshots" / (stem + ext)
        if p.exists():
            return p
    return None


def shot_files(n):
    # shotN (or shotNa) and an optional second picture shotNb, shown side by side
    return [p for p in (find(f"shot{n}") or find(f"shot{n}a"), find(f"shot{n}b")) if p]


def shot_label(files, n):
    kinds = ["Photo" if p.suffix.lower() in (".jpg", ".jpeg") else "Screenshot" for p in files]
    if len(kinds) == 1:
        return f"{kinds[0]} {n}."
    if kinds[0] == kinds[1]:
        return f"{kinds[0]}s {n}."
    return f"{kinds[0]} and {kinds[1].lower()} {n}."


def shot(n):
    files = shot_files(n)
    if len(files) == 2:
        imgs = "".join(f'<img src="screenshots/{p.name}" style="width:49%">' for p in files)
        return f'<figure class="fig"><div class="row">{imgs}</div><figcaption>{shot_label(files, n)} {SHOTS[n]}</figcaption></figure>'
    if files:
        return f'<figure class="fig"><img src="screenshots/{files[0].name}"><figcaption>{shot_label(files, n)} {SHOTS[n]}</figcaption></figure>'
    return (f'<div class="shot"><b>Picture {n} &mdash; add yours here</b><br>{SHOTS[n]}<br>'
            f'<span class="todo">Save it as <code>tutorial/counter/screenshots/shot{n}.png</code> (screenshot) or '
            f'<code>shot{n}.jpg</code> (phone photo); add <code>shot{n}b.jpg</code> for a second picture. Then rebuild.</span></div>')


def rpt(name):
    p = HERE / "out" / name
    return p.read_text(errors="ignore") if p.exists() else None


def vivado_table():
    util, tim, drc = rpt("utilization.rpt"), rpt("timing_summary.rpt"), rpt("drc.rpt")
    if not util:
        return ('<div class="shot"><b>Vivado results &mdash; not built yet</b><br>Run <code>vivado -mode batch -source build.tcl</code> '
                'inside <code>tutorial/counter/</code>, then rebuild this document. The real numbers (LUTs, flip-flops, I/O pins, '
                'WNS, DRC) are read from <code>out/*.rpt</code> and appear here.</div>')

    def used(label):
        m = re.search(r"\|\s*%s\s*\|\s*(\d+)" % re.escape(label), util)
        return m.group(1) if m else "?"
    wns = "?"
    if tim:
        m = re.search(r"WNS\(ns\).*?\n[\s-]+\n\s*(-?\d+\.\d+)", tim)
        wns = m.group(1) if m else "?"
    checks = re.search(r"Checks found:\s*(\d+)", drc or "")
    version = re.search(r"Tool Version\s*:\s*(.+)", util)
    date = re.search(r"\|\s*Date\s*:\s*(.+)", util)
    rows = [
        ("Errors", "Messages tab", "0"),
        ("Design-rule check (DRC)", "Reports &rarr; Report DRC", (checks.group(1) + " violations") if checks else "?"),
        ("Slice LUTs", "Report Utilization", used("Slice LUTs") + " of 63,400"),
        ("Flip-flops", "Report Utilization", used("Slice Registers") + " of 126,800"),
        ("I/O pins", "Report Utilization", used("Bonded IOB") + " of 210"),
        ("Timing (WNS at 100 MHz)", "Report Timing Summary", (f"+{wns} ns (met)" if wns != "?" and float(wns) >= 0 else f"{wns} ns")),
    ]
    body = "".join(f"<tr><td>{a}</td><td>{b}</td><td>{c}</td></tr>" for a, b, c in rows)
    src = (f'<p class="small" style="font-size:8.8pt;color:#5b6170">From <code>tutorial/counter/out/*.rpt</code>'
           f'{(" &middot; " + html.escape(version.group(1).strip())) if version else ""}'
           f'{(" &middot; " + html.escape(date.group(1).strip())) if date else ""}</p>')
    return f"<table><tr><th>Check</th><th>Where</th><th>Our result</th></tr>{body}</table>{src}"


def main():
    style_src = STYLE_FROM.read_text(encoding="utf-8")
    head = style_src[:style_src.index("<body>") + len("<body>")]
    head = re.sub(r"<title>.*?</title>", "<title>FPGA Usage Tutorial - debounced button counter</title>", head)
    body = (HERE / "body.html").read_text(encoding="utf-8")

    rtl = (HERE / "btn_counter.v").read_text(encoding="utf-8")
    skeleton = re.search(r"^\s*//\s*assign raw_pulse = \.\.\.", rtl, re.M) is not None
    body = body.replace("<!--FILE btn_counter.v-->", f'<pre class="long">{html.escape(rtl.strip())}</pre>')
    body = body.replace("<!--SKELETON WARNING-->",
                        '<div class="note" style="background:#fde2dc"><b>Draft:</b> <code>btn_counter.v</code> is still the skeleton. '
                        'Fill in its TODOs, run the testbench, then rebuild.</div>' if skeleton else "")

    sim = HERE / "media" / "sim_output.txt"
    if sim.exists():
        lines = [l for l in sim.read_text().splitlines() if re.match(r"(ok|FAIL|tb_btn_counter)", l)]
        body = body.replace("<!--SIMOUT-->", f'<pre class="out">{html.escape(chr(10).join(lines))}</pre>')
    else:
        body = body.replace("<!--SIMOUT-->", '<div class="shot">Run <code>node tutorial/counter/tools/make_media.js</code> first.</div>')

    m = HERE / "media"
    figs = {
        "<!--FIG WAVE-->": ("waveform.png", "Figure 1. Simulation waveform of two bouncy presses (from the testbench VCD). "
                            "Left: SW0 = 0, every bounce (also on release) makes a <code>raw_pulse</code> and the count jumps 3 &rarr; 7. <code>clean_pulse</code> still fires once, but the MUX does not choose it. "
                            "Right: SW0 = 1, the bounces are ignored and <code>clean_pulse</code> comes once, so the count goes up by exactly 1."),
        "<!--FIG FRAMES-->": ("sim_frames.png", "Figure 2. The same simulation drawn as the board (frames from the simulation video). "
                              "The display and LEDs are drawn straight from the simulated <code>SEG</code> and <code>LED</code> outputs."),
    }
    for k, (f, cap) in figs.items():
        body = body.replace(k, f'<figure class="fig"><img src="media/{f}"><figcaption>{cap}</figcaption></figure>' if (m / f).exists() else "")
    body = body.replace("<!--FIG VIDEO-->",
                        '<p><b>Simulation clip (included):</b> <code>media/btn_counter_simulation.mp4</code>. It replays the testbench on a picture of the board: '
                        'three debounced presses (+1 each), then one raw press that jumps, then reset. Every frame is drawn from the simulated signals.</p>'
                        if (m / "btn_counter_simulation.mp4").exists() else "")
    body = body.replace("<!--BOARD VIDEO-->",
                        '<p><b>Board clip:</b> <code>media/btn_counter_board.mp4</code>, the real board: raw presses that jump, then debounced presses that count by exactly 1.</p>'
                        if (m / "btn_counter_board.mp4").exists() else
                        '<div class="shot"><b>Board clip &mdash; record yours</b><br>30&ndash;45 s with a phone, with your voice: SW0 down, press BTNC several times '
                        '(the count jumps); SW0 up, press again (exactly +1); press CPU RESET (back to 0).<br><span class="todo">Save it as '
                        '<code>tutorial/counter/media/btn_counter_board.mp4</code> (under 10 MB), then rebuild.</span></div>')
    body = body.replace("<!--VIVADO-->", vivado_table())
    for n in SHOTS:
        body = body.replace(f"<!--SHOT {n}-->", shot(n))

    (HERE / "tutorial.html").write_text(head + "\n" + body + "\n</body></html>\n", encoding="utf-8")
    missing = [n for n in SHOTS if not shot_files(n)]
    print("tutorial/counter/tutorial.html written.")
    print("  btn_counter.v:", "SKELETON (fill the TODOs)" if skeleton else "filled")
    print("  Vivado reports:", "found" if rpt("utilization.rpt") else "missing (run build.tcl)")
    print("  screenshots missing:", missing or "none")
    print("  board clip:", "found" if (m / "btn_counter_board.mp4").exists() else "missing")


if __name__ == "__main__":
    main()
