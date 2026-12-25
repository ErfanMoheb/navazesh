"""What shots.py and film.py share: the demo on a local port, in a WebKit window that looks like the one on the Mac."""

import contextlib
import functools
import http.server
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
# the buttons that macOS puts on the window
LIGHTS = """
const d = document.createElement('div');
d.style.cssText = 'position:fixed;left:19px;top:17px;z-index:99;display:flex;gap:8px';
for (const c of ['#ff5f57', '#febc2e', '#28c840']) {
  const i = document.createElement('i');
  i.style.cssText = `width:12px;height:12px;border-radius:50%;background:${c}`;
  d.append(i);
}
document.body.append(d);
"""


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


@contextlib.contextmanager
def window(width, height, scale=1):
    demo = functools.partial(Quiet, directory=str(ROOT / 'demo/dist'))
    web = http.server.ThreadingHTTPServer(('127.0.0.1', 0), demo)
    threading.Thread(target=web.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        browser = pw.webkit.launch()
        page = browser.new_page(viewport={'width': width, 'height': height}, device_scale_factor=scale)
        page.goto(f'http://127.0.0.1:{web.server_port}/?plain')
        page.wait_for_selector('.song')
        page.evaluate(LIGHTS)
        page.wait_for_timeout(800)
        yield page
        browser.close()
    web.shutdown()
