# Release verification

Release 0.1.0, 10 December 2026. Node 24.22.3, Bun 1.4.3, Zig 0.14.1, Chromium 141.0.7390.0. The host package tested is defuss-audio-processors 0.1.1.

## Audio, automation and host integration

| Check | Result |
|---|---|
| Host ring and ordinary Web Audio worklet | For a 28,672-frame stereo fixture with independent mono key, timed events, algorithm switch and freeze, mixed outputs matched the host offline renderer on every sample. The graph's wet-only and dry monitor buses matched their independent references on every sample |
| Actual live control | A MIDI CC91 mapping scheduled on a running AudioContext changed a 0.25 dry probe to a wet-only peak below 0.000001 during predelay. Bypass restored 0.25 |
| All 67 presets | Finite stereo output at 32 kHz. A 0.8 s seeded test stimulus matched within 0.000004 sample amplitude between SIMD and scalar for every program. All 48 program field values of release 0.1.0 matched between both interface representations; the suite now checks all 57 |
| Timing | Partitioning into 1–256 frames, including nonaligned automation offsets, matched the reference render bit-for-bit on the automated fixture |
| Native memory checks | AddressSanitizer and UndefinedBehaviorSanitizer passed at 8, 44.1, 48, 96 and 192 kHz across all twelve modes with extreme parameters and geometry automation. An instrumented C++ allocator observed zero new allocations after initialization. This run disabled LeakSanitizer because the execution environment uses ptrace |
| MIDI routing | Program Change, CC mapping, channel filtering, note-on with zero velocity, recorder seconds, transformer milliseconds and control frame mapping passed. Microphone and monitor were exercised with Chromium's virtual device |
| Editor | Eight real shadcn knobs, both draggable EQ and XY controls, direct preset recall, undo/redo, A/B, favorites, advanced parameter edits, Audition, WAV export/import and clear/freeze passed in browser tests. The editor fit a 390 px viewport. Chromium played the single HTML file from disk and the ordinary graph on a nonisolated page |
| Packaging | The tarball was installed into a fresh consumer beside the published host. Public ESM entry points, WASM and UI assets, a strict TypeScript consumer and offline audio were exercised |

Hardware MIDI, physical interface round-trip latency and Safari/Firefox playback remain unmeasured. The benchmark excludes UI painting, browser audio-device scheduling, graph bridges and file decoding.

## Measured decay

At 48 kHz, all 61 ungated programs had a measured 1 kHz octave-band T30 within 0.03% of their target. The maximum occurred on kick-live-room. The minimum fit R² was 0.97347, on 909 Hat Room. The six gated programs have separate envelope behavior. The measurements include 125 Hz and 8 kHz bands for every preset. [Full measurements](decay-measurements.json)

## WASM benchmark

INTEL(R) XEON(R) PLATINUM 8573C, Node v24.22.3, V8 13.6.233.17-node.63. Each run processed three seconds of stereo audio at 48 kHz in 128-frame callbacks. The table reports the median of five warm runs, alternating execution order. Speedup is scalar time divided by SIMD time. [Raw measurements](benchmark.json)

| Mode | Scalar ms | SIMD ms | Speedup | SIMD × real time |
|---|---:|---:|---:|---:|
| Classic Plate | 30.80 | 28.85 | 1.07× | 104.0× |
| Smooth Plate | 28.67 | 29.50 | 0.97× | 101.7× |
| Vintage Plate | 32.11 | 31.42 | 1.02× | 95.5× |
| Concert Hall | 69.68 | 47.31 | 1.47× | 63.4× |
| Random Hall | 50.22 | 35.86 | 1.40× | 83.7× |
| Chamber | 60.09 | 44.60 | 1.35× | 67.3× |
| Room | 32.85 | 25.95 | 1.27× | 115.6× |
| Trance Space | 144.93 | 68.95 | 2.10× | 43.5× |
| Infinite Space | 152.97 | 70.73 | 2.16× | 42.4× |
| Nonlinear / Gated | 60.82 | 46.16 | 1.32× | 65.0× |

## Binary integrity

| WASM file | Bytes | SHA-256 |
|---|---:|---|
| reverb-scalar.wasm | 132,827 | `b8740af837d7ede52c1f605b5def9035af436f954f30b810cda224158aae9b29` |
| reverb-simd.wasm | 143,259 | `a846b545c4042d5880a94fc4174a8e89a750ef7b95bdf48b233738ecb7608fa4` |

These binaries hold Freeze as one fixed slice reverberated by the network (see [Freeze](#freeze)), add Gain compensation (parameter 56, see [Gain compensation](#gain-compensation)), replace the discrete early reflections with a diffuse early field, keep the Space modes' high treble (see [Early field, air and voicing](#early-field-air-and-voicing)), add Velvet Hall and Shimmer Hall (modes 10 and 11, programs 61 to 66, parameter 55), the Pre EQ, raise Size and Width to 2.5, keep the Nonlinear / Gated envelope open while Freeze holds a tail, add program 60 (Trance Mega Space), remove metallic coloration and let the Space pad move diffusion instead of the decay time, so factory programs no longer render sample-identical to 0.1.0. `make calibrate` refitted every program's decay scale: all 61 programs outside Nonlinear / Gated meet their 1 kHz T30 target within 0.03%.

**Coloration.** Spectral persistence correlates the fine structure (dB minus its 1/3-octave mean, 300 Hz to 6 kHz) of two consecutive late windows of the left impulse response. Decaying Gaussian noise measures 0.01; fixed resonances, heard as a metallic ring, move it toward 1. The 0.1.0 bloom was a three-tap comb, the feedback networks had no diffusion inside the loop, and several programs ran without modulation. An allpass bloom, an allpass in every feedback path and modulation floors (0.12 ms in the feedback networks, 0.3 ms in the plates, with the plates' exit allpasses modulated too) changed these values (`tests/core.test.mjs` guards them below 0.25):

| Program | 0.1.0 | Current |
|---|---:|---:|
| Luminous Hall | 0.50 | 0.15 |
| JV String Hall | 0.39 | 0.10 |
| Euphoric Lead | 0.39 | 0.07 |
| Choir Chamber | 0.66 | 0.08 |
| Garage Drum Room | 0.94 | 0.10 |

The added allpasses cost time; rotating phasors replaced the per-sample sine calls of the modulators, so on arm64 macOS (Node 26) the current SIMD build processes the ten benchmark programs above in 11% less total time than the 0.1.0 build. The Spring dispersion chain now runs only inside its quadrant, which saved another 3.8% at the default position with sample-identical output.

**Band decay, density and width.** Octave-band T30 at 125 Hz and 8 kHz, divided by the 1 kHz T30, is compared with the program's Low and High ratios; the table gives the median distance per mode (0% is exact). Echo density is the time from the first arrival until the normalized echo density of 20 ms windows reaches 0.9.

| Mode | 8 kHz error, before | after | 125 Hz error, before | after | Persistence, before | after |
|---|---:|---:|---:|---:|---:|---:|
| Classic Plate | 8% | 2% | 7% | 3% | 0.16 | 0.17 |
| Smooth Plate | 3% | 2% | 12% | 6% | 0.06 | 0.06 |
| Vintage Plate | 37% | 8% | 8% | 3% | 0.13 | 0.15 |
| Concert Hall | 10% | 6% | 7% | 5% | 0.18 | 0.16 |
| Random Hall | 14% | 6% | 7% | 4% | 0.06 | 0.07 |
| Chamber | 3% | 9% | 4% | 10% | 0.32 | 0.12 |
| Room | 15% | 6% | 19% | 15% | 0.29 | 0.10 |
| Trance Space | 32% | 4% | 14% | 7% | 0.03 | 0.03 |
| Infinite Space | 36% | 5% | 16% | 10% | 0.06 | 0.06 |

Three causes were found. Linear interpolation in every modulated delay read lowpassed each pass, so the modulated networks lost highs (the Space modes decayed at 8 kHz in about two thirds of the requested time); reads are now cubic. One-pole loss shelves reach about 80% of their depth an octave past the crossover and, with the corner on the crossover, could not cut deeply per pass, which the plates' long arms need; the shelves' halfway points now sit on the crossovers, their depth is scaled to meet the ratios an octave out, and the plates use second-order shelves. Chambers and rooms still rang, so each of their feedback paths gained a second, shorter allpass and their modulation floor rose to 0.3 ms; their band ratios moved by a few percent in exchange. Classic and Vintage Plate tails became noise-like 190 to 350 ms after the first arrival; with the Smooth Plate's output allpasses they do so after 120 to 150 ms. Trance Mega Space's Width went from 1.8 to 1.4, which lowered its late interaural correlation from 0.55 (anti-phase) to 0.34. `tests/core.test.mjs` bounds the 8 kHz ratio of five programs within 25% and the persistence of five programs below 0.25.

These changes cost DSP time: the ten modes of that build took 239 ms per 3 s of playing audio instead of 173 ms on arm64 macOS, the most in the Space modes (about 40 ms, 1.4% of one core at 48 kHz). Silence still costs 10 ms.

**Idle and drawing cost.** Measured on the same machine:

| Work | Before | After |
|---|---:|---:|
| DSP, the ten modes of that build, 3 s of silence after a decayed tail | 165 ms | 9 ms |
| DSP, Space modes (three programs), 3 s playing | 32 to 34 ms | 28 to 29 ms |
| DSP, FDN modes (five programs), 3 s playing | 15.6 to 17.0 ms | 14.7 to 16.4 ms |
| Editor main thread while playing, docs page | 92 ms/s | 63 ms/s |
| Same, editor scrolled out of view | 92 ms/s | 7 ms/s |

The engine sleeps once its input has been silent and its network below −120 dB for longer than predelay, bloom and early reflections plus 0.5 s; the first non-silent sample, a structural change or Freeze wakes it. `tests/core.test.mjs` checks that a hit after 40 s of silence sounds like the first (energy within 10%, including the gated mode and a one-beat predelay at 60 BPM), that a frozen tail survives 30 s of silence, and that silence costs under 35% of playing. Running the loss filters of four delay lines per SIMD step kept both builds sample-identical to the previous ones. The editor draws the spectral history as one image, caches the chart's grid and curves until a parameter, the layer or the size changes, and skips analysis and drawing while it is off-screen. The benchmark table above was measured with the 0.1.0 binaries.

The builds use `-O3` and SIMD128 without WebAssembly tail calls. A SIMD build with `-mtail-call` had the same size and timed between 7% slower and 6% faster per mode (median of 7 runs, 3 s at 48 kHz, Node 26 on arm64 macOS), so the release does not require that browser feature.

## Early field, air and voicing

Every program was reported to sound too direct, like an added instrument rather than a room, where it should sound light, shiny, wide and airy. The figures below compare the build before this change with the current binaries, from 100% wet impulse responses of all 67 programs at 48 kHz.

**Early field.** The plate and feedback-network modes used to start their wet signal with eight discrete taps, the first 3.1 ms × Size after the dry hit at gain 0.49. Those taps were copies of the dry hit. The halls then fell silent for 20 to 60 ms until the network's first pass arrived, because the FDN only outputs at the ends of its 51 to 94 ms lines. The early field now uses independent velvet-noise sequences per ear that run until that first pass, under an envelope that starts at zero and peaks at 60% of the window. Three allpasses follow, and the energy per ear stays at the former 0.749. `tests/core.test.mjs` checks every program of these modes against the two bounds in the table: under 25% in 16 samples and no drop deeper than 12 dB.

| Feedback-network programs | Before | Now |
|---|---:|---:|
| Wet energy in the 16 largest samples, worst program | 90% (909 Hat Room) | 14% (Kick Live Room) |
| Same, Luminous Hall | 32% | 3.6% |
| Deepest drop before the envelope peak, 10 ms frames | −256 dB (Aurora Pad Drift) | −3.8 dB (Orchestral Lift) |
| First 10 ms against the envelope peak, Concert and Random Hall | −8 to 0 dB | −43.1 to −26.5 dB |

The halls now swell from the predelay to their peak over 50 to 140 ms. The worst-case fit of the decay calibration fell to R² 0.973 on 909 Hat Room, whose early level is 0.74. At Early level 0, as in every factory plate, the engine skips the field and only records its input, which took three plates from 19 to 23 ms to 13 to 15 ms per 3 s of audio.

**Air in the Space modes.** Every modulated read is a cubic interpolation that loses up to 3.3 dB at 16 kHz. Upstream CloudSeed modulates the line delay, all three post allpasses and the input allpasses, so the 16 kHz band decayed in a third of the 1 kHz time. Now only the line delay and the first post allpass move:

| Program | 16 kHz T30 before | Now | 16 kHz onset level, change, with the voicing's 2 dB shelf |
|---|---:|---:|---:|
| Pluck Atmosphere | 1.54 s | 1.92 s | +6.4 dB |
| Breakdown Infinity | 2.91 s | 4.13 s | +5.9 dB |
| Captured Choir | 1.74 s | 2.26 s | +6.4 dB |

Over four seeds of six Space programs, the median spectral persistence rose from 0.044 to 0.069 and the median roughness fell from 0.85 to 0.80. Removing every post-allpass modulation kept more air but rang more (persistence 0.107). The Space modes now take 27 to 28 ms per 3 s of audio at 48 kHz, against 37 to 40 ms before (SIMD build, arm64 macOS).

**Voicing.** Bank 1.2.0 sets every program's Post EQ to −2.5 dB at the 220 Hz low shelf and +2 dB at the 5.2 kHz high shelf, unless the program already cut lower or boosted higher. Programs at Width 1 or more gain 0.15 of Width, up to 1.3. Luminous Hall loses its +4.3 dB bell at 780 Hz, and its high shelf goes from −2 to 0 dB, since its Brightness already adds 3.5 dB. The steady-state wet spectrum, relative to 1 to 2 kHz:

| Mode family | 125 Hz before | 125 Hz now | 8 kHz before | 8 kHz now | 16 kHz before | 16 kHz now |
|---|---|---|---|---|---|---|
| Plates | −15.1 to −2.5 dB | −17.3 to −4.7 dB | −6.9 to 0 dB | −5.2 to +1.7 dB | −11.5 to −2.5 dB | −9.5 to −0.6 dB |
| Concert, Random, Velvet and Shimmer Hall | −11.0 to −2.7 dB | −13.2 to −4.8 dB | −2.9 to −1.0 dB | −1.2 to +1.5 dB | −7.7 to −2.8 dB | −5.6 to −0.9 dB |
| Space modes | −11.4 to −2.3 dB | −13.8 to −4.8 dB | −6.9 to −2.4 dB | −3.9 to +0.2 dB | −19.8 to −12.2 dB | −10.7 to −4.0 dB |

Width above about 1.4 pushes the two channels toward opposite polarity. The first trial, Width up to 1.5, reached an interaural correlation of −0.36 to −0.39, so the voicing stops at 1.3. Programs at Width 1 or more now measure a late correlation of at most 0.33, Trance Mega Space at its unchanged Width 1.4.

## Freeze

Freeze was reported to stop, drop in level and rise again instead of holding an endless field. A random splicer then kept the level but changed its base all the time, which was heard as the freeze updating. Freeze now takes one fixed slice and feeds it back into the network (see [Freeze](modes.md)). The probe played a four-note chord for 1 s at 100% wet, with Gain compensation and ducking off, pressed Freeze at 1.5 s and measured both channels from 3 to 10 s. "Held chord" is the same program with the chord playing on, unfrozen: the motion the network has on any steady input.

| Program | Held chord: 50 ms spread | Frozen: 50 ms spread | Frozen: 250 ms frames around their median | Press level, frozen level |
|---|---:|---:|---:|---:|
| Luminous Hall | 1.03 dB | 1.08 dB | −1.4 to +1.7 dB | −31.6, −31.5 dB |
| Hold the Breakdown | 1.89 dB | 2.75 dB | −3.4 to +4.2 dB | −16.9, −16.0 dB |
| Euphoric Lead | 1.93 dB | 2.15 dB | −2.2 to +3.5 dB | −35.9, −35.5 dB |
| Supersaw Cathedral | 1.28 dB | 2.35 dB | −3.6 to +6.2 dB | −19.6, −19.1 dB |
| Garage Drum Room | 1.35 dB | 0.93 dB | −1.1 to +1.1 dB | −53.3, −52.4 dB |

Over 20 s, Supersaw Cathedral swings between −14 and −24 dB both frozen and on the held chord; Hold the Breakdown's swells reach 3 to 4 dB on the held chord and up to 8 dB frozen. Frozen for 60 s, Luminous Hall measured −31.0 to −32.6 dB over 1 s at 3, 10, 30 and 60 s. The first loop of the capture, played out directly, replayed its decay: Luminous Hall held −26 dB, sagged to −32 dB and jumped back every 1.4 s, and Hold the Breakdown, pressed before its capture had filled, fell 188 dB silent.

The level at the press needed three corrections, each measured on the build before it. The network's gain for its own reverberated output differs from its gain for the dry input, so the first estimate was 6 dB low on Supersaw Cathedral and 2 to 4 dB high on Luminous Hall. A trim that read the output's 0.25 s energy at the press still saw the louder sound before it, 22 dB above on Garage Drum Room, and cut the base by 13 dB, which took 3 s to recover. With the trim alone, Supersaw Cathedral sank 5 to 6 dB for half a second after a press on its decaying tail; the leveler for the first seconds keeps it within 3 dB.

New input after the press leaves the frozen output sample for sample unchanged, with Gain compensation on, on programs without ducking; ducking still lowers the frozen field while you play, as it does the live return. The largest sample step relative to the RMS step measured 3.0 to 5.6 while frozen, near the 4.6 expected of a noise-like signal over 336,000 samples, and 2.9 to 3.9 on the held chord, so the seam adds no clicks. Frozen DSP time matched live within the run-to-run spread (Luminous Hall 22.8 against 23.9 ms per 3 s, slowest 128-frame call 0.10 ms; arm64 macOS, SIMD build). `tests/core.test.mjs` bounds the frozen spread by the held chord's plus 1 dB, dips below 8 dB, the level within 3 dB of the press, the step ratio below 8, and checks that new input leaves the output unchanged.

## Gain compensation

Gain compensation runs defuss-audio-processors' loudness match in the engine: the original input is the reference, the wet/dry mix before Output gain is the signal, and the gain makes the mix's BS.1770 loudness over the last 3 s equal the input's. The input was decaying noise bursts every 0.5 s, part lowpassed, at −28.1 LUFS for 12 s. The table gives integrated loudness from 4 s on, read by the package's separate EBU R 128 meter, relative to the input:

| Program | Off | On |
|---|---:|---:|
| Luminous Hall | −5.23 LU | +0.01 LU |
| 909 Clap | −1.66 LU | 0.00 LU |
| Aurora Pad Drift | −2.55 LU | +0.01 LU |
| 909 Hat Room | −0.90 LU | 0.00 LU |
| Breakdown Infinity | −1.67 LU | +0.05 LU |
| Endless Dub Mist | −2.29 LU | +0.02 LU |
| Velvet Grand Hall | −2.07 LU | 0.00 LU |
| Shimmer Breakdown | −3.09 LU | +0.01 LU |

`tests/core.test.mjs` requires four of these within 0.5 LU, and Luminous Hall more than 2 LU quieter without it. Bypass pauses the match and eases its gain to unity over 2 ms. Toggling Bypass every 250 ms under a 220 Hz sine raised the largest sample step 1.2% above the steady matched output (0.01544 against 0.01525). That is the 2 ms gain ramp and the wet crossfade overlapping, far below the 30 to 60 times the slope that a hard switch would step. The stage's DSP time stayed within the run-to-run spread of two runs, 15 to 34 ms per 3 s for 909 Clap, Luminous Hall and Pluck Atmosphere. Tests of other stages switch it off: the ducking depth, the sleep check's repeated hit and the Shimmer stability peaks, because it would undo or scale the levels they measure.

## Research modes

Velvet Hall and Shimmer Hall came from the survey in [research.md](research.md). Every number below was measured on these binaries or on build variants that differ only in the setting named, at 48 kHz on arm64 macOS.

**Velvet Hall.** Spectral persistence and envelope roughness were measured on Luminous Hall, JV String Hall and Grand Piano Stage, each rendered with six seeds. Roughness is the standard deviation of 5 ms frame energy around the fitted decay between −5 and −35 dB; decaying noise measures 0.39.

| Network, same programs | Persistence, median (10th to 90th percentile) | Roughness, median (10th to 90th percentile) |
|---|---:|---:|
| Concert Hall, programs' own modulation | 0.11 (0.08 to 0.16) | 0.73 (0.64 to 0.84) |
| Concert Hall, 0.3 ms modulation | 0.07 (0.03 to 0.10) | 0.72 (0.67 to 0.79) |
| Random Hall | 0.18 (0.15 to 0.24) | 0.70 (0.63 to 0.79) |
| Velvet Hall, Mod depth 2 ms (0.6 rad) | 0.07 (0.04 to 0.08) | 0.52 (0.42 to 0.64) |

Three settings were chosen by measurement:
- Rotation depth: at 0, 0.3 and 0.6 rad the persistence was 0.17 to 0.29, 0.12 to 0.18 and 0.02 to 0.06 on one seed.
- Rotation rate: five, ten and sixteen times Mod rate gave 0.06 to 0.12, 0.02 to 0.05 and 0.03 to 0.09.
- No delay modulation: delay modulation added to Velvet Hall brought its roughness back to 0.61 to 0.84.

The rotation is not a gentler modulation. A 1 kHz tone held for 1 s left 83% of its tail's energy more than 1.5 Hz from 1 kHz in Velvet Hall, against 27% in Concert Hall at 0.3 ms and 88% at 0.6 ms of delay modulation. `tests/core.test.mjs` checks that each Velvet Hall program's roughness is at least 0.08 below that of the same settings in Concert Hall (measured 0.54, 0.50 and 0.61 against 0.69, 0.67 and 0.78) and that its persistence stays below 0.25.

**Shimmer Hall.** The table gives the energy at 880 Hz relative to 440 Hz in the tail of a 1 s, 440 Hz tone, summed over five windows from 1.2 to 2.4 s.

| Program | Shimmer 0 | Stored Shimmer | Shimmer 1 |
|---|---:|---:|---:|
| Shimmer Breakdown (0.55) | −57.4 dB | −12.5 dB | −2.2 dB |
| Octave Shimmer Pad (0.7) | −59.3 dB | 5.1 dB | 4.6 dB |
| Shimmer Lead Halo (0.3) | −57.2 dB | −17.8 dB | −6.8 dB |

An equal-power blend of the shifted and unshifted path made the tail grow by 20 dB per second at Shimmer 0.5, because the shifter passes DC and the lowest frequencies unchanged. The linear blend that replaced it never adds energy. At Decay 30 s, Shimmer 1, Size 2.5 and bass and treble ratios of 4, every test input died away after it stopped: DC, 20 Hz, a 220 Hz tone, a harmonic stack and noise. The test suite repeats this with the stack and the DC step. Handing whole paths to the shifters and compensating their average power loss in the loss filters brought the calibration factors of the shimmer programs from 1.4 to 5.1 down to 1.1 to 1.7. Decay still falls as Shimmer rises, because energy moved up an octave meets the treble damping. From Shimmer 0 to 1 the three programs' T30 went from 7.72 to 4.72 s, from 12.96 to 6.98 s and from 3.72 to 2.83 s.

**Cost.** Per 3 s of playing audio at 48 kHz, SIMD build: Velvet Hall 19 to 23 ms, Shimmer Hall 24 to 25 ms, Concert Hall 16 ms, the Space modes 34 to 38 ms (two runs).

[Browser test report](browser-verification.json) · [DSP and ABI tests](../tests/core.test.mjs) · [Browser integration fixtures](../tests/browser-graphs.mjs) · [Native real-time checks](../tests/realtime.cpp)
