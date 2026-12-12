# CLI gist

<!-- Commands future agents need that the Makefile verbs do not cover (setup, env, data, deploy):
- VERIFIED[purpose] `cmd`: only after an observed success
- UNKNOWN[purpose] BC gap
Budget 2 KiB (`vae.py doctor --repo .`); entries are injected at session start. -->
- VERIFIED[wasm rebuild] `make wasm`: mise's Zig 0.14.1 reproduces wasm/*.wasm byte for byte (scripts/wasm.py refuses other versions)
- VERIFIED[toolchain] `mise install` (in `make setup`) must run outside the Claude sandbox: it writes ~/.local/share/mise and its TLS fails behind the proxy
- VERIFIED[site preview] `make start` serves docs/ on 47831 (else a free port; `make status` prints the URL); `node scripts/serve.mjs` serves the editor
