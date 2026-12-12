#pragma once
#include "common.hpp"
#include "cloudseed/LcgRandom.h"

namespace dr {
// Fixed-storage specialization of CloudSeedCore's ReverbChannel for the two
// space programs. Seed order, stereo cross-seed, multitap envelope, parallel
// delay lines and post-diffuser pickup follow the upstream channel.
// VERIFIED: upstream modulates the input allpasses and all three post allpasses
// as well as the line delay. Every modulated read is a cubic interpolation that
// loses up to 3.3 dB at 16 kHz, so 16 kHz decayed in about a third of the 1 kHz
// time. Only the delay and the first post allpass move now: 16 kHz T30 rose 25
// to 42%; median persistence went from 0.044 to 0.069 (0.107 with no post
// allpass modulated) over four seeds of six programs (docs/verification.md).
class Cloud final : public Tank {
    struct Seeds {
        Cloudseed::LcgRandom a, b;
        float cross;
        Seeds(unsigned seed, float k) : a(seed), b(~uint64_t(seed)), cross(k) {}
        float next() { return float(a.NextDouble() * (1 - cross) + b.NextDouble() * cross); }
    };
    struct Osc {
        float phase = 0, step = 0;
        float sample(const std::array<float, 1025> &table) {
            int i = int(phase);
            float out = table[i] + (phase - i) * (table[i + 1] - table[i]);
            phase += step;
            if (phase >= 1024)
                phase -= 1024;
            return out;
        }
    };
    struct Line {
        Ring delay, feedback;
        std::array<Allpass, 3> diffuser;
        Osc motion;
        Loss loss; // coefficients; the running filter is in the channel's bank
        int length;
        float scatter, speed, transit;
    };
    struct Channel {
        Ring tap;
        std::array<float, 20> weight;
        std::array<int, 20> position;
        std::array<Allpass, 6> diffuser;
        std::array<Line, 8> lines;
        LossBank bank;
    } channels[2];
    std::array<float, 1025> sine;
    int count, stages;
    float depth, earlyK, lateK, earlyMix, lateMix;

  public:
    // Capacities cover the largest Size and modulation depth, so configure() never reallocates on the audio thread.
    void reserve(int sr) {
        const float size = paramMax[P_size], depth = paramMax[P_modDepth] * .001f;
        for (int i = 0; i <= 1024; ++i)
            sine[i] = std::sin(2 * pi * i / 1024.f);
        for (auto &c : channels) {
            c.tap.prepare(int(sr * (.032f + .064f * size)) + 8);
            for (auto &a : c.diffuser)
                a.prepare(int(sr * (.031f * size + .003f)) + 4);
            for (auto &l : c.lines) {
                l.delay.prepare(int(sr * (.192f * size + depth)) + 5);
                l.feedback.prepare(64);
                for (auto &a : l.diffuser)
                    a.prepare(int(sr * (.024f * size + .003f)) + 4);
            }
        }
    }
    void configure(const Preset &p, int sr) {
        count = 8 + std::lround(12 * p.diffusion);
        stages = 3 + std::lround(3 * p.diffusion);
        unsigned seed = unsigned(p.seed);
        for (int ch = 0; ch < 2; ++ch) {
            auto &c = channels[ch];
            float cross = ch ? .13f : .87f;
            Seeds taps(seed % 1000, cross), diff((3 * seed + 17) % 1000, cross),
                delay((7 * seed + 19) % 1000, cross);
            c.tap.clear();
            c.bank.clear();
            const float length = (32 + 64 * p.size) * .001f * sr;
            const float normal = 3 / std::sqrt(1.f + count) * (1 + 2 * .62f);
            for (int i = 0; i < count; ++i) {
                float sign = taps.next() < .5f ? 1.f : -1.f;
                float amplitude = gain(-20 + 20 * taps.next());
                float position = (i + taps.next()) / count;
                c.position[i] = std::max(1, int(position * length));
                c.weight[i] = sign * amplitude * (std::exp(-3.3f * position) * .62f + .38f) * normal;
            }
            for (auto &a : c.diffuser)
                a.prepare(std::max(2, int(.031f * p.size * sr * std::pow(10.f, diff.next() - 1))),
                          int(sr * .002f) + 2);
            float random[36];
            for (float &v : random)
                v = delay.next(); // upstream TotalLineCount = 12.
            for (int i = 0; i < 8; ++i) {
                auto &l = c.lines[i];
                l.scatter = .7f + .3f * random[i];
                l.speed = .7f + .3f * random[12 + i];
                l.length = std::max(4, int(.128f * p.size * sr * (.5f + random[24 + i])));
                l.delay.clear();
                l.feedback.clear();
                l.motion.phase = std::fmod(177.f + 81 * i + 203 * ch, 1024.f);
                Seeds post(((seed * 11 + 23) % 1000) * (i + 1), cross);
                int transit = 64 + l.length;
                for (auto &a : l.diffuser) {
                    a.prepare(std::max(2, int(.024f * p.size * sr * std::pow(10.f, post.next() - 1))),
                              int(sr * .002f) + 2);
                    transit += a.length;
                }
                l.transit = float(transit) / sr;
            }
        }
        update(p, sr);
    }
    /** Coefficient-only diffusion, which the Space pad moves without rebuilding the network.
     * VERIFIED: tap counts and stage counts stay with the program's Diffusion in configure(), so a cursor move keeps the
     * running tail (tests/core.test.mjs). */
    void diffuse(float d) {
        earlyK = -(.38f + .32f * d);
        lateK = -(.40f + .27f * d);
    }
    void update(const Preset &p, int sr) {
        depth = p.modMs * .001f * sr;
        earlyMix = p.early;
        lateMix = gain(-3.f) * (1 - .5f * p.early) / std::sqrt(8.f);
        for (auto &c : channels) {
            for (int i = 0; i < 8; ++i) {
                auto &l = c.lines[i];
                l.motion.step = 1024 * l.speed * p.modHz / sr;
                l.loss.prepare(p, sr, l.transit);
                c.bank.set(i, l.loss);
            }
        }
    }
#ifdef __wasm_simd128__
    v128_t oscillator4(Osc &osc, float scale) {
        alignas(16) float m[4];
        for (float &v : m)
            v = osc.sample(sine) * scale;
        return wasm_v128_load(m);
    }
    v128_t four(Channel &c, v128_t left, v128_t right) {
        auto constant = [](float v) { return wasm_f32x4_splat(v); };
        c.tap.push4(
            wasm_f32x4_add(wasm_f32x4_mul(left, constant(.875f)), wasm_f32x4_mul(right, constant(.125f))));
        v128_t diffuse = constant(0);
        for (int i = 0; i < count; ++i)
            diffuse =
                wasm_f32x4_add(diffuse, wasm_f32x4_mul(c.tap.tap4(c.position[i] + 4), constant(c.weight[i])));
        for (int i = 0; i < stages; ++i)
            diffuse = c.diffuser[i].tick4(diffuse, earlyK);
        v128_t sum = constant(0);
        alignas(16) float back[8][4];
        for (int i = 0; i < 8; ++i) {
            auto &l = c.lines[i];
            auto m = oscillator4(l.motion, depth);
            auto v = l.delay.fractional4(
                wasm_f32x4_add(constant(float(l.length)), wasm_f32x4_mul(m, constant(l.scatter))));
            l.delay.push4(wasm_f32x4_add(diffuse, l.feedback.tap4(64)));
            v = l.diffuser[0].tick4(v, lateK, wasm_f32x4_mul(m, constant(.32f)));
            v = l.diffuser[1].tick4(v, lateK);
            v = l.diffuser[2].tick4(v, lateK);
            wasm_v128_store(back[i], v);
            sum = wasm_f32x4_add(sum, v);
        }
        // Loss filters run four lines per step: transpose to frame-major, filter frame by frame, transpose back.
        for (int g = 0; g < 8; g += 4) {
            v128_t r0 = wasm_v128_load(back[g]), r1 = wasm_v128_load(back[g + 1]), r2 = wasm_v128_load(back[g + 2]),
                   r3 = wasm_v128_load(back[g + 3]);
            v128_t t0 = wasm_i32x4_shuffle(r0, r1, 0, 4, 1, 5), t1 = wasm_i32x4_shuffle(r2, r3, 0, 4, 1, 5),
                   t2 = wasm_i32x4_shuffle(r0, r1, 2, 6, 3, 7), t3 = wasm_i32x4_shuffle(r2, r3, 2, 6, 3, 7);
            v128_t f[4] = {wasm_i32x4_shuffle(t0, t1, 0, 1, 4, 5), wasm_i32x4_shuffle(t0, t1, 2, 3, 6, 7),
                           wasm_i32x4_shuffle(t2, t3, 0, 1, 4, 5), wasm_i32x4_shuffle(t2, t3, 2, 3, 6, 7)};
            for (auto &frame : f)
                frame = c.bank.tick4(g, frame);
            t0 = wasm_i32x4_shuffle(f[0], f[1], 0, 4, 1, 5);
            t1 = wasm_i32x4_shuffle(f[2], f[3], 0, 4, 1, 5);
            t2 = wasm_i32x4_shuffle(f[0], f[1], 2, 6, 3, 7);
            t3 = wasm_i32x4_shuffle(f[2], f[3], 2, 6, 3, 7);
            c.lines[g].feedback.push4(wasm_i32x4_shuffle(t0, t1, 0, 1, 4, 5));
            c.lines[g + 1].feedback.push4(wasm_i32x4_shuffle(t0, t1, 2, 3, 6, 7));
            c.lines[g + 2].feedback.push4(wasm_i32x4_shuffle(t2, t3, 0, 1, 4, 5));
            c.lines[g + 3].feedback.push4(wasm_i32x4_shuffle(t2, t3, 2, 3, 6, 7));
        }
        return wasm_f32x4_add(wasm_f32x4_mul(constant(earlyMix), diffuse),
                              wasm_f32x4_mul(constant(lateMix), sum));
    }
#endif
    void render(const Stereo *input, Stereo *output, int n) override {
        int j = 0;
#ifdef __wasm_simd128__
        for (; j + 4 <= n; j += 4) {
            auto a = wasm_v128_load(input + j), b = wasm_v128_load(input + j + 2);
            auto x = wasm_i32x4_shuffle(a, b, 0, 2, 4, 6), y = wasm_i32x4_shuffle(a, b, 1, 3, 5, 7);
            auto l = four(channels[0], x, y), r = four(channels[1], y, x);
            wasm_v128_store(output + j, wasm_i32x4_shuffle(l, r, 0, 4, 1, 5));
            wasm_v128_store(output + j + 2, wasm_i32x4_shuffle(l, r, 2, 6, 3, 7));
        }
#endif
        for (; j < n; ++j) {
            float result[2];
            for (int ch = 0; ch < 2; ++ch) {
                auto &c = channels[ch];
                float x = ch ? input[j].r : input[j].l, y = ch ? input[j].l : input[j].r;
                float diffuse = 0;
                for (int i = 0; i < count; ++i)
                    diffuse += c.weight[i] * c.tap.tap(c.position[i]);
                c.tap.push(.875f * x + .125f * y);
                for (int i = 0; i < stages; ++i)
                    diffuse = c.diffuser[i].tick(diffuse, earlyK);
                float sum = 0;
                for (int i = 0; i < 8; ++i) {
                    auto &l = c.lines[i];
                    float m = l.motion.sample(sine) * depth;
                    float v = l.delay.fractional(l.length + m * l.scatter);
                    l.delay.push(diffuse + l.feedback.tap(64));
                    v = l.diffuser[0].tick(v, lateK, m * .32f);
                    v = l.diffuser[1].tick(v, lateK);
                    v = l.diffuser[2].tick(v, lateK);
                    l.feedback.push(c.bank.tick(i, v));
                    sum += v;
                }
                result[ch] = earlyMix * diffuse + lateMix * sum;
            }
            output[j] = {result[0], result[1]};
        }
    }
};
} // namespace dr
