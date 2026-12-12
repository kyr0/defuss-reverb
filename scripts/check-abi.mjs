import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const all = [];
for (const variant of ['scalar', 'simd']) {
  const wasm = await WebAssembly.compile(
    await readFile(new URL('../wasm/reverb-' + variant + '.wasm', import.meta.url)),
  );
  assert.deepEqual(WebAssembly.Module.imports(wasm), []);
  const h = new WebAssembly.Instance(wasm).exports;
  assert.equal(h.dap_init(48000, 1, 0), 0);
  assert.equal(h.dap_block(), 256);
  assert.equal(h.dap_param_count(), 57);
  const channel = (ptr) => new Float32Array(h.memory.buffer, ptr, 256);
  const input = channel(h.dap_input(0)),
    out = channel(h.dap_output(0));
  const memory = h.memory.buffer,
    sums = [];
  for (let mode = 0; mode < 12; mode++) {
    h.dap_set(1, mode);
    h.dap_set(28, 1);
    h.dap_set(3, 0);
    h.dap_reset();
    let energy = 0;
    for (let b = 0; b < 170; b++) {
      input.fill(0);
      if (!b) input[0] = 1;
      h.dap_process(0, 256);
      for (const x of out) {
        assert.ok(Number.isFinite(x));
        energy += x * x;
      }
    }
    assert.ok(energy > 1e-10, 'silent mode ' + mode);
    sums.push(energy);
  }
  assert.equal(h.memory.buffer, memory);
  all.push(sums);
  console.log(
    variant,
    h.dap_simd(),
    memory.byteLength,
    sums.map((x) => +x.toFixed(5)),
  );
}
all[0].forEach((v, i) => assert.ok(Math.abs(v - all[1][i]) < 0.00001 * Math.max(1, v)));
