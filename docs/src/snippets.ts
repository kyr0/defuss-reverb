/** The "Use it in a project" snippets as [title, Shiki language, code]. scripts/docs.mjs highlights them when it
 * builds the site, so the page ships colored spans and no highlighter. */
export const SNIPPETS: [string, string, string][] = [
  ['Install', 'bash', 'bun add defuss-reverb'],
  [
    'Live Web Audio node',
    'ts',
    `import { createReverbNode, getPreset } from 'defuss-reverb';

const fx = await createReverbNode(ctx, { params: getPreset('Luminous Hall') });
source.connect(fx.node);
fx.node.connect(ctx.destination);
fx.set('wet', 0.32);`,
  ],
  [
    'Offline render',
    'ts',
    `import { render, getPreset } from 'defuss-reverb';

const [left, right] = await render({
  sampleRate: 48000, input: [dry], params: getPreset('Supersaw Cathedral'), tail: 7,
});`,
  ],
  [
    'This editor',
    'ts',
    `import { mountReverbEditor } from 'defuss-reverb/ui';
import 'defuss-reverb/ui/style.css';

const editor = await mountReverbEditor(document.getElementById('reverb'));
editor.selectPreset('Orbiting Arpeggio');`,
  ],
];
