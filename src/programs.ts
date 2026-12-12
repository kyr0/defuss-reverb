import { presets } from './bank.js';
export function getPreset(key: string | number) {
  const p = typeof key === 'number' ? presets[key] : presets.find((p) => p.id === key || p.name === key);
  if (!p) throw new RangeError('Unknown reverb preset ' + key);
  return { ...p.params };
}
