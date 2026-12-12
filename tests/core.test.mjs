import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngine } from 'defuss-audio-processors';
import reverb, {
  processorFor,
  Kernel,
  presets,
  modes,
  genres,
  specs,
  getPreset,
  initialPreset,
  parameterIds,
  recorderEvents,
  transformerEvents,
  midiEvent,
  sendMidi,
  supportsSimd,
} from '../dist/index.js';
import { energyDecay, impulseResponse, t30, targetDecay } from '../dist/decay.js';
import { render as loudnessMeter } from 'defuss-audio-processors/analysis/loudness_meter';
const module = await reverb.load();
const energy = (a) => a.reduce((s, v) => s + v * v, 0);
function input(n) {
  let seed = 19;
  return Array.from({ length: 2 }, () =>
    Float32Array.from({ length: n }, (_, i) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return i < n * 0.28 ? (seed / 2147483648 - 1) * 0.27 : 0;
    }),
  );
}
function direct(
  mod,
  params,
  frames,
  blocks = [256],
  events = [],
  ch = 2,
  sr = 48000,
  signal = input(frames),
) {
  const k = new Kernel(mod, sr, ch, params),
    result = Array.from({ length: 4 }, () => new Float32Array(frames));
  const memory = k.dsp.memory.buffer;
  let index = 0,
    ei = 0;
  for (let off = 0; off < frames; ) {
    const n = Math.min(frames - off, blocks[index++ % blocks.length]),
      end = off + n;
    for (let c = 0; c < ch; c++) k.input[c].set((signal[c] ?? signal[0]).subarray(off, end));
    let p = off;
    while (p < end) {
      while (ei < events.length && events[ei].frame === p) {
        const e = events[ei++];
        if (e.reset) k.dsp.dap_reset();
        else k.set(e.param, e.value);
      }
      const until = Math.min(end, events[ei]?.frame ?? end);
      k.dsp.dap_process(p - off, until - p);
      p = until;
    }
    [k.output[0], k.output[1], k.wet[0], k.wet[1]].forEach((a, c) => result[c].set(a.subarray(0, n), off));
    off = end;
  }
  assert.equal(k.dsp.memory.buffer, memory);
  return result;
}
test('real DAP spec, stable banks and both zero-import builds', async () => {
  assert.equal(presets.length, 67);
  assert.equal(new Set(presets.map((x) => x.id)).size, 67);
  assert.equal(modes.length, 12);
  assert.equal(getPreset('Luminous Hall').preset, initialPreset);
  assert.equal(getPreset('supersaw-cathedral').decay, 5.5);
  assert.equal(specs.length, 57);
  // Appended parameters keep every earlier ABI index.
  assert.deepEqual(
    [
      parameterIds.wet,
      parameterIds.bypass,
      parameterIds.preLowHz,
      parameterIds.preHighDb,
      parameterIds.shimmer,
      parameterIds.gainMatch,
    ],
    [28, 47, 48, 54, 55, 56],
  );
  for (const name of ['scalar', 'simd']) {
    const m = await processorFor(name).load();
    assert.deepEqual(WebAssembly.Module.imports(m), []);
    const h = new WebAssembly.Instance(m).exports;
    assert.equal(h.dap_simd(), +(name === 'simd'));
    assert.equal(h.dap_init(48000, 4, 0), -2);
    assert.equal(h.dap_init(48000, 2, 0), 0);
    assert.equal(h.dap_init(48000, 2, 0), -1);
    assert.equal(h.dap_param_count(), specs.length);
    assert.equal(h.dap_input_channels(), 2);
    assert.equal(h.dap_output_channels(), 2);
    h.dap_set(parameterIds.wet, 100);
    assert.equal(h.dap_get(parameterIds.wet), 1);
    h.dap_set(parameterIds.wet, NaN);
    assert.equal(h.dap_get(parameterIds.wet), 1);
  }
  assert.equal(reverb.spec.wasm.href.includes('simd'), supportsSimd());
});
test('all 67 presets produce finite stereo wet output; scalar and SIMD agree samplewise', async () => {
  const scalar = await processorFor('scalar').load(),
    simd = await processorFor('simd').load();
  const sr = 32000,
    n = (sr * 0.8) | 0,
    signal = input(n);
  for (const p of presets) {
    const pars = { preset: p.params.preset, wet: 1 };
    const a = direct(scalar, pars, n, [256], [], 2, sr, signal),
      b = direct(simd, pars, n, [256], [], 2, sr, signal);
    for (let ch = 0; ch < 2; ch++) {
      assert.ok(energy(a[ch]) > 1e-8, p.id);
      for (let j = 0; j < n; ++j)
        assert.ok(Number.isFinite(a[ch][j]) && Math.abs(a[ch][j] - b[ch][j]) < 4e-6, p.id + ' ' + j);
    }
  }
});
test('host render, fixed-sidechain, tail frames and event ordering match arbitrary block partitions', async () => {
  const n = 52139,
    sr = 44100,
    src = input(n),
    source = src.concat([Float32Array.from({ length: n }, (_, i) => (i % 1000 < 300 ? 0.9 : 0))]);
  const params = { preset: initialPreset, wet: 0.6, duck: 9 };
  const events = [
    { frame: 133, param: 'wet', value: 0.2 },
    { frame: 1777, param: 'midRatio', value: 1.55 },
    { frame: 2222, param: 'spaceX', value: 0.78 },
    { frame: 3800, param: 'mode', value: 7 },
    { frame: 3850, param: 'mode', value: 1 },
    { frame: 12001, param: 'mode', value: 8 },
    { frame: 17112, param: 'freeze', value: 1 },
    { frame: 21123, param: 'freeze', value: 0 },
    { frame: 28123, reset: true },
    { frame: 28123, param: 'eqMidDb', value: -7 },
  ];
  const a = direct(module, params, n, [13, 1, 77, 256, 2, 111], events, 3, sr, source);
  const b = await reverb.render({ sampleRate: sr, input: source, params, events, tail: 0.01 });
  assert.equal(b.length, 2);
  assert.equal(b[0].length, n + Math.round(0.01 * sr));
  assert.deepEqual(a[0], b[0].slice(0, n));
  assert.deepEqual(a[1], b[1].slice(0, n));
});
test('dry identity mono/stereo; zero wet plane after reset; sidechain controls return gain', async () => {
  const sr = 48000,
    n = 33733,
    src = input(n);
  const mono = await reverb.render({ sampleRate: sr, input: [src[0]], params: { wet: 0, preHighDb: 12, preLowDb: -12 } });
  assert.deepEqual(mono[0], src[0]);
  assert.deepEqual(mono[1], src[0]);
  const bypass = await reverb.render({
    sampleRate: sr,
    input: src,
    params: { inputGain: 12, outputGain: 8, bypass: 1 },
  });
  assert.deepEqual(bypass, src);
  // Gain compensation off: held for the whole render, the ducked return would be raised back to the input's loudness.
  const silent = new Float32Array(n),
    lo = direct(module, { wet: 1, duck: 12, gainMatch: 0 }, n, [256], [], 3, sr, [src[0], src[1], silent]);
  const hi = direct(module, { wet: 1, duck: 12, gainMatch: 0 }, n, [256], [], 3, sr, [
    src[0],
    src[1],
    new Float32Array(n).fill(1),
  ]);
  assert.ok(energy(hi[0]) < energy(lo[0]) * 0.25);
  const e = direct(module, { preset: 4, wet: 1 }, n, [256], [{ frame: 20000, reset: true }], 2, sr, src);
  assert.equal(energy(e[0].subarray(20000)), 0);
});
test('freeze sustains and releases; gated mode closes; each spectral control changes the return', () => {
  const sr = 32000,
    n = sr * 4,
    src = input(n);
  const p = { preset: 40, mode: 8, preDelay: 0, captureMs: 500, wet: 1, decay: 0.35 };
  const freeze = direct(
    module,
    p,
    n,
    [256],
    [
      { frame: sr, param: 'freeze', value: 1 },
      { frame: sr * 3, param: 'freeze', value: 0 },
    ],
    2,
    sr,
    src,
  )[0];
  const normal = direct(module, p, n, [256], [], 2, sr, src)[0];
  assert.ok(energy(freeze.subarray(sr * 2, sr * 3)) > 100 * energy(normal.subarray(sr * 2, sr * 3)) + 1e-6);
  assert.ok(energy(freeze.subarray(n - 4000)) < energy(freeze.subarray(sr * 2, sr * 2 + 4000)) * 0.02);
  const gated = direct(module, { ...p, mode: 9, gateHold: 80, gateRelease: 40 }, n, [256], [], 2, sr, src)[0];
  assert.equal(energy(gated.subarray(sr * 2)), 0);
  // Regression: a freeze engaged while the input plays must outlive the input in the gated mode too.
  const held = direct(
    module,
    { ...p, mode: 9, gateHold: 80, gateRelease: 40 },
    n,
    [256],
    [{ frame: sr, param: 'freeze', value: 1 }],
    2,
    sr,
    src,
  )[0];
  assert.ok(energy(held.subarray(sr * 2, sr * 3)) > 1e-3, 'gated freeze fell silent after the input');
  const f = 22051,
    stim = input(f),
    common = { preset: initialPreset, wet: 1 };
  const ref = direct(module, common, f, [256], [], 2, sr, stim)[0];
  for (const [name, value] of Object.entries({
    eqLowDb: -8,
    eqMidDb: 8,
    eqHighDb: -7,
    lowRatio: 0.3,
    midRatio: 0.4,
    highRatio: 0.3,
    spaceY: 0.9,
    spaceX: 0.8,
    clarity: 0.1,
    distance: 0.9,
    brightness: -6,
    preLowDb: -8,
    preMidDb: 8,
    preHighDb: -7,
  })) {
    const a = direct(module, { ...common, [name]: value }, f, [256], [], 2, sr, stim)[0];
    let diff = 0;
    for (let j = 0; j < f; j++) diff += (a[j] - ref[j]) ** 2;
    assert.ok(diff > 1e-7, name);
  }
});
test('MIDI supports DAP recorder seconds, transformer milliseconds and control ring frames', () => {
  const cc = Uint8Array.of(0xb2, 91, 127);
  assert.equal(recorderEvents([{ time: 0.125, data: cc }], 48000)[0].frame, 6000);
  assert.deepEqual(
    recorderEvents([{ time: 0.125, data: cc }], 48000),
    transformerEvents([{ time: 125, data: cc }], 48000),
  );
  assert.equal(midiEvent(cc, 1, { channel: 1 }), null);
  assert.equal(midiEvent(cc, 1, { channel: 3 }).value, 1);
  assert.equal(midiEvent([0xc0, 50], 17).param, 'preset');
  assert.equal(midiEvent([0xc0, 90], 17), null);
  assert.equal(midiEvent([0x90, 60, 0], 17).value, 0);
  assert.equal(midiEvent([0x90, 60, 127], 17).value, 1);
  assert.equal(midiEvent([0x90, 59, 127], 17), null);
  const calls = [];
  assert.ok(
    sendMidi(
      {
        set(...args) {
          calls.push(args);
          return true;
        },
      },
      cc,
      35,
    ),
  );
  assert.deepEqual(calls, [['wet', 1, 35]]);
});
test('host Engine handles boundary rates, mono normalization and reset at frame zero', () => {
  for (const sampleRate of [8000, 44100, 48000, 96000, 192000]) {
    const e = createEngine(reverb.spec, module, sampleRate, 1, { preset: initialPreset, wet: 0 });
    assert.equal(e.inputs.length, 1);
    assert.equal(e.outputs.length, 2);
    e.inputs[0][0] = 0.5;
    e.process(11);
    assert.equal(e.outputs[1][0], 0.5);
  }
});
test('program recall preserves host tempo and bypass; factory indices are stable and balanced', () => {
  const k = new Kernel(module, 48000, 2, { tempo: 112, bypass: 1 });
  k.set('preset', 59);
  assert.equal(k.dsp.dap_get(parameterIds.tempo), 112);
  assert.equal(k.dsp.dap_get(parameterIds.bypass), 1);
  assert.equal(k.dsp.dap_get(parameterIds.mode), 9);
  // Six programs per mode, plus program 60, Trance Mega Space, the largest Trance Space setting; the two modes added
  // in 0.2 (Velvet Hall, Shimmer Hall) start with three each.
  const count = { 'trance-space': 7, 'velvet-hall': 3, 'shimmer-hall': 3 };
  for (const mode of modes) assert.equal(presets.filter((p) => p.mode === mode).length, count[mode] ?? 6, mode);
  assert.equal(presets[60].params.size, 2.5);
  // Every program belongs to one of the listed genres, and no genre is empty.
  for (const g of genres) assert.ok(presets.some((p) => p.genre === g), g);
  assert.ok(presets.every((p) => genres.includes(p.genre)));
  assert.deepEqual(
    presets.slice(50).map((p) => p.name),
    [
      'Luminous Hall',
      'Silver 909 Splash',
      'Wide Vocal Silk',
      'Midnight FM Plate',
      'Afterhours Supersaw',
      'Warm Rhodes Chamber',
      'Telecaster Live Room',
      'Orbiting Arpeggio',
      'Frozen Piano Halo',
      'Sixteenth Snare Gate',
      'Trance Mega Space',
      'Velvet Grand Hall',
      'Velvet Vocal Hall',
      'Velvet Cinema Hall',
      'Shimmer Breakdown',
      'Octave Shimmer Pad',
      'Shimmer Lead Halo',
    ],
  );
});
test('all packaged programs and all 57 fields agree between JSON-derived UI and binary', () => {
  const k = new Kernel(module, 48000);
  for (const p of presets) {
    k.set('preset', p.params.preset);
    for (const s of specs)
      assert.equal(k.dsp.dap_get(parameterIds[s.name]), Math.fround(p.params[s.name]), p.name + '/' + s.name);
  }
  const other = new Kernel(module, 48000);
  k.set('wet', 0);
  assert.equal(other.dsp.dap_get(parameterIds.wet), Math.fround(0.55));
});
test('SIMD and scalar remain finite at boundary sample rates with moving reads near ring wraps', async () => {
  const modules = await Promise.all(['scalar', 'simd'].map((name) => processorFor(name).load()));
  for (const sr of [8000, 96000, 192000]) {
    const n = Math.ceil(sr * 0.43),
      data = input(n);
    const ks = modules.map((m) => new Kernel(m, sr, 2));
    for (const mode of [0, 4, 7]) {
      for (const k of ks) {
        for (const [name, value] of Object.entries({
          mode,
          size: 0.6,
          preDelay: 0,
          tempo: 300,
          preBeats: 0,
          diffusion: 0.98,
          wet: 1,
          modDepth: 2,
          modRate: 1.2,
          lowRatio: 4,
          highRatio: 4,
          midRatio: 4,
        }))
          k.set(name, value);
        k.dsp.dap_reset();
      }
      let energy = 0;
      for (let pos = 0; pos < n; ) {
        const count = Math.min(127, n - pos);
        for (const k of ks) {
          data.forEach((v, c) => k.input[c].set(v.subarray(pos, pos + count)));
          k.dsp.dap_process(0, count);
        }
        for (let i = 0; i < count; ++i) {
          const a = ks[0].output[0][i],
            b = ks[1].output[0][i];
          assert.ok(Number.isFinite(a) && Math.abs(a - b) < 5e-6);
          energy += a * a;
        }
        pos += count;
      }
      assert.ok(energy > 1e-8);
    }
  }
});
test('MIDI CC map follows the host contract table', () => {
  const cc = (n, v) => midiEvent([0xb0, n, v], 0);
  assert.deepEqual([cc(91, 0).value, cc(91, 127).value], [0, 1]);
  assert.deepEqual([cc(74, 0).value, cc(74, 127).value], [-9, 9]);
  assert.equal(cc(71, 0).value, 0.1);
  assert.ok(Math.abs(cc(71, 127).value - 30) < 1e-9);
  assert.deepEqual([cc(1, 0).param, cc(1, 127).value], ['modDepth', 2]);
  assert.deepEqual([cc(64, 63).value, cc(64, 64).value], [0, 1]);
  for (const n of [120, 123]) assert.deepEqual([cc(n, 0).param, cc(n, 0).value], ['freeze', 0]);
  assert.equal(cc(7, 100), null);
  assert.equal(midiEvent([0xb0, 91, 128], 0), null);
  assert.equal(midiEvent([0xf8], 0), null);
});
test('decay fit recovers a known exponential; the Decay parameter lengthens the measured tail', async () => {
  const sr = 48000,
    rt60 = 2;
  let seed = 7;
  const tail = Float32Array.from({ length: sr * 3 }, (_, i) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed / 2147483648 - 1) * 10 ** ((-3 * i) / sr / rt60);
  });
  const fit = t30(energyDecay([tail]), sr);
  assert.ok(Math.abs(fit.seconds - rt60) / rt60 < 0.02, String(fit.seconds));
  assert.ok(fit.r2 > 0.99);
  assert.equal(t30(energyDecay([new Float32Array(4096)]), sr), null);
  const measure = async (decay) => {
    const p = { ...getPreset('Luminous Hall'), decay };
    const planes = await impulseResponse(module, p, sr, Math.round(sr * (1.9 * targetDecay(p) + 1)));
    return t30(energyDecay(planes), sr).seconds;
  };
  const [short, long] = [await measure(1), await measure(4)];
  assert.ok(short > 0 && long > 2 * short, short + ' ' + long);
});
test('Size and Width reach 2.5 in every mode; both builds stay finite and agree', async () => {
  const [scalar, simd] = await Promise.all(['scalar', 'simd'].map((name) => processorFor(name).load()));
  const sr = 48000,
    n = sr / 2,
    signal = input(n);
  const k = new Kernel(scalar, sr);
  k.set('size', 3);
  k.set('width', 3);
  assert.deepEqual([k.dsp.dap_get(parameterIds.size), k.dsp.dap_get(parameterIds.width)], [2.5, 2.5]);
  for (let mode = 0; mode < modes.length; mode++) {
    const params = { preset: initialPreset, mode, size: 2.5, width: 2.5, wet: 1, preMidDb: 6 };
    const a = direct(scalar, params, n, [256], [], 2, sr, signal),
      b = direct(simd, params, n, [256], [], 2, sr, signal);
    assert.ok(energy(a[0]) > 1e-8, 'silent mode ' + mode);
    for (let j = 0; j < n; j++) assert.ok(Number.isFinite(a[0][j]) && Math.abs(a[0][j] - b[0][j]) < 5e-6, mode + ' ' + j);
  }
});

test('switching the reverb off and on adds no step beyond the slope of the dry signal', () => {
  const sr = 48000,
    n = sr * 4,
    p = presets.findIndex((x) => x.name === 'Supersaw Cathedral');
  const render = (toggle, gainMatch) => {
    const k = new Kernel(module, sr, 2, { preset: p, gainMatch });
    const out = new Float32Array(n);
    for (let at = 0, q = 0; at < n; at += 128, q++) {
      // From 1 s on, the switch flips every 250 ms (94 quanta), mid-tail.
      if (toggle && at >= sr && q % 94 === 0) k.set('bypass', k.dsp.dap_get(parameterIds.bypass) ? 0 : 1);
      for (const x of k.input) for (let i = 0; i < 128; i++) x[i] = 0.5 * Math.sin((2 * Math.PI * 220 * (at + i)) / sr);
      k.dsp.dap_process(0, 128);
      out.set(k.output[0].subarray(0, 128), at);
    }
    return out;
  };
  const step = (a) => a.subarray(sr).reduce((m, v, i, b) => (i ? Math.max(m, Math.abs(v - b[i - 1])) : m), 0);
  // The dry sine's own largest step is 2π·220/48000·0.5 ≈ 0.0144; a click would exceed it.
  const dry = 2 * Math.PI * (220 / sr) * 0.5;
  assert.ok(step(render(true, 0)) <= Math.max(step(render(false, 0)), dry) * 1.001);
  // With Gain compensation the matched gain and the wet crossfade ramp together over 2 ms, and their product
  // overshoots the larger slope by 1.2% (measured); a hard switch would step 30 to 60 times the slope.
  assert.ok(step(render(true, 1)) <= Math.max(step(render(false, 1)), dry) * 1.02);
});

test('Gain compensation, on by default, plays the output at the input loudness and survives program changes', async () => {
  const sr = 48000,
    n = sr * 12;
  let seed = 5,
    lp = 0;
  const noise = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5;
  // Decaying bursts every 0.5 s, part lowpassed, about -28 LUFS: a plucked part with gaps for the tails.
  const source = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    lp += 0.2 * (noise() - lp);
    source[i] = 0.25 * Math.exp(-9 * ((i % (sr / 2)) / sr)) * (0.4 * noise() + 2.5 * lp);
  }
  // Integrated loudness (EBU R 128) from 4 s on, after the 3 s matching window has filled.
  const lufs = async (planes) => {
    const r = await loudnessMeter({ sampleRate: sr, input: planes.map((x) => x.subarray(4 * sr)) });
    return r[2][r[2].length - 1];
  };
  const reference = await lufs([source, source]);
  for (const name of ['Luminous Hall', 'Aurora Pad Drift', '909 Hat Room', 'Shimmer Breakdown']) {
    assert.equal(getPreset(name).gainMatch, 1, name);
    const on = direct(module, getPreset(name), n, [256], [], 2, sr, [source, source]),
      off = direct(module, { ...getPreset(name), gainMatch: 0 }, n, [256], [], 2, sr, [source, source]);
    const matched = (await lufs(on.slice(0, 2))) - reference,
      raw = (await lufs(off.slice(0, 2))) - reference;
    // Measured within 0.05 LU on, and 0.9 to 5.2 LU quieter off (Luminous Hall -5.2).
    assert.ok(Math.abs(matched) < 0.5, `${name}: ${matched.toFixed(2)} LU from the input with Gain compensation`);
    if (name === 'Luminous Hall') assert.ok(raw < -2, `the check discriminates: ${raw.toFixed(2)} LU without it`);
  }
  const k = new Kernel(module, sr, 2, { preset: initialPreset, gainMatch: 0 });
  k.set('preset', 21);
  k.dsp.dap_process(0, 128);
  assert.equal(k.dsp.dap_get(parameterIds.gainMatch), 0, 'a program change keeps Gain compensation, like Bypass');
});

/** Correlation of the fine spectral structure (dB minus its 1/3-octave mean, 300 Hz to 6 kHz) of two consecutive
 * 0.34 s windows of a tail, from where its energy has fallen 10 dB. A diffuse tail has independent fine structure
 * (near 0); fixed resonances, heard as a metallic ring, repeat in both windows (toward 1). */
function persistence(x, sr) {
  const n = 16384, e = new Float64Array(x.length);
  let acc = 0; for (let i = x.length - 1; i >= 0; i--) e[i] = acc += x[i] * x[i];
  const start = e.findIndex((v) => v < e[0] * 0.1); // -10 dB on the energy decay
  const spectrum = (from) => {
    const re = new Float64Array(n), im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = x[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
    for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
    for (let len = 2; len <= n; len <<= 1) { const a = (-2 * Math.PI) / len;
      for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) { const c = Math.cos(a * k), s = Math.sin(a * k), p = i + k, q = p + len / 2;
        const tr = re[q] * c - im[q] * s, ti = re[q] * s + im[q] * c; re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti; } }
    const db = Float64Array.from({ length: n / 2 }, (_, k) => 10 * Math.log10(re[k] ** 2 + im[k] ** 2 + 1e-30));
    const lo = Math.ceil((300 * n) / sr), hi = Math.floor((6000 * n) / sr), out = [];
    for (let k = lo; k < hi; k++) { const a = Math.floor(k * 2 ** (-1 / 6)), b = Math.ceil(k * 2 ** (1 / 6)); let m = 0; for (let j = a; j <= b; j++) m += db[j]; out.push(db[k] - m / (b - a + 1)); }
    return out;
  };
  const A = spectrum(start), B = spectrum(start + n), mean = (v) => v.reduce((s, x) => s + x, 0) / v.length;
  const ma = mean(A), mb = mean(B); let sab = 0, saa = 0, sbb = 0;
  A.forEach((a, i) => { sab += (a - ma) * (B[i] - mb); saa += (a - ma) ** 2; sbb += (B[i] - mb) ** 2; });
  return sab / Math.sqrt(saa * sbb);
}
test('tails have no persistent resonances: the bloom comb and sparse loops stay gone', async () => {
  // 0.1.0 measured 0.50, 0.39, 0.39, 0.66 and 0.94 here; the allpass bloom, in-loop allpasses, modulation floors and
  // the small spaces' second allpass brought them to 0.15, 0.10, 0.07, 0.08 and 0.10.
  for (const name of ['Luminous Hall', 'JV String Hall', 'Euphoric Lead', 'Choir Chamber', 'Garage Drum Room']) {
    const ir = await impulseResponse(module, getPreset(name), 48000, 48000 * 3);
    const r = persistence(ir[0], 48000);
    assert.ok(r < 0.25, name + ' persistence ' + r.toFixed(2));
  }
});

test('the Space pad moves diffusion, not the decay time, and never rebuilds the network', async () => {
  const sr = 48000,
    p = getPreset('Luminous Hall');
  const fit = async (spaceX, spaceY) => {
    const planes = await impulseResponse(module, { ...p, spaceX, spaceY }, sr, sr * 8);
    return { planes, seconds: t30(energyDecay(planes), sr).seconds };
  };
  const centre = await fit(0.5, 0.5),
    density = await fit(1, 0),
    echoes = await fit(0, 1);
  // The Decay knob alone sets the decay time: the diagonal corners stay within 8% of the centre.
  for (const corner of [density, echoes]) assert.ok(Math.abs(corner.seconds / centre.seconds - 1) < 0.08, corner.seconds);
  let change = 0;
  for (let i = 0; i < sr; i++) change += Math.abs(density.planes[0][i] - echoes.planes[0][i]);
  assert.ok(change > 1, 'diffusion along the diagonal changes the response');
  // A rebuild would restart the tail from silence (as a Size change does); moving the cursor keeps it sounding.
  const level = (param, value) => {
    const k = new Kernel(module, sr, 2, p),
      out = new Float32Array(sr);
    for (let at = 0; at < sr; at += 128) {
      if (at === 24064) k.set(param, value);
      for (const x of k.input) x.fill(0);
      if (!at) k.input[0][0] = k.input[1][0] = 0.5;
      k.dsp.dap_process(0, 128);
      out.set(k.wet[0].subarray(0, 128), at);
    }
    const rms = (a, b) => Math.sqrt(out.subarray(a, b).reduce((s, v) => s + v * v, 0) / (b - a));
    return rms(24064 + 2400, 24064 + 4800) / rms(24064 - 2400, 24064);
  };
  assert.ok(level('spaceX', 0.95) > 0.5, 'cursor move kept the tail');
  assert.ok(level('size', 2) < 0.5, 'a structural change restarts it, so the check discriminates');
});

test('Freeze reverberates one fixed slice: as steady as a held chord, at the press level, deaf to new input', () => {
  // VERIFIED defects of former builds: a direct loop of the capture sagged 6 dB and jumped back every 1.4 s (Luminous
  // Hall) and fell 188 dB silent when pressed before the capture filled (Hold the Breakdown); a random splicer kept
  // the level but changed its base all the time, heard as the freeze updating. Ducking is off here: it moves the
  // output with new input by design.
  const sr = 48000,
    n = sr * 10,
    press = 71936, // 1.5 s, half a second after the chord stops
    chord = (t, c) => 0.08 * [220, 277.2, 329.6, 440].reduce((s, f) => s + Math.sin(2 * Math.PI * f * t * (1 + 0.002 * c)), 0);
  const render = (name, { freeze = true, held = false, after = () => 0, gainMatch = 0 } = {}) => {
    const k = new Kernel(module, sr, 2, { ...getPreset(name), wet: 1, gainMatch, duck: 0 }),
      y = [new Float32Array(n), new Float32Array(n)];
    for (let at = 0; at < n; at += 128) {
      if (freeze && at === press) k.set('freeze', 1);
      for (let c = 0; c < 2; c++)
        for (let i = 0; i < 128; i++) {
          const t = (at + i) / sr;
          k.input[c][i] = t < 1 || held ? chord(t, c) : at + i >= press + 3072 ? after(at + i, c) : 0;
        }
      k.dsp.dap_process(0, 128);
      y[0].set(k.output[0].subarray(0, 128), at);
      y[1].set(k.output[1].subarray(0, 128), at);
    }
    return y;
  };
  // Both channels, as loudness is heard: the test chord is detuned 0.2% between them, so each one alone beats.
  const level = (y, a, b) => 10 * Math.log10((energy(y[0].subarray(a, b)) + energy(y[1].subarray(a, b))) / (b - a) + 1e-20);
  const frames = (y, size) => {
    const db = [];
    for (let s = 3 * sr; s + size <= n; s += size) db.push(level(y, s, s + size));
    return db;
  };
  const spread = (db) => {
    const mean = db.reduce((a, b) => a + b) / db.length;
    return Math.sqrt(db.reduce((a, b) => a + (b - mean) ** 2, 0) / db.length);
  };
  for (const name of ['Luminous Hall', 'Hold the Breakdown', 'Euphoric Lead']) {
    const frozen = render(name),
      live = spread(frames(render(name, { freeze: false, held: true }), 2400)),
      wobble = spread(frames(frozen, 2400));
    // The network keeps its own motion on the frozen slice; it must not add a loop envelope on top.
    assert.ok(wobble < live + 1, `${name} frozen 50 ms spread ${wobble.toFixed(2)} dB, held chord ${live.toFixed(2)} dB`);
    const quarter = frames(frozen, 12000),
      median = [...quarter].sort((a, b) => a - b)[quarter.length >> 1];
    assert.ok(Math.min(...quarter) > median - 8, `${name} frozen drops ${(median - Math.min(...quarter)).toFixed(1)} dB`);
    const before = level(frozen, press - 9600, press),
      held = 10 * Math.log10(quarter.reduce((a, v) => a + 10 ** (v / 10), 0) / quarter.length);
    assert.ok(Math.abs(held - before) < 3, `${name} holds ${held.toFixed(1)} dB after ${before.toFixed(1)} dB at the press`);
    // A click is a sample step far beyond the signal's own; a Gaussian signal's largest of 336,000 steps is near 4.6.
    let big = 0,
      sum = 0;
    for (let i = 3 * sr; i < n; i++) {
      const d = Math.abs(frozen[0][i] - frozen[0][i - 1]);
      big = Math.max(big, d);
      sum += d * d;
    }
    assert.ok(big / Math.sqrt(sum / (n - 3 * sr)) < 8, `${name} frozen step crest ${(big / Math.sqrt(sum / (n - 3 * sr))).toFixed(1)}`);
  }
  // Frozen, new input reaches neither the network nor Gain compensation: loud noise leaves the output unchanged.
  let seed = 1;
  const noise = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32 - 0.5);
  const quiet = render('Hold the Breakdown', { gainMatch: 1 }),
    loud = render('Hold the Breakdown', { gainMatch: 1, after: noise });
  for (let c = 0; c < 2; c++) assert.deepEqual(loud[c].subarray(press + 3072), quiet[c].subarray(press + 3072));
});

test('a silent engine sleeps, and sleeping is inaudible: late hits, long predelays, gated tails and Freeze', () => {
  const sr = 48000;
  const run = (k, seconds, source = () => 0, wet) => {
    for (let at = 0; at < sr * seconds; at += 128) {
      k.input.forEach((x, c) => x.forEach((_, j) => (x[j] = source(at + j, c))));
      k.dsp.dap_process(0, 128);
      if (wet) wet.push(...k.wet[0].subarray(0, 128));
    }
  };
  let seed = 9;
  const burst = (frame) => (frame < 4800 ? ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 31 - 1) * 0.3 : 0);
  const energy = (a) => a.reduce((s, v) => s + v * v, 0);
  // The second hit, after 40 s of silence, sounds like the first: nothing of the old tail or the sleep is heard.
  for (const [name, extra] of [['Luminous Hall', {}], ['Gated 909 Snare', {}], ['Luminous Hall', { preBeats: 1, tempo: 60 }]]) {
    // Gain compensation off: it learns from the first hit, so the second would play louder by design.
    const k = new Kernel(module, sr, 2, { ...getPreset(name), ...extra, gainMatch: 0 }),
      first = [],
      second = [];
    run(k, 3, burst, first);
    run(k, 40);
    run(k, 3, burst, second);
    const ratio = energy(second) / energy(first);
    assert.ok(ratio > 0.9 && ratio < 1.1, name + ' second hit energy ratio ' + ratio.toFixed(3));
  }
  // Freeze keeps a held tail running through any silence.
  const frozen = new Kernel(module, sr, 2, getPreset('Hold the Breakdown')),
    end = [];
  run(frozen, 1, (f) => burst(f % 4800));
  frozen.set('freeze', 1);
  run(frozen, 30);
  run(frozen, 1, undefined, end);
  assert.ok(energy(end) > 1e-3, 'frozen tail kept sounding');
  // Sleeping saves the work: 10 s of silence after a long decay costs far less than 10 s of signal.
  const timed = (k, source) => {
    const t = performance.now();
    run(k, 10, source);
    return performance.now() - t;
  };
  const idle = new Kernel(module, sr, 2, getPreset('Luminous Hall')),
    busy = new Kernel(module, sr, 2, getPreset('Luminous Hall'));
  run(idle, 60);
  const quiet = Math.min(timed(idle), timed(idle)),
    loud = Math.min(timed(busy, (f, c) => 0.2 * Math.sin((f + c) * 0.05)), timed(busy, (f, c) => 0.2 * Math.sin((f + c) * 0.05)));
  assert.ok(quiet < 0.35 * loud, 'silent ' + quiet.toFixed(1) + ' ms vs playing ' + loud.toFixed(1) + ' ms');
});

/** Octave-band T30: two one-octave RBJ bandpass biquads in series, then the Schroeder fit of src/decay.ts. */
function bandT30(planes, sr, hz) {
  const w = (2 * Math.PI * hz) / sr,
    alpha = Math.sin(w) * Math.sinh((Math.LN2 / 2) * (w / Math.sin(w))),
    a0 = 1 + alpha,
    b0 = alpha / a0,
    b2 = -alpha / a0,
    a1 = (-2 * Math.cos(w)) / a0,
    a2 = (1 - alpha) / a0;
  const filtered = planes.map((x) => {
    const y = Float64Array.from(x);
    for (let pass = 0; pass < 2; pass++) {
      let z1 = 0,
        z2 = 0;
      for (let i = 0; i < y.length; i++) {
        const v = b0 * y[i] + z1;
        z1 = -a1 * v + z2;
        z2 = b2 * y[i] - a2 * v;
        y[i] = v;
      }
    }
    return Float32Array.from(y);
  });
  return t30(energyDecay(filtered), sr).seconds;
}
test('high frequencies decay at the requested ratio in modulated, long-loop and small networks', async () => {
  // Before cubic interpolation and the reworked shelves these read 0.80, 0.72, 1.64, 0.75 and 0.87: modulated reads
  // dulled the Space modes and halls, and the plates' one-pole shelves could not cut deep enough per pass.
  for (const name of ['Pluck Atmosphere', 'Hold the Breakdown', 'Dark Tape Piano', 'Luminous Hall', 'Garage Drum Room']) {
    const p = getPreset(name),
      ir = await impulseResponse(module, p, 48000, Math.round(48000 * Math.min(12, 1.9 * p.decay + 1)));
    const ratio = bandT30(ir, 48000, 8000) / bandT30(ir, 48000, 1000) / p.highRatio;
    assert.ok(Math.abs(ratio - 1) < 0.25, name + ' 8 kHz decay ratio ' + ratio.toFixed(2) + ' of requested');
  }
});

/** Standard deviation (dB) of a tail's 5 ms energy frames around their linear fit, from -5 to -35 dB on the energy
 * decay (from 80 ms at the earliest). Noise under an exponential envelope measures about 0.4; flutter and beating
 * between the loop's echoes raise it. */
function roughness(x, sr) {
  const e = new Float64Array(x.length);
  let acc = 0;
  for (let i = x.length - 1; i >= 0; i--) e[i] = acc += x[i] * x[i];
  const a = Math.max(Math.round(0.08 * sr), e.findIndex((v) => v < e[0] * 10 ** -0.5)),
    b = e.findIndex((v) => v < e[0] * 10 ** -3.5),
    f = Math.round(0.005 * sr),
    db = [];
  for (let s = a; s + f <= b; s += f) {
    let m = 0;
    for (let i = s; i < s + f; i++) m += x[i] * x[i];
    db.push(10 * Math.log10(m / f + 1e-30));
  }
  let sx = 0,
    sy = 0,
    sxx = 0,
    sxy = 0;
  const n = db.length;
  db.forEach((y, i) => {
    sx += i;
    sy += y;
    sxx += i * i;
    sxy += i * y;
  });
  const m = (n * sxy - sx * sy) / (n * sxx - sx * sx),
    c = (sy - m * sx) / n;
  return Math.sqrt(db.reduce((v, y, i) => v + (y - m * i - c) ** 2, 0) / n);
}
test('Velvet Hall decays more smoothly than Concert Hall with the same settings, without ringing', async () => {
  // Measured 0.54, 0.50 and 0.61 against 0.69, 0.67 and 0.78 in Concert Hall; persistence stays below the bound of the
  // other halls.
  for (const name of ['Velvet Grand Hall', 'Velvet Vocal Hall', 'Velvet Cinema Hall']) {
    const p = getPreset(name),
      frames = Math.round(48000 * Math.min(12, 1.9 * p.decay + 1)),
      velvet = await impulseResponse(module, p, 48000, frames),
      hall = await impulseResponse(module, { ...p, mode: 3 }, 48000, frames);
    const smooth = roughness(velvet[0], 48000),
      reference = roughness(hall[0], 48000);
    assert.ok(smooth < reference - 0.08, `${name} roughness ${smooth.toFixed(2)} against ${reference.toFixed(2)}`);
    const r = persistence(velvet[0], 48000);
    assert.ok(r < 0.25, name + ' persistence ' + r.toFixed(2));
  }
});
test('Halls, chambers, rooms and gates swell in diffusely instead of repeating the dry hit', async () => {
  // The former eight discrete early taps put up to 90% of a room's wet energy into 16 samples (32% in Luminous Hall),
  // and the halls fell 64 to 256 dB silent between those taps and the network's first pass. Now at most 14% and 4 dB.
  const sr = 48000,
    fdn = new Set(['concert-hall', 'random-hall', 'chamber', 'room', 'nonlinear-gate', 'velvet-hall', 'shimmer-hall']);
  for (const { name, mode, params } of presets.filter((p) => fdn.has(p.mode))) {
    const [l, r] = await impulseResponse(module, params, sr, Math.round(sr * Math.min(12, 1.9 * params.decay + 1)));
    const e = l.map((v, i) => v * v + r[i] * r[i]),
      total = e.reduce((s, v) => s + v, 0),
      top = e
        .slice()
        .sort()
        .subarray(e.length - 16)
        .reduce((s, v) => s + v, 0);
    assert.ok(top / total < 0.25, `${name} (${mode}) puts ${((100 * top) / total).toFixed(0)}% into 16 samples`);
    let peak = 0;
    for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i]) + Math.abs(r[i]));
    const onset = l.findIndex((v, i) => Math.abs(v) + Math.abs(r[i]) > 1e-3 * peak),
      frames = Array.from({ length: 30 }, (_, k) =>
        e.subarray(onset + k * 480, onset + (k + 1) * 480).reduce((s, v) => s + v, 0),
      ),
      top10 = frames.indexOf(Math.max(...frames));
    let hole = 0;
    for (let k = 1; k <= top10; k++) hole = Math.min(hole, 10 * Math.log10(frames[k] / Math.max(...frames.slice(0, k)) + 1e-30));
    assert.ok(hole > -12, `${name} (${mode}) drops ${hole.toFixed(0)} dB before its peak`);
  }
});
/** Renders a 440 Hz tone for 1 s into a fresh kernel and returns the left output over `seconds`. */
function tone(params, seconds) {
  const sr = 48000,
    k = new Kernel(module, sr, 2, { ...params, wet: 1, freeze: 0, bypass: 0 }),
    out = new Float32Array(256 * Math.ceil((seconds * sr) / 256));
  for (let at = 0; at < out.length; at += 256) {
    for (let j = 0; j < 256; j++)
      k.input[0][j] = k.input[1][j] = at + j < sr ? 0.3 * Math.sin((2 * Math.PI * 440 * (at + j)) / sr) : 0;
    k.dsp.dap_process(0, 256);
    out.set(k.output[0].subarray(0, 256), at);
  }
  return out;
}
/** Hann-windowed energy at one frequency over n samples from `from`. */
function line(x, from, n, hz) {
  let re = 0,
    im = 0;
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)),
      a = (2 * Math.PI * hz * (from + i)) / 48000;
    re += w * x[from + i] * Math.cos(a);
    im += w * x[from + i] * Math.sin(a);
  }
  return re * re + im * im;
}
test('Shimmer Hall shifts its tail up an octave; at Shimmer 0 it does not', () => {
  const octave = (shimmer) => {
    const x = tone({ ...getPreset('Shimmer Breakdown'), shimmer }, 2.6);
    let up = 0,
      root = 0;
    for (const t of [1.2, 1.5, 1.8, 2.1, 2.4]) {
      up += line(x, Math.round(t * 48000), 8192, 880);
      root += line(x, Math.round(t * 48000), 8192, 440);
    }
    return 10 * Math.log10(up / root);
  };
  const shifted = octave(0.55),
    plain = octave(0);
  assert.ok(shifted > -25, 'octave at Shimmer 0.55: ' + shifted.toFixed(1) + ' dB');
  assert.ok(plain < -40, 'octave at Shimmer 0: ' + plain.toFixed(1) + ' dB');
});
test('Shimmer Hall stays stable at its most extreme settings', () => {
  // An equal-power blend of the shifted and unshifted path grew the tail by 20 dB/s at Shimmer 0.5: the shifter keeps
  // DC and the lowest frequencies, so both paths added coherently. A harmonic stack with sub-bass and a DC step probe it.
  for (const signal of [(t) => [1, 2, 3, 4, 6, 8].reduce((a, h) => a + 0.12 * Math.sin(2 * Math.PI * 110 * h * t), 0), () => 0.3]) {
    const k = new Kernel(module, 48000, 2, {
      ...getPreset('Octave Shimmer Pad'),
      decay: 30,
      shimmer: 1,
      lowRatio: 4,
      highRatio: 4,
      size: 2.5,
      wet: 1,
      bypass: 0,
      gainMatch: 0, // the network's own stability; Gain compensation would scale the peaks
    });
    const peaks = [];
    for (let s = 0; s < 12; s++) {
      let peak = 0;
      for (let at = 0; at < 48000; at += 256) {
        for (let j = 0; j < 256; j++) {
          const t = (s * 48000 + at + j) / 48000;
          k.input[0][j] = k.input[1][j] = t < 2 ? signal(t) : 0;
        }
        k.dsp.dap_process(0, 256);
        for (let j = 0; j < 256; j++) peak = Math.max(peak, Math.abs(k.output[0][j]), Math.abs(k.output[1][j]));
      }
      peaks.push(peak);
    }
    assert.ok(peaks.every(Number.isFinite) && Math.max(...peaks) < 1, peaks.join());
    assert.ok(peaks[11] < peaks[4] / 2, 'tail after 7 s: ' + peaks.map((p) => (20 * Math.log10(p)).toFixed(0)).join(' '));
  }
});
