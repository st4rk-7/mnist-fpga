"""build_tutorial.py - make tutorial.html from tutorial_src.html.

Each <!--SHOT n--> marker becomes your screenshot if the file exists,
otherwise a dashed box that says what to capture and where to save it.

    1. Save your screenshots in tutorial/screenshots/ as shot1.png ... shot5.png
       (.jpg also works). Save the board video as tutorial/media/sw_display_board.mp4
    2. Run from the repository root:   python3 tutorial/tools/build_tutorial.py
    3. Open tutorial/tutorial.html in Chrome -> Print -> Save as PDF.

Standard library only.
"""
from pathlib import Path

TUT = Path(__file__).resolve().parent.parent

SHOTS = {
    1: "Photo of the finished result: the board with switches set to <code>1010</code> "
       "and the display showing <b>A</b>.",
    2: "Vivado <b>Sources</b> panel showing <code>sw_display</code> (bold, top) under "
       "Design Sources and <code>sw_display.xdc</code> under Constraints.",
    3: "Vivado after <b>Generate Bitstream</b>: the &ldquo;Bitstream Generation successfully "
       "completed&rdquo; dialog, or the Project Summary showing utilization.",
    4: "Vivado <b>Hardware Manager</b> showing <code>xc7a100t_0</code> as <b>Programmed</b>.",
    5: "Board photos: switches <code>0101</code> showing <b>5</b>, and switches "
       "<code>1111</code> showing <b>F</b>, with the LEDs visible.",
}


def find(stem):
    for ext in (".png", ".jpg", ".jpeg", ".PNG", ".JPG", ".JPEG"):
        p = TUT / "screenshots" / (stem + ext)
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


def shot_html(n):
    files = shot_files(n)
    if len(files) == 2:
        imgs = "".join(f'<img src="screenshots/{p.name}" style="width:49%">' for p in files)
        return f'<figure class="fig"><div class="row">{imgs}</div><figcaption>{shot_label(files, n)} {SHOTS[n]}</figcaption></figure>'
    if files:
        return f'<figure class="fig"><img src="screenshots/{files[0].name}"><figcaption>{shot_label(files, n)} {SHOTS[n]}</figcaption></figure>'
    return (f'<div class="shot"><b>Picture {n} &mdash; add yours here</b><br>{SHOTS[n]}<br>'
            f'<span class="todo">Save it as <code>tutorial/screenshots/shot{n}.png</code> (screenshot) or '
            f'<code>shot{n}.jpg</code> (phone photo); add <code>shot{n}b.jpg</code> for a second picture. Then rebuild.</span></div>')


def board_video_html():
    if (TUT / "media" / "sw_display_board.mp4").exists():
        return ('<p><b>Board clip:</b> <code>media/sw_display_board.mp4</code>, the real board '
                'counting the switches 0000 &rarr; 1111.</p>')
    return ('<div class="shot"><b>Board clip &mdash; record yours</b><br>15&ndash;20 s with a phone: '
            'flip the switches 0000 &rarr; 0001 &rarr; &hellip; &rarr; 1111 slowly, keep the display '
            'and LEDs in view.<br><span class="todo">Save it as '
            '<code>tutorial/media/sw_display_board.mp4</code> (under 10 MB), then rebuild.</span></div>')


def main():
    html = (TUT / "tutorial_src.html").read_text(encoding="utf-8")
    for n in SHOTS:
        html = html.replace(f"<!--SHOT {n}-->", shot_html(n))
    html = html.replace("<!--BOARD VIDEO-->", board_video_html())
    (TUT / "tutorial.html").write_text(html, encoding="utf-8")
    missing = [n for n in SHOTS if not shot_files(n)]
    print("tutorial.html written. Screenshots still missing:", missing or "none")


if __name__ == "__main__":
    main()
