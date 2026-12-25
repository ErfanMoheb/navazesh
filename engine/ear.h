// The listening part of Navazesh: a recording goes in, notes, pedal and beats come out. Plain C++17 and ONNX Runtime.
#pragma once
#ifdef __cplusplus
extern "C" {
#endif
/// step 1 = preparing, 2 = hearing the notes, 3 = finding the beat, 4 = writing the full score, 5 = taking the
/// instruments apart (mac/Stems.swift), 6 = writing down the singer; part 0..1 of that step. Return non-zero to stop.
typedef int (*ear_progress)(void* user, int step, float part);
/// the three functions below look the same: model, sound, rate, threads, out, progress, user, room for an error text
typedef int (*ear_function)(const char* model, const char* pcm, int rate, int threads, const char* out, ear_progress cb,
                            void* user, char* err, int errlen);
/// pcm: interleaved stereo, signed 16 bit, any sample rate; with a second path on a second line the beats are taken
/// from that one (the whole band keeps better time than the piano alone). out: a JSON file. Returns 0, 1 = stopped by
/// the progress function, 2 = error (text in err).
int ear_run(const char* models, const char* pcm, int rate, int threads, const char* out, ear_progress cb, void* user,
            char* err, int errlen);
/// The full score, step 4: files = the three files of the score model, one path per line (listen.onnx, write.onnx,
/// words.txt). out: {"v":1,"win":[[second, text], ...]}, read by app/src/music/fullscore.js.
int full_run(const char* files, const char* pcm, int rate, int threads, const char* out, ear_progress cb, void* user,
             char* err, int errlen);
/// The singer, step 6: model = voice.onnx, pcm = the voice alone. out: {"v":1,"notes":[[on, off, key, strength], ...]},
/// one line of notes.
int voice_run(const char* model, const char* pcm, int rate, int threads, const char* out, ear_progress cb, void* user,
              char* err, int errlen);
#ifdef __cplusplus
}
#endif
