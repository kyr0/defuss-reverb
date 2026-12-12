#include "plate.hpp"
#include "fdn.hpp"
#include "cloud.hpp"
#include "return.hpp"
#include "dap/utilities/loudness_match.h"
#include <memory>

namespace dr {
constexpr int block = 256;
class Predelay {
    Ring rings[3];
    int from = 0, to = 0, pending = 0, elapsed = 0, fade = 1;

  public:
    void reserve(int sr) {
        fade = std::max(2, int(.025f * sr));
        for (auto &r : rings)
            r.prepare(2 * sr + 3);
    }
    void reset(int length) {
        from = to = pending = length;
        elapsed = 0;
        for (auto &r : rings)
            r.clear();
    }
    void request(int length) { pending = length; }
    void tick(float *samples) {
        if (from == to && pending != to) {
            to = pending;
            elapsed = 0;
        }
        float weight = from == to ? 1.f : eased(float(elapsed) / fade);
        for (int i = 0; i < 3; ++i) {
            float x = samples[i], a = from ? rings[i].tap(from) : x, b = to ? rings[i].tap(to) : x;
            rings[i].push(x);
            samples[i] = a + (b - a) * weight;
        }
        if (from != to && ++elapsed >= fade)
            from = to;
    }
};
class Voice {
    Plate plate;
    Fdn fdn;
    Cloud cloud;
    Predelay pre;
    Early early;
    Gate gate;
    Freeze freeze;
    Allpass smear[2][3];
    Allpass dispersion[2][3];
    Lowpass lo[2], hi[2];
    Biquad eq[2][3], preEq[2][3];
    Preset p{};
    int sr = 0, bloomN = 0;
    float env = 0, duckAttack = 0, duckRelease = 0, duckFloor = 1, spring = 0;
    // Freeze feeds its fixed base into the network at `inject` times the base's level, so the output stays at the
    // press level. The first estimate is the ratio of the network's input and output energies over 2 s; it is off by
    // -6 to +4 dB (VERIFIED: Supersaw Cathedral, Luminous Hall), as the network's gain for its own reverberated
    // output is not its gain for the dry input. So, frozen:
    // - The 0.1 s output energy starts at the press level. VERIFIED: it otherwise still held the louder sound before
    //   the press (22 dB above on Garage Drum Room), and the trim cut the base by 13 dB before recovering.
    // - After 2 RT60 / 13.8 (0.1 to 0.25 s), a trim moves `inject` toward the press level at 0.7 / (RT60 / 13.8 +
    //   0.1 s) per second: the network's energy follows with time constant RT60 / 13.8, and this keeps the loop stable.
    // - Until the trim has taken over, a leveler (`hold`) brings the output to the press level from the same energy,
    //   fading out over 6 RT60 / 13.8 + 0.5 s (1 to 3 s). VERIFIED: the trim alone let Supersaw Cathedral sink 5 to
    //   6 dB for half a second after a press on its decaying tail; with the leveler it stays within 3 dB.
    // Afterwards the level is not forced: the network's own motion stays, as on any held input. The trim is computed
    // at output samples on a fixed 256-sample clock and applied at the next tick's input, which no block of at most 256
    // frames contains, so renders do not depend on how the host splits blocks.
    float inject = 1, next = 1, inSlow = 0, outSlow = 0, outFast = 0, slow = 0, fast = 0, rate = 0;
    float hold = 1;
    int clock = 0, settle = 0, since = 0, span = 1;
    uint8_t frozen[block]{}; // per sample of the last process(), as its input saw Freeze: 1 holding, 2 fully held
    float tail = 0; // peak of the last process() call before gate and ducking: what the network still holds
    // A flat pre EQ is skipped rather than run as 0 dB biquads, whose rounding would change every factory render.
    bool preOn = false;
    bool cloudMode() const { return p.mode == 7 || p.mode == 8; }
    int delay() const {
        return int(std::lround(sr * (p.preBeats > 0 ? 60.f * p.preBeats / p.tempo : p.preMs * .001f)));
    }
    Preset mapped(const Preset &v) const {
        Preset q = v;
        // Centre is the original preset. XY moves the reflection balance, the allpass diffusion (density()) and the
        // dispersion without changing the displayed algorithm; the decay time belongs to the Decay knob alone.
        float x = v.spaceX - .5f, y = v.spaceY - .5f;
        q.early = std::clamp(v.early + .26f * v.distance - .26f * x - .10f * y, 0.f, .95f);
        q.rt60S *= timeScale[int(v.preset)];
        q.bloomMs = std::clamp((v.bloomMs + 23 * v.distance) * (1 - .7f * v.clarity), 0.f, 150.f);
        return q;
    }

    /** Diffusion of the allpass coefficients under the cursor: the program's Diffusion, raised toward the top-right
     * corner (Density) and lowered toward the bottom-left one (Echoes). VERIFIED: delay lengths and tap counts keep the
     * program's own Diffusion, so dragging the cursor never rebuilds the network (tests/core.test.mjs). */
    float density() const {
        return std::clamp(p.diffusion + .9f * ((p.spaceX - .5f) - (p.spaceY - .5f)), 0.f, 1.f);
    }

  public:
    /** Frames the input takes to reach the network: predelay, bloom and the early field's window. */
    int pending() const { return delay() + bloomN + early.length() + 1; }
    bool holding() const { return freeze.holding(); }
    /** Whether Freeze held sample i of the last process() call. */
    bool heldAt(int i) const { return frozen[i] & 1; }
    /** After configure(): keep `old`'s frozen base, so a program or geometry change never changes what is held. */
    void adopt(Voice &old) {
        if (!old.freeze.holding())
            return;
        old.freeze.handOver(freeze);
        freeze.configure(p.freezeWindowMs, sr); // a new window waits for the release
        freeze.set(p.freeze >= .5f);            // a program change releases, as its Freeze is off
        inject = old.inject;
        next = old.next;
        outFast = old.outFast;
        settle = old.settle;
        hold = old.hold;
        since = old.since;
        span = old.span;
        rate = .7f / (p.rt60S / 13.8f + .25f);
    }
    float level() const { return tail; }
    void reserve(int rate) {
        sr = rate;
        slow = -std::expm1(-1.f / (2.f * sr));
        fast = -std::expm1(-1.f / (.1f * sr));
        plate.reserve(sr);
        fdn.reserve(sr);
        cloud.reserve(sr);
        pre.reserve(sr);
        freeze.reserve(sr);
        early.reserve(sr);
        for (int c = 0; c < 2; ++c) {
            for (auto &a : smear[c])
                a.prepare(int(.151f * .5f * sr) + 3); // the longest share of the 150 ms bloom
            for (int j = 0; j < 3; ++j)
                dispersion[c][j].prepare(std::max(2, int(sr * (.0011f + .00083f * j + .00013f * c))));
        }
    }
    void configure(const Preset &v) {
        p = mapped(v);
        env = 0;
        pre.reset(delay());
        gate.clear();
        freeze.clear();
        inject = next = hold = 1;
        inSlow = outSlow = outFast = 0;
        settle = since = 0;
        for (int c = 0; c < 2; ++c) {
            for (auto &a : smear[c])
                a.ring.clear();
            lo[c].z = hi[c].z = 0;
            for (auto &e : eq[c])
                e.clear();
            for (auto &e : preEq[c])
                e.clear();
            for (auto &a : dispersion[c])
                a.ring.clear();
        }
        if (p.mode < 3)
            plate.configure(p, sr);
        else if (cloudMode())
            cloud.configure(p, sr);
        else
            fdn.configure(p, sr);
        early.configure(p, sr, p.mode < 3 || cloudMode() ? int(.05f * p.size * sr) : fdn.arrival());
        update(v);
    }
    void update(const Preset &v) {
        p = mapped(v);
        pre.request(delay());
        gate.configure(p, sr);
        freeze.configure(p.freezeWindowMs, sr);
        if (freeze.set(p.freeze >= .5f)) {
            inject = next =
                inSlow > 1e-12f && outSlow > 1e-12f ? std::clamp(std::sqrt(inSlow / outSlow), 1 / 16.f, 16.f) : 1.f;
            settle = int(sr * std::clamp(2 * p.rt60S / 13.8f, .1f, .25f));
            span = int(sr * std::clamp(6 * p.rt60S / 13.8f + .5f, 1.f, 3.f));
            since = 0;
            // The 0.25 s energy average still holds the louder sound before the press (Garage Drum Room: 22 dB above
            // its press level); start it at the level the base aims for.
            outFast = freeze.level();
        }
        rate = .7f / (p.rt60S / 13.8f + .1f);
        bloomN = int(std::lround(sr * p.bloomMs * .001f));
        for (int c = 0; c < 2; ++c) {
            constexpr float share[3] = {.23f, .31f, .43f};
            for (int j = 0; j < 3; ++j)
                smear[c][j].length = std::max(1, int(std::lround(bloomN * share[j])));
        }
        duckAttack = -std::expm1(-1.f / (.004f * sr));
        duckRelease = -std::expm1(-p.tempo / (sr * 60.f * p.duckReleaseBeats));
        duckFloor = gain(-p.duckDb);
        // VERIFIED: the dispersion chain only runs inside the Spring quadrant, which saves 3.8% of the DSP time of the
        // benchmark programs at their default position; it restarts empty there instead of replaying stale samples.
        const float was = spring;
        spring = std::max(0.f, 2 * (p.spaceX - .5f)) * std::max(0.f, 2 * (p.spaceY - .5f));
        if (spring > 0 && was == 0)
            for (auto &channel : dispersion)
                for (auto &a : channel)
                    a.ring.clear();
        for (int c = 0; c < 2; ++c) {
            lo[c].cutoff(p.hpHz, sr);
            hi[c].cutoff(p.lpHz, sr);
            eq[c][0].configure(0, p.eqLowHz, p.eqLowDb, .707f, sr);
            eq[c][1].configure(1, p.eqMidHz, p.eqMidDb, p.eqMidQ, sr);
            eq[c][2].configure(2, p.eqHighHz, p.eqHighDb + p.brightness, .707f, sr);
            preEq[c][0].configure(0, p.preLowHz, p.preLowDb, .707f, sr);
            preEq[c][1].configure(1, p.preMidHz, p.preMidDb, p.preMidQ, sr);
            preEq[c][2].configure(2, p.preHighHz, p.preHighDb, .707f, sr);
        }
        const bool on = p.preLowDb != 0 || p.preMidDb != 0 || p.preHighDb != 0;
        if (on && !preOn)
            for (auto &channel : preEq)
                for (auto &e : channel)
                    e.clear();
        preOn = on;
        if (p.mode < 3) {
            plate.update(p);
            plate.diffuse(density());
        } else if (cloudMode()) {
            cloud.update(p, sr);
            cloud.diffuse(density());
        } else {
            fdn.update(p, sr);
            fdn.diffuse(density());
        }
    }
    void process(const Stereo *dry, const float *key, Stereo *out, int n) {
        Stereo input[block], er[block];
        float levels[block];
        const int start = clock;
        clock = (clock + n) % block;
        for (int i = 0; i < n; ++i) {
            if ((start + i) % block == 0)
                inject = next;
            float level = key[i];
            env += (level - env) * (level > env ? duckAttack : duckRelease);
            float s[] = {dry[i].l, dry[i].r, level};
            pre.tick(s);
            // VERIFIED: without this the gated mode's frozen tail fell silent with its input (tests/core.test.mjs);
            // the term is exactly zero unfrozen, so factory renders stay sample-identical.
            const float gated = p.mode == 9 ? gate.tick(s[2]) : 1.f;
            levels[i] = (1 - (1 - duckFloor) * std::min(1.f, 4 * env)) * (gated + (1 - gated) * freeze.held());
            const float allow = freeze.admission();
            for (int c = 0; c < 2; ++c) {
                float x = allow * s[c];
                s[c] = hi[c].tick(x - lo[c].tick(x));
                if (preOn)
                    for (auto &e : preEq[c])
                        s[c] = e.tick(s[c]);
            }
            frozen[i] = uint8_t(freeze.holding()) | uint8_t(freeze.held() > .99f) << 1;
            if (frozen[i]) {
                // The frozen base replaces the input as the live share fades; the network smears its loop seam.
                const Stereo f = freeze.field();
                const float g = (1 - allow) * inject;
                s[0] += g * f.l;
                s[1] += g * f.r;
            } else
                inSlow += (s[0] * s[0] + s[1] * s[1] - inSlow) * slow;
            // VERIFIED: skipping the field at Early level 0, as in every factory plate, took three plates from 19 to 23
            // ms to 13 to 15 ms per 3 s; its input history keeps running, so a later Early level finds a full window.
            if (cloudMode())
                er[i] = {};
            else if (p.early > 0)
                er[i] = early.tick({s[0], s[1]});
            else {
                early.push({s[0], s[1]});
                er[i] = {};
            }
            for (int c = 0; c < 2; ++c) {
                float x = s[c];
                // VERIFIED: the former three-tap bloom (x, x[n-N/2], x[n-N]) was a fixed comb that measured as narrow,
                // persistent peaks in every tail it fed (Luminous Hall: 48 per mille of bins >10 dB vs 1.8 for noise).
                // Three allpasses spread the onset over the same span with a flat magnitude response; both channels use
                // one chain, since the plates sum them and two different chains would comb again. 0.644 keeps the
                // former average level (the old taps passed 41.5% of the power).
                if (bloomN > 1) {
                    float y = x;
                    for (auto &a : smear[c])
                        y = a.tick(y, .62f);
                    s[c] = .644f * y;
                }
            }
            input[i] = {s[0], s[1]};
        }
        if (p.mode < 3)
            plate.render(input, out, n);
        else if (cloudMode())
            cloud.render(input, out, n);
        else
            fdn.render(input, out, n);
        tail = 0;
        for (int i = 0; i < n; ++i) {
            Stereo w = cloudMode() ? out[i] : blend(out[i], er[i], p.early);
            const float e = w.l * w.l + w.r * w.r;
            outFast += (e - outFast) * fast;
            if (!frozen[i])
                outSlow += (e - outSlow) * slow;
            freeze.record(w, frozen[i]);
            if (frozen[i] & 2 && settle > 0)
                --settle;
            // Transition leveler: full while the press fades in, then fading out linearly over `span`.
            float aim = 1;
            if (frozen[i] && since < span && freeze.level() > 1e-12f && outFast > 1e-12f) {
                const float weight = 1 - float(since++) / span;
                aim = std::exp(.5f * weight * std::log(std::clamp(freeze.level() / outFast, 1 / 16.f, 16.f)));
            }
            hold += (aim - hold) * fast;
            w = {hold * w.l, hold * w.r};
            // Frozen and settled: move the base's level by half the rate times the output's log energy error per
            // second (the base's level is an amplitude), within +-24 dB.
            if ((start + i) % block == 0 && frozen[i] & 2 && !settle && freeze.level() > 1e-12f && outFast > 1e-12f)
                next = std::clamp(inject * std::exp(.5f * rate * std::log(freeze.level() / outFast) * float(block) / sr),
                                  1 / 16.f, 16.f);
            float mid = .5f * (w.l + w.r), side = .5f * p.width * (w.l - w.r);
            float s[] = {mid + side, mid - side};
            for (int c = 0; c < 2; ++c) {
                if (spring > 0) {
                    float dispersed = s[c];
                    for (auto &a : dispersion[c])
                        dispersed = a.tick(dispersed, .63f);
                    s[c] += spring * (dispersed - s[c]);
                }
                for (auto &e : eq[c])
                    s[c] = e.tick(s[c]);
                tail = std::max(tail, std::abs(s[c]));
                s[c] *= levels[i];
            }
            out[i] = {s[0], s[1]};
        }
    }
};
class Engine {
    Voice voices[2];
    Preset p = factory[initialPreset];
    int sr, channels, active = 0, fadeLength, fade = 0;
    bool geometry = true, changed = false, played = false, externalKey = false;
    // VERIFIED: a silent engine cost 90% of a playing one (all modes). It now sleeps once the input has been silent and
    // the network below -120 dB for longer than the input needs to reach it plus 0.5 s, and wakes on the first
    // non-silent sample, a structural change or Freeze (tests/core.test.mjs).
    bool asleep = false;
    int quiet = 0;
    float wet = 0, inGain = 1, outGain = 1, goalWet = 0, goalIn = 1, goalOut = 1;
    // Gain compensation: defuss-audio-processors' loudness_match (src/dsp/dap/, BS.1770 K-weighted loudness over a
    // 3 s window) with the original input as reference and the mix before Output gain as signal, so the output plays
    // at the input's loudness and Output gain still trims it. It pauses while bypassed or off, so switching the reverb
    // on and off compares sound, not level; `match` eases between its gain and unity with the 2 ms trim smoother.
    dap_loudness_match matcher;
    float match = 1;
    float smooth;
    void apply() {
        goalWet = p.bypass >= .5f ? 0.f : p.wet;
        goalIn = p.bypass >= .5f ? 1.f : gain(p.inputGain);
        goalOut = p.bypass >= .5f ? 1.f : gain(p.outputGain);
        if (!played) {
            wet = goalWet;
            inGain = goalIn;
            outGain = goalOut;
        }
        if (geometry && (!fade || !played)) {
            if (played) {
                active ^= 1;
                fade = fadeLength;
            }
            voices[active].configure(p);
            if (played)
                voices[active].adopt(voices[active ^ 1]);
            geometry = changed = false;
        } else if (changed && !geometry) {
            voices[active].update(p);
            changed = false;
        }
    }

  public:
    alignas(16) float in[3][block]{}, out[2][block]{}, wetOut[2][block]{};
    Engine(int rate, int ch)
        : sr(rate), channels(ch), fadeLength(std::max(2, int(.065f * sr))),
          smooth(-std::expm1(-1.f / (.002f * sr))) {
        externalKey = ch == 3;
        for (auto &v : voices)
            v.reserve(sr);
        dap_loudness_match_init(&matcher, float(sr));
    }
    void sidechain(bool connected) { externalKey = channels == 3 && connected; }
    float get(int id) const { return readParam(p, id); }
    float appliedWet() const { return wet; }
    void set(int id, float value) {
        value = std::clamp(value, paramMin[id], paramMax[id]);
        if (id == P_mode || id == P_preset || id == P_freeze || id == P_bypass || id == P_seed ||
            id == P_bits || id == P_gainMatch)
            value = std::round(value);
        if (id == P_preset) {
            float tempo = p.tempo, bypass = p.bypass, gainMatch = p.gainMatch;
            p = factory[int(value)];
            p.tempo = tempo;
            p.bypass = bypass;
            p.gainMatch = gainMatch;
            geometry = changed = true;
            return;
        }
        if (value == readParam(p, id))
            return;
        writeParam(p, id, value);
        if (id == P_mode || id == P_seed || id == P_size || id == P_diffusion)
            geometry = true;
        if (id != P_wet && id != P_inputGain && id != P_outputGain && id != P_bypass && id != P_gainMatch)
            changed = true;
    }
    void reset() {
        asleep = false;
        quiet = 0;
        fade = 0;
        played = false;
        geometry = true;
        dap_loudness_match_reset(&matcher);
        match = 1;
        apply();
    }
    void process(int offset, int frames) {
        for (int pos = 0; pos < frames;) {
            apply();
            int n = fade ? std::min(frames - pos, fade) : frames - pos;
            Stereo dry[block], w[block], old[block];
            float key[block], post[block], mix[block];
            auto sane = [](float v) { return std::isfinite(v) ? v : 0.f; };
            for (int i = 0; i < n; ++i) {
                int j = offset + pos + i;
                inGain += (goalIn - inGain) * smooth;
                outGain += (goalOut - outGain) * smooth;
                wet += (goalWet - wet) * smooth;
                if (std::abs(wet - goalWet) < 1e-6f)
                    wet = goalWet;
                mix[i] = wet;
                post[i] = outGain;
                dry[i] = {inGain * sane(in[0][j]), inGain * sane(in[channels == 1 ? 0 : 1][j])};
                key[i] =
                    externalKey ? std::abs(sane(in[2][j])) : std::max(std::abs(dry[i].l), std::abs(dry[i].r));
            }
            bool silent = true;
            for (int i = 0; i < n && silent; ++i)
                silent = std::abs(dry[i].l) < 1e-7f && std::abs(dry[i].r) < 1e-7f;
            auto &voice = voices[active];
            if (asleep && (!silent || fade || voice.holding())) {
                asleep = false;
                quiet = 0;
            }
            if (asleep)
                std::fill(w, w + n, Stereo{});
            else {
                voice.process(dry, key, w, n);
                if (fade) {
                    voices[active ^ 1].process(dry, key, old, n);
                    for (int i = 0; i < n; ++i)
                        w[i] = blend(old[i], w[i], eased(float(fadeLength - fade + i) / fadeLength));
                    fade -= n;
                } else if (silent && !voice.holding() && voice.level() < 1e-6f) {
                    quiet += n;
                    asleep = quiet > voice.pending() + sr / 2;
                } else
                    quiet = 0;
            }
            // Asleep, input and output are silent: the matcher holds, and so does the applied gain.
            // Frozen, the gain holds too (per sample, so block splits do not matter): new input played over the held
            // field must not move its level.
            const bool matching = p.gainMatch >= .5f && p.bypass < .5f, measuring = matching && !asleep;
            for (int i = 0; i < n; ++i) {
                int j = offset + pos + i;
                float m = mix[i], g = post[i];
                float l = (1 - m) * dry[i].l + m * w[i].l, r = (1 - m) * dry[i].r + m * w[i].r;
                if (measuring && !voices[active].heldAt(i)) {
                    float x[] = {sane(in[0][j]), sane(in[channels == 1 ? 0 : 1][j])}, y[2];
                    dap_loudness_match_process(&matcher, x, x + 1, &l, &r, y, y + 1, 1);
                }
                const float aim = matching ? float(matcher.gain) : 1.f;
                match += (aim - match) * smooth;
                if (std::abs(match - aim) < 1e-6f)
                    match = aim;
                g *= match;
                wetOut[0][j] = g * w[i].l;
                wetOut[1][j] = g * w[i].r;
                out[0][j] = g * l;
                out[1][j] = g * r;
            }
            pos += n;
            played = true;
        }
    }
};
} // namespace dr
namespace {
std::unique_ptr<dr::Engine> engine;
unsigned inputs = 0;
} // namespace
extern "C" {
int dap_init(float rate, unsigned channels, float) {
    if (engine)
        return -1;
    if (!std::isfinite(rate) || rate < 8000 || rate > 192000 || channels < 1 || channels > 3)
        return -2;
    engine = std::make_unique<dr::Engine>(int(std::lround(rate)), channels);
    inputs = channels;
    return 0;
}
unsigned dap_block() {
    return dr::block;
}
unsigned dap_param_count() {
    return P_COUNT;
}
unsigned dap_input_channels() {
    return inputs;
}
unsigned dap_output_channels() {
    return engine ? 2 : 0;
}
float *dap_input(unsigned c) {
    return engine && c < inputs ? engine->in[c] : nullptr;
}
float *dap_output(unsigned c) {
    return engine && c < 2 ? engine->out[c] : nullptr;
}
float *dap_wet(unsigned c) {
    return engine && c < 2 ? engine->wetOut[c] : nullptr;
}
float dap_get(unsigned id) {
    return engine && id < P_COUNT ? engine->get(id) : 0;
}
float dap_applied_wet() {
    return engine ? engine->appliedWet() : 0;
}
void dap_set(unsigned id, float v) {
    if (engine && id < P_COUNT && std::isfinite(v))
        engine->set(id, v);
}
void dap_sidechain(unsigned connected) {
    if (engine)
        engine->sidechain(connected != 0);
}
void dap_reset() {
    if (engine)
        engine->reset();
}
void dap_process(unsigned offset, unsigned n) {
    if (engine && offset <= dr::block && n <= dr::block - offset)
        engine->process(offset, n);
}
int dap_simd() {
#ifdef __wasm_simd128__
    return 1;
#else
    return 0;
#endif
}
}
