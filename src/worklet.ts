import { Kernel } from './kernel.js';
import { RingIO, type SharedRings } from './rings.js';
declare const sampleRate: number, currentFrame: number;
declare class AudioWorkletProcessor {
  port: MessagePort;
  constructor();
}
declare function registerProcessor(name: string, c: typeof AudioWorkletProcessor): void;
interface ControlRecord {
  frame: number;
  id: number;
  value: number;
}
interface Setup {
  processorOptions: { module: WebAssembly.Module; params: Record<string, number>; events: ControlRecord[] };
}
/** Frames are absolute AudioContext frames. Late events land on the next sample. */
class ReverbWorklet extends AudioWorkletProcessor {
  private core: Kernel;
  private running = true;
  private used = 0;
  private initial: ControlRecord[];
  private nextInitial = 0;
  private frames = new Float64Array(4096);
  private ids = new Int16Array(4096);
  private values = new Float32Array(4096);
  constructor(options: Setup) {
    super();
    this.core = new Kernel(options.processorOptions.module, sampleRate, 3, options.processorOptions.params);
    this.initial = options.processorOptions.events ?? [];
    this.port.onmessage = (e) => {
      const msg = e.data;
      if (msg.close) {
        this.running = false;
        return;
      }
      if (this.used === this.frames.length) {
        this.port.postMessage({ error: 'Automation queue full' });
        return;
      }
      const frame = msg.frame ?? currentFrame;
      let i = this.used++;
      while (i > 0 && this.frames[i - 1] > frame) {
        this.frames[i] = this.frames[i - 1];
        this.ids[i] = this.ids[i - 1];
        this.values[i] = this.values[i - 1];
        --i;
      }
      this.frames[i] = frame;
      this.ids[i] = msg.id;
      this.values[i] = msg.value;
    };
    this.port.postMessage({ ready: true });
  }
  process(ins: Float32Array[][], outs: Float32Array[][]) {
    if (!this.running) return false;
    const main = ins[0],
      key = ins[1]?.[0],
      mix = outs[0],
      wet = outs[1],
      dry = outs[2];
    this.core.dsp.dap_sidechain(key ? 1 : 0);
    let length = mix[0]?.length ?? 128,
      used = 0;
    for (let start = 0; start < length; start += 256) {
      const n = Math.min(256, length - start);
      for (let i = 0; i < n; ++i) {
        const a = main?.[0]?.[start + i] ?? 0,
          b = main?.[1]?.[start + i] ?? a;
        this.core.input[0][i] = a;
        this.core.input[1][i] = b;
        this.core.input[2][i] = key?.[start + i] ?? Math.max(Math.abs(a), Math.abs(b));
        if (dry?.[0]) {
          dry[0][start + i] = a;
          dry[1][start + i] = b;
        }
      }
      let pos = 0,
        base = currentFrame + start;
      while (pos < n) {
        let next = Infinity;
        while (true) {
          const a = this.nextInitial < this.initial.length ? this.initial[this.nextInitial].frame : Infinity;
          const b = used < this.used ? this.frames[used] : Infinity;
          next = Math.min(a, b);
          if (next > base + pos) break;
          let id, value;
          if (a <= b) {
            const event = this.initial[this.nextInitial++];
            id = event.id;
            value = event.value;
          } else {
            id = this.ids[used];
            value = this.values[used++];
          }
          if (id < 0) this.core.dsp.dap_reset();
          else this.core.dsp.dap_set(id, value);
        }
        const end = Math.min(n, next - base);
        this.core.dsp.dap_process(pos, end - pos);
        pos = end;
      }
      for (let c = 0; c < 2; ++c)
        for (let i = 0; i < n; ++i) {
          if (mix[c]) mix[c][start + i] = this.core.output[c][i];
          if (wet?.[c]) wet[c][start + i] = this.core.wet[c][i];
        }
    }
    if (used) {
      this.frames.copyWithin(0, used, this.used);
      this.ids.copyWithin(0, used, this.used);
      this.values.copyWithin(0, used, this.used);
      this.used -= used;
    }
    return true;
  }
}
registerProcessor('defuss-reverb-v1', ReverbWorklet as unknown as typeof AudioWorkletProcessor);
/** Threaded node: the audio thread only exchanges samples with the render worker through shared rings.
 * VERIFIED: one module registers both processors, so createReverbNode loads a single worklet URL on either path. */
class ReverbRingWorklet extends AudioWorkletProcessor {
  private io: RingIO;
  constructor(options: { processorOptions: { shared: SharedRings } }) {
    super();
    this.io = new RingIO(options.processorOptions.shared);
    this.port.postMessage({ ready: true });
  }
  process(ins: Float32Array[][], outs: Float32Array[][]) {
    if (!this.io.running) return false;
    this.io.exchange(ins[0], ins[1]?.[0], outs, outs[0][0]?.length ?? 128, currentFrame);
    return true;
  }
}
registerProcessor('defuss-reverb-ring-v1', ReverbRingWorklet as unknown as typeof AudioWorkletProcessor);
