# Architecture: defuss-reverb

This package is a stereo reverb engine and its browser integrations. One C++ engine compiles to two WebAssembly builds (scalar and SIMD128). TypeScript layers expose the engine as a defuss-audio-processors processor, as an ordinary AudioWorklet node, as an offline renderer and as a TSX editor. The package does not decode audio files, schedule a host's transport or manage audio devices: hosts and the browser do that.

## Why this design

- **One registry, two languages.** `scripts/tables.py` generates the C++ parameter table (`src/dsp/bank.hpp`) and the TypeScript one (`src/bank.ts`) from `presets/factory-v1.json`, `src/registry.json` and the decay calibration. Hand-kept tables in two languages drift; the test suite reads every field of all 60 programs back from the binary and compares them with the TypeScript values.
- **Checked-in WASM, reproducible.** Users and CI build the JavaScript without a C++ toolchain. `make wasm` rebuilds both binaries with Zig 0.14.1 and reproduces the checked-in files byte for byte; the script refuses any other Zig version.
- **Copied upstream code instead of a vendor checkout.** The CloudSeed modes use Ghost Note Audio's `LcgRandom` unchanged. A gitignored `vendor/` checkout left a clean clone unable to build, so the header lives in `src/dsp/cloudseed/` and its license in `licenses/`; every build checks both against their git blob hashes at the pinned upstream commit, and a gate rule rejects any new reference to `vendor/`.
- **Two audio paths.** The defuss-audio-processors path shares the host's rings and clock and needs a cross-origin-isolated page. The graph node (`defuss-reverb/graph`) owns its worklet and needs no isolation, which is what static hosts such as GitHub Pages offer; the browser suite runs it on a page without isolation headers.
- **A render worker ahead of the audio thread.** Rendering inside the AudioWorklet leaves 2.7 ms per 128-frame quantum at 48 kHz, so one slow quantum is audible. VERIFIED: in Node the SIMD build rendered a quantum in at most 0.96 ms (p99 0.22 ms) across modes, preset switches and continuous Size drags, so the margin is in single slow quanta rather than in average speed. On an isolated page the graph node therefore renders in a dedicated worker that runs a configurable buffer ahead (1024 frames, 21 ms by default) and wakes on `Atomics.notify`; the worklet only copies samples through ringbuf.js rings. A larger `latencyHint` on the AudioContext would only buffer the output device, not the rendering. Without isolation the node keeps rendering on the audio thread.
- **esbuild over a library bundler.** Besides ES modules the build must emit a self-contained worklet, an IIFE worker and a single HTML file with both WASM builds embedded. `scripts/build.mjs` does all four with esbuild.
- **Gain compensation in the engine, from defuss-audio-processors.** The output plays at the input's loudness by default, so a program or Bypass comparison judges sound, not level. The engine runs the package's BS.1770 loudness match on the mix before Output gain, from three unchanged header copies its author licensed to this project under MIT (NOTICE.md). Running it in the WASM rather than as a second worklet in the editor's graph means live playback, previews, exports, hosts and the self-contained demo all apply the same gain. VERIFIED: eight programs measured 0.9 to 5.2 LU quieter than their input without it and within 0.05 LU with it (docs/verification.md).
- **Freeze reverberates a fixed slice.** Pressing Freeze takes one slice of the return and loops it into the network instead of playing it out. The network smears the loop seam and every repetition into one field, and the base never changes until the release. Playing the slice out directly was the plausible alternative, but it replayed the capture's decay as a sag and a jump at every repetition. A random splicer kept the level but was heard as the freeze updating. VERIFIED: the frozen level moves about as much as the same program on a held chord (docs/verification.md).
- **A diffuse early field instead of discrete reflections.** The plate and feedback-network modes start their wet signal with velvet-noise sequences, one per ear, that run until the network's first pass arrives, then three allpasses. Discrete taps repeat the dry hit, which was reported as sounding like an added instrument rather than a room. VERIFIED: the former eight taps held up to 90% of a room's wet energy in 16 samples and left halls up to 256 dB silent before the first pass; the field holds at most 14% and dips at most 4 dB (`tests/core.test.mjs`).
- **New algorithms join the FDN instead of adding networks.** Velvet Hall and Shimmer Hall reuse the FDN's diffuser, lines, in-loop allpasses and loss filters and change only the feedback mixing or one stage of each path, so calibration, sleep, SIMD diffusion and the Space pad work for them unchanged. VERIFIED: Shimmer Hall's linear blend keeps the loop contracting for any input; an equal-power blend grew the tail by 20 dB per second at Shimmer 0.5 ([verification](docs/verification.md#research-modes)).

## How it works

```mermaid
flowchart LR
  json["presets + registry JSON"] --> tables["scripts/tables.py"]
  tables --> hpp["src/dsp/bank.hpp"]
  tables --> ts["src/bank.ts"]
  hpp --> zig["Zig 0.14.1"]
  zig --> wasm["wasm/reverb-scalar, reverb-simd"]
  ts --> esb["scripts/build.mjs (esbuild)"]
  wasm --> esb
  esb --> dist["dist/: index, graph, worklet, worker, ui"]
  esb --> demo["demo/defuss-reverb.html"]
  dist --> site["docs/lib/ + docs/src/main.tsx"]
```

- `src/dsp/engine.cpp` exports the `dap_*` ABI: fixed 256-frame planar buffers, `dap_set` and `dap_reset` at sample offsets, and a wet-only plane for analysis. Structural edits (program, mode, size, diffusion, seed) prepare a second preallocated voice and crossfade it over 65 ms.
- `src/kernel.ts` wraps one WASM instance. `src/worklet.ts` runs a kernel per AudioWorkletNode with a bounded 4096-record automation queue, or, on the threaded path, only moves samples; `src/rings.ts` holds both ends of the shared rings and `src/render-worker.ts` runs the kernel behind them; `src/offline-worker.ts` renders previews and WAV exports off the main thread; `src/decay.ts` renders impulse responses and fits T30 for the docs site.
- `src/ui/` is the editor. It drives the graph node for live audio and the worker for previews, and translates Web MIDI through `src/midi.ts`, the same function hosts call.
- The docs site (`docs/`) loads `docs/lib/`, a copy of the built package, through an import map, so it exercises the package the way a consumer loads it. `make docs` assembles it and `.github/workflows/pages.yml` deploys it.

## Operations

- **Configuration and policy:** No runtime configuration. Build and test tools read the keys in `.env.example` (server port, tool paths, report paths); `scripts/serve.mjs` validates `PORT` and its root directory at startup and exits with status 2 on a bad value or a taken pinned port; without `PORT` it moves from 47831 to a free port.
- **Deployment and scaling:** The package ships as an npm tarball (`bun pm pack`) whose `files` list excludes the docs site's songs and build output. The docs site deploys to GitHub Pages on every push to `main`.
- **Complexity and resources:** An instance whose input has been silent and whose network has fallen below −120 dB sleeps until the next non-silent sample, which cuts its idle cost by 95% (`docs/verification.md`); the editor stops analysing and drawing while it is off-screen. WASM memory is fixed after `dap_init`; the tests assert that processing never grows it, and the native suite counts zero allocations after initialization. `make bench` times each mode for scalar and SIMD; `docs/verification.md` holds the release measurement.
- **Reliability and SRE:** Non-finite input samples become silence and non-finite parameter values are ignored. A full automation queue rejects the new record and reports an error event. On the threaded path a late worker costs silent quanta, counted by `underruns()`; the worklet then drops the backlog so the delay returns to the configured buffer (`tests/rings.test.mjs` drives both ends with the real WASM). The native suite runs AddressSanitizer and UndefinedBehaviorSanitizer at 8 to 192 kHz.
- **Observability:** `make start` serves the docs site and appends one ISO-8601 line per server event to `var/log/docs.stdout` (`make log`). Worklet and render-worker failures surface as the node's `error` event or the `onError` callback; `underruns()` and the editor's `audioStats()` expose late quanta.

## Security and privacy

The engine accepts only numbers through its ABI; bounds are clamped in C++. The development server binds to 127.0.0.1 and refuses paths outside its root. The editor reads local audio files and the microphone inside the browser and sends nothing over the network; besides the WASM fetch it requests only the clip URLs a host passes, when one is picked; the docs site fetches its demo songs and patterns from its own origin. No secrets are involved. Microphone audio is processed in the browser and neither stored nor transmitted. The editor stores favorite program numbers in `localStorage` under `defuss-reverb:favorites` and no other data. On the docs site, `docs/coi.js` registers a service worker that adds cross-origin isolation headers to same-origin responses only, and keeps a one-reload flag in `sessionStorage` under `defuss-reverb:coi-reload`.
