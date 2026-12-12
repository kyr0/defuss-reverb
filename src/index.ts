import { defineProcessor, type ProcessorSpec } from 'defuss-audio-processors';
import { specs } from './bank.js';
import { wasmURL, type Backend } from './graph.js';
export * from './bank.js';
export * from './programs.js';
export * from './graph.js';
export * from './midi.js';
export { Kernel, parameterIds } from './kernel.js';
export function processorFor(backend: Backend = 'auto') {
  const spec: ProcessorSpec = { name: 'defuss-reverb', wasm: wasmURL(backend), params: specs, outputs: 2 };
  return defineProcessor(spec);
}
export const reverb = processorFor();
export const { spec, load, render, live } = reverb;
export default reverb;
