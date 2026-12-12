#pragma once
#include "common.hpp"
namespace dr {
/** Diffuse early field: per ear, 24 sparse taps on a jittered (velvet) grid that runs from 2.5 ms × Size to the
 * moment the late network's first pass arrives, under an envelope that starts at zero, peaks at 60% of the window and
 * falls back to zero, then three short allpasses that turn every tap into a dense burst. The two ears draw their own
 * positions and signs, so the field is decorrelated. The envelope ignores Decay, so the Decay knob never reshapes it.
 * VERIFIED: the former eight discrete taps (the first 3.1 ms × Size after the dry at 0.49) were copies of the dry
 * signal, followed by 20 to 60 ms of near silence before the FDN's first pass; 16 samples held up to 32% of the wet
 * energy (Luminous Hall). The energy per ear is the former 0.749, so Early level keeps its loudness. */
class Early {
    static constexpr int count = 24;
    Ring in[2];
    std::array<int, count> at[2]{};
    std::array<float, count> weight[2]{};
    std::array<int, count> from[2]{};
    Allpass smear[2][3];
    int end = 1;

  public:
    void reserve(int sr) {
        for (auto &r : in)
            r.prepare(int(.4f * sr) + 4);
        for (int c = 0; c < 2; ++c)
            for (int j = 0; j < 3; ++j)
                smear[c][j].prepare(std::max(2, int(std::lround(sr * .001f * (1.3f + 1.2f * j) * (1 + .13f * c)))));
    }
    /** until: frames from the network input to its first pass; the window ends there, at least 20 ms × Size. */
    void configure(const Preset &p, int sr, int until) {
        const int start = std::max(1, int(std::lround(.0025f * p.size * sr)));
        end = std::clamp(until, start + int(.02f * p.size * sr), int(.4f * sr));
        Random g{uint32_t(p.seed) * 2654435761u + 0x51ed27u};
        for (int c = 0; c < 2; ++c) {
            float energy = 0;
            for (int k = 0; k < count; ++k) {
                const float x = (k + g.uniform()) / count, t = start + x * (end - start);
                const float hump = std::sin(pi * std::pow(x, 1.357f)); // 0.6^1.357 = 0.5: the peak sits at 60%
                at[c][k] = std::max(1, int(std::lround(t)));
                from[c][k] = g.uniform() < .33f ? 1 - c : c;
                weight[c][k] = (g.uniform() < .5f ? -1.f : 1.f) * hump;
                energy += weight[c][k] * weight[c][k];
            }
            const float scale = std::sqrt(.749f / std::max(energy, 1e-12f));
            for (auto &w : weight[c])
                w *= scale;
            in[c].clear();
            for (auto &a : smear[c])
                a.ring.clear();
        }
    }
    /** Frames from the input to the end of the window. */
    int length() const { return end; }
    /** Keeps the input history without computing the field, for Early level 0. */
    void push(Stereo x) {
        in[0].push(x.l);
        in[1].push(x.r);
    }
    Stereo tick(Stereo x) {
        float y[2] = {0, 0};
        for (int c = 0; c < 2; ++c) {
            for (int k = 0; k < count; ++k)
                y[c] += weight[c][k] * in[from[c][k]].tap(at[c][k]);
            for (auto &a : smear[c])
                y[c] = a.tick(y[c], .6f);
        }
        in[0].push(x.l);
        in[1].push(x.r);
        return {y[0], y[1]};
    }
};
class Gate {
    float env = 0, target = 0, start = 0;
    int remaining = 0, total = 1, hold = 0;
    int attack, holdTime, release;
    float threshold;
    bool active = false;
    void aim(float t, int samples) {
        if (target == t)
            return;
        start = env;
        target = t;
        total = remaining = std::max(1, samples);
    }

  public:
    void configure(const Preset &p, int sr) {
        attack = std::lround(p.gateAttackMs * sr * .001f);
        holdTime = std::lround(p.gateHoldMs * sr * .001f);
        release = std::lround(p.gateReleaseMs * sr * .001f);
        threshold = gain(p.gateThresholdDb);
    }
    void clear() {
        env = target = start = 0;
        remaining = hold = 0;
        active = false;
    }
    float tick(float level) {
        if (level >= threshold)
            active = true;
        if (level < threshold * .71f)
            active = false;
        if (active) {
            hold = holdTime;
            aim(1, attack);
        } else if (hold > 0)
            --hold;
        else
            aim(0, release);
        if (remaining) {
            --remaining;
            env = start + (target - start) * eased(1 - float(remaining) / total);
        }
        return env;
    }
};
/** Freeze takes one slice of the wet signal when pressed, the last Freeze window, and never changes it until release:
 * the network keeps reverberating that fixed base, looped. The loop plays the slice at whole-sample positions (no
 * resampling, so nothing aliases). Its start is placed within 5 ms where the 16 ms before it best match the slice's
 * last 16 ms, and the last up to 100 ms crossfade into the samples just before the start, with gains normalized by
 * the two segments' correlation r, a^2 + b^2 + 2abr = 1, so power holds whether they are alike (a tone) or not (a
 * diffuse tail). A gain per 10 ms frame, from a 50 ms moving average of the frame energies, brings the slice to the
 * loudness of its last 200 ms, so the loop has no envelope of its own; the engine feeds it into the network at the
 * level that keeps the output where it was (engine.cpp). Without 100 ms within -12 to +18 dB of that level (a capture
 * that is silent or not yet recorded) the base is silence.
 * VERIFIED: the first version played one loop of the capture directly, so Luminous Hall sagged 6 dB and jumped back
 * every 1.4 s and Hold the Breakdown, pressed before its capture filled, fell 188 dB; a version that spliced between
 * random places changed its base all the time, which was heard as the freeze updating. */
class Freeze {
    std::vector<Stereo> history;
    std::vector<float> energy, gain; // per 10 ms frame of the ring: mean energy, and the level gain from press time
    int write = 0, anchor = 0, length = 1, wanted = 1, frame = 1, frames = 1, available = 0, captured = 0;
    int window = 1, radius = 1, cross = 1, start = 0, head = 0;
    bool target = false;
    float r = 0, amount = 0, step = 1, acc = 0, held_level = 0;

    /** Ring index of capture position c (0 = oldest captured sample). */
    int ring(int c) const {
        const int i = anchor + c;
        return i >= length ? i - length : i;
    }
    float gainAt(int c) const {
        // Frame gains sit at frame centres; interpolate in capture order.
        const float x = float(c) / frame - .5f;
        const int k = int(std::floor(x));
        const float t = x - k;
        auto g = [&](int q) { return gain[ring(std::clamp(q, 0, frames - 1) * frame) / frame]; };
        return g(k) + (g(k + 1) - g(k)) * t;
    }
    Stereo read(int c) const {
        const Stereo x = history[ring(std::clamp(c, 0, length - 1))];
        const float g = gainAt(c);
        return {g * x.l, g * x.r};
    }
    /** Normalized correlation of `size` samples at capture positions x and y, every fourth sample of both channels. */
    float similarity(int x, int y, int size) const {
        float xy = 0, xx = 0, yy = 0;
        for (int i = 0; i < size; i += 4) {
            const Stereo p = history[ring(x + i)], q = history[ring(y + i)];
            xy += p.l * q.l + p.r * q.r;
            xx += p.l * p.l + p.r * p.r;
            yy += q.l * q.l + q.r * q.r;
        }
        return xy / std::sqrt(std::max(xx * yy, 1e-30f));
    }
    void capture() {
        anchor = write;
        captured = available;
        const int open = write % frame;
        if (open)
            energy[write / frame] = acc / open;
        const int first = (length - captured + frame - 1) / frame;
        float level = 0;
        int recent = 0;
        for (int k = 0; k < frames; ++k) {
            // 50 ms moving average in capture order; gain[] holds the smoothed energy until the pass below.
            float sum = 0;
            int count = 0;
            for (int q = std::max(first, k - 2); q <= std::min(frames - 1, k + 2); ++q) {
                sum += energy[ring(q * frame) / frame];
                ++count;
            }
            gain[ring(k * frame) / frame] = count ? sum / count : 0.f;
            if (k >= frames - 20 && k >= first) {
                level += gain[ring(k * frame) / frame];
                ++recent;
            }
        }
        level = recent ? level / recent : 0.f;
        held_level = level;
        // The slice runs back from the capture's end while every frame stays within -12 to +18 dB of the level, so
        // its gains are exact.
        int k = frames - 1;
        for (; k >= first; --k) {
            const int f = ring(k * frame) / frame;
            const float e = gain[f];
            if (level <= 1e-12f || e < level * (1 / 16.f) || e > level * 64)
                break;
            gain[f] = std::sqrt(level / e);
        }
        for (int q = first; q <= k; ++q)
            gain[ring(q * frame) / frame] = 1.f;
        const int low = (k + 1) * frame, span = length - low, rate = frame * 100;
        if (span < rate / 10) {
            captured = 0; // under 100 ms at the held level: the base is silence, and nothing levels toward it
            held_level = 0;
            return;
        }
        // Loop [start, length): crossfade its last `cross` samples into [start - cross, start). Place the start within
        // `radius` of the earliest place that leaves room for that, where the window before it matches the slice's end.
        cross = std::min(rate / 10, span / 4);
        const int earliest = low + cross + window + radius;
        start = earliest;
        float best = -2;
        for (int c = earliest - radius; c <= earliest + radius && c < length - cross; c += 2) {
            const float v = similarity(c - window, length - window, window);
            if (v > best) {
                best = v;
                start = c;
            }
        }
        r = std::max(0.f, similarity(length - cross, start - cross, cross));
        head = start;
    }

  public:
    void reserve(int sr) {
        frame = std::max(1, int(std::lround(.01f * sr)));
        history.resize(3 * sr + frame);
        energy.assign(history.size() / frame + 2, 0.f);
        gain.assign(energy.size(), 1.f);
        step = 1.f / (.06f * sr);
        window = std::max(4, int(.016f * sr));
        radius = std::max(1, int(.005f * sr));
    }
    void clear() {
        write = anchor = available = captured = 0;
        amount = acc = held_level = 0;
        target = false;
        length = wanted;
        frames = length / frame;
        std::fill(energy.begin(), energy.end(), 0.f);
    }
    /** A new window applies at once while live; while frozen it waits for the release, so the base never changes. */
    void configure(float ms, int sr) {
        // Whole 10 ms frames, so frame boundaries stay put when the ring wraps.
        wanted = std::clamp(int(std::lround(ms * .001f * sr / frame)) * frame, 4 * frame,
                            int(history.size()) / frame * frame);
        if (length != wanted && !holding())
            clear();
    }
    /** True when this press captured: the caller sets the level at which the base enters the network. */
    bool set(bool pressed) {
        const bool fresh = pressed && !target && amount == 0;
        if (fresh)
            capture();
        target = pressed;
        return fresh;
    }
    /** Hands this frozen base to `to`, a freshly configured voice's Freeze, and silences this one's. */
    void handOver(Freeze &to) {
        std::swap(*this, to);
        captured = 0;
        target = true;
        amount = 1;
    }
    /** Mean energy (L^2 + R^2) of the slice's last 200 ms: the level the frozen output is held at. */
    float level() const { return held_level; }
    /** True from the moment Freeze is pressed until its fade-out ends: a held tail must keep running. */
    bool holding() const { return target || amount > 0; }
    /** 0 while live, 1 while fully frozen: the gate stays open on a held tail by this much.
     * VERIFIED: exactly 0 unfrozen, so factory renders matched the previous binaries sample for sample. */
    float held() const { return eased(amount); }
    /** Once per sample before the network: the live input's share, 1 live and 0 frozen, over 60 ms. */
    float admission() {
        amount = std::clamp(amount + (target ? step : -step), 0.f, 1.f);
        return 1 - eased(amount);
    }
    /** Records the wet signal of a sample that was live (`frozen` false, as holding() was when its input was taken);
     * a window changed while frozen applies here, after the release. */
    void record(Stereo live, bool frozen) {
        if (frozen)
            return;
        if (length != wanted)
            clear();
        history[write] = live;
        acc += live.l * live.l + live.r * live.r;
        if (++write % frame == 0) {
            energy[write / frame - 1] = acc / frame;
            acc = 0;
        }
        if (write == length)
            write = 0;
        if (available < length)
            ++available;
    }
    /** The next sample of the looped base; silence when nothing was captured. */
    Stereo field() {
        if (captured <= 0)
            return {};
        Stereo y = read(head);
        const int into = head - (length - cross);
        if (into >= 0) {
            const Stereo z = read(start - cross + into);
            const float x = .5f * pi * float(into + 1) / cross, a = std::cos(x), b = std::sin(x);
            const float n = 1 / std::sqrt(std::max(.25f, a * a + b * b + 2 * a * b * r));
            y = {n * (a * y.l + b * z.l), n * (a * y.r + b * z.r)};
        }
        if (++head >= length)
            head = start;
        return y;
    }
};
} // namespace dr
