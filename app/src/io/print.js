// The sheet on A4 paper: a page of its own that the Mac prints or saves as a PDF.
import { call } from './shell.js';
import { LOOK, named, toXml } from '../music/score.js';
import { fullXml } from '../music/fullscore.js';
const esc = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const FACE = '"Times New Roman", Tinos, serif';
export async function print(kit, A, { F, level, shift, names, voice, title, line }) {
  const v = await kit(),
    W = 1800,
    H = 2670 - 230;
  v.setOptions({
    ...LOOK,
    scale: 100,
    pageWidth: W,
    pageHeight: H,
    adjustPageHeight: false,
    pageMarginLeft: 0,
    pageMarginRight: 0,
    pageMarginTop: 0,
    pageMarginBottom: 0,
    spacingSystem: names ? 10 : 12,
    svgAdditionalAttribute: [],
  });
  v.loadData(F ? fullXml(F, { names, voice }) : toXml(A, level, { shift, names }));
  const n = v.getPageCount(),
    P = Array.from({ length: n }, (_, i) => named(v.renderToSVG(i + 1)));
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>@font-face{font-family:Tinos;src:url(fonts/tinos-latin-400-normal.woff2);unicode-range:U+0000-00FF}@font-face{font-family:Tinos;font-weight:700;src:url(fonts/tinos-latin-700-normal.woff2);unicode-range:U+0000-00FF}@page{size:A4;margin:0}*{box-sizing:border-box}html,body{margin:0;background:#fff;color:#000;font-family:${FACE}}section{width:210mm;height:296.6mm;padding:13mm 15mm 0;overflow:hidden;break-after:page;display:flex;flex-direction:column}section:last-child{break-after:auto}header{height:20mm;flex:none}h1{font-size:20pt;line-height:1.25;margin:0;text-align:center;font-weight:bold}p{margin:0;text-align:center;font-size:11.5pt}header.n{display:flex;justify-content:space-between;font-size:11pt}svg{display:block;width:180mm;height:auto;direction:ltr;overflow:visible}svg svg{width:auto}.nm{font-family:${FACE}}</style></head><body>${P.map((s, i) => `<section>${i ? `<header class="n"><span>${esc(title)}</span><span>${i + 1}</span></header>` : `<header><h1>${esc(title)}</h1><p>${esc(line)}</p></header>`}<div>${s}</div></section>`).join('')}</body></html>`;
  await call('print', { html, name: title });
  return n;
}
