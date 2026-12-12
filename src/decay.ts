import { Kernel } from './kernel.js';
import type { Values } from './bank.js';

export interface DecayFit {
  /** Extrapolated time to fall 60 dB, from the -5 to -35 dB span. */
  seconds: number;
  r2: number;
}

/** Late decay the engine targets: the Decay parameter itself. VERIFIED: engine.cpp mapped() only applies the factory
 * calibration; the Space pad no longer scales the decay (tests/core.test.mjs). */
export const targetDecay = (v: Pick<Values, 'decay'>) => v.decay;

/** Wet stereo response to a 0.5 impulse, freeze, bypass and Gain compensation off, as tests/measure.py renders it.
 * Gain compensation would scale the tail by a gain it learns from the impulse, so a decay fit needs it off. */
export async function impulseResponse(
  module: WebAssembly.Module,
  params: Partial<Values>,
  sampleRate: number,
  frames: number,
  pause?: () => Promise<void>,
) {
  const k = new Kernel(module, sampleRate, 2, { ...params, wet: 1, freeze: 0, bypass: 0, gainMatch: 0 });
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += 256) {
    const n = Math.min(256, frames - at);
    for (const plane of k.input) plane.fill(0);
    if (!at) k.input[0][0] = k.input[1][0] = 0.5;
    k.dsp.dap_process(0, n);
    out.forEach((plane, c) => plane.set(k.output[c].subarray(0, n), at));
    if (pause && at % 65536 === 0) await pause();
  }
  return out;
}

/** Schroeder backward-integrated energy of all planes in dB, 0 dB at the first frame. */
export function energyDecay(planes: readonly Float32Array[]) {
  const n = planes[0].length,
    energy = new Float64Array(n);
  let sum = 0;
  for (let i = n - 1; i >= 0; --i) {
    for (const p of planes) sum += p[i] * p[i];
    energy[i] = sum;
  }
  const db = new Float32Array(n);
  for (let i = 0; i < n; ++i) db[i] = 10 * Math.log10(Math.max(energy[i] / Math.max(sum, 1e-30), 1e-12));
  return db;
}

/** Least-squares T30 over every 16th frame between -5 and -35 dB; null without ten points or a falling slope.
 * VERIFIED: recovers a synthetic 2 s decay within 2% (tests/core.test.mjs). */
export function t30(db: Float32Array, sampleRate: number): DecayFit | null {
  let n = 0,
    sx = 0,
    sy = 0,
    sxx = 0,
    sxy = 0,
    syy = 0;
  for (let i = 0; i < db.length; i += 16) {
    const y = db[i];
    if (y > -5 || y < -35) continue;
    const x = i / sampleRate;
    n++;
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
    syy += y * y;
  }
  if (n < 10) return null;
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx),
    offset = (sy - slope * sx) / n;
  if (!(slope < 0)) return null;
  const total = syy - (sy * sy) / n,
    residual =
      syy - 2 * slope * sxy - 2 * offset * sy + slope * slope * sxx + 2 * slope * offset * sx + n * offset * offset;
  return { seconds: -60 / slope, r2: total > 0 ? 1 - residual / total : 1 };
}
