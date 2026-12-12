# Developer interface (defuss-vae layout): the same verbs for humans, agents and CI; `make` lists them with usage.
# Toolchain: bun 1.4.3 manages packages (packageManager, bun.lock), Node runs the build and tests, Python 3 generates the
# parameter tables. `wasm` needs Zig 0.14.1 and `measure` NumPy and SciPy (through uv); the browser half of `e2e` needs
# uv, which fetches the pinned Python Playwright. mise.toml pins every tool for `make setup`.
# Service: the static docs site (docs/, the built package copied into docs/lib/ by `make docs`). RUN = foreground
# command; stdout/stderr → var/log/$(NAME).*, pid → tmp/$(NAME).pid. The standalone editor: `node scripts/serve.mjs`.
NAME ?= docs
RUN  ?= node scripts/serve.mjs docs
# Port: scripts/serve.mjs listens on 47831, or on a free port when that one is taken; `make start` prints the URL.
# PORT=<n> (command line or .env) pins a port and fails if it is taken.
N    ?= 50
PLAYWRIGHT ?= 1.65.0
BROWSER_PYTHON ?= uv run --no-project --with playwright==$(PLAYWRIGHT) python
export RUN
# Config: KEY=value lines of the gitignored .env reach every recipe and the server (e.g. PORT, CHROMIUM, SDKROOT).
-include .env
ENV_KEYS := $(shell sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p' .env 2>/dev/null)
ifneq ($(ENV_KEYS),)
export $(ENV_KEYS)
endif
# Installer default dirs as a fallback (uv, bun, mise shims): tools already on PATH keep precedence.
export PATH := $(PATH):$(HOME)/.local/bin:$(HOME)/.bun/bin:$(HOME)/.local/share/mise/shims
LOG   = var/log/$(NAME)
PID   = tmp/$(NAME).pid
ALIVE = [ -f $(PID) ] && kill -0 "$$(cat $(PID))" 2>/dev/null
# The locked compiler, never `npx tsc`: without node_modules npx would fetch the unrelated `tsc` package.
TSC   = node_modules/.bin/tsc

.PHONY: help setup build docs wasm native measure calibrate start stop restart status log metrics bench test coverage lint e2e verify
.DEFAULT_GOAL := help

help: ## list the verbs with their usage (default goal)
	@awk -F':.*## ' '/^[a-zA-Z0-9_ -]+:.*## /{printf "  %-12s %s\n", $$1, $$2}' $(firstword $(MAKEFILE_LIST))

setup: ## install pinned tools (mise.toml), the locked dependencies and Chromium for Playwright
	@if command -v mise >/dev/null 2>&1; then mise install; else echo "mise not found: install Node, bun, uv and Zig per mise.toml"; fi
	bun install --frozen-lockfile
	$(BROWSER_PYTHON) -m playwright install $(if $(CI),--with-deps) chromium

# Reinstall when the lockfile changes; touch, because an install without changes leaves tsc's mtime alone.
$(TSC): bun.lock package.json
	bun install --frozen-lockfile
	@touch $(TSC)

build: $(TSC) ## generate the parameter tables, then dist/, the declarations and demo/defuss-reverb.html
	node scripts/build.mjs

# docs/lib/ mirrors the package (dist, wasm, presets) plus fonts and notices; it is gitignored, and the Pages workflow
# runs this target before it deploys docs/.
docs: build ## assemble the static docs site in docs/ (docs/lib/ is build output)
	node scripts/docs.mjs

wasm: ## rebuild wasm/*.wasm with Zig 0.14.1 (mise's, else ZIG or PATH); checked-in binaries match byte for byte
	ZIG="$${ZIG:-$$(mise which zig 2>/dev/null || echo zig)}" python3 scripts/wasm.py

native: ## AddressSanitizer + UBSan + allocation counter on the C++ engine at five sample rates (CXX, SDKROOT)
	sh scripts/check-native.sh

measure: ## octave-band T30 of every factory program into docs/decay-measurements.json (NumPy, SciPy via uv)
	uv run --no-project --with numpy --with scipy python tests/measure.py

# Three passes settle the scales: each one corrects the 1 kHz T30 of the previous tables.
calibrate: ## refit presets/calibration-v1.json to every program's target decay, then regenerate tables and measure
	for pass in 1 2 3; do python3 scripts/tables.py && uv run --no-project --with numpy --with scipy python tests/measure.py --calibrate || exit 1; done
	python3 scripts/tables.py
	$(MAKE) measure

# Own process group (setsid, else job control) so stop reaps children too; redirected stdio keeps agent shells from hanging.
start: docs ## serve docs/ detached (port 47831, else a free one; PORT pins it): pid in tmp/, logs in var/log/
	@mkdir -p var/log tmp
	@if $(ALIVE); then echo "running pid=$$(cat $(PID))"; exit 0; fi; \
	if command -v setsid >/dev/null 2>&1; then nohup setsid sh -c "$$RUN" >>$(LOG).stdout 2>>$(LOG).stderr </dev/null & \
	else set -m; nohup sh -c "$$RUN" >>$(LOG).stdout 2>>$(LOG).stderr </dev/null & set +m; fi; \
	echo $$! >$(PID); sleep 1; \
	if $(ALIVE); then echo "running pid=$$(cat $(PID)) $$(grep -o 'url=[^ ]*' $(LOG).stdout | tail -n1)"; else echo "dead; see: make log"; exit 1; fi

stop: ## SIGTERM the server group, SIGKILL after 5 s
	@if $(ALIVE); then p=$$(cat $(PID)); kill -s TERM -- -$$p 2>/dev/null || kill -s TERM $$p; \
	i=0; while kill -0 $$p 2>/dev/null && [ $$i -lt 50 ]; do sleep 0.1; i=$$((i+1)); done; \
	kill -s KILL -- -$$p 2>/dev/null || true; fi; rm -f $(PID); echo stopped

restart: stop start ## stop, then start

# LSB codes (make prints them as Error N): 0 running, 1 dead with stale pid, 3 stopped.
status: ## running | dead (stale pid) | stopped, as LSB exit codes
	@if $(ALIVE); then echo "running pid=$$(cat $(PID)) $$(grep -o 'url=[^ ]*' $(LOG).stdout | tail -n1)"; \
	elif [ -f $(PID) ]; then echo "dead pid=$$(cat $(PID)); see: make log"; exit 1; \
	else echo stopped; exit 3; fi

log: ## tail the server's stdout and stderr logs (N=50 lines)
	@for f in $(LOG).stdout $(LOG).stderr; do [ -f $$f ] && { echo "== $$f"; tail -n $(N) $$f; }; done; \
	ls $(LOG).* >/dev/null 2>&1 || echo "∅ no logs for $(NAME)"

metrics: ## bytes and SHA-256 of each WASM build (compare docs/verification.md) and the standalone page size
	@for f in wasm/*.wasm demo/defuss-reverb.html; do printf '%9s  %s  %s\n' "$$(wc -c <$$f | tr -d ' ')" "$$(shasum -a 256 $$f | cut -d' ' -f1)" $$f; done

bench: build ## time three seconds of stereo audio per mode, scalar vs SIMD (JSON in output/bench.json)
	@mkdir -p output
	node tests/bench.mjs output/bench.json

test: build ## Node suite on dist/ (both WASM builds, every program, MIDI, decay), ABI check and the native sanitizers
	node --test tests/*.test.mjs
	node scripts/check-abi.mjs
	sh scripts/check-native.sh

# Measures dist/, the code users import. Modules only a browser loads (worklet, worker, editor) are not counted here;
# the browser half of e2e runs them.
coverage: build ## line coverage of dist/ under the Node suite: TOTAL <n>%
	@mkdir -p tmp
	@node --test --experimental-test-coverage --test-coverage-include='dist/**' \
	  --test-reporter=dot --test-reporter-destination=stdout \
	  --test-reporter=lcov --test-reporter-destination=tmp/lcov.info tests/*.test.mjs
	@awk -F: '/^LF:/{f+=$$2} /^LH:/{h+=$$2} END{if(!f) exit 1; printf "TOTAL %.2f%% (%d of %d dist/ lines)\n", 100*h/f, h, f}' tmp/lcov.info

lint: $(TSC) ## oxlint with warnings as errors, strict type-checks of src/ and the docs site, ruff on the Python scripts
	bunx oxlint --deny-warnings
	$(TSC) -p tsconfig.json --noEmit
	$(TSC) -p docs/tsconfig.json
	uv run --no-project --with ruff==0.17.7 ruff check scripts tests

# The consumer sees only the packed tarball: bun pm pack → fresh project → bun add <tgz> → render input/*.wav with the
# installed package (Node and Bun) and type-check it; then Chromium drives the installed package's fixtures and editor
# (tests/browser.py) and the docs site served without isolation headers, as GitHub Pages serves it (tests/docs.py).
e2e: docs ## pack + install in a clean consumer, render input/, drive the package and the docs site in Chromium
	@rm -rf output/e2e && mkdir -p output/e2e
	node scripts/check-pack.mjs
	REVERB_TEST_REPORT=$(CURDIR)/output/e2e/browser.json REVERB_SCREENSHOT=$(CURDIR)/output/e2e/editor.png \
	  $(BROWSER_PYTHON) tests/browser.py tmp/e2e/consumer /node_modules/defuss-reverb >/dev/null
	$(BROWSER_PYTHON) tests/docs.py docs output/e2e

# What CI runs; the gate runs the same verbs one by one. Fail-fast order: cheapest first.
verify: lint test coverage e2e ## lint, test, coverage, e2e
