import { specs, type Parameter } from './bank.js';

export const parameterIds = Object.fromEntries(specs.map((p, i) => [p.name, i])) as Record<Parameter, number>;
export function parameterId(name: string, value: number) {
  if (!Object.hasOwn(parameterIds, name) || !Number.isFinite(value))
    throw new RangeError('Invalid reverb parameter ' + name);
  return parameterIds[name as Parameter];
}
interface Dsp extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  dap_init: (sr: number, ch: number, capacity: number) => number;
  dap_input: (ch: number) => number;
  dap_output: (ch: number) => number;
  dap_wet: (ch: number) => number;
  dap_process: (offset: number, frames: number) => void;
  dap_set: (id: number, value: number) => void;
  dap_sidechain: (connected: number) => void;
  dap_reset: () => void;
  dap_applied_wet: () => number;
  dap_get: (id: number) => number;
}
/** Fixed DAP buffers. Use the same kernel for the ordinary graph node and visual preview. */
export class Kernel {
  readonly dsp: Dsp;
  readonly input: Float32Array[];
  readonly output: Float32Array[];
  readonly wet: Float32Array[];
  constructor(
    module: WebAssembly.Module,
    sampleRate: number,
    channels = 2,
    params: Readonly<Record<string, number>> = {},
  ) {
    const d = new WebAssembly.Instance(module, {}).exports as Dsp;
    const err = d.dap_init(sampleRate, channels, 0);
    if (err) throw new RangeError('Reverb initialization failed (' + err + ')');
    this.dsp = d;
    const views = (count: number, ptr: (c: number) => number) =>
      Array.from({ length: count }, (_, i) => new Float32Array(d.memory.buffer, ptr(i), 256));
    this.input = views(channels, d.dap_input);
    this.output = views(2, d.dap_output);
    this.wet = views(2, d.dap_wet);
    for (const [name, value] of Object.entries(params)) d.dap_set(parameterId(name, value), value);
  }
  set(name: Parameter, value: number) {
    this.dsp.dap_set(parameterId(name, value), value);
  }
}
