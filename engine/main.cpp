// The engine on its own, for tests:  navazesh-engine <models | score files, one per line> <pcm> <rate> <threads> <out.json>
#include "ear.h"
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <string>

static int say(void*, int step, float part) {
  static int last = -1;
  int now = step * 100 + (int)(part * 10);
  if (now != last) fprintf(stderr, "%d:%.0f%% ", step, part * 100);
  last = now;
  return 0;
}

int main(int count, char** v) {
  if (count < 6) {
    fprintf(stderr, "navazesh-engine <models> <pcm> <rate> <threads> <out.json>\n");
    return 2;
  }
  char error[300] = "";
  auto start = std::chrono::steady_clock::now();
  bool score = std::string(v[1]).find('\n') != std::string::npos;
  ear_function run = score ? full_run : ear_run;
  int result = run(v[1], v[2], atoi(v[3]), atoi(v[4]), v[5], say, nullptr, error, 300);
  double seconds = std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
  fprintf(stderr, "\n%d %s %.1f s\n", result, error, seconds);
  return result;
}
