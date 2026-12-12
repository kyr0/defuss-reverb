/** @jsxImportSource defuss-morph */
async function installKnobs() {
  const local = globalThis as typeof globalThis & {
    df$?: { shadcn?: { shared?: { abi?: string }; knob?: unknown } };
  };
  if (local.df$?.shadcn?.shared?.abi === '0.10.2' && local.df$.shadcn.knob) return;
  await import('defuss-shadcn/dist/components/core.js');
  await import('defuss-shadcn/dist/components/knob/knob.js');
}
import { morph } from 'defuss-morph';
import $ from 'defuss-query';
import { initialPreset, presets, specs, type Parameter, type Values } from '../bank.js';
import { loadGraphModule } from '../graph.js';
import { getPreset } from '../programs.js';
import { midiEvent } from '../midi.js';
import {
  Editor,
  Icon,
  SpacePanel,
  FrequencyPanel,
  TailActions,
  mapPoints,
  presetOrder,
  type AuditionClip,
} from './components.js';
import { Display } from './draw.js';
import { eqBands, xAt, hzAt, yAt, atY, isGain, layers, bandOffset, type Layer } from './response.js';
import { EditorAudio, type EditorAudioOptions } from './audio.js';
import type { Source, SignalFrame, Trace } from './signal.js';
export { Editor, Knob, Scope, SpacePanel, FrequencyPanel, type AuditionClip } from './components.js';
export { analyze, fftSize, stimulus, type SignalFrame } from './signal.js';
export { densityAlpha } from './draw.js';

export interface EditorOptions extends Partial<EditorAudioOptions> {
  params?: Partial<Values>;
  /** Encoded audio files listed in the audition menu by group; each is fetched and decoded when first picked. */
  clips?: readonly AuditionClip[];
  host?: {
    set: (name: Parameter, value: number, frame?: number) => unknown;
    reset?: (frame?: number) => unknown;
    midiFrameAt?: (timestampMs: number) => number;
  };
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
let instances = 0;
const byName = new Map(specs.map((p) => [p.name, p]));
function normalized(name: Parameter, v: number) {
  const spec = byName.get(name);
  if (!spec || !Number.isFinite(v)) throw new RangeError('Invalid reverb parameter ' + name);
  v = clamp(v, spec.min, spec.max);
  return ['preset', 'mode', 'seed', 'bits', 'freeze', 'bypass', 'gainMatch'].includes(name) ? Math.round(v) : v;
}
type Apply = (patch: Partial<Values>, frame?: number) => void;
function gestures(
  root: HTMLElement,
  state: () => Values,
  layer: () => Layer,
  change: Apply,
  history: () => void,
) {
  const pad = root.querySelector<HTMLElement>('[data-pad]')!,
    handles = root.querySelector<HTMLElement>('[data-handles]')!;
  const stop = new AbortController(),
    opt = { signal: stop.signal };
  function onDrag(el: HTMLElement, fn: (x: number, y: number, t: EventTarget | null) => void) {
    let target: EventTarget | null = null,
      pointer = -1;
    const move = (e: PointerEvent) => {
      const box = el.getBoundingClientRect();
      fn(
        clamp((e.clientX - box.left) / box.width, 0, 1),
        clamp((e.clientY - box.top) / box.height, 0, 1),
        target,
      );
    };
    el.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 0 || pointer !== -1) return;
        target = e.target;
        if ((target as Element).closest('[data-point]')) return;
        history();
        pointer = e.pointerId;
        el.setPointerCapture(pointer);
        move(e);
        e.preventDefault();
      },
      opt,
    );
    el.addEventListener(
      'pointermove',
      (e) => {
        if (pointer === e.pointerId) move(e);
      },
      opt,
    );
    const end = (e: PointerEvent) => {
      if (pointer !== e.pointerId) return;
      pointer = -1;
      target = null;
    };
    el.addEventListener('lostpointercapture', end, opt);
    el.addEventListener('pointercancel', end, opt);
    el.addEventListener('pointerup', end, opt);
  }
  onDrag(pad, (spaceX, spaceY) => change({ spaceX, spaceY }));
  onDrag(handles, (x, y, t) => {
    const band = (t as Element)?.closest<HTMLElement>('[data-band]');
    if (!band) return;
    const n = Number(band.dataset.band),
      [freq, val] = eqBands[layer()][n];
    change({ [freq]: hzAt(x), [val]: atY(y, layer()) - bandOffset(state(), layer(), n) });
  });
  root.addEventListener(
    'keydown',
    (e) => {
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      const target = e.target as Element,
        band = target.closest<HTMLElement>('[data-band]'),
        position = target === pad;
      if (!band && !position) return;
      e.preventDefault();
      history();
      const st = state(),
        d = e.shiftKey ? 0.005 : 0.025,
        dx = e.key === 'ArrowRight' ? d : e.key === 'ArrowLeft' ? -d : 0,
        dy = e.key === 'ArrowDown' ? d : e.key === 'ArrowUp' ? -d : 0;
      if (position) change({ spaceX: st.spaceX + dx, spaceY: st.spaceY + dy });
      else if (band) {
        const l = layer(),
          n = Number(band.dataset.band),
          [f, v] = eqBands[l][n],
          offset = bandOffset(st, l, n);
        change({ [f]: hzAt(xAt(st[f]) + dx), [v]: atY(yAt(st[v] + offset, l) + dy, l) - offset });
      }
    },
    opt,
  );
  return () => stop.abort();
}
function reflectPanels(root: HTMLElement, v: Values, layer: Layer) {
  root.dataset.layer = layer;
  for (const band of root.querySelectorAll<HTMLElement>('[data-band]')) {
    const n = Number(band.dataset.band),
      [f, y] = eqBands[layer][n],
      value = v[y] + bandOffset(v, layer, n);
    band.style.left = clamp(100 * xAt(v[f]), 0, 100) + '%';
    band.style.top = clamp(100 * yAt(value, layer), 0, 100) + '%';
    band.title = Math.round(v[f]) + ' Hz · ' + value.toFixed(2) + (isGain(layer) ? ' dB' : '×');
  }
  const cursor = root.querySelector<HTMLElement>('[data-cursor]')!;
  cursor.style.left = v.spaceX * 100 + '%';
  cursor.style.top = v.spaceY * 100 + '%';
  const label = root.querySelector<HTMLElement>('[data-map-label]')!;
  label.textContent = presets[v.preset].name;
  label.style.transform = v.spaceX < 0.2 ? 'translateX(32%)' : v.spaceX > 0.8 ? 'translateX(-32%)' : '';
  label.style.bottom = v.spaceY < 0.17 ? 'auto' : '';
  label.style.top = v.spaceY < 0.17 ? 'calc(100% + 6px)' : '';
  for (const el of root.querySelectorAll<HTMLElement>('[data-xy]'))
    if (!el.hidden) el.textContent = String(Math.round(v[el.dataset.xy as 'spaceX' | 'spaceY'] * 100));
  root.querySelector('[data-eq-unit]')!.textContent =
    layer === 'decay' ? 'Decay rate' : layer === 'pre' ? 'Pre gain · dB' : 'Post gain · dB';
}
/** Double-click (or Enter on) an X or Y readout to type 0 to 100, like a knob's value editor: Enter or leaving the
 * field applies it, Escape keeps the old value. */
function typedPosition(root: HTMLElement, state: () => Values, change: Apply, history: () => void) {
  const stop = new AbortController();
  const open = (target: EventTarget | null) => {
    const readout = (target as Element | null)?.closest<HTMLElement>('[data-xy]');
    if (!readout || readout.hidden) return;
    const name = readout.dataset.xy as 'spaceX' | 'spaceY';
    const box = document.createElement('span'),
      input = document.createElement('input');
    box.className = 'number-input dr-xy-edit';
    box.dataset.size = 'xs';
    Object.assign(input, { type: 'number', min: '0', max: '100', step: '1', enterKeyHint: 'done' });
    input.value = String(Math.round(state()[name] * 100));
    input.setAttribute('aria-label', name === 'spaceX' ? 'Space X' : 'Space Y');
    box.append(input);
    readout.hidden = true;
    readout.after(box);
    input.focus();
    input.select();
    let done = false;
    const close = (apply: boolean) => {
      if (done) return;
      done = true;
      const value = input.valueAsNumber;
      box.remove();
      readout.hidden = false;
      if (apply && Number.isFinite(value)) {
        history();
        change({ [name]: clamp(value, 0, 100) / 100 });
      } else change({});
      readout.focus();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close(e.key === 'Enter');
      }
    });
    input.addEventListener('blur', () => close(true));
  };
  root.addEventListener('dblclick', (e) => open(e.target), { signal: stop.signal });
  root.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Enter' && (e.target as Element).matches('[data-xy]')) open(e.target);
    },
    { signal: stop.signal },
  );
  return () => stop.abort();
}
function favorites(): number[] {
  try {
    return JSON.parse(localStorage.getItem('defuss-reverb:favorites') ?? '[]').filter((n: unknown) =>
      Number.isInteger(n),
    );
  } catch {
    return [];
  }
}
export async function mountReverbEditor(container: HTMLElement, opts: EditorOptions = {}) {
  const [module] = await Promise.all([opts.module ?? loadGraphModule(), installKnobs()]);
  const instance = 'dr' + ++instances,
    host = opts.host;
  let v = { ...getPreset(opts.params?.preset ?? initialPreset), ...opts.params } as Values;
  for (const key of Object.keys(v) as Parameter[]) v[key] = normalized(key, v[key]);
  morph(container, <Editor prefix={instance} values={v} clips={opts.clips} />);
  const root = container.querySelector<HTMLElement>('.dr-editor')!;
  const find = <T extends Element = HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const action = (a: string) => find<HTMLButtonElement>('[data-action="' + a + '"]');
  const field = (s: string) => find<HTMLSelectElement>('[data-field="' + s + '"]');
  let eq: Layer = 'decay',
    source: Source | 'File' = 'Pluck',
    gone = false,
    faves = favorites(),
    drawer = false,
    which: 'A' | 'B' = 'A';
  // The source select's value: `source`, or 'clip:<index>' while a clip plays as the File source.
  let picked: string = source,
    pickToken = 0,
    opened: [AudioBuffer, string] | undefined;
  const clips = opts.clips ?? [],
    clipBuffers = new Map<number, Promise<AudioBuffer>>();
  let other = { ...v },
    undo: Values[] = [],
    redo: Values[] = [],
    refreshing = false,
    latest = 0,
    timer = 0,
    awaiting = false,
    hasExternal = false,
    gestureKnob = false,
    lastEdit = 0;
  const state = () => ({ ...v }),
    snap = () => {
      undo.push({ ...v });
      if (undo.length > 64) undo.shift();
      redo = [];
    };
  const status = (s: string) => {
    if (!gone) find('[data-status]').textContent = s;
  };
  const display = new Display(
    root,
    state,
    () => eq,
    () => field('analyzer').value,
  );
  const audio = new EditorAudio(
    { ...opts, module },
    state,
    (f) => display.show(f),
    (s) => status(s),
  );
  audio.watching = () => display.visible;
  const refreshPreview = async () => {
    if (awaiting || gone || audio.kind !== 'off' || hasExternal) return;
    const rev = latest;
    awaiting = true;
    try {
      const r = await audio.job('preview', source);
      if (!gone && rev === latest && audio.kind === 'off' && !hasExternal) {
        display.show(r.frame, r.history);
        status('Preview · ' + (source === 'File' ? audio.fileName : source));
      }
    } catch (e) {
      if (!gone) status(String(e));
    } finally {
      awaiting = false;
      if (!gone && rev !== latest) queuePreview();
    }
  };
  const queuePreview = () => {
    latest++;
    clearTimeout(timer);
    if (audio.kind === 'off' && !hasExternal) timer = window.setTimeout(refreshPreview, 110);
  };
  function reflect() {
    refreshing = true;
    reflectPanels(root, v, eq);
    field('preset').value = String(v.preset);
    field('mode').value = String(v.mode);
    field('source').value = picked;
    find('[data-meta=output]').textContent = 'WET ' + Math.round((v.bypass ? 0 : v.wet) * 100) + '%';
    action('favorite').setAttribute('aria-pressed', String(faves.includes(v.preset)));
    action('freeze').setAttribute('aria-pressed', String(!!v.freeze));
    // The header switch shows Bypass inverted: on means the reverb is heard.
    find<HTMLInputElement>('[data-field=power]').checked = !v.bypass;
    find('[data-power-label]').textContent = v.bypass ? 'Off' : 'On';
    find<HTMLInputElement>('[data-field=match]').checked = !!v.gainMatch;
    for (const l of layers) action(l).setAttribute('aria-pressed', String(l === eq));
    action('ab').textContent = which + ' / ' + (which === 'A' ? 'B' : 'A');
    action('ab').setAttribute('aria-pressed', String(which === 'B'));
    action('undo').disabled = !undo.length;
    action('redo').disabled = !redo.length;
    find<HTMLElement>('.dr-drawer').hidden = !drawer;
    action('advanced').setAttribute('aria-expanded', String(drawer));
    for (const el of root.querySelectorAll<HTMLInputElement>('input[data-param],input[data-extra]')) {
      const n = (el.dataset.param ?? el.dataset.extra) as Parameter;
      if (Math.abs(el.valueAsNumber - v[n]) < 1e-6) continue;
      el.value = String(v[n]);
      if (el.dataset.param) el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    root.dataset.mic = String(audio.kind === 'mic');
    action('mic').setAttribute('aria-pressed', String(audio.kind === 'mic'));
    action('monitor').setAttribute('aria-pressed', String(audio.monitored));
    action('play').setAttribute('aria-pressed', String(audio.kind === 'loop'));
    morph(
      action('play'),
      <>
        <Icon name={audio.kind === 'loop' ? 'stop' : 'play'} />
        <span>{audio.kind === 'loop' ? 'Stop' : 'Audition'}</span>
      </>,
    );
    refreshing = false;
    display.paint();
  }
  const apply = (patch: Partial<Values>, frame?: number, notifyHost = true, hostFrame?: number) => {
    if (gone) return;
    for (const [name, value] of Object.entries(patch) as [Parameter, number][]) {
      const x = normalized(name, value);
      if (name === 'preset') v = { ...getPreset(x), tempo: v.tempo, bypass: v.bypass, gainMatch: v.gainMatch };
      else v[name] = x;
      audio.set(name, x, frame);
      if (notifyHost) host?.set(name, x, hostFrame);
    }
    reflect();
    queuePreview();
  };
  const user = (p: Partial<Values>) => {
    snap();
    apply(p);
  };
  const restore = (p: Values) => apply(p);
  const releaseGesture = gestures(root, state, () => eq, apply, snap);
  const releaseTyping = typedPosition(root, state, apply, snap);
  /** Decode an encoded file (WAV, MP3, …) and make it the audition source, as Open audio file does.
   * VERIFIED: tests/browser.py opens a WAV and tests/docs.py an MP3 song through this path. */
  async function useAudio(name: string, data: ArrayBuffer) {
    const buffer = await audio.decode(data);
    opened = [buffer, name];
    const option =
      field('source').querySelector<HTMLOptionElement>('[value=File]') ?? new Option('Audio file', 'File');
    option.textContent = name;
    if (!option.parentElement) field('source').add(option);
    await choose('File');
  }
  /** Select an audition source: a synthesized one, 'File' (the opened audio) or 'clip:<index>'. A newer choice wins
   * over a clip still loading; a failed load leaves the previous source selected. The opened file keeps its own
   * buffer, so returning to it after a clip plays the file again.
   * VERIFIED: tests/docs.py picks a demo pattern from its category while a song plays. */
  async function choose(value: string) {
    const token = ++pickToken;
    let file = value === 'File' ? opened : undefined;
    if (value.startsWith('clip:')) {
      const i = Number(value.slice(5)),
        clip = clips[i];
      if (!clipBuffers.has(i))
        clipBuffers.set(
          i,
          fetch(clip.url)
            .then((r) => {
              if (!r.ok) throw new Error(clip.name + ': HTTP ' + r.status);
              return r.arrayBuffer();
            })
            .then((data) => audio.decode(data)),
        );
      try {
        file = [await clipBuffers.get(i)!, clip.name];
      } catch (error) {
        clipBuffers.delete(i);
        throw error;
      }
      if (token !== pickToken) return;
    }
    if (file) audio.use(...file);
    picked = value;
    source = file ? 'File' : (value as Source);
    if (audio.kind === 'loop') {
      await audio.start(source);
      status('Live · ' + (source === 'File' ? audio.fileName : source));
    }
    reflect();
    queuePreview();
  }
  const controller = new AbortController(),
    o = { signal: controller.signal };
  let midiAccess: MIDIAccess | undefined,
    midiOn = false;
  const midiListeners = new Map<MIDIInput, (e: MIDIMessageEvent) => void>();
  function syncMidi() {
    if (!midiAccess) return;
    for (const [input, fn] of midiListeners) {
      input.removeEventListener('midimessage', fn);
    }
    midiListeners.clear();
    if (!midiOn) return;
    for (const input of midiAccess.inputs.values()) {
      const fn = (e: MIDIMessageEvent) => {
        if (!e.data) return;
        const c = audio.contextNow;
        const frame = c
          ? Math.max(0, Math.round((c.currentTime + (e.timeStamp - performance.now()) / 1000) * c.sampleRate))
          : 0;
        const event = midiEvent(e.data, frame);
        if (event)
          apply(
            { [event.param]: event.value },
            c ? frame : undefined,
            true,
            host?.midiFrameAt?.(e.timeStamp),
          );
      };
      input.addEventListener('midimessage', fn);
      midiListeners.set(input, fn);
    }
    status('MIDI · ' + midiListeners.size + ' input' + (midiListeners.size === 1 ? '' : 's'));
  }
  let microphone: string | undefined; // deviceId for live input; undefined: the system default
  async function run(a: string) {
    switch (a) {
      case 'previous':
      case 'next': {
        // The arrows step through the programs in the order the select lists them.
        const n = presetOrder.length;
        user({ preset: presetOrder[(presetOrder.indexOf(v.preset) + (a === 'next' ? 1 : n - 1)) % n] });
        break;
      }
      case 'favorite':
        faves = faves.includes(v.preset) ? faves.filter((i) => i !== v.preset) : [...faves, v.preset];
        try {
          localStorage.setItem('defuss-reverb:favorites', JSON.stringify(faves));
        } catch {}
        for (const el of field('preset').options)
          el.textContent = (faves.includes(+el.value) ? '★ ' : '') + presets[+el.value].name;
        break;
      case 'undo':
        if (undo.length) {
          redo.push({ ...v });
          restore(undo.pop()!);
        }
        break;
      case 'redo':
        if (redo.length) {
          undo.push({ ...v });
          restore(redo.pop()!);
        }
        break;
      case 'ab': {
        const last = { ...v };
        which = which === 'A' ? 'B' : 'A';
        // Gain compensation belongs to the listening setup, not to a sound, so A and B share it.
        restore({ ...other, gainMatch: v.gainMatch });
        other = last;
        break;
      }
      case 'advanced':
        drawer = !drawer;
        break;
      case 'pre':
      case 'decay':
      case 'tone':
        eq = a;
        break;
      case 'clear':
        audio.reset();
        host?.reset?.();
        display.reset();
        status('Tail cleared');
        break;
      case 'freeze':
        user({ freeze: v.freeze ? 0 : 1 });
        break;
      case 'file':
        find<HTMLInputElement>('[data-file]').click();
        break;
      case 'play':
      case 'mic':
        if (audio.kind === (a === 'play' ? 'loop' : 'mic')) {
          audio.stop();
          hasExternal = false;
          queuePreview();
        } else {
          status(a === 'play' ? 'Starting audition…' : 'Opening microphone…');
          await audio.start(source, a === 'mic', microphone);
          hasExternal = false;
          status(
            audio.kind === 'mic'
              ? 'Live input · monitor muted'
              : 'Live · ' + (source === 'File' ? audio.fileName : source),
          );
        }
        break;
      case 'monitor':
        audio.setMonitor();
        status(audio.monitored ? 'Live input · monitoring' : 'Live input · monitor muted');
        break;
      case 'midi':
        if (!navigator.requestMIDIAccess) throw new Error('Web MIDI is unavailable in this browser');
        if (!midiAccess) {
          midiAccess = await navigator.requestMIDIAccess();
          midiAccess.addEventListener('statechange', syncMidi, o);
        }
        midiOn = !midiOn;
        syncMidi();
        action('midi').setAttribute('aria-pressed', String(midiOn));
        if (!midiOn) status('MIDI disconnected');
        break;
      case 'export': {
        action('export').disabled = true;
        status('Rendering stereo WAV…');
        try {
          const wav = await audio.job('render', source),
            url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
          const link = document.createElement('a');
          link.href = url;
          link.download = 'defuss-reverb-' + presets[v.preset].id + '-' + Date.now() + '.wav';
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 2000);
          status('Rendered · ' + (wav.byteLength / 1048576).toFixed(1) + ' MiB WAV');
        } finally {
          action('export').disabled = false;
        }
        break;
      }
    }
    reflect();
  }
  const guarded = (f: () => Promise<unknown>) => {
    f().catch((e) => {
      status(e instanceof Error ? e.message : String(e));
      reflect();
    });
  };
  $(root).on('click', (e) => {
    const el = (e.target as Element).closest<HTMLElement>('[data-action],[data-point]');
    if (!el) return;
    if (el.dataset.point !== undefined) {
      const { x, y } = mapPoints[+el.dataset.point];
      user({ spaceX: x, spaceY: y });
    } else guarded(() => run(el.dataset.action!));
  });
  root.addEventListener(
    'pointerdown',
    (e) => {
      if ((e.target as Element).closest('.knob')) {
        snap();
        gestureKnob = true;
      }
    },
    o,
  );
  window.addEventListener(
    'pointerup',
    () => {
      gestureKnob = false;
    },
    o,
  );
  const knobListener = (e: Event) => {
    if (refreshing) return;
    const input = (e.target as Element)
      .closest<HTMLElement>('.knob')
      ?.querySelector<HTMLInputElement>('input');
    if (!input) return;
    const name = input.dataset.param as Parameter,
      value = input.valueAsNumber;
    if (v[name] === value) return;
    if (!gestureKnob && performance.now() - lastEdit > 300) snap();
    lastEdit = performance.now();
    apply({ [name]: value });
  };
  root.addEventListener('knob-change', knobListener, o);
  root.addEventListener('input', knobListener, o);
  root.addEventListener(
    'change',
    (e) => {
      const el = e.target as HTMLInputElement;
      if (refreshing) return;
      if (el.dataset.field === 'preset' || el.dataset.field === 'mode')
        user({ [el.dataset.field]: Number(el.value) });
      if (el.dataset.field === 'analyzer') display.paint();
      if (el.dataset.field === 'power') user({ bypass: el.checked ? 0 : 1 });
      if (el.dataset.field === 'match') user({ gainMatch: el.checked ? 1 : 0 });
      if (el.dataset.field === 'source') guarded(() => choose(el.value));
      if (el.dataset.extra && Number.isFinite(el.valueAsNumber))
        user({ [el.dataset.extra]: el.valueAsNumber });
      if (el.hasAttribute('data-file') && el.files?.[0]) {
        const file = el.files[0];
        guarded(async () => useAudio(file.name, await file.arrayBuffer()));
      }
    },
    o,
  );
  root.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && drawer) {
        drawer = false;
        reflect();
        action('advanced').focus();
      }
    },
    o,
  );
  for (const i of faves)
    if (field('preset').options[i]) field('preset').options[i].textContent = '★ ' + presets[i].name;
  reflect();
  queuePreview();
  return {
    element: root,
    params: state,
    sync: (patch: Partial<Values>) => apply(patch, undefined, false),
    set: (n: Parameter, value: number) => apply({ [n]: value }),
    selectPreset: (n: number | string) => user({ preset: getPreset(n).preset }),
    showAnalysis: (frame: SignalFrame, history?: Trace[]) => {
      hasExternal = true;
      display.show(frame, history);
    },
    resumePreview: () => {
      hasExternal = false;
      queuePreview();
    },
    reset: () => run('clear'),
    /** Live audio path: render-ahead frames (0 direct), latency in seconds and late quanta so far. */
    audioStats: () => audio.stats,
    /** Switch the live render-ahead buffer (frames; 0 renders on the audio thread); playback restarts. */
    setBuffer: async (frames: number) => {
      const playing = audio.kind === 'loop';
      await audio.setBuffer(frames);
      if (playing) await run('play');
      else reflect();
    },
    /** Live input from the microphone `device` (a MediaDeviceInfo deviceId, '' for the system default), or none with
     * null. Switching devices restarts the input; the toolbar's microphone button then uses the same device. */
    microphone: async (device: string | null) => {
      if (device === null) {
        if (audio.kind === 'mic') await run('mic');
        return;
      }
      microphone = device || undefined;
      if (audio.kind === 'mic') audio.stop();
      try {
        await run('mic');
      } catch (e) {
        status(e instanceof Error ? e.message : String(e));
        reflect();
        throw e;
      }
    },
    /** Decode encoded audio and select it as the audition source; `play` also starts the loop. */
    loadAudio: async (name: string, data: ArrayBuffer, play = false) => {
      await useAudio(name, data);
      if (play && audio.kind !== 'loop') await run('play');
    },
    async destroy() {
      gone = true;
      clearTimeout(timer);
      midiOn = false;
      syncMidi();
      releaseGesture();
      releaseTyping();
      controller.abort();
      $(root).off('click');
      display.destroy();
      await audio.dispose();
      root.remove();
    },
  };
}
// Optional DAP Figures/bind entry, for the host's own knob card or patch graph.
export function Figures({ id }: { id: string }) {
  return (
    <div id={id + '-reverb-figures'} class="dr-editor dr-figures">
      <TailActions />
      <div class="dr-deck">
        <FrequencyPanel />
        <SpacePanel />
      </div>
    </div>
  );
}
export function bind(root: HTMLElement, set: (name: string, value: number) => void) {
  const area = (root.matches('.dr-figures') ? root : root.querySelector('.dr-figures')) as HTMLElement;
  let v = getPreset(initialPreset),
    layer: Layer = 'decay';
  const analyzer = area.querySelector<HTMLSelectElement>('[data-field=analyzer]')!,
    mode = area.querySelector<HTMLSelectElement>('[data-field=mode]')!;
  const display = new Display(
    area,
    () => v,
    () => layer,
    () => analyzer.value,
  );
  const sync = () => {
    reflectPanels(area, v, layer);
    mode.value = String(v.mode);
    for (const l of layers)
      area.querySelector('[data-action=' + l + ']')?.setAttribute('aria-pressed', String(l === layer));
    area.querySelector('[data-action=freeze]')?.setAttribute('aria-pressed', String(!!v.freeze));
    display.paint();
  };
  const change: Apply = (p) => {
    for (const [n, val] of Object.entries(p) as [Parameter, number][]) {
      v[n] = normalized(n, val);
      set(n, v[n]);
    }
    sync();
  };
  const off = gestures(
    area,
    () => v,
    () => layer,
    change,
    () => {},
  );
  const offTyping = typedPosition(area, () => v, change, () => {});
  const controller = new AbortController(),
    opts = { signal: controller.signal };
  area.addEventListener(
    'click',
    (e) => {
      const el = (e.target as Element).closest<HTMLElement>('[data-action],[data-point]');
      if (!el) return;
      const a = el.dataset.action;
      if (a === 'pre' || a === 'tone' || a === 'decay') layer = a;
      if (a === 'freeze') change({ freeze: 1 - v.freeze });
      if (a === 'clear') area.dispatchEvent(new CustomEvent('reverb-reset', { bubbles: true }));
      if (el.dataset.point !== undefined) {
        const p = mapPoints[+el.dataset.point];
        change({ spaceX: p.x, spaceY: p.y });
      }
      sync();
    },
    opts,
  );
  mode.addEventListener('change', () => change({ mode: +mode.value }), opts);
  analyzer.addEventListener('change', sync, opts);
  sync();
  return Object.assign(
    (params: Record<string, number>) => {
      v = { ...getPreset(params.preset ?? v.preset), ...params };
      sync();
    },
    {
      dispose() {
        controller.abort();
        off();
        offTyping();
        display.destroy();
      },
      showAnalysis: (f: SignalFrame) => display.show(f),
    },
  );
}
