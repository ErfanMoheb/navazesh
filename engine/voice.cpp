// voice.cpp  the singer, cut out of a song -> the notes he sings. Basic Pitch (Spotify, Apache-2.0) says what sounds, a
// search finds the one line through it.
#include "ear.h"
#include "pcm.h"
#include <onnxruntime_cxx_api.h>
#include <cstdio>
#include <string>

namespace {
constexpr int SR = 22050, HOP = 256, WIN = 43844, FR = 172, LAP = 30, KEYS = 88, LOW = 15,
              HIGH = 63;  // 36 (C2) to 84 (C6): what people sing
struct Halt {};
struct Tone {
  double t0, t1;
  int p;
  float v;
};
}  // namespace

extern "C" int voice_run(const char* model, const char* pcm, int rate, int threads, const char* out, ear_progress cb,
                         void* user, char* err, int errlen) {
  try {
    auto tell = [&](float p) {
      if (cb && cb(user, 6, p)) throw Halt();
    };
    tell(0);
    Pcm x(pcm, rate, SR);
    Ort::Env env(ORT_LOGGING_LEVEL_ERROR, "voice");
    Ort::SessionOptions o;
    o.SetIntraOpNumThreads(threads);
    o.AddConfigEntry("session.intra_op.allow_spinning", "0");
    Ort::Session net(env, model, o);
    const int step = WIN - LAP * HOP, F = (int)(x.len / HOP) + 1;
    std::vector<float> note((size_t)F * KEYS), on((size_t)F * KEYS), loud(F), l(WIN), r(WIN);
    auto mem = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
    const char *in[] = {"serving_default_input_2:0"},
               *names[] = {"StatefulPartitionedCall:1", "StatefulPartitionedCall:2"};
    float top = 0;
    // the same loudness for every singer
    for (int64_t a = 0; a < x.len; a += WIN) {
      x.read(a, WIN, 0, l.data());
      x.read(a, WIN, 1, r.data());
      for (int i = 0; i < WIN; i++) top = std::max(top, std::abs(l[i] + r[i]) / 2);
    }
    const float gain = top > 1e-4f ? 0.9f / top : 1;
    for (int64_t s = -LAP / 2 * HOP; s < x.len; s += step) {
      tell((float)std::max<int64_t>(s, 0) / x.len);
      x.read(s, WIN, 0, l.data());
      x.read(s, WIN, 1, r.data());
      for (int i = 0; i < WIN; i++) l[i] = (l[i] + r[i]) / 2 * gain;
      int64_t d[] = {1, WIN, 1};
      Ort::Value v = Ort::Value::CreateTensor<float>(mem, l.data(), WIN, d, 3);
      auto y = net.Run(Ort::RunOptions{nullptr}, in, &v, 1, names, 2);
      const float *n = y[0].GetTensorData<float>(), *q = y[1].GetTensorData<float>();
      const int f0 = (int)((s + LAP / 2 * HOP) / HOP) - LAP / 2;
      for (int f = LAP / 2; f < FR - LAP / 2; f++) {
        const int g = f0 + f;
        if (g < 0 || g >= F) continue;
        std::copy(n + f * KEYS, n + (f + 1) * KEYS, &note[(size_t)g * KEYS]);
        std::copy(q + f * KEYS, q + (f + 1) * KEYS, &on[(size_t)g * KEYS]);
        float e = 0;
        for (int i = f * HOP; i < std::min(WIN, (f + 1) * HOP); i++) e += l[i] * l[i];
        loud[g] = std::sqrt(e / HOP);
      }
    }
    // one line: at every moment one key or silence. Changing costs, so vibrato and slides do not become notes
    const int N = HIGH - LOW + 1;
    std::vector<float> c(N + 1, 0.f), z(N + 1);
    std::vector<uint8_t> from((size_t)F * (N + 1));
    c[N] = 0;
    for (int k = 0; k < N; k++) c[k] = 3;
    for (int f = 0; f < F; f++) {
      int b = 0;
      for (int k = 1; k <= N; k++)
        if (c[k] < c[b]) b = k;
      const float *n = &note[(size_t)f * KEYS + LOW], *q = &on[(size_t)f * KEYS + LOW];
      float sum = 0;
      for (int k = 0; k < N; k++) sum = std::max(sum, n[k]);
      for (int k = 0; k <= N; k++) {
        float stay = c[k], jump = c[b] + (k == N || b == N ? 1.1f : std::abs(k - b) == 1 ? 2.4f : 1.9f);
        if (k < N) jump -= 0.9f * q[k];
        const bool s = stay <= jump;
        from[(size_t)f * (N + 1) + k] = (uint8_t)(s ? k : b);
        z[k] = (s ? stay : jump) + (k == N ? 0.75f * sum : 1 - n[k]) * (k == N ? 1.f : 0.62f) - (k == N ? 0 : 0.13f);
      }
      c.swap(z);
    }
    std::vector<int> way(F);
    {
      int k = N;
      for (int f = F - 1; f >= 0; f--) {
        way[f] = k;
        k = from[(size_t)f * (N + 1) + k];
      }
    }
    std::vector<Tone> T;
    const double t = (double)HOP / SR;
    for (int f = 0; f < F;) {
      int g = f;
      while (g < F && way[g] == way[f]) g++;
      if (way[f] < N) {
        int a = f;
        auto cut = [&](int b) {
          if ((b - a) * t < 0.07) return;
          float e = 0, s = 0;
          for (int i = a; i < b; i++) {
            e = std::max(e, loud[i]);
            s += note[(size_t)i * KEYS + LOW + way[f]];
          }
          if (s / (b - a) > 0.22f) T.push_back({a * t, b * t, 21 + LOW + way[f], e});
        };
        for (int i = f + 8; i < g - 6; i++) {
          const float* q = &on[(size_t)i * KEYS + LOW + way[f]];
          if (q[0] > 0.5f && q[0] >= q[-KEYS] && q[0] > q[KEYS] && (i - a) > 8) {
            cut(i);
            a = i;
          }
        }
        cut(g);
      }
      f = g;
    }  // sung again on the same key
    // what is left of the other instruments is much softer than the singer
    std::vector<float> e;
    for (auto& k : T) e.push_back(k.v);
    std::sort(e.begin(), e.end());
    const float usual = e.empty() ? 1 : e[e.size() * 3 / 4];
    T.erase(std::remove_if(T.begin(), T.end(), [&](const Tone& k) { return k.v < 0.14f * usual; }), T.end());
    float most = 1e-6f;
    for (auto& k : T) most = std::max(most, k.v);
    std::string part = std::string(out) + ".part";
    FILE* w = fopen(part.c_str(), "w");
    if (!w) throw std::runtime_error("no room to write");
    fputs("{\"v\":1,\"notes\":[", w);
    for (size_t i = 0; i < T.size(); i++)
      fprintf(w, "%s[%.3f,%.3f,%d,%d]", i ? "," : "", T[i].t0, T[i].t1, T[i].p,
              (int)std::lround(45 + 55 * std::sqrt(T[i].v / most)));
    fputs("]}", w);
    bool ok = !ferror(w);
    if (fclose(w) || !ok || rename(part.c_str(), out)) throw std::runtime_error("no room to write");
    tell(1);
    return 0;
  } catch (Halt&) {
    return 1;
  } catch (std::exception& e) {
    snprintf(err, errlen, "%s", e.what());
    return 2;
  }
}
