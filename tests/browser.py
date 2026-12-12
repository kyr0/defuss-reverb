"""Chromium functional and sample parity tests. Requires Python Playwright, a browser and the built project.

Usage: tests/browser.py [served root] [package path under it]. The defaults serve this checkout; `make e2e` serves the
clean consumer with `/node_modules/defuss-reverb`, so the browser loads the installed tarball. Fails on page errors,
console errors and failed requests.
"""
import json
import os
import socket
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
served=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else root
prefix=sys.argv[2] if len(sys.argv)>2 else ''
package=served/prefix.lstrip('/')
def port():
    with socket.socket() as s:s.bind(('127.0.0.1',0));return s.getsockname()[1]
def listening(p,proc):
    for _ in range(200):
        if proc.poll() is not None:raise RuntimeError('server exited with '+str(proc.returncode))
        with socket.socket() as s:
            if s.connect_ex(('127.0.0.1',p))==0:return
        time.sleep(.05)
    raise RuntimeError('server did not listen on '+str(p))
ports=[port(),port()];servers=[]
try:
    for i,p in enumerate(ports):
        env={**os.environ,'PORT':str(p)}
        if i:env['NO_ISOLATION']='1'
        servers.append(subprocess.Popen(['node',str(root/'scripts/serve.mjs'),str(served)],env=env,stdout=subprocess.DEVNULL))
    for p,proc in zip(ports,servers):listening(p,proc)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None,args=['--no-sandbox','--autoplay-policy=no-user-gesture-required','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--disable-dev-shm-usage'])
        ctx=browser.new_context(viewport={'width':1500,'height':910},permissions=['microphone'],accept_downloads=True)
        page=ctx.new_page();errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
        page.on('console',lambda m: m.type=='error' and errors.append('console: '+m.text))
        page.on('requestfailed',lambda r: errors.append('request: '+r.url+' '+str(r.failure)))
        page.on('response',lambda r: r.status>=400 and errors.append('HTTP '+str(r.status)+' '+r.url))
        origins=['http://127.0.0.1:'+str(p) for p in ports]
        report={'chromium':browser.version}
        for isolated,origin in zip([True,False],origins):
            page.goto(origin+prefix+'/tests/host.html')
            assert page.evaluate('crossOriginIsolated')==isolated
            expr="async () => { const m=await import('"+prefix+"/tests/browser-graphs.mjs');return await m.%s();}"
            if isolated:
                report['ring']=page.evaluate(expr%'ring');assert report['ring']['error']==[0,0],report
                report['hostFigures']=page.evaluate(expr%'figures');assert report['hostFigures']['values']==[['spaceX',.8],['spaceY',.77]]
                # Threaded path: render worker + SharedArrayBuffer rings, output delayed by exactly the buffer.
                report['threaded']=page.evaluate(expr%'threaded');v=report['threaded']
                assert v['bufferFrames']==512 and abs(v['latency']-512/48000)<1e-12 and v['dry']>.24 and v['wet']<.001 and v['bypass']>.24,v
            else:
                report['ordinaryGraph']=page.evaluate(expr%'graph')
                assert max(report['ordinaryGraph']['mixed']+report['ordinaryGraph']['wet']+report['ordinaryGraph']['dry'])==0,report
                report['liveMidi']=page.evaluate(expr%'liveMidi');v=report['liveMidi'];assert v['dry']>.24 and v['wet']<.001 and v['bypass']>.24,v
                assert v['bufferFrames']==0 and v['underruns']==0,v  # no shared memory without isolation: audio thread
        # Taps everything the page sends to its speakers, to measure what a listener hears.
        page.add_init_script("""const connect=AudioNode.prototype.connect;AudioNode.prototype.connect=function(t,...r){const c=this.context;
          if(t===c.destination&&!c.tap){const a=c.createAnalyser(),z=c.createGain();a.fftSize=8192;z.gain.value=0;connect.call(a,z);connect.call(z,c.destination);c.tap=window.heard=a}
          if(t===c.destination)connect.call(this,c.tap);return connect.call(this,t,...r)}""")
        heard="(()=>{const b=new Float32Array(8192);window.heard.getFloatTimeDomainData(b);return Math.sqrt(b.reduce((s,v)=>s+v*v,0)/b.length)})()"
        page.goto(origins[1]+prefix+'/demo/defuss-reverb.html');page.wait_for_function("document.querySelector('[data-status]')?.textContent.includes('Preview')")
        assert page.locator('.knob-dial').count()==9
        params=lambda:page.evaluate('defussReverb.params()')
        def btn(name):return page.locator('[data-action="'+name+'"]').first
        assert params()['wet']==.55
        page.locator('[data-param=wet]').focus();page.keyboard.press('Home');assert params()['wet']==0
        assert page.locator('[data-scope=output]').get_attribute('data-density-alpha')=='0'
        page.keyboard.press('End');assert params()['wet']==1
        # The header On/Off switch drives Bypass: off passes the dry signal, and undo restores the reverb.
        power=page.locator('[data-field=power]');assert power.is_checked() and page.locator('[data-power-label]').text_content()=='On'
        power.click();assert params()['bypass']==1 and page.locator('[data-power-label]').text_content()=='Off'
        assert page.locator('[data-scope=output]').get_attribute('data-density-alpha')=='0'
        btn('undo').click();assert params()['bypass']==0 and power.is_checked()
        # Gain compensation, top right, starts on and drives gainMatch; undo restores it.
        match=page.locator('[data-field=match]');assert match.is_checked() and params()['gainMatch']==1
        match.click();assert params()['gainMatch']==0 and not match.is_checked()
        btn('undo').click();assert params()['gainMatch']==1 and match.is_checked()
        page.locator('[data-field=preset]').select_option('5');assert params()['mode']==1
        btn('favorite').click();assert btn('favorite').get_attribute('aria-pressed')=='true'
        # The preset menu groups the 67 programs by genre; the arrows follow that order (5 Euphoric Lead → 10 in Trance).
        groups=page.evaluate("[...document.querySelectorAll('[data-field=preset] optgroup')].map(g=>[g.label,g.children.length])")
        assert [g for g,_ in groups]==['Trance','Progressive','Techno & Acid','Eurodance & House','Ambient & Cinematic','Pop & Vocal','Live & Acoustic','Downtempo & Dub'] and sum(n for _,n in groups)==67,groups
        btn('next').click();assert params()['preset']==10;btn('previous').click();assert params()['preset']==5
        btn('tone').click()
        # Brightness adds to the Post EQ high shelf, so its handle sits at the summed gain, on the drawn curve
        # (Chromium keeps six significant digits of a CSS percentage).
        shelf=page.evaluate("(v=>(12-(v.eqHighDb+v.brightness))/24*100)(defussReverb.params())")
        assert abs(float(page.locator('[data-band="2"]').evaluate('e=>e.style.top').rstrip('%'))-shelf)<1e-3,shelf
        band=page.locator('[data-band="1"]');band.focus();before=params()['eqMidDb'];page.keyboard.press('ArrowUp');assert params()['eqMidDb']>before
        box=band.bounding_box();page.mouse.move(box['x']+6,box['y']+6);page.mouse.down();page.mouse.move(box['x']+25,box['y']+26,steps=4);page.mouse.up()
        btn('undo').click();assert params()['eqMidDb']>before;btn('redo').click()
        btn('pre').click();assert page.locator('[data-chart]').evaluate("e=>e.closest('[data-layer]').dataset.layer")=='pre'
        post=params()['eqMidDb'];band.focus();page.keyboard.press('ArrowUp');assert params()['preMidDb']>0 and params()['eqMidDb']==post
        page.locator('[data-xy=spaceX]').dblclick();edit=page.locator('.dr-xy-edit input');edit.fill('25');edit.press('Enter')
        assert abs(params()['spaceX']-.25)<1e-6 and page.locator('[data-xy=spaceX]').text_content()=='25'
        page.locator('[data-xy=spaceY]').dblclick();edit.fill('90');edit.press('Escape');assert params()['spaceY']!=.9
        btn('undo').click();assert abs(params()['spaceX']-.25)>1e-6;btn('redo').click()
        # The corners name what the cursor changes, not algorithms or the decay, which is the Decay knob's.
        corners=page.locator('.dr-corner').evaluate_all("els=>els.map(e=>[e.textContent,e.title])")
        assert [c[0] for c in corners]==['Reflections','Density','Echoes','Dispersion'] and 'diffusion' in corners[1][1],corners
        # Bloom replaced Brightness among the knobs; Brightness stays on the Post EQ high shelf.
        assert page.locator('[data-macro=bloom]').count()==1 and page.locator('[data-macro=brightness]').count()==0
        pad=page.locator('[data-pad]');pad.click(position={'x':90,'y':70});assert params()['spaceX']<.35
        page.locator('[data-point="3"]').click();assert abs(params()['spaceX']-.8)<1e-6
        btn('advanced').click();pre=page.locator('[data-extra=decay]');pre.fill('3.7');pre.press('Tab');assert params()['decay']==3.7
        sh=page.locator('[data-extra=shimmer]');sh.fill('0.8');sh.press('Enter');assert params()['shimmer']==0.8;page.keyboard.press('Escape')
        btn('ab').click();assert params()['preset']==50;btn('ab').click();assert params()['preset']==5
        btn('play').click();page.wait_for_function("document.querySelector('[data-status]').textContent.startsWith('Live')");page.wait_for_timeout(700)
        btn('freeze').click();assert params()['freeze']==1;page.wait_for_timeout(300);btn('play').click();page.wait_for_timeout(1000)
        # Regression: stopping the source muted the editor's output, so a frozen tail fell silent with its source.
        report['frozenAfterStop']=page.evaluate(heard);assert report['frozenAfterStop']>1e-3,report;btn('freeze').click()
        btn('play').click();page.wait_for_function("document.querySelector('[data-status]').textContent.startsWith('Live')")
        btn('clear').click();btn('play').click()
        btn('mic').click();page.wait_for_function("document.querySelector('.dr-editor').dataset.mic==='true'")
        btn('monitor').click();assert btn('monitor').get_attribute('aria-pressed')=='true';btn('mic').click()
        with page.expect_download() as downloaded:btn('export').click()
        wav=Path(downloaded.value.path()).read_bytes();assert wav[:4]==b'RIFF' and wav[8:12]==b'WAVE' and len(wav)>48000
        page.locator('[data-file]').set_input_files({'name':'test-stereo.wav','mimeType':'audio/wav','buffer':wav})
        page.wait_for_function("document.querySelector('[data-field=source]').value==='File'")
        btn('play').click();page.wait_for_function("document.querySelector('[data-status]').textContent.includes('test-stereo.wav')");btn('play').click()
        page.locator('[data-field=source]').select_option('Pluck');page.locator('[data-field=preset]').select_option('50');btn('decay').click()
        page.wait_for_function("document.querySelector('[data-status]').textContent.includes('Preview')")
        if os.getenv('REVERB_SCREENSHOT'):page.locator('.dr-editor').screenshot(path=os.environ['REVERB_SCREENSHOT'])
        page.set_viewport_size({'width':390,'height':844});page.wait_for_timeout(120)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),page.evaluate('document.documentElement.scrollWidth')
        if os.getenv('REVERB_MOBILE_SCREENSHOT'):page.screenshot(path=os.environ['REVERB_MOBILE_SCREENSHOT'],full_page=True)
        page.goto((package/'demo/defuss-reverb.html').as_uri())
        page.wait_for_function("document.querySelector('[data-status]')?.textContent.includes('Preview')")
        btn('play').click();page.wait_for_function("document.querySelector('[data-status]').textContent.startsWith('Live')")
        assert not errors,errors
        report.update({'standaloneFile':True,'nonIsolatedEditor':True,'knobs':8,'mobileWidth':390,'fakeMicrophone':True,'wavBytes':len(wav),'pageErrors':errors})
        print(json.dumps(report,indent=2))
        if os.getenv('REVERB_TEST_REPORT'):Path(os.environ['REVERB_TEST_REPORT']).write_text(json.dumps(report,indent=2)+'\n')
        ctx.close();browser.close()
finally:
    for s in servers:s.terminate();s.wait()
