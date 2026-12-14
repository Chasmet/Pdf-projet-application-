"""Run with Playwright, Chromium and PyMuPDF. Set PDF_TEST_DEPS for offline CDN fixtures."""
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import tempfile
from threading import Thread

import fitz
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


root = Path(__file__).resolve().parent.parent
server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=root))
Thread(target=server.serve_forever, daemon=True).start()
with tempfile.TemporaryDirectory() as work, sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN', '/usr/bin/chromium'), args=['--no-sandbox'])
    p = b.new_page(viewport={'width':390,'height':844}, device_scale_factor=2, has_touch=True, is_mobile=True)
    p.set_default_timeout(5000)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('console', lambda m: print(m.type, m.text[:350]) if m.type in ('warning','error') else None)
    if os.getenv('PDF_TEST_DEPS'):
        def dependency(route):
            path = Path(os.environ['PDF_TEST_DEPS']) / route.request.url.split('/')[-1]
            route.fulfill(path=path,content_type='text/javascript',headers={'Access-Control-Allow-Origin':'*'})
        p.context.route('https://cdn.jsdelivr.net/**', dependency)
    doc = fitz.open()
    for rotation in (0,90,180,270):
        page = doc.new_page(width=600,height=840)
        page.insert_text((40,60),'Formulaire de demande',fontsize=23)
        page.insert_text((40,100),'Nom et prenom',fontsize=14)
        page.draw_rect((40,115,560,165),color=(.6,.6,.6))
        page.insert_text((40,640),'Signature',fontsize=14)
        page.draw_rect((40,660,560,760),color=(.6,.6,.6))
        page.set_cropbox(fitz.Rect(10,10,590,820))
        page.set_rotation(rotation)
    original = Path(work)/'Formulaire.pdf'
    doc.save(original)
    cdp=p.context.new_cdp_session(p)
    def touch(kind,*points):
        cdp.send('Input.dispatchTouchEvent',{'type':'touch'+kind,'touchPoints':[
            {'x':x,'y':y,'id':i} for i,(x,y) in enumerate(points)]})
    def swipe(start,end):
        touch('Start',start)
        for i in range(1,11):
            touch('Move',tuple(a+(z-a)*i/10 for a,z in zip(start,end)))
        touch('End')
    def rect(key):
        return p.locator('#edit'+key).bounding_box()
        p.wait_for_timeout(40)
    def center(box):
        return (box['x']+box['width']/2,box['y']+box['height']/2)
    def tap(key):
        p.wait_for_timeout(90)
        touch('Start',center(rect(key)))
        touch('End')
        p.wait_for_timeout(40)
    def capture(name):
        if os.getenv('SCREENSHOTS'):
            p.screenshot(path=os.getenv('SCREENSHOTS')+'/'+name+'.png',scale='css')
    p.goto(f'http://127.0.0.1:{server.server_port}/')
    capture('home')
    p.locator('#editFile').set_input_files(original)
    p.wait_for_function("!document.querySelector('#editDraw').disabled")
    capture('start')
    tap('Draw')
    capture('pad')
    pad=rect('Pad')
    x,y=pad['x']+40,pad['y']+100
    swipe((x,y),(x+180,y+60))
    swipe((x+180,y+60),(x+230,y-30))
    tap('PadUndo')
    tap('PadConfirm')
    capture('selected')
    assert p.locator('#editOverlay polyline').count()==1
    box=rect('Box')
    x,y=center(box)
    swipe((x,y),(x+53,y+126))
    moved=rect('Box')
    assert abs(moved['x']-box['x']-53)<2 and abs(moved['y']-box['y']-126)<2
    hx,hy=moved['x']+moved['width'],moved['y']+moved['height']
    swipe((hx,hy),(hx+24,hy+8))
    assert rect('Box')['width']>moved['width']+18
    tap('Undo')
    assert abs(rect('Box')['width']-moved['width'])<1
    tap('Redo')
    tap('Shrink')
    tap('Grow')
    tap('Done')
    p.touchscreen.tap(60,200)
    assert p.locator('#editOverlay polyline').count()==1
    touch('Start',(140,400),(250,400))
    touch('Move',(80,400),(310,400))
    touch('End')
    assert rect('Paper')['width']>700,rect('Paper')
    before=rect('Paper')
    swipe((80,310),(150,410))
    assert rect('Paper')['x']>before['x']+50
    assert p.locator('#editOverlay polyline').count()==1
    tap('Plus')
    capture('zoom')
    tap('Minus')
    tap('Fit')
    assert rect('Paper')['width']<=390
    for _ in range(2):
        touch('Start',(95,200))
        touch('End')
    p.wait_for_function("document.querySelector('#editZoom').textContent==='250 %'")
    tap('Zoom')
    assert abs(rect('Paper')['width']-374)<1
    tap('AddText')
    p.fill('#editText','Essai été')
    p.locator('#editTextForm .accent').tap()
    tap('Change')
    p.fill('#editText','Nom corrigé')
    p.locator('#editTextForm .accent').tap()
    tap('Date')
    tap('Delete')
    assert p.locator('#editOverlay text').count()==1
    for i in range(3):
        tap('Next')
        p.wait_for_function("!document.querySelector('#editDraw').disabled")
        tap('Draw')
        tap('PadConfirm')
        tap('Check')
        tap('Done')
    with p.expect_download() as downloaded:
        tap('Save')
    path=Path(work)/'result.pdf'
    downloaded.value.save_as(path)
    output=fitz.open(path)
    assert len(output)==4
    assert 'Nom corrigé' in output[0].get_text()
    for i,page in enumerate(output):
        strokes=page.get_drawings()
        blue=[d for d in strokes if d.get('color') and d['color'][2]>.29 and d['color'][0]<.1]
        assert len(blue)>5,(i,len(blue))
        bounds=fitz.Rect()
        for d in blue:
            bounds |= d['rect'] * page.rotation_matrix
        if i:
            assert abs((bounds.x0+bounds.x1)/2-page.rect.width/2)<2,(i,bounds)
            assert abs((bounds.y0+bounds.y1)/2-page.rect.height/2)<2,(i,bounds)
        else:
            assert bounds.x0>200 and bounds.y0>500, bounds
    tap('Close')
    assert p.locator('#editWorkspace').is_hidden()
    p.set_viewport_size({'width':320,'height':640})
    p.locator('#editFile').set_input_files(original)
    p.wait_for_function("!document.querySelector('#editDraw').disabled")
    capture('compact')
    tap('Draw')
    assert p.locator('#editPadConfirm').is_disabled()
    x,y=center(rect('Pad'))
    swipe((x-40,y-30),(x+50,y+30))
    p.set_viewport_size({'width':740,'height':360})
    p.wait_for_timeout(200)
    capture('landscape-pad')
    assert rect('PadConfirm')['y']+rect('PadConfirm')['height']<=360
    tap('PadConfirm')
    capture('landscape')
    assert rect('Box')['width']>20
    p.once('dialog',lambda d:d.dismiss())
    tap('Close')
    assert p.locator('#editWorkspace').is_visible()
    p.once('dialog',lambda d:d.accept())
    tap('Close')
    assert p.locator('#editWorkspace').is_hidden()
    assert not errors,errors
    b.close()
server.shutdown()
print('Mobile gestures, signature, history, text, 4 rotations, CropBox, exported PDF: OK')
