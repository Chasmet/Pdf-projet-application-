import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import tempfile
import os
from threading import Thread
from shutil import copyfile
from playwright.sync_api import sync_playwright


class NoCacheHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, *_):
        pass


here = Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory() as work:
    app = Path(work) / 'repo'
    app.mkdir()
    for entry in ['pdf-pro-sw.js', 'pdf-pro-update.js', 'pdf-editor.mjs', 'pdf-stage.mjs', 'pdf-pad.mjs', 'pdf-editor.css', 'icon.svg', 'app.webmanifest', 'index.html']:
        copyfile(here / entry, app / entry)
    html = (app / 'index.html').read_text()
    server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(NoCacheHandler, directory=work))
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_BIN', '/usr/bin/chromium'), args=['--no-sandbox'])
            context = b.new_context()
            page = context.new_page()
            page.set_default_timeout(6000)
            url = f'http://127.0.0.1:{server.server_port}/repo/'
            context.route('https://cdn.jsdelivr.net/**', lambda route: route.abort())
            page.goto(url)
            page.wait_for_function('!!navigator.serviceWorker.controller')
            page.wait_for_function("document.querySelector('details').textContent.includes('Version installée')")
            page.locator('#dossierTitle').fill('keep this edit')
            sw = app / 'pdf-pro-sw.js'
            import re
            sw.write_text(re.sub(r"const VERSION = '([^']+)';", lambda m: f"const VERSION = '{m[1]}.test';", sw.read_text()))
            (app / 'index.html').write_text(html.replace('<h1>PDF Pro</h1>', '<h1>PDF Pro v2</h1>'))
            page.locator('details').evaluate('(node) => node.open = true')
            page.get_by_role('button', name='Vérifier maintenant').click()
            apply = page.get_by_role('button', name='Recharger pour mettre à jour')
            apply.wait_for()
            assert page.locator('#dossierTitle').input_value() == 'keep this edit'
            assert page.locator('h1').inner_text() == 'PDF Pro'
            page.once('dialog', lambda d: d.dismiss())
            apply.click()
            assert page.locator('#dossierTitle').input_value() == 'keep this edit'
            page.once('dialog', lambda d: d.accept())
            apply.click()
            page.wait_for_function("document.querySelector('h1').textContent === 'PDF Pro v2'")
            context.set_offline(True)
            page.reload()
            assert page.locator('h1').inner_text() == 'PDF Pro v2'
            b.close()
    finally:
        server.shutdown()
print('PWA v1 → wait → cancel preserves draft → activate/reload v2 → offline v2: OK')
