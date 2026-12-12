# DAP and MIDI

The integration target is defuss-audio-processors 0.2.1 at commit `4a07a2c212946be8f8906093b37507db1f1e4794`; the peer range accepts every 0.x release from 0.1.1 (the target of release 0.1.0) on, since the processor ABI has not changed since 0.1.1; a host change that breaks it needs a new defuss-reverb release. Its public `defineProcessor(spec)` owns the offline loader, rack rings, worklet and patch-graph bridges. The standalone package imports that function in its DAP entry point and ships its own WASM. The independent graph entry and downloadable editor use their own loader. [Host tree](https://github.com/kyr0/defuss-audio-processors/tree/9ad8143bba87bdb033e47ea7d0be29d35771abcb) · [ABI header](https://github.com/kyr0/defuss-audio-processors/blob/9ad8143bba87bdb033e47ea7d0be29d35771abcb/wasm/abi.h)

| Contract | Implementation |
|---|---|
| npm entry | `defuss-reverb` and `defuss-reverb/effects/reverb` expose `spec`, `load`, `render`, `live`, `reverb` and the default processor |
| Host-independent entries | `defuss-reverb/bank` (`specs`, `presets` and the parameter types), `defuss-reverb/programs` (`getPreset`) and `defuss-reverb/midi` (`midiEvent` and the event helpers) import nothing from defuss-audio-processors at run time, so a host can build its own processor from `specs` and the Wasm URL of `defuss-reverb/graph` without a second copy of itself |
| Compact rack entry | `defuss-reverb/ui/effects/reverb` exports `processor`, `Figures({id})`, `bind(root,set)`. The returned function accepts a parameter snapshot and also exposes `showAnalysis` and `dispose` |
| Binary surface | The `dap_*` symbols in src/dsp/engine.cpp implement the upstream ABI. A fresh module instance owns one reverb. `WebAssembly.Module.imports()` returns an empty list |
| Buffers | 256 frames per planar buffer, fixed addresses after initialization. `dap_process(offset,frames)` supports any valid subrange, including one sample |
| Supported I/O | 8–192 kHz, one mono, two stereo or three L/R/key input planes. Two output planes. Finite values are clamped to registry bounds. Invalid audio samples become silence |
| Live | The DAP path uses the existing SAB control/audio rings. The Web Audio path uses direct AudioNode inputs and outputs, a bounded 4096-record interactive queue and an independent initial event list |
| Reset | Drop tails, gate histories, capture, crossfades and the loudness history of Gain compensation, whose gain restarts at 0 dB, while retaining parameters. Ring reset invalidates old samples by read horizon |
| Standalone analysis | `dap_wet(c)` returns a wet-only stereo plane after duck, width, EQ and output trim. `dap_applied_wet()` exposes the smoothed mix. `dap_sidechain(connected)` selects external key or automatic program level on the graph node |

The DAP ring clock counts processed input samples. Ordinary graph events use absolute AudioContext frames. `bindMidiInput(input,target,ctx,originFrame)` accepts a callback to subtract a DAP input origin. With graph input bridges use their first frame when established and account for any drops. For an embedded editor, `host.midiFrameAt(timestampMs)` optionally maps Web MIDI timestamps to the host clock. A host without this callback receives imperative MIDI edits at its next sample.

| MIDI 1.0 message | Mapping |
|---|---|
| Program Change 0–66 | Recall the corresponding zero-based factory program. Other program numbers are ignored |
| CC 91 | Wet = value / 127 |
| CC 74 | Brightness from −9 to +9 dB |
| CC 71 | Decay = 0.1 × 300^(value / 127) seconds |
| CC 1 | Modulation depth from 0 to 2 ms |
| CC 64 | Hold captured reverb for values of 64 and above and release below 64 |
| Note 60 | Note-on captures. Note-off or note-on with velocity zero releases |
| CC 120 / 123 | Release freeze |

`recorderEvents()` converts DAP MidiMessage seconds to sample frames. `transformerEvents()` converts DAP TimedMidi milliseconds. `midiEvent(bytes,frame,{channel})` translates a single message; channel is 1–16 and optional. Equal-frame records keep submission order. `sendMidi()` returns the control write's acceptance. A program recall updates the DSP's entire preset. For a host that caches individual knob or ramp origins, deliver the full `getPreset()` parameter snapshot to its control model, preserving its tempo, bypass and Gain compensation.

The core smooths dry/wet and trim changes with a 2 ms time constant. Predelay readheads crossfade for 25 ms. Preset, mode, size, diffusion or seed changes prepare a second preallocated voice and crossfade it over 65 ms. A later structural edit during that fade becomes the next target. Continuous decay, shelf, duck and wet-EQ changes preserve the active network's history. A hard reset cuts a tail on its scheduled sample.

Named parameters and bounds are generated into both binaries and TypeScript from the same registry. The checked-in reactors use Zig 0.14.1. The build drops the WASI diagnostic stream imports by substituting local BADF returns for those three filesystem descriptors. The audio path needs no environment, filesystem or host functions.
