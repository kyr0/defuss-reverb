/** Static server for the editor, the docs page and the browser fixtures: `node scripts/serve.mjs [root]`.
 * Without PORT it listens on DEFAULT_PORT, or on a free port the OS assigns when that one is taken; an explicit PORT
 * that is taken is a startup error. The `listening` log line carries the URL either way. */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, extname, sep, join } from 'node:path';
const log = (level, message, fields = {}) =>
  console.log(
    [new Date().toISOString(), level, message, ...Object.entries(fields).map(([k, v]) => k + '=' + v)].join(' '),
  );
// VERIFIED: an uncommon port, so the preview does not collide with the usual dev-server ports (3000, 5173, 8080).
const DEFAULT_PORT = 47831;
const root = resolve(process.argv[2] ?? fileURLToPath(new URL('../', import.meta.url))),
  requested = process.env.PORT ? Number(process.env.PORT) : null,
  isolated = !process.env.NO_ISOLATION;
if (requested !== null && (!Number.isInteger(requested) || requested < 0 || requested > 65535)) {
  log('ERROR', 'invalid PORT', { value: process.env.PORT });
  process.exit(2);
}
if (!(await stat(root).catch(() => null))?.isDirectory()) {
  log('ERROR', 'root is not a directory', { root });
  process.exit(2);
}
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
  '.png': 'image/png',
  '.md': 'text/markdown; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};
async function file(url) {
  const pathname = decodeURIComponent(new URL(url, 'http://localhost').pathname);
  let path = resolve(root, '.' + pathname);
  if (path !== root && !path.startsWith(root + sep)) return null;
  let info = await stat(path).catch(() => null);
  if (info?.isDirectory()) info = await stat((path = join(path, 'index.html'))).catch(() => null);
  // VERIFIED: the package root has no index.html; README promises the standalone editor there.
  if (!info && pathname === '/') info = await stat((path = join(root, 'demo/defuss-reverb.html'))).catch(() => null);
  return info?.isFile() ? path : null;
}
const server = createServer(async (req, res) => {
  const path = await file(req.url).catch(() => null),
    body = path && (await readFile(path).catch(() => null));
  if (!body) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  res.writeHead(200, {
    'Content-Type': types[extname(path)] ?? 'application/octet-stream',
    ...(isolated
      ? { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }
      : {}),
    'Cache-Control': 'no-cache',
  });
  res.end(body);
});
server.on('listening', () =>
  log('INFO', 'listening', { url: 'http://127.0.0.1:' + server.address().port, root, isolated }),
);
let fallback = false;
server.on('error', (error) => {
  if (error.code === 'EADDRINUSE' && requested === null && !fallback) {
    log('WARN', 'default port in use, asking the OS for a free one', { port: DEFAULT_PORT });
    fallback = true;
    server.listen(0, '127.0.0.1');
    return;
  }
  log('ERROR', 'cannot listen', { port: requested ?? DEFAULT_PORT, code: error.code });
  process.exit(2);
});
server.listen(requested ?? DEFAULT_PORT, '127.0.0.1');
process.on('SIGTERM', () => {
  log('INFO', 'stopping', { signal: 'SIGTERM' });
  server.close(() => process.exit(0));
  server.closeAllConnections();
});
