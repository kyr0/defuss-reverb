/** @jsxImportSource defuss-morph */
// The docs site: the package's editor plus four demos around it (demo songs, the program bank, a virtual MIDI
// controller and an offline decay measurement). It loads the package the way a consumer does: index.html maps
// `defuss-reverb/*` and `#reverb/` onto lib/, the built package that `make docs` copies there.
// VERIFIED: tests/docs.py drives every section in Chromium without isolation headers, as GitHub Pages serves it; the
// graph node needs no cross-origin isolation, so the site needs no service-worker shim.
import { morph } from 'defuss-morph';
import { mountReverbEditor, type AuditionClip } from 'defuss-reverb/ui';
import { loadGraphModule } from 'defuss-reverb/graph';
import { presets, specs, labels, type Parameter, type Values } from '#reverb/dist/bank.js';
import { midiEvent } from '#reverb/dist/midi.js';
import { energyDecay, impulseResponse, t30, targetDecay } from '#reverb/dist/decay.js';
import snippets from 'virtual:snippets';

const REPO = 'https://github.com/kyr0/defuss-reverb';
const doc = (page: string) => REPO + '/blob/main/' + page;
const SONGS = [
  { name: 'Pulse Engine', url: './assets/demo_songs/4-pulse-engine.mp3' },
  { name: 'Finale', url: './assets/demo_songs/8-finale.mp3' },
];
// One line per algorithm, in registry order; docs/modes.md has the full network descriptions.
const NETWORKS = [
  "Dattorro's figure-eight plate: four input allpasses, two cross-coupled arms, fourteen output taps.",
  'Six input diffusion stages and signed output allpasses spread a lead without a chorus.',
  'A tanh input drive and optional bit reduction ahead of the four-stage plate.',
  'Eight-line feedback delay network with Hadamard diffusion and Householder feedback.',
  'Feedback delay network whose lines follow seeded random delay trajectories.',
  'Five dense diffusers feed short feedback lines.',
  'A diffuse early field, which carries most of the return, beside a two-stage feedback network.',
  'CloudSeed space: cross-seeded multitaps, allpasses and eight modulated lines per channel.',
  'The CloudSeed space plus Freeze: a fixed 0.5 to 3 second slice of the return, looped back into the network.',
  'A four-stage feedback network shaped by a keyed attack, hold and release envelope.',
];
const modeNames = specs[1].values as readonly string[];
const unit = (name: Parameter) => {
  const s = specs.find((spec) => spec.name === name);
  return s && 'unit' in s ? s.unit : '';
};
const num = (v: number) => String(+v.toFixed(3));

/** Each MIDI row's range comes from midiEvent() itself, so the table cannot drift from the mapping. */
const MIDI_ROWS: [string, number[], number[], string][] = [
  ['Program Change', [0xc0, 0], [0xc0, presets.length - 1], 'recalls a factory program'],
  ['CC 91', [0xb0, 91, 0], [0xb0, 91, 127], 'sets the dry/wet mix'],
  ['CC 74', [0xb0, 74, 0], [0xb0, 74, 127], 'tilts the wet treble'],
  ['CC 71', [0xb0, 71, 0], [0xb0, 71, 127], 'sets the decay time, exponentially'],
  ['CC 1', [0xb0, 1, 0], [0xb0, 1, 127], 'sets the modulation depth'],
  ['CC 64', [0xb0, 64, 0], [0xb0, 64, 127], 'holds the tail at 64 and above'],
  ['Note 60', [0x80, 60, 0], [0x90, 60, 100], 'note-on holds, note-off releases'],
  ['CC 120 or 123', [0xb0, 123, 0], [0xb0, 120, 0], 'releases a held tail'],
];
function midiRange(lo: number[], hi: number[]) {
  const a = midiEvent(lo, 0)!,
    b = midiEvent(hi, 0)!;
  const range = a.value === b.value ? num(a.value) : num(a.value) + ' to ' + num(b.value);
  return [a.param, range + (unit(a.param) ? ' ' + unit(a.param) : '')];
}

function Intro() {
  return (
    <header class="site-intro">
      <p class="site-eyebrow">defuss · reverb</p>
      <h1>
        Algorithmic stereo reverbs – <em>that run in your browser</em>
      </h1>
      <p class="site-lede">
        Three plates, four halls, a chamber, a room, two CloudSeed spaces and a gated reverb, written in C++ and compiled to
        WebAssembly with a SIMD build. Play a demo song through any of the {presets.length} factory programs, shape
        the tail on the space and frequency maps, drive it from MIDI and measure its decay. The same editor, node and
        offline renderer install from one package.
      </p>
    </header>
  );
}

// Render-ahead frames for the live path: more absorbs longer worker stalls and adds that much delay.
const BUFFERS: [number, string][] = [
  [0, 'Off: audio thread'],
  [256, '256 frames'],
  [512, '512 frames'],
  [1024, '1024 frames'],
  [2048, '2048 frames'],
  [4096, '4096 frames'],
];
function Songs() {
  return (
    <section class="site-songs" aria-label="Demo songs">
      <span class="site-label">Demo songs</span>
      {SONGS.map((s, i) => (
        <button type="button" class="site-chip" data-song={String(i)} aria-pressed="false">
          {s.name}
        </button>
      ))}
      <label class="site-mic">
        <span class="site-label">Microphone</span>
        <select data-microphone="" aria-label="Microphone input">
          <option value="off">Off</option>
        </select>
      </label>
      <label class="site-buffer">
        <span class="site-label">Buffer</span>
        <select data-buffer="" aria-label="Render-ahead buffer">
          {BUFFERS.map(([frames, label]) => (
            <option value={String(frames)} selected={frames === 1024}>
              {label}
            </option>
          ))}
        </select>
        <output class="site-hint" data-audio-stats="" />
      </label>
    </section>
  );
}

function Programs() {
  return (
    <section class="site-section" id="programs" aria-labelledby="programs-title">
      <h2 id="programs-title">
        {modeNames.length} algorithms, {presets.length} programs
      </h2>
      <p class="site-text">
        Each program sets all {specs.length} parameters and is written for one kind of source. Program numbers are
        stable, so they double as MIDI Program Change numbers. <a href={doc('docs/presets.md')}>Full catalog</a> ·{' '}
        <a href={doc('docs/modes.md')}>DSP by mode</a>
      </p>
      <div class="site-modes">
        {modeNames.map((mode, m) => (
          <article class="site-mode">
            <h3>{mode}</h3>
            <p>{NETWORKS[m]}</p>
            <ul>
              {presets
                .filter((p) => p.params.mode === m)
                .map((p) => (
                  <li>
                    <button type="button" data-program={String(p.params.preset)} aria-pressed="false">
                      <span class="site-pc">{String(p.params.preset).padStart(2, '0')}</span>
                      <span class="site-name">{p.name}</span>
                      <small>
                        {p.source} · {num(p.params.decay)} s
                      </small>
                    </button>
                  </li>
                ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}

function Midi() {
  return (
    <section class="site-section" id="midi" aria-labelledby="midi-title">
      <h2 id="midi-title">MIDI control</h2>
      <p class="site-text">
        These controls send raw MIDI bytes through <code>midiEvent()</code>, the translation a hardware input uses.
        With a keyboard or controller attached, press the MIDI button in the editor instead.{' '}
        <a href={doc('docs/host-contract.md')}>Host contract and MIDI map</a>
      </p>
      <div class="site-midi">
        <label>
          <span>Program Change</span>
          <select data-midi="pc">
            {presets.map((p, i) => (
              <option value={String(i)}>
                {String(i).padStart(2, '0')} {p.name}
              </option>
            ))}
          </select>
        </label>
        {[
          [91, 'CC 91 Wet'],
          [74, 'CC 74 Brightness'],
          [71, 'CC 71 Decay'],
          [1, 'CC 1 Mod depth'],
        ].map(([cc, label]) => (
          <label>
            <span>{label}</span>
            <input type="range" min="0" max="127" step="1" data-midi="cc" data-cc={String(cc)} />
          </label>
        ))}
        <div class="site-midi-keys">
          <button type="button" class="site-chip" data-midi="sustain" aria-pressed="false">
            CC 64 Sustain
          </button>
          <button type="button" class="site-chip" data-midi="note" aria-pressed="false">
            Hold note 60
          </button>
          <button type="button" class="site-chip" data-midi="panic">
            CC 123 Release
          </button>
        </div>
        <output class="site-log" data-midi-log="">
          Move a control to send a message.
        </output>
      </div>
      <table class="site-table">
        <thead>
          <tr>
            <th>Message</th>
            <th>Parameter</th>
            <th>Range</th>
            <th>Effect</th>
          </tr>
        </thead>
        <tbody>
          {MIDI_ROWS.map(([message, lo, hi, effect]) => {
            const [param, range] = midiRange(lo, hi);
            return (
              <tr>
                <td>{message}</td>
                <td>
                  <code>{param}</code>
                </td>
                <td>{range}</td>
                <td>{effect}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function Decay() {
  return (
    <section class="site-section" id="decay" aria-labelledby="decay-title">
      <h2 id="decay-title">Measured decay</h2>
      <p class="site-text">
        Render the current program's impulse response offline with the same WebAssembly kernel and compare its
        backward-integrated energy (cyan) with the decay the engine targets (dashed gold). The broadband fit runs from
        -5 to -35 dB. The factory calibration uses the 1 kHz octave band instead, so the two can differ.{' '}
        <a href={doc('docs/verification.md')}>Verification results</a>
      </p>
      <div class="site-decay">
        <button type="button" class="site-chip site-primary" data-measure="">
          Measure impulse response
        </button>
        <output class="site-log" data-measure-result="">
          Not measured yet.
        </output>
        <canvas data-edc="" width="960" height="280" aria-label="Energy decay curve in dB over time" />
      </div>
    </section>
  );
}

function Code() {
  return (
    <section class="site-section" id="use" aria-labelledby="use-title">
      <h2 id="use-title">Use it in a project</h2>
      <p class="site-text">
        The package ships the WebAssembly, the AudioWorklet node, the offline renderer, the MIDI adapter and this
        editor. <a href={doc('README.md')}>README</a> covers MIDI automation and the defuss-audio-processors rack.
      </p>
      <div class="site-code">
        {snippets.map(({ title, lines }) => (
          <figure>
            <figcaption>{title}</figcaption>
            <pre>
              <code>
                {lines.map((line) => (
                  <span class="line">
                    {line.map(([text, color]) => (
                      <span style={color ? 'color:' + color : undefined}>{text}</span>
                    ))}
                  </span>
                ))}
              </code>
            </pre>
          </figure>
        ))}
      </div>
    </section>
  );
}

function Parameters({ initial }: { initial: Values }) {
  return (
    <section class="site-section" id="parameters" aria-labelledby="parameters-title">
      <h2 id="parameters-title">{specs.length} automatable parameters</h2>
      <p class="site-text">
        Every parameter has a physical unit and the same index in the WebAssembly ABI, the TypeScript API and MIDI
        automation. Initial values are the {presets[initial.preset].name} program.{' '}
        <a href={doc('docs/parameters.md')}>Parameter registry</a>
      </p>
      <div class="site-scroll">
        <table class="site-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Name</th>
              <th>Control</th>
              <th>Range</th>
              <th>Initial</th>
            </tr>
          </thead>
          <tbody>
            {specs.map((s, i) => (
              <tr>
                <td>{String(i)}</td>
                <td>
                  <code>{s.name}</code>
                </td>
                <td>{labels[s.name]}</td>
                <td>
                  {num(s.min)} to {num(s.max)} {'unit' in s ? s.unit : ''}
                </td>
                <td>{num(initial[s.name])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Page({ initial }: { initial: Values }) {
  return (
    <div class="site-page">
      <nav class="site-nav" aria-label="Project">
        <span class="site-wordmark">
          defuss<b>reverb</b>
        </span>
        <a href="#programs">Programs</a>
        <a href="#midi">MIDI</a>
        <a href="#decay">Decay</a>
        <a href="#use">Use</a>
        <a href={REPO}>GitHub</a>
      </nav>
      <Intro />
      <main>
        <Songs />
        <div id="dr-editor" class="site-editor" />
        <Programs />
        <Midi />
        <Decay />
        <Code />
        <Parameters initial={initial} />
      </main>
      <footer class="site-footer">
        <p>
          <b>defuss-reverb</b>, MIT. The two Space modes specialize Ghost Note Audio's MIT CloudSeedCore; the plates
          follow Jon Dattorro's published network; the feedback delay networks follow Geraint Luff's design. Built with
          defuss, defuss-shadcn and self-hosted Bricolage Grotesque, Instrument Sans and JetBrains Mono (SIL Open Font
          License). Their notices are served from <code>lib/licenses/</code>. Demo songs and patterns by Aron Homberg,
          who holds their rights.{' '}
          <a href={doc('NOTICE.md')}>Sources and licenses</a>
        </p>
      </footer>
    </div>
  );
}

const all = <T extends Element = HTMLElement>(s: string) => [...document.querySelectorAll<T>(s)];
const one = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const hex = (bytes: number[]) => bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');

const initial = Object.fromEntries(specs.map((s) => [s.name, s.default])) as Values;
morph(one('#dr-site'), <Page initial={initial} />);
// Demo patterns for the audition menu; scripts/docs.mjs lists docs/assets/demo_patterns into this file.
const patterns = fetch('./lib/patterns.json').then((r) => {
  if (!r.ok) throw new Error('patterns.json: HTTP ' + r.status);
  return r.json() as Promise<AuditionClip[]>;
});
const [editor, module] = await Promise.all([
  patterns.then((clips) => mountReverbEditor(one('#dr-editor'), { bufferFrames: 1024, clips })),
  loadGraphModule(),
]);
const bufferSelect = one<HTMLSelectElement>('[data-buffer]'),
  audioStats = one('[data-audio-stats]');
bufferSelect.addEventListener('change', () => editor.setBuffer(+bufferSelect.value).then(stats));
function stats() {
  const s = editor.audioStats();
  audioStats.dataset.frames = String(s.bufferFrames);
  audioStats.dataset.underruns = String(s.underruns);
  audioStats.textContent = !s.active
    ? 'applies when audio starts'
    : s.bufferFrames
      ? 'render worker, ' + (s.latency * 1000).toFixed(1) + ' ms delay, ' + s.underruns + ' late quanta'
      : crossOriginIsolated
        ? 'rendering on the audio thread'
        : 'rendering on the audio thread: this page is not cross-origin isolated';
}
setInterval(stats, 1000);
(window as unknown as { defussReverb: typeof editor }).defussReverb = editor;

/** Inverse CC maps, so the controller shows the editor's current state. */
const ccFromState: Record<number, (v: Values) => number> = {
  91: (v) => v.wet,
  74: (v) => (v.brightness + 9) / 18,
  71: (v) => Math.log(v.decay / 0.1) / Math.log(300),
  1: (v) => v.modDepth / 2,
};
function refresh() {
  const v = editor.params();
  for (const b of all('[data-program]')) b.setAttribute('aria-pressed', String(+b.dataset.program! === v.preset));
  one<HTMLSelectElement>('[data-midi=pc]').value = String(v.preset);
  for (const input of all<HTMLInputElement>('[data-midi=cc]'))
    input.value = String(Math.round(127 * Math.min(1, Math.max(0, ccFromState[+input.dataset.cc!](v)))));
  one('[data-midi=sustain]').setAttribute('aria-pressed', String(!!v.freeze));
}
for (const type of ['click', 'change', 'keyup', 'pointerup'])
  editor.element.addEventListener(type, () => setTimeout(refresh));

for (const b of all('[data-program]'))
  b.addEventListener('click', () => {
    editor.selectPreset(+b.dataset.program!);
    refresh();
  });

// Microphone: browsers hide device names and ids until the page may use the microphone, so the list offers the system
// default first and names every input once a device has been opened.
const micSelect = one<HTMLSelectElement>('[data-microphone]');
let switching = false;
async function listMicrophones() {
  const devices = (await navigator.mediaDevices?.enumerateDevices().catch(() => [])) ?? [];
  const inputs = devices.filter((d) => d.kind === 'audioinput' && d.deviceId);
  const chosen = micSelect.value;
  micSelect.replaceChildren(
    new Option('Off', 'off'),
    ...(inputs.length
      ? inputs.map((d, i) => new Option(d.label || 'Microphone ' + (i + 1), d.deviceId))
      : [new Option('Default microphone', '')]),
  );
  micSelect.value = [...micSelect.options].some((o) => o.value === chosen) ? chosen : 'off';
  micSelect.disabled = !navigator.mediaDevices?.getUserMedia;
}
micSelect.addEventListener('change', async () => {
  switching = true;
  try {
    await editor.microphone(micSelect.value === 'off' ? null : micSelect.value);
  } catch {
    micSelect.value = 'off'; // the editor's status line already shows why
  } finally {
    switching = false;
  }
  await listMicrophones();
  refresh();
});
navigator.mediaDevices?.addEventListener('devicechange', listMicrophones);
await listMicrophones();
// The toolbar's microphone button and the songs switch the input too, once the device has opened: follow the editor.
new MutationObserver(() => {
  if (switching) return;
  if (editor.element.dataset.mic !== 'true') micSelect.value = 'off';
  else if (micSelect.value === 'off') micSelect.value = micSelect.options[1]?.value ?? 'off';
}).observe(editor.element, { attributes: true, attributeFilter: ['data-mic'] });

const songCache = new Map<number, Promise<ArrayBuffer>>();
for (const b of all<HTMLButtonElement>('[data-song]'))
  b.addEventListener('click', async () => {
    const i = +b.dataset.song!,
      song = SONGS[i],
      buttons = all<HTMLButtonElement>('[data-song]');
    // HYPOTHESIS: two overlapping decodes could finish out of order and leave the other song selected; one load at a
    // time rules it out (falsifier: click both songs within one decode and compare the source with the pressed button).
    for (const other of buttons) other.disabled = true;
    b.setAttribute('aria-busy', 'true');
    try {
      if (!songCache.has(i))
        songCache.set(
          i,
          fetch(song.url).then((r) => {
            if (!r.ok) throw new Error(song.name + ': HTTP ' + r.status);
            return r.arrayBuffer();
          }),
        );
      // decodeAudioData detaches its buffer, so the cache hands out copies.
      await editor.loadAudio(song.name, (await songCache.get(i)!).slice(0), true);
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === b));
    } catch (error) {
      songCache.delete(i);
      one('[data-status]').textContent = String(error);
    } finally {
      b.removeAttribute('aria-busy');
      for (const other of buttons) other.disabled = false;
    }
  });

/** Every control goes through midiEvent(), the same translation a hardware MIDI input uses. */
function send(bytes: number[]) {
  const event = midiEvent(bytes, 0);
  if (event) editor.set(event.param, event.value);
  one('[data-midi-log]').textContent = hex(bytes) + ': ' + (event ? event.param + ' = ' + num(event.value) : 'ignored');
  refresh();
}
one<HTMLSelectElement>('[data-midi=pc]').addEventListener('change', (e) =>
  send([0xc0, +(e.target as HTMLSelectElement).value]),
);
for (const input of all<HTMLInputElement>('[data-midi=cc]'))
  input.addEventListener('input', () => send([0xb0, +input.dataset.cc!, input.valueAsNumber]));
const sustain = one('[data-midi=sustain]');
sustain.addEventListener('click', () => send([0xb0, 64, sustain.getAttribute('aria-pressed') === 'true' ? 0 : 127]));
const note = one('[data-midi=note]');
const hold = (on: boolean) => {
  if ((note.getAttribute('aria-pressed') === 'true') === on) return;
  note.setAttribute('aria-pressed', String(on));
  send(on ? [0x90, 60, 100] : [0x80, 60, 0]);
};
note.addEventListener('pointerdown', () => hold(true));
for (const type of ['pointerup', 'pointerleave', 'blur']) note.addEventListener(type, () => hold(false));
note.addEventListener('keydown', (e) => {
  if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault();
    hold(true);
  }
});
note.addEventListener('keyup', () => hold(false));
one('[data-midi=panic]').addEventListener('click', () => send([0xb0, 123, 0]));

const measureButton = one<HTMLButtonElement>('[data-measure]'),
  result = one('[data-measure-result]'),
  canvas = one<HTMLCanvasElement>('canvas[data-edc]');
function plot(db: Float32Array, sampleRate: number, target: number) {
  const g = canvas.getContext('2d')!,
    { width: w, height: h } = canvas,
    seconds = db.length / sampleRate,
    x = (t: number) => (t / seconds) * w,
    y = (d: number) => (-d / 80) * h;
  g.clearRect(0, 0, w, h);
  g.strokeStyle = '#283643';
  g.fillStyle = '#9bafbf';
  g.font = '12px "JetBrains Mono Variable", monospace';
  for (let d = 0; d >= -80; d -= 20) {
    g.beginPath();
    g.moveTo(0, y(d));
    g.lineTo(w, y(d));
    g.stroke();
    g.fillText(d + ' dB', 6, Math.max(14, y(d) - 5));
  }
  g.fillText(seconds.toFixed(1) + ' s', w - 52, h - 6);
  g.setLineDash([6, 6]);
  g.strokeStyle = '#ffbf70';
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(x((target * 80) / 60), h);
  g.stroke();
  g.setLineDash([]);
  g.strokeStyle = '#24dfce';
  g.lineWidth = 2;
  g.beginPath();
  const step = Math.max(1, Math.floor(db.length / w));
  for (let i = 0; i < db.length; i += step) g.lineTo(x(i / sampleRate), y(Math.max(-80, db[i])));
  g.stroke();
  g.lineWidth = 1;
}
measureButton.addEventListener('click', async () => {
  measureButton.disabled = true;
  result.textContent = 'Rendering...';
  try {
    const v = editor.params(),
      sampleRate = 48000,
      target = targetDecay(v),
      frames = Math.round(sampleRate * Math.min(60, 1.9 * target + 1)),
      started = performance.now();
    const planes = await impulseResponse(module, v, sampleRate, frames, () => new Promise((r) => setTimeout(r)));
    const elapsed = performance.now() - started,
      db = energyDecay(planes),
      fit = v.mode === 9 ? null : t30(db, sampleRate);
    plot(db, sampleRate, target);
    result.dataset.t30 = fit ? String(fit.seconds) : '';
    result.dataset.target = String(target);
    result.textContent =
      (fit
        ? 'Broadband T30 ' + fit.seconds.toFixed(2) + ' s (R² ' + fit.r2.toFixed(3) + ')'
        : 'No exponential decay to fit: the gated envelope ends the tail') +
      ', target ' +
      target.toFixed(2) +
      ' s, ' +
      (frames / sampleRate).toFixed(1) +
      ' s rendered offline in ' +
      Math.round(elapsed) +
      ' ms';
  } catch (error) {
    result.textContent = String(error);
  } finally {
    measureButton.disabled = false;
  }
});
refresh();
document.body.dataset.ready = 'true';
