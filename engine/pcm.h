// A recording on disk (stereo, 16 bit) as numbers.
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <stdexcept>
#include <vector>
#include <fcntl.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

namespace {
// ---------- the recording: stereo 16 bit in a file, read in pieces at any rate ----------
struct Pcm {
  const int16_t* d = nullptr;
  size_t bytes = 0;
  int64_t n = 0;
  int rate, to;
  int64_t len = 0;
  std::vector<float> table;
  int W = 24;
  static constexpr int SUB = 256;
  double ratio = 1, cut = 1;
  Pcm(const char* path, int r, int out = 44100) : rate(r), to(out) {
    int f = open(path, O_RDONLY);
    struct stat s;
    if (f < 0 || fstat(f, &s) || s.st_size < 4 * r) {
      if (f >= 0) close(f);
      throw std::runtime_error("the recording is empty or too short");
    }
    bytes = s.st_size;
    d = (const int16_t*)mmap(nullptr, bytes, PROT_READ, MAP_PRIVATE, f, 0);
    close(f);
    if (d == MAP_FAILED) throw std::runtime_error("the recording can not be read");
    n = bytes / 4;
    ratio = (double)rate / to;
    len = (int64_t)(n / ratio);
    cut = std::min(1.0, 1 / ratio) * 0.96;
    if (ratio > 1.5) W = (int)std::ceil(24 * ratio);
    if (rate != to) {  // windowed sinc
      table.resize((2 * W) * SUB + 2);
      for (size_t i = 0; i < table.size(); i++) {
        double x = (double)i / SUB - W, a = M_PI * x * cut,
               w = std::abs(x) < W ? 0.42 + 0.5 * std::cos(M_PI * x / W) + 0.08 * std::cos(2 * M_PI * x / W) : 0;
        table[i] = (float)((std::abs(a) < 1e-9 ? 1 : std::sin(a) / a) * w * cut);
      }
    }
  }
  ~Pcm() {
    if (d && d != MAP_FAILED) munmap((void*)d, bytes);
  }
  // samples [at, at + count) of one channel, silence outside
  void read(int64_t at, int count, int ch, float* o) const {
    for (int i = 0; i < count; i++) {
      int64_t k = at + i;
      if (k < 0 || k >= len) {
        o[i] = 0;
        continue;
      }
      if (rate == to) {
        o[i] = d[2 * k + ch] / 32768.f;
        continue;
      }
      double p = k * ratio;
      int64_t c = (int64_t)std::floor(p);
      double fr = p - c, s = 0;
      for (int j = -W + 1; j <= W; j++) {
        int64_t q = c + j;
        if (q < 0 || q >= n) continue;
        double x = (j - fr + W) * SUB;
        int e = (int)x;
        double m = x - e;
        s += d[2 * q + ch] * (table[e] * (1 - m) + table[e + 1] * m);
      }
      o[i] = (float)(s / 32768.0);
    }
  }
};
}  // namespace
