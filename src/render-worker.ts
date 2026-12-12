/** Render worker of a threaded reverb node: waits on the shared state with Atomics.wait and renders every quantum the
 * AudioWorklet queued. It never returns to its event loop while running, so all control arrives through the rings.
 * VERIFIED: tests/browser.py (threaded) and tests/docs.py run it in Chromium on isolated pages with zero underruns. */
import { RingRenderer, RUN, SIGNAL, type SharedRings } from './rings.js';
interface Init {
  module: WebAssembly.Module;
  sampleRate: number;
  params: Record<string, number>;
  events: { frame: number; id: number; value: number }[];
  shared: SharedRings;
}
self.onmessage = (e: MessageEvent<Init>) => {
  let renderer: RingRenderer;
  try {
    const { module, sampleRate, params, events, shared } = e.data;
    renderer = new RingRenderer(module, sampleRate, params, events, shared);
  } catch (error) {
    self.postMessage({ error: String(error) });
    return;
  }
  self.postMessage({ ready: true });
  const state = renderer.state;
  try {
    while (Atomics.load(state, RUN)) {
      const seen = Atomics.load(state, SIGNAL);
      renderer.pump();
      // Wakes on the next queued quantum; the timeout only bounds how long a stop request waits.
      Atomics.wait(state, SIGNAL, seen, 100);
    }
  } catch (error) {
    Atomics.store(state, RUN, 0);
    self.postMessage({ error: String(error) });
  }
  self.postMessage({ closed: true });
  self.close();
};
