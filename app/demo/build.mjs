// node demo/build.mjs [folder]   the pages with a stand-in for the Mac behind them: the demo on the web
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const out = process.argv[2] || 'demo/dist';
execFileSync('node', ['build.mjs', out], { stdio: 'inherit' });
cpSync('demo/shell.js', `${out}/shell.js`);
if (existsSync('demo/songs')) cpSync('demo/songs', `${out}/songs`, { recursive: true });
cpSync('../docs/cover.png', `${out}/cover.png`);
cpSync('../mac/icon.png', `${out}/icon.png`);
const site = 'https://erfanmoheb.github.io/navazesh/';
const says = 'Drop in a recording, get sheet music you can play. This is the demo of the Mac app.';
const head = `  <link rel="icon" href="icon.png" />
    <meta name="description" content="${says}" />
    <meta property="og:title" content="Navazesh" />
    <meta property="og:description" content="${says}" />
    <meta property="og:image" content="${site}cover.png" />
    <meta name="twitter:card" content="summary_large_image" />
  `;
const page = readFileSync(`${out}/index.html`, 'utf8');
writeFileSync(
  `${out}/index.html`,
  page
    .replace('</head>', `${head}</head>`)
    .replace('<script type="module"', '<script src="shell.js"></script>\n    <script type="module"'),
);
