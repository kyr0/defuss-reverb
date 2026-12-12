#pragma once
#include "common.hpp"
#ifdef __wasm_simd128__
#include <wasm_simd128.h>
#endif
namespace dr {
using Eight = std::array<float, 8>;
inline void hadamard(Eight &v) {
#ifdef __wasm_simd128__
    // Pair sums and differences use two independent four-lane butterflies.
    auto butterfly = [](v128_t x) {
        v128_t a = wasm_i32x4_shuffle(x, x, 0, 0, 2, 2), b = wasm_i32x4_shuffle(x, x, 1, 1, 3, 3);
        v128_t signs = wasm_i32x4_make(0, INT32_MIN, 0, INT32_MIN);
        x = wasm_f32x4_add(a, wasm_v128_xor(b, signs));
        a = wasm_i32x4_shuffle(x, x, 0, 1, 0, 1);
        b = wasm_i32x4_shuffle(x, x, 2, 3, 2, 3);
        return wasm_f32x4_add(a, wasm_v128_xor(b, wasm_i32x4_make(0, 0, INT32_MIN, INT32_MIN)));
    };
    v128_t a = butterfly(wasm_v128_load(v.data())), b = butterfly(wasm_v128_load(v.data() + 4));
    v128_t k = wasm_f32x4_splat(.3535533905932738f);
    wasm_v128_store(v.data(), wasm_f32x4_mul(wasm_f32x4_add(a, b), k));
    wasm_v128_store(v.data() + 4, wasm_f32x4_mul(wasm_f32x4_sub(a, b), k));
#else
    for (int stride = 1; stride < 8; stride *= 2)
        for (int group = 0; group < 8; group += 2 * stride)
            for (int j = group; j < group + stride; ++j) {
                float a = v[j], b = v[j + stride];
                v[j] = a + b;
                v[j + stride] = a - b;
            }
    for (float &x : v)
        x *= .3535533905932738f;
#endif
}
/** Applies R(c[2], s[2]) ⊗ R(c[1], s[1]) ⊗ R(c[0], s[0]) in three butterfly passes. A product of plane rotations is
 * orthogonal for every angle, so the matrix can move without gaining or losing energy; at 45 degrees it is a Hadamard
 * matrix up to signs. */
inline void rotate(Eight &v, const float *c, const float *s) {
    for (int k = 0, stride = 1; stride < 8; ++k, stride *= 2)
        for (int group = 0; group < 8; group += 2 * stride)
            for (int j = group; j < group + stride; ++j) {
                const float a = v[j], b = v[j + stride];
                v[j] = c[k] * a - s[k] * b;
                v[j + stride] = s[k] * a + c[k] * b;
            }
}
/** Delay-line pitch shifter: two read heads half a grain apart sweep the delay by ratio - 1 samples per sample under
 * weights w and 1 - w, so its output never carries more amplitude than its input; each head's weight is zero where
 * its delay jumps back. The weights are flat-topped (crossfades over 20% of each half grain): an uncorrelated signal
 * keeps about 90% of its power per pass, against 75% under Hann weights. */
struct Shifter {
    Ring ring;
    float phase = 0, step = 0, grain = 1;
    void reserve(int maxGrain) { ring.prepare(maxGrain + 8); }
    void prepare(int samples, float ratio, float at) {
        grain = float(samples);
        step = (ratio - 1) / grain;
        phase = at;
        ring.clear();
    }
    float tick(float x) {
        ring.push(x);
        phase += step;
        phase -= std::floor(phase);
        float other = phase + .5f;
        other -= other >= 1 ? 1.f : 0.f;
        const float w = weight(phase);
        return w * ring.fractional(2 + grain * (1 - phase)) + (1 - w) * ring.fractional(2 + grain * (1 - other));
    }
    /** 0 around phase 0, 1 around phase 0.5, smoothstep crossfades 0.2 wide centred on 0.25 and 0.75. */
    static float weight(float phase) {
        const float t = std::clamp((.5f - std::abs(phase - .5f) - .15f) / .2f, 0.f, 1.f);
        return t * t * (3 - 2 * t);
    }
};
struct Trajectory {
    Random rng;
    Phasor periodic;
    double periodicStep = 0;
    float from = 0, to = 0, basePeriod = 1;
    int pos = 0, period = 1;
    void renew() {
        from = to;
        to = 2 * rng.uniform() - 1;
        period = std::max(2, int(basePeriod * (.55f + .9f * rng.uniform())));
        pos = 0;
    }
    float wander() {
        if (pos >= period)
            renew();
        float t = float(pos++) / period;
        return from + (to - from) * eased(t);
    }
    float sine() { return periodic.next(); }
};
class Fdn final : public Tank {
    struct Stage {
        std::array<Ring, 8> ring;
        std::array<int, 8> len{};
        Eight sign{};
    };
    std::array<Stage, 5> stages;
    std::array<Ring, 8> lines;
    std::array<int, 8> times{};
    std::array<Loss, 8> loss; // coefficients; the running filters are in bank
    LossBank bank;
    std::array<Trajectory, 8> motion;
    // VERIFIED: an allpass in every feedback path raises echo and modal density without changing the decay, and a
    // modulation floor keeps the remaining modes from ringing; together they cut Luminous Hall's persistent tail peaks
    // from 48 to 12 per mille of bins and Room/Chamber resonance persistence by about a third.
    std::array<Allpass, 8> scatter, scatter2;
    float scatterK = 0;
    bool small = false;
    static constexpr float modFloorMs = .12f; // 0.5 cent of pitch movement at 0.38 Hz
    // VERIFIED: chambers and rooms still rang (spectral persistence 0.26 to 0.50); a second, shorter allpass per
    // feedback path and a 0.3 ms modulation floor brought them to about 0.1 to 0.24 (docs/verification.md). A longer
    // second allpass rang no less and bent their band decays further from the requested ratios.
    static constexpr float smallFloorMs = .3f;
    int stageCount;
    bool stochastic;
    float depth;
    // Velvet Hall: a one-stage velvet feedback matrix (Schlecht and Habets, Scattering in Feedback Delay Networks,
    // IEEE/ACM TASLP 2020): a Hadamard matrix, a sparse delay per path, then a second orthogonal matrix, here a
    // Kronecker product of plane rotations whose angles drift (time-varying feedback matrices, Schlecht and Habets,
    // JASA 2015). Its lines are not modulated. VERIFIED (docs/verification.md): with modulated lines the decay envelope
    // was as rough as Concert Hall's (0.61 to 0.84 dB against 0.39 for noise), without them 0.44 to 0.65; the rotation
    // then removes the ringing (spectral persistence 0.02 to 0.05 at 0.6 rad, 0.17 to 0.29 without it). Velvet-noise
    // line outputs (Fagerström et al., DAFx 2020) were tried and dropped: their fixed spectral ripple raised the
    // persistence to 0.09 to 0.16, and a second delay stage lowered nothing further.
    bool velvet = false, shimmer = false;
    std::array<Ring, 8> spread;
    std::array<int, 8> spreadLen{};
    std::array<Phasor, 3> spin;
    float spinDepth = 0, cs[3] = {1, 1, 1}, sn[3] = {0, 0, 0};
    int spinCount = 0;
    // Shimmer Hall: octave-up shifters in four of the eight feedback paths.
    std::array<Shifter, 4> shifters;
    // VERIFIED: an equal-power mix (cos, sin) of the unshifted and shifted path grew the tail by 20 dB/s at Shimmer 0.5:
    // the shifter leaves DC and the lowest frequencies in place, so both paths add coherently. A linear mix gains no
    // energy for any input but loses power when it blends (half at an even blend), which capped the decay near 3 s.
    // Shimmer therefore hands whole paths to the shifters one after another, so at most one path blends.
    std::array<float, 4> shift{};
    static constexpr int spinBlock = 16;
    void spinRates(const Preset &p, int sr) {
        constexpr float ratio[] = {1.f, 1.37f, 1.79f};
        // VERIFIED: ten times Mod rate removed the most ringing (persistence at 5x 0.06 to 0.12, 10x 0.02 to 0.05, 16x
        // 0.03 to 0.09); Mod depth's 0 to 2 ms span 0 to 0.6 rad.
        for (int k = 0; k < 3; ++k)
            spin[k].rate(double(p.modHz) * 10 * ratio[k] * spinBlock / sr);
        spinDepth = std::min(.6f, .3f * p.modMs);
    }

  public:
    // Capacities cover the largest Size and modulation depth, so configure() never reallocates on the audio thread.
    void reserve(int sr) {
        const float size = paramMax[P_size], depth = paramMax[P_modDepth] * .001f;
        for (int s = 0; s < 5; ++s)
            for (auto &r : stages[s].ring)
                r.prepare(int(std::ldexp(.082f * size * sr, -s - 1)) + 4); // 82 ms longest span
        for (auto &r : lines)
            r.prepare(int(sr * (.057f * std::exp2(7 / 8.f) * size + depth)) + 6); // 57 ms longest base
        for (auto &a : scatter)
            a.prepare(int(sr * .057f * .14f * 4 * size) + 4); // the longest base times the largest share
        for (auto &a : scatter2)
            a.prepare(int(sr * .057f * .22f * size) + 4);
        for (auto &r : spread)
            r.prepare(int(sr * .0055f) + 4);
        for (auto &f : shifters)
            f.reserve(int(sr * .08f));
    }
    void configure(const Preset &p, int sr) {
        stochastic = p.mode == 4;
        small = p.mode == 5 || p.mode == 6;
        velvet = p.mode == 10;
        shimmer = p.mode == 11;
        depth = velvet ? 0.f : std::max(p.modMs, small ? smallFloorMs : modFloorMs) * .001f * sr;
        bank.clear();
        const bool chamber = p.mode == 5, room = p.mode == 6, gate = p.mode == 9;
        stageCount = room ? 2 : chamber ? 5 : 4;
        float baseMs = room ? 9.f : chamber ? 18.f : gate ? 21.f : stochastic ? 57.f : 51.f;
        float spanMs = room ? 8.f : chamber ? 31.f : gate ? 24.f : 82.f;
        Random g{static_cast<uint32_t>(p.seed)};
        for (int s = 0; s < stageCount; ++s) {
            auto &st = stages[s];
            float span = std::ldexp(spanMs * p.size * (.25f + .75f * p.diffusion) * sr * .001f, -s - 1);
            for (int i = 0; i < 8; ++i) {
                st.len[i] = int(span * (i + g.uniform()) / 8);
                st.sign[i] = g.uniform() < .5f ? -1.f : 1.f;
                st.ring[i].prepare(st.len[i]);
            }
        }
        for (int i = 0; i < 8; ++i) {
            times[i] = std::max(3, int(std::lround(sr * .001f * baseMs * p.size * std::exp2(i / 8.f))));
            lines[i].prepare(times[i] + int(std::ceil(depth)) + 2);
            constexpr float fraction[] = {.071f, .113f, .089f, .131f, .103f, .079f, .121f, .097f};
            // Rooms and chambers have short lines and too few modes per hertz for their decay, so their allpasses are
            // four times longer relative to the line.
            const float relative = (room || chamber) ? 4.f : 1.f;
            scatter[i].prepare(std::max(2, int(std::lround(sr * .001f * baseMs * p.size * fraction[i] * relative))));
            constexpr float fraction2[] = {.157f, .193f, .173f, .211f, .149f, .181f, .167f, .199f};
            scatter2[i].prepare(std::max(2, int(std::lround(sr * .001f * baseMs * p.size * fraction2[i]))));
            auto &m = motion[i];
            m = Trajectory{};
            m.rng.state = uint32_t(p.seed) + 0x9e3779b9u * uint32_t(i + 1);
            m.periodic.at(g.uniform());
            m.periodicStep = p.modHz * (.87 + .04 * i) / sr;
            m.periodic.rate(m.periodicStep);
            m.basePeriod = float(1 / std::max(1e-8, m.periodicStep));
            m.to = 2 * m.rng.uniform() - 1;
            m.renew();
        }
        // One pulse per path on a velvet grid of 0.62 ms (30 samples at 48 kHz, the paper's density 1/30), in random
        // order and at a random place in its cell.
        const float grid = .00062f * sr;
        int order[8] = {0, 1, 2, 3, 4, 5, 6, 7};
        for (int i = 7; i > 0; --i)
            std::swap(order[i], order[int(g.uniform() * (i + 1)) % (i + 1)]);
        for (int i = 0; i < 8; ++i) {
            spreadLen[i] = 1 + int(std::lround(order[i] * grid + g.uniform() * (grid - 1)));
            spread[i].clear();
        }
        for (int k = 0; k < 3; ++k)
            spin[k].at(g.uniform());
        spinCount = 0;
        constexpr float grainMs[] = {61, 67, 73, 79};
        for (int j = 0; j < 4; ++j)
            shifters[j].prepare(int(grainMs[j] * .001f * sr), 2.f, .25f * j);
        update(p, sr);
    }
    /** Frames from the network input to the energy of the first pass through the shortest line: the mean delay of
     * every diffusion stage plus that line. The early field ends here (return.hpp). */
    int arrival() const {
        float sum = float(times[0]);
        for (int s = 0; s < stageCount; ++s) {
            float stage = 0;
            for (int length : stages[s].len)
                stage += float(length);
            sum += stage / 8;
        }
        return int(sum);
    }
    float extraDelay() const {
        if (!velvet)
            return 0;
        float sum = 0;
        for (int i = 0; i < 8; ++i)
            sum += spreadLen[i];
        return sum / 8;
    }
    void update(const Preset &p, int sr) {
        depth = velvet ? 0.f : std::max(p.modMs, small ? smallFloorMs : modFloorMs) * .001f * sr;
        spinRates(p, sr);
        // Power kept per pass, averaged over the eight paths: a blended path keeps (1 - m)² + 0.897 m² of an
        // uncorrelated signal (0.897 is the mean of w² + (1 - w)² under the shifter's weights). The loss filters give
        // that back, so Decay holds while Shimmer moves; they stay below unity gain, so the loop still contracts.
        float kept = 4;
        for (int j = 0; j < 4; ++j) {
            const float m = shift[j] = shimmer ? std::clamp(4 * p.shimmer - j, 0.f, 1.f) : 0.f;
            kept += (1 - m) * (1 - m) + .897f * m * m;
        }
        const float perPassDb = 10 * std::log10(kept / 8);
        const float extra = extraDelay();
        Preset q = p;
        for (int i = 0; i < 8; ++i) {
            const float transit = (times[i] + scatter[i].length + (small ? scatter2[i].length : 0) + extra) / sr;
            // -60 dB over rt60 in the filters plus perPassDb from the shifters per transit gives -60 dB over Decay.
            const float rate = 1 / p.rt60S + perPassDb / (60 * transit);
            q.rt60S = rate > 1e-3f ? 1 / rate : 1000.f;
            loss[i].prepare(q, sr, transit);
            bank.set(i, loss[i]);
            motion[i].periodicStep = p.modHz * (.87 + .04 * i) / sr;
            motion[i].periodic.rate(motion[i].periodicStep);
            motion[i].basePeriod = float(1 / std::max(1e-8, motion[i].periodicStep));
        }
    }
    /** Coefficient-only diffusion, which the Space pad moves without rebuilding the network. */
    void diffuse(float d) { scatterK = std::min(.62f, .5f * d / .78f); }
    void render(const Stereo *in, Stereo *out, int n) override {
        constexpr float left[] = {1, 1, -1, 1, 1, -1, 1, -1}, right[] = {1, -1, 1, 1, -1, -1, -1, -1};
#ifdef __wasm_simd128__
        // Transpose the feed-forward half to channel-major tiles. A vector
        // now carries four consecutive frames through every butterfly.
        alignas(16) float wave[8][256];
        for (int i = 0; i < 8; ++i)
            for (int j = 0; j < n; ++j)
                wave[i][j] = .5f * ((i & 1) ? in[j].r : in[j].l);
        for (int s = 0; s < stageCount; ++s) {
            auto &st = stages[s];
            for (int i = 0; i < 8; ++i) {
                int j = 0, delay = st.len[i];
                auto &r = st.ring[i];
                auto sign = wasm_f32x4_splat(st.sign[i]);
                if (delay >= 4)
                    for (; j + 4 <= n; j += 4) {
                        auto y = r.tap4(delay);
                        r.push4(wasm_v128_load(&wave[i][j]));
                        wasm_v128_store(&wave[i][j], wasm_f32x4_mul(y, sign));
                    }
                for (; j < n; ++j)
                    wave[i][j] = r.pass(wave[i][j], delay) * st.sign[i];
            }
            int j = 0;
            for (; j + 4 <= n; j += 4) {
                v128_t lanes[8];
                for (int c = 0; c < 8; ++c)
                    lanes[c] = wasm_v128_load(&wave[c][j]);
                for (int stride = 1; stride < 8; stride *= 2)
                    for (int group = 0; group < 8; group += 2 * stride)
                        for (int i = group; i < group + stride; ++i) {
                            auto a = lanes[i], b = lanes[i + stride];
                            lanes[i] = wasm_f32x4_add(a, b);
                            lanes[i + stride] = wasm_f32x4_sub(a, b);
                        }
                auto k = wasm_f32x4_splat(.3535533905932738f);
                for (int i = 0; i < 8; ++i)
                    wasm_v128_store(&wave[i][j], wasm_f32x4_mul(lanes[i], k));
            }
            for (; j < n; ++j) {
                Eight v;
                for (int i = 0; i < 8; ++i)
                    v[i] = wave[i][j];
                hadamard(v);
                for (int i = 0; i < 8; ++i)
                    wave[i][j] = v[i];
            }
        }
#endif
        for (int f = 0; f < n; ++f) {
            Eight v{};
#ifdef __wasm_simd128__
            for (int i = 0; i < 8; ++i)
                v[i] = wave[i][f];
#else
            for (int i = 0; i < 8; ++i)
                v[i] = .5f * ((i & 1) ? in[f].r : in[f].l);
            for (int s = 0; s < stageCount; ++s) {
                auto &st = stages[s];
                for (int i = 0; i < 8; ++i)
                    v[i] = st.ring[i].pass(v[i], st.len[i]) * st.sign[i];
                hadamard(v);
            }
#endif
            Eight taps{};
            float sum = 0, l = 0, r = 0;
            for (int i = 0; i < 8; ++i) {
                float x;
                if (depth == 0)
                    x = lines[i].tap(times[i]);
                else
                    x = lines[i].fractional(times[i] +
                                            depth * (stochastic ? motion[i].wander() : motion[i].sine()));
                taps[i] = x;
                sum += x;
                l += left[i] * x;
                r += right[i] * x;
            }
            alignas(16) float back[8];
            if (velvet) {
                if (--spinCount < 0) {
                    spinCount = spinBlock - 1;
                    for (int k = 0; k < 3; ++k) {
                        const float angle = .78539816f + spinDepth * spin[k].next();
                        cs[k] = std::cos(angle);
                        sn[k] = std::sin(angle);
                    }
                }
                Eight h = taps;
                hadamard(h);
                for (int i = 0; i < 8; ++i)
                    h[i] = spread[i].pass(h[i], spreadLen[i]);
                rotate(h, cs, sn);
                for (int i = 0; i < 8; ++i)
                    back[i] = scatter[i].tick(h[i], scatterK);
            } else
                for (int i = 0; i < 8; ++i)
                    back[i] = scatter[i].tick(taps[i] - .25f * sum, scatterK);
            if (shimmer)
                for (int j = 0; j < 4 && shift[j] > 0; ++j)
                    back[2 * j] += shift[j] * (shifters[j].tick(back[2 * j]) - back[2 * j]);
            if (small)
                for (int i = 0; i < 8; ++i)
                    back[i] = scatter2[i].tick(back[i], -scatterK);
            bank.tick8(back);
            for (int i = 0; i < 8; ++i)
                lines[i].push(v[i] + back[i]);
            out[f] = {.35355339059f * l, .35355339059f * r};
        }
    }
};
} // namespace dr
