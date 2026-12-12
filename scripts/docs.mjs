/** Assemble the static docs site: docs/lib/ mirrors the built package (dist, wasm, presets), adds the self-hosted
 * fonts and every notice the served files need, and bundles docs/src/main.tsx. Run after scripts/build.mjs.
 * VERIFIED: index.html's import map points into docs/lib/, so the site runs the package files a consumer installs. */
import { build } from 'esbuild';
import { codeToTokens } from 'shiki';
import { cp, mkdir, rm, copyFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const lib = 'docs/lib/';
await rm(lib, { recursive: true, force: true });
await mkdir(lib + 'licenses', { recursive: true });
for (const dir of ['dist', 'wasm', 'presets']) await cp(dir, lib + dir, { recursive: true });
for (const family of ['bricolage-grotesque', 'instrument-sans', 'jetbrains-mono']) {
  const from = 'node_modules/@fontsource-variable/' + family + '/';
  await cp(from + 'files', lib + 'fonts/' + family + '/files', { recursive: true });
  await copyFile(from + 'index.css', lib + 'fonts/' + family + '/index.css');
  await copyFile(from + 'LICENSE', lib + 'licenses/' + family + '-OFL.txt');
}
for (const name of await readdir('dist/licenses')) await copyFile('dist/licenses/' + name, lib + 'licenses/' + name);
await copyFile('LICENSE', lib + 'licenses/defuss-reverb.txt');
// The editor's audition menu lists docs/assets/demo_patterns by category: the file name's prefix code picks the group
// and the words after its repeated code form the name (ARP-054-arp-trance-16th.mp3 → Arps · Trance 16th).
const CATEGORIES = { ARP: 'Arps', BS: 'Bass', DR: 'Drums', LD: 'Leads', PD: 'Pads', PL: 'Plucks', SQ: 'Sequences' };
const patterns = (await readdir('docs/assets/demo_patterns'))
  .filter((file) => file.endsWith('.mp3'))
  .sort()
  .map((file) => {
    const [code, , , ...words] = file.slice(0, -4).split('-');
    return {
      group: CATEGORIES[code] ?? 'Patterns',
      name: words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') || file,
      url: './assets/demo_patterns/' + file,
    };
  });
await writeFile(lib + 'patterns.json', JSON.stringify(patterns, null, 1) + '\n');
// The package's unbundled graph module imports ringbuf.js; the import map serves this unmodified copy.
await copyFile('node_modules/ringbuf.js/dist/index.mjs', lib + 'ringbuf.mjs');
// "Use it in a project" is highlighted here, not in the browser: the page gets colored spans without Shiki's grammars.
const { SNIPPETS } = await import('../docs/src/snippets.ts');
const snippets = [];
for (const [title, lang, code] of SNIPPETS) {
  const { tokens } = await codeToTokens(code, { lang, theme: 'github-dark-default' });
  snippets.push({ title, lines: tokens.map((line) => line.map((t) => [t.content, t.color])) });
}
await build({
  entryPoints: ['docs/src/main.tsx'],
  plugins: [
    {
      name: 'snippets',
      setup(b) {
        b.onResolve({ filter: /^virtual:snippets$/ }, (a) => ({ path: a.path, namespace: 'snippets' }));
        b.onLoad({ filter: /.*/, namespace: 'snippets' }, () => ({ contents: JSON.stringify(snippets), loader: 'json' }));
      },
    },
  ],
  outfile: lib + 'site.js',
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  legalComments: 'inline',
  jsx: 'automatic',
  jsxImportSource: 'defuss-morph',
  external: ['defuss-reverb/*', '#reverb/*'],
  logLevel: 'warning',
});
console.log('Built the docs site in ' + lib);
