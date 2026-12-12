import type { Parameter } from './bank.js';
import { parameterId } from './kernel.js';
import { ControlWriter, RUN, SIGNAL, UNDERRUNS, sharedRings } from './rings.js';
export type Backend = 'auto' | 'scalar' | 'simd';
// A module with a v128.const function. Probe validates side-effect free.
const probe = Uint8Array.of(
  0,
  97,
  115,
  109,
  1,
  0,
  0,
  0,
  1,
  5,
  1,
  96,
  0,
  1,
  123,
  3,
  2,
  1,
  0,
  10,
  22,
  1,
  20,
  0,
  253,
  12,
  ...new Uint8Array(16),
  11,
);
export const supportsSimd = () => WebAssembly.validate(probe);
export function wasmURL(backend: Backend = 'auto') {
  const variant = backend === 'auto' ? (supportsSimd() ? 'simd' : 'scalar') : backend;
  return variant === 'simd'
    ? new URL('../wasm/reverb-simd.wasm', import.meta.url)
    : new URL('../wasm/reverb-scalar.wasm', import.meta.url);
}
const modules = new Map<string, Promise<WebAssembly.Module>>();
export function loadGraphModule(backend: Backend = 'auto') {
  const url = wasmURL(backend);
  let compiled = modules.get(url.href);
  if (!compiled) {
    compiled = (async () => {
      const res = await fetch(url);
      if (!res.ok) throw new Error('Reverb WASM HTTP ' + res.status);
      return WebAssembly.compile(await res.arrayBuffer());
    })();
    modules.set(url.href, compiled);
    compiled.catch(() => modules.delete(url.href));
  }
  return compiled;
}
/** Render-ahead frames when nothing else is asked for: 21 ms at 48 kHz.
 * VERIFIED: the worst single 128-frame render measured below 1 ms in Node across modes and parameter drags, so 1024
 * frames leave room for stalls an order of magnitude longer than the DSP itself (ARCH.md). */
export const defaultBufferFrames = 1024;
/** True when this page can share memory with workers, which the threaded path needs. */
export const canThread = () => typeof SharedArrayBuffer === 'function' && globalThis.crossOriginIsolated === true;
export interface NodeOptions {
  module?: WebAssembly.Module;
  workletURL?: URL | string;
  /** Render worker script of the threaded path (dist/render-worker.js). */
  workerURL?: URL | string;
  /**
   * Frames the render worker runs ahead of the audio thread (128 to 16384, whole render quanta; default 1024).
   * The node's output is delayed by exactly this much. 0 renders on the audio thread itself without added latency.
   * The threaded path needs a cross-origin-isolated page and a realtime AudioContext; otherwise the node renders
   * directly, and `bufferFrames` on the result reports 0.
   */
  bufferFrames?: number;
  backend?: Backend;
  params?: Readonly<Partial<Record<Parameter, number>>>;
  /** Installed before the first sample, including OfflineAudioContext renders. Frames use the context timeline. */
  events?: readonly ({ frame: number; param: Parameter; value: number } | { frame: number; reset: true })[];
  onError?: (error: Error) => void;
}
const installations = new WeakMap<BaseAudioContext, Map<string, Promise<void>>>();
/** Standard graph: input 0 mono/stereo program, 1 mono key; output 0 mix, 1 wet (pre-mix), 2 dry input. */
export async function createReverbNode(ctx: BaseAudioContext, opts: NodeOptions = {}) {
  const url = String(opts.workletURL ?? new URL('./worklet.js', import.meta.url));
  let byUrl = installations.get(ctx);
  if (!byUrl) installations.set(ctx, (byUrl = new Map()));
  let installation = byUrl.get(url);
  if (!installation) {
    installation = ctx.audioWorklet.addModule(url);
    byUrl.set(url, installation);
    installation.catch(() => byUrl.delete(url));
  }
  const [module] = await Promise.all([opts.module ?? loadGraphModule(opts.backend), installation]);
  for (const [k, v] of Object.entries(opts.params ?? {})) parameterId(k, v);
  const events = (opts.events ?? [])
    .map((e) => {
      if (!Number.isSafeInteger(e.frame) || e.frame < 0)
        throw new RangeError('Expected absolute sample frame');
      return 'reset' in e
        ? { id: -1, value: 0, frame: e.frame }
        : { id: parameterId(e.param, e.value), value: e.value, frame: e.frame };
    })
    .sort((a, b) => a.frame - b.frame);
  const offline = typeof OfflineAudioContext === 'function' && ctx instanceof OfflineAudioContext;
  const shared =
    (opts.bufferFrames ?? defaultBufferFrames) > 0 && canThread() && !offline
      ? sharedRings(opts.bufferFrames ?? defaultBufferFrames)
      : undefined;
  const layout = {
    numberOfInputs: 2,
    numberOfOutputs: 3,
    outputChannelCount: [2, 2, 2],
    channelCount: 2,
    channelCountMode: 'max' as const,
    channelInterpretation: 'discrete' as const,
  };
  const node = shared
    ? new AudioWorkletNode(ctx, 'defuss-reverb-ring-v1', { ...layout, processorOptions: { shared } })
    : new AudioWorkletNode(ctx, 'defuss-reverb-v1', {
        ...layout,
        processorOptions: { module, params: opts.params ?? {}, events },
      });
  const control = shared && new ControlWriter(shared),
    state = shared && new Int32Array(shared.state);
  let closed = false;
  const report = (error: Error) => {
    if (opts.onError) opts.onError(error);
    else node.dispatchEvent(new ErrorEvent('error', { message: error.message, error }));
  };
  // Offline/suspended contexts may construct the processor only when rendering
  // starts. Return the graph connection now and expose readiness separately.
  let acknowledge!: () => void, fail!: (e: Error) => void;
  const ready = new Promise<void>((resolve, reject) => {
    acknowledge = resolve;
    fail = reject;
  });
  ready.catch(() => {}); // Consumers may use only the node's error event.
  node.onprocessorerror = () => {
    const e = new Error('Reverb worklet stopped');
    fail(e);
    report(e);
  };
  const failure = (message: string) => {
    const error = new Error(message);
    fail(error);
    report(error);
  };
  // Threaded: ready once both the worklet and the render worker have started.
  let pending = shared ? 2 : 1;
  const started = () => --pending === 0 && acknowledge();
  node.port.onmessage = (e) => {
    if (e.data.ready) started();
    else if (e.data.error) failure(e.data.error);
  };
  const worker = shared && new Worker(opts.workerURL ?? new URL('./render-worker.js', import.meta.url));
  if (worker) {
    worker.onmessage = (e) => {
      if (e.data.ready) started();
      else if (e.data.error) failure(e.data.error);
    };
    worker.onerror = (e) => failure(e.message || 'Reverb render worker failed to start');
    worker.postMessage({ module, sampleRate: ctx.sampleRate, params: opts.params ?? {}, events, shared });
  }
  const post = (id: number, value: number, frame?: number) => {
    if (closed) throw new Error('Reverb node is closed');
    if (frame !== undefined && (!Number.isSafeInteger(frame) || frame < 0))
      throw new RangeError('Expected absolute sample frame');
    if (!control) node.port.postMessage({ id, value, frame });
    else if (!control.push(frame ?? -1, id, value)) failure('Automation queue full');
  };
  const bufferFrames = shared?.bufferFrames ?? 0;
  return {
    node,
    ready,
    /** Render-ahead frames in use; 0 on the direct path. */
    bufferFrames,
    /** Seconds the threaded path delays every output bus. */
    latency: bufferFrames / ctx.sampleRate,
    /** Render quanta played as silence because the worker was late (always 0 on the direct path). */
    underruns: () => (state ? Atomics.load(state, UNDERRUNS) : 0),
    set: (name: Parameter, value: number, frame?: number) => post(parameterId(name, value), value, frame),
    reset: (frame?: number) => post(-1, 0, frame),
    close() {
      if (closed) return;
      closed = true;
      fail(new Error('Reverb node closed'));
      if (state) {
        Atomics.store(state, RUN, 0);
        Atomics.notify(state, SIGNAL);
      }
      node.port.postMessage({ close: true });
      worker?.terminate();
      node.disconnect();
      node.port.close();
    },
  };
}
