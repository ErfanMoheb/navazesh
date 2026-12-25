// full.cpp  recording -> the text of its score (Rubato, Tamer et al. 2026), run by ONNX Runtime.
// 40 seconds at a time, a new window every 20. The text of every window is kept as it is; app/src/music/fullscore.js joins them.
#include "ear.h"
#include "pcm.h"
#include <onnxruntime_cxx_api.h>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <memory>
#include <sstream>
#include <string>

namespace {
constexpr int SR = 16000, WIN = 40 * SR, HOP = 20 * SR, LAY = 4, HEAD = 8, DIM = 128, MOST = 3000;
constexpr float LIMIT = 39.5f;
struct Halt {};
struct Words {
  std::vector<std::string> w;
  std::vector<float> sec;
  std::vector<int64_t> prompt;
  int64_t end = 2;
  explicit Words(const std::string& f) {
    std::ifstream i(f);
    std::string l;
    if (!std::getline(i, l)) throw std::runtime_error("the score model is not complete");
    std::istringstream h(l);
    h >> end;
    for (int64_t x; h >> x;) prompt.push_back(x);
    while (std::getline(i, l)) {
      float s = -1;
      if (l.size() > 5 && l[0] == '<' && l[1] == '|' && l[2] >= '0' && l[2] <= '9')
        s = std::strtof(l.c_str() + 2, nullptr);
      w.push_back(l);
      sec.push_back(s);
    }
    if (prompt.empty() || w.size() < 1000) throw std::runtime_error("the score model is not complete");
  }
};
/// what was written so far: keys and values of every layer, each in a box of its own that is never copied, only
/// sometimes enlarged
struct Past {
  int cap = 0, n = 0;
  std::vector<float> b[2 * LAY];
  void room(int want) {
    if (want <= cap) return;
    int c = std::max(256, cap);
    while (c < want) c *= 2;
    for (auto& v : b) {
      std::vector<float> z((size_t)HEAD * c * DIM, 0.f);
      for (int h = 0; h < HEAD && n; h++)
        memcpy(&z[(size_t)h * c * DIM], &v[(size_t)h * cap * DIM], (size_t)n * DIM * 4);
      v.swap(z);
    }
    cap = c;
  }
  void add(const float* k, const float* v, int s) {
    for (int l = 0; l < LAY; l++)
      for (int h = 0; h < HEAD; h++) {
        const size_t from = ((size_t)l * HEAD + h) * s * DIM, to = ((size_t)h * cap + n) * DIM;
        memcpy(&b[l][to], k + from, (size_t)s * DIM * 4);
        memcpy(&b[LAY + l][to], v + from, (size_t)s * DIM * 4);
      }
    n += s;
  }
};
void put(FILE* f, const std::string& s) {
  for (char c : s)
    if (c == '"' || c == '\\') {
      fputc('\\', f);
      fputc(c, f);
    } else if (c >= 32)
      fputc(c, f);
}
}  // namespace

extern "C" int full_run(const char* files, const char* pcm, int rate, int threads, const char* out, ear_progress cb,
                        void* user, char* err, int errlen) {
  try {
    auto tell = [&](float p) {
      if (cb && cb(user, 4, p)) throw Halt();
    };
    tell(0);
    std::string f[3];
    {
      std::istringstream i(files);
      for (auto& x : f) std::getline(i, x);
    }
    const Words W(f[2]);
    Pcm x(pcm, rate, SR);
    Ort::Env env(ORT_LOGGING_LEVEL_ERROR, "full");
    Ort::SessionOptions o;
    o.SetIntraOpNumThreads(threads);
    o.SetInterOpNumThreads(1);
    o.SetGraphOptimizationLevel(ORT_ENABLE_ALL);
    o.DisableMemPattern();
    o.AddConfigEntry("session.intra_op.allow_spinning", "0");
    auto mem = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
    Ort::SessionOptions big = o.Clone();
    big.DisableCpuMemArena();
    Ort::Session listen(env, f[0].c_str(), big), write(env, f[1].c_str(), o);
    const char *lin[] = {"x", "n"}, *lout[] = {"ck0", "ck1", "ck2", "ck3", "cv0", "cv1", "cv2", "cv3", "m"},
               *win[] = {"ids", "at",  "k0",  "k1",  "k2",  "k3",  "v0",  "v1",  "v2", "v3",
                         "ck0", "ck1", "ck2", "ck3", "cv0", "cv1", "cv2", "cv3", "m"},
               *wout[] = {"id", "k", "v"};
    std::vector<std::pair<int, std::string>> all;
    const int64_t last = std::max<int64_t>(x.len - 10 * SR, 1);
    std::vector<float> wave(WIN), r(WIN);
    Past past;
    const float step = (float)HOP / (last + HOP - 1 - (last + HOP - 1) % HOP);
    for (int64_t s = 0, k = 0; s < last; s += HOP, k++) {
      tell(std::min(1.f, k * step));
      x.read(s, WIN, 0, wave.data());
      x.read(s, WIN, 1, r.data());
      float top = 0;
      for (int i = 0; i < WIN; i++) {
        wave[i] = (wave[i] + r[i]) / 2;
        top = std::max(top, std::abs(wave[i]));
      }
      if (top < 1e-3f) continue;
      int64_t n = std::min<int64_t>(WIN, x.len - s + SR), one = 1, sx[] = {1, WIN};
      Ort::Value in[] = {Ort::Value::CreateTensor<float>(mem, wave.data(), WIN, sx, 2),
                         Ort::Value::CreateTensor<int64_t>(mem, &n, 1, &one, 1)};
      auto E = listen.Run(Ort::RunOptions{nullptr}, lin, in, 2, lout, 9);
      tell(std::min(1.f, (k + 0.45f) * step));
      std::vector<int64_t> ids = W.prompt;
      past.n = 0;
      std::string text;
      float now = 0;
      int quiet = 0;
      for (int made = 0; made < MOST; made++) {
        const int S = (int)ids.size();
        past.room(past.n + S);
        int64_t at = past.n, si[] = {1, S}, sb[] = {HEAD, past.cap, DIM};
        std::vector<Ort::Value> own;
        own.push_back(Ort::Value::CreateTensor<int64_t>(mem, ids.data(), S, si, 2));
        own.push_back(Ort::Value::CreateTensor<int64_t>(mem, &at, 1, &one, 1));
        for (auto& b : past.b) own.push_back(Ort::Value::CreateTensor<float>(mem, b.data(), b.size(), sb, 3));
        const OrtValue* p[19];
        for (int i = 0; i < 10; i++) p[i] = own[i];
        for (int i = 0; i < 9; i++) p[10 + i] = E[i];
        OrtValue* y[3] = {nullptr, nullptr, nullptr};
        Ort::ThrowOnError(Ort::GetApi().Run(write, nullptr, win, p, 19, wout, 3, y));
        Ort::Value id(y[0]), nk(y[1]), nv(y[2]);
        past.add(nk.GetTensorData<float>(), nv.GetTensorData<float>(), S);
        const int64_t t = id.GetTensorData<int64_t>()[0];
        if (t == W.end || t < 0 || t >= (int64_t)W.w.size()) break;
        const float sec = W.sec[t];
        if (sec > LIMIT) break;
        if (sec >= 0) {
          quiet = 0;
          if (sec > now) {
            now = sec;
          }
        } else if (++quiet > 160)
          break;  // it talks in circles
        text += W.w[t];
        ids.assign(1, t);
        if (made % 24 == 0) tell(std::min(1.f, (k + 0.45f + 0.55f * now / 40) * step));
      }
      all.emplace_back((int)(s / SR), text);
    }
    std::string part = std::string(out) + ".part";
    FILE* w = fopen(part.c_str(), "w");
    if (!w) throw std::runtime_error("no room to write");
    fputs("{\"v\":1,\"win\":[", w);
    for (size_t i = 0; i < all.size(); i++) {
      fprintf(w, "%s[%d,\"", i ? "," : "", all[i].first);
      put(w, all[i].second);
      fputs("\"]", w);
    }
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
