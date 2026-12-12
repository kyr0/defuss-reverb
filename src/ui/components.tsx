/** @jsxImportSource defuss-morph */
import { genres, initialPreset, labels, presets, specs, type Parameter, type Values } from '../bank.js';

/** An encoded audio file the host offers in the audition menu, under `group` (default "Clips"). */
export interface AuditionClip {
  name: string;
  url: string | URL;
  group?: string;
}
/** Clips with their indices, grouped in order of first appearance. */
const clipGroups = (clips: readonly AuditionClip[]) => {
  const groups = new Map<string, [AuditionClip, number][]>();
  clips.forEach((c, i) => {
    const g = c.group ?? 'Clips';
    groups.set(g, [...(groups.get(g) ?? []), [c, i]]);
  });
  return [...groups];
};
/** Program numbers in the order the preset select lists them: by genre, then by number.
 * VERIFIED: tests/browser.py checks the genre groups and that the arrows follow this order. */
export const presetOrder = genres.flatMap((g) => presets.flatMap((p, i) => (p.genre === g ? [i] : [])));
import { sources } from './signal.js';
const icons: Record<string, string> = {
  left: 'M14 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  heart: 'M20 5c-3-3-7-1-8 2-1-3-5-5-8-2-4 4 1 9 8 14 7-5 12-10 8-14Z',
  undo: 'M9 5 4 10l5 4M5 10h8a6 6 0 0 1 0 12',
  redo: 'm15 5 5 5-5 4m4-4h-8a6 6 0 0 0 0 12',
  play: 'm8 4 12 8-12 8Z',
  wave: 'M2 12h3l3-7 4 14 4-11 3 4h3',
  freeze: 'M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 2 3-2m-6 16 3-2 3 2',
  clear: 'M20 7v5h-5M20 12a8 8 0 1 0-3 6',
  sliders: 'M4 5h16M4 12h16M4 19h16M8 3v4m8 3v4m-6 3v4',
  map: 'M3 16c3-10 11 1 18-11M3 21c7-9 10 0 18-9',
  filter: 'M2 16c5 0 5-9 10-9s6 10 10 10',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  midi: 'M4 6h16v12H4zM8 8v5m4-5v5m4-5v5',
  mic: 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v4m-4 0h8',
  file: 'M5 4h9l5 5v11H5zM14 4v5h5',
  close: 'm5 5 14 14m0-14L5 19',
  menu: 'M5 6h14M5 12h14M5 18h14',
  library: 'M4 5v14m4-14v14m4-14v14m3-14 5 14',
  stereo: 'M4 12a5 5 0 1 0 10 0 5 5 0 0 0-10 0m7 0a5 5 0 1 0 10 0 5 5 0 0 0-10 0',
  chevron: 'M6 9l6 6 6-6',
  stop: 'M6 6h12v12H6z',
};
export function Icon({ name, size = 16 }: { name: string; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      stroke-width="1.65"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d={icons[name]} />
    </svg>
  );
}
export function Button({
  action,
  title,
  icon,
  text = '',
  className = '',
}: {
  action: string;
  title: string;
  icon?: string;
  text?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      class={'btn dr-button ' + className}
      data-action={action}
      aria-label={title}
      title={title}
    >
      {icon ? <Icon name={icon} /> : null}
      {text ? <span>{text}</span> : null}
    </button>
  );
}
function Brand() {
  return (
    <div class="dr-brand">
      <svg width="40" height="32" viewBox="0 0 42 32" fill="none" aria-hidden="true">
        <path
          d="M2 24C9 22 9 4 17 4c7 0 8 22 15 22 4 0 6-6 8-15"
          stroke="#1ae0d1"
          stroke-width="3.7"
          stroke-linecap="round"
        />
        <path
          d="M3 25c7-4 12-16 17-13 6 4 9 14 16 8"
          stroke="#63acb3"
          stroke-width="2.1"
          stroke-linecap="round"
        />
      </svg>
      <h1>
        defuss<span>-reverb</span>
      </h1>
    </div>
  );
}
export function Header() {
  return (
    <header class="dr-header">
      <div class="dr-lead">
        <Brand />
        <div class="dr-actions">
          <label class="switch-item dr-power" title="Reverb on or off; the dry signal always passes">
            <input class="switch" type="checkbox" role="switch" data-size="sm" data-field="power" checked={true} />
            <span data-power-label="">On</span>
          </label>
          <span class="dr-sep" />
          <Button action="undo" title="Undo" icon="undo" />
          <Button action="redo" title="Redo" icon="redo" />
          <span class="dr-sep" />
          <Button action="ab" title="Compare A and B" text="A / B" />
        </div>
      </div>
      <div class="dr-preset-zone">
        <div class="dr-preset">
          <Button action="previous" title="Previous preset" icon="left" />
          <div class="dr-preset-name">
            <Icon name="library" />
            <select data-field="preset" aria-label="Factory preset">
              {genres.map((g) => (
                <optgroup label={g}>
                  {presetOrder
                    .filter((i) => presets[i].genre === g)
                    .map((i) => (
                      <option value={i} selected={i === initialPreset}>
                        {presets[i].name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
            <Icon name="chevron" size={13} />
          </div>
          <Button action="next" title="Next preset" icon="right" />
        </div>
        <Button action="favorite" title="Favorite preset" icon="heart" />
        <span class="dr-sep" />
        <TailActions />
      </div>
      <div class="dr-settings">
        <label
          class="switch-item dr-power dr-match"
          title="Gain compensation: plays the output at the input's loudness (ITU-R BS.1770 over 3 s), so switching the reverb or its program compares sound, not level"
        >
          <input
            class="switch"
            type="checkbox"
            role="switch"
            data-size="sm"
            data-field="match"
            aria-label="Gain compensation"
            checked={true}
          />
          <span>Gain compensation</span>
        </label>
        <span class="dr-sep" />
        <Button action="advanced" title="All parameters" icon="sliders" />
      </div>
    </header>
  );
}
/** Freeze and Clear act on the reverb tail; the editor header and the rack Figures both carry them. */
export function TailActions() {
  return (
    <div class="dr-tail">
      <Button action="freeze" title="Freeze return" icon="freeze" text="Freeze" />
      <Button action="clear" title="Clear tail" icon="clear" text="Clear" />
    </div>
  );
}
const macros: Parameter[] = [
  'preDelay',
  'decay',
  'size',
  'distance',
  'width',
  // Bloom rather than Brightness: Brightness is the Post EQ high-shelf handle already.
  'bloom',
  'clarity',
  'duck',
  'wet',
];
// Decay spans 0.1 to 30 s: an exponential turn gives every ratio the same travel, as MIDI CC 71 does.
const exponential: Parameter[] = ['decay'];
export function Knob({ name, prefix, value }: { name: Parameter; prefix: string; value: number }) {
  const s = specs.find((p) => p.name === name)!,
    id = prefix + '-' + name;
  const unit = 'unit' in s ? s.unit : '',
    fraction = name === 'distance' || name === 'clarity' || name === 'wet';
  return (
    <div class={'dr-macro' + (name === 'wet' ? ' dr-wet' : '')}>
      <div
        class="knob"
        data-macro={name}
        data-scale={exponential.includes(name) ? 'exponential' : 'linear'}
        data-format={fraction ? 'percent' : 'number'}
        data-unit={fraction ? '' : unit}
        data-decimals={name === 'size' || name === 'width' || name === 'decay' ? 2 : unit === 'dB' ? 1 : 0}
        data-default={s.default}
      >
        <input
          class="knob-input"
          id={id}
          type="range"
          min={s.min}
          max={s.max}
          step="any"
          value={value}
          name={name}
          data-param={name}
          aria-label={labels[name]}
        />
        <output for={id} class="knob-value">
          {value}
        </output>
        <label for={id} class="knob-label">
          {labels[name]}
        </label>
      </div>
    </div>
  );
}
export function Scope({ output = false }: { output?: boolean }) {
  const type = output ? 'output' : 'input';
  return (
    <section class={'dr-scope ' + (output ? 'dr-out' : '')} aria-label={type + ' spectrum and waveform'}>
      <div class="dr-scope-head">
        <strong>
          <i />
          {type}
        </strong>
        <span data-meta={type}>{output ? 'WET 55%' : 'STEREO'}</span>
      </div>
      <canvas
        data-scope={type}
        aria-label={output ? 'Output spectrum, waveform and wet echo density' : 'Input spectrum and waveform'}
      ></canvas>
      <div class="dr-scope-axis">
        <span>100</span>
        <span>1k</span>
        <span>10k Hz</span>
      </div>
    </section>
  );
}
/** Each corner is named after what is strongest there. Only the selected algorithm runs wherever the cursor is, so the
 * labels name effects, not algorithms: early reflections −0.26x−0.10y, allpass diffusion +0.9(x−y) and dispersion only
 * bottom right (engine.cpp mapped() and density(), docs/modes.md). The decay time is the Decay knob's alone. */
const corners = [
  { at: 'nw', x: 0, y: 0, name: 'Reflections', effect: 'most early reflections' },
  { at: 'ne', x: 1, y: 0, name: 'Density', effect: 'full diffusion, a smooth wash' },
  { at: 'sw', x: 0, y: 1, name: 'Echoes', effect: 'least diffusion, audible discrete repeats' },
  { at: 'se', x: 1, y: 1, name: 'Dispersion', effect: 'full dispersion, fewest early reflections' },
];
export const mapPoints = corners.map((c, i) => ({
  ...[
    { x: 0.18, y: 0.24 },
    { x: 0.74, y: 0.19 },
    { x: 0.28, y: 0.73 },
    { x: 0.8, y: 0.77 },
  ][i],
  name: c.name,
  effect: c.effect,
}));
export function SpacePanel() {
  return (
    <section class="dr-panel dr-space">
      <div class="dr-panel-title">
        <div>
          <Icon name="map" />
          <h2>Space explorer</h2>
        </div>
        <ModeSelect />
      </div>
      <div
        class="dr-pad"
        tabindex="0"
        role="group"
        aria-label="Perceptual space. Arrow keys move the sound."
        data-pad=""
      >
        <svg class="dr-contours" viewBox="0 0 500 400" preserveAspectRatio="none" aria-hidden="true">
          {[
            [0, 0, '#2fbcca'],
            [500, 0, '#a788e5'],
            [0, 400, '#6d87dc'],
            [500, 400, '#2cc7a7'],
          ].map(([x, y, color]) => (
            <g fill="none" stroke={color} stroke-width=".8">
              {[78, 132, 195, 265, 350].map((r) => (
                <ellipse cx={x} cy={y} rx={r} ry={Number(r) * 0.89} />
              ))}
            </g>
          ))}
        </svg>
        {corners.map((c) => (
          <span class={'dr-corner ' + c.at} title={c.name + ': ' + c.effect}>
            {c.name}
          </span>
        ))}
        {mapPoints.map((p, i) => (
          <button
            type="button"
            class="dr-map-dot"
            style={'left:' + p.x * 100 + '%;top:' + p.y * 100 + '%'}
            title={p.name + ': toward ' + p.effect}
            aria-label={p.name + ': toward ' + p.effect}
            data-point={i}
          />
        ))}
        <span class="dr-cursor" data-cursor="">
          <i />
          <b data-map-label="">Luminous Hall</b>
        </span>
      </div>
      <div class="dr-map-foot">
        <span class="dr-xy" title="Double-click a value to type it">
          <i class="swatch aqua" />X{' '}
          <b data-xy="spaceX" tabindex="0" role="button" aria-label="Space X, double-click to type">
            50
          </b>
          {' · '}Y{' '}
          <b data-xy="spaceY" tabindex="0" role="button" aria-label="Space Y, double-click to type">
            50
          </b>
        </span>
        <span>Drag to shape space</span>
      </div>
    </section>
  );
}
function ModeSelect() {
  return (
    <select class="dr-mode" aria-label="Reverb mode" data-field="mode">
      {specs[1].values.map((name, i) => (
        <option value={i}>{name}</option>
      ))}
    </select>
  );
}
export function FrequencyPanel() {
  return (
    <section class="dr-panel dr-frequency">
      <div class="dr-panel-title">
        <div>
          <Icon name="filter" />
          <h2>Frequency editor</h2>
        </div>
        <div class="dr-switch" role="group" aria-label="EQ layer">
          <Button action="pre" title="Edit pre EQ (reverb input)" text="Pre EQ" />
          <Button action="decay" title="Edit decay EQ" text="Decay EQ" />
          <Button action="tone" title="Edit post EQ" text="Post EQ" />
        </div>
      </div>
      <div class="dr-chart-wrap">
        <div class="dr-chart-keys">
          <span class="aqua" data-eq-unit="">
            Decay rate
          </span>
          <label>
            Analyzer{' '}
            <select data-field="analyzer" aria-label="Analyzer">
              <option>Wet + output</option>
              <option>Wet</option>
              <option>Output</option>
              <option>Off</option>
            </select>
          </label>
        </div>
        <div class="dr-chart" data-chart="">
          <canvas data-chart-canvas="" aria-label="Frequency response and measured spectra"></canvas>
          <div class="dr-handles" data-handles="">
            {[0, 1, 2].map((n) => (
              <button
                type="button"
                class="dr-handle"
                data-band={n}
                aria-label={['Low', 'Mid', 'High'][n] + ' EQ band. Arrow keys change frequency and value.'}
              >
                <span>{n + 1}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
export function Drawer() {
  return (
    <aside class="dr-drawer" hidden={true} aria-label="All reverb parameters">
      <header>
        <h2>Parameters</h2>
        <Button action="advanced" title="Close parameters" icon="close" />
      </header>
      <div class="dr-fields">
        {specs
          .filter((p) => p.name !== 'preset' && p.name !== 'mode')
          .map((p) => (
            <label>
              {labels[p.name]}
              <span>
                <input
                  type="number"
                  step="any"
                  data-extra={p.name}
                  min={p.min}
                  max={p.max}
                  value={p.default}
                />
                {'unit' in p ? p.unit : ''}
              </span>
            </label>
          ))}
      </div>
    </aside>
  );
}
export function Transport({ clips = [] }: { clips?: readonly AuditionClip[] }) {
  return (
    <footer class="dr-transport">
      <div class="dr-audition">
        <Button action="play" title="Audition sound" icon="play" text="Audition" className="dr-play" />
        <select data-field="source" aria-label="Audition source">
          {sources.map((s) => (
            <option>{s}</option>
          ))}
          {clipGroups(clips).map(([group, items]) => (
            <optgroup label={group}>
              {items.map(([clip, i]) => (
                <option value={'clip:' + i}>{clip.name}</option>
              ))}
            </optgroup>
          ))}
        </select>
        <Button action="file" title="Open audio file" icon="file" />
        <input type="file" data-file="" accept="audio/*,.wav,.aif,.aiff" hidden={true} />
        <Button action="mic" title="Live microphone input" icon="mic" />
        <Button action="monitor" title="Monitor microphone" text="Monitor" className="mic-monitor" />
      </div>
      <div class="dr-status" role="status" data-status="">
        Loading preview…
      </div>
      <div class="dr-record">
        <Button action="midi" title="Connect MIDI input" icon="midi" text="MIDI" />
        <Button action="export" title="Render an offline WAV" icon="download" text="Render" />
      </div>
    </footer>
  );
}
export function Editor({
  prefix,
  values,
  clips = [],
}: {
  prefix: string;
  values: Values;
  clips?: readonly AuditionClip[];
}) {
  return (
    <article class="dr-editor" aria-label="defuss-reverb">
      <Header />
      <div class="dr-rack">
        <Scope />
        <div class="dr-macros">
          {macros.map((name) => (
            <Knob name={name} prefix={prefix} value={values[name]} />
          ))}
        </div>
        <Scope output />
      </div>
      <div class="dr-deck">
        <FrequencyPanel />
        <SpacePanel />
      </div>
      <Transport clips={clips} />
      <Drawer />
    </article>
  );
}
