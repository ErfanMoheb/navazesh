"""python3 test/film.py <folder>   the short film in the README, frame by frame, with a clock of its own. Needs playwright and ffmpeg."""

import subprocess
import sys
from pathlib import Path

from stage import window

FPS = 15
out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)

with window(1280, 800) as page:
    film = subprocess.Popen(
        ['ffmpeg', '-v', 'error', '-y', '-f', 'image2pipe', '-framerate', str(FPS), '-i', '-']
        + ['-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv444p', str(out / 'film.mkv')],
        stdin=subprocess.PIPE,
    )

    def frames(seconds, each=None):
        n = round(seconds * FPS)
        for i in range(n):
            if each:
                page.evaluate(each(i / n))
                page.wait_for_timeout(45)
            film.stdin.write(page.screenshot())

    def play(start, seconds):
        """the music runs: the page asks this clock instead of the sound card"""
        page.evaluate(
            f'window.t = __app.M.t0 + {start}; Object.assign(__app.M, {{now: () => window.t, counting: () => 0, on: true}}); __app.up({{}})'
        )
        frames(seconds, lambda x: f'window.t = __app.M.t0 + {start + x * seconds}')

    def heard(x):
        step, part = (2, x / 0.85) if x < 0.85 else (3, (x - 0.85) / 0.1) if x < 0.95 else (4, 1)
        return f"__app.S.kit = ''; __app.up({{view: 'hearing', busy: {{id: 'nocturne', step: {step}, part: {min(1, part)}, t0: 0}}}})"

    page.evaluate("Object.assign(__app.S.set, {show: 'sheet', theme: 'light'})")
    frames(1.6)
    frames(2.8, heard)
    page.evaluate(
        "Object.assign(__app.S, {busy: null, kit: 'have'}); __app.S.pieces.find((p) => p.own).lv = 0"
    )
    page.evaluate("__app.open('nocturne')")
    page.wait_for_selector('.sheet svg')
    page.wait_for_timeout(2500)
    play(0.2, 7)
    page.get_by_role('button', name='Score and keys').click()
    page.wait_for_timeout(1500)
    play(7.2, 5)
    page.get_by_role('button', name='Easy', exact=True).click()
    page.wait_for_timeout(1500)
    play(12.2, 4)
    film.stdin.close()
    film.wait()

colours = 'split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle'
subprocess.run(
    [
        'ffmpeg',
        '-v',
        'error',
        '-y',
        '-i',
        str(out / 'film.mkv'),
        '-vf',
        f'fps={FPS},{colours}',
        str(out / 'film.gif'),
    ],
    check=True,
)
print((out / 'film.gif').stat().st_size / 1e6, 'MB')
