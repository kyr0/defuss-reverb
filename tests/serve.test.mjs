import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
const script = fileURLToPath(new URL('../scripts/serve.mjs', import.meta.url)),
  docs = fileURLToPath(new URL('../docs', import.meta.url));
const DEFAULT_PORT = 47831; // scripts/serve.mjs DEFAULT_PORT

/** Start the real server; resolves with its first log line that matches `until`, or its exit code. */
function serve(env, until = /listening/) {
  const env2 = { ...process.env, ...env };
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete env2[k];
  const child = spawn(process.execPath, [script, docs], { env: env2 });
  let out = '';
  const result = new Promise((resolve) => {
    child.stdout.on('data', (d) => {
      out += d;
      const line = out.split('\n').find((l) => until.test(l));
      if (line) resolve({ line, out });
    });
    child.on('exit', (code) => resolve({ code, out }));
  });
  return { child, result };
}
const busy = () =>
  new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => resolve(s));
  });

test('the docs server moves off a taken default port, serves docs/ and exits cleanly on SIGTERM', async () => {
  // Whoever holds the default port (this probe or a running preview), it is taken while the server starts.
  const holder = createServer();
  await new Promise((resolve) => holder.once('error', resolve).listen(DEFAULT_PORT, '127.0.0.1', resolve));
  const { child, result } = serve({ PORT: undefined });
  const { line, out } = await result;
  assert.match(out, /^\d{4}-\d\d-\d\dT[\d:.]+Z WARN default port in use/m);
  const url = /url=(\S+)/.exec(line)[1];
  assert.notEqual(new URL(url).port, String(DEFAULT_PORT));
  const page = await fetch(url + '/');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<div id="dr-site">/);
  assert.equal((await fetch(url + '/../package.json')).status, 404);
  const exited = new Promise((resolve) => child.on('exit', resolve));
  child.kill('SIGTERM');
  assert.equal(await exited, 0);
  holder.close();
});
test('an explicit PORT that is taken or invalid stops the server at startup', async () => {
  const taken = await busy();
  const a = await serve({ PORT: String(taken.address().port) }).result;
  assert.equal(a.code, 2);
  assert.match(a.out, / ERROR cannot listen .*code=EADDRINUSE/);
  taken.close();
  const b = await serve({ PORT: 'http' }).result;
  assert.equal(b.code, 2);
  assert.match(b.out, / ERROR invalid PORT/);
});
