import { createReverbNode } from '../graph.js';
import type { Parameter, Values } from '../bank.js';
import { analyze, fftSize, stimulus, type SignalFrame, type Source } from './signal.js';
export interface EditorAudioOptions {
  module: WebAssembly.Module;
  workletURL?: string | URL;
  /** Offline preview and render worker (dist/offline-worker.js). */
  workerURL?: string | URL;
  /** Render worker of the threaded live path (dist/render-worker.js). */
  renderWorkerURL?: string | URL;
  /** Live render-ahead buffer in frames; 0 renders on the audio thread (see createReverbNode). */
  bufferFrames?: number;
}
export class EditorAudio {
  private ctx?: AudioContext;
  private live?: Awaited<ReturnType<typeof createReverbNode>>;
  private source?: AudioBufferSourceNode | MediaStreamAudioSourceNode;
  private stream?: MediaStream;
  private monitor?: GainNode;
  private incoming?: Promise<AudioContext>;
  private frame = 0;
  private generation = 0;
  private closing = false;
  private worker: Worker;
  private seq = 0;
  private pending = new Map<number, { resolve: (r: any) => void; reject: (e: Error) => void }>();
  file?: AudioBuffer;
  fileName = '';
  /** False while nobody can see the analysis: the live loop then skips the spectrum work. */
  watching: () => boolean = () => true;
  kind: 'off' | 'loop' | 'mic' = 'off';
  monitored = false;
  constructor(
    private options: EditorAudioOptions,
    private state: () => Values,
    private receive: (f: SignalFrame) => void,
    private onError: (msg: string) => void,
  ) {
    this.worker = new Worker(options.workerURL ?? new URL('../offline-worker.js', import.meta.url));
    this.worker.onmessage = (e) => {
      const p = this.pending.get(e.data.id);
      if (!p) return;
      this.pending.delete(e.data.id);
      if (e.data.error) p.reject(new Error(e.data.error));
      else p.resolve(e.data.result);
    };
    this.worker.onerror = (e) => {
      for (const p of this.pending.values()) p.reject(new Error(e.message));
      this.pending.clear();
      this.onError(e.message || 'Audio analysis worker could not start');
    };
  }
  private context() {
    if (!this.ctx) this.ctx = new AudioContext({ latencyHint: 'interactive' });
    return this.ctx;
  }
  get contextNow() {
    return this.ctx;
  }
  /** Decode encoded audio (WAV, MP3, …) without selecting it. */
  decode(data: ArrayBuffer) {
    return this.context().decodeAudioData(data);
  }
  /** Make a decoded buffer the File source. */
  use(buffer: AudioBuffer, name: string) {
    this.file = buffer;
    this.fileName = name;
  }
  private async prepare() {
    const c = this.context();
    await c.resume();
    if (!this.incoming)
      this.incoming = (async () => {
        const live = await createReverbNode(c, {
          module: this.options.module,
          workletURL: this.options.workletURL,
          workerURL: this.options.renderWorkerURL,
          bufferFrames: this.options.bufferFrames,
          params: this.state(),
          onError: (e) => this.onError(e.message),
        });
        await live.ready;
        if (this.closing) {
          live.close();
          throw new Error('Editor disposed');
        }
        this.live = live;
        this.monitor = c.createGain();
        this.monitor.gain.value = 0;
        live.node.connect(this.monitor, 0);
        this.monitor.connect(c.destination);
        const analyzers = [2, 0, 1].map((bus) => {
          const a = c.createAnalyser();
          a.fftSize = fftSize;
          live.node.connect(a, bus);
          return a;
        });
        const captures = analyzers.map(() => new Float32Array(fftSize));
        let last = -Infinity;
        const update = (t: number) => {
          if (this.kind !== 'off' && t - last > 36 && this.watching()) {
            last = t;
            analyzers.forEach((a, i) => a.getFloatTimeDomainData(captures[i]));
            this.receive({
              input: analyze(captures[0], c.sampleRate),
              output: analyze(captures[1], c.sampleRate),
              wet: analyze(captures[2], c.sampleRate),
              rate: c.sampleRate,
            });
          }
          this.frame = requestAnimationFrame(update);
        };
        this.frame = requestAnimationFrame(update);
        return c;
      })().catch((e) => {
        this.incoming = undefined;
        throw e;
      });
    return this.incoming;
  }
  private stopSource() {
    this.source?.disconnect();
    if (this.source instanceof AudioBufferSourceNode) {
      try {
        this.source.stop();
      } catch {}
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.source = undefined;
    this.stream = undefined;
    this.kind = 'off';
    // VERIFIED: muting here silenced frozen tails when the source stopped (tests/browser.py frozenAfterStop), so the
    // monitor stays as it is and the reverb tail, or a frozen one, keeps sounding after its source stops.
  }
  stop() {
    ++this.generation;
    if (this.source || this.stream) this.stopSource();
  }
  /** Live path in use: render-ahead frames (0 direct), their latency and late quanta so far. */
  get stats() {
    return {
      active: !!this.live,
      bufferFrames: this.live?.bufferFrames ?? 0,
      latency: this.live?.latency ?? 0,
      underruns: this.live?.underruns() ?? 0,
    };
  }
  /** Rebuild the live node with another buffer; the caller restarts its source. */
  async setBuffer(frames: number) {
    this.options.bufferFrames = frames;
    this.stop();
    const incoming = this.incoming;
    this.incoming = undefined;
    await incoming?.catch(() => {});
    cancelAnimationFrame(this.frame);
    this.live?.close();
    this.monitor?.disconnect();
    this.live = this.monitor = undefined;
  }
  /** Live audition: the looped source, or the microphone `device` (a deviceId; omitted: the system default). */
  async start(source: Source | 'File', mic = false, device?: string) {
    this.stop();
    const token = this.generation;
    const c = await this.prepare();
    if (this.closing || this.generation !== token) return;
    if (mic) {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: device ? { exact: device } : undefined,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      if (this.generation !== token || this.closing) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = stream;
      this.source = c.createMediaStreamSource(this.stream);
      this.kind = 'mic';
    } else {
      const s = c.createBufferSource();
      if (source === 'File' && this.file) s.buffer = this.file;
      else {
        const data = stimulus(
          source === 'File' ? 'Pluck' : source,
          c.sampleRate,
          (4 * 60) / this.state().tempo,
          this.state().tempo,
        );
        const b = c.createBuffer(2, data[0].length, c.sampleRate);
        b.copyToChannel(data[0], 0);
        b.copyToChannel(data[1], 1);
        s.buffer = b;
      }
      s.loop = true;
      this.source = s;
      this.kind = 'loop';
      s.start();
    }
    this.source.connect(this.live!.node);
    this.monitored = !mic;
    this.monitor!.gain.value = mic ? 0 : 1;
  }
  setMonitor() {
    if (this.kind === 'mic' && this.monitor) {
      this.monitored = !this.monitored;
      this.monitor.gain.setTargetAtTime(this.monitored ? 1 : 0, this.context().currentTime, 0.01);
    }
  }
  set(name: Parameter, value: number, frame?: number) {
    this.live?.set(name, value, frame);
  }
  reset() {
    this.live?.reset();
  }
  job(kind: 'preview' | 'render', source: Source | 'File') {
    const id = ++this.seq;
    const file = source === 'File' ? this.file : undefined;
    const length = file && kind === 'preview' ? Math.min(file.length, file.sampleRate) : file?.length;
    const channels = file
      ? Array.from({ length: Math.min(2, file.numberOfChannels) }, (_, i) =>
          file.getChannelData(i).slice(0, length),
        )
      : undefined;
    const promise = new Promise<any>((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.worker.postMessage(
      {
        id,
        kind,
        source: source === 'File' ? 'Pluck' : source,
        module: this.options.module,
        params: this.state(),
        file: file ? { rate: file.sampleRate, channels } : undefined,
      },
      channels?.map((c) => c.buffer) ?? [],
    );
    return promise;
  }
  async dispose() {
    this.closing = true;
    this.stop();
    cancelAnimationFrame(this.frame);
    this.live?.close();
    this.monitor?.disconnect();
    this.worker.terminate();
    for (const p of this.pending.values()) p.reject(new Error('Editor disposed'));
    this.pending.clear();
    if (this.ctx && this.ctx.state !== 'closed') await this.ctx.close();
  }
}
