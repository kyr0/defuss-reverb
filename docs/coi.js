// Cross-origin isolation for a static host that cannot send response headers, such as GitHub Pages. The threaded
// reverb shares memory between its render worker and the AudioWorklet, which browsers allow only on a
// cross-origin-isolated page. Loaded by the page, this file registers itself as the site's service worker and reloads
// once that worker controls the page; running as the service worker, it adds COOP and COEP to every same-origin
// response. Where the server sends the headers itself (`make start`), the page is already isolated and nothing is
// registered. Without either, the reverb renders on the audio thread instead.
// VERIFIED: tests/docs.py serves the site without isolation headers and waits for crossOriginIsolated after the reload.
if (typeof window === 'undefined') {
  self.addEventListener('install', () => self.skipWaiting());
  self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
  self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (new URL(request.url).origin !== self.location.origin) return;
    if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return;
    event.respondWith(
      fetch(request).then((response) => {
        if (response.status === 0) return response;
        const headers = new Headers(response.headers);
        headers.set('Cross-Origin-Opener-Policy', 'same-origin');
        headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
      }),
    );
  });
} else if (window.crossOriginIsolated) {
  sessionStorage.removeItem('defuss-reverb:coi-reload');
} else if (window.isSecureContext && navigator.serviceWorker) {
  // One reload per tab session: a page still not isolated after it means the browser ignores the worker's headers.
  const reload = () => {
    if (sessionStorage.getItem('defuss-reverb:coi-reload')) return;
    sessionStorage.setItem('defuss-reverb:coi-reload', '1');
    location.reload();
  };
  navigator.serviceWorker.register(document.currentScript.src).then(
    () =>
      navigator.serviceWorker.controller
        ? reload()
        : navigator.serviceWorker.addEventListener('controllerchange', reload),
    () => {},
  );
}
