// Small parts that every screen uses.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { S, sub, up } from '../state.js';
export { useEffect, useLayoutEffect, useMemo, useRef, useState };

export const time = (s) => {
  const t = Math.max(0, s);
  return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
};
export const percent = (x) => `${Math.round(x * 100)}%`;

/** redraws the component whenever the state changes */
export const useS = () => {
  const [, redraw] = useState(0);
  useLayoutEffect(() => sub(() => redraw((x) => x + 1)), []);
  return S;
};

export const Icon = ({ p, s = 24 }) => (
  <svg viewBox="0 0 24 24" width={s} height={s} fill="currentColor" aria-hidden="true">
    <path d={p} />
  </svg>
);
// Material Design Icons, Apache-2.0
export const I = {
  play: 'M8 5v14l11-7z',
  pause: 'M6 19h4V5H6v14zm8-14v14h4V5h-4z',
  back: 'M20 11v2H8l5.5 5.5-1.42 1.42L4.16 12l7.92-7.92L13.5 5.5 8 11h12z',
  forward: 'M4 11v2h12l-5.5 5.5 1.42 1.42L19.84 12l-7.92-7.92L10.5 5.5 16 11H4z',
  add: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
  minus: 'M19 13H5v-2h14v2z',
  close:
    'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
  settings:
    'M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z',
  check: 'M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z',
  left: 'M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z',
  right: 'M8.59 16.59 10 18l6-6-6-6-1.41 1.41L13.17 12z',
  more: 'M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
};

export const Button = ({ i, t, ...rest }) => (
  <button class="ib" aria-label={t} title={t} {...rest}>
    <Icon p={i} />
  </button>
);
/** one of several */
export const Choice = ({ v, o, on, label }) => (
  <div class="seg" role="group" aria-label={label}>
    {o.map(([k, t]) => (
      <button key={k} aria-pressed={k === v} onClick={() => on(k)}>
        {t}
      </button>
    ))}
  </div>
);
export const Switch = ({ t, s, v, on }) => (
  <button class="line" role="switch" aria-checked={!!v} onClick={on}>
    <span>
      <b>{t}</b>
      {s && <small>{s}</small>}
    </span>
    <i class={'sw' + (v ? ' on' : '')} />
  </button>
);
/** a row that leads somewhere */
export const Row = ({ t, s, ...rest }) => (
  <button class="line" {...rest}>
    <span>
      <b>{t}</b>
      {s && <small>{s}</small>}
    </span>
    <Icon p={I.right} />
  </button>
);
export const Stepper = ({ t, v, less, more, first, last }) => (
  <div class="step">
    <span>{t}</span>
    <Button i={I.minus} t={`${t}: less`} disabled={first} onClick={less} />
    <b>{v}</b>
    <Button i={I.add} t={`${t}: more`} disabled={last} onClick={more} />
  </div>
);
export const Progress = ({ v }) => (
  <div
    class="bar"
    role="progressbar"
    aria-valuenow={Math.round(v * 100)}
    aria-valuemin="0"
    aria-valuemax="100"
  >
    <i style={`width:${v * 100}%`} />
  </div>
);
/** a sheet of paper over the desk */
export function Panel({ t, children }) {
  const close = () => up({ sheet: '' });
  useEffect(() => {
    const key = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, []);
  return (
    <div class="veil" onClick={(e) => e.target === e.currentTarget && close()}>
      <section class="panel" role="dialog" aria-label={t}>
        <header>
          <h2>{t}</h2>
          <Button i={I.close} t="Close" onClick={close} />
        </header>
        {children}
      </section>
    </div>
  );
}
