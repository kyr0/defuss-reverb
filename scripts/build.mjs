/** Package build: parameter tables, declarations, ES modules, the bundled worklet, the IIFE offline worker, the editor
 * bundle and the single-file demo with both WASM builds embedded.
 * VERIFIED: esbuild rather than a library bundler such as pkgroll: the worklet, the worker and the embedded demo are
 * not library entry points (ARCH.md). */
import { build } from 'esbuild';
import { readFile, writeFile, mkdir, copyFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
execFileSync('python3', ['scripts/tables.py']);
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--emitDeclarationOnly'], {
  stdio: 'inherit',
});
await rm('dist/licenses', { recursive: true, force: true });
await mkdir('dist/ui', { recursive: true });
await mkdir('dist/licenses', { recursive: true });
await mkdir('demo', { recursive: true });
const options = {
  bundle: true,
  target: 'es2022',
  format: 'esm',
  logLevel: 'warning',
  legalComments: 'inline',
  jsx: 'automatic',
  jsxImportSource: 'defuss-morph',
  minify: true,
};
await Promise.all([
  build({
    ...options,
    bundle: false,
    minify: false,
    entryPoints: [
      'src/index.ts',
      'src/graph.ts',
      'src/programs.ts',
      'src/midi.ts',
      'src/bank.ts',
      'src/kernel.ts',
      'src/decay.ts',
      'src/rings.ts',
      'src/ui/effects/reverb.ts',
    ],
    outbase: 'src',
    outdir: 'dist',
  }),
  build({ ...options, entryPoints: ['src/worklet.ts'], outfile: 'dist/worklet.js' }),
  build({
    ...options,
    format: 'iife',
    entryPoints: ['src/offline-worker.ts'],
    outfile: 'dist/offline-worker.js',
  }),
  build({
    ...options,
    format: 'iife',
    entryPoints: ['src/render-worker.ts'],
    outfile: 'dist/render-worker.js',
  }),
  build({
    ...options,
    entryPoints: ['src/ui/index.tsx'],
    external: ['../graph.js', '../bank.js', '../midi.js', '../programs.js', '../kernel.js', '../rings.js'],
    outfile: 'dist/ui/index.js',
  }),
]);
const shad = 'node_modules/defuss-shadcn/dist/components/';
const style =
  (
    await Promise.all(
      ['knob/knob.css', 'number-input/number-input.css', 'button/button.css', 'switch/switch.css'].map((p) =>
        readFile(shad + p, 'utf8'),
      ),
    )
  ).join('\n') +
  '\n' +
  (await readFile('src/ui/style.css', 'utf8'));
await writeFile('dist/ui/style.css', style);
const licenses = [
  'ringbuf.js',
  'defuss',
  'defuss-shadcn',
  'defuss-query',
  'defuss-morph',
  'defuss-store',
  'defuss-dataview',
];
for (const name of licenses)
  await copyFile(join('node_modules', name, 'LICENSE'), join('dist/licenses', name + '.txt')).catch(
    async () => copyFile(join('node_modules', name, 'LICENSE.txt'), join('dist/licenses', name + '.txt')),
  );
await copyFile('licenses/CloudSeedCore.txt', 'dist/licenses/CloudSeedCore.txt');
await copyFile(shad + 'NOTICE.txt', 'dist/licenses/defuss-shadcn-NOTICE.txt');
const toolchain = ['Zig', 'libcxx', 'libcxxabi', 'wasi-libc', 'musl', 'cloudlibc'];
for (const name of toolchain)
  await copyFile('licenses/' + name + '.txt', 'dist/licenses/' + name + '.txt');
const runtimeNotices = (
  await Promise.all(toolchain.map((name) => readFile('dist/licenses/' + name + '.txt', 'utf8')))
).join('\n');
const licenseText =
  runtimeNotices +
  '\n' +
  (
    await Promise.all(
      licenses.map(async (name) => name + '\n' + (await readFile('dist/licenses/' + name + '.txt', 'utf8'))),
    )
  ).join('\n\n') +
  '\n' +
  (await readFile(shad + 'NOTICE.txt', 'utf8'));
const demoJS = (await build({ ...options, entryPoints: ['src/demo.ts'], write: false })).outputFiles[0].text;
const embedded = {};
for (const v of ['scalar', 'simd'])
  embedded[v] = (await readFile('wasm/reverb-' + v + '.wasm')).toString('base64');
embedded.worklet = await readFile('dist/worklet.js', 'utf8');
embedded.worker = await readFile('dist/offline-worker.js', 'utf8');
embedded.renderWorker = await readFile('dist/render-worker.js', 'utf8');
const pageCSS =
  'html{min-height:100%;background:#070d13;color:#dbeae9}body{margin:0;min-height:100vh;display:grid;align-items:center;background:radial-gradient(ellipse at 18% 0%,#14232d77,transparent 58%),#080e14}main{box-sizing:border-box;width:min(1680px,100%);margin:auto;padding:clamp(8px,2.1vw,35px)}@media(max-width:700px){main{padding:7px}}';
const page =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#0b1118"><title>defuss-reverb · Reverb editor</title><style>' +
  style +
  '\n' +
  pageCSS +
  '</style></head><body><main id="instrument" aria-label="Reverb editor"></main><script type="application/json" id="dr-payload">' +
  JSON.stringify(embedded).replaceAll('<', '\\u003c') +
  '</script><script type="module">' +
  demoJS.replace(/<\/script/gi, '<\\/script') +
  '</script><script type="text/plain" id="licenses">' +
  (
    licenseText +
    '\n\n' +
    (await readFile('LICENSE', 'utf8')) +
    '\n\n' +
    (await readFile('licenses/CloudSeedCore.txt', 'utf8'))
  ).replace(/<\/script/gi, '<\\/script') +
  '</script></body></html>';
await writeFile('demo/defuss-reverb.html', page);
console.log(
  'Built package, declarations and self-contained demo (' +
    Math.round(Buffer.byteLength(page) / 1024) +
    ' KiB).',
);
