import { Kernel } from '../kernel.js';
import type { Values } from '../bank.js';
export type Source = 'Pluck' | 'Supersaw' | '909 clap' | 'Impulse';
export const sources: Source[] = ['Pluck', 'Supersaw', '909 clap', 'Impulse'];
export function stimulus(kind: Source, sr: number, seconds: number, bpm = 138) {
  const count = Math.ceil(sr * seconds),
    l = new Float32Array(count),
    r = new Float32Array(count);
  let seed = 76211,
    previous = 0;
  const beat = 60 / bpm;
  for (let n = 0; n < count; ++n) {
    const t = n / sr,
      step = kind === 'Supersaw' ? beat * 2 : kind === '909 clap' ? beat : beat / 2;
    const note = Math.floor(t / step),
      age = t - note * step;
    const f = 220 * 2 ** ([0, 7, 10, 5, 3, 7, 12, 10][note % 8] / 12);
    const edge = Math.min(1, age / 0.003, (step - age) / 0.009);
    if (kind === 'Impulse') {
      if (n === 0) l[n] = r[n] = 0.8;
      continue;
    }
    if (kind === '909 clap') {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const noise = seed / 2147483648 - 1;
      l[n] = r[n] =
        0.27 *
        (noise - previous) *
        Math.exp(-25 * age) *
        (0.35 + 0.65 * Math.min(1, age / 0.028 + Math.sin(310 * age) ** 2));
      previous = noise;
    } else if (kind === 'Supersaw') {
      for (const ratio of [1, 1.25992, 1.49831])
        for (let h = 1; h <= 8 && h * f * ratio < sr * 0.43; ++h) {
          l[n] += (0.032 * edge * Math.sin(2 * Math.PI * age * f * ratio * 0.997 * h)) / h;
          r[n] += (0.032 * edge * Math.sin(2 * Math.PI * age * f * ratio * 1.003 * h)) / h;
        }
    } else {
      const env = 0.35 * edge * Math.exp(-12 * age);
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const noise = seed / 2147483648 - 1;
      const transient = 0.09 * edge * Math.exp(-42 * age) * (noise - 0.65 * previous);
      previous = noise;
      l[n] = transient;
      r[n] = transient * 0.82;
      for (let h = 1; h <= 18 && h * f < sr * 0.43; ++h) {
        l[n] += (env * Math.sin(2 * Math.PI * f * age * h)) / h ** 1.25;
        r[n] += (env * 0.9 * Math.sin(2 * Math.PI * f * 1.002 * age * h)) / h ** 1.25;
      }
    }
  }
  return [l, r];
}
export const fftSize = 2048,
  columns = 108;
const half = fftSize / 2,
  rev = new Uint16Array(fftSize),
  windowH = new Float32Array(fftSize);
const cos = new Float32Array(half),
  sin = new Float32Array(half);
for (let i = 0; i < fftSize; ++i) {
  let v = i,
    r = 0;
  for (let j = 1; j < fftSize; j *= 2) {
    r = (r << 1) | (v & 1);
    v >>= 1;
  }
  rev[i] = r;
  windowH[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (fftSize - 1));
}
for (let i = 0; i < half; ++i) {
  cos[i] = Math.cos((-2 * Math.PI * i) / fftSize);
  sin[i] = Math.sin((-2 * Math.PI * i) / fftSize);
}
export interface Trace {
  spectrum: Float32Array;
  wave: Float32Array;
  density: number;
  peak: number;
}
export interface SignalFrame {
  input: Trace;
  output: Trace;
  wet: Trace;
  rate: number;
}
export function analyze(samples: Float32Array, rate: number): Trace {
  let re = new Float32Array(fftSize),
    im = new Float32Array(fftSize),
    energy = 0,
    peak = 0;
  for (let i = 0; i < fftSize; i++) {
    let x = samples[i] ?? 0;
    re[rev[i]] = x * windowH[i];
    energy += x * x;
    peak = Math.max(peak, Math.abs(x));
  }
  for (let span = 2; span <= fftSize; span *= 2) {
    let h = span / 2,
      step = fftSize / span;
    for (let i = 0; i < fftSize; i += span)
      for (let k = 0; k < h; k++) {
        let a = i + k,
          b = a + h,
          w = k * step;
        const x = cos[w] * re[b] - sin[w] * im[b],
          y = cos[w] * im[b] + sin[w] * re[b];
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
  }
  const rms = Math.sqrt(energy / fftSize);
  let above = 0;
  if (rms > 1e-8) for (let i = 0; i < fftSize; i++) if (Math.abs(samples[i] ?? 0) > rms) above++;
  let spectrum = new Float32Array(columns),
    wave = new Float32Array(180);
  for (let j = 0; j < columns; j++) {
    const lo = 20 * 1000 ** (j / columns),
      hi = 20 * 1000 ** ((j + 1) / columns);
    if (lo >= rate / 2) continue;
    const a = (lo * fftSize) / rate,
      b = Math.min(half - 1, Math.max(a, (hi * fftSize) / rate));
    const power = (k: number) => (Math.hypot(re[k], im[k]) * 4) / fftSize;
    const k = Math.floor(a);
    let amp = power(k) * (1 - a + k) + power(Math.min(half - 1, k + 1)) * (a - k);
    for (let i = Math.ceil(a); i <= b; i++) amp = Math.max(amp, power(i));
    spectrum[j] = Math.max(0, Math.min(1, (20 * Math.log10(amp + 1e-12) + 84) / 84));
  }
  for (let i = 0; i < wave.length; i++)
    wave[i] = samples[Math.floor((i * (fftSize - 1)) / (wave.length - 1))] ?? 0;
  return { spectrum, wave, density: Math.min(1, above / (fftSize * 0.31731)), peak };
}
/** A genuine wet-only history and freeze-frame spectrum for a silent/stopped editor. */
export function preview(
  module: WebAssembly.Module,
  state: Values,
  source: Source = 'Pluck',
  file?: {
    sampleRate: number;
    numberOfChannels: number;
    length: number;
    getChannelData(channel: number): Float32Array;
  },
) {
  const sr = file?.sampleRate ?? 32000,
    n = Math.min(file?.length ?? Infinity, Math.ceil(sr * 0.95));
  const audio = file
    ? [file.getChannelData(0), file.getChannelData(Math.min(1, file.numberOfChannels - 1))]
    : stimulus(source, sr, n / sr, state.tempo);
  const k = new Kernel(module, sr, 2, state),
    mix = new Float32Array(n),
    wet = new Float32Array(n),
    dry = new Float32Array(n);
  for (let off = 0; off < n; off += 256) {
    const size = Math.min(256, n - off);
    for (let c = 0; c < 2; ++c) k.input[c].set(audio[c].subarray(off, off + size));
    k.dsp.dap_process(0, size);
    for (let j = 0; j < size; ++j) {
      dry[off + j] = 0.5 * (audio[0][off + j] + audio[1][off + j]);
      mix[off + j] = 0.5 * (k.output[0][j] + k.output[1][j]);
      wet[off + j] = 0.5 * (k.wet[0][j] + k.wet[1][j]);
    }
  }
  const history: Trace[] = [];
  for (let i = 0; i < 34; i++) {
    const pos = Math.max(0, Math.floor(((n - fftSize) * i) / 33));
    history.push(analyze(wet.subarray(pos, pos + fftSize), sr));
  }
  // Select an energetic input window in the second half for all three foreground traces.
  let at = 0,
    best = -1;
  for (let p = Math.max(0, Math.floor(n * 0.5) - fftSize); p < Math.max(1, n - fftSize); p += 256) {
    let power = 0;
    for (let j = 0; j < fftSize && p + j < n; j += 8) power += dry[p + j] ** 2;
    if (power > best) {
      best = power;
      at = p;
    }
  }
  const frame = {
    input: analyze(dry.subarray(at, at + fftSize), sr),
    output: analyze(mix.subarray(at, at + fftSize), sr),
    wet: analyze(wet.subarray(at, at + fftSize), sr),
    rate: sr,
  };
  return { frame, history };
}
