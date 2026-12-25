// A stand-in for the native side, so that the pages run in any browser: the demo on the web and the tests use it.
// It answers the same messages as mac/App.swift. The songs and what was heard in them are ready-made files in demo/songs.
(() => {
  window.__demo = location.search !== '?plain'; // the pictures in the README show the app as it is on the Mac
  const base = document.currentScript?.dataset.songs || 'songs/';
  const store = {};
  let audio = null;
  let now = {};
  const answer = (id, value) => setTimeout(() => window.__nativeResolve(id, true, value), 0);
  const refuse = (id, text) => setTimeout(() => window.__nativeResolve(id, false, text), 0);
  const tell = () =>
    audio &&
    window.__player({
      id: now.id,
      pos: audio.currentTime,
      dur: audio.duration || 0,
      play: !audio.paused,
      load: audio.readyState < 2,
      rate: audio.playbackRate,
      err: '',
    });
  setInterval(() => audio && !audio.paused && tell(), 200);

  const download = (name, data, type) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const read = async (name) => {
    if (store[name]) return store[name];
    const r = await fetch(base + name.replace(/^p\//, ''));
    return r.ok ? r.text() : null;
  };
  const ops = {
    load: (o) => read(o.name),
    save: (o) => ((store[o.name] = o.text), true),
    fullState: () => ({ have: true }),
    songState: () => null,
    saveAs: (o) => {
      const data = o.b64 ? Uint8Array.from(atob(o.b64), (c) => c.charCodeAt(0)) : o.text;
      download(o.name, data, o.b64 ? 'audio/midi' : 'application/vnd.recordare.musicxml+xml');
      return true;
    },
    print: (o) => {
      const w = window.open('', '_blank');
      if (!w) return true;
      w.document.write(o.html.replace('<head>', `<head><base href="${location.href}">`));
      w.document.close();
      setTimeout(() => w.print(), 900);
      return true;
    },
    visit: (o) => (window.open(o.url, '_blank', 'noopener'), true),
    songPick: () => {
      throw new Error('This is the demo. The Mac app listens to your own recordings.');
    },
    songHear: () => {
      throw new Error('This is the demo. The Mac app listens to your own recordings.');
    },
    qSet: (o) => {
      audio?.pause();
      audio = null;
      if (!o.item) return true;
      now = o.item;
      audio = new Audio(
        now.id === 'nocturne' ? 'data/nocturne.m4a' : `${base}${now.id}/${o.part || 'song'}.m4a`,
      );
      audio.preservesPitch = true;
      audio.addEventListener('ended', tell);
      audio.addEventListener('pause', tell);
      audio.currentTime = o.pos || 0;
      if (o.play !== false) audio.play().catch(() => {});
      return true;
    },
    qPlay: () => (audio?.play().catch(() => {}), true),
    qPause: () => (audio?.pause(), true),
    qSeek: (o) => (audio && (audio.currentTime = o.pos), true),
    qRate: (o) => (audio && (audio.playbackRate = o.rate), true),
  };
  const shell = {
    postMessage(text) {
      const o = JSON.parse(text);
      Promise.resolve()
        .then(() => (ops[o.op] ? ops[o.op](o) : true))
        .then(
          (v) => answer(o.id, v),
          (e) => refuse(o.id, e.message),
        );
    },
  };
  Object.defineProperty(window, 'webkit', { value: { messageHandlers: { shell } } });
})();
