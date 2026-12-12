import { reverb, createReverbNode, midiEvent, Kernel } from '../dist/index.js';
import { RingBuffer, RingReader } from 'defuss-audio-processors';
const sr = 48000,
  n = 28672;
const input = [0, 1].map((c) =>
  Float32Array.from({ length: n }, (_, i) =>
    i < n / 3 ? 0.35 * Math.sin(i * (0.091 + c * 0.032)) + (i % 289 === 0 ? 0.1 : 0) : 0,
  ),
);
const key = Float32Array.from({ length: n }, (_, i) => (i % 733 < 220 ? 0.8 : 0));
const params = { preset: 15, wet: 0.53, duck: 11 };
const events = [
  { frame: 197, param: 'preDelay', value: 1 },
  { frame: 2001, param: 'wet', value: 0.95 },
  midiEvent([0xb0, 74, 55], 5003),
  { frame: 7001, param: 'midRatio', value: 0.7 },
  { frame: 10111, param: 'mode', value: 7 },
  { frame: 14771, param: 'freeze', value: 1 },
  { frame: 16201, param: 'freeze', value: 0 },
];
const input3 = [...input, key];
const reference = await reverb.render({ sampleRate: sr, input: input3, params, events });
function compare(a, b) {
  if (a.length !== b.length) throw Error('Different lengths ' + a.length + '/' + b.length);
  let error = 0;
  for (let i = 0; i < a.length; i++) {
    if (!Number.isFinite(a[i])) throw Error('Invalid sample ' + i);
    error = Math.max(error, Math.abs(a[i] - b[i]));
  }
  return error;
}
export async function graph() {
  const ctx = new OfflineAudioContext(6, n, sr);
  const h = await createReverbNode(ctx, { params, events });
  for (const [bus, channels] of [
    [0, input],
    [1, [key]],
  ]) {
    const src = ctx.createBufferSource(),
      buffer = ctx.createBuffer(channels.length, n, sr);
    channels.forEach((v, i) => buffer.copyToChannel(v, i));
    src.buffer = buffer;
    src.connect(h.node, 0, bus);
    src.start();
  }
  const merger = ctx.createChannelMerger(6);
  for (let bus = 0; bus < 3; ++bus) {
    const split = ctx.createChannelSplitter(2);
    h.node.connect(split, bus, 0);
    split.connect(merger, 0, 2 * bus);
    split.connect(merger, 1, 2 * bus + 1);
  }
  merger.connect(ctx.destination);

  const output = await ctx.startRendering();
  await h.ready;
  const mixed = [0, 1].map((c) => compare(output.getChannelData(c), reference[c]));
  const dry = [0, 1].map((c) => compare(output.getChannelData(4 + c), input[c]));
  const aux = new Kernel(await reverb.load(), sr, 3, params),
    wet = [new Float32Array(n), new Float32Array(n)];
  let ei = 0;
  for (let off = 0; off < n; off += 128) {
    input3.forEach((v, c) => aux.input[c].set(v.subarray(off, off + 128)));
    let t = off;
    while (t < off + 128) {
      while (events[ei]?.frame === t) {
        const e = events[ei++];
        aux.set(e.param, e.value);
      }
      const end = Math.min(off + 128, events[ei]?.frame ?? n);
      aux.dsp.dap_process(t - off, end - t);
      t = end;
    }
    wet.forEach((v, c) => v.set(aux.wet[c].subarray(0, 128), off));
  }
  const wetError = wet.map((v, c) => compare(output.getChannelData(2 + c), v));
  h.close();
  return { mixed, dry, wet: wetError, frames: n };
}
export async function ring() {
  const ctx = new OfflineAudioContext(2, n + 256, sr);
  const h = await reverb.live(ctx, { channels: 3, frames: n + 256, params });
  input3.forEach((v, i) => {
    if (new RingBuffer(h.input[i], Float32Array).push(v) !== v.length) throw Error('short ring write');
  });
  for (const e of events) if (!h.control.set(e.param, e.value, e.frame)) throw Error('control full');
  await ctx.startRendering();
  const channels = new RingReader(h.output).read().map((v) => v.slice());
  const error = channels.map((v, c) => compare(v, reference[c]));
  const pos = h.control.position;
  h.close();
  return { frames: pos, error };
}
/** A running AudioContext: dry probe, MIDI CC91 to wet-only during a 500 ms predelay, then bypass. On an isolated
 * page with `bufferFrames` the node renders in its worker; otherwise on the audio thread. */
export async function liveMidi(bufferFrames) {
  const ctx = new AudioContext({ sampleRate: 48000 });
  await ctx.resume();
  const h = await createReverbNode(ctx, { params: { wet: 0, preDelay: 500, preBeats: 0 }, bufferFrames }),
    s = ctx.createConstantSource();
  const meter = ctx.createAnalyser(),
    mute = ctx.createGain();
  meter.fftSize = 256;
  mute.gain.value = 0;
  s.offset.value = 0.25;
  s.connect(h.node);
  h.node.connect(meter);
  meter.connect(mute);
  mute.connect(ctx.destination);
  s.start();
  await h.ready;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const read = () => {
    const v = new Float32Array(256);
    meter.getFloatTimeDomainData(v);
    return Math.max(...v.map(Math.abs));
  };
  await wait(50 + h.latency * 1000);
  const dry = read(),
    frame = Math.ceil((ctx.currentTime + 0.012) * ctx.sampleRate),
    event = midiEvent([0xb0, 91, 127], frame);
  h.set(event.param, event.value, event.frame);
  await wait(80 + h.latency * 1000);
  const wet = read();
  h.set('bypass', 1);
  await wait(60 + h.latency * 1000);
  const bypass = read(),
    underruns = h.underruns();
  s.stop();
  h.close();
  await ctx.close();
  return { dry, wet, bypass, bufferFrames: h.bufferFrames, latency: h.latency, underruns };
}
export const threaded = () => liveMidi(512);
export async function figures() {
  const { morph } = await import('/node_modules/defuss-morph/dist/index.mjs');
  const { Figures, bind, processor } = await import('../dist/ui/effects/reverb.js');
  const fixture = document.getElementById('fixture');
  morph(fixture, Figures({ id: 'rack' }));
  const calls = [],
    refresh = bind(fixture, (n, v) => calls.push([n, v]));
  refresh({ preset: 50 });
  fixture.querySelector('[data-point="3"]').click();
  refresh.dispose();
  return { spec: processor.spec.name, values: calls };
}
