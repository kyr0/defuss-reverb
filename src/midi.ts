import type { MidiMessage, TimedMidi, ParamEvent } from 'defuss-audio-processors';
import { presets, type Parameter } from './bank.js';
export type ReverbParamEvent = ParamEvent & { param: Parameter };
export interface ParamTarget {
  set(name: Parameter, value: number, frame?: number): unknown;
}
export interface MidiOptions {
  /** 1–16, undefined accepts every channel. */ channel?: number;
}
/** Normalized MIDI 1.0 channel messages. Program IDs match immutable bank order. */
export function midiEvent(
  bytes: ArrayLike<number>,
  frame: number,
  options: MidiOptions = {},
): ReverbParamEvent | null {
  if (!Number.isFinite(frame)) throw new RangeError('MIDI frame must be finite');
  const status = bytes[0],
    a = bytes[1],
    b = bytes[2],
    op = status >> 4;
  if (
    status < 128 ||
    status >= 240 ||
    (options.channel !== undefined && options.channel !== (status & 15) + 1)
  )
    return null;
  if (!Number.isInteger(a) || a < 0 || a > 127) return null;
  const event = (param: Parameter, value: number) => ({
    frame: Math.max(0, Math.round(frame)),
    param,
    value,
  });
  if (op === 12) return a < presets.length ? event('preset', a) : null;
  if (!Number.isInteger(b) || b < 0 || b > 127) return null;
  if ((op === 9 || op === 8) && a === 60) return event('freeze', op === 9 && b > 0 ? 1 : 0);
  if (op !== 11) return null;
  const t = b / 127;
  switch (a) {
    case 1:
      return event('modDepth', 2 * t);
    case 64:
      return event('freeze', b >= 64 ? 1 : 0);
    case 71:
      return event('decay', 0.1 * 300 ** t);
    case 74:
      return event('brightness', 18 * t - 9);
    case 91:
      return event('wet', t);
    case 120:
    case 123:
      return event('freeze', 0);
    default:
      return null;
  }
}
function timed(messages: readonly TimedMidi[], sampleRate: number, units: number, options?: MidiOptions) {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) throw new RangeError('Invalid MIDI sample rate');
  return messages
    .flatMap((m) => {
      const e = midiEvent(m.data, (m.time * sampleRate) / units, options);
      return e ? [e] : [];
    })
    .sort((a, b) => a.frame - b.frame);
}
/** DAP recorder MidiMessage.time uses seconds. The transformer TimedMidi.time uses milliseconds. */
export const recorderEvents = (messages: readonly MidiMessage[], sampleRate: number, options?: MidiOptions) =>
  timed(messages, sampleRate, 1, options);
export const transformerEvents = (
  messages: readonly TimedMidi[],
  sampleRate: number,
  options?: MidiOptions,
) => timed(messages, sampleRate, 1000, options);
export function sendMidi(target: ParamTarget, data: ArrayLike<number>, frame: number, options?: MidiOptions) {
  const e = midiEvent(data, frame, options);
  return e ? target.set(e.param as Parameter, e.value, e.frame) !== false : false;
}
/** An ordinary graph node uses context frames. Set originFrame to live.first for a DAP ring processor. */
export function bindMidiInput(
  input: MIDIInput,
  target: ParamTarget,
  ctx: AudioContext,
  originFrame: () => number = () => 0,
  options?: MidiOptions,
) {
  const listener = (e: MIDIMessageEvent) => {
    if (!e.data) return;
    const ts = ctx.getOutputTimestamp?.();
    const now =
      ts?.contextTime !== undefined && ts.performanceTime && ts.contextTime > 0
        ? ts.contextTime + (e.timeStamp - ts.performanceTime) / 1000
        : ctx.currentTime + (e.timeStamp - performance.now()) / 1000;
    sendMidi(target, e.data, Math.max(0, Math.round(ctx.sampleRate * now) - originFrame()), options);
  };
  input.addEventListener('midimessage', listener);
  return () => input.removeEventListener('midimessage', listener);
}
