import test from 'node:test';
import assert from 'node:assert/strict';
import { processorFor, Kernel, parameterIds } from '../dist/index.js';
import { RingIO, RingRenderer, ControlWriter, sharedRings, clampBuffer, UNDERRUNS } from '../dist/rings.js';
const module = await processorFor('simd').load();
const sr = 48000,
  q = 128;
function signal(n) {
  let seed = 11;
  return [0, 1].map(() =>
    Float32Array.from({ length: n }, (_, i) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return i < n / 3 ? (seed / 2147483648 - 1) * 0.3 : 0;
    }),
  );
}
/** Reference: the same kernel rendered directly in 128-frame quanta, events at their frames. */
function direct(params, input, events) {
  const k = new Kernel(module, sr, 3, params),
    out = [0, 1].map(() => new Float32Array(input[0].length));
  k.dsp.dap_sidechain(0);
  let ei = 0;
  for (let at = 0; at < input[0].length; at += q) {
    input.forEach((x, c) => k.input[c].set(x.subarray(at, at + q)));
    let p = 0;
    while (p < q) {
      while (ei < events.length && events[ei].frame <= at + p) k.dsp.dap_set(events[ei].id, events[ei++].value);
      const end = Math.min(q, (events[ei]?.frame ?? Infinity) - at);
      k.dsp.dap_process(p, end - p);
      p = end;
    }
    out.forEach((o, c) => o.set(k.output[c].subarray(0, q), at));
  }
  return out;
}
/** Threaded: the worklet side and the worker side alternate; `skip` quanta leave the worker idle. */
function threaded(params, input, events, bufferFrames, { skip = new Set(), interactive = [] } = {}) {
  const shared = sharedRings(bufferFrames),
    io = new RingIO(shared),
    renderer = new RingRenderer(module, sr, params, events, shared),
    control = new ControlWriter(shared),
    out = [0, 1].map(() => new Float32Array(input[0].length)),
    buses = [0, 1, 2].map(() => [new Float32Array(q), new Float32Array(q)]);
  for (let at = 0, quantum = 0; at < input[0].length; at += q, quantum++) {
    for (const e of interactive) if (e.quantum === quantum) control.push(-1, e.id, e.value);
    io.exchange(input.map((x) => x.subarray(at, at + q)), undefined, buses, q, 5000 + at);
    if (!skip.has(quantum)) renderer.pump();
    out.forEach((o, c) => o.set(buses[0][c], at));
  }
  return { out, underruns: Atomics.load(io.state, UNDERRUNS) };
}
const params = { preset: 20, wet: 0.7 };

test('threaded rendering equals direct rendering delayed by exactly the buffer, timed automation included', () => {
  const n = q * 300,
    input = signal(n),
    events = [{ frame: 9000, id: parameterIds.mode, value: 7 }];
  const ref = direct(params, input, events);
  // The worker sees context frames starting at 5000, so its events are offset by the same amount.
  const shifted = events.map((e) => ({ ...e, frame: e.frame + 5000 }));
  for (const buffer of [128, 1024]) {
    const { out, underruns } = threaded(params, input, shifted, buffer);
    assert.equal(underruns, 0);
    for (let c = 0; c < 2; c++) {
      assert.ok(out[c].subarray(0, buffer).every((v) => v === 0), 'pre-filled silence');
      assert.deepEqual(out[c].subarray(buffer), ref[c].subarray(0, n - buffer));
    }
  }
});

test('interactive set() through the control ring applies at the next rendered quantum', () => {
  const n = q * 120,
    input = signal(n),
    buffer = 256;
  const { out } = threaded(params, input, [], buffer, { interactive: [{ quantum: 40, id: parameterIds.wet, value: 0 }] });
  const ref = direct(params, input, [{ frame: 40 * q, id: parameterIds.wet, value: 0 }]);
  assert.deepEqual(out[0].subarray(buffer), ref[0].subarray(0, n - buffer));
});

test('a late worker costs silent quanta, then the backlog is dropped and the delay returns to the buffer', () => {
  const n = q * 200,
    input = signal(n),
    buffer = 256,
    late = new Set([50, 51, 52, 53, 54, 55]);
  const ref = direct(params, input, []);
  const { out, underruns } = threaded(params, input, [], buffer, { skip: late });
  // The buffer covers the first idle quanta; the worker catches up only after the next exchange, which costs one more.
  assert.equal(underruns, late.size - buffer / q + 1);
  const from = 70 * q;
  assert.deepEqual(out[0].subarray(from), ref[0].subarray(from - buffer, n - buffer));
});

test('buffer sizes are whole render quanta from 128 to 16384 frames', () => {
  assert.deepEqual([1, 128, 129, 1000, 1e6].map(clampBuffer), [128, 128, 256, 1024, 16384]);
});
