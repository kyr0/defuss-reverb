"""Docs site in Chromium, served without isolation headers as GitHub Pages serves it.

Usage: tests/docs.py <site dir, default docs> <output dir, default output>. Requires `make docs` and Python Playwright.
Fails on any console error, page error or failed request; writes docs-report.json and screenshots to the output dir.
"""
import json
import math
import os
import socket
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import Error, sync_playwright

root = Path(__file__).resolve().parents[1]
site = Path(sys.argv[1] if len(sys.argv) > 1 else root / 'docs').resolve()
out = Path(sys.argv[2] if len(sys.argv) > 2 else root / 'output').resolve()
out.mkdir(parents=True, exist_ok=True)


def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


def wait_listening(port, proc):
    for _ in range(200):
        if proc.poll() is not None:
            raise RuntimeError('server exited with ' + str(proc.returncode))
        with socket.socket() as s:
            if s.connect_ex(('127.0.0.1', port)) == 0:
                return
        time.sleep(0.05)
    raise RuntimeError('server did not listen on ' + str(port))


port = free_port()
server = subprocess.Popen(['node', str(root / 'scripts/serve.mjs'), str(site)],
                          env={**os.environ, 'PORT': str(port), 'NO_ISOLATION': '1'}, stdout=subprocess.DEVNULL)
try:
    wait_listening(port, server)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None, args=[
            '--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--disable-dev-shm-usage',
            '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, permissions=['microphone'])
        page = ctx.new_page()
        problems = []
        page.on('console', lambda m: m.type == 'error' and problems.append('console: ' + m.text))
        page.on('pageerror', lambda e: problems.append('page: ' + str(e)))
        page.on('requestfailed', lambda r: problems.append('request: ' + r.url + ' ' + str(r.failure)))
        page.on('response', lambda r: r.status >= 400 and problems.append('HTTP ' + str(r.status) + ' ' + r.url))
        page.goto('http://127.0.0.1:' + str(port) + '/')
        # docs/coi.js installs its service worker and reloads once; the reloaded page is cross-origin isolated.
        for attempt in range(3):
            try:
                page.wait_for_function("crossOriginIsolated && document.body.dataset.ready === 'true'", timeout=20000)
                break
            except Error as e:
                if attempt == 2 or not any(w in str(e) for w in ('destroyed', 'navigat')):
                    raise
        # The reload aborts the first document's requests; any other problem from before it still fails the test.
        problems[:] = [p for p in problems if 'net::ERR_ABORTED' not in p]
        page.wait_for_function("document.querySelector('[data-status]')?.textContent.includes('Preview')")
        params = lambda: page.evaluate('defussReverb.params()')
        counts = page.evaluate("""({
          knobs: document.querySelectorAll('.knob-dial').length,
          modes: document.querySelectorAll('.site-mode').length,
          programs: document.querySelectorAll('[data-program]').length,
          parameters: document.querySelectorAll('#parameters tbody tr').length,
          midiRows: document.querySelectorAll('#midi tbody tr').length,
        })""")
        assert counts == {'knobs': 9, 'modes': 12, 'programs': 67, 'parameters': 57, 'midiRows': 8}, counts
        midi_ranges = page.evaluate("[...document.querySelectorAll('#midi tbody tr')].map(r => r.cells[2].textContent)")
        assert midi_ranges[1] == '0 to 1' and midi_ranges[2] == '-9 to 9 dB', midi_ranges

        # Program bank: a click recalls the program and marks it.
        page.locator('[data-program="20"]').click()
        assert params()['preset'] == 20 and params()['mode'] == 4
        assert page.locator('[data-program="20"]').get_attribute('aria-pressed') == 'true'

        # Virtual MIDI controller: every control goes through midiEvent().
        page.locator('[data-midi=pc]').select_option('5')
        assert params()['preset'] == 5 and page.locator('[data-program="5"]').get_attribute('aria-pressed') == 'true'
        page.locator('[data-midi=cc][data-cc="91"]').fill('127')
        assert params()['wet'] == 1
        assert page.locator('[data-midi-log]').text_content() == 'B0 5B 7F: wet = 1'
        page.locator('[data-midi=cc][data-cc="74"]').fill('0')
        assert params()['brightness'] == -9
        page.locator('[data-midi=sustain]').click()
        assert params()['freeze'] == 1
        page.locator('[data-midi=sustain]').click()
        assert params()['freeze'] == 0
        note = page.locator('[data-midi=note]')
        note.dispatch_event('pointerdown')
        assert params()['freeze'] == 1
        note.dispatch_event('pointerup')
        assert params()['freeze'] == 0

        # Demo song: fetched, decoded and auditioned through the live node.
        page.locator('[data-song="0"]').click()
        page.wait_for_function("document.querySelector('[data-status]').textContent.startsWith('Live · Pulse Engine')")
        assert page.locator('[data-field=source]').input_value() == 'File'
        threaded = page.evaluate('defussReverb.audioStats()')
        assert threaded['active'] and threaded['bufferFrames'] == 1024, threaded
        # The Buffer select rebuilds the live node and keeps playing: a larger buffer, then the audio thread.
        for frames in ('2048', '0'):
            page.locator('[data-buffer]').select_option(frames)
            page.wait_for_function('defussReverb.audioStats().bufferFrames === ' + frames)
            page.wait_for_function("document.querySelector('[data-status]').textContent.startsWith('Live · Pulse Engine')")
        # The audition menu lists every demo pattern under its file-name category; picking one plays it.
        files=sorted(f for f in os.listdir(site/'assets/demo_patterns') if f.endswith('.mp3'))
        names={'ARP':'Arps','BS':'Bass','DR':'Drums','LD':'Leads','PD':'Pads','PL':'Plucks','SQ':'Sequences'}
        expected=[[g,sum(f.startswith(code+'-') for f in files)] for code,g in names.items()]
        groups=page.evaluate("[...document.querySelectorAll('[data-field=source] optgroup')].map(g=>[g.label,g.children.length])")
        assert groups==[g for g in expected if g[1]],groups
        page.locator('[data-field=source]').select_option(label='Trance 16th')
        page.wait_for_function("document.querySelector('[data-status]').textContent === 'Live · Trance 16th'")
        assert page.locator('[data-field=source]').input_value().startswith('clip:')
        page.wait_for_timeout(400)
        page.locator('[data-action=play]').click()
        page.wait_for_function("document.querySelector('[data-status]').textContent.includes('Preview · Trance 16th')")

        # Microphone select after the demo songs: lists the inputs, opens the chosen one, follows the toolbar button.
        assert 'Or pick a demo pattern' not in page.inner_text('.site-songs')
        mic = page.locator('[data-microphone]')
        mic.select_option(index=1)
        page.wait_for_function("document.querySelector('.dr-editor').dataset.mic === 'true'")
        page.wait_for_function("document.querySelector('[data-microphone]').options.length > 1 && "
                               "[...document.querySelector('[data-microphone]').options].slice(1).every(o => o.value)")
        assert mic.input_value() != 'off'
        mic.select_option('off')
        page.wait_for_function("document.querySelector('.dr-editor').dataset.mic === 'false'")
        page.locator('[data-action=mic]').click()
        page.wait_for_function("document.querySelector('[data-microphone]').value !== 'off'")
        page.locator('[data-action=mic]').click()
        page.wait_for_function("document.querySelector('[data-microphone]').value === 'off'")

        # "Use it in a project": every snippet is highlighted at build time and keeps its text.
        colored = page.evaluate("[...document.querySelectorAll('#use figure')].map(f => "
                                "[f.querySelectorAll('code span[style*=color]').length, f.querySelector('code').innerText])")
        assert len(colored) == 4 and all(n > 0 for n, _ in colored), colored
        assert colored[0][1].strip() == 'bun add defuss-reverb', colored[0]
        assert "fx.set('wet', 0.32);" in colored[1][1] and '\n' in colored[1][1], colored[1]

        # Offline decay measurement of Luminous Hall.
        page.locator('[data-program="50"]').click()
        page.locator('[data-measure]').click()
        page.wait_for_function("document.querySelector('[data-measure-result]').dataset.t30", timeout=60000)
        decay = page.evaluate("Object.assign({}, document.querySelector('[data-measure-result]').dataset)")
        t30, target = float(decay['t30']), float(decay['target'])
        assert math.isfinite(t30) and t30 > 0 and math.isfinite(target), decay
        page.screenshot(path=str(out / 'docs.png'), full_page=True)

        page.set_viewport_size({'width': 390, 'height': 844})
        page.wait_for_timeout(150)
        width = page.evaluate('document.documentElement.scrollWidth')
        assert width <= 390, width
        # On a 360 px phone the header row (switch, undo, redo, A/B) stays clear of the settings button.
        page.set_viewport_size({'width': 360, 'height': 780})
        gap = page.evaluate("document.querySelector('[data-action=advanced]').getBoundingClientRect().left"
                            " - document.querySelector('[data-action=ab]').getBoundingClientRect().right")
        assert gap >= 0, gap
        page.screenshot(path=str(out / 'docs-mobile.png'), full_page=True)
        assert not problems, problems
        report = {'chromium': browser.version, 'counts': counts, 'midiRanges': midi_ranges,
                  'luminousHall': {'broadbandT30': round(t30, 4), 'targetSeconds': round(target, 4)},
                  'threaded': threaded, 'mobileWidth': width, 'problems': problems}
        (out / 'docs-report.json').write_text(json.dumps(report, indent=2) + '\n')
        print(json.dumps(report))
        ctx.close()
        browser.close()
finally:
    server.terminate()
    server.wait()
