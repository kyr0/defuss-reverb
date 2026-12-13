# defuss-reverb

A standalone stereo reverb for defuss-audio-processors. It ships twelve algorithms, 67 named programs, 57 automatable parameters, scalar and SIMD128 WASM, a Web Audio node, a MIDI adapter and a reusable TSX editor.

**Curious how it sounds?** The [live demo on kyr0.github.io/defuss-reverb](https://kyr0.github.io/defuss-reverb/) runs the full editor in your browser, with two demo songs ready to play and nothing to install. **Luminous Hall**, **Supersaw Cathedral** and **Sixteenth Snare Gate** are good first stops.

**Offline editor.** `demo/defuss-reverb.html` is the standalone editor in a single file that opens in Chromium; it embeds its scripts, styles, worker and both DSP binaries. **Audition** plays the selected source, **Open audio file** auditions a local track, and **Render** exports the selected source and its tail as a stereo 16-bit PCM WAV. For microphone or Web MIDI access, use the local server below and allow the relevant device. Microphone monitoring starts muted.

![The live defuss-reverb editor with Luminous Hall selected](docs/editor.png)

**Docs site.** `docs/` is a static site around the same editor: two demo songs to audition, the program bank by algorithm, a virtual MIDI controller, an offline decay measurement, usage snippets and the parameter table. `make start` builds it, serves it at `http://127.0.0.1:47831/` (a free port when that one is taken) and prints the URL; GitHub Pages publishes it from `main`.

## Install and run

`bun pm pack` in the source tree produces the installable tarball `defuss-reverb-0.1.1.tgz`. Install it beside the host package, using the tarball's path:

```sh
bun add defuss-audio-processors@0.2.1 ./defuss-reverb-0.1.1.tgz
```

The checked-in WASM is ready to use; the JavaScript build needs Node 22.3+, Python 3.9+ and Bun 1.4.3, which manages the lockfile. `mise.toml` pins every tool, including Zig 0.14.1 for the optional DSP rebuild. The Makefile is the developer interface; `make` lists every target.

| Command | What it does |
|---|---|
| `make setup` | Installs the pinned tools with mise, the locked dependencies and Chromium for Playwright |
| `make build` | Regenerates the parameter tables, then `dist/`, the declarations and `demo/defuss-reverb.html` |
| `make wasm` | Rebuilds both WASM files with Zig 0.14.1; the result matches the checked-in files byte for byte |
| `make docs` | Assembles the docs site: copies the built package, fonts and notices into `docs/lib/` |
| `make start`, `make stop` | Serve the docs site in the background on port 47831, or a free port when it is taken (`PORT` pins one); `make status` shows the URL and `make log` the server log |
| `make test` | Node suite on `dist/`, the WASM ABI check and the native sanitizer run |
| `make coverage` | Line coverage of `dist/` under the Node suite |
| `make lint` | oxlint, strict type-checks of `src/` and the docs site, ruff on the Python scripts |
| `make e2e` | Packs the tarball, installs it into a clean consumer, renders `input/` to `output/e2e/`, then drives the installed package and the docs site in Chromium |
| `make verify` | `lint`, `test`, `coverage` and `e2e`, as CI runs them |
| `make bench`, `make measure`, `make calibrate`, `make native` | Kernel timing, factory decay measurement, refitting each program's decay to its target, sanitizers alone |

`node scripts/serve.mjs` serves the standalone editor the same way and logs its URL. Copy `.env.example` to `.env` to set ports or tool paths.

## Select a sound

`getPreset()` accepts a display name, stable slug or zero-based MIDI program number and returns a fresh object with every parameter. The default is **Luminous Hall**. Set `wet: 1` and `gainMatch: 0` on an auxiliary send and use the suggested send gain in the catalog. For an insert, each preset supplies its own mix. Program recall keeps the current host tempo, bypass and Gain compensation state. Explicit subsequent events can change either.

| Choose | Mode | Intended use |
|---|---|---|
| 909 Clap | Classic Plate | Add a short noise tail to a dry clap |
| Euphoric Lead | Smooth Plate | Give a centered trance melody a wide, smooth return |
| Classic 1999 Trance | Vintage Plate | Add density and bandwidth coloration to a lead |
| Luminous Hall | Concert Hall | Separate a polysynth chord from a bright stereo tail |
| Supersaw Cathedral | Random Hall | Sustain a wide, moving tail behind a supersaw |
| Warm Rhodes Chamber | Chamber | Place electric piano close to reflective walls |
| Telecaster Live Room | Room | Add early reflections and a little spring dispersion to picked guitar |
| Pluck Atmosphere | Trance Space | Diffuse a short pluck into a seeded stereo cloud |
| Frozen Piano Halo | Infinite Space | Hold a piano chord with MIDI sustain |
| Sixteenth Snare Gate | Nonlinear / Gated | End a snare accent on a short envelope |
| Velvet Grand Hall | Velvet Hall | Give piano and strings an even hall whose tail neither flutters nor rings |
| Shimmer Breakdown | Shimmer Hall | Lift a breakdown chord into a rising octave halo; Shimmer sets how much |

The complete catalog gives each sound's program number, intended source, decay, predelay, insert mix and send gain. [Factory catalog](docs/presets.md) · [DSP by mode](docs/modes.md) · [Parameters and units](docs/parameters.md)

### Gain compensation

Gain compensation (`gainMatch`, on by default) plays the output at the input's loudness, so switching programs or the reverb itself compares sound, not level. It measures both as ITU-R BS.1770 loudness over the last 3 s, with defuss-audio-processors' loudness match compiled into the WASM, and applies the gain before Output gain, which still trims the result. The gain holds while the input is silent, so tails are not boosted, and while the reverb is bypassed, so Bypass plays the dry input untouched. After a start, a reset or a large level change it needs its 3 s window, then a 0.5 s glide, to settle. Turn it off on an auxiliary send, where it would lift the return to the send's loudness, and when automating the level deliberately: it undoes slow level changes such as a held duck.

## Offline render and MIDI automation

```ts
import { render, getPreset, recorderEvents } from 'defuss-reverb';

const sampleRate = 48000;
const dry = new Float32Array(sampleRate);
dry[0] = 0.5;
const events = recorderEvents([
  { time: 0.25, data: Uint8Array.of(0xb0, 91, 100) },
], sampleRate);
const [left, right] = await render({
  sampleRate, input: [dry], params: getPreset('Supersaw Cathedral'), events, tail: 7,
});
```

One channel is duplicated to stereo. Two channels carry L/R. With three channels, the third is a mono key for ducking and gate detection. All inputs have equal length. The result always has two float32 planes. Events use absolute input frames. The host can render floats above unity. The editor's PCM16 WAV export clips at full scale.

## Live audio node

```ts
import { createReverbNode, getPreset, bindMidiInput } from 'defuss-reverb';

export async function insert(ctx: AudioContext, source: AudioNode, midi?: MIDIInput) {
  const fx = await createReverbNode(ctx, { params: getPreset('Luminous Hall') });
  source.connect(fx.node, 0, 0);
  fx.node.connect(ctx.destination, 0);
  const detach = midi && bindMidiInput(midi, fx, ctx);
  fx.set('wet', 0.32, Math.ceil((ctx.currentTime + 0.05) * ctx.sampleRate));
  return () => { detach?.(); source.disconnect(fx.node); fx.close(); };
}
```

On a cross-origin-isolated page the node renders in its own worker: the AudioWorklet only exchanges samples with it through SharedArrayBuffer rings (ringbuf.js), and the worker runs `bufferFrames` ahead of the audio thread (default 1024, 128 to 16384 in steps of 128). A larger buffer absorbs longer stalls of the worker and delays every output bus by exactly `fx.latency` seconds. When the worker falls behind anyway, the late quantum plays as silence, `fx.underruns()` counts it, and the node drops the backlog to return to the configured delay. `bufferFrames: 0`, a page without isolation and an OfflineAudioContext render on the audio thread instead, with no added latency; `fx.bufferFrames` then reports 0 and `canThread()` tells which path a page gets. The docs site gains isolation on GitHub Pages through the service worker in `docs/coi.js`.

The graph node works without cross-origin isolation. Input 1 accepts an optional mono key. The output buses are 0 mixed stereo, 1 stereo wet return before the Wet multiplier, and 2 original stereo input. A suspended context can connect the node immediately. `fx.ready` resolves when the processor starts. For a finite OfflineAudioContext render, pass timestamped `events` to `createReverbNode` so they are installed before frame zero. Interactive `set` and `reset` messages arrive at an audio quantum and are applied at the requested frame or the next available sample.

`processorFor('scalar' | 'simd' | 'auto')` chooses the DAP build. Auto uses feature detection. The independent graph-only entry is `defuss-reverb/graph`. Serve the compiled worklet, workers and WASM with the relative paths in the package, or pass `module`, `workletURL` and `workerURL` (dist/render-worker.js) to the node, and the editor's `workerURL` (dist/offline-worker.js) and `renderWorkerURL`, when a bundler relocates assets.

## Direct defuss-audio-processors integration

```ts
import { live, getPreset } from 'defuss-reverb/effects/reverb';
import { graphInput, graphOutput } from 'defuss-audio-processors';

export async function connectRack(ctx: AudioContext, source: AudioNode) {
  const fx = await live(ctx, { channels: 2, params: getPreset('Acid Space') });
  const input = await graphInput(ctx, { rings: fx.input });
  const output = await graphOutput(ctx, { rings: fx.output });
  source.connect(input.node);
  output.node.connect(ctx.destination);
  fx.control.set('freeze', 1, Math.ceil(fx.control.position + 512));
  return () => { source.disconnect(input.node); input.close(); output.close(); fx.close(); };
}
```

The package supplies the public processor, effect entry point, UI `Figures` and `bind` entry. A host that defines processors itself imports `specs` from `defuss-reverb/bank`, `getPreset` from `defuss-reverb/programs`, `midiEvent` from `defuss-reverb/midi` and `wasmURL` from `defuss-reverb/graph`; none of these entries imports defuss-audio-processors at run time. A host registers the exports under its chosen rack or catalog key. The ring path uses the host's buffers, sample clock and control API and requires cross-origin isolation. [Host contract and MIDI map](docs/host-contract.md)

## Embed the editor

```ts
import { mountReverbEditor } from 'defuss-reverb/ui';
import 'defuss-reverb/ui/style.css';

const editor = await mountReverbEditor(document.getElementById('reverb')!);
editor.selectPreset('Orbiting Arpeggio');
const saved = editor.params();
editor.sync(saved);
```

Pass `clips: [{ name, url, group }]` at mount to list encoded audio files in the audition menu, grouped under `group`; the editor fetches and decodes each one when it is first picked, and the docs site lists its demo patterns this way. Pass `bufferFrames` at mount to size the live node's render-ahead buffer; `setBuffer(frames)` rebuilds the node and resumes playback, and `audioStats()` reports the frames in use, the added latency and late quanta. For a DAW-owned engine, pass `host: { set, reset }` at mount. `sync(params)` reflects incoming automation without echoing it to the host. `showAnalysis(frame, history?)` accepts host measurements. `resumePreview()` returns to the local source. `loadAudio(name, bytes, play?)` decodes an encoded file (WAV or MP3, for example) and makes it the audition source, as **Open audio file** does; the docs site loads its demo songs this way. `microphone(deviceId)` opens live input from one input device (`''` for the system default) and `microphone(null)` closes it; the docs site's Microphone menu lists the devices from `navigator.mediaDevices.enumerateDevices()`, which names them once the page may use the microphone. `destroy()` releases observers, MIDI listeners, mic tracks, worklet, context and worker. The compact rack entry is `defuss-reverb/ui/effects/reverb`; listen for the bubbling `reverb-reset` event when wiring its Clear button.

The cyan spectrum and magenta waveform are measured independently for input and mixed output. The output background draws the wet-only spectral history. The cursor on the right adjusts early reflections, diffusion (Density toward the top right, Echoes toward the bottom left) and dispersion; the decay time stays with the Decay knob, and the knob row carries Bloom while Brightness is the Post EQ's high-shelf handle; double-click its X or Y readout to type a position. The On/Off switch left of Undo sets Bypass: the dry signal keeps passing at unity while the reverb's share fades out with a 2 ms smoothing constant, and the reverb keeps running, so switching it back on brings back a live tail. The preset menu groups the factory programs by genre, and its arrows step through that order. In the frequency editor, Pre EQ shapes the reverb input, Decay EQ the decay rate per frequency and Post EQ the wet output; drag a band or use arrow keys to change its frequency and value. Shift makes a finer move. The Parameters panel exposes every scalar in physical units. [Analyzer, map and decay definitions](docs/modes.md)

## Verification and provenance

`make test` exercises both builds, every program, DAP rendering, irregular block sizes, MIDI, freeze, mix, reset, sidechain and the decay fit, then runs AddressSanitizer, UndefinedBehaviorSanitizer and an allocation counter across five sample rates. `make e2e` additionally needs uv, which fetches the pinned Python Playwright; set `CHROMIUM` to use an installed browser. `make measure` measures factory decay with NumPy and SciPy, and `make bench` times the DSP kernels on the current machine. [Architecture](ARCH.md)

[Verification results](docs/verification.md) · [Algorithm sources and licenses](NOTICE.md)
