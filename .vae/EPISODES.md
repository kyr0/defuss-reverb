# Episodes

<!-- Newest last. The gate appends FAIL|DONE|FINDING; past 100 entries it trims only its own oldest DONE|FAIL|learned
FINDING (git keeps them). Leads (LESSON, FINDING learn=none) stay until wrap settles them; doctor fails above 30.
Agents append `<UTC ISO> s=<session> LESSON <VAE-DIALECT>` only for a falsified HYPOTHESIS, a dead end, or a root cause.
Session start injects the 3 newest open entries: LESSON, FINDING learn=none, FAIL without a later DONE.
Wrap: EVERY lead becomes a test | .vae/VERIFY.py rule | one MEMORY line with BC, then delete; OR delete BC evidence. -->

2026-12-10T22:28:19Z s=70446c65 FAIL docs.pages,prose,layout,gitignore,env.example,package,lint=?,tests.unit=?,tests.e2e=?,coverage=?
2026-12-10T22:51:31Z s=70446c65 FAIL env.example
2026-12-10T22:53:04Z s=70446c65 LESSON vendor/:gitignored AND scripts/tables.py+cloud.hpp+build.mjs read it CAUSES clean clone build FAIL; fix=hoist LcgRandom.h→src/dsp/cloudseed, notices→licenses/ + rule build.no-vendor
2026-12-10T22:56:53Z s=70446c65 DONE fp=a2a781439584 cov=70.5% paths=.github/workflows/pages.yml,.github/workflows/verify.yml,AGENTS.md,ARCH.md(+68)
2026-12-10T22:56:53Z s=70446c65 FINDING scripts/tables.py:5|src/dsp/cloud.hpp:3|scripts/build.mjs:81 learn=verifier: rule build.no-vendor greps sources, scripts, tests, docs and manifests for vendor/; mutation probe with an include made it fail
2026-12-10T22:56:53Z s=70446c65 FINDING .gitignore|scripts/wasm.py:46 learn=none: ignore line added; the gate's gitignore check covers its own list only
2026-12-10T22:56:53Z s=70446c65 FINDING scripts/serve.mjs learn=none: rewritten: ISO lines with level and key=value, PORT and root validated at startup, clean SIGTERM exit; exercised by every browser run
2026-12-10T22:56:53Z s=70446c65 FINDING Makefile:$(TSC) learn=none: rule now installs and touches tsc; make -n lint shows the install runs once
2026-12-10T22:56:53Z s=70446c65 FINDING src/ui/index.tsx:change handler learn=none: now uses the same label as the play action; docs e2e asserts 'Live · Pulse Engine'
2026-12-10T22:56:53Z s=70446c65 FINDING docs/src/main.tsx:song click learn=none: song buttons are disabled while one loads
2026-12-10T22:56:53Z s=70446c65 FINDING tests/browser.py:21 learn=none: replaced by polling each port until it accepts
2026-12-10T22:56:53Z s=70446c65 FINDING scripts/check-pack.mjs:2|tests/core.test.mjs:3|src/ui/index.tsx:12|src/ui/audio.ts:37|scripts/tables.py:2|tests/browser.py:2 learn=verifier: make lint (oxlint --deny-warnings, tsc, ruff) now runs in every gate
2026-12-10T22:56:53Z s=70446c65 FINDING Makefile:coverage learn=verifier: coverage target sums the lcov report into a TOTAL line; gate reads 70.46%
2026-12-10T23:12:19Z s=70446c65 DONE fp=8150b09e9f39 cov=70.5% paths=.github/workflows/pages.yml,.github/workflows/verify.yml,AGENTS.md,ARCH.md(+69)
2026-12-10T23:12:19Z s=70446c65 FINDING scripts/serve.mjs:listen learn=test: tests/serve.test.mjs: taken default moves to a free port, taken or invalid PORT exits 2, SIGTERM exits 0
2026-12-11T00:11:15Z s=70446c65 DONE fp=85f2335137aa cov=75.0% paths=.github/workflows/pages.yml,.github/workflows/verify.yml,AGENTS.md,ARCH.md(+73)
2026-12-11T00:11:15Z s=70446c65 FINDING src/ui/audio.ts:stopSource learn=test: tests/browser.py frozenAfterStop measures what reaches the speakers 1 s after stopping a frozen loop
2026-12-11T00:11:15Z s=70446c65 FINDING src/dsp/engine.cpp:levels (mode 9) learn=test: tests/core.test.mjs freeze test asserts the gated mode's frozen tail keeps energy after the input
2026-12-11T00:11:15Z s=70446c65 FINDING src/ui/index.tsx:reflectPanels band handles learn=test: tests/browser.py asserts the Post EQ high-shelf handle top equals eqHighDb + brightness
2026-12-11T00:11:15Z s=70446c65 FINDING docs/verification.md:tail-call note learn=none: one-off documentation slip; no mechanical check distinguishes the benchmark machine
2026-12-11T00:23:24Z s=70446c65 DONE fp=88f31f618734 cov=75.0% paths=.github/workflows/pages.yml,.github/workflows/verify.yml,AGENTS.md,ARCH.md(+73)
2026-12-11T00:28:44Z s=70446c65 DONE fp=60284e8153d9 cov=75.0% paths=.github/workflows/pages.yml,.github/workflows/verify.yml,AGENTS.md,ARCH.md(+73)
2026-12-11T00:28:44Z s=70446c65 FINDING src/ui/style.css:@media (max-width: 700px) header learn=test: tests/docs.py asserts the A/B button ends left of the settings button at 360 px
2026-12-11T00:45:47Z s=70446c65 DONE fp=5e8d2cec49b6 cov=75.0% paths=.github/workflows/pages.yml,.github/workflows/verify.yml,AGENTS.md,ARCH.md(+73)
2026-12-11T00:45:47Z s=70446c65 FINDING src/dsp/engine.cpp:Voice::process bloom learn=test: tests/core.test.mjs bounds tail spectral persistence of five programs below 0.33 (0.1.0: 0.39 to 0.94)
2026-12-11T00:45:47Z s=70446c65 FINDING src/dsp/fdn.hpp, src/dsp/plate.hpp: loop diffusion and modulation learn=test: same persistence test covers Choir Chamber, Garage Drum Room and Euphoric Lead
2026-12-11T00:45:47Z s=70446c65 FINDING src/dsp/plate.hpp:exit modulation phase learn=none: caught in review before any build shipped; the bypass/step test pattern does not exercise modulation wraps
2026-12-11T00:45:47Z s=70446c65 FINDING docs/verification.md:calibration count learn=none: one-off arithmetic slip in prose
2026-12-11T00:54:35Z s=70446c65 DONE fp=38ec80c904b3 cov=75.0% paths=.github/workflows/pages.yml,.github/workflows/verify.yml,AGENTS.md,ARCH.md(+73)
2026-12-11T00:54:35Z s=70446c65 FINDING src/dsp/engine.cpp:Voice::process spring dispersion learn=none: optimization, not a defect; covered by the existing output tests and the identity probe
2026-12-11T01:10:24Z s=70446c65 DONE fp=52c90d1f9222 cov=75.0% paths=.github/workflows/pages.yml,.github/workflows/verify.yml,AGENTS.md,ARCH.md(+73)
2026-12-11T01:10:24Z s=70446c65 FINDING src/ui/components.tsx:corners and mapPoints learn=test: tests/browser.py asserts the corner names and the Decay corner's 1.62 factor
2026-12-11T01:17:32Z s=70446c65 DONE fp=eb4b947f7d4a cov=75.0% paths=.github/workflows/pages.yml,.github/workflows/verify.yml,AGENTS.md,ARCH.md(+73)
2026-12-11T01:17:32Z s=70446c65 FINDING src/dsp/engine.cpp:mapped() and density() learn=test: tests/core.test.mjs: corners keep T30 within 8% of the centre, change the response, and a cursor move keeps >50% of the tail level while Size drops it
2026-12-11T01:17:32Z s=70446c65 FINDING src/ui/components.tsx:macros learn=test: tests/browser.py asserts a Bloom knob and no Brightness knob
2026-12-11T01:18:12Z s=70446c65 DONE fp=b219d1fe7bce cov=75.0% paths=.github/workflows/pages.yml,.github/workflows/verify.yml,AGENTS.md,ARCH.md(+73)
2026-12-11T18:17:50Z s=70446c65 DONE fp=7679f956f873 cov=75.0% paths=.github/workflows/pages.yml,.github/workflows/verify.yml,AGENTS.md,ARCH.md(+73)
2026-12-11T18:17:50Z s=70446c65 FINDING src/dsp/engine.cpp:Engine::process sleep learn=test: tests/core.test.mjs: late hit after 40 s matches the first (Luminous Hall, Gated 909 Snare, 1-beat predelay at 60 BPM), Freeze survives 30 s, silence costs <35%
2026-12-11T18:17:50Z s=70446c65 FINDING src/dsp/common.hpp:LossBank; fdn.hpp, cloud.hpp learn=test: existing scalar/SIMD agreement and block-partition tests cover the identical math
2026-12-11T18:17:50Z s=70446c65 FINDING src/ui/draw.ts:Display learn=none: performance of a browser page; browser.py still checks the density alpha and docs.py the whole page, but no gate on ms/s, which varies by machine
2026-12-11T18:44:16Z s=70446c65 DONE fp=1c9f8d012266 cov=75.0% paths=.github/workflows/pages.yml,.github/workflows/verify.yml,AGENTS.md,ARCH.md(+73)
2026-12-11T18:44:16Z s=70446c65 FINDING src/dsp/common.hpp:Ring::fractional learn=test: tests/core.test.mjs bounds the 8 kHz ratio of five programs within 25% (0.1.0-era build: 0.72 to 1.64)
2026-12-11T18:44:16Z s=70446c65 FINDING src/dsp/common.hpp:Loss shelves; plate.hpp steep learn=test: same band-decay test includes Dark Tape Piano
2026-12-11T18:44:16Z s=70446c65 FINDING src/dsp/fdn.hpp:scatter2 and smallFloorMs learn=test: persistence test now bounds five programs below 0.25 (Choir Chamber 0.08, Garage Drum Room 0.10)
2026-12-11T18:44:16Z s=70446c65 FINDING src/dsp/plate.hpp:output allpasses learn=none: density onset is measured in the analysis probe only; a test would pin a perceptual threshold not specified by the human
2026-12-11T18:44:16Z s=70446c65 FINDING presets/factory-v1.json:trance-mega-space width learn=none: sound-design value of one program
2026-12-11T23:10:24Z s=70446c65 DONE fp=11d05f57aa0f cov=75.0% paths=.github/workflows/pages.yml,.github/workflows/verify.yml,AGENTS.md,ARCH.md(+74)
2026-12-11T23:10:24Z s=70446c65 FINDING src/dsp/fdn.hpp:Shimmer blend learn=test: tests/core.test.mjs 'Shimmer Hall stays stable at its most extreme settings' (harmonic stack and DC step, peak after 7 s below half)
2026-12-11T23:10:24Z s=70446c65 FINDING src/dsp/fdn.hpp:Shimmer path allocation and loss compensation learn=none: docs/decay-measurements.json (make calibrate) records the result; a test would pin calibration values
2026-12-11T23:10:24Z s=70446c65 FINDING src/dsp/fdn.hpp:Velvet Hall output filters learn=test: tests/core.test.mjs 'Velvet Hall decays more smoothly than Concert Hall ... without ringing' bounds persistence below 0.25 and roughness 0.08 below Concert Hall
2026-12-11T23:10:24Z s=70446c65 FINDING tests/realtime.cpp, scripts/check-abi.mjs, tests/core.test.mjs mode loops learn=test: make native passed across all twelve modes at five sample rates
2026-12-12T00:51:05Z s=70446c65 DONE fp=950400c9aad9 cov=75.0% paths=.github/workflows/pages.yml,.github/workflows/verify.yml,AGENTS.md,ARCH.md(+74)
2026-12-12T00:51:05Z s=70446c65 FINDING src/dsp/return.hpp:Early learn=test: tests/core.test.mjs 'swell in diffusely' bounds 16-sample share < 25% and holes > -12 dB for every FDN-mode program; the probe measured 90% and -256 dB on the f
2026-12-12T00:51:05Z s=70446c65 FINDING src/dsp/cloud.hpp:render learn=none: a tuning trade-off between air and ringing; docs/verification.md records the measurement, a test would pin a tuning value
2026-12-12T00:51:05Z s=70446c65 FINDING src/dsp/return.hpp:Early::configure learn=none: structural: no Decay dependence remains to go stale
2026-12-12T00:51:05Z s=70446c65 FINDING src/dsp/engine.cpp:Voice::process learn=none: performance measured with a probe; behavior unchanged, covered by the existing render tests
2026-12-12T00:51:05Z s=70446c65 FINDING tests/browser.py:Post EQ shelf handle learn=test: tolerance now 1e-3; make e2e passes
2026-12-12T00:51:05Z s=70446c65 FINDING presets/factory-v1.json:luminous-hall learn=none: sound-design value of one program
2026-12-12T00:51:05Z s=70446c65 FINDING docs/verification.md learn=none: figures regenerated from current measurements
2026-12-12T01:40:44Z s=70446c65 DONE fp=bd504abf5931 cov=75.0% paths=.github/workflows/pages.yml,.github/workflows/verify.yml,AGENTS.md,ARCH.md(+77)
2026-12-12T01:40:44Z s=70446c65 FINDING package.json:description, docs/index.html:title+meta, docs/src/main.tsx:Intro learn=none: wording; tests/docs.py already checks the rendered mode, program and parameter counts from data
2026-12-12T01:40:44Z s=70446c65 FINDING src/dsp/engine.cpp:Engine::process gain compensation learn=test: tests/core.test.mjs 'Gain compensation, on by default' bounds 4 programs within 0.5 LU and requires Luminous Hall >2 LU off; tests/browser.py drives the header 
2026-12-12T01:40:44Z s=70446c65 FINDING src/decay.ts:impulseResponse, tests/measure.py learn=test: T30 tests and make e2e decay measurement pass; make measure reproduces docs/decay-measurements.json
2026-12-12T01:40:44Z s=70446c65 FINDING tests/core.test.mjs: duck, sleep, Shimmer stability, bypass toggle learn=test: 29/29 pass; the off-path bounds are unchanged
2026-12-12T01:40:44Z s=70446c65 FINDING src/ui/index.tsx:ab learn=none: UI policy; browser test covers the switch and undo
2026-12-12T02:21:41Z s=70446c65 DONE fp=f6ed65ab5182 cov=75.0% paths=.github/workflows/pages.yml,.github/workflows/verify.yml,AGENTS.md,ARCH.md(+77)
2026-12-12T02:21:41Z s=70446c65 FINDING src/dsp/return.hpp:Freeze learn=test: tests/core.test.mjs 'Freeze holds an even field' bounds range < 4 dB and step crest < 6 on three programs; the old build measured 8.6 and 188 dB
2026-12-12T02:21:41Z s=70446c65 FINDING src/dsp/return.hpp:Freeze::capture learn=none: edge of the same design; the probe measured it, docs/verification.md records it
2026-12-12T02:21:41Z s=70446c65 FINDING tests/core.test.mjs Freeze test (left channel) learn=none: measurement choice; both-channel range 1.8 dB
2026-12-12T02:58:54Z s=70446c65 DONE fp=c4d4f0e91532 cov=75.0% paths=.github/workflows/pages.yml,.github/workflows/verify.yml,AGENTS.md,ARCH.md(+79)
2026-12-12T02:58:54Z s=70446c65 FINDING src/dsp/return.hpp:Freeze (splicer) learn=test: tests/core.test.mjs 'Freeze reverberates one fixed slice' checks new input leaves the frozen output sample-identical
2026-12-12T02:58:54Z s=70446c65 FINDING src/dsp/engine.cpp:Voice::process inject trim learn=test: existing test 'host render ... match arbitrary block partitions' failed before the fix and passes after
2026-12-12T02:58:54Z s=70446c65 FINDING src/dsp/engine.cpp:Engine::process matcher learn=test: Freeze test renders with gainMatch 1 and asserts new input leaves the output identical
2026-12-12T02:58:54Z s=70446c65 FINDING src/dsp/engine.cpp:Voice::adopt learn=none: probe geo.mjs: program change releases (tail decays), size/mode changes keep the base
2026-12-12T02:58:54Z s=70446c65 FINDING src/dsp/engine.cpp:outFast seed learn=none: dbg probe traces; docs/verification.md records the numbers
2026-12-12T02:58:54Z s=70446c65 FINDING src/dsp/engine.cpp:hold leveler learn=none: garage.mjs traces before/after
2026-12-12T02:58:54Z s=70446c65 FINDING src/dsp/return.hpp:Freeze::capture silent base learn=none: code-path review; Vocal Booth probe holds silence
2026-12-12T02:58:54Z s=70446c65 FINDING src/dsp/engine.cpp:Voice::configure learn=none: code-path review; tests pass
2026-12-12T02:58:54Z s=70446c65 FINDING docs/src/main.tsx microphone select learn=test: tests/docs.py drives the select, the toolbar button and checks the select follows
2026-12-12T02:58:54Z s=70446c65 FINDING docs/src/main.tsx Infinite Space and Room card text learn=none: docs text
2026-12-13T16:57:08Z s=c6a13188 FAIL lint,tests.unit,tests.e2e.1,coverage
2026-12-13T16:58:46Z s=c6a13188 DONE fp=24a53b66f2a1 cov=75.0% paths=README.md,package.json
2026-12-13T16:59:40Z s=c6a13188 DONE fp=74a757e439e7 cov=75.0% paths=README.md,package.json
2026-12-13T17:01:46Z s=c6a13188 DONE fp=e111a67d2db9 cov=75.0% paths=README.md,bun.lock,docs/host-contract.md,package.json(+2)
2026-12-13T17:01:46Z s=c6a13188 FINDING docs/host-contract.md:3 learn=none: one-time check of an external header; e2e already runs the packed consumer against the pinned host
