#include <cassert>
#include <cmath>
#include <cstddef>
#include <cstdlib>
#include <new>
#include "../src/dsp/bank.hpp"

extern "C" {
int dap_init(float, unsigned, float);
void dap_set(unsigned, float);
void dap_reset();
void dap_process(unsigned, unsigned);
float *dap_input(unsigned);
float *dap_output(unsigned);
}
static size_t allocations = 0;
void *operator new(size_t n) {
    ++allocations;
    if (auto *p = std::malloc(n))
        return p;
    std::abort();
}
void *operator new[](size_t n) {
    return ::operator new(n);
}
void operator delete(void *p) noexcept {
    std::free(p);
}
void operator delete(void *p, size_t) noexcept {
    std::free(p);
}
void operator delete[](void *p) noexcept {
    std::free(p);
}
void operator delete[](void *p, size_t) noexcept {
    std::free(p);
}
int main(int argc, char **argv) {
    const int rate = argc > 1 ? std::atoi(argv[1]) : 48000;
    assert(dap_init(float(rate), 3, 0) == 0);
    const size_t afterInit = allocations;
    auto *l = dap_input(0), *r = dap_input(1), *key = dap_input(2);
    for (int i = 0; i < 256; ++i) {
        l[i] = .21f * std::sin(i * .1f);
        r[i] = -.15f * l[i];
        key[i] = float(i % 3 == 0);
    }
    for (int mode = 0; mode <= int(paramMax[P_mode]); ++mode)
        for (int end = 0; end < 2; ++end) {
            for (int p = 2; p < P_COUNT; ++p)
                dap_set(p, end ? paramMax[p] : paramMin[p]);
            dap_set(P_mode, float(mode));
            dap_set(P_bypass, 0);
            dap_set(P_freeze, 0);
            dap_set(P_wet, 1);
            dap_set(P_preBeats, 0);
            dap_set(P_preDelay, 0);
            dap_reset();
            for (int j = 0; j < 175; ++j) {
                if (j == 18)
                    dap_set(P_size, end ? .62f : 1.39f);
                if (j == 28)
                    dap_set(P_diffusion, end ? .01f : .99f);
                if (j == 150)
                    dap_set(P_freeze, 1);
                dap_process(0, 83);
                dap_process(83, 173);
                for (unsigned c = 0; c < 2; ++c)
                    for (int i = 0; i < 256; ++i)
                        assert(std::isfinite(dap_output(c)[i]));
            }
            assert(allocations == afterInit);
        }
}
