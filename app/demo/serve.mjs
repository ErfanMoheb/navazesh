// node demo/serve.mjs [port]   shows demo/dist on http://localhost:8080
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

const port = +process.argv[2] || 8080;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.m4a': 'audio/mp4',
  '.woff2': 'font/woff2',
};
createServer((ask, give) => {
  const path = normalize(decodeURIComponent(new URL(ask.url, 'http://x').pathname));
  const file = join('demo/dist', path.endsWith('/') ? path + 'index.html' : path);
  let size;
  try {
    size = statSync(file).size;
  } catch {
    give.writeHead(404).end();
    return;
  }
  const head = {
    'Content-Type': types[extname(file)] || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
  };
  const part = /^bytes=(\d+)-(\d*)$/.exec(ask.headers.range || ''); // Safari asks for sound in pieces
  const from = part ? +part[1] : 0;
  const to = part && part[2] ? Math.min(+part[2], size - 1) : size - 1;
  if (part) head['Content-Range'] = `bytes ${from}-${to}/${size}`;
  give.writeHead(part ? 206 : 200, { ...head, 'Content-Length': to - from + 1 });
  createReadStream(file, { start: from, end: to }).pipe(give);
}).listen(port, () => console.log(`http://localhost:${port}`));
