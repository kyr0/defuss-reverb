import { Kernel } from './kernel.js';
import type { Values } from './bank.js';
import { preview, stimulus, type Source } from './ui/signal.js';
interface Job {
  id: number;
  kind: 'preview' | 'render';
  module: WebAssembly.Module;
  params: Values;
  source: Source;
  file?: { rate: number; channels: Float32Array[] };
}
export function runJob(job: Job) {
  const { file, params } = job;
  const sr = file?.rate ?? 48000;
  if (job.kind === 'preview') {
    const audio = file
      ? {
          sampleRate: sr,
          numberOfChannels: file.channels.length,
          length: file.channels[0].length,
          getChannelData: (c: number) => file.channels[c],
        }
      : undefined;
    return preview(job.module, params, job.source, audio);
  }
  const input = file?.channels ?? stimulus(job.source, sr, (4 * 60) / params.tempo, params.tempo);
  const frames =
    input[0].length +
    Math.ceil(
      sr *
        Math.max(
          1,
          params.decay * 1.35 +
            (params.preBeats ? (params.preBeats * 60) / params.tempo : params.preDelay / 1000),
        ),
    );
  const bytes = 44 + frames * 4;
  if (bytes > 0xffffffff) throw new RangeError('This export exceeds the RIFF WAV size limit');
  const pcm = new ArrayBuffer(bytes),
    d = new DataView(pcm);
  function tag(s: string, at: number) {
    for (let i = 0; i < s.length; i++) d.setUint8(at + i, s.charCodeAt(i));
  }
  tag('RIFF', 0);
  d.setUint32(4, bytes - 8, true);
  tag('WAVE', 8);
  tag('fmt ', 12);
  d.setUint32(16, 16, true);
  d.setUint16(20, 1, true);
  d.setUint16(22, 2, true);
  d.setUint32(24, sr, true);
  d.setUint32(28, sr * 4, true);
  d.setUint16(32, 4, true);
  d.setUint16(34, 16, true);
  tag('data', 36);
  d.setUint32(40, frames * 4, true);
  const k = new Kernel(job.module, sr, 2, params);
  for (let at = 0; at < frames; at += 256) {
    const n = Math.min(256, frames - at);
    for (let c = 0; c < 2; ++c) {
      k.input[c].fill(0, 0, n);
      k.input[c].set((input[c] ?? input[0]).subarray(at, at + n));
    }
    k.dsp.dap_process(0, n);
    for (let i = 0; i < n; ++i)
      for (let c = 0; c < 2; ++c) {
        const v = Math.max(-1, Math.min(1, k.output[c][i]));
        d.setInt16(44 + 4 * (at + i) + 2 * c, Math.round(v * (v < 0 ? 32768 : 32767)), true);
      }
  }
  return pcm;
}
self.onmessage = (ev: MessageEvent<Job>) => {
  try {
    const result = runJob(ev.data);
    self.postMessage({ id: ev.data.id, result }, { transfer: result instanceof ArrayBuffer ? [result] : [] });
  } catch (error) {
    self.postMessage({ id: ev.data.id, error: String(error) });
  }
};
