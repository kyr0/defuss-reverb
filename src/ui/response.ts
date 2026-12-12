import type { Values } from '../bank.js';
/** Pre EQ shapes the reverb input, Decay EQ the loop's decay rate, Post EQ (tone) the wet output. */
export type Layer = 'pre' | 'decay' | 'tone';
export const layers: Layer[] = ['pre', 'decay', 'tone'];
/** The two gain layers share one dB axis; Decay EQ uses a ratio axis. */
export const isGain = (layer: Layer) => layer !== 'decay';
export const eqBands = {
  pre: [
    ['preLowHz', 'preLowDb'],
    ['preMidHz', 'preMidDb'],
    ['preHighHz', 'preHighDb'],
  ],
  decay: [
    ['lowHz', 'lowRatio'],
    ['midHz', 'midRatio'],
    ['highHz', 'highRatio'],
  ],
  tone: [
    ['eqLowHz', 'eqLowDb'],
    ['eqMidHz', 'eqMidDb'],
    ['eqHighHz', 'eqHighDb'],
  ],
} as const;
/** Brightness adds to the Post EQ high shelf in the DSP, so that handle shows and edits the sum, on the curve.
 * VERIFIED: tests/browser.py checks the handle position against eqHighDb + brightness. */
export const bandOffset = (v: Values, layer: Layer, band: number) =>
  layer === 'tone' && band === 2 ? v.brightness : 0;
export const hzAt = (x: number) => 20 * 1000 ** x;
export const xAt = (hz: number) => Math.log(hz / 20) / Math.log(1000);
export const yAt = (value: number, layer: Layer) =>
  isGain(layer) ? (12 - value) / 24 : (2 - Math.log2(value)) / 5;
export const atY = (y: number, layer: Layer) => (isGain(layer) ? 12 - 24 * y : 2 ** (2 - 5 * y));
type Coeff = number[];
function coeff(kind: number, hz: number, db: number, q: number, sr: number): Coeff {
  const A = 10 ** (db / 40),
    w = (2 * Math.PI * Math.min(hz, 0.47 * sr)) / sr,
    c = Math.cos(w),
    s = Math.sin(w),
    alpha = s / (2 * q),
    beta = s * Math.sqrt(2 * A);
  if (!kind)
    return [
      A * (A + 1 - (A - 1) * c + beta),
      2 * A * (A - 1 - (A + 1) * c),
      A * (A + 1 - (A - 1) * c - beta),
      A + 1 + (A - 1) * c + beta,
      -2 * (A - 1 + (A + 1) * c),
      A + 1 + (A - 1) * c - beta,
    ];
  if (kind === 2)
    return [
      A * (A + 1 + (A - 1) * c + beta),
      -2 * A * (A - 1 + (A + 1) * c),
      A * (A + 1 + (A - 1) * c - beta),
      A + 1 - (A - 1) * c + beta,
      2 * (A - 1 - (A + 1) * c),
      A + 1 - (A - 1) * c - beta,
    ];
  return [1 + alpha * A, -2 * c, 1 - alpha * A, 1 + alpha / A, -2 * c, 1 - alpha / A];
}
export function response(p: Values, layer: Layer, sr: number) {
  const filters =
    layer === 'tone'
      ? [
          coeff(0, p.eqLowHz, p.eqLowDb, 0.707, sr),
          coeff(1, p.eqMidHz, p.eqMidDb, p.eqMidQ, sr),
          coeff(2, p.eqHighHz, p.eqHighDb + p.brightness, 0.707, sr),
        ]
      : layer === 'pre'
        ? [
            coeff(0, p.preLowHz, p.preLowDb, 0.707, sr),
            coeff(1, p.preMidHz, p.preMidDb, p.preMidQ, sr),
            coeff(2, p.preHighHz, p.preHighDb, 0.707, sr),
          ]
        : [];
  return (f: number) => {
    if (layer === 'decay') {
      // Commanded decay contour. Actual measured decay depends on tank geometry.
      const bass = 1 / (1 + (f / p.lowHz) ** 2),
        treble = 1 / (1 + (p.highHz / f) ** 2),
        bell = Math.exp(-0.5 * (Math.log2(f / p.midHz) / 0.85) ** 2);
      return (
        2 ** (bass * Math.log2(p.lowRatio) + treble * Math.log2(p.highRatio) + bell * Math.log2(p.midRatio))
      );
    }
    const w = (2 * Math.PI * Math.min(f, sr * 0.499)) / sr,
      c = Math.cos(w),
      s = Math.sin(w),
      c2 = Math.cos(2 * w),
      s2 = Math.sin(2 * w);
    let db = 0;
    for (const [b0, b1, b2, a0, a1, a2] of filters)
      db +=
        10 *
        Math.log10(
          ((b0 + b1 * c + b2 * c2) ** 2 + (b1 * s + b2 * s2) ** 2) /
            ((a0 + a1 * c + a2 * c2) ** 2 + (a1 * s + a2 * s2) ** 2),
        );
    return db;
  };
}
