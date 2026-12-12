import { performance } from 'node:perf_hooks';
import { cpus } from 'node:os';
import { writeFile } from 'node:fs/promises';
import { processorFor, Kernel, presets, specs } from '../dist/index.js';
const rate = 48000,
  n = rate * 3,
  runs = 5,
  block = 128,
  rows = [];
const processors = await Promise.all(['scalar', 'simd'].map((name) => processorFor(name).load()));
for (const preset of [0, 5, 10, 50, 20, 25, 30, 35, 40, 45]) {
  const label = specs[1].values[presets[preset].params.mode];
  const times = [[], []],
    kernels = processors.map((m) => new Kernel(m, rate, 2, { preset, wet: 1 }));
  kernels.forEach((k) =>
    k.input.forEach((v, c) => v.forEach((_, i) => (v[i] = 0.21 * Math.sin((i + c) * 0.59)))),
  );
  function once(k) {
    const t = performance.now();
    for (let i = 0; i < n; i += block) k.dsp.dap_process(0, block);
    return performance.now() - t;
  }
  kernels.forEach(once);
  for (let r = 0; r < runs; r++)
    for (let j = 0; j < 2; j++) {
      const v = (j + r) % 2;
      times[v].push(once(kernels[v]));
    }
  const [scalar, simd] = times.map((a) => a.sort((x, y) => x - y)[Math.floor(runs / 2)]);
  rows.push({
    mode: label,
    preset: presets[preset].name,
    scalarMs: +scalar.toFixed(2),
    simdMs: +simd.toFixed(2),
    speedup: +(scalar / simd).toFixed(3),
    simdRealtime: +(3000 / simd).toFixed(1),
  });
}
const report = {
  node: process.version,
  v8: process.versions.v8,
  cpu: cpus()[0].model,
  rate,
  block,
  audioSeconds: 3,
  medianRuns: runs,
  rows,
};
console.log(JSON.stringify(report, null, 2));
if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(report, null, 2) + '\n');
