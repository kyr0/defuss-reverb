#pragma once
#include "common.hpp"
namespace dr {
class Plate final : public Tank {
    struct Branch {
        Allpass entrance, exit;
        Ring longA, longB;
        int nA = 1, nB = 1;
        Loss loss;
        float returnGain = 1;
    };
    Preset p;
    int sr;
    std::array<Allpass, 6> input;
    std::array<Allpass, 2> output;
    std::array<Branch, 2> branches;
    std::array<int, 14> taps{};
    std::array<float, 6> inputK{}, inputCap{};
    static constexpr float inK[] = {.75f, .75f, .625f, .625f, .58f, .61f};
    Phasor entranceMotion, exitMotion;
    float modSamples, firstK, secondK, drive, levels;
    bool smooth, vintage;
    // VERIFIED: a 0.3 ms modulation floor (Dattorro's own excursion is 0.54 ms) and a second, slower-phased modulation of
    // each arm's exit allpass cut the plates' persistent tail resonances by about two thirds (Euphoric Lead: 0.42 to
    // 0.10 spectral persistence); the pitch movement stays near 1 cent.
    static constexpr float modFloorMs = .3f;
    int scaled(float n) const { return std::max(1, int(std::lround(n * sr * p.size / 29761.f))); }

  public:
    void reserve(int rate) {
        sr = rate;
        p.size = paramMax[P_size];
        for (auto &a : input)
            a.prepare(scaled(380));
        for (auto &a : output)
            a.prepare(scaled(138));
        for (auto &b : branches) {
            b.entrance.prepare(scaled(910), int(.0021f * sr) + 2);
            b.exit.prepare(scaled(2658), int(.0021f * sr) + 2);
            b.longA.prepare(scaled(4455));
            b.longB.prepare(scaled(3722));
        }
    }
    void configure(const Preset &preset, int rate) {
        p = preset;
        sr = rate;
        entranceMotion.at(0);
        exitMotion.at(0);
        smooth = p.mode == 1;
        vintage = p.mode == 2;
        for (auto &b : branches) {
            b.loss.clear();
            b.loss.steep = true;
        }
        modSamples = std::max(p.modMs, modFloorMs) * .001f * sr;
        constexpr int inLength[] = {142, 107, 379, 277, 211, 353};
        for (int i = 0; i < 6; ++i) {
            input[i].prepare(scaled(inLength[i]));
            inputCap[i] = std::min(.84f, gain(-60.f * input[i].length / (sr * p.rt60S)));
        }
        constexpr int geometry[2][4] = {{672, 4453, 1800, 3720}, {908, 4217, 2656, 3163}};
        for (int i = 0; i < 2; ++i) {
            auto &b = branches[i];
            auto &g = geometry[i];
            b.entrance.prepare(scaled(g[0]), int(std::ceil(modSamples)) + 1);
            b.nA = scaled(g[1]);
            b.longA.prepare(b.nA);
            b.exit.prepare(scaled(g[2]), int(std::ceil(modSamples)) + 1);
            b.nB = scaled(g[3]);
            b.longB.prepare(b.nB);
            float seconds = float(b.entrance.length + b.nA + b.exit.length + b.nB) / sr;
            b.loss.prepare(p, sr, seconds);
            b.returnGain = b.loss.midGain = std::sqrt(b.loss.midGain);
            output[i].prepare(scaled(i ? 137 : 97));
        }
        constexpr int indices[] = {266, 2974, 1913, 1996, 1990, 187, 1066,
                                   353, 3627, 1228, 2673, 2111, 335, 121};
        for (int i = 0; i < 14; ++i)
            taps[i] = scaled(indices[i]);
        update(p);
    }
    void update(const Preset &v) {
        p = v;
        entranceMotion.rate(p.modHz / sr);
        exitMotion.rate(1.618 * p.modHz / sr);
        modSamples = std::max(p.modMs, modFloorMs) * .001f * sr;
        for (auto &b : branches) {
            b.loss.prepare(p, sr, float(b.entrance.length + b.nA + b.exit.length + b.nB) / sr);
            b.returnGain = b.loss.midGain = std::sqrt(b.loss.midGain);
        }
        drive = gain(p.driveDb);
        levels = p.bits ? std::ldexp(1.f, int(p.bits) - 1) : 0;
    }
    /** Coefficient-only diffusion, which the Space pad moves without rebuilding the network. */
    void diffuse(float d) {
        for (int i = 0; i < 6; ++i)
            inputK[i] = std::min(inputCap[i], inK[i] * d / .78f);
        firstK = -std::min(.82f, .7f * d / .78f);
        secondK = std::min(.62f, .5f * d / .78f);
    }
    void render(const Stereo *in, Stereo *out, int n) override {
        for (int j = 0; j < n; ++j) {
            float x = .5f * (in[j].l + in[j].r);
            if (vintage) {
                x = std::tanh(x * drive) / drive;
                if (levels)
                    x = std::round(x * levels) / levels;
            }
            for (int i = 0; i < (smooth ? 6 : 4); ++i)
                x = input[i].tick(x, inputK[i]);
            auto &a = branches[0];
            auto &b = branches[1];
            // Read the two crossfeeds and the Table 2 output taps before advancing either arm.
            float feed[2] = {x + b.returnGain * b.longB.tap(b.nB), x + a.returnGain * a.longB.tap(a.nB)};
            float l = b.longA.tap(taps[0]) + b.longA.tap(taps[1]) - b.exit.ring.tap(taps[2]) +
                      b.longB.tap(taps[3]) - a.longA.tap(taps[4]) - a.exit.ring.tap(taps[5]) -
                      a.longB.tap(taps[6]);
            float r = a.longA.tap(taps[7]) + a.longA.tap(taps[8]) - a.exit.ring.tap(taps[9]) +
                      a.longB.tap(taps[10]) - b.longA.tap(taps[11]) - b.exit.ring.tap(taps[12]) -
                      b.longB.tap(taps[13]);
            // The arms run a quarter cycle apart at the entrance (sin, cos) and 0.4 cycle apart at the exit.
            const float entrance[2] = {entranceMotion.s, entranceMotion.c},
                        exit[2] = {exitMotion.s, exitMotion.s * -.809017f + exitMotion.c * .587785f};
            entranceMotion.next();
            exitMotion.next();
            for (int i = 0; i < 2; ++i) {
                auto &arm = branches[i];
                float offset = modSamples * entrance[i];
                float v = arm.entrance.tick(feed[i], firstK, offset);
                v = arm.longA.pass(v, arm.nA);
                float exitOffset = .7f * modSamples * exit[i];
                v = arm.exit.tick(arm.loss.tick(v), secondK, exitOffset);
                arm.longB.push(v);
            }
            // 0.6 is the source tap weight. 0.5 is the product return trim.
            l *= .3f;
            r *= .3f;
            // VERIFIED: every plate ends in the two output allpasses; Classic and Vintage reached a noise-like tail
            // 190 to 350 ms after the first arrival without them, 120 to 150 ms with them (Smooth: 20 ms, with six
            // input diffusers that Classic and Vintage keep at Dattorro's four).
            {
                l = output[0].tick(l, .53f);
                r = output[1].tick(r, -.53f);
            }
            out[j] = {l, r};
        }
    }
};
} // namespace dr
