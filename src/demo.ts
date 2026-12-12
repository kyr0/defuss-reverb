import { mountReverbEditor } from './ui/index.js';
import { supportsSimd } from './graph.js';
interface Payload {
  scalar: string;
  simd: string;
  worklet: string;
  worker: string;
  renderWorker: string;
}
declare global {
  interface Window {
    defussReverb?: Awaited<ReturnType<typeof mountReverbEditor>>;
  }
}
async function boot() {
  const target = document.getElementById('instrument')!;
  const payload = document.getElementById('dr-payload');
  let opts = {};
  if (payload) {
    const assets: Payload = JSON.parse(payload.textContent!);
    const bytes = Uint8Array.from(atob(supportsSimd() ? assets.simd : assets.scalar), (c) => c.charCodeAt(0));
    const blob = (js: string) => URL.createObjectURL(new Blob([js], { type: 'text/javascript' }));
    opts = {
      module: await WebAssembly.compile(bytes),
      workletURL:
        location.protocol === 'file:'
          ? 'data:text/javascript;charset=utf-8,' + encodeURIComponent(assets.worklet)
          : blob(assets.worklet),
      workerURL: blob(assets.worker),
      renderWorkerURL: blob(assets.renderWorker),
    };
  }
  window.defussReverb = await mountReverbEditor(target, opts);
}
boot().catch((error) => {
  document.getElementById('instrument')!.textContent = String(error);
});
