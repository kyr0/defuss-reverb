/** Consume the release tarball like a user: `bun pm pack`, a fresh project, `bun add <tgz>`, then the installed package
 * renders every input/*.wav through factory programs in Node and Bun and passes a strict TypeScript consumer.
 * Usage: node scripts/check-pack.mjs [tgz].
 * VERIFIED: the consumer stays in tmp/e2e/consumer because `make e2e` serves it to tests/browser.py next. */
import { mkdir, writeFile, copyFile, rm, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
const root = fileURLToPath(new URL('../', import.meta.url));
const bun = process.env.BUN || 'bun';
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
const e2e = join(root, 'tmp/e2e'),
  dir = join(e2e, 'consumer');
await rm(e2e, { recursive: true, force: true });
await mkdir(dir, { recursive: true });
let tgz = process.argv[2] && resolve(process.argv[2]);
if (!tgz) {
  run(bun, ['pm', 'pack', '--quiet', '--destination', e2e], root);
  tgz = join(e2e, (await readdir(e2e)).find((f) => f.endsWith('.tgz')));
}
await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'reverb-consumer', private: true, type: 'module' }));
run(bun, ['add', '--silent', tgz, 'defuss-audio-processors@0.2.1'], dir);
await copyFile(join(root, 'tests/packed-consumer.mjs'), join(dir, 'check.mjs'));
const input = join(root, 'input'),
  output = join(root, 'output/e2e');
run(process.execPath, ['check.mjs', input, join(output, 'node')], dir);
run(bun, ['check.mjs', input, join(output, 'bun')], dir);
await writeFile(
  join(dir, 'check.ts'),
  `import fx,{ getPreset,createReverbNode,midiEvent,type Parameter } from 'defuss-reverb';
import { mountReverbEditor } from 'defuss-reverb/ui';
import { Figures,processor,bind } from 'defuss-reverb/ui/effects/reverb';
import {type Processor} from 'defuss-audio-processors';
import { specs, presets } from 'defuss-reverb/bank';
import { getPreset as preset } from 'defuss-reverb/programs';
import { midiEvent as mapMidi } from 'defuss-reverb/midi';
import { wasmURL } from 'defuss-reverb/graph';
const p:Processor=processor; const state=getPreset('909 Clap');
const q:Parameter='wet'; const e=midiEvent([0xb0,91,127],21);
const graph=(ctx:AudioContext)=>createReverbNode(ctx,{params:state,events:e?[e]:[]});
const editor=async(root:HTMLElement)=>{const ed=await mountReverbEditor(root,{params:state});await ed.loadAudio('take',new ArrayBuffer(0));};
const own:Processor['spec']={name:'reverb',wasm:wasmURL('simd'),params:specs,outputs:2};
void [fx,p,q,graph,editor,Figures,bind,presets,preset('Luminous Hall'),mapMidi([0xc0,3],0),own];`,
);
run(
  process.execPath,
  [
    join(root, 'node_modules/typescript/bin/tsc'),
    '--strict',
    '--skipLibCheck',
    '--target',
    'ES2022',
    '--module',
    'ESNext',
    '--moduleResolution',
    'Bundler',
    '--noEmit',
    'check.ts',
  ],
  dir,
);
console.log('Packed TypeScript consumer passed.');
