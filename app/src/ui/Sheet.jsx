// The sheet of music: Verovio draws it page by page as it comes into view; notes know their time, bars can be marked.
import { h, useEffect, useRef, useState } from './kit.jsx';
import { LOOK, beatsOf, named, toXml } from '../music/score.js';
import { fullXml } from '../music/fullscore.js';
import { clockOf } from '../music/arrange.js';
let kit = null;
export const verovio = () =>
  (kit =
    kit ||
    new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = 'verovio.js';
      s.onerror = () => {
        kit = null;
        no(new Error('The engraver could not be loaded.'));
      };
      s.onload = () => {
        const go = () => ok(new window.verovio.toolkit());
        window.verovio.module.calledRun ? go() : (window.verovio.module.onRuntimeInitialized = go);
      };
      document.head.append(s);
    }));
const from = (a, t) => {
  let lo = 0,
    hi = a.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (a[m].a <= t) lo = m + 1;
    else hi = m;
  }
  return lo;
};
/** api (a ref) gets: light(t), follow(force), mark([first, last] | null) */
/** F: the full score; without it the sheet of `level` is written from A */
/** book: whole pages next to each other that turn by themselves; voice: with the line of the singer */
export function Sheet({ A, F, level, shift, names, zoom, book, voice, api, onTime, onReady, onPage }) {
  const box = useRef(),
    cb = useRef({}),
    [bad, setBad] = useState(''),
    [wait, setWait] = useState(true);
  cb.current = { onTime, onReady, onPage };
  useEffect(() => {
    let dead = false,
      W = 0,
      H = 0,
      two = false,
      leaf = 0,
      geo = null,
      line = null,
      tk = null,
      pages = [],
      notes = [],
      bars = [],
      lit = [],
      seen = null,
      sys = null,
      loop = null,
      busy = false;
    const el = box.current,
      c = clockOf(A);
    const page = (i) => {
      const p = pages[i];
      if (!p || p.done || !tk) return p;
      p.done = true;
      p.el.innerHTML = named(tk.renderToSVG(i + 1));
      p.el.style.minHeight = '';
      if (book) {
        shade();
        return p;
      }
      if (i === 0) for (const q of pages) if (!q.done) q.el.style.minHeight = p.el.offsetHeight + 'px';
      shade();
      return p;
    };
    const shade = () => {
      for (const r of el.querySelectorAll('.lp')) r.remove();
      if (!loop) return;
      for (let b = loop[0]; b <= loop[1]; b++) {
        const m = document.getElementById(bars[b]?.id);
        if (!m) continue;
        const s = m.querySelectorAll('.staff'),
          x = m.getBBox(),
          a = s[0]?.querySelector('path')?.getBBox(),
          z = [...(s[1]?.querySelectorAll(':scope > path') || [])].at(-1)?.getBBox();
        if (!a || !z) continue;
        const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        r.setAttribute('class', 'lp');
        r.setAttribute('x', a.x);
        r.setAttribute('width', a.width);
        r.setAttribute('y', a.y - 260);
        r.setAttribute('height', z.y - a.y + 520);
        m.prepend(r);
      }
    };
    async function build() {
      if (dead || busy) return;
      busy = true;
      W = el.clientWidth;
      H = el.clientHeight;
      geo = null;
      setWait(true);
      try {
        tk = await verovio();
      } catch (e) {
        setBad(e.message);
        return;
      }
      await new Promise((r) => setTimeout(r, 30));
      if (dead) return;
      two = book && W >= 1040;
      const PW = two ? (W - 54) / 2 : Math.min(W - 36, 900),
        PH = H - 40;
      const scale = 40,
        unit = (W < 560 ? 0.92 : book ? 0.86 : 1.05) * zoom,
        w = Math.round(((Math.min(W, 1100) - 8) * 100) / scale / unit / 1); // the page is as wide as the window: the staff keeps its size, more bars fit on a line
      tk.setOptions({
        ...LOOK,
        scale,
        pageWidth: Math.max(700, w),
        pageHeight: Math.max(1600, Math.round(w * 1.15)),
        adjustPageHeight: true,
        pageMarginLeft: 24,
        pageMarginRight: 24,
        pageMarginTop: 24,
        pageMarginBottom: 24,
        spacingSystem: names ? 9 : 11,
        justifyVertically: false,
        svgAdditionalAttribute: ['staff@n'],
        ...(book
          ? {
              pageWidth: Math.round((PW * 100) / scale / unit),
              pageHeight: Math.round((PH * 100) / scale / unit),
              adjustPageHeight: false,
              justifyVertically: true,
              pageMarginLeft: 70,
              pageMarginRight: 60,
              pageMarginTop: 60,
              pageMarginBottom: 50,
            }
          : {}),
      });
      tk.loadData(F ? fullXml(F, { names, voice }) : toXml(A, level, { shift, names }));
      const B = beatsOf(A),
        when = F ? F.at : (q) => c.at(B(q)),
        open = new Map();
      notes = [];
      bars = [];
      for (const e of tk.renderToTimemap({ includeMeasures: true })) {
        const t = when(e.qstamp);
        if (e.measureOn) bars.push({ id: e.measureOn, t });
        for (const i of e.on || []) {
          const n = { id: i, a: t, b: t + 0.3 };
          notes.push(n);
          open.set(i, n);
        }
        for (const i of e.off || []) {
          const n = open.get(i);
          if (n) n.b = t;
        }
      }
      notes.sort((x, y) => x.a - y.a);
      const n = tk.getPageCount();
      el.innerHTML = '';
      el.style.setProperty('--pw', PW + 'px');
      el.style.setProperty('--ph', PH + 'px');
      pages = Array.from({ length: n }, (_, i) => {
        const d = document.createElement('div');
        d.className = 'pg';
        d.dataset.i = i;
        el.append(d);
        return { el: d, done: false };
      });
      seen?.disconnect();
      seen = new IntersectionObserver(
        (l) => {
          for (const x of l) if (x.isIntersecting) page(+x.target.dataset.i);
        },
        { root: el, rootMargin: '900px 0px' },
      );
      line = document.createElement('i');
      line.className = 'now-line';
      el.append(line);
      if (book) {
        leaf = -1;
        turn(0);
      } else {
        page(0);
        for (const p of pages) seen.observe(p.el);
      }
      lit = [];
      sys = null;
      busy = false;
      const W1 = W,
        H1 = H;
      setWait(false);
      cb.current.onReady?.();
      api.current?.follow(true);
      if (
        el.clientWidth &&
        (Math.abs(el.clientWidth - W1) > 24 || (book && Math.abs(el.clientHeight - H1) > 24))
      )
        build();
    }
    /** opens the book at a page */
    const turn = (i) => {
      const n = two ? 2 : 1;
      i = Math.max(0, Math.min(pages.length - 1, i));
      i -= i % n;
      if (i === leaf) return;
      leaf = i;
      geo = null;
      pages.forEach((p, k) => {
        p.el.hidden = k < i || k >= i + n;
      });
      for (let k = i; k < Math.min(pages.length, i + n); k++) page(k);
      setTimeout(() => {
        if (!dead && leaf === i) for (let k = i + n; k < Math.min(pages.length, i + 2 * n); k++) page(k);
      }, 400);
      cb.current.onPage?.(i, n, pages.length);
    };
    /** where the music is between two notes, on the paper */
    const cursor = (t) => {
      if (!line || !notes.length) return;
      const i = from(notes, t + 0.012);
      if (!geo || geo.i !== i) {
        const n = notes[Math.max(0, i - 1)],
          e = document.getElementById(n.id),
          y = e?.closest('.system');
        if (!y || !y.isConnected) {
          line.style.opacity = 0;
          geo = null;
          return;
        }
        let j = i;
        while (j < notes.length && notes[j].a <= n.a + 0.01) j++;
        const q = el.getBoundingClientRect(),
          b = y.getBoundingClientRect(),
          m = notes[j],
          f = m && document.getElementById(m.id),
          h = f?.closest('.system') === y ? f.getBoundingClientRect() : null,
          r = e.getBoundingClientRect(),
          S = [...y.querySelectorAll('.staff')],
          a0 = Math.min(...S.map((s) => s.getBoundingClientRect().top)),
          z0 = Math.max(...S.map((s) => s.getBoundingClientRect().bottom));
        geo = {
          i,
          a: n.a,
          z: m ? m.a : n.b,
          x0: r.left - q.left + el.scrollLeft + 5,
          x1: (h ? h.left + 5 : b.right - 6) - q.left + el.scrollLeft,
          y: a0 - q.top + el.scrollTop - 6,
          h: z0 - a0 + 12,
        };
        line.style.top = geo.y + 'px';
        line.style.height = geo.h + 'px';
      }
      const k = Math.max(0, Math.min(1, (t - geo.a) / Math.max(0.01, geo.z - geo.a)));
      line.style.opacity = 1;
      line.style.transform = `translateX(${geo.x0 + (geo.x1 - geo.x0) * k}px)`;
    };
    api.current = {
      turn: (d) => turn(leaf + d * (two ? 2 : 1)),
      book,
      cursor,
      light(t, on) {
        const z = on ? from(notes, t + 0.012) : 0,
          now = [];
        for (let i = z - 1; i >= 0 && i > z - 40; i--) if (notes[i].b - 0.03 > t) now.push(notes[i]);
        for (const n of lit) if (!now.includes(n)) n.el?.classList.remove('on');
        for (const n of now)
          if (!lit.includes(n) || !n.el?.isConnected) {
            n.el = document.getElementById(n.id);
            n.el?.classList.add('on');
          }
        lit = now;
      },
      follow(force, t = this.t || 0) {
        this.t = t;
        if (!notes.length) return;
        const n = notes[Math.max(0, from(notes, t + 0.05) - 1)];
        let e = document.getElementById(n.id);
        if (book && tk) {
          const i = tk.getPageWithElement(n.id) - 1;
          turn(i);
          return;
        }
        if (!e && tk) {
          page(tk.getPageWithElement(n.id) - 1);
          e = document.getElementById(n.id);
        }
        const y = e?.closest('.system');
        if (!y || (y === sys && !force)) return;
        sys = y;
        const r = y.getBoundingClientRect(),
          q = el.getBoundingClientRect();
        if (!q.height) return;
        el.scrollTo({
          top: el.scrollTop + r.top - q.top - Math.max(6, Math.min(40, (q.height - r.height) / 3)),
          behavior: force || matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth',
        });
      },
      mark(l) {
        loop = l;
        shade();
        geo = null;
      },
    };
    const tap = (e) => {
      const g = e.target.closest?.('.note'),
        m = e.target.closest?.('.measure');
      const n = g && notes.find((x) => x.id === g.id),
        b = m && bars.find((x) => x.id === m.id);
      if (n) cb.current.onTime(n.a);
      else if (b) cb.current.onTime(b.t);
      else {
        const y = e.clientY,
          x = e.clientX;
        let best = null;
        for (const k of bars) {
          const d = document.getElementById(k.id);
          if (!d) continue;
          const r = d.getBoundingClientRect();
          if (x >= r.left && x <= r.right && y >= r.top - 14 && y <= r.bottom + 14) best = k;
        }
        if (best) cb.current.onTime(best.t);
      }
    };
    el.addEventListener('click', tap);
    build();
    let w8 = 0;
    const ro = new ResizeObserver(() => {
      clearTimeout(w8);
      w8 = setTimeout(() => {
        if (
          !busy &&
          el.clientWidth &&
          (Math.abs(el.clientWidth - W) > 24 || (book && Math.abs(el.clientHeight - H) > 24))
        )
          build();
        else geo = null;
      }, 250);
    });
    ro.observe(el);
    return () => {
      dead = true;
      ro.disconnect();
      seen?.disconnect();
      el.removeEventListener('click', tap);
      api.current = null;
    };
  }, [A, F, level, shift, names, zoom, book, voice]);
  return (
    <div class={'paper' + (book ? ' book' : '')}>
      <div class="sheet" ref={box} dir="ltr" tabIndex={0} aria-label="Sheet music" />
      {(wait || bad) && <p class="wait">{bad || 'Engraving…'}</p>}
    </div>
  );
}
