/** Run from an isolated installed consumer (see scripts/check-pack.mjs): check.mjs <input dir> <output dir>.
 * Renders every 16-bit PCM WAV in the input dir through three factory programs and writes stereo WAVs. */
import assert from 'node:assert/strict';
import { access, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import reverb, { getPreset, Kernel, presets } from 'defuss-reverb';
import { spec } from 'defuss-reverb/effects/reverb';
import { createReverbNode } from 'defuss-reverb/graph';
import { mountReverbEditor } from 'defuss-reverb/ui';
import { Figures, bind, processor } from 'defuss-reverb/ui/effects/reverb';
import { createEngine } from 'defuss-audio-processors';
import { specs } from 'defuss-reverb/bank';
import { getPreset as presetOf } from 'defuss-reverb/programs';
import { midiEvent } from 'defuss-reverb/midi';
const [input, output] = process.argv.slice(2);

// The host-independent entries (docs/host-contract.md) and the modules they load import nothing of
// defuss-audio-processors at run time, so a host can define its own processor from them.
for (const name of ['bank', 'programs', 'midi', 'graph', 'kernel', 'rings']) {
  const text = await readFile(new URL(`./node_modules/defuss-reverb/dist/${name}.js`, import.meta.url), 'utf8');
  assert.ok(!/from\s*["']defuss-audio-processors/.test(text), `dist/${name}.js imports defuss-audio-processors`);
}
assert.deepEqual(midiEvent([0xc0, 3], 7), { frame: 7, param: 'preset', value: 3 });
assert.equal(presetOf('Luminous Hall').wet, getPreset('Luminous Hall').wet);
assert.ok(specs.some((p) => p.name === 'wet' && p.min === 0 && p.max === 1));

function readWav(bytes) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(String.fromCharCode(...bytes.subarray(0, 4)), 'RIFF');
  let fmt, data;
  for (let at = 12; at + 8 <= bytes.length; at += 8 + d.getUint32(at + 4, true) + (d.getUint32(at + 4, true) & 1)) {
    const id = String.fromCharCode(...bytes.subarray(at, at + 4));
    if (id === 'fmt ') fmt = at + 8;
    if (id === 'data') data = { at: at + 8, size: d.getUint32(at + 4, true) };
  }
  assert.ok(fmt && data, 'WAV needs fmt and data chunks');
  assert.equal(d.getUint16(fmt, true), 1, 'PCM');
  assert.equal(d.getUint16(fmt + 14, true), 16, '16-bit');
  const channels = d.getUint16(fmt + 2, true),
    frames = data.size / (2 * channels);
  const planes = Array.from({ length: channels }, (_, c) =>
    Float32Array.from({ length: frames }, (_, i) => d.getInt16(data.at + 2 * (i * channels + c), true) / 32768),
  );
  return { rate: d.getUint32(fmt + 4, true), planes };
}
function writeWav(rate, [l, r]) {
  const bytes = new ArrayBuffer(44 + l.length * 4),
    d = new DataView(bytes);
  const tag = (s, at) => [...s].forEach((ch, i) => d.setUint8(at + i, ch.charCodeAt(0)));
  tag('RIFF', 0);
  d.setUint32(4, bytes.byteLength - 8, true);
  tag('WAVEfmt ', 8);
  d.setUint32(16, 16, true); // fmt size
  d.setUint16(20, 1, true); // PCM
  d.setUint16(22, 2, true); // channels
  d.setUint32(24, rate, true);
  d.setUint32(28, rate * 4, true); // byte rate
  d.setUint16(32, 4, true); // block align
  d.setUint16(34, 16, true); // bits
  tag('data', 36);
  d.setUint32(40, l.length * 4, true);
  for (let i = 0; i < l.length; i++)
    for (const [c, plane] of [l, r].entries()) {
      const v = Math.max(-1, Math.min(1, plane[i]));
      d.setInt16(44 + 4 * i + 2 * c, Math.round(v * (v < 0 ? 32768 : 32767)), true);
    }
  return new Uint8Array(bytes);
}

const module = await reverb.load();
assert.deepEqual(WebAssembly.Module.imports(module), []);
const k = new Kernel(module, 48000, 1, getPreset('Sixteenth Snare Gate'));
assert.equal(k.dsp.dap_get(0), 59);
const engine = createEngine(spec, module, 48000, 2, { wet: 0 });
engine.inputs[0][0] = 0.5;
engine.process(1);
assert.equal(engine.outputs[0][0], 0.5);
assert.equal(presets.length, 67);
assert.equal(processor, reverb);
assert.equal(typeof bind, 'function');
assert.equal(typeof mountReverbEditor, 'function');
assert.equal(typeof createReverbNode, 'function');
assert.equal(Figures({ id: 'rack' }).type, 'div');
for (const name of [
  'defuss-reverb/ui/style.css',
  'defuss-reverb/worklet',
  'defuss-reverb/wasm/reverb-scalar.wasm',
  'defuss-reverb/presets',
])
  await access(new URL(import.meta.resolve(name)));

await mkdir(output, { recursive: true });
const files = (await readdir(input)).filter((f) => f.endsWith('.wav'));
assert.ok(files.length, 'no input/*.wav fixture');
for (const file of files) {
  const { rate, planes } = readWav(await readFile(join(input, file)));
  for (const program of ['909 Clap', 'Luminous Hall', 'Sixteenth Snare Gate']) {
    const params = { ...getPreset(program), wet: 1 },
      tail = 1.5;
    const [l, r] = await reverb.render({ sampleRate: rate, input: planes, params, tail });
    assert.equal(l.length, planes[0].length + Math.round(tail * rate));
    let energy = 0;
    for (const v of [...l, ...r]) {
      assert.ok(Number.isFinite(v));
      energy += v * v;
    }
    assert.ok(energy > 1e-6, program + ' is silent');
    const name = file.replace(/\.wav$/, '') + '-' + getPreset(program).preset + '.wav';
    await writeFile(join(output, name), writeWav(rate, [l, r]));
  }
}
console.log('Packed ESM, zero-import WASM, host Engine, UI and rack exports passed; rendered', files.length, 'input file(s) to', output);
