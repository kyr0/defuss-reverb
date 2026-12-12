#pragma once
#include "bank.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <vector>
#ifdef __wasm_simd128__
#include <wasm_simd128.h>
#endif

namespace dr {
constexpr float pi = 3.14159265358979323846f;
inline float gain(float db) {
    return std::pow(10.f, db / 20.f);
}
inline float eased(float t) {
    return t * t * (3.f - 2.f * t);
}
inline float clean(float x) {
    return std::abs(x) < 1e-24f ? 0.f : x;
}
struct Stereo {
    float l = 0, r = 0;
};
inline Stereo blend(Stereo a, Stereo b, float t) {
    return {a.l + (b.l - a.l) * t, a.r + (b.r - a.r) * t};
}

class Ring {
    std::vector<float> data;
    unsigned cursor = 0, mask = 0, valid = 0;

  public:
    void prepare(int maxDelay) {
        unsigned capacity = 4;
        while (capacity < static_cast<unsigned>(maxDelay + 3))
            capacity *= 2;
        if (data.size() < capacity)
            data.resize(capacity);
        mask = static_cast<unsigned>(data.size() - 1);
        clear();
    }
    void clear() {
        cursor = 0;
        valid = 0;
    }
    float tap(int delay) const {
        return static_cast<unsigned>(delay) <= valid ? data[(cursor - static_cast<unsigned>(delay)) & mask]
                                                     : 0.f;
    }
    /** Cubic (Catmull-Rom) interpolation between the samples at whole and whole + 1, linear for delays under 2.
     * VERIFIED: linear interpolation lowpassed every modulated pass, so 8 kHz decayed at 0.47 to 0.93 of the requested
     * time in the modulated networks; the SIMD path below repeats these operations in the same order. */
    float fractional(float delay) const {
        int whole = static_cast<int>(delay);
        float f = delay - whole, b = tap(whole), c = tap(whole + 1);
        if (whole < 2)
            return b + (c - b) * f;
        return cubic(tap(whole - 1), b, c, tap(whole + 2), f);
    }
    static float cubic(float a, float b, float c, float e, float f) {
        const float c1 = .5f * (c - a), c2 = a - 2.5f * b + 2 * c - .5f * e, c3 = .5f * (e - a) + 1.5f * (b - c);
        return ((c3 * f + c2) * f + c1) * f + b;
    }
    void push(float x) {
        data[cursor] = clean(x);
        cursor = (cursor + 1) & mask;
        if (valid < mask)
            ++valid;
    }
#ifdef __wasm_simd128__
    // Four successive times from one delay. Wraps and initial silence use the
    // same read rule as tap(); the normal path is one contiguous SIMD load.
    v128_t tap4(int delay) const {
        unsigned at = (cursor - static_cast<unsigned>(delay)) & mask;
        if (unsigned(delay) <= valid && at + 3 <= mask)
            return wasm_v128_load(data.data() + at);
        return wasm_f32x4_make(tap(delay), tap(delay - 1), tap(delay - 2), tap(delay - 3));
    }
    void push4(v128_t v) {
        if (cursor + 3 > mask) {
            alignas(16) float x[4];
            wasm_v128_store(x, v);
            for (float f : x)
                push(f);
            return;
        }
        v = wasm_v128_and(v, wasm_f32x4_ge(wasm_f32x4_abs(v), wasm_f32x4_splat(1e-24f)));
        wasm_v128_store(data.data() + cursor, v);
        cursor = (cursor + 4) & mask;
        valid = std::min(mask, valid + 4);
    }
    v128_t fractional4(v128_t delay) const {
        int base = int(wasm_f32x4_extract_lane(delay, 0));
        auto lower = wasm_f32x4_splat(float(base));
        v128_t inRange = wasm_v128_and(wasm_f32x4_ge(delay, lower),
                                       wasm_f32x4_lt(delay, wasm_f32x4_splat(float(base + 1))));
        if (base >= 5 && wasm_i32x4_all_true(inRange)) {
            auto k = [](float v) { return wasm_f32x4_splat(v); };
            v128_t a = tap4(base - 1), b = tap4(base), c = tap4(base + 1), e = tap4(base + 2),
                   f = wasm_f32x4_sub(delay, lower);
            v128_t c1 = wasm_f32x4_mul(k(.5f), wasm_f32x4_sub(c, a)),
                   c2 = wasm_f32x4_sub(
                       wasm_f32x4_add(wasm_f32x4_sub(a, wasm_f32x4_mul(k(2.5f), b)), wasm_f32x4_mul(k(2), c)),
                       wasm_f32x4_mul(k(.5f), e)),
                   c3 = wasm_f32x4_add(wasm_f32x4_mul(k(.5f), wasm_f32x4_sub(e, a)),
                                       wasm_f32x4_mul(k(1.5f), wasm_f32x4_sub(b, c)));
            v128_t y = wasm_f32x4_add(wasm_f32x4_mul(c3, f), c2);
            y = wasm_f32x4_add(wasm_f32x4_mul(y, f), c1);
            return wasm_f32x4_add(wasm_f32x4_mul(y, f), b);
        }
        alignas(16) float d[4];
        wasm_v128_store(d, delay);
        for (int i = 0; i < 4; ++i)
            d[i] = fractional(d[i] - i);
        return wasm_v128_load(d);
    }
#endif
    float pass(float x, int delay) {
        float y = delay ? tap(delay) : x;
        push(x);
        return y;
    }
};
struct Allpass {
    Ring ring;
    int length = 1;
    void prepare(int n, int extra = 0) {
        length = std::max(n, 1);
        ring.prepare(length + extra);
    }
#ifdef __wasm_simd128__
    v128_t tick4(v128_t x, float k, v128_t offset) {
        auto delay = wasm_f32x4_add(wasm_f32x4_splat(float(length)), offset);
        if (!wasm_i32x4_all_true(wasm_f32x4_ge(delay, wasm_f32x4_splat(4)))) {
            alignas(16) float v[4], m[4];
            wasm_v128_store(v, x);
            wasm_v128_store(m, offset);
            for (int i = 0; i < 4; ++i)
                v[i] = tick(v[i], k, m[i]);
            return wasm_v128_load(v);
        }
        auto delayed = ring.fractional4(delay), coefficient = wasm_f32x4_splat(k);
        auto state = wasm_f32x4_sub(x, wasm_f32x4_mul(coefficient, delayed));
        ring.push4(state);
        return wasm_f32x4_add(delayed, wasm_f32x4_mul(coefficient, state));
    }
    /** Four frames at the whole length, without interpolation. */
    v128_t tick4(v128_t x, float k) {
        if (length < 4) {
            alignas(16) float v[4];
            wasm_v128_store(v, x);
            for (float &s : v)
                s = tick(s, k);
            return wasm_v128_load(v);
        }
        auto delayed = ring.tap4(length), coefficient = wasm_f32x4_splat(k);
        auto state = wasm_f32x4_sub(x, wasm_f32x4_mul(coefficient, delayed));
        ring.push4(state);
        return wasm_f32x4_add(delayed, wasm_f32x4_mul(coefficient, state));
    }
#endif
    float tick(float x, float k, float offset = 0) {
        float delayed = offset == 0 ? ring.tap(length) : ring.fractional(std::max(1.f, length + offset));
        float state = x - k * delayed;
        ring.push(state);
        return delayed + k * state;
    }
};
/** A sine oscillator by complex rotation: two multiplies and adds per sample instead of std::sin, renormalized every
 * step so rounding cannot grow or shrink it. Changing the rate keeps the current phase.
 * VERIFIED: replacing std::sin in the FDN and plate modulators made the ten benchmark programs 11% faster in total. */
struct Phasor {
    float c = 1, s = 0, rc = 1, rs = 0;
    void rate(double cycles) {
        rc = float(std::cos(2 * pi * cycles));
        rs = float(std::sin(2 * pi * cycles));
    }
    void at(double cycle) {
        c = float(std::cos(2 * pi * cycle));
        s = float(std::sin(2 * pi * cycle));
    }
    float next() {
        const float v = s, nc = c * rc - s * rs, ns = s * rc + c * rs, g = 1.5f - .5f * (nc * nc + ns * ns);
        c = nc * g;
        s = ns * g;
        return v;
    }
};
struct Lowpass {
    float a = 1, z = 0;
    void cutoff(float hz, int sr) { a = -std::expm1(-2 * pi * std::clamp(hz, 1.f, .475f * sr) / sr); }
    float tick(float x) {
        z = clean(z + a * (x - z));
        return z;
    }
};
// Cookbook biquads, transposed direct form II. The same coefficient routine
// supplies the response drawn by the editor (see ui/response.ts).
struct Biquad {
    float b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0, z1 = 0, z2 = 0;
    void clear() { z1 = z2 = 0; }
    void configure(int kind, float hz, float db, float q, int sr) {
        double A = std::pow(10., db / 40.), w = 2 * pi * std::clamp(hz, 10.f, .47f * sr) / sr,
               c = std::cos(w), s = std::sin(w);
        double alpha = s / (2 * q), beta = s * std::sqrt(2 * A), n0, n1, n2, d0, d1, d2;
        if (kind == 0) {
            n0 = A * ((A + 1) - (A - 1) * c + beta);
            n1 = 2 * A * ((A - 1) - (A + 1) * c);
            n2 = A * ((A + 1) - (A - 1) * c - beta);
            d0 = (A + 1) + (A - 1) * c + beta;
            d1 = -2 * ((A - 1) + (A + 1) * c);
            d2 = (A + 1) + (A - 1) * c - beta;
        } else if (kind == 2) {
            n0 = A * ((A + 1) + (A - 1) * c + beta);
            n1 = -2 * A * ((A - 1) + (A + 1) * c);
            n2 = A * ((A + 1) + (A - 1) * c - beta);
            d0 = (A + 1) - (A - 1) * c + beta;
            d1 = 2 * ((A - 1) - (A + 1) * c);
            d2 = (A + 1) - (A - 1) * c - beta;
        } else {
            n0 = 1 + alpha * A;
            n1 = -2 * c;
            n2 = 1 - alpha * A;
            d0 = 1 + alpha / A;
            d1 = -2 * c;
            d2 = 1 - alpha / A;
        }
        b0 = n0 / d0;
        b1 = n1 / d0;
        b2 = n2 / d0;
        a1 = d1 / d0;
        a2 = d2 / d0;
    }
    float tick(float x) {
        float y = b0 * x + z1;
        z1 = clean(b1 * x - a1 * y + z2);
        z2 = clean(b2 * x - a2 * y);
        return y;
    }
};
struct Loss {
    Lowpass lo, hi;
    Biquad bell, lowShelf, highShelf;
    bool steep = false; // second-order shelves, for loops long enough to need deep cuts per pass (the plates)
    float midGain = 1, lowRelative = 1, highRelative = 1;
    bool useBell = false;
    void clear() {
        lo.z = hi.z = 0;
        bell.clear();
        lowShelf.clear();
        highShelf.clear();
    }
    void prepare(const Preset &p, int sr, float transitSeconds) {
        lo.cutoff(p.lowXHz, sr);
        hi.cutoff(p.highXHz, sr);
        const float db = -60 * transitSeconds / p.rt60S;
        // VERIFIED: a one-pole shelf reaches about 80% of its depth one octave past the crossover, so the ratios fell
        // short at 125 Hz and 8 kHz; 1.25 meets them there. Second-order shelves reach further and take 1.1.
        const float reach = steep ? 1.1f : 1.25f;
        float bass = reach * db * (1 / p.lowRatio - 1), treble = reach * db * (1 / p.highRatio - 1),
              mid = db * (1 / p.midRatio - 1);
        // All three relative boosts may overlap. Bound their product to a
        // strictly contracting loop even at the most extreme automation values.
        const float budget = -(db * .999f);
        const float boosts = std::max(0.f, bass) + std::max(0.f, treble) + std::max(0.f, mid);
        const float scale = boosts > budget ? budget / boosts : 1;
        auto limited = [&](float v) { return v > 0 ? v * scale : v; };
        midGain = gain(db);
        lowRelative = gain(limited(bass));
        highRelative = gain(limited(treble));
        useBell = std::abs(mid) > .00001f;
        bell.configure(1, p.midHz, limited(mid), .85f, sr);
        // The shelves' halfway points sit on the crossovers; with the corner there instead, a deep cut per pass
        // (a long loop such as a plate arm) stayed shallow above it (VERIFIED: Dark Tape Piano kept 31% of its cut).
        lo.cutoff(p.lowXHz / std::sqrt(lowRelative), sr);
        hi.cutoff(p.highXHz * std::sqrt(highRelative), sr);
        lowShelf.configure(0, p.lowXHz, limited(bass), .707f, sr);
        highShelf.configure(2, p.highXHz, limited(treble), .707f, sr);
    }
    float tick(float x) {
        if (steep) {
            float y = midGain * highShelf.tick(lowShelf.tick(x));
            return useBell ? bell.tick(y) : y;
        }
        x += (lowRelative - 1) * lo.tick(x);
        float low = hi.tick(x);
        float y = midGain * (low + highRelative * (x - low));
        return useBell ? bell.tick(y) : y;
    }
};
/** The loss filters of eight feedback lines stored side by side, so SIMD filters four lines per step. Each lane runs
 * Loss::tick's operations in the same order, so both builds stay sample-identical; Loss objects still compute the
 * coefficients. VERIFIED: in the Space modes the per-sample loss filters were up to 27% of the run time. */
struct LossBank {
    alignas(16) float loA[8]{}, loZ[8]{}, hiA[8]{}, hiZ[8]{}, low[8]{}, high[8]{}, mid[8]{};
    alignas(16) float b0[8]{}, b1[8]{}, b2[8]{}, a1[8]{}, a2[8]{}, z1[8]{}, z2[8]{};
    bool bell[8]{};
    void set(int i, const Loss &l) {
        loA[i] = l.lo.a;
        hiA[i] = l.hi.a;
        low[i] = l.lowRelative;
        high[i] = l.highRelative;
        mid[i] = l.midGain;
        b0[i] = l.bell.b0;
        b1[i] = l.bell.b1;
        b2[i] = l.bell.b2;
        a1[i] = l.bell.a1;
        a2[i] = l.bell.a2;
        bell[i] = l.useBell;
    }
    void clear() {
        for (int i = 0; i < 8; ++i)
            loZ[i] = hiZ[i] = z1[i] = z2[i] = 0;
    }
    float tick(int i, float x) {
        loZ[i] = clean(loZ[i] + loA[i] * (x - loZ[i]));
        x += (low[i] - 1) * loZ[i];
        hiZ[i] = clean(hiZ[i] + hiA[i] * (x - hiZ[i]));
        float y = mid[i] * (hiZ[i] + high[i] * (x - hiZ[i]));
        if (!bell[i])
            return y;
        float out = b0[i] * y + z1[i];
        z1[i] = clean(b1[i] * y - a1[i] * out + z2[i]);
        z2[i] = clean(b2[i] * y - a2[i] * out);
        return out;
    }
#ifdef __wasm_simd128__
    static v128_t clean4(v128_t v) {
        return wasm_v128_and(v, wasm_f32x4_ge(wasm_f32x4_abs(v), wasm_f32x4_splat(1e-24f)));
    }
    /** Lines i to i+3, one frame. */
    v128_t tick4(int i, v128_t x) {
        if (bell[i] != bell[i + 1] || bell[i] != bell[i + 2] || bell[i] != bell[i + 3]) {
            alignas(16) float v[4];
            wasm_v128_store(v, x);
            for (int j = 0; j < 4; ++j)
                v[j] = tick(i + j, v[j]);
            return wasm_v128_load(v);
        }
        auto load = [&](float *a) { return wasm_v128_load(a + i); };
        v128_t z = clean4(wasm_f32x4_add(load(loZ), wasm_f32x4_mul(load(loA), wasm_f32x4_sub(x, load(loZ)))));
        wasm_v128_store(loZ + i, z);
        x = wasm_f32x4_add(x, wasm_f32x4_mul(wasm_f32x4_sub(load(low), wasm_f32x4_splat(1)), z));
        v128_t h = clean4(wasm_f32x4_add(load(hiZ), wasm_f32x4_mul(load(hiA), wasm_f32x4_sub(x, load(hiZ)))));
        wasm_v128_store(hiZ + i, h);
        v128_t y = wasm_f32x4_mul(load(mid), wasm_f32x4_add(h, wasm_f32x4_mul(load(high), wasm_f32x4_sub(x, h))));
        if (!bell[i])
            return y;
        v128_t out = wasm_f32x4_add(wasm_f32x4_mul(load(b0), y), load(z1));
        wasm_v128_store(z1 + i, clean4(wasm_f32x4_add(
                                    wasm_f32x4_sub(wasm_f32x4_mul(load(b1), y), wasm_f32x4_mul(load(a1), out)), load(z2))));
        wasm_v128_store(z2 + i, clean4(wasm_f32x4_sub(wasm_f32x4_mul(load(b2), y), wasm_f32x4_mul(load(a2), out))));
        return out;
    }
#endif
    /** All eight lines, one frame, in place. */
    void tick8(float *x) {
#ifdef __wasm_simd128__
        for (int i = 0; i < 8; i += 4)
            wasm_v128_store(x + i, tick4(i, wasm_v128_load(x + i)));
#else
        for (int i = 0; i < 8; ++i)
            x[i] = tick(i, x[i]);
#endif
    }
};
struct Random {
    uint32_t state = 1;
    float uniform() {
        state ^= state << 13;
        state ^= state >> 17;
        state ^= state << 5;
        return float(state >> 8) * (1.f / 16777216.f);
    }
};
class Tank {
  public:
    virtual ~Tank() = default;
    virtual void render(const Stereo *input, Stereo *output, int n) = 0;
};
} // namespace dr
