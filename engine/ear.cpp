// ear.cpp  recording -> notes (Transkun 2, MIT) and beats (Beat This!, MIT), both run by ONNX Runtime.
// The decoding below follows the two Python projects step by step.
#include "ear.h"
#include "pcm.h"
#include <onnxruntime_cxx_api.h>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

namespace {
constexpr int FS = 44100, HOP = 1024, SEG = 705600, STEP = 345, T = 691, SYM = 90, DIM = 256, LAST = 689, PAD = 8 * FS;
struct Stopped {};
struct Note {
  double t0, t1;
  int pitch, vel;
  bool on, off;
};

struct Net {
  Ort::Session s;
  Ort::MemoryInfo mem = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
  Net(Ort::Env& e, const std::string& f, const Ort::SessionOptions& o) : s(e, f.c_str(), o) {}
  std::vector<Ort::Value> run(const char* in, std::vector<float>& x, std::vector<int64_t> shape,
                              std::vector<const char*> out) {
    return run(in, x.data(), x.size(), shape, out);
  }
  std::vector<Ort::Value> run(const char* in, float* x, size_t n, std::vector<int64_t> shape,
                              std::vector<const char*> out) {
    Ort::Value v = Ort::Value::CreateTensor<float>(mem, x, n, shape.data(), shape.size());
    return s.Run(Ort::RunOptions{nullptr}, &in, &v, 1, out.data(), out.size());
  }
};

// ---------- notes ----------
struct Span {
  int a, b;
};
/// best path through one key: S[end * T + begin]; which stretches of time are a note
void best(const float* S, int from, std::vector<Span>& r) {
  static thread_local std::vector<float> q;
  static thread_local std::vector<int> p;
  q.assign(T, 0);
  p.assign(T, -1);
  r.clear();
  auto diag = [&](int i) { return S[(size_t)i * T + i]; };
  q[T - 1] = std::max(0.f, diag(T - 1));
  for (int i = T - 2; i >= 0; i--) {
    float m = q[i + 1];
    int w = -1;
    const float* c = S + (size_t)(i + 1) * T + i;
    for (int j = i + 1; j < T; j++, c += T) {
      float v = q[j] + *c;
      if (v > m) {
        m = v;
        w = j;
      }
    }
    p[i] = w;
    q[i] = m + std::max(0.f, diag(i));
  }
  int j = from;
  while (j < T - 1) {
    if (diag(j) > 0) r.push_back({j, j});
    if (p[j] < 0)
      j++;
    else {
      r.push_back({j, p[j]});
      j = p[j];
    }
  }
  if (diag(T - 1) > 0) r.push_back({T - 1, T - 1});
}
double refine(float l) {
  double v = std::abs(l) < 1e-3 ? 0.5 + l / 12.0 : 1 / (1 - std::exp(-(double)l)) - 1 / (double)l;
  return std::clamp((v - 0.5) / 0.99, -0.5, 0.5);
}
const int KEY(int i) { return i == 0 ? -64 : i == 1 ? -67 : 19 + i; }

template <class P>
std::vector<std::vector<Note>> hear(Ort::Env& env, const Ort::SessionOptions& o, const std::string& dir, const Pcm& x,
                                    P tell) {
  Net ear(env, dir + "/ear.onnx", o), score(env, dir + "/score.onnx", o), attr(env, dir + "/attr.onnx", o);
  std::vector<std::vector<Note>> all(SYM);
  std::vector<int> from(SYM, (int)std::floor((double)PAD / HOP));
  const int64_t total = x.len + 2 * (int64_t)PAD, step = (int64_t)STEP * HOP;
  std::vector<float> w((size_t)2 * SEG);
  for (int64_t i = 0; i < total; i += step) {
    tell(2, (float)((double)i / total));
    const double begin = (double)i / FS - 8;
    for (int c = 0; c < 2; c++) x.read(i - PAD, SEG, c, w.data() + (size_t)c * SEG);
    bool silent = true;
    for (float v : w)
      if (std::abs(v) > 1e-4f) {
        silent = false;
        break;
      }
    std::vector<std::vector<Span>> path(SYM);
    std::vector<int> next(SYM, 0);
    size_t count = 0;
    if (!silent) {
      auto r = ear.run("wave", w, {2, SEG}, {"ctx"});
      float* ctx = r[0].GetTensorMutableData<float>();
      for (int k = 0; k < SYM; k += 10) {
        auto s = score.run("ctx", ctx + (size_t)k * T * DIM, (size_t)10 * T * DIM, {10, T, DIM}, {"s"});
        const float* S = s[0].GetTensorData<float>();
        for (int m = 0; m < 10; m++) {
          best(S + (size_t)m * T * T, from[k + m], path[k + m]);
          count += path[k + m].size();
        }
        tell(2, (float)((double)i / total));
      }
      if (count) {
        std::vector<float> f;
        f.reserve(count * DIM * 3);
        for (int k = 0; k < SYM; k++)
          for (auto& p : path[k]) {
            const float *a = ctx + ((size_t)k * T + p.a) * DIM, *b = ctx + ((size_t)k * T + p.b) * DIM;
            f.insert(f.end(), a, a + DIM);
            f.insert(f.end(), b, b + DIM);
            for (int d = 0; d < DIM; d++) f.push_back(a[d] * b[d]);
          }
        auto z = attr.run("x", f, {(int64_t)count, DIM * 3}, {"vel", "of", "here"});
        const int64_t* vel = z[0].GetTensorData<int64_t>();
        const float *of = z[1].GetTensorData<float>(), *here = z[2].GetTensorData<float>();
        const double fr = (double)HOP / FS;
        size_t c = 0;
        for (int k = 0; k < SYM; k++) {
          double end = 0;
          for (auto& p : path[k]) {
            Note n;
            n.pitch = KEY(k);
            n.vel = (int)vel[c];
            n.on = p.a > 0 || here[2 * c] > 0;
            n.off = p.b < LAST || here[2 * c + 1] > 0;
            n.t0 = std::max((p.a + refine(of[2 * c])) * fr, end);
            n.t1 = std::max((p.b + refine(of[2 * c + 1])) * fr, n.t0 + 1e-8);
            end = n.t1;
            if (n.off) next[k] = p.b;
            c++;
            n.t0 = std::max(n.t0 + begin, 0.0);
            n.t1 = std::max(n.t1 + begin, n.t0);
            // the segments overlap: the later one knows better, a note cut in two becomes one
            auto& L = all[k];
            if (!L.empty() && n.t0 < L.back().t1) {
              if (n.on)
                L.back() = n;
              else {
                L.back().off = n.off;
                L.back().t1 = std::max(n.t1, L.back().t1);
              }
              continue;
            }
            if (n.on) L.push_back(n);
          }
        }
      }
    }
    for (int k = 0; k < SYM; k++) from[k] = std::max(next[k] - STEP, 0);
  }
  for (auto& L : all) {
    if (!L.empty()) L.back().off = true;
    L.erase(std::remove_if(L.begin(), L.end(), [](const Note& n) { return !n.off; }), L.end());
    std::sort(L.begin(), L.end(),
              [](const Note& a, const Note& b) { return a.t0 < b.t0 || (a.t0 == b.t0 && a.t1 < b.t1); });
    for (size_t i = 1; i < L.size(); i++)
      if (L[i - 1].t1 > L[i].t0) L[i - 1].t1 = L[i].t0;
    L.erase(std::remove_if(L.begin(), L.end(), [](const Note& n) { return !(n.t0 < n.t1); }), L.end());
  }
  return all;
}

// ---------- beats ----------
void fft(std::vector<float>& re, std::vector<float>& im) {
  const int n = (int)re.size();
  static std::vector<float> cs, sn;
  if ((int)cs.size() != n / 2) {
    cs.resize(n / 2);
    sn.resize(n / 2);
    for (int i = 0; i < n / 2; i++) {
      cs[i] = (float)std::cos(2 * M_PI * i / n);
      sn[i] = (float)-std::sin(2 * M_PI * i / n);
    }
  }
  for (int i = 1, j = 0; i < n; i++) {
    int b = n >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j ^= b;
    if (i < j) {
      std::swap(re[i], re[j]);
      std::swap(im[i], im[j]);
    }
  }
  for (int l = 2; l <= n; l <<= 1)
    for (int i = 0; i < n; i += l)
      for (int k = 0; k < l / 2; k++) {
        int s = k * (n / l), a = i + k, b = a + l / 2;
        float x = re[b] * cs[s] - im[b] * sn[s], y = re[b] * sn[s] + im[b] * cs[s];
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
}
template <class P>
void beats(Ort::Env& env, const Ort::SessionOptions& o, const std::string& dir, const Pcm& x, P tell,
           std::vector<double>& beat, std::vector<double>& down) {
  // mono, 22.05 kHz: a half-band filter and every second sample
  constexpr int R = 32;
  float h[2 * R + 1];
  double sum = 0;
  for (int i = -R; i <= R; i++) {
    double a = M_PI * i * 0.475, w = 0.5 + 0.5 * std::cos(M_PI * i / (R + 1));
    h[i + R] = (float)((i ? std::sin(a) / a : 1) * w);
    sum += h[i + R];
  }
  for (float& v : h) v /= (float)sum;
  const int64_t n = x.len / 2;
  std::vector<float> y(n);
  {
    constexpr int B = 1 << 16;
    std::vector<float> l(B + 2 * R + 2), r(B + 2 * R + 2);
    for (int64_t a = 0; a < n; a += B / 2) {
      int c = (int)std::min<int64_t>(B / 2, n - a), m = 2 * c + 2 * R;
      x.read(2 * a - R, m, 0, l.data());
      x.read(2 * a - R, m, 1, r.data());
      for (int i = 0; i < c; i++) {
        float s = 0;
        for (int j = 0; j <= 2 * R; j++) s += h[j] * (l[2 * i + j] + r[2 * i + j]);
        y[a + i] = s / 2;
      }
    }
  }
  constexpr int NF = 1024, H = 441, BIN = 513, C = 1500, E = 6;
  const int F = (int)(n / H) + 1;
  std::vector<float> mag((size_t)F * BIN), re(NF), im(NF), win(NF);
  for (int i = 0; i < NF; i++) win[i] = (float)(0.5 - 0.5 * std::cos(2 * M_PI * i / NF));
  for (int f = 0; f < F; f++) {
    for (int i = 0; i < NF; i++) {
      int64_t k = (int64_t)f * H + i - NF / 2;
      if (k < 0) k = -k;
      if (k >= n) k = 2 * (n - 1) - k;
      re[i] = k >= 0 && k < n ? y[k] * win[i] : 0;
      im[i] = 0;
    }
    fft(re, im);
    for (int b = 0; b < BIN; b++) mag[(size_t)f * BIN + b] = std::sqrt(re[b] * re[b] + im[b] * im[b]) / 32.f;
  }
  Net net(env, dir + "/beat.onnx", o);
  std::vector<float> pb(F, -1000), pd(F, -1000), in((size_t)C * BIN);
  std::vector<int> st;
  for (int s = -E; s < F - E; s += C - 2 * E) st.push_back(s);
  if (F > C - 2 * E) st.back() = F - (C - E);
  for (int k = (int)st.size() - 1; k >= 0; k--) {  // earlier pieces win where two overlap
    tell(3, 1 - (float)(k + 1) / st.size());
    std::fill(in.begin(), in.end(), 0.f);
    for (int i = 0; i < C; i++) {
      int f = st[k] + i;
      if (f >= 0 && f < F) memcpy(&in[(size_t)i * BIN], &mag[(size_t)f * BIN], BIN * 4);
    }
    auto r = net.run("mag", in, {1, C, BIN}, {"beat", "down"});
    const float *b = r[0].GetTensorData<float>(), *d = r[1].GetTensorData<float>();
    for (int i = E; i < C - E; i++) {
      int f = st[k] + i;
      if (f >= 0 && f < F) {
        pb[f] = b[i];
        pd[f] = d[i];
      }
    }
  }
  auto peaks = [&](const std::vector<float>& p) {
    std::vector<double> r;
    double c = -9;
    int m = 0;
    for (int f = 0; f < F; f++) {
      if (p[f] <= 0) continue;
      bool top = true;
      for (int j = std::max(0, f - 3); j <= std::min(F - 1, f + 3); j++)
        if (p[j] > p[f]) {
          top = false;
          break;
        }
      if (!top) continue;
      if (m && f - c <= 1) {
        m++;
        c += (f - c) / m;
        r.back() = c;
      } else {
        c = f;
        m = 1;
        r.push_back(f);
      }
    }
    for (double& v : r) v /= 50;
    return r;
  };
  beat = peaks(pb);
  for (double d : peaks(pd)) {
    if (beat.empty()) break;
    double v = *std::min_element(beat.begin(), beat.end(),
                                 [&](double a, double b) { return std::abs(a - d) < std::abs(b - d); });
    if (down.empty() || down.back() != v) down.push_back(v);
  }
}
}  // namespace

extern "C" int ear_run(const char* models, const char* pcm, int rate, int threads, const char* out, ear_progress cb,
                       void* user, char* err, int errlen) {
  try {
    auto tell = [&](int s, float p) {
      if (cb && cb(user, s, p)) throw Stopped();
    };
    tell(1, 0);
    const std::string both(pcm);
    const size_t cut = both.find('\n');
    Pcm x(both.substr(0, cut).c_str(), rate);
    Ort::Env env(ORT_LOGGING_LEVEL_ERROR, "ear");
    Ort::SessionOptions o;
    o.SetIntraOpNumThreads(threads);
    o.SetInterOpNumThreads(1);
    o.SetGraphOptimizationLevel(ORT_ENABLE_ALL);
    o.DisableCpuMemArena();
    o.DisableMemPattern();  // half the memory for a fifth more time
    o.AddConfigEntry("session.intra_op.allow_spinning", "0");
    auto N = hear(env, o, models, x, tell);
    std::vector<double> b, d;
    if (cut == std::string::npos)
      beats(env, o, models, x, tell, b, d);
    else {
      Pcm y(both.substr(cut + 1).c_str(), rate);
      beats(env, o, models, y, tell, b, d);
    }
    std::string part = std::string(out) + ".part";
    FILE* f = fopen(part.c_str(), "w");
    if (!f) throw std::runtime_error("no room to write");
    fprintf(f, "{\"v\":1,\"dur\":%.3f,\"notes\":[", (double)x.len / FS);
    std::vector<Note> all;
    for (int k = 2; k < SYM; k++) all.insert(all.end(), N[k].begin(), N[k].end());
    std::sort(all.begin(), all.end(),
              [](const Note& a, const Note& b) { return a.t0 < b.t0 || (a.t0 == b.t0 && a.pitch < b.pitch); });
    for (size_t i = 0; i < all.size(); i++)
      fprintf(f, "%s[%.3f,%.3f,%d,%d]", i ? "," : "", all[i].t0, all[i].t1, all[i].pitch, all[i].vel);
    fprintf(f, "],\"ped\":[");
    for (size_t i = 0; i < N[0].size(); i++) fprintf(f, "%s[%.3f,%.3f]", i ? "," : "", N[0][i].t0, N[0][i].t1);
    fprintf(f, "],\"beat\":[");
    for (size_t i = 0; i < b.size(); i++) fprintf(f, "%s%.3f", i ? "," : "", b[i]);
    fprintf(f, "],\"down\":[");
    for (size_t i = 0; i < d.size(); i++) fprintf(f, "%s%.3f", i ? "," : "", d[i]);
    fprintf(f, "]}");
    bool ok = !ferror(f);
    if (fclose(f) || !ok || rename(part.c_str(), out)) throw std::runtime_error("no room to write");
    return 0;
  } catch (Stopped&) {
    return 1;
  } catch (std::exception& e) {
    snprintf(err, errlen, "%s", e.what());
    return 2;
  }
}
