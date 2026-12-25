"""python3 test/shots.py <folder>   walks through the demo in WebKit and takes the pictures of the README. Needs playwright and Pillow."""

import io
import sys
from pathlib import Path

from PIL import Image, ImageDraw
from stage import window

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)

with window(1280, 800, 2) as page:
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def button(name):
        page.get_by_role('button', name=name, exact=True).click()
        page.wait_for_timeout(1200)

    def shot(name):
        page.wait_for_timeout(500)
        picture = Image.open(io.BytesIO(page.screenshot())).convert('RGB')
        corners = Image.new('L', (picture.width * 2, picture.height * 2))
        ImageDraw.Draw(corners).rounded_rectangle((0, 0, corners.width - 1, corners.height - 1), 48, fill=255)
        picture.putalpha(corners.resize(picture.size, Image.LANCZOS))
        picture.resize((1600, 1000), Image.LANCZOS).quantize(255).save(out / f'{name}.png', optimize=True)

    def song(name, second):
        page.evaluate("__app.up({view: 'library'})")
        page.locator('.song', has_text=name).click()
        page.wait_for_selector('.sheet svg')
        page.wait_for_timeout(1500)
        page.evaluate(f'__app.M.go(__app.M.t0 + {second})')
        page.wait_for_timeout(500)

    shot('library')
    song('Nocturne', 14)
    button('Easy')
    shot('easy')
    button('Full')
    shot('full')
    button('Score and keys')
    shot('both')
    button('Keys')
    button('View, corrections, print and export')
    shot('options')
    page.keyboard.press('Escape')
    page.keyboard.press('Escape')
    page.wait_for_timeout(500)
    button('Settings')
    shot('settings')
    page.evaluate("__app.S.set.show = 'sheet'")
    song('Prelude', 9)
    button('Full')
    shot('bach')
    page.evaluate("__app.S.set.show = 'both'")
    page.evaluate("__app.up({view: 'settings'})")
    page.wait_for_timeout(500)
    page.get_by_text('Night', exact=True).click()
    song('Rachmaninoff', 94)
    button('Full')
    page.locator('.keys button').last.click()
    shot('along')
    print('errors', errors)
