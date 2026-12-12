import type { Values } from '../bank.js';
import type { SignalFrame, Trace } from './signal.js';
import { response, xAt, hzAt, yAt, isGain, layers, type Layer } from './response.js';

// CSS sizes from the ResizeObserver, so painting never reads layout.
const sizes = new WeakMap<Element, { width: number; height: number }>();
function setup(canvas: HTMLCanvasElement) {
  const box = sizes.get(canvas) ?? canvas.getBoundingClientRect(),
    width = box.width,
    height = box.height,
    dpr = Math.min(2, window.devicePixelRatio || 1);
  if (!width || !height) return null;
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const g = canvas.getContext('2d');
  if (!g) return null;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, width, height);
  return { g, width, height };
}
function line(g: CanvasRenderingContext2D, x: number, y: number, x2: number, y2: number, color: string) {
  g.strokeStyle = color;
  g.lineWidth = 0.85;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x2, y2);
  g.stroke();
}
export function densityAlpha(mix: number, bypass: number) {
  return bypass >= 0.5 ? 0 : Math.min(1, Math.max(0, mix));
}
/** The wet spectral history as one bins × frames image (oldest frame on top); a pixel's alpha is the old rectangle's
 * opacity without the wet factor, which drawing applies as globalAlpha. */
class Density {
  readonly canvas = document.createElement('canvas');
  private image?: ImageData;
  draw(history: readonly Trace[]) {
    const rows = history.length,
      bins = rows ? history[0].spectrum.length : 0;
    if (!rows || !bins) return null;
    const c = this.canvas,
      g = c.getContext('2d')!;
    if (c.width !== bins || c.height !== rows || !this.image) {
      c.width = bins;
      c.height = rows;
      this.image = g.createImageData(bins, rows);
    }
    const d = this.image.data;
    d.fill(0);
    for (let i = 0; i < rows; ++i) {
      const f = history[i];
      for (let j = 0; j < bins; ++j) {
        const opacity = Math.min(1, 0.85 * f.density * f.spectrum[j] ** 1.45);
        if (opacity < 0.004) continue;
        const k = 4 * (i * bins + j);
        d[k] = 21;
        d[k + 1] = 219;
        d[k + 2] = 192;
        d[k + 3] = Math.round(255 * opacity);
      }
    }
    g.putImageData(this.image, 0, 0);
    return c;
  }
}
function scope(
  canvas: HTMLCanvasElement | null,
  trace: Trace | undefined,
  history: HTMLCanvasElement | null | false,
  alpha: number,
) {
  if (!canvas) return;
  const setupCanvas = setup(canvas);
  if (!setupCanvas) return;
  const { g, width: w, height: h } = setupCanvas,
    top = 25,
    bottom = h - 16,
    height = bottom - top;
  if (history !== false) {
    canvas.dataset.densityAlpha = String(alpha);
    if (history && alpha > 0) {
      g.save();
      g.globalAlpha = alpha;
      g.imageSmoothingEnabled = false;
      g.drawImage(history, 0, top, w, height);
      g.restore();
    }
  }
  for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000])
    line(g, xAt(f) * w, 0, xAt(f) * w, h, '#52778a29');
  for (let i = 0; i < 4; i++) line(g, 0, top + (i * height) / 3, w, top + (i * height) / 3, '#52778a26');
  if (!trace) return;
  const s = trace.spectrum;
  g.beginPath();
  for (let i = 0; i < s.length; ++i) {
    let x = (i * w) / (s.length - 1),
      y = bottom - height * s[i];
    if (i) g.lineTo(x, y);
    else g.moveTo(x, y);
  }
  g.strokeStyle = '#38e7e1';
  g.lineWidth = 1.45;
  g.stroke();
  g.lineTo(w, bottom);
  g.lineTo(0, bottom);
  g.closePath();
  let grad = g.createLinearGradient(0, top, 0, bottom);
  grad.addColorStop(0, '#24d9d738');
  grad.addColorStop(1, '#23bbbf02');
  g.fillStyle = grad;
  g.fill();
  g.beginPath();
  const wave = trace.wave;
  for (let i = 0; i < wave.length; i++) {
    let x = (i * w) / (wave.length - 1),
      y = top + height * (0.45 - 0.43 * Math.tanh(wave[i] * 3));
    if (i) g.lineTo(x, y);
    else g.moveTo(x, y);
  }
  g.strokeStyle = '#ee8aca';
  g.lineWidth = 1.05;
  g.stroke();
}
/** Plot geometry of the frequency chart for a CSS size. */
function chartBox(w: number, h: number, layer: Layer) {
  const left = 44,
    top = 12,
    right = w - 38,
    bottom = h - 29,
    W = right - left,
    H = bottom - top;
  return {
    left,
    top,
    right,
    bottom,
    W,
    H,
    posX: (f: number) => left + xAt(f) * W,
    posY: (v: number, l: Layer = layer) => top + yAt(v, l) * H,
  };
}
type Box = ReturnType<typeof chartBox>;
/** Grid and labels: they change only with the layer and the size. */
function chartGrid(g: CanvasRenderingContext2D, w: number, layer: Layer, box: Box) {
  const { left, top, right, bottom, W, posX, posY } = box;
    g.font = '10px ui-monospace, monospace';
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    const ticks = layer === 'decay' ? [0.125, 0.25, 0.5, 1, 2, 4] : [-12, -6, 0, 6, 12];
    for (const t of ticks) {
      let y = posY(t, layer);
      line(g, left, y, right, y, t === (isGain(layer) ? 0 : 1) ? '#48747599' : '#34445080');
      g.fillStyle = '#8499a8';
      g.fillText(
        layer === 'decay' ? t * 100 + '%' : (t > 0 ? '+' : '') + t,
        w > 300 ? left - 7 : left - 3,
        y,
      );
    }
    g.textAlign = 'left';
    g.fillStyle = layer === 'decay' ? '#bc9c74' : '#6aa8a6';
    const alt: Layer = layer === 'decay' ? 'tone' : 'decay';
    for (const t of alt === 'tone' ? [-12, -6, 0, 6, 12] : [0.125, 0.25, 0.5, 1, 2, 4]) {
      g.fillText(alt === 'tone' ? (t > 0 ? '+' : '') + t + '' : t * 100 + '%', right + 6, posY(t, alt));
    }
    for (const f of [
      20, 30, 40, 50, 70, 100, 150, 200, 300, 400, 500, 700, 1000, 1500, 2000, 3000, 4000, 5000, 7000, 10000,
      15000, 20000,
    ]) {
      const x = posX(f);
      line(g, x, top, x, bottom, [100, 1000, 10000].includes(f) ? '#47617370' : '#2939466a');
      const labels =
        W > 385 ? [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000] : [20, 100, 500, 2000, 10000];
      if (labels.includes(f)) {
        g.textAlign = 'center';
        g.fillStyle = '#8197a7';
        g.fillText(f >= 1000 ? f / 1000 + 'k' : String(f), x, bottom + 15);
      }
    }
}
/** The three EQ layers' curves: they change only with the parameters, the layer and the size. */
function chartCurves(g: CanvasRenderingContext2D, p: Values, layer: Layer, rate: number, box: Box) {
  const { left, right, bottom, top, W, posY } = box;
    for (const l of [...layers.filter((x) => x !== layer), layer]) {
      const value = response(p, l, rate),
        active = l === layer;
      let path = new Path2D();
      for (let i = 0; i <= 200; ++i) {
        let x = left + (i * W) / 200,
          y = posY(value(hzAt(i / 200)), l);
        if (i) path.lineTo(x, y);
        else path.moveTo(x, y);
      }
      const rgb = l === 'decay' ? '47,221,210' : l === 'tone' ? '248,186,99' : '167,136,229';
      g.strokeStyle = 'rgba(' + rgb + ',' + (active ? 0.98 : 0.78) + ')';
      g.lineWidth = active ? 2.1 : 1.55;
      g.stroke(path);
      if (active) {
        path.lineTo(right, bottom);
        path.lineTo(left, bottom);
        path.closePath();
        const gr = g.createLinearGradient(0, top, 0, bottom);
        gr.addColorStop(0, 'rgba(' + rgb + ',.20)');
        gr.addColorStop(1, 'rgba(' + rgb + ',.012)');
        g.fillStyle = gr;
        g.fill(path);
      }
    }
}
/** An offscreen copy of a canvas's pixels, redrawn only when its key changes. */
class Layered {
  readonly canvas = document.createElement('canvas');
  private key = '';
  get(target: HTMLCanvasElement, key: string, draw: (g: CanvasRenderingContext2D) => void) {
    const c = this.canvas;
    if (key === this.key && c.width === target.width && c.height === target.height) return c;
    this.key = key;
    c.width = target.width;
    c.height = target.height;
    const g = c.getContext('2d')!,
      dpr = target.width / Math.max(1, sizes.get(target)?.width ?? target.getBoundingClientRect().width);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(g);
    return c;
  }
}
/** VERIFIED: painting stops while the editor is off-screen, and the static parts of the chart and the spectral
 * history are images redrawn only when they change; measured main-thread time while playing is in docs/verification.md. */
export class Display {
  private size: ResizeObserver;
  private view: IntersectionObserver;
  private frame?: SignalFrame;
  private history: Trace[] = [];
  private canvas: HTMLCanvasElement;
  private input: HTMLCanvasElement;
  private output: HTMLCanvasElement;
  private density = new Density();
  private densityImage: HTMLCanvasElement | null = null;
  private grid = new Layered();
  private curves = new Layered();
  /** False while the editor is scrolled out of view; the live analysis skips its work then. */
  visible = true;
  private stale = false;
  constructor(
    private root: HTMLElement,
    private state: () => Values,
    private layer: () => Layer,
    private analyzer: () => string,
  ) {
    this.canvas = root.querySelector('[data-chart-canvas]')!;
    this.input = root.querySelector('[data-scope=input]')!;
    this.output = root.querySelector('[data-scope=output]')!;
    this.size = new ResizeObserver((entries) => {
      for (const e of entries) sizes.set(e.target, { width: e.contentRect.width, height: e.contentRect.height });
      this.paint();
    });
    for (const c of [this.canvas, this.input, this.output]) if (c) this.size.observe(c);
    this.view = new IntersectionObserver(([e]) => {
      this.visible = e.isIntersecting;
      if (this.visible && this.stale) this.paint();
    });
    this.view.observe(this.root);
  }
  show(frame: SignalFrame, history?: Trace[]) {
    this.frame = frame;
    if (history) this.history = history;
    else {
      this.history.push(frame.wet);
      if (this.history.length > 36) this.history.shift();
    }
    this.densityImage = this.visible ? this.density.draw(this.history) : null;
    this.stale = !this.visible;
    this.paint();
  }
  reset() {
    this.history = [];
    this.densityImage = null;
    this.frame = undefined;
    this.paint();
  }
  destroy() {
    this.size.disconnect();
    this.view.disconnect();
  }
  paint() {
    if (!this.visible) {
      this.stale = true;
      return;
    }
    if (this.stale) this.densityImage = this.density.draw(this.history);
    this.stale = false;
    const p = this.state(),
      layer = this.layer(),
      frame = this.frame;
    scope(this.input, frame?.input, false, 0);
    scope(this.output, frame?.output, this.densityImage, densityAlpha(p.wet, p.bypass));
    if (frame) {
      const db = (peak: number) => (peak > 1e-6 ? (20 * Math.log10(peak)).toFixed(1) + ' dBFS' : '−∞ dBFS');
      const inp = this.root.querySelector('[data-meta=input]'),
        out = this.root.querySelector('[data-meta=output]');
      if (inp) inp.textContent = db(frame.input.peak);
      if (out)
        out.textContent =
          db(frame.output.peak) + ' · WET ' + Math.round(densityAlpha(p.wet, p.bypass) * 100) + '%';
    }
    const s = setup(this.canvas);
    if (!s) return;
    const { g, width: w, height: h } = s;
    const box = chartBox(w, h, layer),
      { left, top, right, bottom, W, H } = box,
      rate = frame?.rate ?? 48000;
    if (W < 1 || H < 1) return;
    const size = w + 'x' + h + '@' + this.canvas.width;
    g.drawImage(
      this.grid.get(this.canvas, size + layer, (c) => chartGrid(c, w, layer, chartBox(w, h, layer))),
      0,
      0,
      w,
      h,
    );
    g.save();
    g.beginPath();
    g.rect(left, top, W, H);
    g.clip();
    const plot = (values: Float32Array, col: string, fill: string) => {
      g.beginPath();
      values.forEach((v, i) => {
        const x = left + (i * W) / (values.length - 1),
          y = bottom - v * H * 0.89;
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      });
      g.strokeStyle = col;
      g.lineWidth = 1.05;
      g.stroke();
      g.lineTo(right, bottom);
      g.lineTo(left, bottom);
      g.closePath();
      let gr = g.createLinearGradient(0, top, 0, bottom);
      gr.addColorStop(0, fill);
      gr.addColorStop(1, '#15213010');
      g.fillStyle = gr;
      g.fill();
    };
    const mode = this.analyzer();
    if (frame && mode !== 'Off') {
      if (mode !== 'Wet') plot(frame.output.spectrum, '#b4c6de86', '#74879c61');
      if (mode !== 'Output') plot(frame.wet.spectrum, '#87a2ac94', '#527c8050');
    }
    g.restore();
    g.drawImage(
      this.curves.get(this.canvas, size + layer + rate + JSON.stringify(p), (c) => {
        c.save();
        c.beginPath();
        c.rect(left, top, W, H);
        c.clip();
        chartCurves(c, p, layer, rate, chartBox(w, h, layer));
        c.restore();
      }),
      0,
      0,
      w,
      h,
    );
  }
}
